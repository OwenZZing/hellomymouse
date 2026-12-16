from .analysis import clean


def title(p):
    return p["id"] + " " + p.get("title", p["filename"]) + (f" ({p['year']})" if p.get("year") else "")


def term(v):
    return v["id"] + " " + " · ".join(dict.fromkeys(filter(None, (v["ko"], v["en"], v["abbr"]))))


def tool(v):
    return v["id"] + " " + v["name"]


def join(values):
    return " · ".join(dict.fromkeys(filter(None, values)))


def short(value, length=90):
    if len(value) <= length:
        return value
    return value[:length-1].rstrip() + "…"


def reference(doc, ready, number, key):
    return (number, key), f"{doc.chapter_title(number)} → {ready[number][key]}"


def start(doc, data, ready):
    t = doc.t
    intro = data["overview"].get("intro") or join(data["labs"][0][k] for k in ("question", "importance"))
    doc.paragraph(short(intro, 300), t("[AI 분석]", "[AI analysis]"))
    doc.heading("first", t("처음 살펴볼 것", "Where to begin"), 2)
    papers = [p for p in data["reading"] if p["lab"]][:3]
    def jump(number, item, caption):
        return ((number, item["id"]), caption) if item["id"] in ready.get(number, {}) else (None, caption)

    doc.table([t("먼저 읽을 논문", "Read first"), t("이 논문이 중요한 이유", "Why this paper matters")],
              [(jump("04", p, short(title(p), 120)), short(p.get("importance") or p["why"], 120))
               for p in papers], [82, 86])
    concepts = sorted(data["concepts"], key=lambda c: c["tier"] != (
        "basic" if data["level"] == "beginner" else "core"))
    doc.table([t("핵심 개념", "Key concept"), t("연구에서 중요한 이유", "Why it matters in this research")],
              [(jump("02", c, short(term(c), 55)), short(c.get("importance") or c["sense"], 100))
               for c in concepts[:5]], [65, 103])
    doc.links([jump("03", m, short(tool(m), 48)) for m in data["methods"][:3]],
              t("주요 방법과 도구", "Key methods and tools"))
    routes = [
        ("01", data["projects"][0]["id"], t("이 주제가 왜 중요한가요?", "Why does this topic matter?")),
        ("02", "idx" if concepts else "first",
         t("낯선 약어가 나왔어요.", "What does this abbreviation mean?") if concepts
         else t("어떤 개념부터 볼까요?", "Which concepts should I start with?")),
        ("03", data["methods"][0]["id"] if data["methods"] else "uses",
         t("이 방법을 어디에 썼나요?", "Where was this method used?")),
        ("04", "fig", t("그림에서 어떤 근거를 볼 수 있나요?", "What evidence does the figure show?")),
    ]
    rows = [(q, reference(doc, ready, n, key)) for n, key, q in routes if key in ready.get(n, {})]
    if rows:
        doc.heading("where", t("필요할 때 펼쳐보기", "Find what you need"), 2)
        doc.table([t("궁금한 점", "Question"), t("장과 위치", "Chapter and section")], rows, [61, 107])


