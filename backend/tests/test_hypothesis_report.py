import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from docx import Document

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import hypothesis_report as hm
from handbook_samples import example
from hypothesis_samples import IdeaReader


class HypothesisPipelineTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.labs, self.refs, self.options = example(self.root / "sources", 2)
        self.reader = IdeaReader()
        self.cache = {}

    def build(self):
        return hm.build_hypotheses(self.reader, self.labs, self.refs, self.options,
                                   self.root, lambda *_: None, self.cache, lambda *_: None)

    def synthesis(self):
        return [data for stage, data, _ in self.reader.calls if stage == "HM:hypotheses"]

    def test_invalid_or_missing_ideas_only_are_requested_again(self):
        original = self.reader.call

        def first_response(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result and len(self.synthesis()) == 1:
                items = result["hypotheses"]
                items[1]["impact_stars"] = "6"
                items[2]["source_ids"] = ["P3"]
                items[3]["source_ids"] = [{}]
                items[4]["source_ids"] = ["P1", "P40"]
                items[5]["statement"] = items[0]["statement"]
                items.pop()
            return json.dumps(result)

        self.reader.call = first_response
        self.assertEqual(self.build()["files"][0]["status"], "ready")
        first, second, third = self.synthesis()
        self.assertEqual(first["impact_rubric"], [list(pair) for pair in hm.STAR_LEGEND])
        self.assertEqual(first["student"]["assigned_project"], "영상 측정")
        self.assertEqual(first["focus_sources"], ["P1", "P2"])
        self.assertEqual([p["is_reference"] for p in first["papers"]], [False, False, True])
        self.assertEqual(second["requested_ids"], list(hm.IDS[1:4]))
        self.assertEqual(third["requested_ids"], list(hm.IDS[4:]))
        self.assertEqual(list(second["already_covered"]), ["H1"])
        self.assertEqual(list(third["already_covered"]), list(hm.IDS[:4]))
        self.assertEqual(len(self.reader.calls), 6)

    def test_headings_match_report_language_and_statement_abbreviations(self):
        self.build()
        one = self.cache["ideas"]["H1"]
        one.update(name="EXT1 and Extinction", statement="ENT1 결손은 소거 학습과 관련이 있다.")
        self.assertEqual(hm._heading(one, False), one["statement"])
        self.assertEqual(hm._heading(dict(one, name="EXT1과 소거"), False), one["statement"])
        self.assertEqual(hm._heading(dict(one, name="ENT1 and Extinction"), False), one["statement"])
        self.assertEqual(hm._heading(dict(one, name="ENT1과 소거"), False), "ENT1과 소거")
        self.assertEqual(hm._heading(dict(one, name="ENT1 and Extinction"), True), "ENT1 and Extinction")
        self.assertEqual(hm._heading(dict(one, statement="ENT11 결손"), True), "ENT11 결손")
        self.reader.calls.clear()
        result = self.build()
        self.assertFalse(self.reader.calls)
        doc = Document(self.root / result["files"][0]["filename"])
        self.assertIn(one["statement"], doc.tables[0].rows[1].cells[0].text)
        body = "\n".join(p.text for p in doc.paragraphs)
        self.assertNotIn("EXT1", body)
        self.assertEqual(body.count(one["statement"]), 1)

    def test_flat_list_with_unambiguous_ids_and_scores_needs_one_call(self):
        original = self.reader.call

        def variable(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" not in result:
                return json.dumps(result)
            rows = result["hypotheses"]
            for i, value in enumerate((4, "4/5", "★★★★", "4", "⭐⭐⭐⭐", "★★★★☆", "★ ★ ★ ★ ☆")):
                rows[i].update(id=i+1 if i % 2 else f"h0{i+1}", impact_stars=value, source_ids="P01, p02")
            return "```json\n" + json.dumps(rows) + "\n```"

        self.reader.call = variable
        self.assertEqual(self.build()["files"][0]["status"], "ready")
        self.assertEqual(len(self.synthesis()), 1)
        for h in self.cache["ideas"].values():
            self.assertEqual(h["impact_stars"], "★★★★☆")
            self.assertEqual(h["source_ids"], ["P1", "P2"])
        for value in (0, True, 6, "4.5", "★★☆★", "4/6"):
            self.assertFalse(hm._rating(value))

    def test_truncated_array_retries_only_incomplete_rows(self):
        original = self.reader.call

        def truncated(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result and len(self.synthesis()) == 1:
                return '{"hypotheses":' + json.dumps(result["hypotheses"][:2])[:-1] + ',{"id":"H3","name":"cut'
            return json.dumps(result)

        self.reader.call = truncated
        self.assertEqual(self.build()["files"][0]["status"], "ready")
        self.assertEqual([r["requested_ids"] for r in self.synthesis()],
                         [list(hm.IDS), ["H3", "H4", "H5"], ["H6", "H7"]])

    def test_malformed_replies_split_once_and_resume_without_repeating_full_batch(self):
        original = self.reader.call

        def broken(*args, **kwargs):
            data = original(*args, **kwargs)
            return "invalid private-text" if "requested_ids" in json.loads(args[0]) else data

        self.reader.call = broken
        with self.assertRaisesRegex(RuntimeError, "^json_parse_failure$"):
            self.build()
        self.assertEqual([len(r["requested_ids"]) for r in self.synthesis()], [7, 4, 3])
        self.assertNotIn("private-text", json.dumps(self.cache))
        self.reader = IdeaReader()
        self.assertEqual(self.build()["files"][0]["status"], "ready")
        self.assertEqual([len(r["requested_ids"]) for r in self.synthesis()], [4, 3])
        self.assertEqual(len(self.reader.calls), 2)

    def test_retry_after_restart_only_requests_unfinished_hypothesis(self):
        original = self.reader.call

        def missing_h7(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result:
                result["hypotheses"].pop()
            return json.dumps(result)

        self.reader.call = missing_h7
        with self.assertRaisesRegex(RuntimeError, "json_parse_failure"):
            self.build()
        self.assertFalse(list(self.root.glob("*.docx")))
        self.assertEqual(set(self.cache["ideas"]), set(hm.IDS[:-1]))
        self.cache = json.loads(json.dumps(self.cache))
        self.reader = IdeaReader()
        with patch.object(hm, "extract", side_effect=AssertionError):
            self.assertEqual(self.build()["files"][0]["status"], "ready")
        self.assertEqual(len(self.reader.calls), 1)
        self.assertEqual(self.synthesis()[0]["requested_ids"], ["H7"])

    def test_quota_stops_calls_without_logging_provider_details(self):
        original = self.reader.call

        def stop(*args, **kwargs):
            if self.reader.calls:
                raise RuntimeError("requests per minute exceeded private-text")
            return original(*args, **kwargs)

        self.reader.call = stop
        with self.assertRaisesRegex(RuntimeError, "^quota_minute$"):
            self.build()
        self.assertEqual(self.cache["warnings"], [dict(stage="paper", paper=2, reason="quota_minute")])
        self.assertNotIn("private-text", json.dumps(self.cache))
        self.reader = IdeaReader()
        self.assertEqual(self.build()["files"][0]["status"], "ready")
        self.assertEqual([s for s, *_ in self.reader.calls], ["HM:paper", "HM:paper", "HM:hypotheses"])

    def test_no_hypotheses_from_external_sources_alone(self):
        self.labs = [self.root / "missing.pdf"]
        with self.assertRaisesRegex(RuntimeError, "pdf_unreadable"):
            self.build()
        self.assertEqual(self.reader.calls, [])

    def test_secondary_result_blocks_exclusive_claim_without_an_extra_call(self):
        original = self.reader.call
        extract = hm.extract
        result_sentence = "We found a similar effect using an ethanol-containing reward (Supplementary Figs. 6a, 12b)."

        def source(path, name):
            data = extract(path, name)
            if path == self.labs[1]:
                data["evidence"].append((9, "discussion", "Another condition was examined. " + result_sentence))
            return data

        def misleading(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result:
                passages = self.synthesis()[0]["evidence_by_id"]
                key = next(k for k, v in passages.items() if v == {"page": 9, "text": result_sentence})
                self.assertTrue(key.startswith("P2."))
                result["hypotheses"][3].update(
                    source_ids=["P2"], prior_evidence=key, prior_phrase="an ethanol-containing reward",
                    novelty="설탕물 모델에 국한되었던 연구를 에탄올로 확장한다.",
                    rationale="설탕물만 다뤘다.", impact_stars="★★★★★", impact_desc="독보적인 성과다.")
            return json.dumps(result)

        self.reader.call = misleading
        with patch.object(hm, "extract", side_effect=source):
            output = self.build()
        self.assertEqual(len(self.reader.calls), 4)
        self.assertEqual(output["files"][0]["status"], "ready")
        doc = Document(self.root / output["files"][0]["filename"])
        self.assertEqual(doc.tables[0].rows[4].cells[1].text, "평가 보류")
        self.assertNotIn("설탕물", doc._element.xml)
        self.assertNotIn("독보적인 성과", doc._element.xml)
        self.assertIn("P2 원문 9쪽", doc._element.xml)
        self.assertEqual(doc.tables[0].rows[7].cells[1].text, "★★★★☆")

    def test_secondary_evidence_never_splices_blocks(self):
        self.assertIsNone(hm._secondary_finding([
            (4, "discussion", "We also observed a difference\n\nA different paragraph starts here.")
        ]))

    def test_replaces_only_overlapping_ideas_and_keeps_previous_work_on_failure(self):
        original = self.reader.call

        def revise(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result:
                if len(self.synthesis()) == 1:
                    for row in result["hypotheses"][:6]:
                        row["overlap"] = "reported"
                else:
                    for row in result["hypotheses"]:
                        row["statement"] = "New scale prediction " + row["id"]
                    result["hypotheses"][2]["prior_evidence"] = "P99.1"
                    result["hypotheses"][3]["statement"] = "Edge sensitivity at scale H1."
                    result["hypotheses"][4]["overlap"] = "reported"
            return json.dumps(result)

        self.reader.call = revise
        output = self.build()
        first, retry = self.synthesis()
        self.assertEqual(retry["requested_ids"], list(hm.IDS[:6]))
        self.assertEqual(len(retry["already_covered"]), 7)
        self.assertEqual(first["impact_rubric"], retry["impact_rubric"])
        self.assertEqual(first["evidence_by_id"], retry["evidence_by_id"])
        doc = Document(self.root / output["files"][0]["filename"])
        self.assertEqual([row.cells[1].text for row in doc.tables[0].rows[1:]],
                         ["★★★★☆"] * 2 + ["평가 보류"] * 3 + ["★★★★☆"] * 2)
        self.assertIn("New scale prediction H1", doc._element.xml)
        self.assertIn("Edge sensitivity at scale H7", doc._element.xml)
        self.assertNotIn("New scale prediction H3", doc._element.xml)
        self.reader.calls.clear()
        self.build()
        self.assertFalse(self.reader.calls)

    def test_one_observable_per_prediction_and_no_extra_request_in_either_language(self):
        from report_schema import REPORT_SCHEMAS

        schema = REPORT_SCHEMAS["HM:hypotheses"]["properties"]["hypotheses"]["items"]
        self.assertTrue({"indicator", "prediction_tail", "interpretation", "alternative_explanation"} <= set(schema["required"]))
        self.assertNotIn("evaluation_metrics", schema["properties"])
        for lang in ("ko", "en"):
            self.cache = {}
            self.reader = IdeaReader()
            self.options["language"] = lang
            original = self.reader.call
            ko = lang == "ko"
            prompts = []

            def write(*args, **kwargs):
                prompts.append(args[1])
                result = json.loads(original(*args, **kwargs))
                for i, row in enumerate(result.get("hypotheses", [])):
                    row.pop("evaluation_metrics")
                    row.pop("fallback_plan")
                    row.pop("statement")
                    row.update(name="오차가 줄어들까?" if ko else "Will the error decrease?",
                               prediction_tail=f"는 모델 V{i}에서 더 작을 것이다." if ko else
                               f"should be smaller for model V{i}.",
                               indicator="길이 오차" if ko else "Length error",
                               interpretation="길이 차이가 작을수록 추정이 정확하다." if ko else "Smaller gaps imply better estimates.",
                               alternative_explanation="차이가 작다면 반올림의 영향일 수 있다." if ko else
                               "Rounding could account for similar errors.")
                return json.dumps(result)

            self.reader.call = write
            result = self.build()
            self.assertEqual(len(self.synthesis()), 1)
            self.assertEqual(len(self.reader.calls), 4)
            self.assertEqual("간결한 한국어" in prompts[0], ko)
            self.assertEqual("자연스러운 한국어" in prompts[-1], ko)
            self.assertTrue(prompts[-1].endswith(hm._SHAPE))
            self.assertEqual(set(json.loads(hm._SHAPE)["hypotheses"][0]), set(schema["properties"]))
            doc = Document(self.root / result["files"][0]["filename"])
            body = "\n".join(p.text for p in doc.paragraphs)
            self.assertEqual(body.count("판단 지표" if ko else "Indicator"), 7)
            self.assertIn("길이 오차는 모델 V0에서" if ko else "Length error should be smaller for model V0.", body)
            self.assertEqual(body.count("반올림" if ko else "Rounding"), 7)
            self.assertNotIn("평가 보류" if ko else "Rating pending", body)
            self.assertNotIn("service time", body)
            self.assertFalse(any(v.get("review") for v in self.cache["ideas"].values()))

    def test_prediction_accepts_a_complete_sentence_and_recovers_missing_korean_particles(self):
        self.assertEqual(hm._prediction("대기 시간", "더 길다."), "대기 시간은 더 길다.")
        self.assertEqual(hm._prediction("길이 오차", "작아진다."), "길이 오차는 작아진다.")
        self.assertEqual(hm._prediction("대기 시간", "대기시간이 짧다."), "대기시간이 짧다.")
        self.assertEqual(hm._prediction("Run time", "Run time should increase."), "Run time should increase.")
        self.assertFalse(hm._prediction("", "will increase."))
        self.assertFalse(hm._prediction("측정값", ""))
        row = {"id": "H1", "indicator": "대기 시간", "prediction_tail": "이 더 길다."}
        self.assertEqual(hm._idea_response(json.dumps(row)), {"hypotheses": [row]})

    def test_generated_variable_labels_read_as_words_but_source_identifiers_survive(self):
        metric = dict(metric="Wait_time", measurement_method="Wait_time 지표가 길어집니다.")
        idea = dict(name="대기 시간이 달라질까요?", statement="Wait_time은 더 길 것이다.",
                    evaluation_metrics=[metric])
        shown = hm._display_idea(idea, False)
        self.assertEqual(shown["statement"], "Wait time 지표는 더 길 것이다.")
        self.assertEqual(shown["evaluation_metrics"][0]["measurement_method"], "이 지표가 길어집니다.")
        self.assertEqual(shown["evaluation_metrics"][0]["metric"], "Wait time")
        self.assertEqual(metric["metric"], "Wait_time")
        self.assertEqual(idea, hm._display_idea(idea, False, [{"evidence": [(3, "methods", "Use Wait_time.")]}]))
        english = dict(idea, name="Longer waits?", statement="Wait_time is longer.")
        self.assertEqual(hm._display_idea(english, True)["statement"], "Wait time is longer.")

    def test_causal_overreach_is_withheld_without_rejecting_caveats(self):
        original = self.reader.call

        def write(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            for row in result.get("hypotheses", []):
                row.update(indicator="Edge sensitivity", interpretation="직접적인 증거가 되지 않습니다.",
                           alternative_explanation="This cannot prove causation.")
                if row["id"] == "H1":
                    row["interpretation"] = "이 차이는 인과관계의 직접적 증거가 됩니다."
                elif row["id"] == "H2":
                    row["alternative_explanation"] = "The comparison definitively proves a single cause."
                elif row["id"] == "H3":
                    row["alternative_explanation"] = "이 변수는 오차에만 관여한다고 단정하기 어렵습니다."
            return json.dumps(result)

        self.reader.call = write
        result = self.build()
        self.assertEqual([r["requested_ids"] for r in self.synthesis()], [list(hm.IDS), ["H1", "H2"]])
        doc = Document(self.root / result["files"][0]["filename"])
        body = "\n".join(p.text for p in doc.paragraphs)
        self.assertEqual(body.count("한 가지 원인을 확정하기 어렵습니다."), 2)
        self.assertNotIn("직접적 증거가 됩니다", body)
        self.assertNotIn("definitively proves", body)
        self.assertIn("직접적인 증거가 되지 않습니다.", body)
        self.assertIn("cannot prove causation", body)

    def test_quality_corrections_share_one_rewrite_and_preserve_good_claims(self):
        original = self.reader.call

        def write(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result:
                rows = result["hypotheses"]
                if len(self.synthesis()) == 1:
                    rows[0]["statement"] = "속도가 배가될 것이다."
                    rows[1]["evaluation_metrics"][0]["target"] = "30% 증가"
                    rows[2].update(indicator="평균 거리", interpretation="경로의 길이",
                                   alternative_explanation="혼잡도 차이로 설명할 수 있다.")
                    rows[3]["fallback_plan"] = "추가 실험을 진행한다."
                    rows[4]["impact_desc"] = "A revolutionary breakthrough."
                    rows[5]["overlap"] = "reported"
                else:
                    rows[5]["statement"] = "A different prediction for H6"
            return json.dumps(result)

        self.reader.call = write
        self.build()
        first, second = self.synthesis()
        self.assertNotIn("revision_reasons", first)
        self.assertEqual(second["requested_ids"], list(hm.IDS[:6]))
        self.assertEqual(list(second["revision_reasons"]), list(hm.IDS[:6]))
        self.assertEqual(len(self.reader.calls), 5)
        self.assertFalse(any(v.get("review") for v in self.cache["ideas"].values()))
        self.assertEqual(self.cache["ideas"]["H7"]["statement"], "Edge sensitivity at scale H7")

    def test_unsupported_predictions_are_not_reprinted_when_repair_fails(self):
        original = self.reader.call

        def fail(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result:
                if len(self.synthesis()) > 1:
                    raise TimeoutError()
                rows = result["hypotheses"]
                rows[0].update(name="속도가 두 배로 증가할까?", statement="속도가 두 배로 증가한다.")
                rows[1]["evaluation_metrics"][0]["target"] = "60％ 이상 감소"
                rows[2]["fallback_plan"] = "Conduct another experiment."
                rows[3].update(indicator="무관한 수치", interpretation="시간", alternative_explanation="차이가 작다.")
                rows[4]["statement"] = "모델 성능이 완전히 정상 수준으로 회복될 것이다."
                rows[5]["impact_desc"] = "패러다임을 바꾼다."
            return json.dumps(result)

        self.reader.call = fail
        result = self.build()
        self.assertEqual(result["files"][0]["status"], "ready")
        doc = Document(self.root / result["files"][0]["filename"])
        self.assertEqual([r.cells[1].text for r in doc.tables[0].rows[1:]], ["평가 보류"] * 6 + ["★★★★☆"])
        for phrase in ("두 배", "60％", "another experiment", "무관한 수치", "완전히 정상", "패러다임"):
            self.assertNotIn(phrase, doc._element.xml)
        self.cache = json.loads(json.dumps(self.cache))
        self.reader = None
        self.assertEqual(self.build()["files"][0]["status"], "ready")

    def test_optional_rewrite_cannot_lose_a_report_when_quota_runs_out(self):
        original = self.reader.call

        def retry(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result:
                if len(self.synthesis()) > 1:
                    raise RuntimeError("quota_exhausted")
                result["hypotheses"][0]["overlap"] = "reported"
            return json.dumps(result)

        self.reader.call = retry
        self.assertEqual(self.build()["files"][0]["status"], "ready")
        self.assertEqual(self.synthesis()[1]["requested_ids"], ["H1"])
        self.assertEqual(self.cache["ideas"]["H1"]["review"], "overlap")

    def test_unsupported_or_repeated_claims_do_not_receive_high_stars(self):
        self.options["language"] = "en"
        original = self.reader.call

        def review(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result:
                h = result["hypotheses"]
                if len(self.synthesis()) > 1:
                    h[0]["statement"] = "Edge lengths varied."
                    return json.dumps(result)
                h[0]["prior_evidence"] = "P9.1"
                h[1]["prior_evidence"] = "P2.1"
                h[2]["statement"] = "Edge lengths varied."
                h[3]["overlap"] = "reported"
                h[4]["uncertainty"] = ""
                h[5]["novelty"] = "Previous studies were limited to one camera."
                h[6]["impact_stars"] = "★★★★★"
            return json.dumps(result)

        self.reader.call = review
        output = self.build()
        self.assertEqual(len(self.reader.calls), 5)
        self.assertEqual(self.synthesis()[1]["requested_ids"], ["H3", "H4"])
        self.assertEqual(output["files"][0]["status"], "ready")
        doc = Document(self.root / output["files"][0]["filename"])
        self.assertEqual([row.cells[1].text for row in doc.tables[0].rows[1:]], ["Pending"] * 6 + ["★★★★★"])
        self.assertNotIn("Previous studies were limited", doc._element.xml)
        self.assertIn("overlaps with a reported finding", doc._element.xml)
        self.assertIn("Prior result · P1 PDF p. 2", doc._element.xml)

    def test_invented_finding_at_a_real_source_is_not_evidence(self):
        original = self.reader.call

        def invented(*args, **kwargs):
            result = json.loads(original(*args, **kwargs))
            if "hypotheses" in result:
                result["hypotheses"][0].update(
                    prior_phrase="testing four alternative cameras", rationale="Four cameras were tested.")
            return json.dumps(result)

        self.reader.call = invented
        output = self.build()
        doc = Document(self.root / output["files"][0]["filename"])
        self.assertEqual(doc.tables[0].rows[1].cells[1].text, "평가 보류")
        self.assertNotIn("Four cameras were tested", doc._element.xml)

    def test_legacy_completed_review_still_rebuilds_without_a_model(self):
        self.build()
        for idea in self.cache["ideas"].values():
            for key in ("prior_source", "prior_page", "uncertainty"):
                idea.pop(key, None)
        self.reader = None
        self.cache = json.loads(json.dumps(self.cache))
        result = self.build()
        self.assertEqual(result["files"][0]["status"], "ready")
        doc = Document(self.root / result["files"][0]["filename"])
        self.assertEqual(doc.tables[0].rows[1].cells[1].text, "★★★★☆")
