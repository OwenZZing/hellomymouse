import json
import sys
from pathlib import Path

import pymupdf as fitz

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from handbook import build_handbook


def sample_pdf(path, number, *, theory=False, external=False, long=False, blank=False):
    if theory:
        title = "Shortest paths in finite unweighted trees"
        method = "A proof by contradiction rules out two simple paths between the same vertices."
        result = "Two distinct simple paths would form a cycle, contradicting the definition of a tree."
    else:
        title = f"Measuring tile edges in simulated images with {number} percent noise"
        tool = "CellProfiler" if external else "ImageJ"
        method = f"We used {tool} to measure edge length in synthetic tiles."
        result = f"The median measured length was {80+number} pixels at {number} percent noise."
    with fitz.open() as pdf:
        p = pdf.new_page()
        p.insert_text((48, 55), f"{title}\nPublished {2020+number%6}\nAbstract\n"
                      "An illustrative paper prepared for software testing.\nIntroduction\n"
                      "We compare the object of interest with a reference.", fontsize=10)
        if long:
            for _ in range(28):
                p = pdf.new_page()
                p.insert_text((48, 55), ("Repeated introductory discussion of the same background. " + "\n") * 41)
        if blank:
            pdf.new_page()
        p = pdf.new_page()
        p.insert_text((48, 55), "Methods\n" + method + ("" if theory else "\n" + method) +
                      "\nResults\n" + result + "\nDiscussion\nInterpret this example only under the stated assumptions.", fontsize=10)
        pdf.save(str(path))
    return path


