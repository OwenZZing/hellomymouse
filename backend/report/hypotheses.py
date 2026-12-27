import re
from itertools import count
from math import ceil
from pathlib import PureWindowsPath
from unicodedata import east_asian_width

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Inches, Mm, Pt, RGBColor

from .templates import STAR_LEGEND

if __package__.startswith("backend."):
    from ..handbook.word import BLUE, GRAY, INK, bookmark, link, node, run
else:
    from handbook.word import BLUE, GRAY, INK, bookmark, link, node, run


EN_LEGEND = (
    "Graduation is uncertain. Expect significant criticism from the committee.",
    "Graduation is likely. Other qualifications will matter for finding a job.",
    "A solid thesis you can discuss in job interviews.",
    "Graduation may take longer, but you could have your pick of positions.",
    "A field-changing paper, worth pursuing even if it takes over five years.",
)
IDS = tuple(f"H{i}" for i in range(1, 8))


def _text(value):
    return re.sub(r"[\x00-\x1f\ud800-\udfff\ufffe\uffff]", " ", str(value or "")).strip()


def _stars(p, stars):
    r = run(p, stars, color="875815", size=10.5)
    r.font.name = "Segoe UI Symbol"
    r._r.rPr.rFonts.set(qn("w:eastAsia"), "Segoe UI Symbol")


def _document(title, en):
    doc = Document()
    doc.core_properties.title = title
    doc.core_properties.author = "Hypothesis Maker"
    section = doc.sections[0]
    section.page_width, section.page_height = Inches(8.5), Inches(11)
    section.left_margin = section.right_margin = section.top_margin = section.bottom_margin = Inches(1)
    for name, size in (("Normal", 12), ("Title", 19), ("Heading 1", 15), ("Heading 2", 13)):
        style = doc.styles[name]
        style.font.name = "Times New Roman"
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor.from_string(INK if name == "Normal" else "000000")
        fonts = style.element.get_or_add_rPr().rFonts
        fonts.set(qn("w:eastAsia"), "Malgun Gothic")
        for attr in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme"):
            fonts.attrib.pop(qn("w:" + attr), None)
        fmt = style.paragraph_format
        fmt.space_before = Pt(10 if name.startswith("Heading") else 0)
        fmt.space_after = Pt(6)
        fmt.line_spacing = 1.1
        fmt.widow_control = True
        if name != "Normal":
            style.font.bold = True
            fmt.keep_with_next = fmt.keep_together = True
    for border in doc.styles["Title"].element.xpath("./w:pPr/w:pBdr/w:bottom"):
        border.set(qn("w:val"), "nil")
    run(section.header.paragraphs[0], "Hypothesis Maker", True, BLUE, 10)
    footer = section.footer.paragraphs[0]
    footer.alignment = 2
    run(footer, "Page  " if en else "보고서  ", color=GRAY, size=10)
    footer._p.append(node("fldSimple", instr="PAGE"))
    return doc


def _comparison(doc, items, t):
    labels = [t("가설", "Hypothesis"), t("임팩트", "Impact"), t("난이도", "Difficulty"),
              t("예상 기간", "Duration"), t("예상 비용", "Est. cost")]
    widths = [56, 26, 25, 25, 33]
    if not any(cost for _, cost in items):
        labels.pop()
        widths[0] += widths.pop()
    difficulty = {"Easy & Fast": t("쉬움", "Easy"), "Medium": t("보통", "Medium"), "Hard": t("어려움", "Hard")}
    table = doc.add_table(rows=0, cols=len(labels))
    table.autofit = False
    for column, width in zip(table.columns, widths):
        column.width = Mm(width)
    for i in range(len(items) + 1):
        row = table.add_row()
        props = row._tr.get_or_add_trPr()
        props.append(node("cantSplit"))
        if i:
            h, cost = items[i - 1]
            level = _text(h.get("feasibility"))
            values = [f"{h['id']}  {_text(h['name'])}", h["impact_stars"], difficulty.get(level, level),
                      _text(h.get("period")), cost]
        else:
            props.append(node("tblHeader"))
            values = labels
        for j, (cell, width, value) in enumerate(zip(row.cells, widths, values)):
            cell.width = Mm(width)
            bg = "16465A" if not i else "EFF5F6" if i % 2 else "F8FAFA"
            cell._tc.get_or_add_tcPr().append(node("shd", fill=bg))
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(5)
            p.paragraph_format.keep_with_next = not i
            p.alignment = 0 if j == 0 else 1
            if not i:
                run(p, value, True, "FFFFFF", 10.5)
            elif not j:
                link(p, h["id"], value)
            elif j == 1 and h.get("review"):
                run(p, t("평가 보류", "Pending"), color=GRAY, size=10.5)
            elif j == 1:
                _stars(p, value)
            else:
                run(p, value or "—", size=10.5)


