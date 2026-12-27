import os
from copy import deepcopy
from pathlib import Path
from tempfile import NamedTemporaryFile

from .analysis import analyze
from .bibliography import metadata
from .content import introduction, render_chapter
from .terminology import display_terms
from .word import CHAPTER_ORDER, Handbook, validate_document


def atomic(target, action):
    with NamedTemporaryFile(dir=target.parent, suffix=target.suffix, delete=False) as stream:
        tmp = Path(stream.name)
    try:
        result = action(tmp)
        os.replace(tmp, target)
        return result
    finally:
        tmp.unlink(missing_ok=True)


def build_handbook(client, lab_paths, ref_paths, options, output_dir, progress, cache, publish):
    root = Path(output_dir)
    root.mkdir(parents=True, exist_ok=True)
    data, errors = analyze(client, lab_paths, ref_paths, options, progress, cache)
    data = display_terms(data, abbreviate="02" not in errors, sources=cache["sources"])
    for paper in data["papers"]:
        source = cache["sources"].get(paper["id"], {})
        paper["reference"] = metadata(paper, source)
        paper["year"] = paper["reference"].get("year") or paper.get("year", "")
    en = data["en"]
    cache["stage"] = "report"
    book = Handbook(data)
    data["introduction"] = introduction(data)
    book.introduction(data["introduction"])
    base = {"status": "pending", "error": "", "needs_api": False}
    chapters = {key: dict(base, id=key) for key in CHAPTER_ORDER}
    file = dict(base, id="handbook", filename=book.title + ".docx")
    result = dict(files=[file], chapters=list(chapters.values()), warnings=cache["warnings"],
                  needs_api=not cache["analysis_complete"])
    ready = {}
    for i, number in enumerate(CHAPTER_ORDER):
        row = chapters[number]
        progress(("Creating Word handbook" if en else "Word 사용설명서 제작 중") + " · " + book.chapter_title(number),
                 81+i*3)
        if number in errors:
            row.update(status="failed", error=errors[number], needs_api=True)
        else:
            try:
                with book.chapter(number):
                    render_chapter(number, data, ready, book)
                ready[number] = book.headings
                row["status"] = "ready"
            except Exception:
                row.update(status="failed", error="render_failed")
        publish(deepcopy(result))

    def save(path):
        book.save(path, ready)
        validate_document(path)

    progress("Connecting contents and indexes" if en else "목차와 색인 연결 중", 97)
    try:
        if not ready:
            raise ValueError("No readable chapters")
        atomic(root / file["filename"], save)
        file["status"] = "ready"
    except Exception:
        file.update(status="failed", error="render_failed")
    publish(deepcopy(result))
    return result
