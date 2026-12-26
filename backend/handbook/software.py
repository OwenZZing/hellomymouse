import re

if __package__.startswith("backend."):
    from ..parser.section_splitter import split_sections
else:
    from parser.section_splitter import split_sections


_NAMES = {
    "Prism": r"(?:GraphPad\s*)?Prism",
    "ImageJ": r"(?:NIH\s+)?Image\s*J",
    "Microsoft Excel": r"(?:Microsoft\s+|MS\s+)?Excel",
    "MATLAB": r"MATLAB",
    "ANOVA": r"ANOVA|analysis of variance",
    "Tukey": r"Tukey",
    "CellProfiler": r"Cell\s*Profiler",
    "SigmaStat": r"Sigma\s*Stat",
    "SPSS": r"(?:IBM\s+)?SPSS(?: Statistics)?",
    "RStudio": r"RStudio",
    "NumPy": r"NumPy",
    "SciPy": r"SciPy",
    "scikit-learn": r"scikit[- ]learn",
    "PyTorch": r"PyTorch",
    "TensorFlow": r"TensorFlow",
}
_LABELS = tuple(_NAMES)
_TOOL = re.compile(r"(?<![\w.-])(?:" + "|".join(f"({s})" for s in _NAMES.values()) +
                   r")(?![a-z_])", re.I | re.ASCII)
_VERSION = re.compile(r"\s*\(?\s*((?:(?:version|ver\.?|v\.?)\s*)?(?:R20\d\d[ab]|\d+(?:\.\d+)*[a-z]?))\b", re.I | re.ASCII)
_EXCLUDE = re.compile(r"references|acknowledg|bibliography|introduction|background|related work|"
                      r"literature review|future work|참고\s*문헌|서론|연구\s*배경|이론적\s*배경|한계", re.I)
_NEGATIVE = re.compile(
    r"\b(?:not|never|without|instead of|rather than|could|would|might|will|(?:previous|earlier|prior|other) "
    r"(?:work|studies|study|groups?|authors?|researchers?)|et al)\b|사용하지|선행\s*연구|이전\s*연구", re.I)
_BEFORE = re.compile(
    r"\b(?:using|used|utili[sz]ed|via|exported to|code in|implemented in|performed|"
    r"computed|analy[sz]ed|processed|quantified|calculated|measured|recorded|segmented|"
    r"generated|simulated|trained|test(?:s|ing)?|compared|fit(?:ted)?|plotted)\b.{0,82}$", re.I)
_AFTER = re.compile(r"^.{0,45}?\b(?:was|were|is)\s+(?:used|employed|applied|performed|conducted)\b|"
                    r"^.{0,34}?(?:이용|활용|사용|분석|측정|처리|검정)", re.I)
_STATISTICS = re.compile(r"\b(?:one|two|three|multi)[- ]way|repeated[- ]measures|post[- ]?hoc|"
                         r"multiple[- ]comparisons?|followed by|HSD|revealed|showed|[pF]\s*[=(<]", re.I)
_ANALYSIS = re.compile(r"(?mi)^[ \t]*(?:data analysis|statistical analyses|statistics|자료 분석|통계 처리)[ \t]*$")
_CITATION = re.compile(r"(?m)^[ \t]*(?:\d+[.)]|\[\d+\])\s+[A-Z]")


def _label(match):
    return _LABELS[match.lastindex - 1]


def _canonical(name):
    if re.fullmatch(r"(?:(?:one|two|three)[- ]way )?(?:repeated[- ]measures )?ANOVA", name, re.I):
        return "ANOVA"
    if re.fullmatch(r"Tukey(?:[’']s)?(?: (?:HSD|post[- ]?hoc|multiple[- ]comparisons?|tests?))+", name, re.I):
        return "Tukey"
    match = _TOOL.match(name)
    if match:
        suffix = name[match.end():].strip()
        if not suffix or _VERSION.match(suffix) or suffix.casefold() == "software":
            return _label(match)
    return name


METHOD_GROUPS = {
    "experimental": ("실험 기법", "Experimental techniques"),
    "statistics": ("통계", "Statistics"),
    "software": ("프로그램", "Software"),
    "analysis": ("분석 방법과 모델", "Analysis methods and models"),
    "equipment": ("장비와 재료", "Equipment and materials"),
    "theory": ("이론과 증명", "Theory and proofs"),
    "other": ("기타 연구 방법", "Other methods"),
}
_PROGRAMS = set(_NAMES).difference({"ANOVA", "Tukey"})
_LAB_KIT = re.compile(
    r"\b(?:RNA?easy|DNeasy|QIAamp|QIAquick|TRIzol|ELISA|q?PCR|DNA|RNA|cDNA|"
    r"extraction|purification|isolation|assay|staining|reagent|antibody|protein|enzyme)\b|"
    r"시약|추출|정제|항체|효소|염색|단백질", re.I)
