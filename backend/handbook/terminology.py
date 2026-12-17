import re
from collections import Counter, defaultdict
from copy import deepcopy


_PARTICLES = (("은", "는"), ("이", "가"), ("을", "를"), ("과", "와"), ("으로", "로"))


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


def display_terms(data):
    if data["en"] or not any(v["abbr"] for v in data["concepts"]):
        return data
    data = deepcopy(data)
    shorten = _shortener(data["concepts"])
    if not shorten:
        return data

    def rewrite(entry, keys):
        for key in keys.split():
            if entry.get(key):
                entry[key] = shorten(entry[key])

    for term in data["concepts"]:
        rewrite(term, "definition easy precise example confusion importance group")
        if term.get("display"):
            code = re.escape(term["abbr"])
            redundant = re.compile(r"(?:^|(?<=[.!?] ))(?:논문에서(?:는)?\s*)?(?:" + code + r"[을를]\s+)?"
                                   + code + r"(?:이?라고|으로|로)\s*줄여\s*(?:씁니다|부릅니다|쓴다|부른다)\.(?:\s+|$)")
            for key in ("definition", "easy", "precise", "importance"):
                if term.get(key):
                    term[key] = redundant.sub("", term[key]).strip() or term[key]
        for usage in term["uses"].values():
            rewrite(usage, "sense")
    for project in data["projects"]:
        rewrite(project, "name")
    overview = data["overview"]
    rewrite(overview, "intro significance approach")
    if overview:
        overview["questions"] = [shorten(q) for q in overview["questions"]]
        for theme in overview["themes"].values():
            rewrite(theme, "explanation importance")
    for paper in data["papers"]:
        rewrite(paper, "topic question importance subject finding prerequisite look connection")
    for method in data["methods"]:
        rewrite(method, "purpose principle output caution contrast prerequisite difficulty")
        for usage in method["uses"].values():
            rewrite(usage, "use")
    return data
