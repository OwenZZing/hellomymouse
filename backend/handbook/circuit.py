import re


GPE_NAMES = ("external globus pallidus", "external segment of the globus pallidus",
             "external segment of globus pallidus", "globus pallidus externus")
_NAMES = {
    "basal": {"기저핵", "기저신경절", "basalganglia", "basalnuclei"},
    "striatum": {"선조체", "줄무늬체", "striatum"},
    "dorsal": {"등쪽선조체", "배측선조체", "dorsalstriatum"},
    "medial": {"배내측선조체", "등안쪽선조체", "dorsomedialstriatum"},
    "lateral": {"배외측선조체", "등가쪽선조체", "dorsolateralstriatum"},
    "pallidum": {"외측창백핵", "창백핵외절", *(name.replace(" ", "") for name in GPE_NAMES)},
}


def _region(entry):
    names = {entry.get(k, "").casefold().replace(" ", "").replace("-", "") for k in ("ko", "en", "source")}
    return next((role for role, labels in _NAMES.items() if names & labels), None)


def circuit_prerequisites(entries):
    regions = {_region(v): v["id"] for v in entries}
    if "striatum" in regions and "pallidum" in regions:
        yield regions["pallidum"], regions["striatum"]


_MSN_NAMES = {
    "d": ("직접 경로 중형 가시 뉴런", "direct medium spiny neuron"),
    "i": ("간접 경로 중형 가시 뉴런", "indirect medium spiny neuron"),
}


def _msn_path(entry):
    for field in ("en", "ko", "source"):
        name = re.sub(r"[\s‐‑–-]+", "", entry.get(field, "").casefold())
        name = re.sub(r"\([di]msns?\)$", "", name)
        match = re.fullmatch(r"(indirect|direct)(?:pathway)?medium(?:sized)?spinyneurons?", name)
        if match:
            return match[1][0]
        match = re.fullmatch(r"(간접|직접)(?:경로)?중형가시(?:뉴런|신경세포)", name)
        if match:
            return "i" if match[1] == "간접" else "d"
    return None


def pair_msn_terms(entries, en):
    paths = {_msn_path(entry): i for i, entry in enumerate(entries)}
    paths.pop(None, None)
    regions = {_region(entry) for entry in entries}
    if regions & {"striatum", "medial", "lateral", "dorsal"}:
        for i, entry in enumerate(entries):
            if re.fullmatch(r"[di]MSNs?", entry.get("abbr", "")):
                paths.setdefault(entry["abbr"][0], i)
    if len(paths) != 1:
        return entries
    path, index = next(iter(paths.items()))
    original = entries[index]
    other = "d" if path == "i" else "i"
    ko, english = _MSN_NAMES[other]
    plural = not re.fullmatch(r"[di]msn", original.get("abbr") or original.get("source", ""), re.I)
    suffix = "MSNs" if plural else "MSN"
    abbr = other + suffix
    if any(re.fullmatch(other + "MSNs?", entry.get("abbr", ""), re.I) for entry in entries):
        return entries
    pallidum = "GPe" if "pallidum" in regions else "외측 창백핵"
    topic, conjunction = ("는", "와") if plural else ("은", "과")
    definition = (
        "The output nuclei of the basal ganglia relay signals to other brain regions. "
        "Direct pathway neurons (dMSNs) project straight to these nuclei. Indirect pathway neurons (iMSNs) "
        "influence their activity through other regions, including the external globus pallidus." if en else
        "기저핵에서 다른 뇌 영역으로 신호를 내보내는 곳을 출력핵이라고 합니다. "
        f"선조체의 d{suffix}{topic} 출력핵으로 직접 신호를 보냅니다. "
        f"i{suffix}{topic} {pallidum} 같은 부위를 거쳐 출력핵의 활동에 영향을 줍니다.")
    if {"medial", "lateral"} <= regions:
        easy = ("DMS and DLS describe where a cell is. The letters d and i in dMSNs and iMSNs tell you "
                "which pathway the cell belongs to. Both cell types occur in both regions." if en else
                f"DMS와 DLS는 세포가 어디에 있는지를, d{suffix}{conjunction} i{suffix}{topic} 어느 경로에 속하는지를 알려 줍니다. "
                "DMS에도 DLS에도 두 종류의 세포가 모두 있습니다.")
    else:
        easy = ("The d stands for direct and the i stands for indirect." if en else
                "앞의 d는 직접 경로를 뜻하는 direct에서, i는 간접 경로를 뜻하는 indirect에서 왔습니다.")
    companion = dict(id=f"BG_{other}MSN", ko=ko, en=english + ("s" if plural else ""), abbr=abbr,
                     definition=definition, easy=easy, source="", uses={}, background=True, group=original.get("group"))
    return entries[:index+1] + [companion] + entries[index+1:]


