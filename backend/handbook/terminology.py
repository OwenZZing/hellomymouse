import re
from collections import Counter, defaultdict
from copy import deepcopy


_PARTICLES = (("은", "는"), ("이", "가"), ("을", "를"), ("과", "와"), ("으로", "로"))
_AFTER_CONSONANT = {vowel: consonant for consonant, vowel in _PARTICLES}


def _particle(name, suffix):
    if not suffix:
        return ""
    last = name[-1].upper()
    if suffix in ("으로", "로") and last in "LR178":
        return "로"
    return next(pair[0 if last in "LMNR013678" else 1] for pair in _PARTICLES if suffix in pair)


def _shortener(terms):
    counts = Counter(term["abbr"].casefold() for term in terms if term["abbr"])
    names = defaultdict(set)
    for term in terms:
        abbr = term["abbr"]
        if not re.fullmatch(r"(?=.*[a-zA-Z])[a-zA-Z0-9α-ωΑ-Ω+./-]{2,24}", abbr):
            continue
        ko = term["ko"].removesuffix(f"({abbr})").strip()
        if not re.search("[가-힣]", ko):
            continue
        full = term["en"].removesuffix(f"({abbr})").strip()
        short = abbr if counts[abbr.casefold()] == 1 else full
        if not short or (counts[abbr.casefold()] > 1 and short.casefold() == abbr.casefold()):
            continue
        term.update(ko=ko, en=full, display=short)
        names[ko].add(short)
        if abbr == "ENT1" and "nucleoside transporter" in full.casefold():
            names["엔티원"].add(short)
        for label in term.get("ko_aliases", ()):
            names[label].add(short)
            names[f"{label}({abbr})"].add(short)
            names[f"{abbr}({label})"].add(short)
        for alias in (abbr, full):
            if alias:
                names[f"{ko}({alias})"].add(short)
                names[f"{alias}({ko})"].add(short)
        if full:
            names[f"{ko}({full}, {abbr})"].add(short)
            names[f"{ko}({abbr}, {full})"].add(short)
            names[f"{abbr}({full})"].add(short)
            names[f"{abbr}({full}, {ko})"].add(short)
            names[f"{full}({ko}, {abbr})"].add(short)
    compact = defaultdict(set)
    for name, labels in names.items():
        compact[name.replace(" ", "")].update(labels)
    if not names:
        return None
    labels = "|".join(re.escape(k).replace(r"\ ", r"\s*").replace(r"\(", r"\s*\(")
                      for k in sorted(names, key=len, reverse=True))
    pattern = re.compile(r"(?<!\w)(" + labels + r")"
                         r"(?:(으로|로|[은는이가을를과와])(?=$|\W|서|써|부터|만|도)|"
                         r"(?=$|\W|[의에도만인들]|부터|처럼|보다|하고|까지|입니|이[다며고라]|라고))")

    def replace(match):
        choices = compact[re.sub(r"\s", "", match[1])]
        if len(choices) != 1:
            return match[0]
        short = next(iter(choices))
        return short + _particle(short, match[2])

    def shorten(text):
        return pattern.sub(replace, text)

    return shorten


_DIRECTIVE = re.compile(
    r"(?:세요|십시오|봅시다|합시다|(?:해|떠올려|살펴|읽어|그려)\s*(?:볼까요|보자)|"
    r"(?:확인|비교|구분|주의|유의|기억)하자|"
    r"(?:(?:확인|비교|구분|주의|유의|기억)해야|봐야)\s*(?:합니다|해요|한다)|"
    r"(?:먼저|다음으로|그런 다음).*(?:확인한다|살펴본다|확인해 본다))[.!?。！？]*$|"
    r"^(?:please\b|let['’]s\b|you (?:should|must|need to)\b|"
    r"(?:check|compare|consider|imagine|verify|identify|try|ask|explain|remember|confirm|"
    r"look (?:at|for)|think (?:of|about)|make sure|pay attention to|notice|focus on|"
    r"start (?:by|with)|use(?! of\b)|read(?! (?:counts?|lengths?)\b)|review (?:the|your))\s+)", re.I)


def _explanatory(text):
    return " ".join(s for s in re.split(r"(?<=[.!?。！？])\s+", text.strip()) if not _DIRECTIVE.search(s))