class Reader:
    def __init__(self):
        self.calls = []

    def call(self, prompt, system, max_tokens):
        data = json.loads(prompt)
        stage = system.splitlines()[0]
        self.calls.append((stage, data, max_tokens))
        en = "Write in English" in system

        def t(ko, english):
            return english if en else ko

        if stage == "HB:paper":
            import re
            text = data["text"]
            theory = "unweighted trees" in text
            if theory:
                title = "Shortest paths in finite unweighted trees"
                method = "proof by contradiction"
                evidence = "A proof by contradiction rules out two simple paths between the same vertices."
                finding = "Two distinct simple paths would form a cycle, contradicting the definition of a tree."
                concept = dict(source="cycle", ko="순환", en="Cycle", abbr="", tier="core",
                               sense="A cycle is the forbidden structure in a tree.")
                row = dict(topic="Unique paths", question="Can two vertices in a tree have two different simple paths?",
                           importance="Uniqueness lets us reason about routes without enumerating every possibility.",
                           subject="A connected acyclic graph", finding=finding, prerequisite="Vertices and edges",
                           why="A familiar drawing makes the role of the no-cycle assumption easy to isolate.",
                           look="Locate the assumption that would be violated by two routes.",
                           ask="Where must two distinct routes part and meet again?",
                           connection="A proof by contradiction tests whether two routes can satisfy the tree assumptions.")
            else:
                number = int(re.search(r"with (\d+) percent", text)[1])
                title = f"Measuring tile edges in simulated images with {number} percent noise"
                method = "ImageJ" if "ImageJ" in text else "CellProfiler"
                evidence = f"We used {method} to measure edge length in synthetic tiles."
                finding = f"The median measured length was {80+number} pixels at {number} percent noise."
                concept = dict(source="median", ko="중앙값", en="Median", abbr="", tier="core",
                               sense=t("모의 이미지에서 측정한 길이의 중심을 나타내요.", "The central length in simulated images."))
                row = dict(topic=t("영상 측정", "Image measurement"),
                           question=t(f"잡음이 {number}%인 그림에서 타일의 변은 얼마나 길게 보일까요?",
                                      f"How long is a tile edge at {number}% noise?"),
                           importance=t("측정 오차와 실제 길이 차이를 구분하는 데 도움이 됩니다.", "It helps separate noise from real differences."),
                           subject=t("모의 타일 영상", "Synthetic tiles"),
                           finding=t(f"잡음이 {number}%일 때 측정한 변 길이의 중앙값은 {80+number}픽셀이었습니다.", finding),
                           prerequisite=t("픽셀, 크기 순서", "Pixels and ordering"),
                           why=t(f"잡음 {number}%라는 조건 하나에 집중해 측정 단위를 익힐 수 있어요.", "Focus on one noise level and the unit of length."),
                           look=t("결과에서 길이의 단위와 비교 조건을 찾아보세요.", "Check the units in Results."),
                           ask=t("유독 큰 측정값은 대표값에 어떤 영향을 줄까요?", "How would an outlier affect the summary?"),
                           connection=t(f"{method}로 변의 길이를 픽셀 단위로 재면 잡음에 따른 측정값 차이를 비교할 수 있습니다.",
                                        f"Measuring edge lengths in pixels with {method} allows comparisons across noise levels."))
            record = dict(name=method, category="Proof" if theory else t("소프트웨어", "Software"),
                          use="Check uniqueness" if theory else t("타일 변 길이 측정", "Measure edges"),
                          evidence=evidence, spec="unverified model 957")
            value = dict(row, title=title, difficulty="core", quotes=[dict(quote=finding, page=999)],
                         terms=[concept], methods=[record, record])
        elif stage == "HB:overview":
            value = dict(intro=t("그림에 잡음이 섞여도 같은 물체의 길이를 믿을 수 있을까요? "
                                 "타일 이미지를 이용해 측정값이 어떻게 달라지는지 알아봅니다. 작은 차이를 실제 변화로 오해하지 않기 위해서예요.",
                                 "Can there be two simple routes between two points on a tree? "
                                 "Understanding why a route is unique helps us reason about networks."),
                         themes=[dict(id=g["id"], importance="", connection="") for g in data["themes"]],
                         questions=[t("우리 주제와 가장 가까운 잡음 조건은 어느 논문에 나오나요?",
                                      "Which example best motivates the no-cycle assumption?"),
                                    t("길이를 비교할 때 먼저 볼 기준은 무엇인가요?",
                                      "Which assumption is central to this proof?")])
        elif stage == "HB:concepts":
            value = dict(items=[dict(id=k, definition=t("값을 크기순으로 놓았을 때 한가운데 오는 값입니다.",
                                                      "A cycle is a closed path with no repeated vertices except its endpoints."),
                easy=t("키 순서로 줄을 선 다섯 명 중 세 번째 사람의 키를 떠올려 보세요.",
                       "Follow a loop back to the start without revisiting an intermediate stop."),
                precise=t("값이 짝수 개라면 가운데 두 값의 평균을 사용합니다.", "In a simple undirected graph it uses at least three distinct edges."),
                importance=t("아주 큰 값 하나가 있어도 중심을 파악하기 쉽습니다.", "A tree excludes precisely these closed paths."),
                example=t("2, 3, 10의 중앙값은 3입니다.", "Three edges forming a triangle give a cycle."),
                prerequisite=t("숫자의 대소 비교", "Adjacency and paths"),
                confusion=t("평균과 달리 모든 값을 더해 개수로 나누지 않습니다.", "Walking out and back along one edge is not a cycle."),
                search=t("median, 이상값", "simple cycle, acyclic graph"),
                check=t("10을 100으로 바꾸면 중앙값은 어떻게 될까요?", "What happens to a cycle if one edge is removed?"))
                for k in data["items"]])
        elif stage == "HB:methods":
            value = dict(items=[dict(id=k, purpose=t("영상에서 변의 길이를 어떻게 비교할까요?", "Can two different paths exist?"),
                principle=t("화면에서 지정한 두 점 사이의 거리를 픽셀 좌표로 계산합니다.", "Assume the opposite and derive a conflict with an axiom."),
                output=t("픽셀 단위의 길이", "A logical contradiction"),
                caution=t("배율이 다르면 같은 픽셀 수라도 실제 길이는 다릅니다.", "Identify exactly which axiom is contradicted."),
                prerequisite=t("픽셀과 축척", "Negation and implication"),
                difficulty=t("기초 수준입니다. 좌표와 단위를 구분하면 결과를 읽을 수 있어요.", "Intermediate. Tracking the negated statement is essential."),
                contrast=t("눈대중과 달리 길이를 수치로 비교할 수 있어요.", "A direct proof instead derives the claim without negating it."))
                for k in data["items"]])
        elif stage == "HB:practice":
            value = dict(exercises=[dict(paper=next(iter(data["papers"])), title=t("가상 길이 비교", "Paths in a tree"),
                purpose=t("그래프에서 대표값과 개별 측정값 구별하기", "Separate existence and uniqueness."),
                prerequisite=t("중앙값", "Paths"), tools=t("무료 스프레드시트", "Paper and pencil"), minutes=15,
                task=t("가상의 길이 2, 3, 10을 점으로 그려 중앙값 위치를 표시해 보세요.", "Sketch a tree and describe the route between two leaves."),
                check=t("축 단위와 가장 큰 값을 구분해 설명할 수 있나요?", "Where did you use connectedness?")),
                dict(paper=next(iter(data["papers"])), title=t("저널클럽 한 장 설명", "A one-slide journal club"),
                     purpose=t("관찰과 해석 구분하기", "Connect the drawing to the proof."),
                     prerequisite=t("픽셀과 길이", "Connectedness"), tools=t("빈 종이", "Paper"), minutes=10,
                     task=t("측정값 하나를 두고 가능한 해석 두 가지를 비교해 보세요.",
                            "Draw two routes and circle the part that conflicts with the definition of a tree."),
                     check=t("논문이 직접 보여주지 않은 부분을 짚을 수 있나요?", "Can you name the assumption that fails?"))])
        else:
            raise AssertionError(stage)
        return json.dumps(value, ensure_ascii=False)


def example(folder, count=5, en=False):
    folder.mkdir(exist_ok=True, parents=True)
    paths = [sample_pdf(folder / f"sample-{i:02}.pdf", i, theory=en, long=i == 3, blank=i == 3)
             for i in range(1, count+1)]
    refs = [] if en else [sample_pdf(folder / "recommended.pdf", 9, external=True)]
    options = dict(language="en" if en else "ko", student_level="advanced" if en else "beginner")
    if not en:
        options.update(assigned_project="영상 측정", stage0_result={"projects": [
            dict(name="영상 측정", related_papers=[p.name for p in paths])]})
    return paths, refs, options


if __name__ == "__main__":
    for language, count in (("ko", 5), ("en", 1), ("long", 20)):
        root = Path("build/handbook/single") / language
        paths, refs, options = example(root / "sources", count, language == "en")
        outputs = build_handbook(Reader(), paths, refs, options, root, lambda *a: None, {}, lambda m: None)
        print(language, outputs)
        assert all(f["status"] == "ready" for f in [*outputs["files"], *outputs["chapters"]])