_PAIRED_REGIONS = {
    "medial": ("DMS", "dorsomedial striatum", ("배내측 선조체", "배측내측 선조체", "등안쪽 선조체"),
               "DMS는 등쪽 선조체 가운데 뇌의 중심선에 가까운 부위입니다.",
               "The DMS is the part of the dorsal striatum closer to the brain’s midline."),
    "lateral": ("DLS", "dorsolateral striatum", ("배외측 선조체", "배측외측 선조체", "등가쪽 선조체"),
                "DLS는 등쪽 선조체 가운데 뇌의 중심선에서 먼 바깥쪽 부위입니다.",
                "The DLS is the part of the dorsal striatum farther from the brain’s midline."),
    "pallidum": ("GPe", "external globus pallidus",
                 ("외측 창백핵", "외창백핵", "외부 창백핵", "외측 담창구", "외부 담창구", "창백핵 외절", "외측 창상구"),
                 "GPe는 기저핵에 속하는 창백핵의 바깥 부분으로, 선조체에서 신호를 받습니다.",
                 "The GPe is the outer part of the globus pallidus, a basal ganglia structure that receives input from the striatum."),
}


def _supplement_regions(entries, sources, en):
    result, pallidum = [], None
    for entry in entries:
        if entry.get("en", "").casefold() in GPE_NAMES:
            if pallidum is not None:
                pallidum["uses"] = {**entry.get("uses", {}), **pallidum.get("uses", {})}
                pallidum["abbr"] = pallidum.get("abbr") or entry.get("abbr", "")
                continue
            entry = pallidum = dict(entry)
        result.append(entry)
    passages = [text for source in sources.values() for _, section, text in source["evidence"]
                if not section.startswith(("references", "acknowledg", "참고"))]
    for role, (code, name, labels, ko_text, en_text) in _PAIRED_REGIONS.items():
        names = "|".join(GPE_NAMES) if role == "pallidum" else name
        pair = re.compile(r"\b(?i:" + names + r")\s*\(\s*" + code + r"\s*[);,]")
        if not any(pair.search(text) for text in passages):
            continue
        aliases = {s.replace(" ", "") for s in labels}
        match = next((i for i, v in enumerate(result) if _region(v) == role or
                      (v.get("abbr") == code and v.get("ko", "").replace(" ", "") in aliases)), None)
        if match is not None:
            term = result[match]
            result[match] = dict(term, abbr=code, ko=labels[0], ko_aliases=labels)
        elif not any(v.get("abbr") == code for v in result):
            result.append(dict(id="BG_" + code, ko=labels[0], ko_aliases=labels, en=name, abbr=code,
                               definition=en_text if en else ko_text, easy="", source="", uses={}, background=True))
    return result


