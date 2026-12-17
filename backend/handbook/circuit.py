_NAMES = {
    "basal": {"기저핵", "기저신경절", "basalganglia", "basalnuclei"},
    "striatum": {"선조체", "줄무늬체", "striatum"},
    "dorsal": {"등쪽선조체", "배측선조체", "dorsalstriatum"},
    "medial": {"배내측선조체", "등안쪽선조체", "dorsomedialstriatum"},
    "lateral": {"배외측선조체", "등가쪽선조체", "dorsolateralstriatum"},
    "pallidum": {"외측창백핵", "창백핵외절", "externalglobuspallidus", "globuspallidusexternus",
                 "externalsegmentoftheglobuspallidus"},
}


def _region(entry):
    names = {entry.get(k, "").casefold().replace(" ", "").replace("-", "") for k in ("ko", "en", "source")}
    return next((role for role, labels in _NAMES.items() if names & labels), None)


def circuit_context(entries, en):
    regions = {v["id"]: _region(v) for v in entries}
    if not set(regions.values()) & {"striatum", "dorsal", "medial", "lateral"}:
        return entries, set()
    basal = dict(ko="기저핵", en="basal ganglia",
                 definition=("The basal ganglia are a group of connected structures deep in the brain. "
                             "They help us select actions and adjust what we do as we learn from experience." if en else
                             "기저핵은 뇌 깊숙한 곳에서 서로 신호를 주고받는 여러 부위를 묶어 부르는 이름입니다. "
                             "경험을 바탕으로 어떤 행동을 할지 고르고 조절하는 데 관여합니다."),
                 easy=("Imagine reaching a familiar corner on your way to a new destination. You may need to stop yourself "
                       "from taking the usual turn. Different parts of the basal ganglia work together as you make that choice."
                       if en else "늘 다니던 길을 걷다가 오늘은 다른 곳에 가야 한다는 생각이 들었다고 해 볼까요? "
                       "평소처럼 모퉁이를 돌지, 발걸음을 멈추고 다른 길을 택할지 정할 때 기저핵의 여러 부위가 함께 작동합니다."))
    striatum = dict(ko="선조체", en="striatum", parent=basal,
                    definition=("The striatum is part of the basal ganglia. It helps us learn which outcomes follow "
                                "our actions and use that experience to choose what to do next." if en else
                                "선조체는 기저핵을 이루는 부위 중 하나입니다. 어떤 행동 뒤에 어떤 결과가 따르는지 배우고, "
                                "다음에 같은 상황을 만났을 때 행동을 고르는 데 관여합니다."),
                    easy=("If the same button on a vending machine keeps giving you the drink you like, "
                          "you learn to press it again. The striatum contributes to that learning." if en else
                          "자판기에서 어떤 버튼을 누르니 좋아하는 음료가 나왔다면 다음에도 그 버튼을 고르기 쉽습니다. "
                          "이처럼 행동과 결과를 연결해서 배우는 과정에 선조체가 관여합니다."))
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
        label(318, 79 if en else 85, "GPe", 19, teal, True)
        if en:
            label(318, 101, "External globus", 14)
            label(318, 118, "pallidus", 14)
        else:
            label(318, 108, "외측 창백핵", 15)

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
