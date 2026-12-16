import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from docx import Document
from docx.oxml.ns import qn
from lxml import etree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from report.hypotheses import render_report
from report.templates import STAR_LEGEND
from starter_kit import attach_sources


def sample(language):
    en = language == "en"

    def t(ko, english):
        return english if en else ko

    ideas = [
        ("환승 횟수", "Transfers", "환승이 적은 경로는 지연 폭이 작다.",
         "Routes with fewer transfers have less variable delays."),
        ("도보 연결", "Walking links", "짧은 도보 연결이 있으면 우회 거리가 줄어든다.",
         "Short walking links reduce the length of detours."),
        ("출발 시간", "Departure time", "첨두 시간에는 최단 경로와 최속 경로가 더 자주 달라진다.",
         "The shortest and fastest routes diverge more often at peak times."),
        ("노선 중복", "Overlapping lines", "겹치는 구간이 긴 두 노선은 우회 효과가 작다.",
         "Lines with long shared segments provide fewer useful detours."),
        ("망의 밀도", "Network density", "외곽의 경로는 중심부보다 단일 구간에 더 의존한다.",
         "Peripheral routes depend more on a single link than central routes do."),
        ("방향성", "Direction of travel", "편도 구간을 고려하면 왕복 시간 차이가 커진다.",
         "One-way links increase the time difference between outward and return trips."),
        ("경로의 다양성", "Route diversity", "독립 경로의 수가 정류장 수보다 지연 폭을 더 잘 설명한다.",
         "Independent route counts explain delay variation better than stop counts."),
    ]
    hypotheses = []
    for i, (ko, english, claim, statement) in enumerate(ideas, 1):
        name = t(ko, english)
        hypotheses.append({
            "id": f"H{i}", "name": name, "statement": t(claim, statement),
            "impact_stars": STAR_LEGEND[i % 5][0],
            "impact_desc": t(f"{name}에 따라 거리 중심의 설명이 달라지는지 보여줍니다.",
                             f"{english} may change which routes a distance model favors."),
            "feasibility": ("Easy & Fast", "Medium", "Hard")[i % 3],
            "period": t(f"{i + 1}개월", f"{i + 1} months"),
            "estimated_cost": t("추가 비용 없음", "No extra cost"),
            "source_ids": ["P1", "P2"] if i in (3, 7) else ["P1"],
            "rationale": t("기존 비교에서는 이동 거리만 고려했습니다.",
                           "The published comparison considers distance alone."),
            "novelty": t(f"{name}의 설명력을 거리와 비교합니다.",
                         f"The comparison considers {english.lower()} alongside distance."),
            "baseline": t("정류장 간 거리로 정한 경로", "A route chosen by distance between stops"),
            "evaluation_metrics": [{"metric": t("시간 차이", "Time gap"), "target": t("분", "Minutes"),
                                    "measurement_method": t("작을수록 예측 오차가 작습니다.",
                                                            "Smaller gaps indicate lower prediction error.")}],
            "fallback_plan": t("노선별 배차 간격의 차이도 고려할 수 있습니다.",
                               "Differences in service frequency may explain the result."),
            "resources": "RESOURCE_SENTINEL",
        })
    papers = [
        {"filename": "network.pdf", "title": t("도시 교통망의 최단 경로", "Shortest paths in urban networks"),
         "key_results": [t("거리가 짧은 경로에서 환승이 더 잦았습니다.",
                           "Shorter routes involved more transfers.")],
         "quotes": [{"page": 4, "quote": "Shorter routes involved more transfers in the example network."}],
         "limitation_for_hypo": t("배차 간격이 일정하다고 가정했습니다.", "The model assumes a fixed service interval."),
         "equipment_details": [{"name": "EQUIPMENT_SENTINEL"}]},
        {"filename": "travel.pdf", "title": t("시간대에 따른 이동 시간", "Travel times by departure window"),
         "is_reference": True, "key_results": [t("저녁에 지연이 더 잦았습니다.", "Delays were more frequent at night.")],
         "quotes": [{"page": 0, "quote": "INVALID_PAGE_SENTINEL"}]},
    ]
    return attach_sources({
        "language": language, "field": t("교통망 분석 모의 예시", "Synthetic transport network example"),
        "assigned_project": t("도시 대중교통", "Urban transit"),
        "lab_overview": t("목적지까지 거리가 가장 짧은 경로가 가장 빠를까요?",
                          "Is the shortest route to your destination also the fastest?"),
        "hypotheses": hypotheses, "costs": [{"item": "ITEM_SENTINEL", "estimated_cost": "$1234"}],
    }, papers)