def circuit_context(entries, en, sources=None):
    if sources:
        entries = _supplement_regions(entries, sources, en)
    regions = {v["id"]: _region(v) for v in entries}
    if not set(regions.values()) & {"striatum", "dorsal", "medial", "lateral"}:
        return entries, set()
    basal = dict(ko="기저핵", en="basal ganglia",
                 definition=("The basal ganglia are a set of interconnected nuclei beneath the cerebral cortex "
                             "that contribute to action selection and learning." if en else
                             "기저핵은 대뇌피질 아래에 있는 여러 신경핵의 집합으로, 행동을 선택하고 학습하는 데 관여합니다."),
                 easy=("A nucleus here means a cluster of nerve cell bodies. The activity of one nucleus can "
                       "change as an animal learns an action even when another nucleus responds differently."
                       if en else "여기서 신경핵은 신경세포의 세포체가 모여 있는 부위를 뜻합니다. 같은 행동을 할 때도 "
                       "신경핵마다 활동 양상이 달라서 한 부위에서 관찰한 변화를 기저핵 전체의 변화로 해석하기는 어렵습니다."))
    striatum = dict(ko="선조체", en="striatum", parent=basal,
                    definition=("The striatum is a major input region of the basal ganglia. It receives signals "
                                "from the cerebral cortex and helps link actions to their outcomes." if en else
                                "선조체는 대뇌피질의 신호를 받는 기저핵의 주요 입력 부위로, 행동과 결과의 관계를 학습하는 데 관여합니다."),
                    easy=("Different parts of the striatum receive signals from different areas of the cortex. "
                          "A change confined to one part can be hard to detect in an average across the whole region." if en else
                          "선조체는 위치에 따라 신호를 받는 대뇌피질 영역이 다릅니다. 일부에서만 나타난 변화는 "
                          "선조체 전체의 평균을 내면 잘 드러나지 않을 수 있습니다."))
    result = []
    for entry in entries:
        role = regions[entry["id"]]
        if role in ("medial", "lateral", "dorsal"):
            parent = entry.get("parent", {})
            if _region(parent) == "striatum":
                parent = dict(parent, parent=basal)
            elif _region(parent) == "dorsal" and role != "dorsal":
                parent = dict(parent, parent=striatum)
            else:
                parent = striatum
            entry = dict(entry, parent=parent)
        elif role in ("striatum", "pallidum"):
            entry = dict(entry, parent=basal)
        result.append(entry)
    terms = {key for key, role in regions.items() if role and role != "basal"}
    if any(v.get("background") and v["id"] in terms for v in entries):
        if not _PAIRED_REGIONS.keys() <= set(regions.values()):
            return result, set()
    return result, terms if "pallidum" in regions.values() else set()


def circuit_diagram(en: bool) -> bytes:
    import pymupdf as pdf

    ink, teal, blue = (0.07, 0.19, 0.27), (0.04, 0.35, 0.38), (0.18, 0.32, 0.58)
    white, pale, line = (1, 1, 1), (0.91, 0.96, 0.96), (0.54, 0.73, 0.74)
    with pdf.open() as drawing:
        page = drawing.new_page(width=408, height=160)
        fonts = {name: pdf.Font(name) for name in ("helv", "hebo", "korea")}
        page.insert_font(fontname="hangul", fontbuffer=fonts["korea"].buffer)

        def label(x, y, text, size, color=ink, bold=False):
            name = ("hebo" if bold else "helv") if text.isascii() else "korea"
            width = fonts[name].text_length(text, fontsize=size)
            page.insert_text((x-width/2, y+size*0.34), text, fontsize=size, color=color,
                             fontname="hangul" if name == "korea" else name)

        page.draw_rect((2, 2, 406, 158), color=teal, fill=teal, radius=0.07)
        page.draw_rect((3, 34, 405, 157), color=None, fill=white, radius=0.08)
        page.draw_rect((3, 34, 405, 49), color=None, fill=white)
        label(72, 18, "Basal ganglia" if en else "기저핵", 16, white, True)
        label(315, 18, "Selected connections" if en else "주요 연결 예시", 12, white)

        page.draw_rect((14, 44, 166, 147), color=line, fill=pale, radius=0.13)
        label(90, 59, "Striatum" if en else "선조체", 15, teal, True)
        page.draw_rect((242, 44, 394, 147), color=line, fill=pale, radius=0.13)
        label(318, 79, "GPe", 19, teal, True)
        label(318, 101, "External globus", 14)
        label(318, 118, "pallidus", 14)

        for y, code, side, color, direction in (
            (87, "DMS", "Medial" if en else "안쪽", teal, 1),
            (123, "DLS", "Lateral" if en else "바깥쪽", blue, -1),
        ):
            page.draw_rect((22, y-14, 158, y+14), color=None, fill=white, radius=0.35)
            label(57, y, code, 15, color, True)
            page.draw_circle((86, y), 1.4, color=None, fill=color)
            label(121, y, side, 13)
            start, tip = 204-30*direction, 204+30*direction
            base = tip-11*direction
            page.draw_circle((start, y), 3.3, color=None, fill=color)
            page.draw_line((start, y), (base, y), width=2.6, color=color)
            page.draw_polyline([(base, y-6), (tip, y), (base, y+6)], color=None, fill=color)
        return page.get_pixmap(matrix=pdf.Matrix(3, 3), alpha=False).tobytes("png")