_DEV_KIT = re.compile(r"\b(?:software development|developer|sdk|toolkit|programming)\b|개발\s*(?:도구|키트)", re.I)
_CATEGORY_PATTERNS = (
    ("software", r"software|program|package|library|libraries|framework|소프트웨어|프로그램|패키지|라이브러리|프레임워크"),
    ("statistics", r"statistic|post[- ]?hoc|correlation|regression|통계|사후\s*검정|상관\s*분석|회귀"),
    ("equipment", r"equipment|instrument|apparatus|material|device|reagent|antibod|장비|기기|기자재|재료|시약|항체"),
    ("theory", r"theor|proof|axiom|이론|증명|공리"),
    ("experimental", r"experiment|assay|behavioral|behavioural|measurement|imaging|실험|기법|행동|측정|촬영"),
    ("analysis", r"algorithm|model|comput|simulat|analysis|metric|dataset|알고리즘|모델|계산|시뮬레이션|분석|지표|데이터셋"),
)


def method_group(entry):
    name = _canonical(entry["name"])
    if name in _PROGRAMS or re.fullmatch(r"CoLocali[sz]er(?: Pro)?|EthoVision(?: XT)?|Fiji|Python", name, re.I):
        return "software"
    if (re.search(r"\b(?:thermal cycler|thermocycler|(?:q|rt[- ])?pcr (?:detection )?(?:system|instrument)|"
                  r"confocal microscope)\b", name, re.I)
            and not re.search(r"\b(?:software|driver|plugin|library|package)\b|소프트웨어|프로그램", name, re.I)):
        return "equipment"
    if re.search(r"\bkit(?:s)?\b|키트", name, re.I):
        if _DEV_KIT.search(name):
            return "software"
        if (_LAB_KIT.search(name) or _LAB_KIT.search(entry.get("category", ""))
                or any(_LAB_KIT.search(use.get("evidence", "")) for use in entry.get("uses", {}).values())):
            return "equipment"
    if re.search(r"\b(?:ANOVA|ANCOVA|Tukey|Spearman|Pearson|t[- ]test|Mann[-– ]Whitney|Wilcoxon)\b|"
                 r"분산분석|상관계수|검정$", name, re.I):
        return "statistics"
    if re.fullmatch(r"SVM|support vector machine|서포트 벡터 머신", name, re.I):
        return "analysis"
    family = entry.get("family")
    if family in METHOD_GROUPS and family != "other":
        return family
    category = entry.get("category", "")
    return next((key for key, pattern in _CATEGORY_PATTERNS if re.search(pattern, category, re.I)), "other")


def scan_usage(pages):
    found = {}
    skip = False
    for page, raw in enumerate(pages, 1):
        raw = re.sub(r"(?mi)^\s*(bibliography|works cited|references and notes)\s*$", "References", raw)
        for section, text in split_sections(raw).items():
            if section not in ("full", "preamble"):
                skip = bool(_EXCLUDE.match(section))
            if skip:
                analysis = _ANALYSIS.search(text)
                if not analysis:
                    continue
                text = _CITATION.split(text[analysis.end():], maxsplit=1)[0]
            normalized = " ".join(text.split())
            for match in _TOOL.finditer(normalized):
                name = _label(match)
                if name in found:
                    continue
                left = normalized[max(0, match.start()-105):match.start()]
                right = normalized[match.end():match.end()+90]
                before = re.split(r"[.!?]\s+", left)[-1]
                after = re.split(r"[.!?]\s+", right, maxsplit=1)[0]
                if _NEGATIVE.search(before) or _NEGATIVE.search(after[:35]):
                    continue
                stats = name in {"ANOVA", "Tukey"}
                if not (_BEFORE.search(before) or _AFTER.search(after) or
                        (stats and _STATISTICS.search(before + after))):
                    continue
                if name == "Prism" and match[0] != "Prism" and not re.search(
                        r"graphpad|statistics|software|analysis|\btest|분석|통계", before + match[0] + after, re.I):
                    continue
                version = None if stats else _VERSION.match(after)
                lead = re.split(r"[\x00-\x1f]", before[-70:])[-1]
                end = re.split(r"[\x00-\x1f]", after[:50], maxsplit=1)[0]
                evidence = (lead + match[0] + end).strip()
                found[name] = dict(page=page, evidence=evidence, spec=version[1] if version else "")
    return found


