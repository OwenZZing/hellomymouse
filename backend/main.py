"""FastAPI backend for Research Starter Kit."""
from __future__ import annotations
import asyncio
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

import uvicorn
from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

sys.path.insert(0, str(Path(__file__).parent))

import starter_kit

app = FastAPI(title="Research Starter Kit API")

# CORS: production domains + localhost for dev
_ALLOWED_ORIGINS = [
    "https://hellomymouse.com",
    "https://www.hellomymouse.com",
    "https://hellomymouse.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_ALLOWED_ORIGINS,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory stores (with creation timestamps for cleanup)
sessions: dict[str, dict] = {}
jobs: dict[str, dict] = {}
import sheets  # Google Sheets persistence
from config import resolve_model
from failures import failure_reason, failure_signature

_STATE_ROOT = Path(tempfile.gettempdir()) / "hypothesis_maker_state"
_SESSION_STATE_DIR = _STATE_ROOT / "sessions"
_JOB_STATE_DIR = _STATE_ROOT / "jobs"
_UPLOAD_ROOT_DIR = _STATE_ROOT / "uploads"
_RESULT_ROOT_DIR = _STATE_ROOT / "results"


def _ensure_state_dirs():
    _SESSION_STATE_DIR.mkdir(parents=True, exist_ok=True)
    _JOB_STATE_DIR.mkdir(parents=True, exist_ok=True)
    _UPLOAD_ROOT_DIR.mkdir(parents=True, exist_ok=True)
    _RESULT_ROOT_DIR.mkdir(parents=True, exist_ok=True)


_ensure_state_dirs()


def _session_state_path(session_id: str) -> Path:
    return _SESSION_STATE_DIR / f"{session_id}.json"


def _job_state_path(job_id: str) -> Path:
    return _JOB_STATE_DIR / f"{job_id}.json"


def _session_upload_dir(session_id: str) -> Path:
    return _UPLOAD_ROOT_DIR / session_id


def _write_state(path: Path, payload: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")


def _read_state(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def _delete_state(path: Path):
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


def _has_persisted_live_job_for_session(session_id: str, now: float) -> bool:
    """Check job state files so session recovery survives in-memory loss."""
    try:
        job_paths = _JOB_STATE_DIR.glob("*.json")
    except OSError:
        return False

    for job_path in job_paths:
        payload = _read_state(job_path)
        if not payload or payload.get("session_id") != session_id:
            continue
        created = float(payload.get("_created", 0) or 0)
        if created and now - created <= _JOB_TTL_SECONDS:
            return True
    return False


def _safe_rmtree(path: str | Path | None):
    if not path:
        return
    target = Path(path)
    if target.is_dir():
        shutil.rmtree(target, ignore_errors=True)


def _safe_unlink(path: str | Path | None):
    if not path:
        return
    try:
        Path(path).unlink(missing_ok=True)
    except OSError:
        pass


def _persist_session_state(session_id: str, session: dict):
    payload = {
        "session_id": session_id,
        "lab_paths": list(session.get("lab_paths", [])),
        "ref_paths": list(session.get("ref_paths", [])),
        "tmpdir": session.get("tmpdir", ""),
        "_created": session.get("_created", time.time()),
    }
    _write_state(_session_state_path(session_id), payload)


def _load_session_state(session_id: str) -> dict | None:
    payload = _read_state(_session_state_path(session_id))
    if not payload:
        return None
    created = float(payload.get("_created", 0) or 0)
    now = time.time()
    if created and now - created > _SESSION_TTL_SECONDS:
        if _has_live_job_for_session(session_id, now) or _has_persisted_live_job_for_session(session_id, now):
            created = now
        else:
            _delete_state(_session_state_path(session_id))
            return None
    tmpdir = payload.get("tmpdir", "")
    lab_paths = [p for p in payload.get("lab_paths", []) if isinstance(p, str) and os.path.exists(p)]
    ref_paths = [p for p in payload.get("ref_paths", []) if isinstance(p, str) and os.path.exists(p)]
    if not tmpdir or not os.path.isdir(tmpdir) or not lab_paths:
        return None
    session = {
        "lab_paths": lab_paths,
        "ref_paths": ref_paths,
        "tmpdir": tmpdir,
        "_created": created or time.time(),
    }
    sessions[session_id] = session
    return session


def _persist_job_state(job_id: str, job: dict):
    payload = {
        "job_id": job_id,
        "session_id": job.get("session_id", ""),
        "api_provider": job.get("api_provider", ""),
        "model": job.get("model", ""),
        "result_path": job.get("result_path", ""),
        "filename": job.get("filename", ""),
        "error": job.get("error", ""),
        "stage": job.get("stage", ""),
        "percent": job.get("percent", 0),
        "warnings": job.get("warnings", []),
        "_created": job.get("_created", time.time()),
    }
    for key in ("study_context", "reveal_job_id"):
        if job.get(key):
            payload[key] = job[key]
    _write_state(_job_state_path(job_id), payload)


def _touch_session(session_id: str, session: dict | None = None):
    current = session or sessions.get(session_id)
    if current is None:
        return
    current["_created"] = time.time()
    _persist_session_state(session_id, current)


def _touch_job(job_id: str, job: dict | None = None):
    current = job or jobs.get(job_id)
    if current is None:
        return
    current["_created"] = time.time()
    _persist_job_state(job_id, current)


def _load_job_state(job_id: str) -> dict | None:
    payload = _read_state(_job_state_path(job_id))
    if not payload:
        return None
    created = float(payload.get("_created", 0) or 0)
    if created and time.time() - created > _JOB_TTL_SECONDS:
        _delete_state(_job_state_path(job_id))
        return None
    result_path = payload.get("result_path", "")
    error = failure_reason(payload["error"]) if payload.get("error") else ""
    if result_path and not os.path.isfile(result_path):
        result_path = ""
        error = "report_missing"
    elif not result_path and not error and not payload.get("study_context"):
        error = "job_interrupted"
    job = {
        "queue": asyncio.Queue(),
        "result_path": result_path,
        "filename": payload.get("filename", ""),
        "error": error or "",
        "stage": payload.get("stage", ""),
        "percent": payload.get("percent", 0),
        "warnings": payload.get("warnings", []),
        "_created": created or time.time(),
        "api_provider": payload.get("api_provider", ""),
        "model": payload.get("model", ""),
        "session_id": payload.get("session_id", ""),
    }
    for key in ("study_context", "reveal_job_id"):
        if payload.get(key):
            job[key] = payload[key]
    jobs[job_id] = job
    return job


def _get_session(session_id: str) -> dict | None:
    session = sessions.get(session_id) or _load_session_state(session_id)
    if session is not None:
        _touch_session(session_id, session)
    return session


def _get_job(job_id: str) -> dict | None:
    job = jobs.get(job_id) or _load_job_state(job_id)
    if job is not None:
        _touch_job(job_id, job)
    return job

# ── Session / temp file cleanup ─────────────────────────────
_SESSION_TTL_SECONDS = 6 * 3600   # 6 hours of inactivity
_JOB_TTL_SECONDS = 24 * 3600      # 24 hours so finished reports remain downloadable


def _has_live_job_for_session(session_id: str, now: float) -> bool:
    for job in jobs.values():
        if job.get("session_id") != session_id:
            continue
        if now - job.get("_created", now) <= _JOB_TTL_SECONDS:
            return True
    return False


def _cleanup_expired():
    """Remove sessions and jobs older than TTL, delete their temp files."""
    now = time.time()
    for sid in list(sessions):
        s = sessions[sid]
        if now - s.get("_created", now) > _SESSION_TTL_SECONDS and not _has_live_job_for_session(sid, now):
            _safe_rmtree(s.get("tmpdir"))
            sessions.pop(sid, None)
            _delete_state(_session_state_path(sid))
    for jid in list(jobs):
        j = jobs[jid]
        if now - j.get("_created", now) > _JOB_TTL_SECONDS:
            _safe_unlink(j.get("result_path"))
            jobs.pop(jid, None)
            _delete_state(_job_state_path(jid))
    # Drop rate-limit buckets that have no recent entries (prevents unbounded growth).
    cutoff = now - 120.0
    with _rate_lock:
        for k in list(_rate_buckets):
            bucket = _rate_buckets[k]
            while bucket and bucket[0] < cutoff:
                bucket.pop(0)
            if not bucket:
                _rate_buckets.pop(k, None)


# ── Rate limiting (lightweight in-memory, per-IP) ───────────
# "살살" — generous defaults, just enough to stop a runaway bot.
# Shared buckets across workers would need Redis, but single-process is fine here.
_rate_buckets: dict[str, list[float]] = {}
_rate_lock = threading.Lock()


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _rate_check(key: str, max_per_min: int) -> bool:
    now = time.time()
    cutoff = now - 60.0
    with _rate_lock:
        bucket = _rate_buckets.setdefault(key, [])
        while bucket and bucket[0] < cutoff:
            bucket.pop(0)
        if len(bucket) >= max_per_min:
            return False
        bucket.append(now)
        return True


def rate_limit(scope: str, max_per_min: int):
    """FastAPI dependency that enforces a per-IP per-minute limit on a scope."""
    def dep(request: Request):
        ip = _client_ip(request)
        if not _rate_check(f"{scope}:{ip}", max_per_min):
            raise HTTPException(429, "요청이 너무 많습니다. 잠시 후 다시 시도해주세요.")
    return dep


def _cleanup_loop():
    while True:
        time.sleep(300)  # every 5 minutes
        try:
            _cleanup_expired()
        except Exception:
            pass


threading.Thread(target=_cleanup_loop, daemon=True).start()


@app.get("/")
async def root():
    return {"ok": True, "service": "Research Starter Kit API"}


@app.get("/api/health")
async def health():
    return {"ok": True}


# Max file size: 50 MB per file, 500 MB total
_MAX_FILE_SIZE = 50 * 1024 * 1024
_MAX_TOTAL_SIZE = 500 * 1024 * 1024


# ── Upload PDFs ───────────────────────────────────────────────

def _safe_filename(name: str) -> str:
    """Sanitize filename: keep only safe characters, strip path components."""
    name = os.path.basename(name)
    name = re.sub(r'[^\w\s\-.\(\)\[\]가-힣]', '_', name)
    return name[:200] or "file.pdf"


def _upload_path(folder, prefix, filename):
    path = Path(folder) / (prefix + _safe_filename(filename))
    candidate = path
    index = 2
    while candidate.exists():
        candidate = path.with_name(f"{path.stem} ({index}){path.suffix}")
        index += 1
    return str(candidate)


@app.post("/api/upload")
async def upload_files(
    files: list[UploadFile] = File(...),
    ref_files: list[UploadFile] = File(default=[]),
    _rl=Depends(rate_limit("upload", 10)),
):
    session_id = str(uuid.uuid4())
    tmpdir_path = _session_upload_dir(session_id)
    _safe_rmtree(tmpdir_path)
    tmpdir_path.mkdir(parents=True, exist_ok=True)
    tmpdir = str(tmpdir_path)
    total_size = 0

    lab_paths: list[str] = []
    for f in files:
        if f.filename and f.filename.lower().endswith(".pdf"):
            content = await f.read()
            if len(content) > _MAX_FILE_SIZE:
                raise HTTPException(413, f"파일이 너무 큽니다: {f.filename} (최대 50MB)")
            total_size += len(content)
            if total_size > _MAX_TOTAL_SIZE:
                raise HTTPException(413, "전체 파일 크기가 500MB를 초과합니다.")
            dest = _upload_path(tmpdir, "lab_", f.filename)
            with open(dest, "wb") as out:
                out.write(content)
            lab_paths.append(dest)

    ref_paths: list[str] = []
    for f in (ref_files or []):
        if f.filename and f.filename.lower().endswith(".pdf"):
            content = await f.read()
            if len(content) > _MAX_FILE_SIZE:
                raise HTTPException(413, f"파일이 너무 큽니다: {f.filename} (최대 50MB)")
            total_size += len(content)
            if total_size > _MAX_TOTAL_SIZE:
                raise HTTPException(413, "전체 파일 크기가 500MB를 초과합니다.")
            dest = _upload_path(tmpdir, "ref_", f.filename)
            with open(dest, "wb") as out:
                out.write(content)
            ref_paths.append(dest)

    if not lab_paths:
        raise HTTPException(400, "PDF 파일을 하나 이상 업로드하세요.")

    sessions[session_id] = {
        "lab_paths": lab_paths,
        "ref_paths": ref_paths,
        "tmpdir": tmpdir,
        "_created": time.time(),
    }
    _persist_session_state(session_id, sessions[session_id])
    return {
        "session_id": session_id,
        "file_count": len(lab_paths),
        "ref_count": len(ref_paths),
    }


# ── Stage 0: Project scan ─────────────────────────────────────

class Stage0Body(BaseModel):
    session_id: str
    api_provider: str
    api_key: str
    model: str = ""


# ── API key pre-flight check ──────────────────────────────────

class PreflightBody(BaseModel):
    api_provider: str
    api_key: str
    model: str = ""


@app.post("/api/preflight")
async def preflight(body: PreflightBody, _rl=Depends(rate_limit("preflight", 30))):
    """API 키 + 모델 작동 여부 빠르게 확인. 분석 시작 전 호출 권장."""
    from analyzer.api_client import APIClient
    try:
        client = APIClient(body.api_provider, body.api_key, body.model)
        # 매우 짧은 요청으로 인증 + 모델 작동 확인
        await asyncio.to_thread(
            client.call,
            user_prompt="Reply with just 'OK'",
            system_prompt="",
            max_tokens=10,
        )
        return {"ok": True, "model": client.model}
    except ValueError as e:
        raise HTTPException(401, failure_reason(e)) from e
    except RuntimeError as e:
        raise HTTPException(503, failure_reason(e)) from e
    except Exception as e:
        raise HTTPException(500, failure_reason(e)) from e


@app.post("/api/stage0")
async def run_stage0(body: Stage0Body, _rl=Depends(rate_limit("stage0", 20))):
    session = _get_session(body.session_id)
    if session is None:
        raise HTTPException(404, "세션을 찾을 수 없습니다.")
    _touch_session(body.session_id, session)

    from analyzer.api_client import APIClient
    from analyzer.processor import AnalysisPipeline

    try:
        client = APIClient(body.api_provider, body.api_key, body.model)
        pipeline = AnalysisPipeline(client)
        result = await asyncio.to_thread(pipeline.run_stage0, session["lab_paths"])
    except Exception as e:
        raise HTTPException(400 if isinstance(e, (RuntimeError, ValueError)) else 500, failure_reason(e)) from e

    session["stage0_result"] = result
    return {
        "projects": result.get("projects", []),
        "lab_name_guess": result.get("lab_name_guess", ""),
        "warnings": pipeline.warnings,
    }


@app.get("/api/session/{session_id}/status")
async def session_status(session_id: str):
    return {"exists": _get_session(session_id) is not None}


# ── Full analysis (Stage 1 + 2) ───────────────────────────────

class AnalyzeBody(BaseModel):
    session_id: str
    api_provider: str
    api_key: str
    model: str = ""
    assigned_project: str = ""
    professor_name: str = ""
    professor_instructions: str = ""
    student_level: str = "beginner"
    language: str = "ko"
    independent_mode: bool = False


def _job_details(job: dict) -> dict:
    details = {key: job[key] for key in ("stage", "percent", "warnings") if job.get(key)}
    if job.get("study_context"):
        details["study"] = job["study_context"]["study"]
    return details


def _job_event(job: dict) -> dict:
    if job.get("error"):
        return {"message": "", "percent": 0, "done": True, "error": job["error"], **_job_details(job)}
    message = "입문 가이드 준비 완료" if job.get("study_context") else "리포트 생성 완료!"
    return {"message": message, "done": True, **_job_details(job), "percent": 100}


@app.post("/api/analyze")
async def start_analysis(body: AnalyzeBody, _rl=Depends(rate_limit("analyze", 10))):
    return _start_job(body)


def _start_job(body: AnalyzeBody, context: dict | None = None):
    session = _get_session(body.session_id)
    if session is None:
        raise HTTPException(404, "세션을 찾을 수 없습니다.")
    _touch_session(body.session_id, session)
    job_id = str(uuid.uuid4())
    queue: asyncio.Queue = asyncio.Queue()
    jobs[job_id] = {"queue": queue, "result_path": None, "error": None, "_created": time.time(),
                     "api_provider": body.api_provider, "model": resolve_model(body.api_provider.lower(), body.model),
                     "session_id": body.session_id, "stage": "analyze_start", "warnings": []}
    _persist_job_state(job_id, jobs[job_id])

    loop = asyncio.get_event_loop()

    def run_analysis():
        job = jobs[job_id]
        pipeline = None

        def cb(msg: str, pct: int):
            job.update(stage=pipeline.stage, percent=pct)
            _touch_job(job_id)
            _touch_session(body.session_id, session)
            loop.call_soon_threadsafe(
                queue.put_nowait,
                {"message": msg, "percent": pct, "done": False, "stage": job["stage"]},
            )

        try:
            from analyzer.api_client import APIClient
            from analyzer.processor import AnalysisPipeline
            from report.docx_builder import build_report

            client = APIClient(body.api_provider, body.api_key, body.model)
            pipeline = AnalysisPipeline(client, cb)
            pipeline.language = body.language
            job["warnings"] = pipeline.warnings

            if context:
                paper_analyses = context["papers"]
                pipeline.warnings.extend(context.get("warnings", []))
            else:
                analyses = pipeline.run_stage1(
                    session["lab_paths"],
                    session.get("ref_paths", []),
                    body.assigned_project,
                )

                paper_analyses = []
                for number, paper in enumerate(analyses, 1):
                    if "error" in paper:
                        reason = paper.get("reason") or failure_reason(paper["error"])
                        pipeline.warnings.append({"stage": "stage1", "paper": number, "reason": reason})
                    else:
                        paper_analyses.append(paper)
                if not any(not paper.get("is_reference") for paper in paper_analyses):
                    raise RuntimeError(pipeline.warnings[0]["reason"] if pipeline.warnings else "pdf_unreadable")
                if len(paper_analyses) > 5:
                    _write_markdown_cache(session, paper_analyses, 5, cb)

            if body.independent_mode:
                pipeline.stage = "study"
                cb("연구실 소개와 배경지식을 정리하고 있습니다.", 75)
                study = starter_kit.prepare_study(client, paper_analyses, body.assigned_project,
                                                  body.language, body.student_level)
                job.update(percent=100, study_context={
                    "study": study, "papers": paper_analyses, "warnings": pipeline.warnings,
                    "assigned_project": body.assigned_project, "professor_name": body.professor_name,
                    "professor_instructions": body.professor_instructions, "language": body.language,
                    "student_level": body.student_level,
                })
            else:
                pipeline.stage = "reveal" if context else "analyze"
                result = pipeline.run_stage2(
                    paper_analyses, body.assigned_project, body.professor_instructions,
                    body.language, body.student_level, require_seven=context is not None,
                )
                pipeline.stage = "report"
                cb("Word 리포트 생성 중...", 97)
                if len(paper_analyses) > 5:
                    result["batch_pipeline"] = {
                        "paper_count": len(paper_analyses), "batch_count": (len(paper_analyses) + 4) // 5,
                        "batch_size": 5,
                    }
                prof = re.sub(r'[^\w\s가-힣\-]', '', body.professor_name.strip())[:50]
                filename = f"Research_Starter_Kit_{prof}.docx" if prof else "Research_Starter_Kit.docx"
                output_path = str(_RESULT_ROOT_DIR / f"{job_id}_{filename}")
                build_report(result, output_path)

                job.update(result_data=result, result_path=output_path, filename=filename, percent=100)
        except Exception as e:
            if pipeline is not None:
                job["stage"] = pipeline.stage
            reason = failure_reason(e)
            job["error"] = "report_failed" if job["stage"] == "report" and reason == "unknown" else reason
        _touch_job(job_id, job)
        loop.call_soon_threadsafe(queue.put_nowait, _job_event(job))
        if job.get("result_path") and not job["error"]:
            _increment_usage_count()

    threading.Thread(target=run_analysis, daemon=True).start()
    return {"job_id": job_id}


class StudyAction(BaseModel):
    session_id: str
    api_key: str


class Reflection(StudyAction):
    limitations: list[str]
    hypothesis: str


def _study_job(job_id: str, body: StudyAction) -> dict:
    _verify_job_owner(job_id, body.session_id)
    job = jobs[job_id]
    if not job.get("study_context") or job.get("error"):
        raise HTTPException(404, "job_missing")
    if not body.api_key.strip():
        raise HTTPException(401, "invalid_api_key")
    if job.get("feedback_pending"):
        raise HTTPException(409, "feedback_pending")
    return job


@app.post("/api/job/{job_id}/feedback")
async def request_feedback(job_id: str, body: Reflection, _rl=Depends(rate_limit("feedback", 10))):
    from analyzer.api_client import APIClient

    job = _study_job(job_id, body)
    try:
        starter_kit.validate_reflection(body.limitations, body.hypothesis)
    except ValueError as exc:
        raise HTTPException(422, "invalid_reflection") from exc
    job["feedback_pending"] = True
    try:
        client = APIClient(job["api_provider"], body.api_key, job["model"])
        feedback = await asyncio.to_thread(starter_kit.give_feedback, client, job["study_context"],
                                           body.limitations, body.hypothesis)
        _touch_job(job_id, job)
        return {"feedback": feedback}
    except Exception as exc:
        raise HTTPException(400, failure_reason(exc)) from exc
    finally:
        job.pop("feedback_pending", None)


@app.post("/api/job/{job_id}/reveal")
async def reveal_hypotheses(job_id: str, body: StudyAction, _rl=Depends(rate_limit("reveal", 10))):
    job = _study_job(job_id, body)
    context = job["study_context"]
    if not context["study"].get("feedback"):
        raise HTTPException(409, "feedback_required")
    previous = job.get("reveal_job_id")
    if previous:
        report = _get_job(previous)
        if report and not report.get("error"):
            return {"job_id": previous}
    request = AnalyzeBody(
        session_id=body.session_id, api_key=body.api_key, api_provider=job["api_provider"],
        model=job["model"], assigned_project=context["assigned_project"],
        professor_name=context["professor_name"], professor_instructions=context["professor_instructions"],
        language=context["language"], student_level=context["student_level"],
    )
    response = _start_job(request, context)
    job["reveal_job_id"] = response["job_id"]
    _touch_job(job_id, job)
    return response


def _md_list(values) -> str:
    items = [str(v).strip() for v in (values or []) if str(v).strip()]
    return "\n".join(f"- {v}" for v in items) or "- (none)"


def _equipment_md_list(records) -> str:
    items = []
    for item in records or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name", "")).strip()
        if not name:
            continue
        manufacturer = str(item.get("manufacturer", "")).strip()
        catalog = str(item.get("catalog_number", "")).strip()
        detail = []
        if manufacturer:
            detail.append(f"manufacturer: {manufacturer}")
        if catalog:
            detail.append(f"catalog_number: {catalog}")
        items.append(f"- {name}" + (f" ({'; '.join(detail)})" if detail else ""))
    return "\n".join(items) or "- (none)"


def _write_markdown_cache(session: dict, paper_analyses: list[dict],
                          batch_size: int, cb) -> None:
    cache_dir = os.path.join(session["tmpdir"], "markdown_cache")
    os.makedirs(cache_dir, exist_ok=True)

    for i, paper in enumerate(paper_analyses, start=1):
        filename = paper.get("filename", f"paper_{i}.pdf")
        stem = re.sub(r"[^\w가-힣.-]+", "_", os.path.splitext(filename)[0])[:80]
        md_name = f"paper_{i:02d}_{stem}.md"
        md_path = os.path.join(cache_dir, md_name)
        text = f"""# {paper.get('title') or filename}

- source_pdf: {filename}
- one_line_summary: {paper.get('summary', '')}
- core_claim: {paper.get('key_results', [''])[0] if paper.get('key_results') else ''}

## Key Results
{_md_list(paper.get('key_results'))}

## Materials and Methods
{_md_list(paper.get('techniques'))}

## Equipment / Reagents / Software
{_equipment_md_list(paper.get('equipment_details'))}
{_md_list([x.get('name', '') for x in paper.get('software_and_tools', [])])}

## Limitations
{_md_list(paper.get('limitations'))}

## Further Studies
{_md_list(paper.get('future_directions'))}

## Hypothesis Gap
{paper.get('limitation_for_hypo', '')}
"""
        with open(md_path, "w", encoding="utf-8") as f:
            f.write(text)

    batch_size = max(2, min(batch_size, 10))
    for start in range(0, len(paper_analyses), batch_size):
        batch = paper_analyses[start:start + batch_size]
        batch_no = start // batch_size + 1
        md_name = f"batch_{batch_no:02d}_synthesis.md"
        md_path = os.path.join(cache_dir, md_name)
        titles = [f"P{i} · {p['filename']} · {p.get('title', '')}" for i, p in enumerate(batch, start + 1)]
        lab = [p for p in batch if not p.get("is_reference")]
        techniques = [t for p in lab for t in p.get("techniques", [])]
        inventory = starter_kit.lab_inventory(lab)
        equipment = inventory["equipment_or_models"]
        software = inventory["software_and_tools"]
        limitations = [value for p in batch for value in p.get("limitations", [])]
        futures = [value for p in batch for value in p.get("future_directions", [])]
        summary = " / ".join((p.get("summary") or p.get("title") or "")[:220] for p in batch)
        limitation = " / ".join(p["limitation_for_hypo"][:180] for p in batch if p.get("limitation_for_hypo"))
        text = f"""# Batch {batch_no} Synthesis

## Papers
{_md_list(titles)}

## Shared Theme
{summary}

## Repeated Methods
{_md_list(dict.fromkeys(techniques).keys())}

## Equipment / Reagents / Models
{_equipment_md_list(equipment)}

## Software (lab papers)
{_md_list([f"{item['name']} ×{item['count']}" for item in software])}

## Recurring Limitations
{_md_list(limitations[:12])}

## Further Studies
{_md_list(futures[:12])}

## Strongest Follow-up Gaps
{limitation or '(none detected)'}
"""
        with open(md_path, "w", encoding="utf-8") as f:
            f.write(text)
        cb(f"Batch cache: {md_name} 생성 완료", 70)


# ── Reviews ──────────────────────────────────────────────────

class ReviewBody(BaseModel):
    review_name: str = ""
    review_field: str = ""
    review_position: str = ""
    review_stars: int = 0
    review_comment: str = ""


async def _save_review(body: ReviewBody, job: dict):
    review = {
        "name":     body.review_name.strip(),
        "field":    body.review_field.strip(),
        "position": body.review_position.strip(),
        "stars":    body.review_stars,
        "comment":  body.review_comment.strip(),
        "provider": job.get("api_provider", ""),
        "model":    job.get("model", ""),
        "created":  time.time(),
    }
    if not 0 <= review["stars"] <= 5:
        raise HTTPException(400, "별점은 0~5 사이로 입력해 주세요.")
    if not any(review[key] for key in ("name", "field", "position", "stars", "comment")):
        raise HTTPException(400, "리뷰 내용을 입력해 주세요.")
    try:
        await asyncio.to_thread(sheets.append_review, review)
    except Exception as e:
        print(f"[sheets] append_review failed: {type(e).__name__}")
        raise HTTPException(503, "리뷰 저장을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.") from e
    return {"ok": True, "review": review}


@app.post("/api/review/{job_id}")
async def submit_review(job_id: str, body: ReviewBody, session: str | None = None):
    _verify_job_owner(job_id, session)
    return await _save_review(body, jobs[job_id])


@app.post("/api/review-direct")
async def submit_review_direct(body: ReviewBody):
    """job_id 없이 리뷰 직접 등록 (수동 추가용)."""
    return await _save_review(body, {})


@app.delete("/api/review/{row_index}")
async def delete_review(row_index: int):
    """Sheets 행 번호로 리뷰 삭제 (header=1, 첫 데이터=2)."""
    try:
        sheets.delete_review(row_index)
    except Exception as e:
        raise HTTPException(500, f"Sheets error: {e}")
    return {"ok": True}


@app.get("/api/reviews")
async def get_reviews():
    try:
        return {"reviews": await asyncio.to_thread(sheets.get_reviews)}
    except Exception as e:
        print(f"[sheets] get_reviews failed: {type(e).__name__}")
        raise HTTPException(503, "리뷰를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.") from e


# ── Failure feedback ─────────────────────────────────────────

class FailureFeedbackBody(BaseModel):
    job_id: str = ""
    provider: str = ""
    model: str = ""
    paper_count: int = 0
    stage: str = ""
    error: str = ""
    user_comment: str = ""
    contact: str = ""


_FAILURE_STAGE_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("preflight", ("preflight", "api key", "api 키", "사전 점검")),
    ("upload", ("upload", "업로드", "50mb", "500mb")),
    ("stage0", ("stage 0", "stage0", "quick scan", "프로젝트", "title", "abstract", "제목", "초록")),
    ("stage1", ("stage 1", "stage1", "논문 심층 분석")),
    ("stage2b", ("stage 2b", "stage2b", "checklist", "background", "roadmap", "체크리스트", "배경지식", "로드맵")),
    ("stage2c", ("stage 2c", "stage2c", "starter task", "워밍업")),
    ("auto_download", ("auto download", "auto-download", "자동 다운로드")),
    ("download", ("download", "다운로드", "session expired", "세션이 만료")),
    ("progress_stream", ("progress_stream", "eventsource", "server connection lost", "연결이 끊겼")),
    ("analyze_start", ("analyze_start", "starting analysis", "분석 시작")),
    ("report", ("word 리포트 생성", "report_failed")),
    ("analyze", ("stage 2", "stage2", "hypothesis", "json", "parse", "가설", "리포트 생성", "synthesis")),
]

def _canonicalize_failure_stage(stage: str, error: str = "", user_comment: str = "") -> str:
    direct = (stage or "").strip().lower().replace("-", "_").replace(" ", "_")
    allowed = {name for name, _ in _FAILURE_STAGE_RULES}
    if direct in allowed:
        return direct

    haystack = " ".join([stage or "", error or "", user_comment or ""]).strip().lower()
    for canonical, needles in _FAILURE_STAGE_RULES:
        if any(needle in haystack for needle in needles):
            return canonical

    sanitized = re.sub(r"[^a-z0-9_]+", "_", direct).strip("_")
    return sanitized[:50] or "unknown"


def _annotate_failure_error(error: str) -> str:
    raw = " ".join((error or "").split())
    if not raw:
        return ""
    if raw.startswith("[sig:"):
        return raw[:2000]

    signature = failure_signature(raw)
    if signature != "unknown":
        return f"[sig:{signature}] {raw}"[:2000]
    return raw[:2000]


@app.post("/api/failure-feedback")
async def submit_failure_feedback(body: FailureFeedbackBody):
    """Record a failed-run feedback so we can learn what's actually breaking.
    Accepts either a live job_id (auto-fills provider/model/error) or a raw
    payload (frontend already collected context)."""
    provider = body.provider
    model = body.model
    error = body.error
    if body.job_id:
        j = _get_job(body.job_id)
    else:
        j = None
    if j:
        provider = j.get("api_provider") or provider
        model = j.get("model") or model
        error = error or (j.get("error") or "")

    entry = {
        "created":      time.time(),
        "provider":     provider,
        "model":        model,
        "paper_count":  body.paper_count,
        "stage":        _canonicalize_failure_stage(body.stage, error, body.user_comment),
        "error":        _annotate_failure_error(error),
        "user_comment": body.user_comment.strip()[:2000],
        "contact":      body.contact.strip()[:200],
    }
    try:
        sheets.append_failure(entry)
    except Exception as e:
        print(f"[sheets] append_failure failed: {e}")
        raise HTTPException(500, f"Sheets error: {e}")
    return {"ok": True}


# ── SSE progress stream ───────────────────────────────────────

def _verify_job_owner(job_id: str, session_id: str | None):
    """Ensure the caller knows the session_id that created this job.
    Raises 404 (not 403) so we don't leak the existence of the job id."""
    job = _get_job(job_id)
    if job is None:
        raise HTTPException(404, "Job not found")
    owner = job.get("session_id")
    if owner and owner != session_id:
        raise HTTPException(404, "Job not found")


@app.get("/api/progress/{job_id}")
async def progress_stream(job_id: str, session: str | None = None):
    _verify_job_owner(job_id, session)

    job = _get_job(job_id)
    if job is None:
        raise HTTPException(404, "Job not found")
    queue = job["queue"]

    async def generate():
        while True:
            if job.get("error") or job.get("result_path") or job.get("study_context"):
                data = _job_event(job)
            else:
                try:
                    data = await asyncio.wait_for(queue.get(), timeout=15.0)
                except asyncio.TimeoutError:
                    if job.get("error") or job.get("result_path") or job.get("study_context"):
                        continue
                    data = {"message": "", "percent": -1, "done": False}
            yield f"data: {json.dumps(data, ensure_ascii=False)}\n\n"
            if data.get("done"):
                return

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/job/{job_id}/status")
async def job_status(job_id: str, session: str | None = None):
    _verify_job_owner(job_id, session)
    job = _get_job(job_id)
    if job is None:
        raise HTTPException(404, "Job not found")
    if job.get("error"):
        return {"status": "error", "error": job["error"], **_job_details(job)}
    if job.get("study_context"):
        return {"status": "done", **_job_details(job)}
    if job.get("result_path"):
        return {
            "status": "done",
            "filename": job.get("filename", "Research_Starter_Kit.docx"),
            **_job_details(job),
        }
    return {"status": "running", **_job_details(job)}


# ── Download docx ─────────────────────────────────────────────

@app.get("/api/download/{job_id}")
async def download(job_id: str, session: str | None = None):
    _verify_job_owner(job_id, session)
    job = _get_job(job_id)
    if job is None:
        raise HTTPException(404, "Job not found")
    path = job.get("result_path")
    if not path or not os.path.exists(path):
        raise HTTPException(404, "리포트가 아직 준비되지 않았습니다.")
    filename = job.get("filename", "Research_Starter_Kit.docx")
    return FileResponse(
        path,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        filename=filename,
    )


# ── Widget (계단 + 버튼) ──────────────────────────────────────

from datetime import datetime, timezone

# In-memory cache for widget (reduces Sheets API calls)
_widget_cache: dict = {
    "stairs": 0,
    "button_count": 0,
    "last_updated": "",
    "usage_count": 0,
    "view_count": 0,
}
_widget_loaded = False


def _load_widget():
    global _widget_cache, _widget_loaded
    if not _widget_loaded:
        try:
            _widget_cache = sheets.get_widget()
        except Exception as e:
            print(f"[sheets] get_widget failed: {e}")
        _widget_loaded = True


@app.get("/api/widget")
async def get_widget():
    _load_widget()
    _rollover_if_new_day()
    return _widget_cache


class StairsBody(BaseModel):
    count: int
    secret: str = ""


def _save_widget_all():
    """Persist current widget cache to Sheets using today's date."""
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    sheets.save_widget(
        today,
        _widget_cache.get("stairs", 0),
        _widget_cache.get("button_count", 0),
        _widget_cache.get("usage_count", 0),
        _widget_cache.get("view_count", 0),
    )


def _rollover_if_new_day():
    """button_count와 view_count는 하루 단위로 리셋. last_updated가 오늘이 아니면 0으로."""
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if _widget_cache.get("last_updated") != today:
        _widget_cache["button_count"] = 0
        _widget_cache["view_count"] = 0
        _widget_cache["last_updated"] = today


@app.post("/api/widget/stairs")
async def update_stairs(body: StairsBody):
    expected = os.environ.get("WIDGET_SECRET")
    if not expected:
        # Never allow a default — if the server hasn't set WIDGET_SECRET,
        # reject the write instead of falling back to a guessable string.
        raise HTTPException(503, "위젯 설정이 초기화되지 않았습니다.")
    if body.secret != expected:
        raise HTTPException(403, "비밀번호가 틀렸습니다.")
    _load_widget()
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    _widget_cache["stairs"] = body.count
    _widget_cache["last_updated"] = today
    try:
        _save_widget_all()
    except Exception as e:
        print(f"[sheets] save_widget failed: {e}")
    return _widget_cache


@app.post("/api/widget/button")
async def press_button():
    _load_widget()
    _rollover_if_new_day()
    _widget_cache["button_count"] += 1
    try:
        _save_widget_all()
    except Exception as e:
        print(f"[sheets] save_widget failed: {e}")
    return {"button_count": _widget_cache["button_count"]}


@app.post("/api/widget/view")
async def record_view():
    """Increment today's homepage view counter (하루 단위 리셋) and return the full
    widget state in one call. Frontend gates this per session (sessionStorage)
    to avoid refresh-spam inflation."""
    _load_widget()
    _rollover_if_new_day()
    _widget_cache["view_count"] = _widget_cache.get("view_count", 0) + 1
    try:
        _save_widget_all()
    except Exception as e:
        print(f"[sheets] view increment failed: {e}")
    return _widget_cache


def _increment_usage_count():
    """Bump the cumulative hypothesis-maker usage counter. Safe to fail silently."""
    try:
        _load_widget()
        _widget_cache["usage_count"] = _widget_cache.get("usage_count", 0) + 1
        _save_widget_all()
    except Exception as e:
        print(f"[sheets] usage increment failed: {e}")


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000, reload=False)
