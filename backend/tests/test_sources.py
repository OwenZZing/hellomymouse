import json
import subprocess
import sys
import unittest
from io import BytesIO
from pathlib import Path

from docx import Document

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from starter_kit import attach_sources, lab_inventory, paper_record, synthesis_papers


class PaperSourceTests(unittest.TestCase):
    def setUp(self):
        self.papers = []
        for i in range(1, 8):
            recommended = i == 7
            analysis = {
                "filename": "invented.pdf", "title": "Invented", "is_reference": not recommended,
                "summary": f"Summary {i}", "key_results": [f"Finding {i}"],
                "techniques": ["Outside technique" if recommended else "Lab technique"],
                "equipment_details": [{"name": "Outside tool" if recommended else "Lab tool"}],
                "software_and_tools": ["Plotter", {"name": " plotter "}] +
                                      (["Outside software"] if recommended else []),
                "quotes": [{"page": 88, "quote": "Unverified quotation"}],
            }
            quotes = [{"page": i + 1, "quote": f"Source {i} contains a checked statement."}]
            self.papers.append(paper_record(analysis, f"paper{i}.pdf", f"Paper {i}", recommended, quotes))
        self.ids = [f"P{i}" for i in range(1, 8)]

    def test_synthesis_preserves_individual_inputs_across_five_papers(self):
        for total in (5, 7):
            records = synthesis_papers(self.papers[:total])
            self.assertEqual([r["source_id"] for r in records], self.ids[:total])
            for i, record in enumerate(records, 1):
                self.assertEqual(record["filename"], f"paper{i}.pdf")
                self.assertEqual(record["title"], f"Paper {i}")
                self.assertEqual(record["key_results"], [f"Finding {i}"])
                self.assertEqual(record["is_reference"], i == 7)
        for field in ("equipment_details", "techniques", "software_and_tools"):
            self.assertNotIn(field, records[-1])
            self.assertTrue(self.papers[-1][field])

    def test_inventory_counts_distinct_lab_papers_and_keeps_source_ids(self):
        papers = [self.papers[-1], *self.papers[:-1]]
        inventory = lab_inventory(papers)
        for field, name in (("equipment_or_models", "Lab tool"), ("techniques", "Lab technique"),
                            ("software_and_tools", "Plotter")):
            self.assertEqual([item["name"] for item in inventory[field]], [name])
            self.assertEqual(inventory[field][0]["sources"], self.ids[1:])
        self.assertEqual(inventory["software_and_tools"][0]["count"], 6)

    def report_data(self):
        return attach_sources({
            "paper_summaries": [{"filename": "invented.pdf"}],
            "lab_capabilities": {"equipment_or_models": [{"name": "Outside tool"}]},
            "hypotheses": [{
                "id": "H1", "name": "Test hypothesis", "impact_stars": "★★★★☆",
                "impact_desc": "High impact", "source_ids": ["P6", "P6", "P88", "P1"],
                "resources": "https://hellomymouse.com/tools/hypothesis-maker",
            }],
        }, self.papers)

    def test_attach_sources_uses_verified_paper_data(self):
        report = self.report_data()
        self.assertEqual(report["hypotheses"][0]["source_papers"], ["P6 paper6.pdf", "P1 paper1.pdf"])
        summaries = report["paper_summaries"]
        self.assertEqual([p["source_id"] for p in summaries], self.ids)
        self.assertIn("Outside software", summaries[-1]["software"])
        for i, summary in enumerate(summaries, 1):
            self.assertEqual(summary["quotes"], [
                {"page": i + 1, "quote": f"Source {i} contains a checked statement."}
            ])

    def test_web_and_desktop_word_reports(self):
        render = (
            "import json,sys; from io import BytesIO; from report.docx_builder import build_report; "
            "out=BytesIO(); build_report(json.load(sys.stdin.buffer),out); sys.stdout.buffer.write(out.getvalue())"
        )
        for folder in (BACKEND, BACKEND.parent):
            with self.subTest(folder=folder):
                result = subprocess.run([sys.executable, "-c", render], cwd=folder, timeout=30,
                                        input=json.dumps(self.report_data()).encode(), stdout=subprocess.PIPE, check=True)
                doc = Document(BytesIO(result.stdout))
                paragraphs = [p.text for p in doc.paragraphs]
                text = "\n".join(paragraphs)
                rows = [[c.text for c in row.cells] for table in doc.tables for row in table.rows]
                self.assertIn("신입 대학원생을 위한 연구실 입문 가이드", text)
                self.assertIn(["Plotter", "6편", " · ".join(self.ids[:6])], rows)
                self.assertTrue(any("Lab tool" in row for row in rows))
                self.assertTrue(any("Lab technique" in row for row in rows))
                self.assertFalse(any("Outside tool" in row or "Outside technique" in row for row in rows))
                for i in range(1, 8):
                    self.assertIn(f"paper{i}.pdf", text)
                    self.assertTrue(any(f"PDF p. {i + 1}" in p and f"Source {i} contains a checked statement." in p
                                        for p in paragraphs))
                self.assertIn("교수님 추천", text)
                self.assertNotIn("Unverified quotation", text)
                self.assertIn("P6 paper6.pdf", text)
                self.assertIn("https://hellomymouse.com/tools/hypothesis-maker", text)
                self.assertTrue(any("★★★★☆" in p and "Test hypothesis" in p for p in paragraphs))
                self.assertTrue(any("★★★★☆" in c and "High impact" in c for row in rows for c in row))