def matches_language(text, en):
    if en:
        return bool(re.search("[a-zA-Z]", text)) and not re.search("[가-힣]", text)
    return bool(re.search("[가-힣]{2}", text)) and not re.match(
        r"^(?:what|why|how|where|when|which|can|did|does|do|is|are|could|would)\s", text, re.I)


def _reading_question(paper, en):
    question = paper["question"]
    if matches_language(question, en):
        return question
    names = []
    for term in paper.get("terms", []):
        name = term.get("en" if en else "ko") or term.get("abbr")
        if name and name not in names:
            names.append(name)
    if len(names) >= 2:
        return (f"How do {names[0]} and {names[1]} relate to the research question?" if en else
                f"이 연구에서 ‘{names[0]}’와 ‘{names[1]}’는 각각 어떤 역할을 할까?")
    topic = next((paper[k] for k in ("topic", "subject") if matches_language(paper.get(k, ""), en)), "")
    subject = topic or next(iter(names), "")
    if subject:
        return (f"What question about {subject} did the researchers explore?" if en else
                f"연구진은 ‘{subject}’에 관해 무엇을 알아보려 했을까?")
    return "What did the researchers set out to explain?" if en else "연구진이 설명하고자 한 현상은 무엇일까?"


def display_terms(data, *, abbreviate=True, sources=None):
    data = deepcopy(data)
    support = False
    if not data["en"]:
        for term in data["concepts"]:
            if term.get("ko") == "신경교세포 간호":
                term["ko"] = "신경교세포의 보조 기능"
                support = True
    shorten = _shortener(data["concepts"]) if abbreviate and not data["en"] else None

    def prose(text):
        text = _explanatory(text)
        if support:
            text = re.sub(r"신경교세포 간호(는|가|를|와|로)?(?=$|\W|[의에도만])",
                          lambda m: "신경교세포의 보조 기능" + _AFTER_CONSONANT.get(m[1], ""), text)
        return shorten(text) if shorten else text

    def rewrite(entry, keys):
        for key in keys.split():
            if entry.get(key):
                entry[key] = prose(entry[key])

    for term in data["concepts"]:
        rewrite(term, "definition easy precise example confusion importance")
        if shorten and term.get("group"):
            term["group"] = shorten(term["group"])
        if term.get("display"):
            code = re.escape(term["abbr"])
            redundant = re.compile(r"(?:^|(?<=[.!?] ))(?:논문에서(?:는)?\s*)?(?:" + code + r"[을를]\s+)?"
                                   + code + r"(?:이?라고|으로|로)\s*줄여\s*(?:씁니다|부릅니다|쓴다|부른다)\.(?:\s+|$)")
            for key in ("definition", "easy", "precise", "importance"):
                if term.get(key):
                    term[key] = redundant.sub("", term[key]).strip() or term[key]
        for usage in term["uses"].values():
            rewrite(usage, "sense")
    if shorten:
        for project in data["projects"]:
            project["name"] = shorten(project["name"])
    overview = data["overview"]
    rewrite(overview, "intro significance approach")
    if overview:
        for theme in overview["themes"].values():
            rewrite(theme, "explanation importance")
    for paper in data["papers"]:
        localized = overview.get("localized", {}).get(paper.get("id"), {})
        for field in ("topic", "question", "finding"):
            value = localized.get(field, "")
            if not matches_language(paper.get(field, ""), data["en"]) and matches_language(value, data["en"]):
                paper[field] = value
        rewrite(paper, "topic question importance subject finding prerequisite connection")
        if "question" in paper:
            paper["question"] = prose(_reading_question(paper, data["en"]))
        if not data["en"] and sources:
            evidence = sources.get(paper.get("id"), {}).get("evidence", ())
            if any(re.search(r"\bdorsal\s+striatum\b", text, re.I) for _, section, text in evidence
                   if not section.startswith(("references", "acknowledg", "참고"))):
                for key in ("topic", "question", "importance", "subject", "finding", "prerequisite", "connection"):
                    if paper.get(key):
                        paper[key] = re.sub(r"도배엽\s*선조체", "등쪽 선조체", paper[key])
    for method in data["methods"]:
        rewrite(method, "purpose principle output caution contrast prerequisite difficulty")
        if "purpose" in method and not method["purpose"]:
            method["purpose"] = method.get("principle") or method["name"]
        for usage in method["uses"].values():
            rewrite(usage, "use")
    return data
