import re
from contextlib import contextmanager
from io import BytesIO
from itertools import count
from pathlib import Path
from zipfile import ZipFile

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor
from lxml import etree

from .circuit import circuit_diagram
from .connections import diagram


CHAPTER_ORDER = ("02", "03", "01", "04", "00")
TITLES = {
    False: ["참고 문헌", "연구실의 연구 흐름과 프로젝트", "배경지식과 용어", "연구 방법과 분석 도구", "논문 읽기 길라잡이"],
    True: ["References", "Lab Research and Projects", "Concepts and Terms", "Methods and Tools", "Paper Reading Guide"],
}
NAV = {
    False: ["참고 문헌", "연구실", "배경지식", "방법과 도구", "논문 읽기"],
    True: ["References", "Projects", "Concepts", "Methods", "Reading"],
}
PAPER_ID = re.compile(r"(?<![A-Za-z0-9_])P[0-9]{2,}(?![A-Za-z0-9_])")
BOOK_TITLE = {False: "우리 연구실 사용설명서", True: "Your Lab Handbook"}
INK, BLUE, GRAY = "162F45", "125C76", "455B6D"


def node(tag, **attrs):
    value = OxmlElement("w:" + tag)
    for k, v in attrs.items():
        value.set(qn("w:" + k), str(v))
    return value


def run(p, value, bold=False, color=INK, size=None):
    r = p.add_run(value)
    r.bold = bold
    r.font.color.rgb = RGBColor.from_string(color)
    if size:
        r.font.size = Pt(size)
    return r


def link(p, anchor, caption, *, size=11, underline=True):
    a = node("hyperlink", anchor=anchor)
    r = run(p, caption, color=BLUE, size=size)
    r.underline = underline
    a.append(r._r)
    p._p.append(a)


def bookmark(p, key, number):
    p._p.insert(1 if p._p.pPr is not None else 0, node("bookmarkStart", id=number, name=key))
    p._p.append(node("bookmarkEnd", id=number))


