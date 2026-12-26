import re

from .connections import statistic_step
from .software import method_group


def background_for(sources, methods, concepts, candidates, level, en):
    entries = []

    def add(ko, name, korean, english, rank=2):
        definition, easy = english if en else korean
        entries.append(dict(ko=ko, en=name, definition=definition, easy=easy, specialization=rank))

    texts = [" ".join(text for _, section, text in source["evidence"]
                      if not section.startswith(("references", "acknowledg", "참고")))
             for source in sources.values()]
    tests = [m["name"] for m in methods if method_group(m) == "statistics"]
    if tests:
        steps = {statistic_step(entry) for entry in concepts + candidates}
        if None not in steps:
            add("관측 단위", "Unit of observation",
                ("관측 단위는 자료에서 각각의 측정값이 가리키는 대상입니다.",
                 "예를 들어 한 사람의 반응을 열 번 측정한 자료와 열 명의 반응을 한 번씩 측정한 자료는 모두 값이 열 개입니다. "
                 "같은 사람의 반복 측정값끼리는 관련이 있을 수 있으므로 두 자료가 제공하는 정보의 양은 다릅니다."),
                ("The unit of observation is the entity represented by a measurement.",
                 "Ten observations of one person and one observation of each of ten people give ten values each. "
                 "Measurements on the same person can be related, so the two samples need not be equally informative."))
        if 0 not in steps and any(re.search(r"ANOVA|Tukey|t[- ]test|분산분석|평균", name, re.I) for name in tests):
            add("집단 평균과 개인차", "Group mean and individual differences",
                ("집단 평균은 한 집단의 측정값을 모두 더해 관측 수로 나눈 값입니다.",
                 "예를 들어 4, 5, 6과 1, 5, 9는 평균이 모두 5지만 두 번째 집단에서 개인차가 더 큽니다. "
                 "집단 평균이 달라졌다는 결과만으로 모든 개체가 같은 방향으로 변했다고 판단하기는 어렵습니다."),
                ("A group mean is the sum of the observations divided by their number.",
                 "For example, 4, 5, 6 and 1, 5, 9 both average 5, but the second group varies more. "
                 "A shift in the mean need not reflect a change in every individual."))
        if 2 not in steps and any(re.search(
                r"\berror bars?\b|standard error|mean\s*±|오차\s*막대|표준오차", text, re.I) for text in texts):
            add("오차막대", "Error bar",
                ("오차막대는 그래프의 대표값 주위에 그린 선으로, 그 길이가 무엇을 나타내는지는 그림 설명에서 정합니다.",
                 "표준편차는 관측값의 흩어진 정도를, 평균의 표준오차는 표본으로 추정한 평균의 불확실성을 나타냅니다. "
                 "둘은 같은 자료에서도 길이가 다르므로 막대가 겹치는지만으로 검정 결과를 알 수 없습니다."),
                ("An error bar shows a range around a plotted estimate. Its meaning depends on the figure legend.",
                 "Standard deviation describes variation among observations. Standard error describes uncertainty "
                 "in the estimated mean. The overlap of two bars alone does not establish statistical significance."))
        if 5 not in steps and (any(re.search(r"ANOVA|Tukey|test|검정|분산분석", name, re.I) for name in tests)
                               or any(re.search(r"\bp\s*[<=>]\s*0?\.\d|p[- ]value|유의확률", t, re.I) for t in texts)):
            add("통계적 유의성", "Statistical significance",
                ("통계적 유의성은 검정에서 얻은 p값이 미리 정한 유의수준보다 작은지를 기준으로 판단합니다.",
                 "차이가 없다는 가정과 검정의 전제가 맞을 때, 관측한 값만큼 또는 그보다 극단적인 검정통계량이 나올 확률이 p값입니다. "
                 "표본이 크면 작은 차이도 통계적으로 유의할 수 있어, 실제 차이의 크기와 추정의 불확실성이 함께 중요합니다."),
                ("Statistical significance is judged by comparing a p-value with a prespecified threshold.",
                 "Under the null hypothesis and the test assumptions, the p-value is the probability of a test statistic "
                 "at least as extreme as the one observed. A small difference can be significant in a large sample, "
                 "so the estimated size and uncertainty of the difference also matter."), 3)
        if not any(statistic_step(entry) is not None for entry in entries + concepts + candidates):
            add("효과 크기", "Effect size",
                ("효과 크기는 자료에서 관찰한 차이나 관련성이 얼마나 큰지 수치로 나타낸 값입니다.",
                 "예를 들어 두 집단의 점수가 평균 2점 차이 났다면 척도의 전체 범위와 집단 안의 점수 분포에 따라 "
                 "그 차이의 의미가 달라집니다."),
                ("An effect size quantifies a difference or association.",
                 "For example, the meaning of a two-point difference in average scores depends on the scale "
                 "and how much scores vary within each group."))

    if level != "beginner":
        return entries
    neural = [text for text in texts if re.search(
        r"\b(?:striat(?:um|al)|basal ganglia|globus pallidus|astrocytes?)\b|선조체|기저핵|성상교세포", text, re.I)]
    if not neural:
        return entries
    context = " ".join(neural)
    if re.search(r"\brewards?\b|보상", context, re.I):
        add("보상", "Reward",
            ("행동 연구에서 보상은 동물이 얻으려 하거나 선호하는 결과를 뜻합니다.",
             "예를 들어 같은 먹이라도 배가 고플 때와 배가 부를 때의 가치는 다릅니다. "
             "보상을 얻기 위한 행동이 줄었다면 먹이의 가치가 달라졌을 가능성도 있습니다."),
            ("In studies of behavior, a reward is an outcome an animal seeks or prefers.",
             "The same food can be worth more to a hungry animal than to one that is full. "
             "Less responding for food can therefore reflect a change in its value."), 1)
        if re.search(r"\b(?:learning|conditioning|habitual)\b|학습|조건화|습관", context, re.I):
            add("학습", "Learning",
                ("행동 연구에서는 경험으로 생긴 변화가 이후의 행동에도 지속해서 영향을 줄 때 이를 학습이라고 합니다.",
                 "예를 들어 특정 행동 뒤에 먹이가 나온다는 관계를 배운 동물도 배가 부르면 그 행동을 덜 할 수 있습니다. "
                 "그 순간의 행동 빈도와 동물이 이미 배운 내용은 구별됩니다."),
                ("Learning is a lasting change in behavior or the capacity to act that results from experience.",
                 "An animal can learn that an action produces food yet respond less when full. "
                 "Its current response rate does not directly measure what it has learned."), 1)
        if re.search(r"goal[- ]directed|목표\s*지향", context, re.I):
            add("목표 지향 행동", "Goal-directed behavior",
                ("목표 지향 행동은 행동이 어떤 결과를 낳는지, 그 결과에 지금 얼마나 가치가 있는지를 반영하는 행동입니다.",
                 "먹이를 얻으려고 하던 행동이 포만감에 따라 줄어든다면, 그 행동을 선택할 때 먹이의 가치가 영향을 미쳤다는 해석과 맞습니다."),
                ("Goal-directed behavior depends on the expected outcome of an action and its current value.",
                 "For instance, responding less for food after eating is consistent with using the current value of food to select an action."))
        if re.search(r"\bhabitual behavio[u]?r|습관적?\s*행동", context, re.I):
            add("습관적 행동", "Habitual behavior",
                ("습관적 행동은 학습을 거치면서 행동의 결과가 지닌 현재 가치에 상대적으로 덜 민감해진 행동입니다.",
                 "반복 횟수가 많다는 사실만으로는 습관이라고 판단하기 어렵습니다. 같은 행동을 자주 하더라도 "
                 "보상의 가치가 낮아졌을 때 행동이 줄어들 수 있기 때문입니다."),
                ("Habitual behavior is learned behavior that is relatively insensitive to the current value of its outcome.",
                 "Frequency alone cannot establish a habit. Even a frequently repeated action can decline when its reward loses value."))
    if re.search(r"\bneurons?\b|신경세포|뉴런", context, re.I):
        add("신경세포", "Neuron",
            ("신경세포는 다른 세포에서 신호를 받아 통합하고 그 결과를 다음 세포에 전달하는 세포입니다.",
             "같은 뇌 부위에서도 어떤 세포는 활동이 늘고 다른 세포는 줄어들 수 있습니다. "
             "여러 세포의 평균 신호가 일정해도 개별 세포의 활동은 달라질 수 있습니다."),
            ("A neuron combines incoming signals and communicates with other cells.",
             "If some neurons become more active while others become less active, the average signal "
             "from a brain region can remain stable even as individual cells change."))
    if re.search(r"\bastrocyt(?:es?|ic)\b|성상(?:교)?세포|별세포", context, re.I):
        add("성상교세포", "Astrocyte",
            ("성상교세포는 신경세포 주변의 이온과 신경전달물질 농도를 조절하는 교세포입니다.",
             "신경전달물질은 세포 사이에서 신호를 전달하는 물질입니다. 성상교세포가 이 물질을 흡수하면 "
             "주변 세포가 신호에 노출되는 시간이 달라질 수 있습니다. 성상교세포의 칼슘 신호와 신경세포의 발화는 서로 다른 현상입니다."),
            ("An astrocyte is a glial cell that helps regulate ions and chemical messengers around neurons.",
             "By taking up these messengers, astrocytes can change how long nearby cells are exposed to a signal. "
             "A calcium signal in an astrocyte is distinct from a neuron firing an electrical impulse."))
    return entries