def lab(doc, data, ready):
    t, overview = doc.t, data["overview"]
    doc.paragraph(overview["intro"], t("[AI 분석]", "[AI analysis]"))
    doc.paragraph(t("논문에 나타난 주제를 묶었습니다. 지금 진행 중인 과제는 연구실에서 확인해 보세요.",
                    "Themes are inferred from papers. Ask your group which projects are active."),
                  t("[연구실 확인 필요]", "[Confirm with the lab]"), True)
    for k, name in (("assigned_project", t("배정 프로젝트", "Assigned project")),
                    ("professor_instructions", t("지도교수 지시사항", "Advisor guidance"))):
        doc.paragraph(data["profile"].get(k), t("[사용자 제공] ", "[User input] ") + name)
    doc.section("projects", 1, t("연구 주제와 프로젝트", "Research themes and projects"))
    projects = data["projects"]
    if len(projects) > 1:
        doc.links([(p["id"], p["name"]) for p in projects])
    by_id = {p["id"]: p for p in data["labs"]}
    for i, group in enumerate(projects, 1):
        key = group["id"]
        papers = [by_id[pid] for pid in group["papers"]]
        relevant = lambda v: v["uses"].keys() & set(group["papers"])
        doc.heading(key, f"§1.{i} {key} {group['name']}")
        extra = overview["themes"].get(key, {})
        doc.paragraph(papers[0]["question"], t("핵심 질문", "Research question"))
        doc.paragraph(extra.get("importance") or papers[0]["importance"], t("중요성", "Why it matters"))
        doc.paragraph(join(p["subject"] for p in papers), t("연구 대상", "Subject"))
        doc.paragraph(join(term(c) for c in data["concepts"] if relevant(c)), t("먼저 볼 개념", "Concepts to start with"))
        doc.paragraph(join(tool(m) for m in data["methods"] if relevant(m)), t("방법", "Methods"))
        doc.links([(p["id"], title(p)) for p in papers[:3]], t("대표 논문", "Papers"))
        if len(projects) > 1:
            shared = [v for v in data["methods"] + data["concepts"] if relevant(v)
                      and any(v["uses"].keys() & set(g["papers"]) for g in projects if g != group)]
            if shared:
                doc.paragraph(join((tool if "name" in v else term)(v) for v in shared), t("공통점", "Shared across themes"))
                doc.paragraph(extra.get("connection"), t("[AI 분석] 연결점", "[AI analysis] Possible link"))
        doc.back()
    doc.section("timeline", 2, t("논문에서 확인한 연구 흐름", "Research in the papers"))
    doc.paragraph(t("[논문 근거] 연도가 확인된 자료부터 정리했습니다.", "[Paper evidence] Dated papers appear first."), compact=True)
    sequence = sorted(data["labs"], key=lambda p: p["year"] or "9999")
    rows = []
    for paper in sequence:
        names = join(tool(m) for m in data["methods"] if paper["id"] in m["uses"])
        rows.append((title(paper), join([paper["question"], names]), paper["finding"]))
    doc.table([t("논문 · 연도", "Paper · year"), t("질문과 방법", "Question and methods"),
               t("주요 발견", "Finding")], rows, [56, 57, 55], [p["id"] for p in sequence])
    doc.section("meeting", 3, t("첫 면담에서 물어볼 만한 것", "Questions for your advisor"))
    for q in overview["questions"]:
        doc.paragraph(q)
    doc.index([(t("주제별", "By theme"), [(v["id"], v["name"]) for v in projects]),
               (t("논문별", "By paper"), [(p["id"], p["title"]) for p in data["labs"]])])


def concepts(doc, data, ready):
    t = doc.t
    doc.paragraph(t("정의부터 읽고 낯선 단어가 나오면 찾아보기에서 한글, 영문 또는 약어로 찾아보세요.",
                    "Start with the definition. Look up a Korean name, English term or abbreviation in the index."), compact=True)
    tiers = {"basic": t("기초", "Foundations"), "core": t("핵심", "Core"), "advanced": t("심화", "Advanced")}
    order = {"beginner": ["basic", "core", "advanced"], "intermediate": ["core", "basic", "advanced"],
             "advanced": ["advanced", "core", "basic"]}.get(data["level"], list(tiers))
    entries = data["concepts"]
    if not entries:
        doc.section("first", 1, t("원문에서 출발하기", "Start from the text"))
        doc.paragraph(t("원문에서 확인할 수 있는 용어가 부족합니다.", "Not enough terms could be verified."))
        for p in data["labs"]:
            doc.paragraph(p["prerequisite"] or p["question"], title(p))
    n = 0
    for tier in order:
        group = [v for v in entries if v["tier"] == tier]
        if not group:
            continue
        n += 1
        doc.section(tier, n, tiers[tier])
        if len(group) > 1:
            doc.links([(v["id"], (v["en"] or v["ko"]) if doc.en else (v["ko"] or v["en"])) for v in group])
        for i, v in enumerate(group, 1):
            doc.heading(v["id"], f"§{n}.{i} {term(v)}")
            doc.paragraph(v["definition"], t("[배경지식] 정의", "[Background] Definition"))
            labels = {"easy": t("쉽게 말하면", "In everyday terms"), "precise": t("정확히는", "In detail"),
                      "prerequisite": t("선수 개념", "Prerequisites"), "importance": t("중요성", "Why it matters"),
                      "example": t("예시", "Example"), "confusion": t("헷갈리기 쉬운 점", "Common confusion")}
            keys = {"beginner": ["easy", "prerequisite", "precise", "importance", "example", "confusion"],
                    "advanced": ["precise", "confusion", "importance", "example", "easy", "prerequisite"]}.get(
                        data["level"], ["importance", "precise", "example", "confusion", "prerequisite", "easy"])
            for k in keys:
                if tier == "core" or k in ("easy", "precise", "importance"):
                    doc.paragraph(v.get(k), labels[k])
            paper = next(p for p in data["reading"] if p["id"] in v["uses"])
            doc.paragraph(v["uses"][paper["id"]]["sense"], t("[논문 근거] ", "[Paper evidence] ") + title(paper))
            doc.paragraph(join(tool(m) for m in data["methods"] if paper["id"] in m["uses"]),
                          t("이 논문의 방법", "Methods in this paper"), True)
            doc.paragraph(v["search"], t("검색어", "Search"), True)
            doc.paragraph(v["check"], t("이해 점검", "Check your understanding"))
            doc.back()
    def aliases(keys):
        return [(v["id"], v[k] + (" · " + (v["en"] or v["sense"]) if k == "abbr" else ""))
                for v in entries for k in keys if v[k]]
    doc.index([(t("한글 가나다순", "Korean names"), aliases(["ko"])),
               (t("영문·약어 A–Z", "English terms and abbreviations A–Z"), aliases(["en", "abbr"])),
               (t("원문 표기", "Source spelling"), [(v["id"], v["source"]) for v in entries
                                                 if v["source"].casefold() not in {v[k].casefold() for k in ("ko", "en", "abbr")}]),
               (t("관련 논문", "Related papers"), [(v["id"], pid + " · " + term(v)) for v in entries for pid in list(v["uses"])[:1]])])


