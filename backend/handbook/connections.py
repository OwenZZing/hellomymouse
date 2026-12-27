import re
from collections import defaultdict
from itertools import combinations
from typing import NamedTuple

from .circuit import GPE_NAMES, circuit_prerequisites

_ENT1_NAMES = ("equilibrative nucleoside transporter 1", "type 1 equilibrative nucleoside transporter")
_SYNONYMS = ({"astrocyte", "astrocytes", "성상교세포", "성상세포", "별세포"},
             {"neuron", "neurons", "신경세포", "신경원", "뉴런"}, set(_ENT1_NAMES), set(GPE_NAMES))


def concept_key(name):
    key = name.casefold()
    return _ENT1_NAMES[0] if key in _ENT1_NAMES else key


def equivalent_names(entry):
    labels = {entry[k].casefold().replace("-", " ") for k in ("ko", "en", "abbr", "source") if entry.get(k)}
    for synonyms in _SYNONYMS:
        if labels & synonyms:
            labels.update(synonyms)
    return labels


class Connection(NamedTuple):
    paper: str
    sentence: str
    terms: tuple
    spans: tuple


def _aliases(entries, *, plurals=False):
    aliases = defaultdict(set)
    for entry in entries:
        for key in ("ko", "en", "abbr", "source"):
            label = entry.get(key, "").strip().casefold()
            if len(label) >= 2:
                aliases[label].add(entry["id"])
                if plurals and key == "en" and not label.endswith("s") and re.fullmatch(r"[a-z -]{4,}", label):
                    aliases[label + "s"].add(entry["id"])
    if plurals:
        for labels in _SYNONYMS:
            ids = set().union(*(aliases.get(name, ()) for name in labels))
            if ids:
                for name in labels:
                    aliases[name].update(ids)
    if not aliases:
        return aliases, None
    names = "|".join(map(re.escape, sorted(aliases, key=len, reverse=True)))
    return aliases, re.compile(r"(?<![A-Za-z0-9_가-힣])(?:" + names + r")(?![A-Za-z0-9_])", re.I)


def _requires(dependencies, start, target):
    pending, seen = {start}, set()
    while pending:
        key = pending.pop()
        if key == target:
            return True
        seen.add(key)
        pending.update(dependencies[key] - seen)
    return False


def _mentions(entry, fields, aliases, pattern):
    if not pattern:
        return
    for field in fields:
        text = entry.get(field, "")
        for match in pattern.finditer(text):
            ids = aliases.get(match[0].casefold(), ())
            if len(ids) != 1 or entry["id"] in ids:
                continue
            suffix = text[match.end():]
            if re.match(r"[가-힣]", suffix) and not re.match(
                    r"[은는이가을를의와과도만에로인들]|으로|처럼|보다|하고|입니다|라고|라는|까지|부터", suffix):
                continue
            yield next(iter(ids))


def _parent_entries(entries):
    def names(entry):
        labels = {concept_key(entry[k].replace("-", " ")) for k in ("ko", "en") if entry.get(k)}
        if labels.intersection(GPE_NAMES):
            labels.add(GPE_NAMES[0])
        return labels

    by_name = defaultdict(set)
    for entry in entries:
        for name in names(entry):
            by_name[name].add(entry["id"])

    result, parents = [], {}
    added = 0

    def include(child, parent, path):
        nonlocal added
        if not parent:
            return
        labels = names(parent)
        matches = set().union(*(by_name[name] for name in labels))
        if len(matches) > 1 or matches & path:
            return
        if matches:
            key = next(iter(matches))
        else:
            added += 1
            key = f"B{added:02}"
            for label in labels:
                by_name[label].add(key)
        parents[child] = key
        if key not in parents:
            include(key, parent.get("parent"), path | {key})
        if not matches:
            result.append(dict(parent, id=key, abbr="", source="", uses={}, background=True))

    for entry in entries:
        include(entry["id"], entry.get("parent"), {entry["id"]})
        result.append(entry)
    return result, parents


