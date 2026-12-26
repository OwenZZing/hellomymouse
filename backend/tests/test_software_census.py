import json
import sys
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from handbook.analysis import analyze
from handbook.software import method_group, scan_usage, supplement_methods


class SoftwareCensusTests(unittest.TestCase):
    def test_lab_kits_are_materials_even_when_model_calls_them_software(self):
        for name in ("RNAeasy-Mini kit", "RNeasy Mini Kit", "ELISA kit", "RNA 추출 키트"):
            with self.subTest(name=name):
                self.assertEqual(method_group(dict(name=name, category="software", family="software")), "equipment")
        self.assertEqual(method_group(dict(name="Mini Kit", family="software",
                                           uses={"P02": {"evidence": "RNA isolation with the Mini Kit"}})), "equipment")
        for name in ("Java Development Kit", "DNA Software Development Kit", "scikit-learn", "ImageJ"):
            self.assertEqual(method_group(dict(name=name, family="software")), "software")

    def test_full_pages_no_new_model_calls_or_duplicate_uses(self):
        files = [f"paper{i}.pdf" for i in range(5)]
        pages = {path: [f"A paper about measurements {i}\nMethods\nWe used ImageJ to measure area.",
                        "Filler text. " * 1600 + "\n" + statement + "\n" + "End of page. " * 1600]
                 for i, (path, statement) in enumerate(zip(files, (
                     "We used GraphPad Prism version 9.1. We used Image J again.",
                     "We analyzed data with Prism 9.0 and MATLAB (R2020a).",
                     "Data were processed using Microsoft Excel (2013), then analyzed with Prism 7.",
                     "We used MATLAB to check the means. Statistics were computed in GraphPad Prism.",
                     "Previous studies used Prism 9.0. We did not use MATLAB.")))}
        pages["outside.pdf"] = ["Methods\nWe used CellProfiler to measure area."]

        class Reader:
            def call(self, prompt, system, max_tokens):
                stage = system.splitlines()[0]
                self.calls[stage] += 1
                data = json.loads(prompt)
                if stage == "HB:paper":
                    if data["lab"]:
                        assert len(data["text"]) <= 24000 and "Prism" not in data["text"]
                    return json.dumps(dict(question="How?", finding="Result", why="Read", ask="What?",
                                           terms=[], methods=[]))
                if stage == "HB:overview":
                    return json.dumps(dict(intro="Context"))
                if stage == "HB:foundations":
                    return json.dumps(dict(items=[]))
                raise AssertionError(stage)

        for lang in ("ko", "en"):
            cache = {}
            reader = Reader()
            reader.calls = Counter()
            args = (files, ["outside.pdf"], dict(language=lang), lambda *_: None)
            with patch("handbook.analysis._read_pages", side_effect=pages.__getitem__) as read:
                data, errors = analyze(reader, *args, cache)
            self.assertFalse(errors)
            self.assertEqual(read.call_count, 6)
            self.assertEqual(reader.calls, {"HB:paper": 6, "HB:overview": 1, "HB:foundations": 1})
            by_name = {m["name"]: m for m in data["methods"]}
            self.assertEqual({k: len(m["uses"]) for k, m in by_name.items()},
                             {"ImageJ": 5, "Prism": 4, "MATLAB": 2, "Microsoft Excel": 1})
            self.assertEqual(by_name["Prism"]["uses"]["P01"]["spec"], "version 9.1")
            self.assertEqual(by_name["MATLAB"]["uses"]["P02"]["spec"], "R2020a")
            for key, entry in by_name.items():
                self.assertTrue(entry["purpose"] and entry["caution"])
                for pid, usage in entry["uses"].items():
                    page = usage["page"]
                    self.assertEqual(page, 1 if key == "ImageJ" else 2)
                    self.assertIn(usage["evidence"], pages[files[int(pid[1:])-1]][page-1])
            with patch("handbook.analysis._read_pages", side_effect=AssertionError):
                replay, errors = analyze(None, *args, json.loads(json.dumps(cache)))
            self.assertFalse(errors)
            self.assertEqual(data["methods"], replay["methods"])

    def test_no_mentions_from_background_references_or_negated_uses(self):
        pages = ["Introduction\nPrevious work used MATLAB.\nRelated work\nThe authors used Prism software.",
                 "Methods\nWe did not use CellProfiler. We used a glass prism to direct the light."
                 " The measurements were made without using Microsoft Excel."
                 " Future studies could use SPSS. We used NIH Image J (1.53t).",
                 "References\nSmith. A study using Prism 9.0.\nWang. Data analyzed with MATLAB.",
                 "Lee. We used Excel."]
        self.assertEqual(set(scan_usage(pages)), {"ImageJ"})
        self.assertEqual(scan_usage(pages)["ImageJ"]["spec"], "1.53t")

    def test_two_column_analysis_interleaved_with_reference_section(self):
        hits = scan_usage(["REFERENCES AND NOTES\n1. Smith. A study using MATLAB.\nData analysis\n"
                           "Two-way ANOVA followed by Tukey’s multiple comparisons test using Prism 9.0.\n"
                           "2. Jones. Measuring cells using Image J software."])
        self.assertEqual(set(hits), {"Prism", "ANOVA", "Tukey"})

    def test_korean_and_english_usage_anchors(self):
        rows = scan_usage(["실험 방법\n통계 분석에는 GraphPad Prism 9.0을 사용했다. 영상 분석에는 Image J를 사용했다.",
                           "The ANOVA showed a difference. Tukey's test was used for pairwise comparisons."])
        self.assertEqual(set(rows), {"Prism", "ImageJ", "ANOVA", "Tukey"})
        self.assertEqual(rows["Prism"]["spec"], "9.0")

    def test_preserve_verified_methods_when_phrase_is_not_in_scanner(self):
        text = "We relied on MATLAB for signal smoothing. We did not use ImageJ."
        sources = {"P01": {"usage": scan_usage([text]), "evidence": [(1, "methods", text)]}}
        methods = [dict(name=name, id=f"M{i:02}", uses={"P01": dict(
            use="Expert summary", spec="", evidence=name, page=1)})
            for i, name in enumerate(("MATLAB", "ImageJ"), 1)]
        self.assertEqual(sources["P01"]["usage"], {})
        supplement_methods(methods, [{"id": "P01"}], sources, True)
        self.assertEqual([m["name"] for m in methods], ["MATLAB"])

    def test_merge_aliases_preserves_model_detail_and_handles_legacy_sources(self):
        sources = {
            "P01": {"usage": scan_usage(["We used Image J 1.53t. We used GraphPad Prism 10.0."])},
            "P02": {"usage": scan_usage(["Data were processed using ImageJ. We did not use MATLAB."])},
            "P03": {},
        }
        methods = []
        for name, pid in [("NIH Image J", "P01"), ("ImageJ 1.53t", "P01"), ("ImageJ", "P02"),
                          ("GraphPad Prism 10.0", "P01"), ("MATLAB", "P02"), ("Prism", "P03")]:
            usage = dict(use="Expert summary", spec="", evidence=name, page=1)
            methods.append(dict(name=name, id=f"M{len(methods)+1:02}", uses={pid: usage}))
        supplement_methods(methods, [{"id": pid} for pid in sources], sources, True)
        self.assertEqual([m["name"] for m in methods], ["ImageJ", "Prism"])
        self.assertEqual(set(methods[0]["uses"]), {"P01", "P02"})
        self.assertEqual(set(methods[1]["uses"]), {"P01", "P03"})
        self.assertEqual(methods[0]["uses"]["P01"]["spec"], "1.53t")
        self.assertEqual(methods[1]["uses"]["P01"]["spec"], "10.0")
        self.assertEqual(methods[0]["uses"]["P01"]["use"], "Expert summary")