def methods(doc, data, ready):
    t = doc.t
    entries = data["methods"]
    if len(entries) == 1:
        doc.section("idx", 1, t("이름·용도별 찾아보기", "Index by name and purpose"))
    else:
        doc.section("uses", 1, t("무엇을 알고 싶을 때 쓰나요?", "Which question does it address?"))
    doc.paragraph(t("등장 편수는 분석에 성공한 연구실 논문만 셌습니다. 현재도 사용하는지는 선배에게 확인해 보세요. "
                    "감독이 필요한 활동은 공식 교육을 받으세요.",
                    "Counts cover successfully analyzed lab papers only. Ask a colleague about current use. "
                    "Use official training for supervised activities."), t("[연구실 확인 필요]", "[Confirm with the lab]"), True)
    if not entries:
        doc.paragraph(t("분석한 원문에서 사용 근거를 확인한 방법이 없습니다.",
                        "No methods could be verified in the extracted passages."))
        for p in data["labs"]:
            doc.paragraph(p["look"] or p["ask"], title(p))
    doc.table([t("방법·도구", "Method or tool"), t("용도", "Purpose"), t("결과 형태", "Output")],
              [((v["id"], tool(v)), ("use"+v["id"], v["purpose"]), v["output"]) for v in entries], [45, 65, 58])
    if entries:
        doc.section("interpret", 2, t("원리와 결과 해석", "Principles and interpretation"))
    for i, v in enumerate(entries, 1):
        doc.heading(v["id"], f"§2.{i} {tool(v)}")
        doc.paragraph(v["category"], t("분류", "Category"), True)
        if data["level"] == "advanced":
            doc.paragraph(v["contrast"], t("익숙한 방법과의 차이", "How it differs"))
        doc.paragraph(v["principle"], t("[배경지식] 원리", "[Background] Principle"))
        doc.paragraph(v["caution"], t("해석할 때 주의할 점", "Interpretation pitfalls"))
        doc.paragraph(v["prerequisite"], t("선행지식", "Prior knowledge"))
        doc.paragraph(v["difficulty"], t("학습 난이도와 이유", "Learning difficulty and why"))
        count, total = len(v["uses"]), len(data["labs"])
        doc.heading("use" + v["id"], t(f"[논문 근거] 연구실 논문 {total}편 중 {count}편",
                                      f"[Paper evidence] {count} of {total} lab papers"), 3)
        rows = []
        for p in data["labs"]:
            use = v["uses"].get(p["id"])
            if use:
                rows.append((title(p), join([use["use"], use["spec"], f"PDF p. {use['page']}"])))
        doc.table([t("출처", "Source"), t("사용 맥락", "Reported use")], rows, [78, 90])
        doc.back()
    if len(entries) != 1:
        doc.index([(t("이름별", "By name"), [(v["id"], v["name"]) for v in entries]),
                   (t("용도별", "By purpose"), [("use"+v["id"], join([v["purpose"], v["name"]])) for v in entries])])


