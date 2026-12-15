from docx.shared import Pt, RGBColor


def software_table(doc, tools):
    if not tools:
        doc.add_paragraph("연구실 논문에 명시된 소프트웨어가 없습니다.")
        return
    table = doc.add_table(rows=1, cols=3)
    table.style = "Table Grid"
    for cell, label in zip(table.rows[0].cells, ("소프트웨어", "사용 논문 수", "출처")):
        cell.paragraphs[0].add_run(label).bold = True
    for tool in tools:
        row = table.add_row().cells
        row[0].text = tool["name"]
        row[1].text = f"{tool['count']}편"
        row[2].text = " · ".join(tool["sources"])


def source_excerpts(doc, papers):
    doc.add_paragraph("쪽수는 PDF의 첫 페이지를 1쪽으로 셉니다. 인용문은 PDF에서 추출한 원문과 대조했습니다.")
    for paper in papers:
        role = "교수님 추천" if paper.get("is_reference") else "연구실"
        label = doc.add_paragraph()
        label.paragraph_format.keep_with_next = True
        label.paragraph_format.space_before = Pt(10)
        run = label.add_run(f"{paper.get('source_id', '')}  ·  {role}  ·  {paper.get('filename', '')}")
        run.bold = True
        run.font.color.rgb = RGBColor(35, 74, 112)
        if paper.get("title") and paper["title"] != paper.get("filename"):
            doc.add_paragraph(paper["title"]).paragraph_format.keep_with_next = True
        if paper.get("software"):
            doc.add_paragraph("소프트웨어  ·  " + ", ".join(paper["software"]))
        if not paper.get("quotes"):
            doc.add_paragraph("원문과 대조할 수 있는 인용문이 없습니다.")
        for quote in paper.get("quotes", []):
            paragraph = doc.add_paragraph()
            paragraph.paragraph_format.left_indent = Pt(12)
            paragraph.add_run(f"PDF p. {quote['page']}  ").bold = True
            paragraph.add_run(f"“{quote['quote']}”").italic = True