_STATISTICS = tuple(map(re.compile, (
    r"(?:group|sample|population|arithmetic)?means?(?:andindividualdifferences)?|medians?|"
    r"(?:집단|표본|모|산술)?평균(?:과개인차)?|중앙값",
    r"variance|standarddeviations?|분산|표준편차",
    r"standarderrors?(?:ofthemean)?|errorbars?|(?:\d+%)?confidenceintervals?|"
    r"(?:평균의)?표준오차|오차막대|(?:\d+%)?신뢰구간",
    r"effectsizes?|correlationcoefficient|효과크기|상관계수",
    r"nullhypothesis|significancelevel|귀무가설|유의수준",
    r"pvalues?|statistical(?:significance|power)|p값|유의확률|통계적유의성|검정력",
)))


def statistic_step(entry):
    for field in ("ko", "en"):
        name = re.sub(r"\s*\([a-z]{1,5}\)$", "", entry.get(field, "").casefold())
        name = re.sub(r"[-‐‑–\s]+", "", name)
        for step, pattern in enumerate(_STATISTICS):
            if pattern.fullmatch(name):
                return step
    return None


STATISTICS_TITLE = {False: "통계 결과와 해석", True: "Statistical Results and Interpretation"}


def _topic_order(entries, groups, aliases, parents, dependencies, en):
    stats = STATISTICS_TITLE[en]
    topics = {}
    for title, members in groups.items():
        if title in ("Statistics and interpretation", "통계와 결과 해석", *STATISTICS_TITLE.values()):
            title = stats
        for name in members:
            ids = aliases.get(name.casefold(), ())
            if len(ids) == 1:
                topics.setdefault(next(iter(ids)), title)
    steps = {v["id"]: statistic_step(v) for v in entries}
    statistical = {key for key, step in steps.items() if step is not None or topics.get(key) == stats}
    if statistical:
        topics.update(dict.fromkeys(statistical, stats))

    inherited = defaultdict(set)
    for child, title in topics.items():
        while child in parents and title not in inherited[parents[child]]:
            child = parents[child]
            inherited[child].add(title)
    for parent, titles in inherited.items():
        if len(titles) == 1:
            topics.setdefault(parent, next(iter(titles)))

    pending = {v["id"]: v for v in entries}
    block = {key: topics.get(key, (key,)) for key in pending}
    result = []
    while pending:
        blocks = defaultdict(list)
        for key in pending:
            blocks[block[key]].append(key)
        blocked = {block[key] for key in pending for dep in dependencies[key]
                   if dep in pending and block[dep] != block[key]}
        ready = [label for label in blocks if label not in blocked]
        if not ready:
            key = next(k for k in pending if dependencies[k].isdisjoint(pending))
            result.append(pending.pop(key))
            continue
        label = next((label for label in ready if label != stats), ready[0])
        keys = blocks[label]
        grouped = len(keys) > 1 or label == stats
        if label == stats:
            keys.sort(key=lambda k: steps[k] if steps[k] is not None else len(_STATISTICS))
        while keys:
            key = next(k for k in keys if dependencies[k].isdisjoint(pending))
            keys.remove(key)
            entry = pending.pop(key)
            result.append(dict(entry, group=label) if grouped else entry)
    return sorted(result, key=lambda entry: entry.get("group") == stats)


def reading_order(entries, *, groups=None, en=False):
    ordered = sorted(entries, key=lambda v: v.get("specialization", 4 if v.get("abbr") else 3))
    ordered, parents = _parent_entries(ordered)
    aliases, pattern = _aliases(ordered, plurals=True)
    dependencies = {v["id"]: set() for v in ordered}
    for child, parent in parents.items():
        if not _requires(dependencies, parent, child):
            dependencies[child].add(parent)
    for child, prerequisite in circuit_prerequisites(ordered):
        if not _requires(dependencies, prerequisite, child):
            dependencies[child].add(prerequisite)
    for fields in (("definition", "easy", "prerequisite"), ("example", "precise", "confusion", "importance")):
        for entry in reversed(ordered):
            key = entry["id"]
            for other in _mentions(entry, fields, aliases, pattern):
                if not _requires(dependencies, other, key):
                    dependencies[key].add(other)
    return _topic_order(ordered, groups or {}, aliases, parents, dependencies, en)