class HypothesisDocumentTests(unittest.TestCase):
    def setUp(self):
        self.output = Path(self.enterContext(TemporaryDirectory())) / "report.docx"

    def test_bilingual_report_navigation_and_ratings(self):
        for language in ("ko", "en"):
            with self.subTest(language=language):
                data = sample(language)
                data["hypotheses"].reverse()
                render_report(data, self.output)
                doc = Document(self.output)
                self.assertEqual(len(doc.sections), 1)
                table = doc.tables[0]
                self.assertEqual(len(table.rows), 8)
                self.assertTrue(table.rows[0]._tr.xpath("./w:trPr/w:tblHeader"))
                for i, row in enumerate(table.rows[1:], 1):
                    self.assertTrue(row.cells[0].text.startswith(f"H{i} "))
                    self.assertEqual(row.cells[1].text, STAR_LEGEND[i % 5][0])
                with ZipFile(self.output) as package:
                    xml = etree.fromstring(package.read("word/document.xml"))
                    footer = etree.fromstring(package.read("word/footer1.xml"))
                text = "".join(node.text or "" for node in xml.iter(qn("w:t")))
                self.assertIn("PDF p. 4", text)
                self.assertIn("Shorter routes involved more transfers in the example network.", text)
                self.assertIn("network.pdf", text)
                self.assertIn("travel.pdf", text)
                self.assertNotIn("SENTINEL", text)
                self.assertNotIn("Research Starter Kit", text)
                if language == "en":
                    self.assertNotRegex(text, "[가-힣]")
                    self.assertIn("Hypothesis Report", text)
                    self.assertIn("External reading", text)
                else:
                    self.assertIn("가설 보고서", text)
                    for stars, meaning in STAR_LEGEND:
                        self.assertIn(stars, text)
                        self.assertIn(meaning, text)
                anchors = {n.get(qn("w:anchor")) for n in xml.iter(qn("w:hyperlink"))}
                targets = {n.get(qn("w:name")) for n in xml.iter(qn("w:bookmarkStart"))}
                self.assertTrue({*(f"H{i}" for i in range(1, 8)), "P1", "P2", "comparison"} <= anchors <= targets)
                self.assertIn("PAGE", [n.get(qn("w:instr")) for n in footer.iter(qn("w:fldSimple"))])

    def test_missing_rating_or_duplicate_hypothesis_is_rejected(self):
        for field, value in (("impact_stars", ""), ("id", "H2")):
            data = sample("en")
            data["hypotheses"][0][field] = value
            with self.assertRaises(ValueError):
                render_report(data, self.output)
            self.assertFalse(self.output.exists())

    def test_missing_source_and_optional_costs(self):
        data = sample("en")
        data.update(lab_name="Sample lab", costs=[{"hypothesis_id": "H1", "estimated_cost": "$25"}])
        for h in data["hypotheses"]:
            del h["estimated_cost"]
            h["source_ids"] = ["P999"]
        render_report(data, self.output)
        doc = Document(self.output)
        self.assertIn("Sample lab", doc.paragraphs[1].text)
        self.assertEqual(doc.tables[0].rows[1].cells[-1].text, "$25")
        self.assertNotIn("P999", doc._element.xml)
        self.assertIn("No source paper", doc._element.xml)
