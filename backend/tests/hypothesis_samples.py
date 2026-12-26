import json


class IdeaReader:
    def __init__(self):
        self.calls = []

    def call(self, prompt, system, max_tokens):
        stage = system.splitlines()[0]
        data = json.loads(prompt)
        self.calls.append((stage, data, max_tokens))
        if stage == "HM:paper":
            value = dict(field="Image analysis", summary="A comparison of lengths in digital images.",
                         key_results=["Edge lengths varied."], limitations=["A single scale was used."],
                         quotes=[dict(page=123, quote="We used ImageJ to measure edge length in synthetic tiles.")])
        elif stage == "HM:hypotheses":
            value = dict(field="Image analysis", lab_overview="Patterns in measurements.", hypotheses=[
                dict(id=hid, name="Scale " + hid, statement="Edge sensitivity at scale " + hid,
                     source_ids=["P1"], novelty="Compare multiple scales.", rationale="Only one scale was reported.",
                     feasibility="Medium", period="3 months", estimated_cost="Unknown",
                     prior_evidence="P1.1", prior_phrase="measure edge length", overlap="extension",
                     uncertainty="The original images may not represent all tile sizes.",
                     impact_stars="★★★★☆", impact_desc="A stable scale would let labs compare measurements across cameras.",
                     evaluation_metrics=[dict(metric="Median", target="Less deviation",
                                              measurement_method="Lower deviation means higher consistency.")],
                     baseline="Length at the original scale.", fallback_plan="Consider selection effects.")
                for hid in data["requested_ids"]])
        else:
            raise AssertionError(stage)
        return json.dumps(value, ensure_ascii=False)
