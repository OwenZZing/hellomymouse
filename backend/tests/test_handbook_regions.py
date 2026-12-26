import sys
import tempfile
import unittest
from pathlib import Path

import pymupdf
from docx import Document

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import handbook
from handbook.circuit import circuit_context
from handbook.terminology import display_terms
from handbook_samples import Reader, example


PAIRS = ("Dorsomedial striatum (DMS; caudate), dorsolateral striatum (DLS),\n"
         "and external globus pallidus (GPe).")


class RegionTests(unittest.TestCase):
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
        paper = dict(question="외부담창구(GPe)와 배측내측선조체의 관계는?", finding="외부 창백핵의 신호",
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
