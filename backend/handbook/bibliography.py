import re


_YEAR = r"(?:19|20)\d{2}"
_JOURNAL = r"([A-Z][\w.-]*(?: (?:[A-Z][\w.-]*|of|the|and|in|for|&)){0,10})"
_ISSUES = (
    re.compile(rf"^(?:\d+ • )?{_JOURNAL}, [A-Z][a-z]+ \d{{1,2}}, ({_YEAR}) • \d+\(\d+\):\d+"),
    re.compile(rf"^{_JOURNAL}\s*\|?\s*\(({_YEAR})\) \d+(?:\(\d+\))?[:,] *\d+"),
    re.compile(rf"^[A-Z][\w'-]+ et al\., {_JOURNAL} \d+, \w+\s+\(({_YEAR})\)$"),
)
_NAME = r"[A-Z][\w'’-]*\.?"
_SURNAME = r"[A-Z][a-zA-Z'’-]+"
_AFFILIATION = r",?\s*\d{1,2}(?:,\d{1,2})*[*†‡]*"
_BYLINE = re.compile(
    rf"^(?:{_NAME} ){{1,3}}({_SURNAME}){_AFFILIATION},?\s+(?:(?:and|&) )?"
    rf"(?:{_NAME} ){{1,3}}{_SURNAME}{_AFFILIATION}(?!\d)", re.M,
)
_DOI = re.compile(r"(?:doi\s*:\s*|https?://(?:dx\.)?doi\.org/)(10\.\d{4,9}/[-a-z0-9._()/;:]+)", re.I)


def _byline(front, title):
    if not title:
        return ""
    match = re.search(r"\s+".join(re.escape(word) for word in title.split()), front[:1300])
    if not match:
        return ""
    names = _BYLINE.search(front[match.end():match.end()+720].lstrip())
    return names[1] + " et al." if names else ""


def metadata(paper, source):
    title = " ".join((paper.get("title") or "").split())
    year = str(paper.get("year") or source.get("year") or "")
    result = dict(author="", year=year if re.fullmatch(_YEAR, year) else "", doi="", journal="")
    evidence = source.get("evidence") or []
    front = "\n".join(text for page, section, text in evidence
                      if page == 1 and section not in ("references", "참고문헌"))
    if not front:
        return result
    excerpt = source.get("excerpt") or ""
    first = re.split(r"(?im)^\[PDF p\. (?!1\])|^\[PDF p\. 1\] \[(?:references|참고\s*문헌)\]",
                     excerpt, maxsplit=1)[0]
    first = re.sub(r"(?m)^\[PDF p\. 1\] \[[^\n]+\]\n", "", first).strip() or front
    first = re.split(r"(?im)^(?:references|참고\s*문헌)\s*$", first, maxsplit=1)[0]
    result["author"] = _byline(first, title)
    lines = [" ".join(line.split()) for line in first.splitlines() if line.strip()]
    issues = {m.groups() for line in lines[:2] + lines[-5:]
              for pattern in _ISSUES if (m := pattern.match(line))}
    if len(issues) == 1:
        result["journal"], result["year"] = issues.pop()

    candidates = set()
    for line in lines:
        for m in _DOI.finditer(line):
            if not line[:m.start()].strip() or any(p.match(line) for p in _ISSUES):
                candidates.add(m[1].rstrip(".;:"))
    if len(title) >= 30 and title in front:
        for page, section, text in evidence:
            if page > 1 and section not in ("references", "참고문헌") and text.startswith(title):
                candidates.update(m[1].rstrip(".;:") for m in _DOI.finditer(text[:750]))
    if len(candidates) == 1:
        result["doi"] = candidates.pop()
    return result
