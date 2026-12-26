"""PDF text extraction using PyMuPDF (fitz)."""
from __future__ import annotations
import os
import re

from .section_splitter import page_excerpts

try:
    import pymupdf as fitz
except ImportError:
    fitz = None


def _page_blocks(page):
    middle = page.rect.width / 2
    blocks = []
    for block in page.get_text("dict", flags=fitz.TEXTFLAGS_TEXT)["blocks"]:
        lines = []
        previous = None
        for line in block.get("lines", []):
            spans = line["spans"]
            text = "".join(s["text"] for s in spans).strip()
            if not text:
                continue
            font = max(spans, key=lambda s: len(s["text"]))
            x0, y0, x1, _ = line["bbox"]
            column = 0 if x1 <= middle else 1 if x0 >= middle else None
            if previous:
                side, style = previous
                next_column = side is not None and column is not None and side != column
                heading = (font["size"] > style["size"] + 2 or style["size"] > font["size"] + 0.3
                           or style["flags"] & fitz.TEXT_FONT_BOLD and not font["flags"] & fitz.TEXT_FONT_BOLD)
                if next_column or heading:
                    blocks.append((start, top, end, "\n".join(lines)))
                    lines = []
            if not lines:
                start, top, end = x0, y0, x1
            else:
                start, end = min(start, x0), max(end, x1)
            lines.append(text)
            previous = column, font
        if lines:
            blocks.append((start, top, end, "\n".join(lines)))

    left, right = [], []
    for start, top, end, text in sorted(blocks, key=lambda b: (b[1], b[0])):
        if start < middle < end or top > 0.93 * page.rect.height:
            yield from left
            yield from right
            left, right = [], []
            yield text
        else:
            (left if start < middle else right).append(text)
    yield from left
    yield from right


def extract_title_abstract(pdf_path: str) -> dict:
    """Fast mode: read only first 2 pages, return title + abstract."""
    full_text = '\n'.join(_read_pages(pdf_path, limit=2))

    title = _extract_title(full_text, os.path.basename(pdf_path))
    abstract = _extract_abstract(full_text)

    return {
        'filename': os.path.basename(pdf_path),
        'path': pdf_path,
        'title': title,
        'abstract': abstract,
    }


def _read_pages(pdf_path: str, limit=None) -> list[str]:
    if fitz is None:
        raise ImportError("PyMuPDF is not installed. Run: pip install PyMuPDF")

    with fitz.open(pdf_path) as doc:
        count = len(doc) if limit is None else min(limit, len(doc))
        return ['\n\n'.join(_page_blocks(doc[i])) for i in range(count)]


def extract_full_text(pdf_path: str) -> str:
    return '\n'.join(page for page in _read_pages(pdf_path) if page)


def extract_paper_evidence(pdf_path: str) -> tuple[str, list]:
    return page_excerpts(_read_pages(pdf_path))


_ABBREVIATION = re.compile(r'\b(?:(?i:figs?|eqs?|refs?|vs|e\.g|i\.e|et al|no|vol|dr|prof)|[A-Z])\.$')
_FINDING = re.compile(r'\b(?:we (?:found|showed|demonstrated)|our (?:findings|results|study)|'
                      r'(?:results|data|findings) (?:show|indicate|suggest)|(?:was|were) observed)\b|나타났다|확인했다', re.I)


def _sentences(text):
    start = 0
    for end in re.finditer(r'[.!?。！？](?=\s|$)', text):
        if _ABBREVIATION.search(text, max(start, end.end() - 8), end.end()):
            continue
        sentence = text[start:end.end()].strip()
        start = end.end()
        if not 12 <= len(sentence) <= 400 or sentence[0].islower():
            continue
        if (not sentence[0].isalpha() or re.search(r'[\x00-\x1f\ufffd]|-\s+\w|[a-zA-Z]{45}', sentence)
                or sentence.count('(') != sentence.count(')')
                or sentence.count('[') != sentence.count(']')):
            continue
        yield sentence


def verified_quotes(evidence: list, candidates: list) -> list[dict]:
    sentences = {}
    fallback = []
    preferred = ('result', 'discussion', 'conclusion', 'abstract', '결과', '논의', '고찰', '결론', '초록')
    passages = sorted(evidence, key=lambda entry: not any(key in entry[1] for key in preferred))
    for page, section, text in passages:
        if section.startswith(('references', 'acknowledg', '참고')):
            continue
        for block in text.split('\n\n'):
            for sentence in _sentences(block):
                sentences.setdefault(sentence, []).append(page)
                finding = bool(_FINDING.search(sentence))
                if 20 <= len(sentence) <= 350 and (finding or section != 'preamble'):
                    fallback.append((finding, sentence, page))
    verified = []
    for candidate in candidates if isinstance(candidates, list) else []:
        if not isinstance(candidate, dict) or not isinstance(candidate.get('quote'), str):
            continue
        quote = ' '.join(candidate['quote'].split())
        if not 12 <= len(quote) <= 400 or any(q['quote'] == quote for q in verified):
            continue
        matches = sentences.get(quote)
        if matches:
            page = candidate.get('page')
            actual = page if type(page) is int and page in matches else matches[0]
            verified.append({'quote': quote, 'page': actual})
            if len(verified) == 2:
                break
    if verified:
        return verified

    if fallback:
        _, sentence, page = max(fallback, key=lambda item: item[0])
        return [{'quote': sentence, 'page': page}]
    return []


def _extract_title(text: str, filename: str) -> str:
    fallback = ''
    for block in text.split('\n\n')[:8]:
        if re.match(r'^(abstract|introduction|methods|초록|서론|방법)\b', block, re.I):
            break
        title = ' '.join(re.split(r'\n(?:published|abstract|introduction|초록|서론)\b', block,
                                  maxsplit=1, flags=re.I)[0].split())
        if (not 10 < len(title) < 250 or re.search(
                r'[\x00-\x1f©•|]|https?://|www\.|copyright|doi:|rights reserved|\(\d{4}\)\s*\d+',
                title, re.I)):
            continue
        if not fallback:
            fallback = title
        if len(title) >= 30 and not title.endswith('.') and not re.search(r'\w\d+[,*†]', title):
            return title
    return fallback or os.path.splitext(filename)[0].replace('_', ' ').replace('-', ' ')


def _extract_abstract(text: str) -> str:
    """Extract abstract section."""
    # Look for 'Abstract' keyword
    pattern = re.compile(
        r'abstract\s*[:\-—]?\s*(.*?)(?=\n\s*(?:introduction|keywords|background|1\.|i\s+introduction))',
        re.IGNORECASE | re.DOTALL
    )
    match = pattern.search(text)
    if match:
        abstract = match.group(1).strip()
        # Limit to ~600 chars
        return abstract[:600] + ('...' if len(abstract) > 600 else '')

    # fallback: return first 400 chars after the title
    lines = [l.strip() for l in text.split('\n') if l.strip()]
    # skip first few lines (title area), grab next substantial block
    for i, line in enumerate(lines):
        if line.lower().startswith('abstract'):
            rest = ' '.join(lines[i+1:i+10])
            return rest[:500] + ('...' if len(rest) > 500 else '')

    paragraphs = [p.strip() for p in text.split('\n\n') if len(p.strip()) > 100]
    for paragraph in paragraphs:
        if len(paragraph) > 300 and any(_sentences(' '.join(paragraph.split()))):
            return paragraph[:500]
    if len(paragraphs) >= 2:
        return paragraphs[1][:500]
    elif paragraphs:
        return paragraphs[0][:500]
    return ''
