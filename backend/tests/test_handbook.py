import json
import re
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
from handbook.analysis import catalogue, parse_paper
from handbook.word import TITLES
from handbook_samples import Reader, example, sample_pdf


class HandbookTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.reader = Reader()
        self.cache, self.states = {}, []

    def run_job(self, names, refs, options, local=False):
        self.states.clear()
        return handbook.build_handbook(None if local else self.reader, names, refs, options,
                                       self.root, lambda *_: None, self.cache, self.states.append)

    def verify(self, manifest, en=False):
        expected = [item["filename"] for item in manifest["files"] if item["status"] == "ready"]
        content, headings = {}, {}
        with ZipFile(self.root / manifest["zip"]["filename"]) as archive:
            self.assertEqual(archive.namelist(), expected)
            for name in expected:
                n = name[:2]
                path = self.root / name
                self.assertEqual(archive.read(name), path.read_bytes())
                doc = Document(path)
                with ZipFile(path) as z:
                    root = etree.fromstring(z.read("word/document.xml"))
                    self.assertIn(b"PAGE", z.read("word/footer1.xml"))
                    self.assertIn(n, doc.sections[0].header.paragraphs[0].text)
                    self.assertNotIn(b'TargetMode="External"', z.read("word/_rels/document.xml.rels"))
                    self.assertIn(b"Malgun Gothic", z.read("word/styles.xml"))
                names = [e.get(qn("w:name")) for e in root.iter(qn("w:bookmarkStart"))]
                ids = [e.get(qn("w:id")) for e in root.iter(qn("w:bookmarkStart"))]
                self.assertEqual(len(names), len(set(names)))
                self.assertEqual(len(ids), len(set(ids)))
                self.assertCountEqual(ids, [e.get(qn("w:id")) for e in root.iter(qn("w:bookmarkEnd"))])
                links = [e.get(qn("w:anchor")) for e in root.iter(qn("w:hyperlink"))]
                self.assertFalse(set(links) - set(names))
                if n != "00":
                    self.assertTrue({"toc", "idx"}.issubset(links))
                for table in doc.tables:
                    self.assertIsNotNone(table.rows[0]._tr.find(".//" + qn("w:tblHeader")))
                content[n] = "\n".join("".join(node.text or "" for node in p.iter(qn("w:t")))
                                       for p in root.iter(qn("w:p")))
                headings[n] = [p.text for p in doc.paragraphs if p.style.name.startswith("Heading")]
                self.assertNotRegex(content[n], r"(?i)roadmap|hypotheses|First 90 Days|로드맵|Fake Lab|sk-private|unverified model")
        for body in content.values():
            for n, name, target in re.findall(r"^(0[1-4]) (.+?) → (.+)$", body, re.M):
                self.assertEqual(name, TITLES[en][int(n)])
                self.assertIn(target, headings[n])
        return content

    def test_sizes_roles_and_references(self):
        for count, en, level in [(1, True, "advanced"), (5, False, "beginner"),
                                 (6, False, "intermediate"), (20, False, "advanced")]:
            with self.subTest(count=count):
                self.cache, self.reader = {}, Reader()
                paths, refs, opts = example(self.root / str(count), count, en)
                opts.update(student_level=level, roadmap=[{"private": "sk-private"}])
                opts.setdefault("stage0_result", {})["lab_name_guess"] = "Fake Lab"
                result = self.run_job(paths, refs, opts)
                self.assertEqual(len(result["files"]), 5)
                self.assertFalse(result["needs_api"])
                body = self.verify(result, en)
                self.assertEqual(len(body), 5)
                calls = Counter(item[0] for item in self.reader.calls)
                self.assertEqual(calls, {"HB:paper": count+len(refs), "HB:concepts": 1, "HB:methods": 1,
                                         "HB:overview": 1, "HB:practice": 1})
                self.assertNotIn("sk-private", json.dumps(self.reader.calls))
                for i, source in enumerate(paths+refs, 1):
                    self.assertIn(source.name, body["04"])
                    self.assertIn(f"P{i:02} ", body["04"])
                self.assertIn("03 ", body["00"])
                if en:
                    self.assertIn("proof by contradiction", body["03"])
                    self.assertIn("How it differs", body["03"])
                    self.assertNotIn("ImageJ", body["03"])
                else:
                    self.assertIn(f"연구실 논문 {count}편 중 {count}편", body["03"])
                    self.assertNotIn("CellProfiler", body["03"])
                    self.assertIn("CellProfiler", body["04"])
                    self.assertIn("PDF p. 31", body["04"])
                    self.assertNotIn("PDF p. 999", body["04"])
                    self.assertEqual({w["reason"] for w in result["warnings"]}, {"partial_excerpt", "unreadable_pages"})
                    passage = self.reader.calls[2][1]["text"]
                    self.assertLessEqual(len(passage), 24000)
                    self.assertIn("We used ImageJ", passage)
                    self.assertIn("83 pixels", passage)
                    self.assertNotIn("83 pixels", body["04"].split("부록 ·")[0])
                    for i in range(1, count+1):
                        self.assertIn(f"P{i:02} Measuring tile edges in simulated images with {i} percent noise",
                                      body["03"])

    def test_missing_doc_and_zip_recovery_are_local(self):
        args = example(self.root / "sources")
        original = handbook.render_volume

        def partial(n, *rest):
            if n == "03":
                raise OSError("private path")
            return original(n, *rest)

        with patch.object(handbook, "render_volume", partial):
            result = self.run_job(*args)
        self.assertEqual(result["files"][3]["error"], "render_failed")
        self.assertFalse(result["needs_api"])
        self.assertEqual(self.states[0]["files"][1]["status"], "ready")
        self.assertEqual(self.states[0]["files"][0]["status"], "pending")
        body = self.verify(result)
        self.assertEqual(len(body), 4)
        self.assertNotIn("03 연구 방법과 분석 도구", "\n".join(body.values()))
        self.cache = json.loads(json.dumps(self.cache))
        with patch("handbook.analysis._read_pages", side_effect=AssertionError), \
                patch.object(handbook, "write_zip", side_effect=OSError), \
                patch.object(handbook, "render_volume", wraps=original) as rendered:
            result = self.run_job(*args, local=True)
            self.assertEqual([x.args[0] for x in rendered.call_args_list], ["03", "04", "00"])
        self.assertTrue(all(f["status"] == "ready" for f in result["files"]))
        self.assertEqual(result["zip"]["error"], "zip_failed")
        with patch.object(handbook, "render_volume", side_effect=AssertionError):
            body = self.verify(self.run_job(*args, local=True))
            self.assertIn("03 연구 방법과 분석 도구", body["00"])
            self.assertIn("03 연구 방법과 분석 도구", body["04"])

    def test_failed_model_section_only_retries_that_batch(self):
        args = example(self.root / "papers")
        call = self.reader.call

        def fail_methods(prompt, system, max_tokens):
            if system.startswith("HB:methods"):
                raise TimeoutError("sensitive data")
            return call(prompt, system, max_tokens)

        with patch.object(self.reader, "call", fail_methods):
            result = self.run_job(*args)
        self.assertEqual(result["files"][3]["error"], "provider_timeout")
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
            self.assertEqual(result["files"][2]["error"], "provider_timeout")
            self.assertNotIn("02 배경지식과 용어 →", self.verify(result)["04"])
            self.cache = json.loads(json.dumps(self.cache))
            self.reader.calls.clear()
            restored = self.verify(self.run_job(*args))
        self.assertEqual(concepts, [["C01", "C02"], ["C01"], ["C02"], ["C02"]])
        self.assertEqual([v[0] for v in self.reader.calls], ["HB:concepts"])
        self.assertIn("02 배경지식과 용어 →", restored["04"])

    def test_no_usable_lab_source_and_broken_paper(self):
        bad = self.root / "unreadable.pdf"
        bad.write_bytes(b"broken")
        paths, _, opts = example(self.root / "papers", 1, True)
        with self.assertRaisesRegex(RuntimeError, "pdf_unreadable"):
            self.run_job([bad], paths, opts)
        self.assertEqual(self.reader.calls, [])
        self.cache = {}
        body = self.verify(self.run_job([bad, *paths], [], opts), True)
        self.assertIn("P02 Shortest paths", body["03"])
        self.assertIn("1 of 1 lab papers", body["03"])
        self.assertIn("No readable PDF text", body["04"])

    def test_mixed_fields_assignment_and_multiple_projects(self):
        paths, _, opts = example(self.root / "mixed", 1)
        paths.append(sample_pdf(self.root / "math.pdf", 2, theory=True))
        opts.update(assigned_project="Networks", lab_name="Example Group",
                    stage0_result={"projects": [{"name": "Pictures", "related_papers": [paths[0].name]},
                                                {"name": "Networks", "related_papers": ["math.pdf"]},
                                                {"name": "Theory", "related_papers": ["math.pdf"]}]})
        body = self.verify(self.run_job(paths, [], opts))
        self.assertIn("Example Group", body["00"])
        self.assertLess(body["00"].index("P02"), body["00"].index("P01"))
        self.assertIn("ImageJ", body["03"])
        self.assertIn("proof by contradiction", body["03"])
        self.assertEqual(body["04"].count("§1.1 P02"), 1)
        self.assertNotIn("§1.3 P02", body["04"])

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
        self.assertNotIn("999", card["look"])
        self.assertNotIn("invalid", card["look"])
        self.assertEqual(card["quotes"], [{"page": 4, "quote": src["evidence"][0][2]}])
        _, concepts, _ = catalogue([dict(card, id="P01", filename="one.pdf")], {}, "")
        self.assertEqual(len(concepts), 2)
