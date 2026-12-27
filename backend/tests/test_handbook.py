import json
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from docx import Document
from docx.oxml.ns import qn
from lxml import etree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import handbook
from handbook import analysis
from handbook.analysis import catalogue, parse_paper
from handbook.connections import STATISTICS_TITLE
from handbook.word import TITLES
from handbook_samples import Reader, example, sample_pdf


def previous_prompt(prompt):
    data = json.loads(prompt)
    data.pop("passages", None)
    data.pop("study_questions", None)
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


class HandbookTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.reader = Reader()
        self.cache, self.states = {}, []

    def run_job(self, names, refs, options, local=False):
        self.states.clear()
        self.messages = []
        return handbook.build_handbook(None if local else self.reader, names, refs, options,
                                       self.root, lambda msg, _: self.messages.append(msg), self.cache, self.states.append)

    def verify(self, manifest, en=False):
        self.assertNotIn("zip", manifest)
        self.assertEqual(len(manifest["files"]), 1)
        file = manifest["files"][0]
        self.assertEqual((file["id"], file["status"]), ("handbook", "ready"))
        self.assertEqual(file["filename"], "Your Lab Handbook.docx" if en else "우리 연구실 사용설명서.docx")
        doc = Document(self.root / file["filename"])
        self.assertEqual(len(doc.sections), 1)
        section = doc.sections[0]
        self.assertAlmostEqual(section.page_width.mm, 210, places=1)
        self.assertAlmostEqual(section.page_height.mm, 297, places=1)
        for margin in (section.top_margin, section.bottom_margin, section.left_margin, section.right_margin):
            self.assertEqual(margin.inches, 1)
        self.assertEqual(doc.styles["Normal"].font.size.pt, 11)
        self.assertEqual(doc.styles["Normal"].paragraph_format.line_spacing, 1.0)
        self.assertIn("Research Starter Kit", doc.sections[0].header.paragraphs[0].text)
        with ZipFile(self.root / file["filename"]) as z:
            root = etree.fromstring(z.read("word/document.xml"))
            self.assertIn(b"PAGE", z.read("word/footer1.xml"))
            self.assertNotIn(b'TargetMode="External"', z.read("word/_rels/document.xml.rels"))
            self.assertIn(b"Malgun Gothic", z.read("word/styles.xml"))
        marks = list(root.iter(qn("w:bookmarkStart")))
        names = [e.get(qn("w:name")) for e in marks]
        ids = [e.get(qn("w:id")) for e in marks]
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(len(ids), len(set(ids)))
        self.assertCountEqual(ids, [e.get(qn("w:id")) for e in root.iter(qn("w:bookmarkEnd"))])
        links = [e.get(qn("w:anchor")) for e in root.iter(qn("w:hyperlink"))]
        self.assertFalse(set(links) - set(names))
        expected = [c["id"] for c in manifest["chapters"] if c["status"] == "ready"]
        self.assertEqual([c["id"] for c in manifest["chapters"]], ["02", "03", "01", "04", "00"])
        references = TITLES[en][0]
        self.assertEqual(links.count("introduction"), 1)
        toc = doc.paragraphs[1]._p.xpath("w:hyperlink/@w:anchor")
        self.assertEqual([a for a in toc if a.endswith("_top")], [f"ch{key}_top" for key in expected])
        headings = [p for p in doc.paragraphs if p.style.name == "Heading 1"]
        titles = ["Introduction" if en else "서론"] + [TITLES[en][int(n)] for n in expected]
        if "ch02_statistics" in names:
            titles.insert(2, STATISTICS_TITLE[en])
            self.assertIn("ch02_statistics", toc)
        self.assertEqual([p.text for p in headings], titles)
        self.assertTrue(all(p.paragraph_format.page_break_before for p in headings[1:]))
        self.assertNotIn(" · 00", " ".join(self.messages))
        self.assertIn(references, " ".join(self.messages))
        for n in expected:
            self.assertIn(f"ch{n}_top", links)
            if n != "00":
                self.assertIn(f"ch{n}_idx", links)
            if n not in ("00", "02"):
                self.assertIn(f"ch{n}_toc", links)
        for table in doc.tables:
            self.assertIsNotNone(table.rows[0]._tr.find(".//" + qn("w:tblHeader")))

        def text(element):
            return "".join(node.text or "" for node in element.iter(qn("w:t")))

        destinations = {e.get(qn("w:name")): text(e.getparent()) for e in marks}
        for element in root.iter(qn("w:hyperlink")):
            anchor = element.get(qn("w:anchor"))
            if anchor == "ch00_top":
                self.assertEqual(text(element), references)
            if anchor.startswith("ch00_P"):
                label = f"[{int(anchor[6:])}]"
                self.assertEqual(text(element), label)
                self.assertTrue(destinations[anchor].startswith(label))
            self.assertNotIn(" → ", text(element))
            underline = element.find(".//" + qn("w:u"))
            self.assertTrue(underline is None or underline.get(qn("w:val")) == "none")
        content = {}
        current = None
        for p in root.iter(qn("w:p")):
            first = p.find(qn("w:bookmarkStart"))
            if first is not None and first.get(qn("w:name")).endswith("_top"):
                current = first.get(qn("w:name"))[2:4]
                content[current] = ""
            if current:
                content[current] += text(p) + "\n"
        self.assertEqual(list(content), expected)
        self.assertNotRegex(text(root), r"첫 면담|Questions for your advisor|First meeting|Old advisor question")
        self.assertNotIn("ch01_meeting", names)
        self.assertNotRegex(text(root), r"(?i)roadmap|hypotheses|First 90 Days|로드맵|Fake Lab|sk-private|unverified model")
        self.assertNotRegex(text(root), r"(?i)00 (먼저 읽을|First Papers|여기부터|Start Here)|내 말로|읽은 뒤 설명해 보기|Explain afterwards|your own words")
        return content

    def test_intro_is_grounded_in_lab_papers_and_survives_local_rebuild(self):
        paths, refs, opts = example(self.root / "papers", 2)
        call = self.reader.call
        opening = "같은 물체가 사진마다 다르게 보이는 이유는 무엇일까요?"
        why = "사진의 잡음이 측정 결과에 영향을 줄 수 있습니다."
        approach = "연구진은 여러 사진에서 같은 타일의 길이를 비교했습니다."
        keys = {}

        def contextual(prompt, system, max_tokens):
            result = json.loads(call(prompt, system, max_tokens))
            if system.startswith("HB:overview"):
                self.assertIn("Never force a choice", system)
                old = system.replace(analysis.TASKS["overview"], analysis._FIRST_SCENE)
                keys["old"] = analysis.fingerprint([old, prompt])
                keys["new"] = analysis.fingerprint([system, prompt])
                self.assertEqual(set(json.loads(prompt)["papers"]), {"P01", "P02"})
                result.update(intro=opening, significance=why, approach=approach, source_ids=["P02", "P01"])
            return json.dumps(result)

        args = paths, refs, opts
        with patch.object(self.reader, "call", contextual):
            manifest = self.run_job(*args)
        self.assertEqual(sum(stage == "HB:overview" for stage, *_ in self.reader.calls), 1)
        for local in (False, True):
            if local:
                cache = self.cache["responses"]
                cache[keys["old"]] = cache.pop(keys["new"])
            result = self.run_job(*args, local=True) if local else manifest
            self.verify(result)
            paragraphs = [p.text for p in Document(self.root / result["files"][0]["filename"]).paragraphs]
            self.assertEqual(paragraphs[2:7], ["서론", opening, why, approach + "\xa0[2]\xa0[1]", "배경지식과 용어"])
            self.assertEqual(paragraphs.count(opening), 1)
            self.assertNotIn("[3]", "".join(paragraphs[2:6]))

    def test_intro_skips_invalid_sources_and_uses_a_lab_paper_when_the_overview_fails(self):
        paper = dict(id="P01", lab=True, question="What changed?", importance="It affects accuracy.",
                     connection="The study compared two measurements.")
        for ids in (["P02"], ["P01", "P99"], "P01", [{}], []):
            overview = analysis.validate("overview", dict(intro="What changed?", questions=["How?"],
                                         approach="Unsupported statement", source_ids=ids), {"P01": {}})
            self.assertNotIn("questions", overview)
            self.assertEqual(handbook.introduction(dict(overview=overview, reading=[paper]))[-1],
                             (paper["connection"], ["P01"]))
        fallback = handbook.introduction(dict(overview={}, reading=[{"lab": False}, paper]))
        self.assertEqual([text for text, ids in fallback], [paper["question"], paper["importance"], paper["connection"]])
        self.assertTrue(all(ids == ["P01"] for _, ids in fallback))

    def test_teaching_prompts_use_only_the_relevant_lab_and_restore_earlier_responses(self):
        for en in (False, True):
            with self.subTest(en=en):
                self.cache, self.reader = {}, Reader()
                args = example(self.root / f"cases-{en}", 2, en)
                call, previous, questions = self.reader.call, {}, {}

                def capture(prompt, system, max_tokens):
                    raw = call(prompt, system, max_tokens)
                    data, kind = json.loads(prompt), system.splitlines()[0].split(":")[1]
                    if kind == "paper":
                        if data["lab"]:
                            questions[data["id"]] = json.loads(raw)["question"]
                        return raw
                    if kind == "overview":
                        self.assertIn("one everyday scene", system)
                    if kind in ("concepts", "methods"):
                        context = data.pop("study_questions")
                        self.assertEqual(context, {"P01": questions["P01"]})
                        self.assertNotIn("CellProfiler", prompt)
                        self.assertIn("Study questions", system)
                    old_task = analysis._RESEARCH_CONCEPTS if en and kind == "concepts" else analysis._BEFORE_CASES[kind]
                    old = system.removesuffix(analysis._CONCEPT_CASE) if en and kind == "concepts" else system.replace(analysis.TASKS[kind], old_task)
                    before = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
                    previous[analysis.fingerprint([system, prompt])] = analysis.fingerprint([old, before])
                    return raw

                with patch.object(self.reader, "call", capture):
                    body = self.verify(self.run_job(*args), en)
                self.assertEqual(len(self.reader.calls), 6 + len(args[1]))
                self.assertEqual(len(previous), 4)
                self.cache["responses"] = {previous.get(k, k): v for k, v in self.cache["responses"].items()}
                self.assertEqual(self.verify(self.run_job(*args, local=True), en), body)

    def test_local_method_examples_need_a_specific_passage_and_cite_that_paper(self):
        names = ["one.pdf", "two.pdf"]
        base = "Measuring tile edges in simulated images with 1 percent noise\nMethods\n"
        pages = {names[0]: [base + "We used ImageJ. One-way ANOVA was used."],
                 names[1]: [base + "Relative ﬂuorescence values were determined using Image J. "
                            "Two-way repeated-measures ANOVA followed by Tukey’s multiple comparisons test."]}
        for en in (False, True):
            with self.subTest(en=en):
                self.cache, self.reader = {}, Reader()
                call = self.reader.call

                def omitted(prompt, system, max_tokens):
                    row = json.loads(call(prompt, system, max_tokens))
                    if system.startswith("HB:paper"):
                        row["methods"] = []
                    return json.dumps(row)

                opts = dict(language="en" if en else "ko")
                with patch("handbook.analysis._read_pages", side_effect=pages.__getitem__), patch.object(self.reader, "call", omitted):
                    result = self.run_job(names, [], opts)
                self.verify(result, en)
                doc = Document(self.root / result["files"][0]["filename"])
                for needle in (["reports relative fluorescence", "repeated-measures ANOVA in this paper", "Tukey’s test follows"] if en else
                               ["상대 형광 값", "반복측정", "분산분석에 이어"]):
                    matches = [p for p in doc.paragraphs if needle in p.text]
                    self.assertEqual(len(matches), 1)
                    self.assertEqual(matches[0]._p.xpath("w:hyperlink/@w:anchor"), ["ch00_P02"])
                self.assertNotIn("HB:methods", [stage for stage, *_ in self.reader.calls])

    def test_project_prose_keeps_assigned_theme_and_sources_without_repeated_lists(self):
        paths, refs, opts = example(self.root / "themes", 2)
        opts.update(assigned_project="측정 오차", stage0_result={"projects": [
            {"name": "영상 분석", "related_papers": [paths[0].name]},
            {"name": "측정 오차", "related_papers": [paths[1].name]}]})
        paragraphs = {"영상 분석": "타일의 경계를 어디로 잡느냐에 따라 길이가 달라집니다.",
                      "측정 오차": "같은 타일을 찍었는데도 길이가 달라 보이는 이유는 무엇일까요? 연구진은 사진에 섞인 잡음에 주목했습니다."}
        keys = {}
        call = self.reader.call

        def respond(prompt, system, max_tokens):
            data = json.loads(call(prompt, system, max_tokens))
            if system.startswith("HB:overview"):
                old = system.replace(analysis.TASKS["overview"], analysis._LISTED_THEMES)
                keys["old"] = analysis.fingerprint([old, prompt])
                keys["new"] = analysis.fingerprint([system, prompt])
                data["themes"] = [dict(id=t["id"], explanation=paragraphs[t["name"]])
                                  for t in reversed(json.loads(prompt)["themes"])]
            return json.dumps(data)

        with patch.object(self.reader, "call", respond):
            result = self.run_job(paths, refs, opts)
        body = self.verify(result)
        projects = body["01"].split("논문에서 확인한 연구 흐름")[0]
        self.assertIn("측정 오차\xa0[2]\n" + paragraphs["측정 오차"] + "\n영상 분석\xa0[1]\n" + paragraphs["영상 분석"], projects)
        self.assertNotRegex(projects, "연구 대상|먼저 볼 개념|주요 방법|다른 주제와의 공통점|AI 분석|ImageJ|\\[3\\]")
        self.assertIn("ImageJ", body["03"])
        self.assertEqual(sum(stage == "HB:overview" for stage, *_ in self.reader.calls), 1)
        cache = self.cache["responses"]
        previous = cache.pop(keys["new"])
        previous["themes"] = {"J02": dict(importance="잡음이 측정값에 영향을 줄 수 있습니다.", connection="같은 도구를 사용했습니다.")}
        cache[keys["old"]] = previous
        restored = self.run_job(paths, refs, opts, local=True)
        self.assertFalse(restored["needs_api"])
        lab = self.verify(restored)["01"]
        self.assertIn("측정 오차\xa0[2]\n잡음이 측정값에 영향을 줄 수 있습니다.", lab)
        self.assertNotIn("같은 도구를 사용했습니다.", lab)
        self.assertIn("영상 분석\xa0[1]\n잡음이 1%인 그림에서 타일의 변은 얼마나 길게 보일까요?", lab)

    def test_sizes_roles_and_references(self):
        for count, en, level in [(1, True, "advanced"), (5, False, "beginner"),
                                 (6, False, "intermediate"), (20, False, "advanced")]:
            with self.subTest(count=count):
                self.cache, self.reader = {}, Reader()
                paths, refs, opts = example(self.root / str(count), count, en)
                opts.update(student_level=level, roadmap=[{"private": "sk-private"}])
                opts.setdefault("stage0_result", {})["lab_name_guess"] = "Fake Lab"
                result = self.run_job(paths, refs, opts)
                self.assertEqual(len(result["chapters"]), 5)
                self.assertFalse(result["needs_api"])
                body = self.verify(result, en)
                self.assertEqual(len(body), 5)
                calls = Counter(item[0] for item in self.reader.calls)
                self.assertEqual(calls, {"HB:paper": count+len(refs), "HB:concepts": 1, "HB:methods": 1,
                                         "HB:overview": 1, "HB:foundations": 1})
                self.assertNotIn("sk-private", json.dumps(self.reader.calls))
                for i, source in enumerate(paths+refs, 1):
                    self.assertIn(source.name, body["00"])
                    self.assertNotIn(source.name, body["04"])
                    self.assertIn(f"[{i}]", body["04"])
                self.assertNotRegex(body["04"], r"지금 읽는 이유|연습하기|스스로 점검|Why read it now|Practice|Self-check")
                self.assertIn("A tree excludes precisely" if en else "아주 큰 값 하나가 있어도", body["02"])
                self.assertNotRegex(body["02"], r"관련 방법|검색어|이해 점검|더 자세히|왜 중요할까|헷갈리기 쉬운 점|"
                                                  r"Related methods|Search|Check yourself|In detail|Why it matters|Common confusion")
                self.assertNotRegex("".join(body.values()), r"\b[PCJM]\d{2}\b")
                self.assertNotRegex(body["04"], r"이 논문이 중요한 이유|질문과 방법의 연결|Why this paper matters|How the methods")
                self.assertNotRegex(body["03"], r"선행지식|난이도|결과 형태|해석할 때|Prior knowledge|Difficulty|Output|Interpretation|PDF p\.")
                self.assertIn("Source PDF" if en else "원문 PDF", body["00"])
                self.assertIn("axiom. Two distinct simple paths" if en else "계산합니다. 사진의 축척", body["03"])
                if en:
                    self.assertIn("Could two routes connect", body["01"])
                    self.assertNotRegex(body["01"], r"Subject  |Key concepts|Key methods|Shared across themes|AI analysis")
                    self.assertIn("Can two vertices in a tree have two different simple paths?", body["04"])
                    self.assertIn("proof by contradiction", body["03"])
                    self.assertIn("How it differs", body["03"])
                    self.assertNotIn("ImageJ", body["03"])
                else:
                    self.assertIn("잡음이 1%인 그림에서 타일의 변은 얼마나 길게 보일까요?", body["04"])
                    self.assertIn(f"연구실 논문 {count}편 중 {count}편", body["03"])
                    self.assertNotIn("CellProfiler", body["03"])
                    self.assertIn("외부 참고 논문", body["04"])
                    self.assertIn("PDF p. 31", body["00"])
                    self.assertNotIn("PDF p. 999", body["00"])
                    self.assertEqual({w["reason"] for w in result["warnings"]}, {"partial_excerpt", "unreadable_pages"})
                    passage = self.reader.calls[2][1]["text"]
                    self.assertLessEqual(len(passage), 24000)
                    self.assertIn("We used ImageJ", passage)
                    self.assertIn("83 pixels", passage)
                    self.assertNotIn("83 pixels", body["04"])
                    self.assertIn("83 pixels", body["00"])
                    self.assertNotIn("Measuring tile edges", body["03"])
                    for i in range(1, count+1):
                        self.assertIn(f"[{i}]", body["03"])
                        self.assertIn(f"Measuring tile edges in simulated images with {i} percent noise", body["00"])

    def test_reading_guide_shows_verified_author_year_and_linked_numbers(self):
        def reference(paper, source):
            pid = paper["id"]
            return dict(author="" if pid == "P02" else "Hong et al.",
                        year="" if pid == "P03" else "2019", journal="", doi="")

        for en in (False, True):
            with self.subTest(en=en), patch.object(handbook, "metadata", reference):
                self.cache, self.reader = {}, Reader()
                result = self.run_job(*example(self.root / str(en), 3, en))
                body = self.verify(result, en)
                doc = Document(self.root / result["files"][0]["filename"])
                self.assertNotIn("Hong et al., 2019", body["01"])
                for p in doc.paragraphs:
                    anchors = p._p.xpath("w:bookmarkStart[starts-with(@w:name,'ch04_P')]/@w:name")
                    if not anchors:
                        continue
                    pid = anchors[0][5:]
                    known = pid not in ("P02", "P03")
                    self.assertEqual(p.paragraph_format.keep_with_next, known)
                    source = p._p.getnext() if known else p._p
                    self.assertEqual(source.xpath("w:hyperlink/@w:anchor"), ["ch00_" + pid])
                    if known:
                        self.assertEqual(source.xpath("w:r/w:t/text()")[0], "Hong et al., 2019")
                index = next(p for p in doc.paragraphs if p._p.xpath("w:hyperlink[@w:anchor='ch04_P01']"))
                labels = {h.fragment: h.text.replace("\xa0", " ") for h in index.hyperlinks}
                self.assertEqual(labels["ch04_P01"], "Hong et al., 2019 [1]")
                self.assertEqual(labels["ch04_P02"], "[2]")
                self.assertEqual(labels["ch04_P03"], "[3]")
                if not en:
                    self.assertEqual(labels["ch04_P04"], "Hong et al., 2019 [4]")

    def test_reading_guide_keeps_only_questions_and_sources_even_for_old_sessions(self):
        for en in (False, True):
            with self.subTest(en=en):
                self.cache, self.reader = {}, Reader()
                paths, refs, opts = example(self.root / str(en), 2, en)
                call = self.reader.call
                keys = {}

                def respond(prompt, system, max_tokens):
                    if system.startswith("HB:paper"):
                        self.assertNotIn('"look"', system)
                        old = system.replace(analysis.TASKS["paper"], analysis._PAPER_WITH_HINT)
                        keys[analysis.fingerprint([system, prompt])] = analysis.fingerprint([old, prompt])
                    return call(prompt, system, max_tokens)

                with patch.object(self.reader, "call", respond):
                    result = self.run_job(paths, refs, opts)
                body = self.verify(result, en)
                doc = Document(self.root / result["files"][0]["filename"])
                questions = [p for p in doc.paragraphs if p._p.xpath("w:bookmarkStart[starts-with(@w:name,'ch04_P')]")]
                self.assertEqual(len(questions), len(paths + refs))
                for p in questions:
                    pid = p._p.xpath("w:bookmarkStart/@w:name")[0][5:]
                    self.assertEqual(p._p.xpath("w:hyperlink/@w:anchor"), ["ch00_" + pid])
                    self.assertFalse(p.paragraph_format.keep_with_next)
                    self.assertTrue(p._p.getnext().xpath("w:pPr/w:pStyle[starts-with(@w:val,'Heading')]"))
                cache = self.cache["responses"]
                self.assertEqual(len(keys), len(questions))
                for new, old in keys.items():
                    cache[old] = dict(cache.pop(new), look="Old reading hint")
                restored = self.run_job(paths, refs, opts, local=True)
                self.assertFalse(restored["needs_api"])
                self.assertEqual(self.verify(restored, en)["04"], body["04"])

    def test_foundations_fill_gaps_without_citations_or_external_method_leakage(self):
        args = example(self.root / "papers", 2)
        call = self.reader.call
        pixel = dict(ko="픽셀", en="Pixel", definition="디지털 그림의 작은 점입니다.",
                     easy="사진을 크게 확대하면 작은 칸이 보입니다.", specialization=1)

        def respond(prompt, system, max_tokens):
            data = json.loads(call(prompt, system, max_tokens))
            if system.startswith("HB:paper"):
                for field in ("ask", "why", "connection"):
                    data.pop(field)
                if not json.loads(prompt)["lab"]:
                    data["prerequisite"] = "external only"
            if system.startswith("HB:concepts"):
                data["items"][0]["parent"] = dict(pixel, ko="대표값", en="Summary statistic")
            if system.startswith("HB:foundations"):
                data["items"] = [pixel, pixel, dict(pixel, ko="중앙값", en="median"),
                                 dict(pixel, ko="대표치", en="summary statistic"),
                                 dict(pixel, ko="오류", en="Error", easy="P01 [1]")]
            return json.dumps(data)

        with patch.object(self.reader, "call", respond):
            manifest = self.run_job(*args)
        body = self.verify(manifest)
        context, = [payload for stage, payload, _ in self.reader.calls if stage == "HB:foundations"]
        self.assertEqual(context["methods"], ["ImageJ"])
        self.assertEqual(context["prerequisites"], ["픽셀, 크기 순서"])
        self.assertNotIn("text", context)
        self.assertEqual(body["02"].count("[배경지식]"), 2)
        self.assertNotIn("대표치", body["02"])
        self.assertNotIn("오류", body["02"])
        self.assertLess(body["02"].index("픽셀"), body["02"].index("중앙값"))
        self.assertNotIn("[1]", body["02"].split("중앙값")[0])
        self.assertNotIn("길이의 단위와 비교 조건", body["04"])
        self.assertEqual(body, self.verify(self.run_job(*args, local=True)))

    def test_failed_foundations_keep_all_chapters_and_retry_only_the_supplement(self):
        args = example(self.root / "papers", 1)
        call = self.reader.call

        def fail(prompt, system, max_tokens):
            if system.startswith("HB:foundations"):
                raise TimeoutError("private input")
            return call(prompt, system, max_tokens)

        with patch.object(self.reader, "call", fail):
            result = self.run_job(*args)
        self.assertTrue(result["needs_api"])
        self.assertIn({"stage": "foundations", "reason": "provider_timeout"}, result["warnings"])
        self.assertNotIn("private input", str(result))
        body = self.verify(result)
        self.assertEqual(len(body), 5)
        self.assertIn("중앙값", body["02"])
        self.reader.calls.clear()
        restored = self.run_job(*args)
        self.assertFalse(restored["needs_api"])
        self.assertEqual([stage for stage, *_ in self.reader.calls], ["HB:foundations"])

    def test_incomplete_foundations_keep_valid_items_and_retry_only_the_supplement(self):
        args = example(self.root / "partial", 1)
        call = self.reader.call
        entry = dict(ko="픽셀", en="Pixel", definition="영상을 이루는 가장 작은 단위입니다.",
                     easy="사진을 확대하면 색을 담은 작은 칸이 보입니다.")

        def respond(prompt, system, max_tokens):
            raw = call(prompt, system, max_tokens)
            if system.startswith("HB:foundations"):
                return '{"items":[' + json.dumps(entry) + ',{"ko":"unfinished'
            return raw

        with patch.object(self.reader, "call", respond):
            result = self.run_job(*args)
        self.assertTrue(result["needs_api"])
        self.assertIn({"stage": "foundations", "reason": "json_parse_failure"}, result["warnings"])
        body = self.verify(result)["02"]
        self.assertIn(entry["easy"], body)
        self.assertNotIn("unfinished", body)
        self.cache = json.loads(json.dumps(self.cache))
        self.reader.calls.clear()
        self.assertFalse(self.run_job(*args)["needs_api"])
        self.assertEqual([stage for stage, *_ in self.reader.calls], ["HB:foundations"])
        self.assertNotIn("partial_foundations", self.cache)

    def test_empirical_background_and_statistics_survive_empty_supplement(self):
        import pymupdf

        for en in (False, True):
            with self.subTest(en=en):
                self.cache, self.reader = {}, Reader()
                paths, _, options = example(self.root / str(en), 1)
                options["language"] = "en" if en else "ko"
                with pymupdf.open(paths[0]) as pdf:
                    pdf.new_page().insert_text((40, 40), "Methods\nWe used one-way ANOVA to compare groups.\n"
                                               "Results\nError bars indicate standard error. Neurons and astrocytes in "
                                               "reward learning.\nExternal globus pallidus (GPe) and dorsomedial striatum (DMS).")
                    pdf.saveIncr()
                call = self.reader.call

                def respond(prompt, system, max_tokens):
                    row = json.loads(call(prompt, system, max_tokens))
                    if system.startswith("HB:paper"):
                        row["terms"] = [dict(source=abbr, ko=ko, en=english, abbr=abbr, sense="Study area")
                                        for abbr, ko, english in [("GPe", "외측 창백핵", "external globus pallidus"),
                                                                 ("DMS", "배내측 선조체", "dorsomedial striatum")]]
                    return json.dumps(row)

                with patch.object(self.reader, "call", respond):
                    result = self.run_job(paths, [], options)
                self.assertFalse(result["needs_api"])
                self.assertEqual(len(self.reader.calls), 5)
                body = self.verify(result, en)["02"]
                self.assertIn(STATISTICS_TITLE[en], body)
                self.assertIn("Statistical significance" if en else "통계적 유의성", body)
                self.assertIn("Error bar" if en else "오차막대", body)
                self.assertIn("Reward" if en else "보상", body)
                order = (["Astrocyte", "basal ganglia", "striatum", "external globus pallidus"] if en else
                         ["성상교세포", "기저핵", "선조체", "GPe · external globus pallidus"])
                doc = Document(self.root / result["files"][0]["filename"])
                headings = [p.text.split(" · ")[0] for p in doc.paragraphs if p.style.name == "Heading 2"]
                positions = [headings.index(t.split(" · ")[0]) for t in order]
                self.assertEqual(positions, sorted(positions))
                self.assertEqual(self.verify(self.run_job(paths, [], options, local=True), en)["02"], body)

    def test_translates_mismatched_paper_fields_in_existing_overview_request(self):
        args = example(self.root / "language", 1)
        call = self.reader.call
        repair = dict(id="P01", question="잡음에 따라 타일의 길이는 어떻게 달라질까?",
                      topic="잡음과 타일의 길이", finding="측정한 타일 길이의 중앙값은 81픽셀이었습니다.")

        def respond(prompt, system, max_tokens):
            row = json.loads(call(prompt, system, max_tokens))
            if system.startswith("HB:paper"):
                row.update(topic="Noise and length", question="How does noise affect tile length?",
                           finding="The median measured length was 81 pixels.")
            if system.startswith("HB:overview"):
                self.assertIn("IDs only: P01.", system)
                row["localized"] = [repair]
            return json.dumps(row)

        with patch.object(self.reader, "call", respond):
            body = self.verify(self.run_job(*args))
        self.assertEqual(len(self.reader.calls), 6)
        self.assertIn(repair["question"], body["04"])
        self.assertIn(repair["topic"], body["01"])
        self.assertIn(repair["finding"], body["01"])
        self.assertNotIn("How does noise", body["04"])
        self.assertIn("연구진은 ‘모의 타일 영상’에 관해 무엇을 알아보려 했을까?", body["04"])
        self.assertEqual(self.verify(self.run_job(*args, local=True)), body)

    def test_definition_cites_a_verified_lab_passage_before_the_interpretation(self):
        args = example(self.root / "definition", 1)
        original = self.reader.call
        claim = "연구진은 타일의 대표 길이로 측정값의 중앙값을 사용했습니다."
        finding = "The median measured length was 81 pixels"
        previous = {}

        def answer(prompt, system, max_tokens):
            raw = json.loads(original(prompt, system, max_tokens))
            kind = system.splitlines()[0].split(":")[1]
            if kind in ("concepts", "foundations"):
                self.assertIn("technical meaning", system)
                passages = json.loads(prompt)["passages"]
                self.assertEqual(set(passages), {"P01"})
                self.assertIn(finding, " ".join(passages["P01"]))
                old = system.replace(analysis.TASKS[kind], analysis._PROSE + analysis._TASK_BODIES[kind])
                previous[analysis.fingerprint([system, prompt])] = analysis.fingerprint([old, previous_prompt(prompt)])
            if kind == "concepts":
                raw["items"][0].update(definition=claim, paper_id="P01", evidence=finding)
            elif kind == "foundations":
                raw["items"] = [dict(ko="길이", en="Length", definition="타일의 한 변을 잰 값입니다.",
                                     easy="자료에서 단위는 픽셀입니다.", paper_id="P01", evidence=finding)]
            return json.dumps(raw)

        with patch.object(self.reader, "call", answer):
            body = self.verify(self.run_job(*args))["02"]
        self.assertIn("타일의 한 변을 잰 값입니다.\xa0[1]", body)
        self.assertIn(claim + "\xa0[1]\n다섯 명이", body)
        self.assertNotIn(finding, body)
        self.assertEqual(len(self.reader.calls), 6)
        cache = self.cache["responses"]
        for key, old in previous.items():
            cache[old] = cache.pop(key)
        with patch("handbook.analysis._read_pages", side_effect=AssertionError):
            self.assertEqual(self.verify(self.run_job(*args, local=True))["02"], body)

    def test_definition_evidence_excludes_unrelated_papers_and_reference_lists(self):
        fragment = "The median was defined as the middle value."
        source = {"evidence": [(1, "preamble", "Median length in images"), (2, "methods", fragment),
                               (3, "references", "Median in other papers")]}
        self.assertEqual(analysis._term_excerpt(source, "median"), fragment)
        batch = {"C01": {"uses": {"P01": {}}}}
        for pid, quote in [("P02", fragment), ("P01", "Median in other papers"), ("P01", "A fictitious phrase.")]:
            raw = dict(items=[dict(id="C01", definition="D", easy="E", precise="P", paper_id=pid, evidence=quote)])
            result = analysis.validate("concepts", raw, batch, {"P01": source, "P02": source})
            self.assertNotIn("definition_source", result["C01"])

    def test_topic_headings_and_cached_fallback_in_both_languages(self):
        for en in (False, True):
            with self.subTest(en=en):
                self.reader, self.cache = Reader(), {}
                args = example(self.root / str(en), 1, en)
                call = self.reader.call
                stats = "Statistical Results and Interpretation" if en else "통계 결과와 해석"
                subject = "Paths and edges" if en else "영상의 구조"
                keys = {}

                def respond(prompt, system, max_tokens):
                    value = json.loads(call(prompt, system, max_tokens))
                    if not system.startswith("HB:foundations"):
                        return json.dumps(value)
                    keys["current"] = analysis.fingerprint([system, prompt])
                    previous = system.replace(analysis.TASKS["foundations"], analysis._UNGROUPED_FOUNDATIONS)
                    keys["previous"] = analysis.fingerprint([previous, previous_prompt(prompt)])
                    pairs = [("집단 평균과 개인차", "Group mean and individual differences"),
                             ("변", "Edge") if en else ("픽셀", "Pixel"),
                             ("오차막대", "Error bar"),
                             ("정점", "Vertex") if en else ("해상도", "Resolution"),
                             ("통계적 유의성", "Statistical significance")]
                    value["items"] = [dict(ko=ko, en=name, definition="Definition", easy="Example")
                                      for ko, name in pairs]
                    value["groups"] = [
                        dict(title=subject, members=[pairs[1][1], pairs[3][1], "Unknown", None]),
                        dict(title="[1] P01", members=["Error bar", "Edge"]),
                        dict(title="Duplicate", members=[pairs[1][1], pairs[3][1]]),
                        dict(title="Invalid", members="Error bar")]
                    return json.dumps(value)

                with patch.object(self.reader, "call", respond):
                    manifest = self.run_job(*args)
                body = self.verify(manifest, en)["02"]
                self.assertNotRegex(body, "Duplicate|Unknown|Invalid")
                doc = Document(self.root / manifest["files"][0]["filename"])
                headings = [(p.style.name, p.text) for p in doc.paragraphs if p.style.name.startswith("Heading")]
                self.assertLess(headings.index(("Heading 2", subject)), headings.index(("Heading 1", stats)))
                self.assertIn(("Heading 2", "Error bar" if en else "오차막대"), headings)
                self.assertEqual(len(doc.element.xpath('//w:hyperlink[starts-with(@w:anchor,"ch02_topic")]')), 1)
                self.assertEqual(len(doc.element.xpath('//w:hyperlink[@w:anchor="ch02_statistics"]')), 2)
                self.assertEqual(sum(k == "HB:foundations" for k, *_ in self.reader.calls), 1)
                self.assertEqual(self.verify(self.run_job(*args, local=True), en)["02"], body)
                cache = self.cache["responses"]
                cache[keys["previous"]] = cache.pop(keys["current"])["items"]
                restored = self.run_job(*args, local=True)
                self.assertFalse(restored["needs_api"])
                self.assertIn(stats, self.verify(restored, en)["02"])

    def test_topic_order_preserves_prerequisites_and_ignores_ambiguous_abbreviations(self):
        from handbook.connections import reading_order

        records = [dict(id="A", en="Standard deviation (SD)"),
                   dict(id="B", en="Scanning electron microscopy", abbr="SEM"),
                   dict(id="C", en="Standard error of the mean", abbr="SEM", definition="Uses standard deviation (SD)."),
                   dict(id="D", en="Signal", easy="The mean can change."),
                   dict(id="E", en="Spike", parent=dict(en="Cell", ko="세포")),
                   dict(id="F", en="p-value")]
        rows = reading_order(records, groups={"Cells": ["Spike", "Signal", "SEM"]}, en=True)
        self.assertEqual([v["id"] for v in rows if v.get("group") == "Cells"], ["D", "B01", "E"])
        self.assertEqual([v["id"] for v in rows if v.get("group") == "Statistical Results and Interpretation"],
                         ["A", "C", "F"])
        self.assertEqual(len(rows), 7)
        self.assertNotIn("group", next(v for v in rows if v["id"] == "B"))
        interleaved = [dict(id="A", en="Vertex"), dict(id="B", en="Edge", definition="Connects vertices to a vertex."),
                       dict(id="C", en="Path", definition="Uses an edge."),
                       dict(id="D", en="Length", definition="Measured along a path.")]
        result = reading_order(interleaved, groups={"Structure": ["Vertex", "Path"], "Distance": ["Edge", "Length"]})
        self.assertEqual([v["id"] for v in result], list("ABCD"))

    def test_terms_use_familiarity_and_cross_batch_prerequisites_before_diagram_priority(self):
        from handbook.connections import reading_order

        entries = [
            dict(id="A", ko="외측 창백핵", abbr="GPe", importance="성상교세포도 관찰했습니다.", specialization=3),
            dict(id="B", ko="간접 경로", definition="GPe에 신호가 도달합니다.", specialization=3),
            dict(id="C", ko="목표 지향 행동", specialization=2),
            dict(id="D", ko="습관", specialization=1),
            dict(id="E", ko="성상교세포", en="Astrocyte", specialization=4),
        ]
        for text in ("성상교세포도 관찰했습니다.", "The signal came from astrocytes."):
            entries[0]["importance"] = text
            self.assertEqual([v["id"] for v in reading_order(entries)], list("DCEAB"))
        for entry in entries:
            entry.pop("specialization")
        restored = [v["id"] for v in reading_order(entries)]
        self.assertLess(restored.index("E"), restored.index("A"))
        self.assertLess(restored.index("A"), restored.index("B"))

    def test_term_order_breaks_cycles_and_ignores_ambiguous_and_partial_matches(self):
        from handbook.connections import reading_order

        entries = [
            dict(id="C", en="Forest", definition="A forest contains trees.", specialization=5),
            dict(id="B", en="Tree", definition="A tree has a vertex.", importance="Forests contain trees.", specialization=4),
            dict(id="A", en="Vertex", definition="A vertex appears in a tree.", specialization=2),
            dict(id="D", en="Budget", easy="ABC in hedges. 학습률을 비교합니다.", specialization=1),
            dict(id="E", en="Edges", abbr="ABC", specialization=5),
            dict(id="F", ko="학습", abbr="ABC", specialization=5),
        ]
        self.assertEqual([v["id"] for v in reading_order(entries)], list("DABCEF"))

    def test_shared_parent_is_background_and_indexed_once_across_batches(self):
        for en in (False, True):
            with self.subTest(en=en):
                self.reader, self.cache = Reader(), {}
                paths, refs, options = example(self.root / str(en), 2, True)
                options["language"] = "en" if en else "ko"
                base = self.reader.call
                title = "Graph" if en else "그래프"
                label = "[Background]" if en else "[배경지식]"

                def respond(prompt, system, max_tokens):
                    value = json.loads(base(prompt, system, max_tokens))
                    if system.startswith("HB:paper"):
                        terms = [("cycle", "순환"), ("vertices", "꼭짓점"), ("paths", "경로"), ("proof", "증명")]
                        if json.loads(prompt)["id"] == "P02":
                            terms = [("tree", "트리")]
                        value["terms"] = [dict(source=k, ko=v, en=k.title(), sense=k) for k, v in terms]
                    if system.startswith("HB:concepts"):
                        self.assertIn('"parent"', system)
                        for item in value["items"]:
                            if item["id"] in ("C01", "C05"):
                                item["parent"] = dict(ko="그래프", en="Graph" if item["id"] == "C01" else "graph",
                                    definition="Points and their connections." if en else "점과 그 사이의 연결을 나타냅니다.",
                                    easy="Think of a subway map." if en else "지하철 노선도를 떠올려 보세요.")
                    return json.dumps(value)

                with patch.object(self.reader, "call", respond):
                    manifest = self.run_job(paths, refs, options)
                self.assertEqual(sum(stage == "HB:concepts" for stage, *_ in self.reader.calls), 2)
                body = self.verify(manifest, en)
                self.assertEqual(body["02"].count(label), 1)
                self.assertNotIn(title, body["01"])
                doc = Document(self.root / manifest["files"][0]["filename"])
                headings = [p.text for p in doc.paragraphs if p.style.name == "Heading 2"]
                self.assertEqual(headings.count(title), 1)
                for child in (("Cycle", "Tree") if en else ("순환", "트리")):
                    self.assertLess(headings.index(title), headings.index(child))
                background = next(p for p in doc.paragraphs if label in p.text)
                self.assertFalse(background._p.xpath("w:hyperlink"))
                links = doc.element.xpath('//w:hyperlink[@w:anchor="ch02_B01"]')
                self.assertCountEqual(["".join(node.text for node in link.iter(qn("w:t"))) for link in links], ["그래프", "Graph"])
                self.cache = json.loads(json.dumps(self.cache))
                self.assertEqual(body, self.verify(self.run_job(paths, refs, options, local=True), en))

    def test_parent_reuses_a_paper_term_and_takes_priority_over_backreferences(self):
        from handbook.connections import reading_order

        parent = dict(ko="선조체", en="Striatum", definition="일반 설명", easy="예시")
        left = dict(id="C01", ko="배내측 선조체", abbr="DMS", parent=parent)
        right = dict(id="C02", ko="배외측 선조체", abbr="DLS", parent=parent)
        existing = dict(id="C03", ko="선조체", en="striatum", definition="DMS와 DLS가 속합니다.",
                        specialization=5, uses={"P03": {"sense": "연구 대상"}})
        self.assertEqual(reading_order([left, right, existing]), [existing, left, right])
        fresh = reading_order([left, right])
        self.assertEqual(fresh[1:], [left, right])
        self.assertEqual(fresh[0]["uses"], {})
        self.assertEqual(fresh[0]["ko"], "선조체")
        self.assertEqual(reading_order([dict(existing, parent=parent)]), [dict(existing, parent=parent)])

    def test_nested_background_reuses_the_whole_even_if_another_batch_supplies_it(self):
        from handbook.connections import reading_order

        root = dict(ko="그래프", en="graph", definition="점과 선의 모임", easy="노선도")
        parent = dict(ko="트리", en="tree", definition="경로가 하나인 그래프", easy="가계도", parent=root)
        item = dict(id="C01", definition="트리의 일종", easy="예시", precise="설명", parent=parent)
        result = analysis.validate("concepts", {"items": [item]}, {"C01": {}})
        child = dict(result["C01"], ko="이진 트리", id="C01")
        other = dict(id="C02", ko="경로", parent=root)
        paper_term = dict(id="C03", ko="그래프", uses={"P02": {}})
        ordered = reading_order([child, other, paper_term])
        self.assertEqual([entry["ko"] for entry in ordered], ["그래프", "경로", "트리", "이진 트리"])
        self.assertEqual(ordered[0], paper_term)
        self.assertEqual(ordered[2]["uses"], {})
        self.assertEqual(len(reading_order([dict(child, parent=dict(parent, parent=child))])), 2)

    def test_circuit_requires_anatomical_names_and_keeps_paper_entries(self):
        from handbook.circuit import circuit_context
        from handbook.connections import reading_order

        terms = [dict(id="C01", en="Document management system", abbr="DMS"),
                 dict(id="C02", en="General purpose engine", abbr="GPe")]
        self.assertEqual(circuit_context(terms, True), (terms, set()))
        terms[0]["en"] = "Striatum"
        self.assertFalse(circuit_context(terms, True)[1])
        terms[1]["en"] = "Globus pallidus externus"
        terms.append(dict(id="C03", en="Basal ganglia", uses={"P02": {}}))
        entries, ids = circuit_context(terms, True)
        self.assertEqual(ids, {"C01", "C02"})
        self.assertEqual([v["id"] for v in reading_order(entries)], ["C03", "C01", "C02"])

    def test_msn_pair_requires_neural_context_and_preserves_existing_evidence(self):
        from handbook.circuit import pair_msn_terms

        unrelated = [dict(en="Integrated mobile sensor network", abbr="iMSN")]
        self.assertEqual(pair_msn_terms(unrelated, False), unrelated)
        indirect = dict(id="C01", en="Indirect-pathway medium spiny neurons", abbr="iMSNs",
                        uses={"P01": {}}, group="Circuits")
        direct = dict(id="C02", en="Direct medium spiny neuron", abbr="dMSN", uses={"P02": {}})
        entries = [dict(en="Dorsomedial striatum"), dict(en="Dorsolateral striatum"), indirect]
        paired = pair_msn_terms(entries, False)
        self.assertEqual(paired[-2], indirect)
        self.assertEqual(paired[-1]["abbr"], "dMSNs")
        self.assertEqual(paired[-1]["group"], "Circuits")
        self.assertIn("DMS와 DLS", paired[-1]["easy"])
        self.assertTrue(paired[-1]["background"])
        self.assertEqual(paired[-1]["uses"], {})
        self.assertEqual(pair_msn_terms(paired, False), paired)
        self.assertEqual(pair_msn_terms([indirect, direct], True), [indirect, direct])
        self.assertEqual(pair_msn_terms([direct], False)[1]["abbr"], "iMSN")
        self.assertEqual(pair_msn_terms([dict(ko="간접 경로 중형 가시 뉴런")], True)[1]["abbr"], "dMSNs")

    def test_msn_companion_is_indexed_without_an_extra_call_or_paper_attribution(self):
        for en in (False, True):
            with self.subTest(en=en):
                self.cache, self.reader = {}, Reader()
                paths, _, opts = example(self.root / str(en), 1, en)
                import pymupdf
                with pymupdf.open(paths[0]) as pdf:
                    pdf.new_page().insert_text((48, 55), "Indirect medium spiny neurons (iMSNs)")
                    pdf.saveIncr()
                call = self.reader.call

                def respond(prompt, system, max_tokens):
                    data = json.loads(call(prompt, system, max_tokens))
                    if system.startswith("HB:paper"):
                        data["terms"] = [dict(ko="간접 경로 중형 가시 뉴런", en="indirect medium spiny neurons",
                                              source="iMSNs", abbr="iMSNs", sense="Striatal neurons")]
                    return json.dumps(data)

                with patch.object(self.reader, "call", respond):
                    result = self.run_job(paths, [], opts)
                body = self.verify(result, en)["02"]
                sections = body.split("Term and abbreviation index" if en else "용어·약어 찾아보기")
                heading = "direct medium spiny neurons · dMSNs" if en else "dMSNs · direct medium spiny neurons"
                before, background = sections[0].split(heading)
                self.assertIn("iMSNs", before)
                self.assertIn("[1]", before)
                self.assertNotIn("[1]", background)
                self.assertIn("[Background]" if en else "[배경지식]", background)
                self.assertIn("dMSNs", sections[1])
                doc = Document(self.root / result["files"][0]["filename"])
                captions = doc.element.xpath("//w:hyperlink[@w:anchor='ch02_BG_dMSN']")
                labels = ["dMSNs", "direct medium spiny neurons"]
                if en:
                    labels.append("직접 경로 중형 가시 뉴런")
                self.assertCountEqual([link.findtext(".//" + qn("w:t")) for link in captions], labels)
                if not en:
                    self.assertEqual(body.count("직접 경로 중형 가시 뉴런"), 1)
                calls = [payload for stage, payload, _ in self.reader.calls if stage == "HB:concepts"]
                self.assertEqual([len(c["items"]) for c in calls], [1])
                self.assertEqual(self.verify(self.run_job(paths, [], opts, local=True), en)["02"], body)

    def test_circuit_is_bilingual_follows_the_terms_and_handles_a_missing_image(self):
        import pymupdf

        for en in (False, True):
            with self.subTest(en=en):
                self.reader, self.cache = Reader(), {}
                args = example(self.root / str(en), 1, en)
                with pymupdf.open(args[0][0]) as pdf:
                    pdf.new_page().insert_text((50, 50), "DMS DLS GPe")
                    pdf.saveIncr()
                base = self.reader.call

                def respond(prompt, system, max_tokens):
                    value = json.loads(base(prompt, system, max_tokens))
                    if system.startswith("HB:paper"):
                        value["terms"] = [
                            dict(ko=ko, en=name, source=abbr, abbr=abbr, sense=sentence)
                            for ko, name, abbr, sentence in [
                                ("배내측 선조체", "Dorsomedial striatum", "DMS", "DMS sends signals to GPe."),
                                ("배외측 선조체", "Dorsolateral striatum", "DLS", "GPe sends signals to DLS."),
                                ("외측 창백핵", "External globus pallidus", "GPe", "A separate region.")]]
                    if system.startswith("HB:concepts"):
                        self.assertEqual("For Korean prose" in system, not en)
                    return json.dumps(value)

                with patch.object(self.reader, "call", respond):
                    manifest = self.run_job(*args)
                self.assertEqual(sum(c[0] == "HB:concepts" for c in self.reader.calls), 1)
                body = self.verify(manifest, en)["02"]
                target = self.root / manifest["files"][0]["filename"]
                doc = Document(target)
                titles = [p.text for p in doc.paragraphs if p.style.name == "Heading 2"]
                self.assertEqual(titles[:2], ["basal ganglia", "striatum"] if en else ["기저핵", "선조체"])
                self.assertEqual(len(doc.inline_shapes), 1)
                picture = next(i for i, p in enumerate(doc.paragraphs) if p._p.xpath(".//w:drawing"))
                self.assertGreater(picture, next(i for i, p in enumerate(doc.paragraphs) if p.text == titles[4]))
                self.assertIn("GPe", doc.inline_shapes[0]._inline.docPr.get("descr"))
                self.assertIn("In mice" if en else "생쥐의 뇌에서", body)
                self.assertEqual(body.count("GPe sends signals to DLS."), 1)
                if en:
                    self.assertIn("Dorsomedial striatum · DMS", titles)
                else:
                    for ko, name, abbr in (("배내측 선조체", "Dorsomedial striatum", "DMS"),
                                           ("배외측 선조체", "Dorsolateral striatum", "DLS"),
                                           ("외측 창백핵", "External globus pallidus", "GPe")):
                        key = f"{abbr} · {name}"
                        position = next(i for i, p in enumerate(doc.paragraphs) if p.text == key)
                        gloss = doc.paragraphs[position + 1]
                        self.assertEqual(gloss.text, ko)
                        self.assertTrue(gloss.paragraph_format.keep_with_next)
                        self.assertEqual(gloss.runs[0].font.size.pt, 10)
                        self.assertEqual("".join(p.text for p in doc.paragraphs).count(ko), 1)
                        self.assertIn(name, body.split("용어·약어 찾아보기")[-1])
                        self.assertIn(abbr, body.split("용어·약어 찾아보기")[-1])
                with patch("handbook.word.circuit_diagram", side_effect=RuntimeError("missing font")):
                    retry = self.verify(self.run_job(*args, local=True), en)
                self.assertEqual(len(Document(target).inline_shapes), 0)
                self.assertEqual(body.replace("\n\n", "\n", 1), retry["02"])

    def test_korean_terms_keep_sources_and_distinguish_ambiguous_acronyms(self):
        from handbook.terminology import display_terms

        def concept(code, ko, en, abbr):
            return dict(id=code, ko=ko, en=en, abbr=abbr, uses={})

        original = "외측 창백핵으로 가는 신호"
        terms = [
            concept("C01", "외측 창백핵", "external globus pallidus", "GPe"),
            concept("C02", "배내측 선조체", "dorsomedial striatum", "DMS"),
            concept("C03", "선조체", "striatum", ""),
            concept("C04", "평균의 표준오차", "standard error of the mean", "SEM"),
            concept("C05", "주사 전자 현미경", "scanning electron microscope", "SEM"),
        ]
        terms[0].update(definition="외측 창백핵(GPe)은 기저핵에 속합니다. 논문에서는 외측 창백핵을 GPe라고 줄여 씁니다.",
                        uses={"P01": {"sense": "배내측 선조체(DMS)에서 외측 창백핵으로 향합니다."}})
        paper = dict(title=original, filename=original + ".pdf", finding=original,
                     quotes=[dict(quote=original, page=3)])
        source = dict(en=False, concepts=terms, overview={}, methods=[], papers=[paper], reading=[paper],
                      projects=[dict(name="GPe(외측 창백핵)과 배내측 선조체의 차이")],
                      profile={"assigned_project": original}, review={"comment": original})
        rendered = display_terms(source)
        self.assertEqual(rendered["concepts"][0]["definition"], "GPe는 기저핵에 속합니다.")
        self.assertEqual(rendered["concepts"][0]["uses"]["P01"]["sense"], "DMS에서 GPe로 향합니다.")
        self.assertNotIn("display", rendered["concepts"][2])
        for index in [3, 4]:
            self.assertEqual(rendered["concepts"][index]["display"], terms[index]["en"])
        self.assertEqual(rendered["projects"][0]["name"], "GPe와 DMS의 차이")
        self.assertEqual(rendered["reading"][0]["finding"], "GPe로 가는 신호")
        self.assertEqual(source["papers"][0]["finding"], original)
        for field in ("title", "filename", "quotes"):
            self.assertEqual(rendered["papers"][0][field], source["papers"][0][field])
        self.assertEqual(rendered["profile"], source["profile"])
        self.assertEqual(rendered["review"], source["review"])

    def test_incomplete_or_cited_background_is_ignored_without_losing_the_term(self):
        parent = dict(ko="비율", en="Proportion", definition="부분과 전체를 비교합니다.")
        for value in (None, ["bad"], parent, dict(parent, easy="P01 결과입니다."),
                      dict(parent, easy="결과입니다 [1].")):
            item = dict(id="C01", definition="정확도", easy="예시", precise="설명", parent=value)
            term = analysis.validate("concepts", {"items": [item]}, {"C01": {}})["C01"]
            self.assertNotIn("parent", term)
            self.assertEqual(term["definition"], item["definition"])

    def test_concept_rating_is_optional_and_recent_sessions_need_no_new_calls(self):
        for value in [True, None, 0, "1", 6, []]:
            item = dict(id="C01", definition="a", easy="b", precise="c", specialization=value)
            self.assertNotIn("specialization", analysis.validate("concepts", {"items": [item]}, {"C01": {}})["C01"])
        args = example(self.root / "cached", 1)
        call = self.reader.call
        keys = {}

        def capture(prompt, system, max_tokens):
            if system.startswith("HB:concepts"):
                keys["new"] = analysis.fingerprint([system, prompt])
                for name, task in (("old", analysis._PLAIN_CONCEPTS), ("ranked", analysis._RANKED_CONCEPTS),
                                   ("parent", analysis._PARENT_CONCEPTS), ("bilingual", analysis._BILINGUAL_CONCEPTS)):
                    keys[name] = analysis.fingerprint([system.replace(analysis.TASKS["concepts"], task), previous_prompt(prompt)])
            return call(prompt, system, max_tokens)

        with patch.object(self.reader, "call", capture):
            self.run_job(*args)
        cache = self.cache["responses"]
        terms = cache.pop(keys["new"])
        for name in ("old", "ranked", "parent", "bilingual"):
            cache[keys[name]] = terms
            restored = self.run_job(*args, local=True)
            self.assertFalse(restored["needs_api"])
            self.verify(restored)
            cache.pop(keys[name])

    def test_connected_glossary_keeps_all_levels_together_without_model_calls_for_figures(self):
        for en in (False, True):
            with self.subTest(en=en):
                self.reader = Reader()
                self.cache = {}
                args = example(self.root / ("math" if en else "images"), 1, en)
                base = self.reader.call
                relation = "A tree cannot contain a cycle." if en else "이 연구의 중앙값은 픽셀 단위로 측정한 길이를 요약합니다."

                def paired(prompt, system, max_tokens):
                    value = json.loads(base(prompt, system, max_tokens))
                    if system.startswith("HB:paper"):
                        value["terms"][0].update(sense=relation, tier="advanced")
                        value["terms"].append(dict(source="tree" if en else "pixels", en="Tree" if en else "Pixels",
                                                   ko="트리" if en else "픽셀", tier="basic",
                                                   sense="The study graph." if en else "길이의 단위입니다."))
                    if system.startswith("HB:concepts"):
                        self.assertNotIn('"tier"', prompt)
                        self.assertIn("specialization", system)
                        value["items"][0]["specialization"] = 5
                        value["items"][1] = dict(
                            id=value["items"][1]["id"], specialization=1,
                            definition="A tree connects points by unique paths." if en else "픽셀은 영상을 이루는 작은 점입니다.",
                            easy="Imagine branches." if en else "바둑판의 한 칸과 비슷합니다.",
                            precise="There is only one route between any two points." if en else "길이를 칸 수로 잴 수 있습니다.")
                    return json.dumps(value)

                with patch.object(self.reader, "call", paired):
                    manifest = self.run_job(*args)
                self.assertEqual(Counter(stage for stage, *_ in self.reader.calls),
                                 {"HB:paper": 1 + len(args[1]), "HB:concepts": 1, "HB:methods": 1,
                                  "HB:overview": 1, "HB:foundations": 1})
                body = self.verify(manifest, en)["02"]
                self.assertEqual(body.count(relation), 1)
                self.assertIn(relation + "\xa0[1]", body)
                target = self.root / manifest["files"][0]["filename"]
                doc = Document(target)
                self.assertEqual(len(doc.inline_shapes), 1)
                headings = [p.text.split("\xa0[")[0] for p in doc.paragraphs
                            if p._p.xpath("w:bookmarkStart[starts-with(@w:name,'ch02_C')]")]
                self.assertEqual(headings[:2], ["Tree", "Cycle"] if en else ["픽셀", "중앙값"])
                picture = next(i for i, p in enumerate(doc.paragraphs) if p._p.xpath(".//w:drawing"))
                self.assertGreater(picture, next(i for i, p in enumerate(doc.paragraphs) if p.text == headings[1]))
                self.assertFalse(set(headings) & {"기초", "핵심", "심화", "Foundations", "Core concepts", "Advanced concepts"})
                paragraph = next(p for p in doc.paragraphs if relation in p.text)
                self.assertCountEqual(paragraph._p.xpath("w:hyperlink/@w:anchor"),
                                      ["ch02_C01", "ch02_C02", "ch00_P01"])
                with patch("handbook.word.diagram", side_effect=RuntimeError("missing font")):
                    retry = self.verify(self.run_job(*args, local=True), en)
                self.assertEqual(body.replace("\n\n", "\n", 1), retry["02"])
                self.assertEqual(len(Document(target).inline_shapes), 0)

    def test_connections_require_a_shared_paper_and_unambiguous_explanation(self):
        from handbook.connections import connections, diagram, overview

        def term(key, name, pid, text, abbr=""):
            return dict(id=key, en=name, abbr=abbr, uses={pid: {"sense": text}})

        papers = [{"id": "P01"}, {"id": "P02"}]
        left = term("A", "Vertices", "P01", "Edges join vertices.")
        right = term("B", "Edges", "P02", "Edges join vertices.")
        self.assertFalse(connections([left, right], papers))
        right["uses"] = left["uses"].copy()
        edges = connections([left, right], papers)
        self.assertEqual(len(edges), 1)
        self.assertEqual(set(edges[0].terms), {"A", "B"})
        right = term("B", "Edges", "P01", "In this graph.", "ABC")
        for text in ("Vertices and edges", "Vertices, edges", "Vertices. Edges connect them.",
                     "Vertices belong to hedges.", "Vertices belong to ABC."):
            left["uses"]["P01"]["sense"] = text
            duplicate = term("C", "Something else", "P01", "", "ABC")
            self.assertFalse(connections([left, right, duplicate], papers), text)
        other = term("C", "Paths", "P01", "Paths connect vertices.")
        left["uses"]["P01"]["sense"] = "Edges join vertices."
        edges = connections([left, other, right], papers)
        keys, group = overview(edges, {"A": "Vertices", "B": "Edges", "C": "Paths"}, set(), "Paths in a graph")
        self.assertEqual(keys[0], "A")
        self.assertEqual(len(group), 2)
        self.assertTrue(diagram(["Vertices", "Edges", "Paths"]).startswith(b"\x89PNG"))
        self.assertIsNone(diagram(["A" * 100, "Short"]))

    def test_legacy_terms_keep_the_explanation_without_method_tags_or_quiz(self):
        paths, _, options = example(self.root / "terms", 1)
        call = self.reader.call
        keys = {}

        def capture(prompt, system, max_tokens):
            value = json.loads(call(prompt, system, max_tokens))
            if system.startswith("HB:paper"):
                for method in value["methods"]:
                    method["use"] = "타일 변의 길이와 중앙값을 구합니다."
            if system.startswith("HB:concepts"):
                prefix = system.split(analysis.CITATION_GUIDANCE, 1)[0]
                old = (prefix + analysis.READING_GUIDANCE + "\n" + analysis.CITATION_GUIDANCE
                       + "\n" + analysis._PREVIOUS_TASKS["concepts"])
                keys["old"] = analysis.fingerprint([old, previous_prompt(prompt)])
                keys["new"] = analysis.fingerprint([system, prompt])
            return json.dumps(value)

        with patch.object(self.reader, "call", capture):
            self.run_job(paths, [], options)
        cache = self.cache["responses"]
        terms = cache.pop(keys["new"])
        self.assertEqual(set(terms["C01"]), {"definition", "easy", "precise", "importance"})
        terms["C01"].update(search="median statistics", check="중앙값을 구할 수 있나요?",
                            example="1, 3, 9의 중앙값은 3입니다.", prerequisite="선수 지식 목록")
        cache[keys["old"]] = terms
        body = self.verify(self.run_job(paths, [], options, local=True))
        self.assertIn("1, 3, 9의 중앙값은 3입니다.", body["02"])
        self.assertNotRegex(body["02"], "ImageJ|median statistics|구할 수 있나요|선수 지식 목록")
        self.assertIn("ImageJ", body["03"])
        self.assertNotIn("스스로 점검", body["04"])

    def test_reader_directions_do_not_replace_or_erase_evidence(self):
        from handbook.terminology import display_terms

        direction = ("보상 가치가 유지된 경우와 낮아진 경우의 반응 수를 먼저 보고, "
                     "칼슘 신호 그래프의 시간 기준이 어느 사건인지 확인한다.")
        fact = "연구진은 반응 수를 비교했다."
        paper = dict(title=direction, finding=direction + " " + fact, quotes=[dict(quote=direction, page=1)])
        data = dict(en=False, concepts=[], methods=[], projects=[], papers=[paper], overview={})
        result = display_terms(data, abbreviate=False)["papers"][0]
        self.assertEqual(result["finding"], fact)
        self.assertEqual(result["title"], direction)
        self.assertEqual(result["quotes"], paper["quotes"])
        self.assertEqual(paper["finding"], direction + " " + fact)

    def test_explanations_keep_questions_and_user_input_on_new_and_cached_runs(self):
        call = self.reader.call
        for en in (False, True):
            with self.subTest(en=en):
                self.cache = {}
                args = example(self.root / str(en), 1, en)
                note = "Please send the agenda." if en else "면담 일정을 알려 주세요."
                args[2]["professor_instructions"] = note
                directive = "Imagine two paths." if en else "두 길을 떠올려 보세요."
                caution = "Check the result." if en else "결과를 확인해야 합니다."
                keys = {}

                def verbose(prompt, system, max_tokens):
                    self.assertIn(analysis._PROSE, system)
                    self.assertNotIn("advisor questions", system)
                    self.assertNotIn("first meeting", system)
                    self.assertNotIn('"questions"', system)
                    kind = system.splitlines()[0].split(":")[1]
                    body = analysis._BILINGUAL_CONCEPTS if en and kind == "concepts" else analysis._TASK_BODIES[kind]
                    old = system.split(analysis._PROSE, 1)[0] + analysis._OLD_PROSE + (
                        analysis._OLD_OVERVIEW if kind == "overview" else body)
                    keys[analysis.fingerprint([system, prompt])] = analysis.fingerprint([old, previous_prompt(prompt)])
                    raw = json.loads(call(prompt, system, max_tokens))
                    kind = system.splitlines()[0]
                    if kind == "HB:overview":
                        raw["intro"] += " " + directive
                    elif kind == "HB:paper":
                        raw["question"] += " " + directive
                    elif kind in ("HB:concepts", "HB:methods"):
                        key = "easy" if kind == "HB:concepts" else "caution"
                        raw["items"][0][key] += " " + caution
                    return json.dumps(raw)

                with patch.object(self.reader, "call", verbose):
                    first = self.verify(self.run_job(*args), en)
                self.cache["responses"] = {keys[k]: v for k, v in self.cache["responses"].items()}
                overview = next(v for v in self.cache["responses"].values() if "intro" in v)
                self.assertNotIn("questions", overview)
                overview["questions"] = ["Old advisor question?"]
                with patch("handbook.analysis._read_pages", side_effect=AssertionError):
                    self.assertEqual(self.verify(self.run_job(*args, local=True), en), first)
                self.assertTrue(self.cache["analysis_complete"])
                self.assertIn(note, first["01"])
                self.assertIn("Research in the papers" if en else "논문에서 확인한 연구 흐름", first["01"])
                self.assertIn("A cycle returns" if en else "세 번째 사람", first["02"])
                self.assertIn("The contradiction depends" if en else "배율이 다르면", first["03"])
                self.assertIn("?", first["04"])
                doc = Document(self.root / ("Your Lab Handbook.docx" if en else "우리 연구실 사용설명서.docx"))
                self.assertNotIn(directive, "\n".join(p.text for p in doc.paragraphs))
                self.assertNotIn(caution, "".join(first.values()))

    def test_previous_session_restores_without_paying_again_or_showing_old_writing_prompts(self):
        args = example(self.root / "sources", 1, True)
        previous_keys, recent_keys = {}, {}
        call = self.reader.call

        def collect(prompt, system, max_tokens):
            kind = system.splitlines()[0].split(":")[1]
            self.assertNotIn("Use reflective questions", system)
            self.assertNotIn('"check"', system)
            self.assertNotIn('"search"', system)
            self.assertIn(analysis.CITATION_GUIDANCE, system)
            self.assertNotIn("what to explain afterwards", system)
            if kind == "foundations":
                return call(prompt, system, max_tokens)
            prefix = system.split(analysis.CITATION_GUIDANCE, 1)[0]
            previous = prefix + analysis._PREVIOUS_TASKS.get(kind, analysis.TASKS[kind])
            previous_keys[analysis.fingerprint([system, prompt])] = analysis.fingerprint([previous, previous_prompt(prompt)])
            task = analysis._PREVIOUS_TASKS.get(kind, analysis.TASKS[kind])
            if kind == "paper":
                self.assertNotIn("tier", system)
                task = analysis._TIERED_PAPER
            recent = prefix + analysis.READING_GUIDANCE + "\n" + task
            recent_keys[analysis.fingerprint([system, prompt])] = analysis.fingerprint([recent, previous_prompt(prompt)])
            return call(prompt, system, max_tokens)

        with patch.object(self.reader, "call", collect):
            self.run_job(*args)
        current = {k: v for k, v in self.cache["responses"].items() if k in recent_keys}
        self.cache.pop("include_foundations")
        self.cache["responses"] = {recent_keys[key]: value for key, value in current.items()}
        with patch("handbook.analysis._read_pages", side_effect=AssertionError):
            self.verify(self.run_job(*args, local=True), True)
        self.cache["responses"] = {previous_keys[key]: value for key, value in current.items()}
        for value in self.cache["responses"].values():
            if isinstance(value, dict) and "finding" in value:
                value.pop("connection", None)
                value["explain"] = "Explain this in your own words."
        self.cache = json.loads(json.dumps(self.cache))
        with patch("handbook.analysis._read_pages", side_effect=AssertionError):
            body = self.verify(self.run_job(*args, local=True), True)
        self.assertNotIn("Locate the assumption", body["04"])
        self.assertNotIn("Check uniqueness", body["03"])
        self.assertIn("proof by contradiction", body["03"])
        self.assertIn("The contradiction depends on the assumption that a tree has no cycles.", body["03"])
        self.assertTrue(self.cache["analysis_complete"])

    def test_method_prose_cites_each_paper_once_and_keeps_verified_pages_in_references(self):
        args = (["first.pdf", "second.pdf"], [], dict(language="ko"))
        texts = {name: ["Measuring tile edges in simulated images with 1 percent noise"] +
                 ["Introduction"] * i + [f"Methods\nWe used ImageJ {version} to measure area."]
                 for i, (name, version) in enumerate(zip(args[0], ["1.53t", "1.54f"]))}
        call = self.reader.call
        keys = {}

        def respond(prompt, system, max_tokens):
            data = json.loads(call(prompt, system, max_tokens))
            if system.startswith("HB:paper"):
                for m in data["methods"]:
                    m.update(use="반복하지 않을 요약", evidence="We used ImageJ", spec="")
            if system.startswith("HB:methods"):
                self.assertNotIn('"difficulty"', system)
                old = system.replace(analysis.TASKS["methods"], analysis._GROUPED_METHODS)
                keys["old"] = analysis.fingerprint([old, previous_prompt(prompt)])
                keys["new"] = analysis.fingerprint([system, prompt])
            return json.dumps(data)

        with patch("handbook.analysis._read_pages", side_effect=texts.__getitem__), patch.object(self.reader, "call", respond):
            result = self.run_job(*args)
        body = self.verify(result)
        self.assertIn("연구실 논문 2편 중 2편 [1] [2]", body["03"].replace("\u00a0", " "))
        self.assertNotRegex(body["03"], r"반복하지 않을 요약|1\.53t|1\.54f|원문 PDF")
        self.assertIn("2쪽  ImageJ (1.53t)", body["00"])
        self.assertIn("3쪽  ImageJ (1.54f)", body["00"])
        doc = Document(self.root / result["files"][0]["filename"])
        notes = [p for p in doc.paragraphs if p.text.startswith("원문 PDF")]
        self.assertEqual([p._p.xpath("w:hyperlink/@w:anchor") for p in notes], [["ch03_M01"], ["ch03_M01"]])
        cache = self.cache["responses"]
        cache[keys["old"]] = cache.pop(keys["new"])
        cache[keys["old"]]["M01"].update(prerequisite="픽셀과 축척", difficulty="입문. 좌표를 읽는다.", output="픽셀 수")
        restored = self.verify(self.run_job(*args, local=True))
        self.assertNotRegex(restored["03"], "선행지식|난이도|픽셀과 축척|좌표를 읽는다")
        self.assertIn("픽셀 수", restored["03"])
        self.assertEqual(body["00"], restored["00"])

    def test_method_groups_keep_table_links_counts_and_justified_body_in_both_languages(self):
        names = ["ImageJ", "ANOVA", "timed task", "Prism", "Spearman", "SVM", "second task"]
        expected = ["timed task", "second task", "ANOVA", "Spearman", "ImageJ", "Prism", "SVM"]
        for en in (False, True):
            with self.subTest(en=en):
                self.reader, self.cache = Reader(), {}
                call = self.reader.call
                old_keys = {}
                text = "Measuring tile edges in simulated images with 1 percent noise\nMethods\n" + "\n".join(
                    f"We used {name} to compare conditions." for name in names)

                def respond(prompt, system, max_tokens):
                    data = json.loads(call(prompt, system, max_tokens))
                    if system.startswith("HB:paper"):
                        data["methods"] = [dict(name=name, category="measurement" if "task" in name else "",
                                                use="Compare conditions", evidence=f"We used {name} to compare conditions.")
                                           for name in names]
                    if system.startswith("HB:methods"):
                        old = system.replace(analysis.TASKS["methods"], analysis._UNGROUPED_METHODS)
                        old_keys[analysis.fingerprint([system, prompt])] = analysis.fingerprint([old, previous_prompt(prompt)])
                        for row in data["items"]:
                            row["family"] = "experimental" if row["id"] in ("M03", "M07") else "statistics"
                    return json.dumps(data)

                args = (["sample.pdf"], [], dict(language="en" if en else "ko"))
                with patch("handbook.analysis._read_pages", return_value=[text]), patch.object(self.reader, "call", respond):
                    result = self.run_job(*args)
                body = self.verify(result, en)
                self.assertEqual(len(old_keys), 2)
                doc = Document(self.root / result["files"][0]["filename"])
                chapter = body["03"].splitlines()
                headings = [p.text for p in doc.paragraphs if p.style.name == "Heading 2" and p.text in chapter]
                self.assertEqual(headings[1:5], ["Experimental techniques", "Statistics", "Software", "Analysis methods and models"]
                                 if en else ["실험 기법", "통계", "프로그램", "분석 방법과 모델"])
                self.assertEqual([p.text for p in doc.paragraphs if p.style.name == "Heading 3" and p.text in names], expected)
                self.assertEqual([row.cells[0].text for row in doc.tables[0].rows[1:]], expected)
                self.assertEqual(body["03"].count("1 of 1 lab papers" if en else "연구실 논문 1편 중 1편"), len(names))
                for row, name in zip(doc.tables[0].rows[1:], expected):
                    self.assertEqual(row.cells[0].paragraphs[0]._p.xpath("w:hyperlink/@w:anchor"),
                                     [f"ch03_M{names.index(name)+1:02}"])
                self.assertTrue(doc.paragraphs[3]._p.xpath("w:pPr/w:jc[@w:val='both']"))
                self.assertFalse(doc.element.xpath("//w:tbl//w:jc[@w:val='both']"))
                for i, paragraph in enumerate(doc.paragraphs):
                    if paragraph.style.name.startswith("Heading") or i < 2:
                        self.assertFalse(paragraph._p.xpath("w:pPr/w:jc[@w:val='both']"))
                responses = self.cache["responses"]
                for key, old in old_keys.items():
                    saved = responses.pop(key)
                    for record in saved.values():
                        record.pop("family", None)
                    responses[old] = saved
                restored = self.run_job(*args, local=True)
                self.assertFalse(restored["needs_api"])
                self.assertEqual(body["03"], self.verify(restored, en)["03"])

    def test_transport_system_translation_depends_on_context(self):
        term = dict(ko="이동 수단", en="Transport system", definition="이동 수단은 세포막을 통한 물질 이동에 관여한다.",
                    easy="이동 수단은 세포 안팎을 연결한다.")
        entry = analysis._background(term)
        self.assertEqual(entry["ko"], "막 수송 시스템")
        self.assertTrue(entry["definition"].startswith("막 수송 시스템은 "))
        self.assertTrue(entry["easy"].startswith("막 수송 시스템은 "))
        self.assertEqual(analysis._background(dict(term, definition="대중교통과 도로를 포함한다."))["ko"], "이동 수단")

    def test_method_family_normalization_and_unknown_categories(self):
        from handbook.software import method_group

        for name, category, family, expected in [
            ("iCycler IQ Real-Time PCR detection system", "software", "software", "equipment"),
            ("Real-time PCR system software", "software", "software", "software"),
            ("Confocal microscope", "실험", "experimental", "equipment"),
            ("EthoVision XT", "행동 분석", "", "software"), ("Image J", "영상 분석", "", "software"),
            ("CoLocalizer Pro", "영상 분석", "", "software"), ("measurement", "실험 기법", "", "experimental"),
            ("A package", "Statistical software", "", "software"), ("a proof", "Proof", "", "theory"),
            ("custom", "", "software", "software"), ("device", "장비", "", "equipment"),
            ("other", "", "invalid", "other")]:
            with self.subTest(name=name):
                self.assertEqual(method_group(dict(name=name, category=category, family=family)), expected)

    def test_fallback_references_and_local_recovery(self):
        args = example(self.root / "sources")
        render = handbook.render_chapter

        def broken_refs(number, *rest):
            if number == "00":
                raise ValueError
            render(number, *rest)

        with patch.object(handbook, "render_chapter", broken_refs):
            body = self.verify(self.run_job(*args))
        self.assertNotIn("00", body)
        self.assertIn("출처 목록", body["04"])
        self.assertIn("PDF p. 31", body["04"])
        self.reader.calls.clear()
        body = self.verify(self.run_job(*args, local=True))
        self.assertNotIn("출처 목록", body["04"])
        self.assertIn("참고 문헌", body["00"])
        self.assertEqual(self.reader.calls, [])

    def test_partial_chapter_and_atomic_recovery_are_local(self):
        args = example(self.root / "sources")
        original = handbook.render_chapter

        def partial(n, *rest):
            original(n, *rest)
            if n == "03":
                raise OSError("private path")

        with patch.object(handbook, "render_chapter", partial):
            result = self.run_job(*args)
        self.assertEqual(next(c for c in result["chapters"] if c["id"] == "03")["error"], "render_failed")
        self.assertFalse(result["needs_api"])
        self.assertEqual(self.states[0]["chapters"][0]["status"], "ready")
        self.assertEqual(self.states[0]["files"][0]["status"], "pending")
        body = self.verify(result)
        self.assertEqual(len(body), 4)
        self.assertNotIn("연구 방법과 분석 도구", "\n".join(body.values()))
        dest = self.root / result["files"][0]["filename"]
        before = dest.read_bytes()
        self.cache = json.loads(json.dumps(self.cache))
        with patch("handbook.analysis._read_pages", side_effect=AssertionError):
            with patch.object(handbook, "validate_document", side_effect=OSError):
                failed = self.run_job(*args, local=True)
            self.assertEqual(failed["files"][0]["error"], "render_failed")
            self.assertEqual(before, dest.read_bytes())
            body = self.verify(self.run_job(*args, local=True))
        self.assertIn("연구 방법과 분석 도구", body["03"])
        with ZipFile(dest) as z:
            self.assertIn(b'w:anchor="ch03_M01"', z.read("word/document.xml"))
        self.assertEqual(list(self.root.glob("*.docx")), [dest])
        self.assertFalse(list(self.root.glob("*.zip")))

    def test_failed_model_section_only_retries_that_batch(self):
        args = example(self.root / "papers")
        call = self.reader.call

        def fail_methods(prompt, system, max_tokens):
            if system.startswith("HB:methods"):
                raise TimeoutError("sensitive data")
            return call(prompt, system, max_tokens)

        with patch.object(self.reader, "call", fail_methods):
            result = self.run_job(*args)
        self.assertEqual(next(c for c in result["chapters"] if c["id"] == "03")["error"], "provider_timeout")
        self.assertNotIn("sensitive", str(result))
        self.assertEqual(len(self.verify(result)), 4)
        self.reader.calls.clear()
        self.assertEqual(len(self.verify(self.run_job(*args))), 5)
        self.assertEqual([v[0] for v in self.reader.calls], ["HB:methods"])

    def test_truncated_batch_splits_and_successful_fragments_survive_retry(self):
        args = example(self.root / "papers", 1)
        call = self.reader.call
        concepts = []

        def truncated(prompt, system, max_tokens):
            value = json.loads(call(prompt, system, max_tokens))
            if system.startswith("HB:paper"):
                value["terms"].append(dict(source="pixels", ko="픽셀", en="Pixels",
                                           sense="길이에 쓰인 단위", tier="basic"))
            if system.startswith("HB:concepts"):
                ids = list(json.loads(prompt)["items"])
                concepts.append(ids)
                if len(ids) > 1:
                    return '{"items": ['
                if ids == ["C02"] and len(concepts) == 3:
                    raise TimeoutError
            return json.dumps(value)

        with patch.object(self.reader, "call", truncated):
            result = self.run_job(*args)
            self.assertEqual(result["chapters"][0]["error"], "provider_timeout")
            self.assertNotIn("02", self.verify(result))
            self.cache = json.loads(json.dumps(self.cache))
            self.reader.calls.clear()
            restored = self.verify(self.run_job(*args))
        self.assertEqual(concepts, [["C01", "C02"], ["C01"], ["C02"], ["C02"]])
        self.assertEqual([v[0] for v in self.reader.calls], ["HB:concepts"])
        self.assertIn("배경지식과 용어", restored["02"])

    def test_truncated_method_tail_and_partial_concepts_keep_verified_work(self):
        paths, _, opts = example(self.root / "partial-tail", 1)
        call = self.reader.call
        requests = []
        tails = []

        def respond(prompt, system, max_tokens):
            if system.startswith("HB:method_tail"):
                tails.append(json.loads(prompt)["listed"])
                if len(tails) == 1:
                    return '{"methods":[{"name":"CellProfiler","use":"unknown","evidence":"CellProfiler"}]}'
                return '{"methods":[]}'
            data = json.loads(call(prompt, system, max_tokens))
            if system.startswith("HB:paper"):
                data["terms"].append(dict(source="pixels", ko="픽셀", en="Pixels", sense="길이 단위"))
                records = data.pop("methods")
                return ('\ufeff\nHere is your answer:\n``` JSON\n' + json.dumps(data)[:-1] +
                        ', "methods": [ ' + json.dumps(records[0]) + ', {"name":"CellProfiler", "evidence":"')
            if system.startswith("HB:concepts"):
                requests.append(list(json.loads(prompt)["items"]))
                if len(requests) == 1:
                    return '{"items": [' + json.dumps(data["items"][0]) + ', {"id": "C02", "easy": "cut'
            return "\n``` json\n" + json.dumps(data) + "\n```\nDone."

        with patch.object(self.reader, "call", respond):
            result = self.run_job(paths, [], opts)
        self.assertTrue(result["needs_api"])
        self.assertIn(dict(stage="methods", paper=1, reason="partial_methods"), result["warnings"])
        self.assertEqual(requests, [["C01", "C02"], ["C02"]])
        self.assertEqual(sum(stage == "HB:paper" for stage, *_ in self.reader.calls), 1)
        body = self.verify(result)
        self.assertIn("ImageJ", body["03"])
        self.assertNotIn("CellProfiler", body["03"])
        self.cache = json.loads(json.dumps(self.cache))
        self.reader.calls.clear()
        with patch.object(self.reader, "call", respond):
            restored = self.run_job(paths, [], opts)
        self.assertFalse(restored["needs_api"])
        self.assertEqual(tails, [["ImageJ"], ["ImageJ"]])
        self.assertFalse(self.reader.calls)
        self.assertEqual(body, self.verify(self.run_job(paths, [], opts, local=True)))

    def test_interrupted_method_recovery_preserves_only_verified_rows_until_retry(self):
        paths, _, opts = example(self.root / "twice-cut", 1)
        original = self.reader.call
        tails = []
        valid = dict(name="median", use="측정값의 대표값", category="통계", evidence="The median measured length")
        invalid = dict(name="CellProfiler", use="측정", evidence="CellProfiler")

        def respond(prompt, system, max_tokens):
            if system.startswith("HB:method_tail"):
                self.assertEqual(max_tokens, 4096)
                tails.append(json.loads(prompt)["listed"])
                if len(tails) == 1:
                    return json.dumps(dict(methods=[valid, invalid, valid]))[:-2] + ', {"name":"unfinished'
                if len(tails) == 2:
                    raise TimeoutError()
                return '{"methods":[]}'
            raw = original(prompt, system, max_tokens)
            if system.startswith("HB:paper"):
                data = json.loads(raw)
                data.pop("methods")
                return json.dumps(data)[:-1] + ', "methods": [{"name":"unfinished'
            return raw

        with patch.object(self.reader, "call", respond):
            first = self.run_job(paths, [], opts)
            self.assertTrue(first["needs_api"])
            self.assertIn(dict(stage="methods", paper=1, reason="partial_methods"), first["warnings"])
            self.assertIn(dict(stage="methods", paper=1, reason="json_parse_failure"), first["warnings"])
            self.assertEqual(tails, [[]])
            self.assertEqual(Counter(s for s, *_ in self.reader.calls),
                             {"HB:paper": 1, "HB:concepts": 1, "HB:overview": 1, "HB:foundations": 1})
            body = self.verify(first)
            self.assertIn("median", body["03"])
            self.assertIn("아직 완성되지 않았습니다", body["03"])
            self.assertNotIn("CellProfiler", body["03"])
            self.assertNotIn("unfinished", json.dumps(self.cache))
            self.cache = json.loads(json.dumps(self.cache))
            self.reader.calls.clear()
            with patch("handbook.analysis._read_pages", side_effect=AssertionError):
                second = self.run_job(paths, [], opts)
                self.assertTrue(second["needs_api"])
                self.assertEqual(body, self.verify(second))
                self.assertFalse(self.reader.calls)
                final = self.run_job(paths, [], opts)
            self.assertFalse(final["needs_api"])
            self.assertEqual(tails, [[], ["median"], ["median"]])
            self.assertEqual([s for s, *_ in self.reader.calls], ["HB:methods"])
            restored = self.verify(final)
            self.assertNotIn("아직 완성되지 않았습니다", restored["03"])
            self.assertIn("median", restored["03"])
            self.cache = json.loads(json.dumps(self.cache))
            self.assertEqual(self.verify(self.run_job(paths, [], opts, local=True)), restored)

    def test_method_recovery_does_not_mark_a_broken_envelope_complete(self):
        row = {"name": "ImageJ"}
        rows = json.dumps([row])
        self.assertEqual(analysis._model_object(rows, "method_tail"), ({"methods": [row]}, True))
        for raw in ('{"methods":' + rows, rows[:-1] + ', {"name":'):
            self.assertEqual(analysis._model_object(raw, "method_tail"), ({"methods": [row]}, False))
        with self.assertRaises(ValueError):
            analysis._model_object('{"nested":{"methods":' + rows, "method_tail")

    def test_flash_lite_recovers_only_missing_methods_and_malformed_background(self):
        paths, _, opts = example(self.root / "lite-tail", 1)
        self.reader.model = "gemini-3.5-flash-lite"
        call = self.reader.call
        attempts = []

        def respond(prompt, system, max_tokens):
            stage = system.splitlines()[0]
            attempts.append(stage)
            if stage == "HB:method_tail":
                return json.dumps({"methods": [
                    dict(name="ImageJ", use="영상 분석", category="프로그램", evidence="We used ImageJ"),
                    dict(name="median", use="측정값의 대표값", category="통계", evidence="The median measured length"),
                    dict(name="Missing", use="unknown", evidence="Missing"),
                ]})
            raw = call(prompt, system, max_tokens)
            if stage == "HB:paper":
                data = json.loads(raw)
                data.pop("methods")
                return json.dumps(data)[:-1] + ', "methods": [{"name":"med'
            if stage == "HB:foundations" and attempts.count(stage) == 1:
                return '{"items":[{"ko":"unfinished'
            return raw

        with patch.object(self.reader, "call", respond):
            result = self.run_job(paths, [], opts)
        self.assertFalse(result["needs_api"])
        self.assertEqual(attempts.count("HB:paper"), 1)
        self.assertEqual(attempts.count("HB:method_tail"), 1)
        self.assertEqual(attempts.count("HB:foundations"), 2)
        self.assertFalse(any(w["reason"] == "partial_methods" for w in result["warnings"]))
        body = self.verify(result)
        self.assertIn("ImageJ", body["03"])
        self.assertIn("median", body["03"])
        self.assertNotIn("Missing", body["03"])
        self.cache = json.loads(json.dumps(self.cache))
        self.assertEqual(body, self.verify(self.run_job(paths, [], opts, local=True)))

    def test_incomplete_paper_is_not_replaced_with_a_nested_method_or_missing_fields(self):
        for raw in ('{"methods":[{"name":"test"}', '{"finding":"missing", "methods":[{"name":',
                    '{"question":"How?", "methods":[{"name":"A"}', '{"items":'):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                obj, _ = analysis._model_object(raw, "paper")
                parse_paper(obj, {})

    def test_no_usable_lab_source_and_broken_paper(self):
        bad = self.root / "unreadable.pdf"
        bad.write_bytes(b"broken")
        paths, _, opts = example(self.root / "papers", 1, True)
        with self.assertRaisesRegex(RuntimeError, "pdf_unreadable"):
            self.run_job([bad], paths, opts)
        self.assertEqual(self.reader.calls, [])
        self.cache = {}
        body = self.verify(self.run_job([bad, *paths], [], opts), True)
        self.assertIn("[2]", body["03"])
        self.assertIn("1 of 1 lab papers", body["03"])
        self.assertIn("No readable PDF text", body["00"])

    def test_mixed_fields_assignment_and_multiple_projects(self):
        paths, _, opts = example(self.root / "mixed", 1)
        paths.append(sample_pdf(self.root / "math.pdf", 2, theory=True))
        opts.update(assigned_project="Networks", professor_instructions="P01", lab_name="Example Group",
                    stage0_result={"projects": [{"name": "Pictures", "related_papers": [paths[0].name]},
                                                {"name": "Networks", "related_papers": ["math.pdf"]},
                                                {"name": "Theory", "related_papers": ["math.pdf"]}]})
        body = self.verify(self.run_job(paths, [], opts))
        doc = Document(self.root / "우리 연구실 사용설명서.docx")
        self.assertIn("Example Group", doc.sections[0].header.paragraphs[0].text)
        self.assertLess(body["04"].index("[2]"), body["04"].index("[1]"))
        self.assertIn("ImageJ", body["03"])
        self.assertIn("proof by contradiction", body["03"])
        self.assertIn("P01", body["01"])
        self.assertNotIn("Can two vertices in a tree have two different simple paths?", body["04"])
        self.assertEqual(body["04"].count("연구진은 ‘순환’에 관해 무엇을 알아보려 했을까?"), 1)

    def test_catalogue_merges_ent1_names_but_keeps_ambiguous_acronyms(self):
        def term(abbr, en, ko):
            return dict(source=abbr, abbr=abbr, en=en, ko=ko, sense=ko)

        first = term("ENT1", "equilibrative nucleoside transporter 1", "평형형 아데노신 수송체 1")
        second = term("ENT1", "Type 1 equilibrative nucleoside transporter", "제1형 균등화 뉴클레오사이드 수송체")
        papers = [
            dict(id="P01", filename="one.pdf", topic="A", methods=[], terms=[
                first, term("SEM", "standard error of the mean", "평균의 표준오차")]),
            dict(id="P02", filename="two.pdf", topic="B", methods=[], terms=[
                second, term("SEM", "scanning electron microscope", "주사 전자 현미경"),
                term("ENT2", "equilibrative nucleoside transporter 2", "수송체 2")]),
        ]
        _, concepts, _ = catalogue(papers, {}, "")
        self.assertEqual([c["abbr"] for c in concepts], ["ENT1", "SEM", "SEM", "ENT2"])
        self.assertEqual(concepts[0]["uses"], {"P01": {"sense": first["sense"]}, "P02": {"sense": second["sense"]}})
        alias = dict(en=second["en"], ko=second["ko"])
        self.assertFalse(analysis.foundations([alias], concepts))
        concepts[-1]["parent"] = alias
        self.assertEqual(len(analysis.reading_order(concepts)), 4)

    def test_aliases_and_fabricated_evidence(self):
        src = {"title": "Verified title", "evidence": [(4, "results", "The ABC value was unchanged in the diagram.")]}
        raw = dict(title="Fake name", question="How?", finding="No change", why="Compare", ask="What?", explain="Explain",
                   look="Figure 999 https://invalid.example/", quotes=[dict(page=3, quote="An unsupported long quotation.")],
                   methods=[dict(name="ABC", use="test", evidence="There is no ABC here.")], terms=[
                       dict(source="ABC", abbr="ABC", ko=ko, en=en, sense=ko)
                       for ko, en in [("그래프", "ABC graph"), ("알고리즘", "ABC algorithm")]])
        card = parse_paper(raw, src)
        self.assertEqual(card["title"], "Verified title")
        self.assertFalse(card["methods"])
        self.assertNotIn("look", card)
        self.assertEqual(card["quotes"], [{"page": 4, "quote": src["evidence"][0][2]}])
        _, concepts, _ = catalogue([dict(card, id="P01", filename="one.pdf")], {}, "")
        self.assertEqual(len(concepts), 2)
