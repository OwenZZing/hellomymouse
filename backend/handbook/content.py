from collections import Counter

from .analysis import clean
from .connections import STATISTICS_TITLE, connections, overview as connection_overview
from .software import METHOD_GROUPS, method_group
from .terminology import matches_language
from .word import link, run


def term(item, en):
    if item.get("display"):
        return item["display"]
    return (item["en"] or item["ko"]) if en else (item["ko"] or item["en"])


def join(values):
    return " · ".join(dict.fromkeys(filter(None, values)))


def method_pages(doc, methods, pid, ready):
    pages = {}
    for method in methods:
        use = method["uses"].get(pid)
        if not use or method["id"] not in ready.get("03", {}):
            continue
        name, spec = method["name"], use["spec"]
        if spec and spec.casefold() != name.casefold():
            name = spec if spec.casefold().startswith(name.casefold() + " ") else f"{name} ({spec})"
        pages.setdefault(use["page"], []).append((method["id"], name))
    if not pages:
        return
    p = doc.paragraph(doc.t("원문 PDF  ", "Source PDF  "), compact=True)
    p.paragraph_format.keep_with_next = True
    for i, (page, entries) in enumerate(sorted(pages.items())):
        if i:
            run(p, "   /   ")
        run(p, doc.t(f"{page}쪽  ", f"p. {page}  "))
        for j, (key, name) in enumerate(entries):
            if j:
                run(p, ", ")
            doc.reference(p, ("03", key), name)


def references(doc, data, ready):
    t = doc.t
    info = doc.paragraph(t("PDF 쪽수는 원본 파일의 첫 장부터 셉니다.", "PDF pages start at 1 in each file."), compact=True)
    doc.excerpt_note()
    info.paragraph_format.keep_with_next = True
    run(info, "     ")
    link(info, "contents", t("전체 목차로", "Back to contents"), underline=False)
    for paper in data["papers"]:
        pid = paper["id"]
        meta = paper["reference"]
        source = ". ".join(v.rstrip(".") for v in (meta["author"], paper.get("title"), meta["journal"], meta["year"]) if v)
        doc.bibliography_entry(pid, source.rstrip(".") + "." if source else paper["filename"], meta["doi"])
        role = t("연구실 논문", "Lab paper") if paper["lab"] else t("외부 참고", "External reading")
        desc = join([role, paper["filename"] if source else ""])
        detail = doc.paragraph(desc, compact=True, literal=True)
        if pid in ready.get("04", {}):
            run(detail, "     ")
            doc.reference(detail, ("04", pid), t("읽기 안내", "Reading guide"))
        if not paper.get("error"):
            detail.paragraph_format.keep_with_next = True
            method_pages(doc, data["methods"], pid, ready)
            doc.evidence(paper)
        else:
            doc.paragraph(t("원문에서 텍스트를 읽지 못했습니다.", "No readable PDF text.")
                          if paper["error"] == "pdf_unreadable" else
                          t("분석 미완료", "Incomplete analysis") + " · " + paper["error"], compact=True)
        if paper.get("blank"):
            doc.paragraph(", ".join(map(str, paper["blank"])), t("텍스트 추출 불가 · PDF", "Unreadable text · PDF"), True)


def introduction(data):
    overview = data["overview"]
    paper = next(p for p in data["reading"] if p["lab"])
    opening = overview.get("intro") or paper["question"]
    paragraphs = [(opening, [] if overview.get("intro") else [paper["id"]])]
    significance = overview.get("significance") or paper.get("importance")
    if significance and significance not in opening:
        paragraphs.append((significance, [] if overview.get("significance") else [paper["id"]]))
    approach = overview.get("approach") or paper.get("connection")
    if approach and not any(approach in text for text, _ in paragraphs):
        paragraphs.append((approach, overview.get("source_ids") or [paper["id"]]))
    return paragraphs