class Handbook:
    def __init__(self, data):
        self.en = data["en"]
        self.titles = TITLES[self.en]
        self.papers = {p["id"]: p for p in data.get("papers", [])}
        self.citations = {pid: f"[{n}]" for n, pid in enumerate(self.papers, 1)}
        self.doc = doc = Document()
        self.title = BOOK_TITLE[self.en]
        self.ids = count(1)
        doc.core_properties.title = self.title
        doc.core_properties.author = "Research Starter Kit"
        sec = doc.sections[0]
        sec.page_width, sec.page_height = Mm(210), Mm(297)
        sec.left_margin = sec.right_margin = sec.top_margin = sec.bottom_margin = Mm(25.4)
        sec.header_distance = sec.footer_distance = Mm(12.7)
        self.text_width = (sec.page_width - sec.left_margin - sec.right_margin) / Mm(1)
        for name, size in (("Normal", 11), ("Heading 1", 18), ("Heading 2", 14), ("Heading 3", 12)):
            style = doc.styles[name]
            style.font.name = "Calibri"
            style.font.size = Pt(size)
            style.font.color.rgb = RGBColor.from_string(INK)
            fonts = style.element.get_or_add_rPr().rFonts
            fonts.set(qn("w:eastAsia"), "Malgun Gothic")
            for attr in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme"):
                fonts.attrib.pop(qn("w:" + attr), None)
            fmt = style.paragraph_format
            fmt.space_after, fmt.space_before = Pt(3), Pt(0 if name == "Normal" else 6)
            fmt.line_spacing = 1.0
            if name == "Heading 2":
                style.font.color.rgb = RGBColor.from_string(BLUE)
            fmt.widow_control = True
            if name != "Normal":
                fmt.keep_with_next = True
                fmt.keep_together = True
        run(sec.header.paragraphs[0], "Research Starter Kit" + ("   /   " + data["name"] if data["name"] else ""), True, BLUE, 10)
        footer = sec.footer.paragraphs[0]
        footer.alignment = 2
        run(footer, self.t("설명서  ", "Handbook  "), color=GRAY, size=10)
        footer._p.append(node("fldSimple", instr="PAGE"))
        p = doc.add_paragraph()
        p.paragraph_format.keep_with_next = True
        run(p, self.title, True, INK, 23)
        self.contents = doc.add_paragraph()
        self.contents.paragraph_format.keep_with_next = True
        self.contents.paragraph_format.space_after = Pt(9)
        border = node("pBdr")
        border.append(node("bottom", val="single", sz=7, space=6, color="A9C7CD"))
        self.contents._p.get_or_add_pPr().append(border)
        bookmark(self.contents, "contents", 0)

    def t(self, ko, en):
        return en if self.en else ko

    def anchor(self, key):
        number, name = key if isinstance(key, tuple) else (self.num, key)
        return f"ch{number}_{name}"

    def introduction(self, paragraphs):
        title = self.t("서론", "Introduction")
        bookmark(self.doc.add_heading(title, 1), "introduction", next(self.ids))
        link(self.contents, "introduction", title, size=11, underline=False)
        for text, sources in paragraphs:
            self.paragraph(text, sources=sources)

    def chapter_title(self, number):
        return self.titles[int(number)]

    @contextmanager
    def chapter(self, number):
        self.num = number
        self.headings = {}
        self.sections = []
        body = self.doc._element.body
        first = len(body) - 1
        try:
            top = self.heading("top", self.chapter_title(number), 1)
            if number != "00":
                self.toc = top if number == "02" else self.doc.add_paragraph()
                self.toc.paragraph_format.keep_with_next = True
                if number != "02":
                    bookmark(self.toc, self.anchor("toc"), next(self.ids))
            yield
            if number not in ("00", "02"):
                self.section_links()
        except Exception:
            for element in body[first:-1]:
                body.remove(element)
            raise

    def heading(self, key, title, level=3):
        if key in self.headings:
            raise ValueError("Duplicate heading")
        p = self.doc.add_heading(title, level)
        if level == 1:
            p.paragraph_format.page_break_before = True
            p.paragraph_format.space_before = Pt(0)
        self.headings[key] = title
        bookmark(p, self.anchor(key), next(self.ids))
        return p

    def korean_gloss(self, text):
        p = self.doc.add_paragraph()
        p.paragraph_format.keep_with_next = True
        run(p, text, color=GRAY, size=10)

    def section(self, key, title, caption=None):
        self.heading(key, title, 2)
        self.sections.append((key, caption or title))

    def cite(self, paragraph, ids, *, leading=True):
        for pid in dict.fromkeys(ids):
            if leading:
                run(paragraph, "\u00a0", size=10)
            self.reference(paragraph, ("00", pid), self.citations[pid], size=11)
            leading = True

    def paragraph(self, text, label="", compact=False, *, sources=(), literal=False):
        if not text:
            return
        p = self.doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        size = 11 if compact else None
        if label:
            run(p, label + "  ", True, BLUE, size)
        pos = 0
        if not literal:
            for match in PAPER_ID.finditer(text):
                pid = match[0]
                if pid in self.citations:
                    run(p, text[pos:match.start()], color=GRAY if compact else INK, size=size)
                    self.cite(p, [pid], leading=False)
                    pos = match.end()
        run(p, text[pos:], color=GRAY if compact else INK, size=size)
        self.cite(p, sources)
        return p

    def excerpt_note(self):
        partial = [pid for pid, paper in self.papers.items() if paper.get("partial") and not paper.get("error")]
        if partial:
            self.paragraph(self.t("분량이 길어 여러 구간을 발췌해 분석한 논문", "Papers analyzed from selected passages"),
                           compact=True, sources=partial).paragraph_format.keep_with_next = True

    def evidence(self, paper):
        for q in paper.get("quotes", []):
            self.paragraph("“" + q["quote"] + "”", f"PDF p. {q['page']}", True, literal=True)
        if not paper.get("quotes"):
            self.paragraph(self.t("원문과 대조된 문장 없음", "No excerpt verified."), compact=True)

    def concept_diagram(self, labels):
        self._illustration(lambda: diagram(labels), self.t("개념 연결", "Concept connections") + " · " + " / ".join(labels))

    def basal_ganglia_diagram(self):
        self._illustration(lambda: circuit_diagram(self.en), self.t(
            "기저핵의 연결 예시. DMS에서 GPe로, GPe에서 DLS로 신호를 보냅니다.",
            "Selected basal ganglia connections. From dorsomedial striatum (DMS) to external globus pallidus (GPe), "
            "and from GPe to dorsolateral striatum (DLS)."))

    def _illustration(self, render, description):
        p = None
        try:
            image = render()
            if not image:
                return
            p = self.doc.add_paragraph()
            p.paragraph_format.line_spacing = 1.0
            p.paragraph_format.keep_with_next = True
            p.paragraph_format.space_before = Pt(6)
            p.paragraph_format.space_after = Pt(8)
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            shape = p.add_run().add_picture(BytesIO(image), width=Mm(min(143, self.text_width)))
            shape._inline.docPr.set("descr", description)
        except Exception:
            if p is not None:
                p._p.getparent().remove(p._p)

    def connection(self, edge, *, current=None):
        p = self.doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        pos = 0
        for key, (start, end) in zip(edge.terms, edge.spans):
            run(p, edge.sentence[pos:start])
            self.reference(p, key if key != current else None, edge.sentence[start:end])
            pos = end
        run(p, edge.sentence[pos:])
        self.cite(p, [edge.paper])
        return p

    def links(self, pairs, label=""):
        if not pairs:
            return
        p = self.doc.add_paragraph()
        p.paragraph_format.keep_together = True
        if label:
            run(p, label + "   ", True, GRAY, 11)
        for i, (key, title) in enumerate(pairs):
            if i:
                run(p, " · ", color=GRAY)
            self.reference(p, key, title)
        return p

    def reference(self, p, key, title, size=11):
        if key is None:
            run(p, title, size=size)
        else:
            link(p, self.anchor(key), title, size=size, underline=False)

    def bibliography_entry(self, pid, source, doi):
        p = self.doc.add_paragraph()
        p.paragraph_format.left_indent = Mm(10)
        p.paragraph_format.first_line_indent = Mm(-10)
        p.paragraph_format.keep_together = True
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.space_before = Pt(7)
        p.paragraph_format.space_after = Pt(2)
        run(p, self.citations[pid] + "   ", True, BLUE)
        run(p, source)
        if doi:
            run(p, "  DOI " + doi, color=GRAY, size=11)
        bookmark(p, self.anchor(pid), next(self.ids))
        self.headings[pid] = source

    def table(self, labels, rows, widths, anchors=None):
        rows = [row for row in rows if any(row)]
        if not rows:
            return
        widths = [self.text_width * width / sum(widths) for width in widths]
        table = self.doc.add_table(rows=0, cols=len(widths))
        table.autofit = False
        for col, width in zip(table.columns, widths):
            col.width = Mm(width)
        for i, row in enumerate([labels, *rows]):
            line = table.add_row()
            properties = line._tr.get_or_add_trPr()
            if i == 0:
                properties.append(node("tblHeader", val=1))
            if all(len(str(v)) < w * 6 for v, w in zip(row, widths)):
                properties.append(node("cantSplit"))
            for column, (cell, value, width) in enumerate(zip(line.cells, row, widths)):
                cell.width = Mm(width)
                fill = "DCECF1" if not i else ("F1F6F8" if i % 2 else "FFFFFF")
                cell._tc.get_or_add_tcPr().append(node("shd", fill=fill))
                p = cell.paragraphs[0]
                fmt = p.paragraph_format
                fmt.space_before, fmt.space_after = Pt(2), Pt(2)
                fmt.line_spacing = 1.0
                fmt.keep_with_next = i == 0
                if isinstance(value, tuple):
                    self.reference(p, *value)
                else:
                    run(p, value, not i or not column, BLUE if not i else INK, 11)
                if i and not column and anchors:
                    key = anchors[i-1]
                    self.headings[key] = value
                    bookmark(p, self.anchor(key), next(self.ids))

    def index(self, groups):
        title = self.t("용어·약어 찾아보기", "Term and abbreviation index") if self.num == "02" else self.t("찾아보기", "Index")
        self.section("idx", title, self.t("색인", "Index"))
        for label, pairs in groups:
            if not pairs:
                continue
            if all(re.fullmatch(r"\[\d+\]", caption) for _, caption in pairs):
                pairs = sorted(set(pairs), key=lambda pair: int(pair[1][1:-1]))
            else:
                pairs = sorted(set(pairs), key=lambda pair: (pair[1].casefold(), pair[0]))
            p = self.links(pairs, label)
            p.paragraph_format.keep_with_next = True
        key = "top" if self.num == "02" else "toc"
        self.links([(key, self.t("장 처음으로", "Chapter start"))])
        link(self.doc.paragraphs[-1], "contents", self.t("     전체 목차", "     All chapters"), underline=False)

    def section_links(self):
        for i, (key, label) in enumerate(self.sections):
            if i:
                run(self.toc, "   ·   ", color=GRAY, size=10)
            self.reference(self.toc, key, label)

    def save(self, path, ready):
        for number in ready:
            if self.contents.text:
                run(self.contents, "  ·  ", color=GRAY, size=10)
            self.reference(self.contents, (number, "top"), NAV[self.en][int(number)])
            if number == "02" and "statistics" in ready[number]:
                run(self.contents, "  ·  ", color=GRAY, size=10)
                self.reference(self.contents, ("02", "statistics"), self.t("통계 해석", "Statistics"))
        if "02" in ready and "idx" in ready["02"]:
            run(self.contents, "  ·  ", color=GRAY, size=10)
            self.reference(self.contents, ("02", "idx"), self.t("용어 색인", "Glossary"))
        if self.papers and "00" not in ready:
            self.doc.add_heading(self.t("출처 목록", "Source list"), 2)
            self.excerpt_note()
            for pid, paper in self.papers.items():
                p = self.paragraph(paper.get("title") or paper["filename"], self.citations[pid], literal=True)
                bookmark(p, self.anchor(("00", pid)), next(self.ids))
                if not paper.get("error"):
                    self.evidence(paper)
        self.doc.save(str(path))


def validate_document(path):
    Document(str(path))
    with ZipFile(Path(path)) as archive:
        if archive.testzip():
            raise ValueError("Broken document")
        xml = etree.fromstring(archive.read("word/document.xml"))
        names = [b.get(qn("w:name")) for b in xml.iter(qn("w:bookmarkStart"))]
        links = [a.get(qn("w:anchor")) for a in xml.iter(qn("w:hyperlink"))]
        if not names or len(names) != len(set(names)) or not set(links).issubset(names):
            raise ValueError("Broken navigation")
        starts = [b.get(qn("w:id")) for b in xml.iter(qn("w:bookmarkStart"))]
        ends = [b.get(qn("w:id")) for b in xml.iter(qn("w:bookmarkEnd"))]
        if len(starts) != len(set(starts)) or sorted(starts) != sorted(ends):
            raise ValueError("Broken bookmarks")
        if not links or any(name.endswith("_top") and name not in links for name in names):
            raise ValueError("Missing chapter link")
