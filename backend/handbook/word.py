from pathlib import Path
from zipfile import ZipFile

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor
from lxml import etree


TITLES = {
    False: ["여기부터", "연구실과 프로젝트", "배경지식과 용어", "연구 방법과 분석 도구", "논문 읽기와 연습"],
    True: ["Start Here", "Lab and Projects", "Concepts and Terms", "Methods and Tools", "Reading and Practice"],
}
NAMES = {
    False: ["여기부터", "연구실과_프로젝트", "배경지식과_용어", "연구방법과_분석도구", "논문읽기와_연습"],
    True: [title.replace(" ", "_") for title in TITLES[True]],
}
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


def link(p, anchor, caption):
    a = node("hyperlink", anchor=anchor)
    r = run(p, caption, color=BLUE, size=10.5)
    r.underline = True
    a.append(r._r)
    p._p.append(a)


def bookmark(p, key, number):
    p._p.insert(1 if p._p.pPr is not None else 0, node("bookmarkStart", id=number, name=key))
    p._p.append(node("bookmarkEnd", id=number))


class Volume:
    def __init__(self, number, data):
        self.num = number
        self.en = data["en"]
        self.titles = TITLES[self.en]
        self.doc = doc = Document()
        self.title = number + " " + self.titles[int(number)]
        self.headings = {}
        self.chapters = []
        doc.core_properties.title = self.title
        doc.core_properties.author = "Research Starter Kit"
        sec = doc.sections[0]
        sec.page_width, sec.page_height = Mm(210), Mm(297)
        sec.left_margin = sec.right_margin = Mm(21)
        sec.top_margin = sec.bottom_margin = Mm(21)
        sec.header_distance = sec.footer_distance = Mm(10)
        for name, size in (("Normal", 11.5), ("Heading 1", 16), ("Heading 2", 13), ("Heading 3", 12)):
            style = doc.styles[name]
            style.font.name = "Calibri"
            style.font.size = Pt(size)
            style.font.color.rgb = RGBColor.from_string(INK)
            fonts = style.element.get_or_add_rPr().rFonts
            fonts.set(qn("w:eastAsia"), "Malgun Gothic")
            for attr in ("asciiTheme", "hAnsiTheme", "eastAsiaTheme"):
                fonts.attrib.pop(qn("w:" + attr), None)
            fmt = style.paragraph_format
            fmt.space_after, fmt.space_before = Pt(4), Pt(0 if name == "Normal" else 8)
            fmt.line_spacing = 1.10
            fmt.widow_control = True
            if name != "Normal":
                fmt.keep_with_next = True
                fmt.keep_together = True
        run(sec.header.paragraphs[0], self.title, True, BLUE, 10)
        footer = sec.footer.paragraphs[0]
        footer.alignment = 2
        run(footer, self.t("설명서  ", "Handbook  "), color=GRAY, size=10)
        footer._p.append(node("fldSimple", instr="PAGE"))
        p = doc.add_paragraph()
        p.paragraph_format.keep_with_next = True
        label = self.t("우리 연구실 사용설명서", "Your Lab Handbook")
        run(p, label + ("   /   " + data["name"] if data["name"] else ""), True, BLUE, 11)
        self.heading("top", self.title, 1)
        if number != "00":
            self.toc = doc.add_paragraph()
            bookmark(self.toc, "toc", 0)

    def t(self, ko, en):
        return en if self.en else ko

    def heading(self, key, title, level=2, chapter=False):
        p = self.doc.add_heading(title, level)
        if key in self.headings:
            raise ValueError("Duplicate heading")
        self.headings[key] = title
        bookmark(p, key, len(self.headings))
        if chapter:
            self.chapters.append(key)

    def chapter(self, key, n, title):
        self.heading(key, f"§{n} {title}", 1, True)

    def paragraph(self, text, label="", compact=False):
        if not text:
            return
        p = self.doc.add_paragraph()
        size = 10.5 if compact else None
        if label:
            run(p, label + "   ", True, BLUE, size)
        run(p, text, color=GRAY if compact else INK, size=size)
        return p

    def links(self, pairs, label=""):
        if not pairs:
            return
        p = self.doc.add_paragraph()
        if label:
            run(p, label + "   ", True, GRAY, 10.5)
        for i, (key, title) in enumerate(pairs):
            if i:
                run(p, "   ·   ", color=GRAY)
            link(p, key, title)
        return p

    def back(self):
        self.links([("toc", self.t("목차로", "Contents")), ("idx", self.t("색인으로", "Index"))])

    def table(self, labels, rows, widths, anchors=None):
        rows = [row for row in rows if any(row)]
        if not rows:
            return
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
                fmt.space_before, fmt.space_after = Pt(3), Pt(3)
                fmt.line_spacing = 1.06
                fmt.keep_with_next = i == 0
                if isinstance(value, tuple):
                    link(p, *value)
                else:
                    run(p, value, not i or not column, BLUE if not i else INK, 10.5)
                if i and not column and anchors:
                    key = anchors[i-1]
                    self.headings[key] = value
                    bookmark(p, key, len(self.headings))

    def index(self, groups):
        title = self.t("용어·약어 찾아보기", "Term and abbreviation index") if self.num == "02" else self.t("찾아보기", "Index")
        self.chapter("idx", len(self.chapters)+1, title)
        for title, pairs in groups:
            if not pairs:
                continue
            pairs = sorted(set(pairs), key=lambda pair: pair[1].casefold())
            for pos in range(0, len(pairs), 4):
                self.links(pairs[pos:pos+4], title if pos == 0 else "")
        p = self.doc.paragraphs[-1]
        run(p, "   /   ", color=GRAY, size=10)
        link(p, "toc", self.t("목차로", "Contents"))

    def save(self, path):
        if self.num != "00":
            run(self.toc, self.t("바로 가기    ", "Jump to    "), True, GRAY, 10.5)
            for i, key in enumerate(self.chapters):
                if i:
                    run(self.toc, "   /   ", color=GRAY, size=10)
                link(self.toc, key, self.headings[key])
        self.doc.save(str(path))
        return self.headings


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
        if "toc" in names and ("idx" not in links or "toc" not in links):
            raise ValueError("Missing navigation")
