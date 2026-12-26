"""Split paper full text into sections by heading detection."""
from __future__ import annotations
import re
from dataclasses import dataclass

# Common academic section headings (case-insensitive)
SECTION_PATTERNS = [
    r'abstract',
    r'introduction',
    r'background',
    r'related\s+work',
    r'literature\s+review',
    r'methods?(?:\s+and\s+materials?)?',
    r'materials?\s+and\s+methods?',
    r'experimental\s+(?:setup|design|methods?)',
    r'system\s+(?:design|overview|model)',
    r'(?:proposed\s+)?(?:approach|framework|architecture|model)',
    r'methodology',
    r'experimental\s+procedures?',
    r'statistical\s+analysis',
    r'results?(?:\s+and\s+discussion)?',
    r'evaluation',
    r'experiments?',
    r'discussion',
    r'limitations?',
    r'(?:conclusion|concluding\s+remarks?)s?',
    r'future\s+(?:work|directions?)',
    r'acknowledgm?ents?',
    r'references',
    r'초록|요약|서론|연구\s*배경|이론적\s*배경',
    r'(?:연구|실험|연구\s*대상\s*및|재료\s*및)\s*방법|방법|통계\s*분석',
    r'(?:연구\s*|실험\s*)?결과(?:\s*및\s*(?:논의|고찰))?',
    r'논의|고찰|결론|(?:연구의\s*)?한계점?|참고\s*문헌',
]

_HEADING_RE = re.compile(
    r'^[ \t]*(?:(?:\d+(?:\.\d+)*|[ivx]+)[.)]?[ \t]+)?('
    + '|'.join(SECTION_PATTERNS) + r')[ \t]*(?:$|[:：.—–-][ \t]*)',
    re.IGNORECASE | re.MULTILINE
)


def split_sections(full_text: str) -> dict[str, str]:
    """
    Detect section headings in full_text and split into sections.
    Returns dict mapping section_name (lowercase) -> section_content.
    If no headings found, returns {'full': full_text}.
    """
    matches = list(_HEADING_RE.finditer(full_text))

    if not matches:
        return {'full': full_text}

    sections: dict[str, str] = {}

    # Text before first heading
    if matches[0].start() > 0:
        preamble = full_text[:matches[0].start()].strip()
        if preamble:
            sections['preamble'] = preamble

    for i, match in enumerate(matches):
        heading = match.group(1).strip().lower()
        # Normalize heading
        heading = re.sub(r'\s+', ' ', heading)

        start = match.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(full_text)
        content = full_text[start:end].strip()

        # If duplicate heading, append index
        if heading in sections:
            heading = f'{heading}_{i}'

        sections[heading] = content

    return sections


@dataclass(frozen=True)
class _Passage:
    page: int
    section: str
    text: str

    @property
    def label(self):
        page = f'[PDF p. {self.page}] ' if self.page else ''
        return f'{page}[{self.section.upper()}]\n'

    def __len__(self):
        return len(self.label) + len(self.text) + 2


def _allocate(items, budget, size=len):
    lengths = [size(item) for item in items]
    if sum(lengths) <= budget:
        return zip(items, lengths)

    count = max(1, budget // 120)
    if len(items) > count:
        indexes = [round(i * (len(items) - 1) / max(1, count - 1)) for i in range(count)]
        items = [items[i] for i in indexes]
        lengths = [lengths[i] for i in indexes]

    amounts = [0] * len(items)
    for i, pos in enumerate(sorted(range(len(items)), key=lengths.__getitem__)):
        amounts[pos] = min(lengths[pos], budget // (len(items) - i))
        budget -= amounts[pos]
    return zip(items, amounts)


_GAP = '\n[…]\n'


def _excerpt(text: str, size: int) -> list[str]:
    if len(text) <= size:
        return [text]
    if size < 160:
        return [text[:size].rstrip()]
    head = (size - len(_GAP)) // 2
    tail = size - len(_GAP) - head
    return [text[:head].rstrip(), text[-tail:].lstrip()]


def _balanced_text(groups: list, max_chars: int) -> tuple[str, list]:
    excerpts, evidence = [], []
    for parts, share in _allocate(groups, max_chars, lambda group: sum(map(len, group))):
        for part, amount in _allocate(parts, share):
            room = amount - len(part.label) - 2
            if room <= 0:
                continue
            fragments = _excerpt(part.text, room)
            excerpts.append(part.label + _GAP.join(fragments))
            for fragment in fragments:
                evidence.append((part.page, part.section, '\n\n'.join(
                    ' '.join(block.split()) for block in fragment.split('\n\n') if block.strip())))
    return '\n\n'.join(excerpts), evidence


def page_excerpts(pages: list[str], max_chars: int = 24000) -> tuple[str, list]:
    groups = []
    section = 'full'
    for page, text in enumerate(pages, 1):
        for name, content in split_sections(text).items():
            if not groups or name not in ('full', 'preamble'):
                section = name
                groups.append([])
            if content.strip():
                groups[-1].append(_Passage(page, section, content.strip()))
    return _balanced_text(groups, max_chars)


def get_key_sections(sections: dict[str, str], max_chars: int = 24000) -> str:
    groups = [[_Passage(0, name, text)] for name, text in sections.items() if text]
    return _balanced_text(groups, max_chars)[0]