def connections(entries, reading):
    by_paper = defaultdict(list)
    for entry in entries:
        for pid in entry["uses"]:
            by_paper[pid].append(entry)
    result = []
    seen = set()
    for paper in reading:
        pid = paper["id"]
        group = by_paper[pid]
        if len(group) < 2:
            continue
        aliases, pattern = _aliases(group)
        if not pattern:
            continue
        for entry in group:
            sentence = entry["uses"][pid]["sense"].strip()
            if len(sentence) > 280 or re.search(r"[.!?]\s+\S", sentence):
                continue
            spans = {}
            for match in pattern.finditer(sentence):
                ids = aliases.get(match[0].casefold(), ())
                if len(ids) == 1:
                    spans.setdefault(next(iter(ids)), match.span())
            if len(spans) != 2 or entry["id"] not in spans:
                continue
            pair = frozenset(spans)
            remainder = pattern.sub("", sentence)
            if pair in seen or not re.search(r"[가-힣]{3}|[a-zA-Z]{4}", remainder):
                continue
            seen.add(pair)
            result.append(Connection(pid, sentence, tuple(spans), tuple(spans.values())))
    return result


def overview(edges, labels, focus, intro):
    neighbors = defaultdict(list)
    for edge in edges:
        for key in edge.terms:
            neighbors[key].append(edge)
    best = None
    chosen = [], []
    for key, adjacent in neighbors.items():
        for group in combinations(adjacent, min(2, len(adjacent))):
            others = [next(k for k in edge.terms if k != key) for edge in group]
            ids = [key, *others]
            papers = {edge.paper for edge in group}
            familiar = sum(labels[k].casefold() in intro.casefold() for k in ids)
            score = (len(focus & papers), familiar, len(group), len(papers), -max(len(labels[k]) for k in ids))
            if best is None or score > best:
                best = score
                chosen = ids, list(group)
    return chosen


def diagram(labels):
    import pymupdf as pdf

    ink, teal, line = (0.07, 0.19, 0.27), (0.04, 0.35, 0.38), (0.21, 0.53, 0.55)
    pale = (0.91, 0.96, 0.96)
    if len(labels) not in (2, 3) or any(not label or len(label) > 44 for label in labels):
        return None
    fork = len(labels) == 3
    centers = [(204, 21), (100, 84), (308, 84)] if fork else [(90, 24), (318, 24)]
    with pdf.open() as drawing:
        page = drawing.new_page(width=408, height=105 if fork else 48)
        if fork:
            page.draw_polyline([(100, 71), (100, 52), (308, 52), (308, 71)], color=line, width=1.4)
            page.draw_line((204, 34), (204, 52), color=line, width=1.4)
            page.draw_circle((204, 52), 3, fill=teal, color=None)
        else:
            page.draw_line((174, 24), (234, 24), color=line, width=1.4)
            page.draw_circle((204, 24), 3, fill=teal, color=None)
        for i, (label, (x, y)) in enumerate(zip(labels, centers)):
            font = pdf.Font("helv" if label.isascii() else "korea")
            if not all(font.has_glyph(ord(c)) for c in label):
                return None
            half = 100 if fork and not i else 86
            size = min(15, (half*2-16) / max(1, font.text_length(label, fontsize=1)))
            if size < 11:
                return None
            primary = fork and not i
            page.draw_rect((x-half, y-17, x+half, y+17), color=teal if primary else line,
                           fill=teal if primary else pale, width=0.8, radius=0.22)
            page.insert_font(fontname=f"node{i}", fontbuffer=font.buffer)
            page.insert_text((x-font.text_length(label, fontsize=size)/2, y+size*0.34), label,
                             fontname=f"node{i}", fontsize=size,
                             color=(1, 1, 1) if primary else ink)
        return page.get_pixmap(matrix=pdf.Matrix(3, 3), alpha=False).tobytes("png")