def _local_method(name, en):
    def tr(ko, english):
        return english if en else ko

    stats = name in {"ANOVA", "Tukey"}
    if name == "ANOVA":
        purpose = tr("집단 평균이 서로 다를까?", "Do the group means differ?")
        principle = tr("분산분석은 집단 사이의 변동을 집단 안의 변동과 비교합니다.",
                       "ANOVA compares variation between groups with variation within groups.")
        output = tr("집단 안의 변동에 비해 집단 사이의 변동이 클수록 F값이 커집니다.",
                    "The F statistic rises as between-group variation grows relative to within-group variation.")
        caution = tr("전체 검정 결과만으로는 어느 두 집단이 다른지 알 수 없습니다.", "An overall result does not identify the differing pairs.")
    elif name == "Tukey":
        purpose = tr("어떤 집단 쌍의 평균이 다를까?", "Which pairs of means differ?")
        principle = tr("여러 집단을 둘씩 비교하면 우연히 차이가 나타날 기회도 늘어납니다.",
                       "Testing many pairs of groups creates more chances for a false positive.")
        output = tr("Tukey 검정은 이 점을 반영해 각 쌍의 평균 차이와 보정된 p값을 보여 줍니다.",
                    "Tukey’s test reports the mean difference for each pair and adjusts the p-values for multiple comparisons.")
        caution = tr("p값만으로는 평균 차이의 크기나 추정의 정밀도를 알 수 없습니다.",
                     "A p-value alone does not show how large or precise the estimated difference is.")
    elif name in {"ImageJ", "CellProfiler"}:
        purpose = tr("이미지에서 어떤 차이를 수치로 비교할까?", "Which image properties can be compared?")
        principle = tr("이 프로그램은 영상의 각 영역에 있는 화소값을 수치로 요약합니다.",
                       "The software summarizes pixel values within each image region.")
        output = tr("예를 들어 영역별 평균 밝기를 구하면 영상의 어느 부분이 더 밝은지 비교할 수 있습니다.",
                    "For example, mean pixel intensity shows which region is brighter.")
        caution = tr("영상마다 축척이나 측정 기준이 다르면 같은 대상도 측정값이 달라질 수 있습니다.",
                     "Different image scales or measurement criteria can change the values for the same object.")
    elif name == "Microsoft Excel":
        purpose = tr("표에서 무엇을 비교할까?", "What is compared in the table?")
        principle = tr("행과 열로 관측값과 변수를 구분합니다.", "Rows and columns organize observations and variables.")
        output = tr("예를 들어 한 열에 측정값을 모으면 그 열의 평균을 구할 수 있습니다.",
                    "For example, you can calculate the mean of the measurements in one column.")
        caution = tr("AVERAGE 함수는 빈칸을 건너뛰지만 숫자 0은 계산에 포함합니다. 빠진 값을 0으로 채우면 평균이 달라질 수 있습니다.",
                     "AVERAGE skips blank cells but counts zeros. Replacing missing values with zeros can change the mean.")
    else:
        purpose = tr("자료의 차이나 패턴을 어떻게 비교할까?", "How do the measurements compare?")
        principle = tr("관측값에 논문에서 선택한 계산법을 적용합니다.", "Computations depend on the analysis chosen by the authors.")
        output = tr("같은 자료도 계산법에 따라 서로 다른 요약값이 나올 수 있습니다.",
                    "Different calculations can produce different summaries of the same data.")
        caution = tr("프로그램 이름만으로 어떤 검정을 썼는지 알 수 없습니다.", "Software names alone do not identify a test.")
    return dict(name=name, category=tr("통계", "Statistics") if stats else tr("소프트웨어", "Software"),
                purpose=purpose, principle=principle, output=output, caution=caution,
                contrast="", uses={})


_USES = {
    "ANOVA": ("분산분석으로 집단 간 차이를 검정했습니다.", "Tested group differences by analysis of variance."),
    "Tukey": ("여러 집단의 평균을 쌍별로 비교했습니다.", "Compared pairs of group means."),
    "Prism": ("자료의 통계 분석에 사용했습니다.", "Used for statistical analysis."),
    "Microsoft Excel": ("표 형식의 자료를 처리했습니다.", "Processed tabular data."),
    "ImageJ": ("영상 분석에 사용했습니다.", "Used for image analysis."),
    "CellProfiler": ("영상 분석에 사용했습니다.", "Used for image analysis."),
}


def _verified_usage(source, usage):
    fragment = usage["evidence"]
    if not fragment:
        return False
    for page, section, text in source.get("evidence", ()):
        if page != usage["page"] or _EXCLUDE.match(section) or fragment not in text:
            continue
        start = text.index(fragment)
        before = re.split(r"[.!?]\s+", text[max(0, start-105):start])[-1]
        after = re.split(r"[.!?]\s+", text[start+len(fragment):start+len(fragment)+45], maxsplit=1)[0]
        if not _NEGATIVE.search(before + fragment + after):
            return True
    return False


def supplement_methods(methods, labs, sources, en):
    merged = {}
    for entry in methods:
        name = _canonical(entry["name"])
        target = merged.setdefault(name, {**entry, "name": name, "uses": {}})
        for pid, usage in entry["uses"].items():
            hits = sources[pid].get("usage")
            if hits is not None and name in _NAMES and name not in hits and not _verified_usage(sources[pid], usage):
                continue
            if hits and name in hits and not usage["spec"] and usage["page"] == hits[name]["page"]:
                usage = dict(usage, spec=hits[name]["spec"])
            target["uses"].setdefault(pid, usage)
    next_id = len(methods) + 1
    for paper in labs:
        pid = paper["id"]
        for name, evidence in sources[pid].get("usage", {}).items():
            if name not in merged:
                merged[name] = dict(_local_method(name, en), id=f"M{next_id:02}")
                next_id += 1
            entry = merged[name]
            uses = entry["uses"]
            if pid not in uses:
                description = _USES.get(name, ("자료 처리에 사용했습니다.", "Used in data processing."))
                uses[pid] = dict(evidence, use=description[en])
    methods[:] = [entry for entry in merged.values() if entry["uses"]]