def lab(doc, data, ready):
    t, overview = doc.t, data["overview"]
    doc.paragraph(t("논문에 나온 연구 주제와 현재 진행 중인 과제는 다를 수 있습니다.",
                    "The lab’s current projects may differ from the research described in these papers."), compact=True)
    for k, name in (("assigned_project", t("배정 프로젝트", "Assigned project")),
                    ("professor_instructions", t("지도교수 지시사항", "Advisor guidance"))):
        doc.paragraph(data["profile"].get(k), t("사용자 제공 · ", "Your input · ") + name, literal=True)
    doc.section("projects", t("연구 주제와 프로젝트", "Research themes and projects"), t("주제", "Themes"))
    projects = data["projects"]
    by_id = {p["id"]: p for p in data["labs"]}
    for group in projects:
        key = group["id"]
        extra = overview["themes"].get(key, {})
        doc.cite(doc.heading(key, group["name"]), group["papers"])
        explanation = extra.get("explanation") or extra.get("importance")
        if not explanation:
            paper = by_id[group["papers"][0]]
            parts = (paper["question"], paper["importance"])
            explanation = " ".join(dict.fromkeys(s for s in parts if s and s != group["name"]))
        doc.paragraph(explanation)
    doc.section("timeline", t("논문에서 확인한 연구 흐름", "Research in the papers"), t("연구 흐름", "Timeline"))
    sequence = sorted(data["labs"], key=lambda p: p["year"] or "9999")
    compact = len(sequence) <= 5 and sum(len(p["finding"]) for p in sequence) <= 1200
    for paper in sequence:
        pid = paper["id"]
        title = join([paper["year"], paper["topic"] or paper["question"]])
        doc.cite(doc.heading(pid, title), [pid])
        finding = doc.paragraph(paper["finding"])
        if compact and finding is not None:
            finding.paragraph_format.keep_with_next = True
    doc.index([(t("주제별", "By theme"), [(v["id"], v["name"]) for v in projects]),
               (t("논문별", "By paper"), [(p["id"], doc.citations[p["id"]]) for p in sequence])])