def reading(doc, data, ready):
    t = doc.t
    papers = data["reading"]
    doc.section("choose", 1, t("논문을 고르기", "Choose a paper"))
    doc.paragraph(t("배정 주제와 연결된 논문과 내 수준에 맞는 논문을 앞에 두었습니다. "
                    "선수 개념이 낯설면 쉬운 논문부터 읽으세요. 외부 자료는 비교용입니다.",
                    "Papers are ordered by project match and background. Start with an easier paper if the "
                    "prerequisites are new. External readings provide context."), t("[AI 분석]", "[AI analysis]"))
    if len(papers) > 5:
        doc.links([("set"+str(i), t("읽기 안내 ", "Guides ") + f"{i}–{min(i+4, len(papers))}")
                   for i in range(1, len(papers)+1, 5)])
    else:
        doc.links([(p["id"], short(title(p), 70)) for p in papers])
    ranks = {"intro": t("입문", "Introductory"), "core": t("핵심", "Core"), "advanced": t("심화", "Advanced")}
    for i, p in enumerate(papers, 1):
        if len(papers) > 5 and i % 5 == 1:
            doc.heading("set"+str(i), t("읽기 안내 ", "Reading guides ") + f"{i}–{min(i+4, len(papers))}")
        pid = p["id"]
        doc.heading(pid, f"§1.{i} {title(p)}", 3)
        tags = [ranks.get(p["difficulty"]), t("외부 참고", "External") if not p["lab"] else "",
                t("프로젝트 관련", "Project match") if pid in data["focus"] else ""]
        tags += [v["id"] + " " + v["name"] for v in data["projects"] if pid in v["papers"]]
        doc.paragraph(join(tags), compact=True).paragraph_format.keep_with_next = True
        doc.paragraph(p["question"], t("질문", "Question"))
        doc.paragraph(p.get("importance"), t("이 논문이 중요한 이유", "Why this paper matters"))
        doc.paragraph(p["why"], t("지금 읽는 이유", "Why read it now"))
        doc.paragraph(p["prerequisite"], t("선수 개념", "Prerequisites"))
        entries = [m for m in data["methods"] if pid in m["uses"]]
        doc.paragraph(join(tool(m) for m in entries) if p["lab"] else join(m["name"] for m in p["methods"]),
                      t("방법", "Methods"))
        connection = p.get("connection") or join(f'{m["name"]} — {m["use"]}' for m in p["methods"])
        doc.paragraph(connection, t("질문과 방법의 연결", "How the methods address the question"))
        doc.paragraph(p["look"], t("원문에서 볼 곳", "Where to look"))
        doc.paragraph(p["ask"], t("생각해 볼 질문", "Think about"))
        related = []
        for number, group in (("02", data["concepts"]), ("03", entries)):
            match = next((v["id"] for v in group if pid in v["uses"] and v["id"] in ready.get(number, {})), None)
            if match:
                related.append(reference(doc, ready, number, match))
        doc.links(related)
        doc.links([("e"+pid, t("읽은 뒤 근거 확인", "Check evidence after reading")), ("toc", t("목차로", "Contents"))])
    doc.section("read", 2, t("원문을 읽기", "Read the original"))
    doc.paragraph(t("서론에서 이미 알려진 사실과 아직 풀리지 않은 질문은 무엇인가요? "
                    "방법에서 그 질문과 직접 연결되는 비교 대상이나 가정을 찾아보세요.",
                    "In the introduction, what is known and which gap remains? Find the comparison or assumption "
                    "in the methods that addresses that gap."), t("질문과 방법", "Question and approach"))
    doc.heading("fig", t("§2.1 그림 읽기", "§2.1 Reading a figure"))
    doc.paragraph(t("텍스트와 캡션만으로 그림 전체를 확인할 수는 없습니다. PDF에서 축과 단위, 범례, 비교 대상을 짚으세요. "
                    "무엇을 직접 관찰했고 저자는 어떻게 해석했나요? 표와 증명에서는 열 제목과 가정부터 보세요.",
                    "Text and captions cannot show the whole figure. Check the PDF for axes, units, legend and "
                    "comparisons. What do you observe directly and what do the authors infer? For tables and proofs, "
                    "start with column labels and assumptions."))
    doc.paragraph(t("함께 변했다는 근거와 원인이라는 근거를 구별해 보세요. 다른 설명이나 불확실성이 남아 있나요? "
                    "가정을 바꾸면 결론이 유지될까요?", "Distinguish association from evidence of causation. What alternatives "
                    "or uncertainties remain? Does the conclusion survive a change of assumptions?"),
                  t("주장과 한계", "Claims and limits"))
    doc.section("practice", 3, t("연습하기", "Try it yourself"))
    for i, ex in enumerate(data["practice"], 1):
        doc.heading("ex"+str(i), f"§3.{i} " + ex["title"])
        doc.links([(ex["paper"], title(next(p for p in papers if p["id"] == ex["paper"])))])
        doc.paragraph(ex["purpose"], t("목적", "Purpose"))
        doc.paragraph(join([ex["prerequisite"], ex["tools"], str(ex["minutes"]) + t("분 내외", " min")]),
                      t("선수 지식 · 도구 · 예상 시간", "Background · tools · time"), True)
        doc.paragraph(ex["task"], t("해볼 일", "Try"))
        doc.paragraph(ex["check"], t("스스로 점검", "Self-check"))
    doc.section("evidence", 4, t("읽은 뒤 근거 확인하기", "Check evidence after reading"))
    doc.heading("appendix", t("부록 · 원문을 읽은 뒤 펼쳐보기", "Appendix · Open after reading the original"))
    doc.paragraph(t("PDF 쪽수는 원본 파일의 첫 장부터 셉니다. 발췌문은 줄바꿈과 공백을 정리했습니다.",
                    "PDF pages count from the first page of each source. Excerpts normalize line breaks and spaces."), compact=True)
    for i, p in enumerate(data["papers"], 1):
        if len(data["papers"]) > 5 and i % 5 == 1:
            doc.heading("batch"+str(i), t("원문 ", "Sources ") + f"{i}–{min(i+4, len(data['papers']))}")
        pid = p["id"]
        doc.heading("e"+pid, f"§4.{i} {title(p)}", 3)
        doc.paragraph(p["filename"], t("연구실 논문", "Lab paper") if p["lab"] else t("외부 참고", "External reading"), True).paragraph_format.keep_with_next = True
        if p.get("error"):
            doc.paragraph(t("PDF에서 읽을 수 있는 본문이 없습니다.", "No readable PDF text.") if p["error"] == "pdf_unreadable"
                          else t("분석을 완료하지 못했습니다. ", "Could not complete analysis. ") + p["error"])
            continue
        doc.paragraph(p["finding"], t("[논문 근거]", "[Paper evidence]"))
        for q in p["quotes"]:
            doc.paragraph("“" + q["quote"] + "”", f"PDF p. {q['page']}", True)
        if not p["quotes"]:
            doc.paragraph(t("원문과 대조된 문장 없음", "No excerpt verified."), compact=True)
        if p["partial"]:
            doc.paragraph(t("긴 논문이라 구간별 발췌만 분석했습니다.", "Only distributed excerpts were analyzed."), compact=True)
        if p["blank"]:
            doc.paragraph(", ".join(map(str, p["blank"])), t("텍스트 추출 불가 · PDF", "Unreadable text · PDF"), True)
        doc.links([(pid, t("읽기 안내로", "Reading guide")), ("idx", t("색인으로", "Index"))])
    review = data["review"]
    if review:
        doc.heading("review", t("[사용자 제공] 리뷰", "[User input] Review"))
        doc.paragraph(join(clean(str(review.get(k, ""))) for k in ("name", "field", "stars", "comment")))
    doc.index([(t("제목별 읽기 안내", "Reading guides by title"), [(p["id"], p["title"]) for p in papers]),
               (t("출처와 발췌", "Sources and excerpts"),
                [("e"+p["id"], join([p.get("year"), p["filename"]])) for p in data["papers"]])])


def render_chapter(number, data, ready, doc):
    [start, lab, concepts, methods, reading][int(number)](doc, data, ready)
