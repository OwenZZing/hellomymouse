"""PDF text extraction using PyMuPDF (fitz)."""
from __future__ import annotations
import os
import re

from .section_splitter import page_excerpts

try:
    import pymupdf as fitz
except ImportError:
    fitz = None


def _sort_blocks(blocks: list) -> list:
    """Sort text blocks to handle 2-column layouts: top-to-bottom, left-to-right per row."""
    return sorted(blocks, key=lambda b: (round(b[1] / 50), b[0]))


def extract_title_abstract(pdf_path: str) -> dict:
    """Fast mode: read only first 2 pages, return title + abstract."""
    if fitz is None:
        raise ImportError("PyMuPDF is not installed. Run: pip install PyMuPDF")

    doc = fitz.open(pdf_path)
    text_parts = []
    for page_num in range(min(2, len(doc))):
        page = doc[page_num]
        blocks = page.get_text("blocks")
        blocks = _sort_blocks(blocks)
        for block in blocks:
            if block[6] == 0:  # text block
                text_parts.append(block[4].strip())
    doc.close()

    full_text = '\n'.join(text_parts)

    title = _extract_title(full_text, os.path.basename(pdf_path))
    abstract = _extract_abstract(full_text)

    return {
        'filename': os.path.basename(pdf_path),
        'path': pdf_path,
        'title': title,
        'abstract': abstract,
    }


def _read_pages(pdf_path: str) -> list[str]:
    if fitz is None:
        raise ImportError("PyMuPDF is not installed. Run: pip install PyMuPDF")

    with fitz.open(pdf_path) as doc:
        return [
            '\n'.join(
                block[4].strip() for block in _sort_blocks(page.get_text('blocks'))
                if block[6] == 0 and block[4].strip()
            )
            for page in doc
        ]


def extract_full_text(pdf_path: str) -> str:
    return '\n'.join(page for page in _read_pages(pdf_path) if page)


def extract_paper_evidence(pdf_path: str) -> tuple[str, list]:
    return page_excerpts(_read_pages(pdf_path))


def verified_quotes(evidence: list, candidates: list) -> list[dict]:
    verified = []
    for candidate in candidates if isinstance(candidates, list) else []:
        if not isinstance(candidate, dict) or not isinstance(candidate.get('quote'), str):
            continue
        quote = ' '.join(candidate['quote'].split())
        if not 12 <= len(quote) <= 400 or any(q['quote'] == quote for q in verified):
            continue
        matches = [page for page, _, text in evidence if quote in text]
        if matches:
            page = candidate.get('page')
            actual = page if type(page) is int and page in matches else matches[0]
            verified.append({'quote': quote, 'page': actual})
            if len(verified) == 2:
                break
    if verified:
        return verified

    preferred = ('result', 'discussion', 'conclusion', 'abstract', '결과', '논의', '고찰', '결론', '초록')
    passages = sorted(evidence, key=lambda entry: not any(key in entry[1] for key in preferred))
    for page, section, text in passages:
        if section.startswith(('references', 'acknowledg', '참고', 'preamble')):
            continue
        for sentence in re.split(r'(?<=[.!?。！？])\s+', text):
            if 20 <= len(sentence) <= 350 and sentence[-1] in '.!?。！？':
                return [{'quote': sentence, 'page': page}]
    return []


def _extract_title(text: str, filename: str) -> str:
    """Heuristic: title is usually the first substantial non-short line."""
    lines = [l.strip() for l in text.split('\n') if l.strip()]
    for line in lines[:15]:
        if 10 < len(line) < 250 and not line.lower().startswith('abstract'):
            return line
    # fallback: use filename without extension
    return os.path.splitext(filename)[0].replace('_', ' ').replace('-', ' ')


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

    # Last fallback: second paragraph of text
    paragraphs = [p.strip() for p in text.split('\n\n') if len(p.strip()) > 100]
    if len(paragraphs) >= 2:
        return paragraphs[1][:500]
    elif paragraphs:
        return paragraphs[0][:500]
    return ''