def concepts(doc, data, ready):
    t = doc.t
    intro = " ".join(text for text, _ in data["introduction"])
    entries = data["concepts"]
    if not entries:
        doc.section("first", t("원문에서 출발하기", "Start from the text"))
        doc.paragraph(t("원문에서 확인할 수 있는 용어가 부족합니다.", "Not enough terms could be verified."))
        for paper in data["labs"]:
            doc.paragraph(paper["prerequisite"] or paper["question"], sources=[paper["id"]])
    circuit = data.get("circuit_terms", set())
    edges, pathways = [], []
    for edge in connections(entries, data["reading"]):
        if circuit.issuperset(edge.terms):
            pathways.append(edge)
        else:
            edges.append(edge)
    names = {v["id"]: term(v, doc.en) for v in entries}
    nodes, featured = connection_overview(edges, names, data["focus"], intro)
    seen = set()
    shown = {edge.sentence for edge in featured}
    topics = list(dict.fromkeys(v["group"] for v in entries if v.get("group")))
    anchors = {title: f"topic{i}" for i, title in enumerate(topics, 1)}
    stats = STATISTICS_TITLE[doc.en]
    if stats in anchors and any(v.get("group") != stats for v in entries):
        anchors[stats] = "statistics"
    if len(anchors) > 1:
        doc.links([(key, title) for title, key in anchors.items()]).paragraph_format.keep_with_next = True
    current = None
    for v in entries:
        topic = v.get("group")
        if topic and topic != current:
            if anchors[topic] == "statistics":
                concept_index(doc, entries)
            doc.heading(anchors[topic], topic, 1 if anchors[topic] == "statistics" else 2)
        current = topic
        name = names[v["id"]]
        level = 3 if topic and anchors[topic] != "statistics" else 2
        if v.get("display"):
            full = v["en"]
            heading = v["abbr"] if full.casefold() == v["abbr"].casefold() else join([v["abbr"], full])
            doc.heading(v["id"], heading, level)
            doc.korean_gloss(v["ko"])
        else:
            heading = join([name, v["abbr"]])
            doc.heading(v["id"], heading, level)
            other = v["ko"] if doc.en else v["en"]
            if other and other.casefold() not in (v["definition"] + " " + heading).casefold():
                doc.paragraph(other, compact=True).paragraph_format.keep_with_next = True
        seen.add(v["id"])
        source = v.get("definition_source")
        label = t("[배경지식]", "[Background]") if v.get("background") and not source else ""
        definition = doc.paragraph(v.get("definition"), label, literal=True, sources=[source] if source else ())
        if definition is not None and v.get("easy"):
            definition.paragraph_format.keep_with_next = True
        if v.get("background") and v["id"] not in circuit:
            doc.paragraph(v["easy"], literal=True)
            continue
        used = {v.get("definition")}
        paragraphs = []
        for group in (("easy", "example"), ("precise",), ("confusion", "importance")):
            sentences = []
            for key in group:
                text = v.get(key)
                if text and text not in used:
                    sentences.append(text)
                    used.add(text)
            if sentences:
                paragraphs.append(" ".join(sentences))
        for text in paragraphs[:-1]:
            doc.paragraph(text)
        uses = v["uses"]
        related = [edge for edge in edges if v["id"] in edge.terms and seen.issuperset(edge.terms)
                   and edge.sentence not in shown and edge.sentence not in used]
        if paragraphs:
            doc.paragraph(paragraphs[-1], sources=() if related or source else list(uses)[:3])
        for edge in related:
            doc.connection(edge, current=v["id"])
            shown.add(edge.sentence)
        if v["id"] in circuit and seen.issuperset(circuit):
            doc.basal_ganglia_diagram()
            doc.paragraph(t(
                "선조체와 GPe는 모두 기저핵의 일부입니다. 생쥐의 뇌에서 DMS의 일부 세포는 GPe로 신호를 보냅니다. "
                "GPe에는 DLS로 신호를 보내는 다른 세포들이 있습니다.",
                "The striatum and the external globus pallidus (GPe) both belong to the basal ganglia. "
                "In mice, some cells in the dorsomedial striatum (DMS) send signals to the GPe. A separate group of "
                "cells in the GPe sends signals to the dorsolateral striatum (DLS)."),
                t("[배경지식]", "[Background]"), literal=True)
            for edge in sorted(pathways, key=lambda e: e.paper):
                doc.connection(edge)
        if v["id"] in nodes and seen.issuperset(nodes):
            doc.concept_diagram([names[key] for key in nodes])
            for i, edge in enumerate(featured):
                p = doc.connection(edge)
                p.paragraph_format.keep_with_next = i + 1 < len(featured)
    if "statistics" in doc.headings:
        doc.links([("idx", t("용어·약어 찾아보기", "Term and abbreviation index")),
                   (("02", "top"), t("배경지식과 용어", "Concepts and Terms"))])
    else:
        concept_index(doc, entries)


def concept_index(doc, entries):
    t = doc.t
    abbreviations = Counter(v["abbr"].casefold() for v in entries if v["abbr"])

    def aliases(keys):
        result = []
        for v in entries:
            for k in keys:
                name = v[k]
                if not name or (k == "ko" and v.get("display")):
                    continue
                if k == "abbr" and abbreviations[name.casefold()] > 1:
                    name += " · " + (v["en"] or v["sense"])
                result.append((v["id"], name))
        return result

    doc.index([(t("한글 가나다순", "Korean names"), aliases(["ko"])),
               (t("영문·약어 A–Z", "English terms and abbreviations A–Z"), aliases(["en", "abbr"])),
               (t("원문 표기", "Source spelling"), [(v["id"], v["source"]) for v in entries
                                                 if v["source"] and not (v.get("display") and v["ko"] in v["source"])
                                                 and v["source"].casefold() not in {v[k].casefold() for k in ("ko", "en", "abbr")}])])