def _keep_short_group(paragraphs):
    lines = sum(ceil(sum(2 if east_asian_width(c) in ("W", "F") else 1 for c in p.text) / 72)
                for p in paragraphs)
    if lines <= 12:
        for p in paragraphs[:-1]:
            p.paragraph_format.keep_with_next = True


def render_report(data, path) -> None:
    en = data.get("language") == "en"

    def t(ko, english):
        return english if en else ko

    raw = data.get("hypotheses") or []
    hypotheses = {h.get("id"): h for h in raw if isinstance(h, dict)}
    allowed = dict(STAR_LEGEND)
    if (len(raw) != len(IDS) or set(hypotheses) != set(IDS) or
            any(not _text(h.get("name")) or not _text(h.get("statement"))
                or h.get("impact_stars") not in allowed for h in hypotheses.values())):
        raise ValueError("Invalid JSON hypotheses")
    papers = {s["source_id"]: s for s in data.get("paper_summaries", [])
              if isinstance(s, dict) and re.fullmatch(r"P[0-9]+", _text(s.get("source_id")))}
    costs = {}
    for row in data.get("costs") or []:
        if isinstance(row, dict):
            key = row.get("hypothesis_id") or row.get("id") or row.get("item")
            if key in IDS:
                costs[key] = row.get("estimated_cost") or row.get("estimated_usd" if en else "estimated_krw")
    title = t("가설 보고서", "Hypothesis Report")
    doc = _document(title, en)
    bookmarks = count(1)

    def heading(key, label, level=1):
        p = doc.add_paragraph(label, "Title" if level == 0 else f"Heading {level}")
        bookmark(p, key, next(bookmarks))

    def paragraph(label, value, compact=False):
        value = _text(value)
        if value:
            p = doc.add_paragraph()
            if label:
                run(p, label + "   ", True, BLUE, 10.5)
            run(p, value, color=GRAY if compact else INK, size=10.5 if compact else None)

    def navigation(label, targets):
        p = doc.add_paragraph()
        if targets:
            run(p, label + "   ", True, GRAY, 10.5)
            for key in targets:
                link(p, key, key)
                run(p, "    ")
        link(p, "comparison", t("비교표로", "Back to comparison"))

    heading("comparison", title, 0)
    context = ", ".join(_text(data.get(k)) for k in ("lab_name", "field") if _text(data.get(k)))
    paragraph("", context, True)
    paragraph(t("배정 프로젝트", "Assigned project"), data.get("assigned_project"))
    paragraph("", data.get("lab_overview"))
    paragraph("", t("H1~H6은 논문의 한계에서 출발하고 H7은 더 도전적인 질문을 다룹니다. "
                    "가설 이름을 눌러 원문 근거와 대안을 비교하세요.",
                    "H1–H6 address gaps in the papers. H7 explores a more ambitious question. "
                    "Select a hypothesis to compare its evidence and alternatives."))
    rows = [(hypotheses[k], _text(hypotheses[k].get("estimated_cost") or costs.get(k))) for k in IDS]
    _comparison(doc, rows, t)
    doc.add_heading(t("임팩트 별점 읽기", "How to read the impact ratings"), 1)
    for i, (stars, desc) in enumerate(STAR_LEGEND):
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.keep_with_next = i < len(STAR_LEGEND) - 1
        _stars(p, stars)
        run(p, "    " + (EN_LEGEND[i] if en else desc), size=10.5)
    paragraph("", t("별점, 난이도, 기간과 비용은 AI 추정입니다. 주제를 고를 때는 원문 근거와 연구 여건을 함께 고려하세요.",
                    "Ratings, difficulty, time and cost are AI estimates. Consider the source evidence "
                    "and your circumstances when choosing a topic."), True)

    heading("ideas", t("가설별 판단 근거", "Assessing each hypothesis"))
    related = {key: [] for key in papers}
    for key in IDS:
        h = hypotheses[key]
        start = len(doc.paragraphs)
        heading(key, f"{key}  {_text(h['name'])}", 2)
        if _text(h["name"]) != _text(h["statement"]):
            paragraph("", h["statement"])
        prior = h.get("prior_source")
        if prior in papers:
            page = h["prior_page"]
            paragraph(t(f"선행 결과 · {prior} 원문 {page}쪽", f"Prior result · {prior} PDF p. {page}"), h.get("rationale"))
        else:
            paragraph(t("연구 공백", "Research gap"), h.get("rationale"))
        contribution = t("선행연구와의 차이", "Proposed contribution") if prior else t("새로운 점", "Contribution")
        paragraph(contribution, h.get("novelty"))
        paragraph(t("불확실한 점", "Uncertainty"), h.get("uncertainty"))
        paragraph(t("비교 기준", "Baseline"), h.get("baseline"))
        for metric in h.get("evaluation_metrics") or []:
            if isinstance(metric, dict):
                name, target, meaning = (_text(metric.get(k)) for k in ("metric", "target", "measurement_method"))
                criterion = f"{name} ({target})" if target and name else name or target
                paragraph(t("판단 지표", "Indicator"), "   ".join(filter(None, (criterion, meaning))))
        paragraph(t("다른 해석", "Alternative"), h.get("fallback_plan"))
        p = doc.add_paragraph()
        p.paragraph_format.keep_with_next = True
        if h.get("review"):
            reasons = {
                "overlap": t("이미 보고된 결과와 겹쳐 별도의 기여를 판단하기 어렵습니다.",
                             "The prediction overlaps with a reported finding. Its added contribution is unclear."),
                "uncertain": t("제공된 원문만으로 선행연구와의 차이를 확인하기 어렵습니다.",
                               "The excerpts do not establish a difference from prior work."),
                "impact": t("제안한 차이가 어느 정도의 영향을 줄지 판단할 근거가 부족합니다.",
                            "There is insufficient evidence for the proposed impact."),
                "magnitude": t("예상한 효과의 크기를 뒷받침할 근거가 부족합니다.",
                               "The evidence does not support the predicted effect size."),
                "indicator": t("제안한 지표로 이 예측을 판단할 수 있는지 확인하기 어렵습니다.",
                               "It is unclear whether the proposed measure captures the prediction."),
                "alternative": t("다른 결과가 나왔을 때 무엇을 의미하는지 설명이 부족합니다.",
                                 "The interpretation of a different outcome remains unclear."),
                "certainty": t("이 관찰만으로 한 가지 원인을 확정하기 어렵습니다.",
                               "This observation alone cannot establish a single cause."),
                "scope": t("예상한 연구 효과가 제시한 근거의 범위를 넘어섭니다.",
                           "The proposed impact goes beyond what the evidence supports."),
            }
            run(p, t("평가 보류   ", "Rating pending   "), True, BLUE, 10.5)
            run(p, reasons[h["review"]], size=10.5)
            if prior in papers and not h.get("rationale"):
                run(p, t(f"  비교 근거 · {prior} 원문 {page}쪽", f"  Comparison · {prior} PDF p. {page}"), color=GRAY, size=10.5)
        else:
            _stars(p, h["impact_stars"])
            run(p, "    " + _text(h.get("impact_desc")), size=10.5)
        sources = [pid for pid in papers if pid in (h.get("source_ids") or [])]
        for pid in sources:
            related[pid].append(key)
        if not sources:
            paragraph("", t("직접 연결된 논문 근거가 없습니다.", "No source paper was linked to this idea."), True)
        navigation(t("원문 근거", "Source papers"), sources)
        _keep_short_group(doc.paragraphs[start:])

    if papers:
        heading("evidence", t("논문과 원문 근거", "Source papers and excerpts"))
        paragraph("", t("PDF 쪽수는 원본 파일의 첫 쪽부터 셉니다. 인용문과 AI가 요약한 결과를 대조하세요.",
                        "PDF page numbers count from the first page of each source file. "
                        "Compare the excerpts with the AI summaries."), True)
        doc.paragraphs[-1].paragraph_format.keep_with_next = True
        for pid, paper in papers.items():
            start = len(doc.paragraphs)
            filename = PureWindowsPath(_text(paper.get("filename"))).name
            name = _text(paper.get("title")) or filename
            role = t("외부 추천", "External reading") if paper.get("is_reference") else t("연구실 논문", "Lab paper")
            heading(pid, f"{pid}  {name}", 2)
            paragraph("", role + (f"    {filename}" if filename and filename != name else ""), True)
            paragraph(t("주요 결과", "Key finding"), paper.get("key_finding") or paper.get("summary"))
            paragraph(t("한계", "Limitation"), paper.get("limitation"))
            verified = [q for q in (paper.get("quotes") or []) if isinstance(q, dict) and
                        type(q.get("page")) is int and q["page"] > 0 and _text(q.get("quote"))]
            for q in verified:
                paragraph(f"PDF p. {q['page']}", f"“{_text(q['quote'])}”")
            if not verified:
                paragraph("", t("원문과 대조한 인용문이 없습니다.", "No excerpt could be verified."), True)
            navigation(t("관련 가설", "Related hypotheses"), related[pid])
            _keep_short_group(doc.paragraphs[start:])

    doc.save(str(path))
