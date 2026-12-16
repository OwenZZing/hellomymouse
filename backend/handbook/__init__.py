import hashlib
import os
from copy import deepcopy
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_STORED, ZipFile

from .analysis import analyze, fingerprint
from .content import render_volume
from .word import NAMES, validate_document


def write_zip(path, docs):
    with ZipFile(path, "w", ZIP_STORED) as out:
        for doc in docs:
            out.write(doc, doc.name)
    with ZipFile(path) as saved:
        if saved.namelist() != [d.name for d in docs] or any(saved.read(d.name) != d.read_bytes() for d in docs):
            raise ValueError("ZIP validation failed")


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
    en = data["en"]
    cache["stage"] = "report"
    progress("Connecting contents and indexes" if en else "목차와 색인 연결 중", 81)
    base = {"status": "pending", "error": "", "needs_api": False}
    files = {f"{i:02}": dict(base, id=f"{i:02}", filename=f"{i:02}_{name}.docx")
             for i, name in enumerate(NAMES[en])}
    archive = dict(base, id="zip", filename="Your Lab Handbook.zip" if en else "우리 연구실 사용설명서.zip")
    result = dict(files=list(files.values()), zip=archive, warnings=cache["warnings"],
                  needs_api=not cache["analysis_complete"])
    saved = cache.setdefault("volumes", {})
    ready = {}
    common = fingerprint({k: v for k, v in data.items() if k not in ("focus", "overview", "practice", "concepts", "methods")})

    def save(number, path):
        headings = render_volume(number, data, ready, path)
        validate_document(path)
        return {"headings": headings, "hash": hashlib.sha256(path.read_bytes()).hexdigest()}

    for i, number in enumerate(["01", "02", "03", "04", "00"]):
        row = files[number]
        target = root / row["filename"]
        progress(("Creating Word handbook" if en else "Word 사용설명서 제작 중") + f" · {number}", 83+i*3)
        if number in errors:
            row.update(status="failed", error=errors[number], needs_api=True)
        else:
            relevant = {"01": data["overview"], "02": data["concepts"], "03": data["methods"],
                        "04": [data["practice"], ready], "00": [data["overview"], ready]}[number]
            signature = fingerprint([common, relevant])
            previous = saved.get(number, {})
            try:
                if (previous.get("signature") != signature or not target.is_file()
                        or previous.get("hash") != hashlib.sha256(target.read_bytes()).hexdigest()):
                    saved[number] = dict(atomic(target, lambda tmp: save(number, tmp)), signature=signature)
                ready[number] = saved[number]["headings"]
                row["status"] = "ready"
            except Exception:
                row.update(status="failed", error="render_failed")
        publish(deepcopy(result))

    docs = [root / row["filename"] for row in files.values() if row["status"] == "ready"]
    progress("Packaging Word documents" if en else "Word 파일 ZIP으로 묶는 중", 98)
    try:
        if not docs:
            raise ValueError("No documents")
        atomic(root / archive["filename"], lambda tmp: write_zip(tmp, docs))
        archive["status"] = "ready"
    except Exception:
        archive.update(status="failed", error="zip_failed")
    publish(deepcopy(result))
    return result