def methods(doc, data, ready):
    t = doc.t
    entries = data["methods"]
    doc.paragraph(t("같은 방법이 한 논문에 여러 번 나와도 한 편으로 셌습니다. 논문만으로는 현재 사용 여부를 알 수 없습니다. "
                    "전문가의 감독이 필요한 활동에는 별도의 공식 교육이 필요합니다.",
                    "Each method counts once per analyzed lab paper. The papers do not establish current use. "
                    "Activities that require expert supervision also require formal training."), compact=True)
    doc.section("uses", t("무엇을 알고 싶을 때 쓰나요?", "Which question does it address?"), t("용도", "Purpose"))
    if not entries:
        doc.paragraph(t("분석한 원문에서 사용 근거를 확인한 방법이 없습니다.",
                        "No methods could be verified in the papers."))
    groups = {key: [] for key in METHOD_GROUPS}
    for entry in entries:
        groups[method_group(entry)].append(entry)
    doc.table([t("방법·도구", "Method or tool"), t("용도", "Purpose")],
              [((v["id"], v["name"]), v["purpose"]) for group in groups.values() for v in group], [44, 100])
    index = [(t("이름별", "By name"), [(v["id"], v["name"]) for v in entries])]
    for key, group in groups.items():
        if not group:
            continue
        title = t(*METHOD_GROUPS[key])
        doc.section(key, title)
        index.append((title, [(v["id"], v["name"]) for v in group]))
        for v in group:
            doc.heading(v["id"], v["name"])
            count, total = len(v["uses"]), len(data["labs"])
            frequency = t(f"연구실 논문 {total}편 중 {count}편", f"{count} of {total} lab papers")
            category = v["category"]
            if (not matches_language(category, doc.en) or category.casefold() == title.casefold()
                    or method_group({"name": "", "category": category}) not in (key, "other")):
                category = ""
            sources = [pid for pid in doc.citations if pid in v["uses"]]
            doc.paragraph(join([category, frequency]), compact=True, sources=sources).paragraph_format.keep_with_next = True
            if not v["output"] or v["output"].endswith((".", "!", "?", "。")):
                example = v.get("example_source")
                explanation = doc.paragraph(" ".join(dict.fromkeys([v["principle"], v["output"]])).strip(),
                                            sources=[example] if example in sources else ())
            else:
                doc.paragraph(v["principle"])
                explanation = doc.paragraph(v["output"], t("결과 형태", "Output"))
            if explanation is not None and v["caution"]:
                explanation.paragraph_format.keep_with_next = True
            doc.paragraph(v["caution"])
            if data["level"] == "advanced":
                doc.paragraph(v.get("contrast"), t("익숙한 방법과의 차이", "How it differs"))
    doc.index(index if len(index) > 2 else index[:1])


def reading(doc, data, ready):
    t = doc.t
    papers = data["reading"]
    entries = []
    if data["focus"]:
        doc.paragraph(t("배정된 프로젝트와 관련된 논문부터 소개합니다.",
                        "Papers related to your project come first."), compact=True)
    for lab_paper, title in ((True, t("연구실 논문", "Lab papers")), (False, t("외부 참고 논문", "External reading"))):
        group = [p for p in papers if p["lab"] == lab_paper]
        if not group:
            continue
        doc.section("lab" if lab_paper else "external", title)
        for paper in group:
            pid = paper["id"]
            meta = paper["reference"]
            label = f"{meta['author']}, {meta['year']}" if meta["author"] and meta["year"] else ""
            question = doc.heading(pid, paper["question"])
            question.paragraph_format.keep_with_next = bool(label)
            if label:
                doc.paragraph(label, compact=True, sources=[pid], literal=True)
            else:
                doc.cite(question, [pid])
            caption = f"{label} {doc.citations[pid]}".strip().replace(" ", "\u00a0")
            entries.append((pid, caption))
    review = data["review"]
    if review:
        doc.heading("review", t("사용자 제공 후기", "Your review"))
        doc.paragraph(join(clean(str(review.get(k, ""))) for k in ("name", "field", "stars", "comment")), literal=True)
    doc.index([(t("논문별", "By paper"), entries)])


def render_chapter(number, data, ready, doc):
    {"00": references, "01": lab, "02": concepts, "03": methods, "04": reading}[number](doc, data, ready)
