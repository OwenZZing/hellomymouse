import sys
import tempfile
import unittest
from pathlib import Path

import pymupdf
from docx import Document

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import handbook
from handbook.circuit import circuit_context
from handbook.analysis import foundations
from handbook.connections import reading_order
from handbook.terminology import display_terms
from handbook_samples import Reader, example


PAIRS = ("Dorsomedial striatum (DMS; caudate), dorsolateral striatum (DLS),\n"
         "and external globus pallidus (GPe).")


class RegionTests(unittest.TestCase):
    def test_korean_prose_keeps_transport_abbreviation_and_uses_plain_language(self):
        terms = [dict(ko="신경교세포 간호", abbr="", en="glial support", uses={},
                      definition="신경교세포 간호는 주변 세포를 돕는 기능입니다."),
                 dict(ko="수송체", abbr="ENT1", en="equilibrative nucleoside transporter 1", uses={},
                      easy="엔티원과 신경교세포 간호를 다룹니다.")]
        data = display_terms(dict(en=False, concepts=terms, projects=[], overview={}, methods=[], papers=[]))
        first, second = data["concepts"]
        self.assertEqual(first["ko"], "신경교세포의 보조 기능")
        self.assertTrue(first["definition"].startswith(first["ko"] + "은"))
        self.assertEqual(second["easy"], "ENT1과 신경교세포의 보조 기능을 다룹니다.")
        self.assertEqual(terms[0]["ko"], "신경교세포 간호")

    def test_external_segment_aliases_merge_terms_parents_and_background(self):
        sources = {"P01": {"evidence": [(1, "results", PAIRS)]}}
        alias = dict(ko="외부 담창구", en="external segment of the globus pallidus",
                     definition="Definition.", easy="Example.")
        neuron = dict(id="C01", en="neuron", ko="신경세포", abbr="", source="neuron",
                      parent=alias, uses={})
        terms, _ = circuit_context([neuron], False, sources)
        self.assertEqual(foundations([alias], terms), [])
        ordered = reading_order(terms)
        self.assertEqual(sum(x["en"].startswith("external") for x in ordered), 1)
        self.assertIn("GPe", [x.get("abbr") for x in ordered])
        explicit, _ = circuit_context([dict(alias, id="C02", abbr="", uses={"P01": {}}),
                                       dict(alias, id="C03", en="external globus pallidus", abbr="GPe",
                                            uses={"P02": {}})], False, sources)
        self.assertEqual(len(explicit), 3)
        self.assertEqual(set(explicit[0]["uses"]), {"P01", "P02"})

    def test_dorsal_correction_uses_only_that_papers_body_and_preserves_quotes(self):
        original = "도배엽 선조체가 어떤 역할을 할까요?"
        papers = [dict(id=pid, title=original, question=original, quotes=[dict(quote=original)])
                  for pid in ("P01", "P02", "P03")]
        sources = {"P01": {"evidence": [(1, "results", "Dorsal striatum")]},
                   "P02": {"evidence": [(2, "references", "dorsal striatum")]},
                   "P03": {"evidence": [(1, "results", "dorsolateral striatum")]}}
        result = display_terms(dict(en=False, concepts=[], projects=[], overview={}, methods=[], papers=papers),
                               sources=sources)
        self.assertEqual([p["question"] for p in result["papers"]],
                         ["등쪽 선조체가 어떤 역할을 할까요?", original, original])
        self.assertEqual(result["papers"][0]["title"], original)
        self.assertEqual(result["papers"][0]["quotes"][0]["quote"], original)

    def test_only_paired_lab_regions_add_background_and_diagram_without_calls(self):
        for en in (False, True):
            with self.subTest(en=en), tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                paths, refs, options = example(root, 1, en)
                with pymupdf.open(paths[0]) as pdf:
                    pdf.new_page().insert_text((50, 55), PAIRS)
                    pdf.saveIncr()
                cache, reader = {}, Reader()
                for client in (reader, None):
                    manifest = handbook.build_handbook(client, paths, refs, options, root, lambda *_: None, cache, lambda *_: None)
                    doc = Document(root / manifest["files"][0]["filename"])
                    headings = [p.text for p in doc.paragraphs if p.style.name.startswith("Heading")]
                    self.assertIn("striatum" if en else "선조체", headings)
                    self.assertEqual(len(doc.inline_shapes), 1)
                    for code in ("DMS", "DLS", "GPe"):
                        heading, = [s for s in headings if code in s]
                        i = next(i for i, p in enumerate(doc.paragraphs) if p.text == heading)
                        para = doc.paragraphs[i + 2].text
                        self.assertIn("[Background]" if en else "[배경지식]", para)
                        self.assertNotIn("[1]", para)
                self.assertEqual([len(p["items"]) for s, p, _ in reader.calls if s == "HB:concepts"], [1])

    def test_unrelated_acronyms_references_and_unpaired_labels_are_excluded(self):
        papers = {"P01": {"evidence": [(1, "references", PAIRS),
                                       (2, "results", "Document management system (DMS). DLS and GPe."),
                                       (3, "results", "dorsomedial striatum (DLS)")]}}
        self.assertEqual(circuit_context([], False, papers), ([], set()))
        papers["P01"]["evidence"].append((4, "results", "External globus pallidus (GPe)"))
        terms, diagram = circuit_context([], False, papers)
        self.assertEqual([x["abbr"] for x in terms], ["GPe"])
        self.assertFalse(diagram)

    def test_preserves_original_sources_and_normalizes_korean_prose(self):
        paper = dict(question="외부담창구(GPe)와 배측내측선조체의 관계는?", finding="외창백핵의 신호",
                     title="외부 창백핵", quotes=[dict(quote="외부 창백핵")])
        source = dict(id="C01", ko="외부 창백핵", en="external globus pallidus", abbr="GPe", uses={"P01": {}})
        terms, _ = circuit_context([source], False, {"P01": {"evidence": [(1, "results", PAIRS)]}})
        self.assertEqual(len(terms), 3)
        self.assertEqual(terms[0]["uses"], source["uses"])
        data = display_terms(dict(en=False, concepts=terms, projects=[], overview={}, methods=[], papers=[paper]))
        rendered = data["papers"][0]
        self.assertEqual(rendered["question"], "GPe와 DMS의 관계는?")
        self.assertEqual(rendered["finding"], "GPe의 신호")
        self.assertEqual(rendered["title"], paper["title"])
        self.assertEqual(rendered["quotes"], paper["quotes"])
