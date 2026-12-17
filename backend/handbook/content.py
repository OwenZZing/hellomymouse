from collections import Counter

from .analysis import clean
from .connections import connections, overview as connection_overview
from .word import link, run


def term(item, en):
    return (item["en"] or item["ko"]) if en else (item["ko"] or item["en"])


def join(values):
    return " · ".join(dict.fromkeys(filter(None, values)))


def references(doc, data, ready):
    t = doc.t
    info = doc.paragraph(t("PDF 쪽수는 원본 파일의 첫 장부터 셉니다.", "PDF pages start at 1 in each file."), compact=True)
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
            run(detail, "     ")
            doc.reference(detail, ("04", "e"+pid), t("원문 근거", "Evidence"))
        if not paper.get("error") and "04" not in ready:
            evidence(doc, paper)
        elif paper.get("error"):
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
    doc.paragraph(t("논문에서 확인한 주제입니다. 현재 진행 중인 과제는 연구실에서 확인해 보세요.",
                    "These themes come from published papers. Ask the lab which projects are active."), compact=True)
    for k, name in (("assigned_project", t("배정 프로젝트", "Assigned project")),
                    ("professor_instructions", t("지도교수 지시사항", "Advisor guidance"))):
        doc.paragraph(data["profile"].get(k), t("사용자 제공 · ", "Your input · ") + name, literal=True)
    doc.section("projects", t("연구 주제와 프로젝트", "Research themes and projects"), t("주제", "Themes"))
    projects = data["projects"]
    by_id = {p["id"]: p for p in data["labs"]}
    for group in projects:
        key = group["id"]
        papers = [by_id[pid] for pid in group["papers"]]
        relevant = lambda v: v["uses"].keys() & set(group["papers"])
        extra = overview["themes"].get(key, {})
        doc.heading(key, group["name"])
        doc.paragraph(papers[0]["question"], sources=group["papers"])
        doc.paragraph(extra.get("importance") or papers[0]["importance"])
        doc.paragraph(join(p["subject"] for p in papers), t("연구 대상", "Subject"))
        doc.paragraph(join(term(c, doc.en) for c in data["concepts"] if relevant(c)), t("먼저 볼 개념", "Key concepts"))
        doc.paragraph(join(m["name"] for m in data["methods"] if relevant(m)), t("방법", "Methods"), True)
        if len(projects) > 1:
            shared = [v for v in data["methods"] + data["concepts"] if relevant(v)
                      and any(v["uses"].keys() & set(g["papers"]) for g in projects if g != group)]
            if shared:
                doc.paragraph(join(v["name"] if "name" in v else term(v, doc.en) for v in shared),
                              t("다른 주제와의 공통점", "Shared across themes"), True)
                doc.paragraph(extra.get("connection"), t("AI 분석", "AI analysis"))
    doc.section("timeline", t("논문에서 확인한 연구 흐름", "Research in the papers"), t("연구 흐름", "Timeline"))
    sequence = sorted(data["labs"], key=lambda p: p["year"] or "9999")
    for paper in sequence:
        pid = paper["id"]
        title = join([paper["year"], paper["topic"] or paper["question"]])
        doc.cite(doc.heading(pid, title), [pid])
        if paper["topic"]:
            doc.paragraph(paper["question"])
        doc.paragraph(paper["finding"])
        doc.paragraph(join(m["name"] for m in data["methods"] if pid in m["uses"]), t("방법", "Methods"), True)
    doc.section("meeting", t("첫 면담에서 물어볼 만한 것", "Questions for your advisor"), t("첫 면담", "Meeting"))
    for q in overview["questions"]:
        doc.paragraph(q)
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
    for v in entries:
        name = names[v["id"]]
        heading = join([name, v["abbr"]])
        doc.heading(v["id"], heading, 2)
        other = v["ko"] if doc.en else v["en"]
        if other and other.casefold() not in (v["definition"] + " " + heading).casefold():
            doc.paragraph(other, compact=True).paragraph_format.keep_with_next = True
        seen.add(v["id"])
        if v.get("background"):
            doc.paragraph(v["definition"], t("[배경지식]", "[Background]"), literal=True)
            doc.paragraph(v["easy"], literal=True)
            continue
        used = set()
        paragraphs = []
        for group in (("definition", "easy"), ("example", "precise"), ("confusion", "importance")):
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
        doc.paragraph(paragraphs[-1], sources=() if related else list(uses)[:3])
        for edge in related:
            doc.connection(edge, current=v["id"])
            shown.add(edge.sentence)
        if v["id"] in circuit and seen.issuperset(circuit):
            doc.basal_ganglia_diagram()
            doc.paragraph(t(
                "선조체와 외측 창백핵(GPe)은 모두 기저핵의 일부입니다. 생쥐의 뇌에서 선조체 안쪽(DMS)의 일부 세포는 "
                "GPe로 신호를 보냅니다. GPe에는 선조체 바깥쪽(DLS)으로 신호를 보내는 다른 세포들이 있습니다.",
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
    abbreviations = Counter(v["abbr"].casefold() for v in entries if v["abbr"])

    def aliases(keys):
        result = []
        for v in entries:
            for k in keys:
                name = v[k]
                if not name:
                    continue
                if k == "abbr" and abbreviations[name.casefold()] > 1:
                    name += " · " + (v["en"] or v["sense"])
                result.append((v["id"], name))
        return result

    doc.index([(t("한글 가나다순", "Korean names"), aliases(["ko"])),
               (t("영문·약어 A–Z", "English terms and abbreviations A–Z"), aliases(["en", "abbr"])),
               (t("원문 표기", "Source spelling"), [(v["id"], v["source"]) for v in entries
                                                 if v["source"].casefold() not in {v[k].casefold() for k in ("ko", "en", "abbr")}])])


def methods(doc, data, ready):
    t = doc.t
    entries = data["methods"]
    doc.paragraph(t("분석에 성공한 연구실 논문에서 한 편당 한 번씩 셌습니다. 현재 사용 여부는 연구실에서 확인하세요. "
                    "감독이 필요한 활동은 공식 교육을 받으세요.",
                    "Each successfully analyzed lab paper counts once per method. Confirm current use with the lab. "
                    "Use official training for supervised activities."), compact=True)
    doc.section("uses", t("무엇을 알고 싶을 때 쓰나요?", "Which question does it address?"), t("용도", "Purpose"))
    if not entries:
        doc.paragraph(t("분석한 원문에서 사용 근거를 확인한 방법이 없습니다.",
                        "No methods could be verified in the papers."))
        for paper in data["labs"]:
            doc.paragraph(paper["look"] or paper["ask"], sources=[paper["id"]])
    doc.table([t("방법·도구", "Method or tool"), t("용도", "Purpose")],
              [((v["id"], v["name"]), v["purpose"]) for v in entries], [44, 100])
    if entries:
        doc.section("interpret", t("원리와 결과 해석", "Principles and interpretation"), t("결과 해석", "Interpretation"))
    for v in entries:
        doc.heading(v["id"], v["name"])
        count, total = len(v["uses"]), len(data["labs"])
        frequency = t(f"연구실 논문 {total}편 중 {count}편", f"{count} of {total} lab papers")
        doc.paragraph(join([v["category"], frequency]), compact=True).paragraph_format.keep_with_next = True
        doc.paragraph(v["principle"])
        doc.paragraph(v["output"], t("결과 형태", "Output"))
        doc.paragraph(v["caution"], t("해석할 때", "Interpretation"))
        if data["level"] == "advanced":
            doc.paragraph(v.get("contrast"), t("익숙한 방법과의 차이", "How it differs"))
        doc.paragraph(v["prerequisite"], t("선행지식", "Prior knowledge"), True)
        doc.paragraph(v["difficulty"], t("난이도", "Difficulty"), True)
        for pid, use in v["uses"].items():
            doc.paragraph(join([use["use"], use["spec"], f"PDF p. {use['page']}"]), compact=True, sources=[pid])
    categories = sorted({v["category"] for v in entries if v["category"]})
    doc.index([(t("이름별", "By name"), [(v["id"], v["name"]) for v in entries]),
               *((category, [(v["id"], v["name"]) for v in entries if v["category"] == category])
                 for category in categories if len(categories) > 1)])


def reading(doc, data, ready):
    t = doc.t
    papers = data["reading"]
    doc.section("choose", t("논문을 고르기", "Choose a paper"), t("고르기", "Choose"))
    prompt = t("지금 읽기 좋은 순서로 정리했습니다. 외부 논문은 비교용입니다.",
               "Start with the papers that fit your background. External papers provide context.")
    if data["focus"]:
        prompt = t("배정된 주제와 관련이 깊은 논문부터 배치했습니다.",
                   "Papers related to your project come first.")
    doc.paragraph(prompt, compact=True)
    first = [p["id"] for p in papers if p["lab"]][:3]
    doc.cite(doc.paragraph(t("먼저 읽을 논문", "Read first")), first)
    ranks = {"intro": t("입문", "Introductory"), "core": t("핵심", "Core"), "advanced": t("심화", "Advanced")}
    for i, p in enumerate(papers, 1):
        if len(papers) > 5 and i % 5 == 1:
            doc.heading("set"+str(i), t("읽기 안내 ", "Reading guides ") + f"{i}–{min(i+4, len(papers))}")
        pid = p["id"]
        doc.cite(doc.heading(pid, p["question"]), [pid])
        tags = [ranks.get(p["difficulty"]), t("외부 참고", "External") if not p["lab"] else "",
                t("프로젝트 관련", "Project match") if pid in data["focus"] else ""]
        tags += [v["name"] for v in data["projects"] if pid in v["papers"]]
        doc.paragraph(join(tags), compact=True).paragraph_format.keep_with_next = True
        doc.paragraph(p.get("importance"), t("이 논문이 중요한 이유", "Why this paper matters"))
        doc.paragraph(p["why"], t("지금 읽는 이유", "Why read it now"))
        doc.paragraph(p["prerequisite"], t("선수 개념", "Prerequisites"))
        entries = [m for m in data["methods"] if pid in m["uses"]]
        doc.paragraph(join(m["name"] for m in (entries if p["lab"] else p["methods"])), t("방법", "Methods"))
        connection = p.get("connection") or join(f'{m["name"]} — {m["use"]}' for m in p["methods"])
        doc.paragraph(connection, t("질문과 방법의 연결", "How the methods address the question"))
        doc.paragraph(p["look"], t("원문에서 볼 곳", "Where to look"))
        doc.paragraph(p["ask"], t("생각해 볼 질문", "Think about"))
        related = []
        for number, group in (("02", data["concepts"]), ("03", entries)):
            match = next((v["id"] for v in group if pid in v["uses"] and v["id"] in ready.get(number, {})), None)
            if match:
                related.append(((number, match), ready[number][match]))
        doc.links(related + [("e"+pid, t("읽은 뒤 근거 확인", "Check evidence after reading"))])
    doc.section("read", t("원문을 읽기", "Read the original"), t("읽기", "Read"))
    doc.paragraph(t("서론에서 이미 알려진 사실과 아직 풀리지 않은 질문은 무엇인가요? "
                    "방법에서 그 질문과 직접 연결되는 비교 대상이나 가정을 찾아보세요.",
                    "In the introduction, what is known and which gap remains? Find the comparison or assumption "
                    "in the methods that addresses that gap."), t("질문과 방법", "Question and approach"))
    doc.heading("fig", t("그림 읽기", "Reading a figure"))
    doc.paragraph(t("텍스트와 캡션만으로 그림 전체를 확인할 수는 없습니다. PDF에서 축과 단위, 범례, 비교 대상을 짚으세요. "
                    "무엇을 직접 관찰했고 저자는 어떻게 해석했나요? 표와 증명에서는 열 제목과 가정부터 보세요.",
                    "Text and captions cannot show the whole figure. Check the PDF for axes, units, legend and "
                    "comparisons. What do you observe directly and what do the authors infer? For tables and proofs, "
                    "start with column labels and assumptions."))
    doc.paragraph(t("함께 변했다는 근거와 원인이라는 근거를 구별해 보세요. 다른 설명이나 불확실성이 남아 있나요? "
                    "가정을 바꾸면 결론이 유지될까요?", "Distinguish association from evidence of causation. What alternatives "
                    "or uncertainties remain? Does the conclusion survive a change of assumptions?"),
                  t("주장과 한계", "Claims and limits"))
    doc.section("practice", t("연습하기", "Practice"), t("연습", "Practice"))
    for i, ex in enumerate(data["practice"], 1):
        doc.cite(doc.heading("ex"+str(i), ex["title"]), [ex["paper"]])
        doc.paragraph(ex["purpose"])
        doc.paragraph(join([ex["prerequisite"], ex["tools"], str(ex["minutes"]) + t("분 내외", " min")]),
                      t("준비", "Preparation"), True)
        doc.paragraph(ex["task"], t("해볼 일", "Try"))
        doc.paragraph(ex["check"], t("스스로 점검", "Self-check"))
    doc.section("evidence", t("읽은 뒤 근거 확인하기", "Check evidence after reading"), t("근거", "Evidence"))
    doc.paragraph(t("원문을 읽은 뒤 아래 결과를 확인하세요. 발췌문의 쪽수는 PDF의 첫 장부터 셉니다.",
                    "Review the findings after reading the papers. Page numbers start at the first page of each PDF."),
                  compact=True)
    partial = [p["id"] for p in papers if p.get("partial")]
    if partial:
        doc.paragraph(t("긴 논문의 내용은 구간별 발췌를 바탕으로 정리했습니다.",
                        "Long papers were summarized from distributed excerpts."), compact=True, sources=partial)
    for paper in papers:
        doc.cite(doc.heading("e"+paper["id"], paper["topic"] or paper["question"]), [paper["id"]])
        evidence(doc, paper)
    review = data["review"]
    if review:
        doc.heading("review", t("사용자 제공 후기", "Your review"))
        doc.paragraph(join(clean(str(review.get(k, ""))) for k in ("name", "field", "stars", "comment")), literal=True)
    doc.index([(t("읽기 안내", "Reading guides"), [(p["id"], doc.citations[p["id"]]) for p in papers]),
               (t("근거", "Evidence"), [("e"+p["id"], doc.citations[p["id"]]) for p in papers])])


def evidence(doc, paper):
    doc.paragraph(paper["finding"])
    for q in paper["quotes"]:
        doc.paragraph("“" + q["quote"] + "”", f"PDF p. {q['page']}", True, literal=True)
    if not paper["quotes"]:
        doc.paragraph(doc.t("원문과 대조된 문장 없음", "No excerpt verified."), compact=True)


def render_chapter(number, data, ready, doc):
    {"00": references, "01": lab, "02": concepts, "03": methods, "04": reading}[number](doc, data, ready)
