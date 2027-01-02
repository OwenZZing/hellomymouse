"""FastAPI backend for Research Starter Kit."""
from __future__ import annotations
import asyncio
import gc
import hashlib
import hmac
import ipaddress
import json
import logging
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated, Literal

import uvicorn
from fastapi import Depends, FastAPI, File, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field, SecretStr, ValidationError, model_validator

sys.path.insert(0, str(Path(__file__).parent))

app = FastAPI(title="Research Starter Kit API")


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    return JSONResponse({"detail": "invalid_request"}, status_code=422)


def _private_access_log(record: logging.LogRecord):
    if isinstance(record.args, tuple) and len(record.args) == 5:
        _, method, url, version, status = record.args
        if url.startswith("/api/"):
            record.args = ("-", method, "/".join(url.split("?")[0].split("/")[:3]), version, status)
    return True


logging.getLogger("uvicorn.access").addFilter(_private_access_log)


def _allowed_origins() -> list[str]:
    origins = ["https://hellomymouse.com", "https://www.hellomymouse.com"]
    if not (os.getenv("RAILWAY_PROJECT_ID") or os.getenv("RAILWAY_ENVIRONMENT")):
        origins.extend(["http://localhost:3000", "http://127.0.0.1:3000"])
    for raw in os.getenv("CORS_EXTRA_ORIGINS", "").split(","):
        origin = raw.strip().rstrip("/")
        if re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::[0-9]+)?", origin):
            origins.append(origin)
    return origins


app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins(),
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type", "Authorization", "Last-Event-ID"],
)

# In-memory stores (with creation timestamps for cleanup)
sessions: dict[str, dict] = {}
jobs: dict[str, dict] = {}
import sheets  # Google Sheets persistence
from config import resolve_model
from gemini_limits import report_progress
from failures import failure_reason, failure_signature

_STATE_ROOT = Path(tempfile.gettempdir()) / "hypothesis_maker_state"
_SESSION_STATE_DIR = _STATE_ROOT / "sessions"
_JOB_STATE_DIR = _STATE_ROOT / "jobs"
_UPLOAD_ROOT_DIR = _STATE_ROOT / "uploads"
_RESULT_ROOT_DIR = _STATE_ROOT / "results"
_state_lock = threading.RLock()
_STATE_ID = re.compile(r"[A-Za-z0-9_-]{1,100}")
_REPORT_FIELDS = ("tool", "options", "files", "chapters", "running", "counted", "needs_api", "message",
                  "saved_chapters", "zip", "legacy_downloads")


def _ensure_state_dirs():
    for folder in (_STATE_ROOT, _SESSION_STATE_DIR, _JOB_STATE_DIR, _UPLOAD_ROOT_DIR, _RESULT_ROOT_DIR):
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        if os.name == "posix":
            folder.chmod(0o700)


_ensure_state_dirs()


def _session_state_path(session_id: str) -> Path:
    return _SESSION_STATE_DIR / f"{session_id}.json"


def _job_state_path(job_id: str) -> Path:
    return _JOB_STATE_DIR / f"{job_id}.json"


def _session_upload_dir(session_id: str) -> Path:
    return _UPLOAD_ROOT_DIR / session_id


def _write_state(path: Path, payload: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with _state_lock:
        try:
            with tmp.open("w", encoding="utf-8") as stream:
                json.dump(payload, stream, ensure_ascii=False)
            tmp.replace(path)
        finally:
            _delete_state(tmp)


def _read_state(path: Path, *, strict: bool = False) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as exc:
        if strict:
            raise OSError("state_unavailable") from exc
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


def _persist_session_state(session_id: str, session: dict):
    payload = {
        "session_id": session_id,
        "lab_paths": list(session.get("lab_paths", [])),
        "ref_paths": list(session.get("ref_paths", [])),
        "tmpdir": session.get("tmpdir", ""),
        "stage0_result": session.get("stage0_result", {}),
        "scan_warnings": session.get("scan_warnings", []),
        "last_job_id": session.get("last_job_id", ""),
        "last_hypotheses_job_id": session.get("last_hypotheses_job_id", ""),
        "_created": session.get("_created", time.time()),
    }
    _write_state(_session_state_path(session_id), payload)


def _load_session_state(session_id: str) -> dict | None:
    payload = _read_state(_session_state_path(session_id))
    if not payload or payload.get("session_id", session_id) != session_id:
        return None
    created = float(payload.get("_created", 0) or 0)
    now = time.time()
    if created and now - created > _SESSION_TTL_SECONDS:
        if _has_live_job_for_session(session_id, now) or _has_persisted_live_job_for_session(session_id, now):
            created = now
        else:
            _expire_session(session_id, payload)
            return None
    tmpdir = payload.get("tmpdir", "")
    lab_paths = payload.get("lab_paths", [])
    ref_paths = payload.get("ref_paths", [])
    if not tmpdir or not os.path.isdir(tmpdir) or not lab_paths:
        return None
    session = {
        "lab_paths": lab_paths,
        "ref_paths": ref_paths,
        "tmpdir": tmpdir,
        "stage0_result": payload.get("stage0_result", {}),
        "scan_warnings": payload.get("scan_warnings", []),
        "last_job_id": payload.get("last_job_id", ""),
        "last_hypotheses_job_id": payload.get("last_hypotheses_job_id", ""),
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
    if "options" in job:
        for key in _REPORT_FIELDS:
            if key in job:
                payload[key] = job[key]
    _write_state(_job_state_path(job_id), payload)


def _touch_session(session_id: str, session: dict | None = None):
    current = session or sessions.get(session_id)
    if current is None:
        return
    current["_created"] = time.time()
    _persist_session_state(session_id, current)


def _touch_job(job_id: str, job: dict):
    with _state_lock:
        job["_created"] = time.time()
        _persist_job_state(job_id, job)


def _cache_path(job_id: str) -> Path:
    return _job_state_path(job_id).with_suffix(".cache")


def _expire_job(job_id: str, job: dict):
    directory = _RESULT_ROOT_DIR / job_id
    if directory.is_dir():
        shutil.rmtree(directory)
    if job.get("result_path"):
        Path(job["result_path"]).unlink(missing_ok=True)
    _cache_path(job_id).unlink(missing_ok=True)
    _job_state_path(job_id).with_suffix(".tmp").unlink(missing_ok=True)
    _job_state_path(job_id).unlink(missing_ok=True)
    jobs.pop(job_id, None)


def _expire_session(session_id: str, _session: dict):
    directory = _session_upload_dir(session_id)
    if directory.is_dir():
        shutil.rmtree(directory)
    _session_state_path(session_id).with_suffix(".tmp").unlink(missing_ok=True)
    _session_state_path(session_id).unlink(missing_ok=True)
    sessions.pop(session_id, None)


def _output_file(job_id: str, item: dict, suffix: str) -> Path | None:
    filename = item.get("filename", "")
    if not filename or Path(filename).name != filename or not filename.endswith(suffix):
        return None
    directory = _RESULT_ROOT_DIR / job_id
    path = directory / filename
    if path.is_file() and path.resolve().parent == directory.resolve():
        return path
    return None


def _restore_saved_chapters(job: dict):
    saved = job.pop("saved_chapters", None)
    if saved:
        job["chapters"] = [
            ch if ch["status"] == "ready" else dict(ch, error=job["error"], needs_api=job["needs_api"])
            for ch in saved
        ]


def _restore_report(job_id: str, job: dict):
    interrupted = job.get("running")
    job["running"] = False
    if interrupted:
        cache = _read_state(_cache_path(job_id)) or {}
        job.update(needs_api=not cache.get("analysis_complete"), message="")
        if job.get("saved_chapters"):
            job["error"] = "job_interrupted"
            _restore_saved_chapters(job)
    for chapter in job.get("chapters", []):
        if chapter["status"] == "pending":
            chapter.update(status="failed", error="job_interrupted", needs_api=job.get("needs_api", True))
    ready = False
    for item in [*job.get("files", []), job.get("zip", {})]:
        if not item:
            continue
        if item["status"] == "pending":
            item.update(status="failed", error="job_interrupted", needs_api=job.get("needs_api", True))
        elif item["status"] == "ready":
            if not _output_file(job_id, item, ".docx" if "id" in item else ".zip"):
                item.update(status="failed", error="report_missing", needs_api=False)
            elif "id" in item:
                ready = True
    if not ready and not job.get("error"):
        job["error"] = "job_interrupted" if interrupted else "report_missing"


def _load_job_state(job_id: str) -> dict | None:
    payload = _read_state(_job_state_path(job_id))
    if not payload or payload.get("job_id", job_id) != job_id:
        return None
    created = float(payload.get("_created", 0) or 0)
    if created and time.time() - created > _JOB_TTL_SECONDS:
        _expire_job(job_id, payload)
        return None
    job = {
        "queue": asyncio.Queue(),
        "result_path": payload.get("result_path", ""),
        "filename": payload.get("filename", ""),
        "error": failure_reason(payload["error"]) if payload.get("error") else "",
        "stage": payload.get("stage", ""),
        "percent": payload.get("percent", 0),
        "warnings": payload.get("warnings", []),
        "_created": created or time.time(),
        "api_provider": payload.get("api_provider", ""),
        "model": payload.get("model", ""),
        "session_id": payload.get("session_id", ""),
    }
    if "options" in payload:
        for key in _REPORT_FIELDS:
            if key in payload:
                job[key] = payload[key]
        job.setdefault("tool", "handbook")
        _restore_report(job_id, job)
    elif job["result_path"] and not os.path.isfile(job["result_path"]):
        job.update(result_path="", error="report_missing")
    elif not job["result_path"] and not job["error"]:
        job["error"] = "job_interrupted"
    jobs[job_id] = job
    return job


def _get_session(session_id: str) -> dict | None:
    if not _STATE_ID.fullmatch(session_id):
        return None
    with _state_lock:
        session = sessions.get(session_id) or _load_session_state(session_id)
        if session is not None:
            now = time.time()
            if (not session.get("_scanning") and now - session.get("_created", now) > _SESSION_TTL_SECONDS
                    and not _has_live_job_for_session(session_id, now)
                    and not _has_persisted_live_job_for_session(session_id, now)):
                _expire_session(session_id, session)
                return None
            scan = session.get("stage0_result", {})
            if scan != {}:
                from analyzer.processor import normalize_projects
                filenames = {Path(path).name.removeprefix("lab_") for path in session["lab_paths"]}
                projects = normalize_projects(scan.get("projects") if isinstance(scan, dict) else None,
                                              filenames, session.setdefault("scan_warnings", []), legacy=True)
                session["stage0_result"] = {"projects": projects}
            _touch_session(session_id, session)
        return session


def _get_job(job_id: str) -> dict | None:
    if not _STATE_ID.fullmatch(job_id):
        return None
    with _state_lock:
        job = jobs.get(job_id) or _load_job_state(job_id)
        now = time.time()
        if job and not job.get("running") and now - job.get("_created", now) > _JOB_TTL_SECONDS:
            _expire_job(job_id, job)
            return None
        return job


_SESSION_TTL_SECONDS = 6 * 3600   # 6 hours of inactivity
_JOB_TTL_SECONDS = 24 * 3600      # 24 hours so finished reports remain downloadable


def _has_live_job_for_session(session_id: str, now: float) -> bool:
    for job in jobs.values():
        if job.get("session_id") != session_id:
            continue
        if job.get("running") or now - job.get("_created", now) <= _JOB_TTL_SECONDS:
            return True
    return False


def _cleanup_expired():
    """Remove sessions and jobs older than TTL, delete their temp files."""
    now = time.time()
    with _state_lock:
        for directory, store, ttl, expire in (
            (_JOB_STATE_DIR, jobs, _JOB_TTL_SECONDS, _expire_job),
            (_SESSION_STATE_DIR, sessions, _SESSION_TTL_SECONDS, _expire_session),
        ):
            ids = set(store)
            ids.update(path.stem for path in directory.glob("*.json") if _STATE_ID.fullmatch(path.stem))
            for key in ids:
                state = store.get(key) or _read_state(directory / f"{key}.json")
                if not state or now - state.get("_created", now) <= ttl:
                    continue
                if store is sessions and (_has_live_job_for_session(key, now)
                                          or _has_persisted_live_job_for_session(key, now)):
                    continue
                if state.get("_scanning") or (store is jobs and key in jobs and state.get("running")):
                    continue
                try:
                    expire(key, state)
                except OSError as e:
                    print(f"[cleanup] {type(e).__name__}")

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
    async def dep(request: Request):
        ip = _client_ip(request)
        try:
            address = ipaddress.ip_address(ip)
            shared = address.is_private and not address.is_loopback
        except ValueError:
            shared = False
        limited = HTTPException(429, "요청이 너무 많습니다. 잠시 후 다시 시도해주세요.", headers={"Retry-After": "60"})
        if not _rate_check(f"{scope}:{ip}", max_per_min * (5 if shared else 1)):
            raise limited
        if shared:
            owner = request.path_params.get("job_id") or request.path_params.get("session_id")
            if scope in {"analyze", "hypotheses", "stage0", "session_delete", "session_restore"}:
                try:
                    body = await request.json()
                except ValueError:
                    return
                owner = body.get("session_id") if isinstance(body, dict) else None
            if isinstance(owner, str) and _STATE_ID.fullmatch(owner):
                if not _rate_check(f"{scope}:session:{owner}", max_per_min):
                    raise limited
    return dep


# Coalesce bursts of document work into one pass on the existing cleanup thread.
_memory_cleanup_pending = threading.Event()


def _trim_heap():
    # Linux/glibc can return free pages from the native XML and PDF allocators.
    if sys.platform != "linux":
        return
    try:
        import ctypes
        trim = ctypes.CDLL(None).malloc_trim
        trim.argtypes = [ctypes.c_size_t]
        trim(0)
    except (AttributeError, ImportError, OSError):
        pass  # Other allocators may not expose malloc_trim.


def _reclaim_idle_memory():
    if not _memory_cleanup_pending.is_set():
        return
    with _state_lock:
        if any(job.get("running") for job in jobs.values()) or any(
            session.get("_scanning") for session in sessions.values()
        ):
            return
        _memory_cleanup_pending.clear()
    # Release cycles (including Word document parts) before trimming. Do not
    # hold the state lock or change retries, download files or session lifetimes.
    gc.collect()
    _trim_heap()


def _cleanup_loop():
    next_contacts = 0.0
    while True:
        time.sleep(300)  # every 5 minutes
        try:
            _cleanup_expired()
            _reclaim_idle_memory()
        except Exception:
            pass
        if os.getenv("GOOGLE_CREDENTIALS") and time.monotonic() >= next_contacts:
            try:
                sheets.clear_expired_contacts(time.time())
                next_contacts = time.monotonic() + 3600
            except Exception as e:
                print(f"[sheets] contact cleanup failed: {type(e).__name__}")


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
_MAX_FILE_COUNT = 20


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
    inputs = [
        [f for f in group if f.filename and f.filename.lower().endswith(".pdf")]
        for group in (files, ref_files or [])
    ]
    if not inputs[0]:
        raise HTTPException(400, "연구실 논문 PDF를 한 편 이상 업로드해 주세요.")
    if any(len(group) > _MAX_FILE_COUNT for group in inputs):
        raise HTTPException(413, "연구실 논문과 외부 추천 논문은 각각 최대 20편까지 올릴 수 있습니다.")

    tmpdir_path.mkdir(parents=True)
    lab_paths: list[str] = []
    ref_paths: list[str] = []
    seen_digests: set[bytes] = set()
    total_size = 0
    try:
        for group, prefix, paths in zip(inputs, ("lab_", "ref_"), (lab_paths, ref_paths)):
            for f in group:
                dest = _upload_path(tmpdir_path, prefix, f.filename)
                size = 0
                hasher = hashlib.sha256()
                with open(dest, "wb") as out:
                    while content := await f.read(1024 * 1024):
                        size += len(content)
                        total_size += len(content)
                        if size > _MAX_FILE_SIZE:
                            raise HTTPException(413, "파일 한 개의 최대 크기는 50MB입니다.")
                        if total_size > _MAX_TOTAL_SIZE:
                            raise HTTPException(413, "전체 파일 크기가 500MB를 초과합니다.")
                        hasher.update(content)
                        out.write(content)
                digest = hasher.digest()
                if digest in seen_digests:
                    raise HTTPException(400, "duplicate_pdf")
                seen_digests.add(digest)
                paths.append(dest)
        session = {
            "lab_paths": lab_paths, "ref_paths": ref_paths,
            "tmpdir": str(tmpdir_path), "_created": time.time(),
        }
        _persist_session_state(session_id, session)
        sessions[session_id] = session
    except (Exception, asyncio.CancelledError):
        _safe_rmtree(tmpdir_path)
        raise
    finally:
        _memory_cleanup_pending.set()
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
    language: Literal["ko", "en"] = "ko"


# ── API key pre-flight check ──────────────────────────────────

class PreflightBody(BaseModel):
    api_provider: str
    api_key: str
    model: str = ""


@contextmanager
def _analysis_client(provider: str, key: str, model: str, *, offline=False):
    from analyzer.api_client import APIClient

    client = None
    try:
        if not offline:
            client = APIClient(provider, key, model)
        yield client
    finally:
        _memory_cleanup_pending.set()
        if client is not None:
            try:
                client.close()
            except Exception as exc:
                # A transport cleanup error must not replace a report or a provider error.
                logging.getLogger(__name__).warning("Client close failed: %s", type(exc).__name__)


@app.post("/api/preflight")
async def preflight(body: PreflightBody, _rl=Depends(rate_limit("preflight", 30))):
    """API 키 + 모델 작동 여부 빠르게 확인. 분석 시작 전 호출 권장."""
    def check():
        with _analysis_client(body.api_provider, body.api_key, body.model) as client:
            client.call(user_prompt="Reply with just 'OK'", system_prompt="", max_tokens=10)
            return {"ok": True, "model": client.model}

    try:
        return await asyncio.to_thread(check)
    except ValueError as e:
        raise HTTPException(401, failure_reason(e)) from e
    except RuntimeError as e:
        raise HTTPException(503, failure_reason(e)) from e
    except Exception as e:
        raise HTTPException(500, failure_reason(e)) from e


@app.post("/api/stage0")
async def run_stage0(body: Stage0Body, _rl=Depends(rate_limit("stage0", 20))):
    with _state_lock:
        session = _get_session(body.session_id)
        if session is None:
            raise HTTPException(404, "세션을 찾을 수 없습니다.")
        if session.get("_scanning"):
            raise HTTPException(409, "already_running")
        session["_scanning"] = True

    def scan():
        from analyzer.processor import AnalysisPipeline

        with _analysis_client(body.api_provider, body.api_key, body.model) as client:
            pipeline = AnalysisPipeline(client)
            pipeline.language = body.language
            return pipeline.run_stage0(session["lab_paths"]), pipeline.warnings

    try:
        result, warnings = await asyncio.to_thread(scan)
        with _state_lock:
            session["stage0_result"] = {"projects": result.get("projects", [])}
            session["scan_warnings"] = warnings
            _touch_session(body.session_id, session)
            return {**session["stage0_result"], "warnings": warnings}
    except Exception as e:
        raise HTTPException(400 if isinstance(e, (RuntimeError, ValueError)) else 500, failure_reason(e)) from e
    finally:
        with _state_lock:
            session.pop("_scanning", None)


class SessionBody(BaseModel):
    session_id: str = Field(pattern=f"^{_STATE_ID.pattern}$")


@app.get("/api/session/{session_id}/status", dependencies=[Depends(rate_limit("session_status", 60))])
async def session_status(session_id: str):
    return {"exists": _get_session(session_id) is not None}


@app.post("/api/session/restore", dependencies=[Depends(rate_limit("session_restore", 30))])
def restore_session(body: SessionBody, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    session = _get_session(body.session_id)
    if not session:
        return {"exists": False}
    scan = session.get("stage0_result") or {}
    return {"exists": True, "projects": scan.get("projects", []), "warnings": session.get("scan_warnings", [])}


@app.post("/api/session/delete", dependencies=[Depends(rate_limit("session_delete", 10))])
def delete_session(body: SessionBody):
    sid = body.session_id
    with _state_lock:
        try:
            session = sessions.get(sid) or _read_state(_session_state_path(sid), strict=True)
            if session and session.get("session_id", sid) != sid:
                raise HTTPException(404, "session_expired")
            owned = {key: job for key, job in jobs.items() if job.get("session_id") == sid}
            if (session and session.get("_scanning")) or any(job.get("running") for job in owned.values()):
                raise HTTPException(409, "already_running")
            linked = {session.get(key) for key in ("last_job_id", "last_hypotheses_job_id")} if session else set()
            for path in _JOB_STATE_DIR.glob("*.json"):
                job_id = path.stem
                if job_id in jobs or not _STATE_ID.fullmatch(job_id):
                    continue
                item = _read_state(path, strict=job_id in linked)
                if item and item.get("session_id") == sid and item.get("job_id", job_id) == job_id:
                    owned[job_id] = item
            for job_id, job in owned.items():
                _expire_job(job_id, job)
            if session:
                _expire_session(sid, session)
        except OSError as e:
            raise HTTPException(503, "session_delete_failed") from e
    return {"ok": True}


class AnalyzeBody(Stage0Body):
    assigned_project: str = ""
    professor_instructions: str = ""
    student_level: Literal["beginner", "intermediate", "advanced"] = "beginner"
    lab_name: str = ""
    major: str = ""
    experience: str = ""
    known_skills: str = ""
    goal: str = ""

    @model_validator(mode="before")
    @classmethod
    def reject_retired_mode(cls, values):
        if isinstance(values, dict) and values.get("independent_mode"):
            message = ("Please refresh the page before starting a new analysis."
                       if values.get("language") == "en" else "페이지를 새로 고친 뒤 분석을 다시 시작해 주세요.")
            raise HTTPException(409, message)
        return values


class RetryBody(BaseModel):
    session_id: str
    api_key: str = ""
    use_flash_lite: bool = False


def _job_details(job: dict) -> dict:
    details = {key: job[key] for key in ("stage", "percent", "warnings", "message") if job.get(key)}
    for key in ("tool", "files", "chapters", "zip", "needs_api"):
        if key in job:
            details[key] = job[key]
    return details


def _terminal(job: dict) -> bool:
    return bool(job.get("error") or job.get("result_path") or job.get("running") is False)


def _job_event(job: dict) -> dict:
    details = _job_details(job)
    if job.get("error"):
        return {**details, "message": "", "done": True, "error": job["error"]}
    if not _terminal(job):
        return {"message": "", "percent": 0, "done": False, **details}
    en = job.get("options", {}).get("language") == "en"
    if job.get("tool") == "hypotheses":
        message = "Hypothesis report ready" if en else "가설 보고서 제작 완료"
    else:
        message = "Handbook ready" if en else "사용설명서 제작 완료"
    return {**details, "message": message, "done": True, "percent": 100}


def _update_manifest(job: dict, manifest: dict):
    fields = ("id", "status", "error", "needs_api")
    chapters = [{k: ch[k] for k in fields if k in ch} for ch in manifest.get("chapters", [])]
    entry = manifest["files"][0]
    if entry.get("id") != job.get("tool", "handbook"):
        raise ValueError("report_failed")
    report = {k: entry[k] for k in (*fields, "filename") if k in entry}
    needs_api = manifest.get("needs_api") or any(
        item.get("needs_api") for item in [report, *chapters] if item["status"] == "failed"
    )
    previous = next((f for f in job.get("files", []) if f["status"] == "ready"), None)
    if previous and report["status"] != "ready":
        report = previous
    if entry["status"] == "ready":
        job.pop("saved_chapters", None)
    job.update(files=[report], chapters=chapters, warnings=list(manifest.get("warnings", [])), needs_api=needs_api)


def _launch_job(job_id: str, job: dict, session: dict, api_key: str, cache: dict):
    if "zip" in job:
        job["legacy_downloads"] = {f["id"]: f for f in job.pop("files", [])}
        job["legacy_downloads"]["zip"] = job.pop("zip")
    if job.get("chapters") and any(f["status"] == "ready" for f in job.get("files", [])):
        job["saved_chapters"] = job["chapters"]
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue(maxsize=1)
    job.update(queue=queue, running=True, error="", message="", stage="analyze_start", percent=0)
    _touch_job(job_id, job)

    def notify():
        event = _job_event(job)

        def deliver():
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(event)

        try:
            loop.call_soon_threadsafe(deliver)
        except RuntimeError:
            if not loop.is_closed():
                raise

    def checkpoint(save_cache=False):
        if save_cache:
            _write_state(_cache_path(job_id), cache)
        _touch_job(job_id, job)
        notify()

    def progress(message: str, percent: int):
        with _state_lock:
            stage = cache.get("stage") or ("report" if cache.get("analysis_complete") else "stage1")
            job.update(message=message, stage=stage, percent=percent)
            if "warnings" in cache:
                job["warnings"] = list(cache["warnings"])
            checkpoint(save_cache=True)

    def publish(manifest: dict):
        with _state_lock:
            _update_manifest(job, manifest)
            checkpoint()

    def run_analysis():
        try:
            if job.get("tool") == "hypotheses":
                from hypothesis_report import build_hypotheses as build_report
            else:
                from handbook import build_handbook as build_report

            output_dir = _RESULT_ROOT_DIR / job_id
            output_dir.mkdir(parents=True, exist_ok=True)
            with _analysis_client(job["api_provider"], api_key, job["model"], offline=not api_key) as client:
                notify_progress = report_progress(client, progress, job["options"].get("language"))
                manifest = build_report(
                    client, session["lab_paths"], session.get("ref_paths", []), job["options"],
                    output_dir, notify_progress, cache, publish,
                )
            with _state_lock:
                _update_manifest(job, manifest)
                job.update(stage="report", message="", percent=100)
                if manifest["files"][0]["status"] != "ready":
                    job["error"] = "report_failed"
                if cache.get("analysis_complete") is False:
                    job["needs_api"] = True
        except Exception as exc:
            with _state_lock:
                reason = failure_reason(exc)
                job.update(error=reason, message="", warnings=list(cache.get("warnings", job["warnings"])),
                           needs_api=not cache.get("analysis_complete") and reason != "pdf_unreadable")
        with _state_lock:
            job["running"] = False
            ready = any(f["status"] == "ready" for f in job.get("files", []))
            if not ready and not job.get("error"):
                job["error"] = "report_failed"
            if job.get("error"):
                _restore_saved_chapters(job)
            count = not job.get("counted") and ready
            if count:
                job["counted"] = True
            checkpoint(save_cache=True)
        if count:
            _increment_usage_count(job.get("tool", "handbook"))

    threading.Thread(target=run_analysis, daemon=True).start()
    return {"job_id": job_id}


@app.post("/api/analyze")
async def start_analysis(body: AnalyzeBody, _rl=Depends(rate_limit("analyze", 10))):
    return _start_report(body, "handbook")


@app.post("/api/hypotheses")
async def start_hypotheses(body: AnalyzeBody, _rl=Depends(rate_limit("hypotheses", 10))):
    return _start_report(body, "hypotheses")


def _start_report(body: AnalyzeBody, tool: Literal["handbook", "hypotheses"]):
    if not body.api_key.strip():
        raise HTTPException(400, "api_key_required")
    options = body.model_dump(include={
        "assigned_project", "professor_instructions", "lab_name", "major", "experience",
        "known_skills", "goal", "student_level", "language",
    })
    model = resolve_model(body.api_provider.lower(), body.model)
    last_id = "last_hypotheses_job_id" if tool == "hypotheses" else "last_job_id"
    with _state_lock:
        session = _get_session(body.session_id)
        if session is None:
            raise HTTPException(404, "session_expired")
        options.update(stage0_result=session.get("stage0_result", {}), web=True)
        previous_id = session.get(last_id, "")
        existing = _get_job(previous_id)
        if existing and existing.get("session_id") == body.session_id and existing.get("tool", "handbook") == tool:
            if (existing.get("options") == options and existing.get("model") == model
                    and existing.get("api_provider") == body.api_provider and not existing.get("error")):
                if "zip" in existing:
                    cache = _read_state(_cache_path(previous_id))
                    if cache is None:
                        raise HTTPException(409, "cache_missing")
                    key = "" if cache.get("analysis_complete") else body.api_key
                    return _launch_job(previous_id, existing, session, key, cache)
                _touch_job(previous_id, existing)
                return {"job_id": previous_id}
            if existing.get("running"):
                raise HTTPException(409, "already_running")
        job_id = str(uuid.uuid4())
        job = jobs[job_id] = {
            "session_id": body.session_id, "api_provider": body.api_provider, "model": model,
            "tool": tool, "options": options, "warnings": [], "needs_api": True,
        }
        session[last_id] = job_id
        _touch_session(body.session_id, session)
        return _launch_job(job_id, job, session, body.api_key, {})


@app.post("/api/job/{job_id}/retry")
async def retry_analysis(job_id: str, body: RetryBody, _rl=Depends(rate_limit("retry", 10))):
    with _state_lock:
        job = _verify_job_owner(job_id, body.session_id)
        if job.get("running"):
            raise HTTPException(409, "already_running")
        items = [*job.get("files", []), *job.get("chapters", []), job.get("zip", {})]
        retryable = job.get("needs_api") or job.get("error") or any(f.get("status") == "failed" for f in items)
        if "options" not in job or not retryable or job.get("error") == "pdf_unreadable":
            raise HTTPException(409, "nothing_to_retry")
        session = _get_session(body.session_id)
        if not session:
            raise HTTPException(404, "session_expired")
        cache = _read_state(_cache_path(job_id))
        if cache is None and job.get("files"):
            raise HTTPException(409, "cache_missing")
        needs_api = job.get("needs_api", False) or any(f.get("needs_api") for f in items)
        if needs_api and not body.api_key.strip():
            raise HTTPException(400, "api_key_required")
        if body.use_flash_lite:
            daily_limit = (job.get("error") == "quota_day"
                           or any(item.get("error") == "quota_day" for item in items)
                           or any(w.get("reason") == "quota_day" for w in job.get("warnings", [])))
            if not needs_api or job["api_provider"] != "gemini" or not daily_limit:
                raise HTTPException(409, "nothing_to_retry")
            job["model"] = "gemini-3.5-flash-lite"
        return _launch_job(job_id, job, session, body.api_key if needs_api else "", cache or {})


# ── Reviews ──────────────────────────────────────────────────

_reviews_lock = threading.Lock()
_reviews_cache: tuple[float, list[dict]] | None = None
_guestbook_lock = threading.Lock()
_guestbook_cache: tuple[float, list[dict]] | None = None
_POST_ID = re.compile(r"[0-9a-f]{32}")


def _cached_reviews() -> list[dict]:
    global _reviews_cache
    with _reviews_lock:
        if _reviews_cache is None or time.monotonic() >= _reviews_cache[0]:
            rows = [_public_review(row) for row in sheets.get_reviews()]
            _reviews_cache = time.monotonic() + 45, rows
        return _reviews_cache[1]


def _cached_guestbook() -> list[dict]:
    global _guestbook_cache
    with _guestbook_lock:
        if _guestbook_cache is None or time.monotonic() >= _guestbook_cache[0]:
            rows = [_public_post(row) for row in sheets.get_guestbook()]
            _guestbook_cache = time.monotonic() + 45, rows
        return _guestbook_cache[1]


def _write_review(operation, value):
    global _reviews_cache
    with _reviews_lock:
        operation(value)
        _reviews_cache = None


class ReviewBody(BaseModel):
    review_name: str = Field("", max_length=60)
    review_field: str = Field("", max_length=200)
    review_position: str = Field("", max_length=100)
    review_stars: int = 0
    review_comment: str = Field("", max_length=2000)


def _public_post(row: dict) -> dict:
    result = {key: row.get(key, "") for key in ("name", "comment")}
    if _POST_ID.fullmatch(str(row.get("id", ""))):
        result.update(id=row["id"], created=row.get("created", 0), updated=row.get("updated", 0),
                      editable=bool(row.get("edit_hash", row.get("editable", False))))
    return result


def _public_review(review: dict) -> dict:
    return {**_public_post(review), **{key: review.get(key, "") for key in (
        "field", "position", "stars", "provider", "model", "tool"
    )}}


def _require_review_admin(authorization: str | None):
    token = os.environ.get("REVIEW_ADMIN_TOKEN", "").strip()
    if not token:
        raise HTTPException(503, "review_admin_unavailable")
    if not authorization or not hmac.compare_digest(authorization.encode(), f"Bearer {token}".encode()):
        raise HTTPException(403, "forbidden")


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
        "tool":     sheets.review_tool(job.get("tool", "handbook" if "options" in job else "hypotheses")),
    }
    if not 0 <= review["stars"] <= 5:
        raise HTTPException(400, "별점은 0~5 사이로 입력해 주세요.")
    if not any(review[key] for key in ("name", "field", "position", "stars", "comment")):
        raise HTTPException(400, "리뷰 내용을 입력해 주세요.")
    try:
        await asyncio.to_thread(_write_review, sheets.append_review, review)
    except Exception as e:
        print(f"[sheets] append_review failed: {type(e).__name__}")
        raise HTTPException(503, "리뷰 저장을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.") from e
    return {"ok": True, "review": _public_review(review)}


@app.post("/api/review/{job_id}", dependencies=[Depends(rate_limit("review", 10))])
async def submit_review(job_id: str, body: ReviewBody, session: str | None = None):
    return await _save_review(body, _verify_job_owner(job_id, session))


@app.post("/api/review-direct", dependencies=[Depends(rate_limit("review_admin", 10))])
async def submit_review_direct(body: ReviewBody, authorization: Annotated[str | None, Header()] = None):
    """job_id 없이 리뷰 직접 등록 (수동 추가용)."""
    _require_review_admin(authorization)
    return await _save_review(body, {})


@app.delete("/api/review/{row_index}", dependencies=[Depends(rate_limit("review_admin", 10))])
async def delete_review(row_index: int, authorization: Annotated[str | None, Header()] = None):
    """Sheets 행 번호로 리뷰 삭제 (header=1, 첫 데이터=2)."""
    _require_review_admin(authorization)
    if row_index < 2:
        raise HTTPException(400, "invalid_review")
    try:
        await asyncio.to_thread(_write_review, sheets.delete_review, row_index)
    except Exception as e:
        raise HTTPException(503, "reviews_unavailable") from e
    return {"ok": True}


@app.get("/api/reviews", dependencies=[Depends(rate_limit("reviews", 60))])
async def get_reviews(summary: bool = False):
    try:
        reviews = await asyncio.to_thread(_cached_reviews)
        if summary:
            reviews = [{"tool": review["tool"], "stars": review["stars"]} for review in reviews]
        return {"reviews": reviews}
    except Exception as e:
        print(f"[sheets] get_reviews failed: {type(e).__name__}")
        raise HTTPException(503, "리뷰를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.") from e


class PostPassword(BaseModel, extra="forbid"):
    password: SecretStr = Field(max_length=128)


class GuestbookPost(PostPassword):
    name: str = Field("", max_length=60)
    comment: str = Field("", max_length=2000)


class ToolReview(GuestbookPost):
    password: SecretStr = Field(default=SecretStr(""), max_length=128)
    tool: Literal["handbook", "hypotheses", "surgery-trainer", "confocal-lab"]
    stars: int = Field(0, strict=True, ge=0, le=5)
    field: str = Field("", max_length=200)
    position: str = Field("", max_length=100)


async def _post_body(request: Request, schema: type[PostPassword]) -> PostPassword:
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "json_required")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > 32768:
            raise HTTPException(413, "post_too_large")
        data.extend(chunk)
    try:
        body = schema.model_validate_json(data)
    except ValidationError:
        raise HTTPException(422, "invalid_request") from None
    password = body.password.get_secret_value()
    if password or schema is not ToolReview or "post_id" in request.path_params:
        if len(password) < 8 or not password.strip():
            raise HTTPException(422, "invalid_password")
    return body


def _post_values(body: GuestbookPost) -> dict:
    values = body.model_dump(exclude={"password"})
    password = body.password.get_secret_value()
    for field, value in values.items():
        if isinstance(value, str):
            if _PRIVATE_VALUE.search(value) or (password and password in value):
                raise HTTPException(400, "private_content")
            values[field] = value.strip()
    if not values["comment"] and not values.get("stars"):
        raise HTTPException(422, "empty_post")
    return values


def _edit_hash(password: str, salt: bytes) -> str:
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=48 << 20, dklen=32)
    return "$".join(("scrypt-v1", salt.hex(), digest.hex()))


def _check_password(password: str, stored: str):
    match = re.fullmatch(r"scrypt-v1\$([a-f0-9]{32})\$[a-f0-9]{64}", stored or "")
    if not match or not hmac.compare_digest(_edit_hash(password, bytes.fromhex(match[1])), stored):
        raise HTTPException(403, "invalid_password")


def _write_post(kind: str, post_id: str | None, body: PostPassword):
    global _reviews_cache, _guestbook_cache
    review = kind == "reviews"
    values = _post_values(body) if isinstance(body, GuestbookPost) else None
    password = body.password.get_secret_value()
    with _reviews_lock if review else _guestbook_lock:
        if post_id is not None:
            row = sheets.get_post(kind, post_id)
            if not row or row.get("id") != post_id:
                raise HTTPException(404, "post_not_found")
            _check_password(password, row.get("edit_hash", ""))
            if review and values and values.pop("tool") != row.get("tool"):
                raise HTTPException(400, "tool_mismatch")
        if review:
            _reviews_cache = None
        else:
            _guestbook_cache = None
        if post_id is None:
            row = dict(values, id=uuid.uuid4().hex, created=time.time(), updated=0,
                       edit_hash=_edit_hash(password, os.urandom(16)) if password else "")
            if review:
                sheets.append_review(row)
            else:
                sheets.append_guestbook(row)
        elif values is None:
            if not sheets.delete_post(kind, post_id):
                raise HTTPException(404, "post_not_found")
            return {"ok": True}
        else:
            values["updated"] = time.time()
            if not sheets.update_post(kind, post_id, values):
                raise HTTPException(404, "post_not_found")
            row = {**row, **values}
        return {"ok": True, "post": _public_review(row) if review else _public_post(row)}


async def _post_request(request: Request, kind: str, post_id: str | None = None, *, delete=False):
    if post_id is not None:
        if not _POST_ID.fullmatch(post_id):
            raise HTTPException(404, "post_not_found")
        if not _rate_check(f"post_auth:{kind}:{post_id}", 6):
            raise HTTPException(429, "too_many_attempts", headers={"Retry-After": "60"})
    schema = PostPassword if delete else ToolReview if kind == "reviews" else GuestbookPost
    body = await _post_body(request, schema)
    try:
        return await asyncio.to_thread(_write_post, kind, post_id, body)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "posts_unavailable") from None


@app.get("/api/guestbook", dependencies=[Depends(rate_limit("guestbook", 60))])
async def get_guestbook():
    try:
        return {"entries": await asyncio.to_thread(_cached_guestbook)}
    except Exception:
        raise HTTPException(503, "posts_unavailable") from None


@app.post("/api/reviews", dependencies=[Depends(rate_limit("post_create", 5))])
async def create_review(request: Request):
    return await _post_request(request, "reviews")


@app.post("/api/guestbook", dependencies=[Depends(rate_limit("post_create", 5))])
async def create_guestbook_post(request: Request):
    return await _post_request(request, "guestbook")


@app.post("/api/{kind}/{post_id}/edit", dependencies=[Depends(rate_limit("post_auth", 8))])
async def edit_post(request: Request, kind: Literal["reviews", "guestbook"], post_id: str):
    return await _post_request(request, kind, post_id)


@app.post("/api/{kind}/{post_id}/delete", dependencies=[Depends(rate_limit("post_auth", 8))])
async def remove_post(request: Request, kind: Literal["reviews", "guestbook"], post_id: str):
    return await _post_request(request, kind, post_id, delete=True)


# ── Failure feedback ─────────────────────────────────────────

class FailureFeedbackBody(BaseModel):
    job_id: str = Field("", max_length=100)
    provider: str = Field("", max_length=100)
    model: str = Field("", max_length=200)
    paper_count: int = 0
    stage: str = Field("", max_length=500)
    error: str = Field("", max_length=4000)
    user_comment: str = Field("", max_length=2000)
    contact: str = Field("", max_length=200)


_FAILURE_STAGE_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("preflight", ("preflight", "api key", "api 키", "사전 점검")),
    ("upload", ("upload", "업로드", "50mb", "500mb")),
    ("stage0", ("stage 0", "stage0", "quick scan", "프로젝트", "title", "abstract", "제목", "초록")),
    ("stage1", ("stage 1", "stage1", "논문 심층 분석")),
    ("stage2b", ("stage 2b", "stage2b", "checklist", "background", "체크리스트", "배경지식")),
    ("stage2c", ("stage 2c", "stage2c", "starter task", "워밍업")),
    ("auto_download", ("auto download", "auto-download", "자동 다운로드")),
    ("download", ("download", "다운로드", "session expired", "세션이 만료")),
    ("progress_stream", ("progress_stream", "eventsource", "server connection lost", "연결이 끊겼")),
    ("analyze_start", ("analyze_start", "starting analysis", "분석 시작")),
    ("report", ("word 리포트 생성", "word 사용설명서", "report_failed", "render_failed", "zip_failed")),
    ("analyze", ("stage 2", "stage2", "hypothesis", "json", "parse", "가설", "리포트 생성", "synthesis")),
]

def _canonicalize_failure_stage(stage: str, error: str = "", user_comment: str = "") -> str:
    direct = (stage or "").strip().lower().replace("-", "_").replace(" ", "_")
    allowed = {name for name, _ in _FAILURE_STAGE_RULES} | {
        "paper", "overview", "concepts", "foundations", "methods", "practice", "zip", "hypotheses",
    }
    if direct in allowed:
        return direct

    haystack = " ".join([stage or "", error or "", user_comment or ""]).strip().lower()
    for canonical, needles in _FAILURE_STAGE_RULES:
        if any(needle in haystack for needle in needles):
            return canonical

    sanitized = re.sub(r"[^a-z0-9_]+", "_", direct).strip("_")
    return sanitized[:50] or "unknown"


_PRIVATE_VALUE = re.compile(
    r"(?i)\b(?:api[_ -]?key|session(?:_id)?|authorization|key)\s*[=:]\s*(?:bearer\s+)?[^\s&]+"
    r"|\b(?:sk-|AIza)[\w-]{12,}"
)


def _redact_diagnostics(text: str) -> str:
    text = _PRIVATE_VALUE.sub("[redacted]", text)
    return re.sub(r"[\w.+-]+@[\w.-]+\.\w+", "[redacted]", text)


def _annotate_failure_error(error: str) -> str:
    raw = _redact_diagnostics(" ".join((error or "").split()))
    if not raw:
        return ""
    if raw.startswith("[sig:"):
        return raw[:2000]

    signature = failure_signature(raw)
    if signature != "unknown":
        return f"[sig:{signature}] {raw}"[:2000]
    return raw[:2000]


@app.post("/api/failure-feedback", dependencies=[Depends(rate_limit("failure", 30))])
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
        "provider":     _redact_diagnostics(provider),
        "model":        _redact_diagnostics(model),
        "paper_count":  body.paper_count,
        "stage":        _canonicalize_failure_stage(body.stage, error, body.user_comment),
        "error":        _annotate_failure_error(error),
        "user_comment": _redact_diagnostics(body.user_comment.strip())[:2000],
        "contact":      "" if _PRIVATE_VALUE.search(body.contact) else body.contact.strip()[:200],
    }
    try:
        await asyncio.to_thread(sheets.append_failure, entry)
    except Exception as e:
        print(f"[sheets] append_failure failed: {type(e).__name__}")
        raise HTTPException(503, "feedback_unavailable") from e
    return {"ok": True}


# ── SSE progress stream ───────────────────────────────────────

def _verify_job_owner(job_id: str, session_id: str | None) -> dict:
    with _state_lock:
        job = _get_job(job_id)
        if not session_id or not job or job.get("session_id") != session_id:
            raise HTTPException(404, "Job not found")
        _touch_job(job_id, job)
        return job


@app.get("/api/progress/{job_id}", dependencies=[Depends(rate_limit("progress", 60))])
async def progress_stream(job_id: str, session: str | None = None):
    job = _verify_job_owner(job_id, session)
    queue = job["queue"]

    async def generate():
        while True:
            if _terminal(job):
                data = _job_event(job)
            else:
                try:
                    data = await asyncio.wait_for(queue.get(), timeout=15.0)
                except asyncio.TimeoutError:
                    if _terminal(job):
                        continue
                    data = _job_event(job)
            yield f"data: {json.dumps(data, ensure_ascii=False)}\n\n"
            if data.get("done"):
                return

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@app.get("/api/job/{job_id}/status", dependencies=[Depends(rate_limit("job_status", 180))])
async def job_status(job_id: str, session: str | None = None):
    job = _verify_job_owner(job_id, session)
    with _state_lock:
        if job.get("error"):
            return {"status": "error", "error": job["error"], **_job_details(job)}
        if job.get("result_path"):
            return {"status": "done", "filename": job.get("filename", "Research_Starter_Kit.docx"),
                    **_job_details(job)}
        return {"status": "done" if _terminal(job) else "running", **_job_details(job)}


@app.get("/api/download/{job_id}", dependencies=[Depends(rate_limit("download", 60))])
async def download(job_id: str, session: str | None = None, file: str | None = None):
    job = _verify_job_owner(job_id, session)
    media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    if "options" in job:
        tool = job.get("tool", "handbook")
        if file is None:
            file = "00" if "zip" in job else tool
        if tool == "handbook" and file == "zip":
            item = job.get("zip", {})
            media_type = "application/zip"
        elif file == tool or (tool == "handbook" and file in ("00", "01", "02", "03", "04")):
            item = next((f for f in job.get("files", []) if f["id"] == file), {})
        else:
            raise HTTPException(404, "report_missing")
        if not item:
            item = job.get("legacy_downloads", {}).get(file, {})
        if item.get("status") != "ready":
            raise HTTPException(404, "report_missing")
        path = _output_file(job_id, item, ".zip" if file == "zip" else ".docx")
        filename = item["filename"]
    else:
        path = job.get("result_path") if file is None else None
        filename = job.get("filename", "Research_Starter_Kit.docx")
    if not path or not os.path.isfile(path):
        raise HTTPException(404, "report_missing")
    return FileResponse(path, media_type=media_type, filename=filename,
                        headers={"Cache-Control": "private, no-store"})


# ── Widget (계단 + 버튼) ──────────────────────────────────────

from datetime import datetime, timezone

_widget_lock = threading.Lock()
_widget_cache: dict | None = None
_pending_reports = {"handbook": 0, "hypotheses": 0}


def _widget_state(*, report_tool: str | None = None, stairs: int | None = None,
                  increment: Literal["button_count", "view_count"] | None = None) -> dict:
    global _widget_cache
    with _widget_lock:
        if report_tool:
            _pending_reports[report_tool] += 1
        if _widget_cache is None:
            try:
                _widget_cache = sheets.get_widget()
            except Exception as e:
                print(f"[sheets] get_widget failed: {type(e).__name__}")
                raise HTTPException(503, "위젯을 불러올 수 없습니다.") from e

        state = _widget_cache
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        if state["last_updated"] != today:
            state.update(button_count=0, view_count=0, last_updated=today)
        if stairs is not None:
            state["stairs"] = stairs
        if increment:
            state[increment] += 1
        counts = {tool: state["usage_counts"][tool] + n for tool, n in _pending_reports.items()}
        if increment or stairs is not None or any(_pending_reports.values()):
            try:
                counts = sheets.save_widget(
                    today, state["stairs"], state["button_count"], counts, state["view_count"]
                )
            except Exception as e:
                print(f"[sheets] save_widget failed: {type(e).__name__}")
            else:
                state["usage_counts"] = counts
                for tool in _pending_reports:
                    _pending_reports[tool] = 0
        return {**state, "usage_counts": counts, "usage_count": sum(counts.values())}


@app.get("/api/widget", dependencies=[Depends(rate_limit("widget", 90))])
def get_widget():
    return _widget_state()


class StairsBody(BaseModel):
    count: int
    secret: str = ""


@app.post("/api/widget/stairs", dependencies=[Depends(rate_limit("stairs", 10))])
def update_stairs(body: StairsBody):
    expected = os.environ.get("WIDGET_SECRET")
    if not expected:
        # Never allow a default — if the server hasn't set WIDGET_SECRET,
        # reject the write instead of falling back to a guessable string.
        raise HTTPException(503, "위젯 설정이 초기화되지 않았습니다.")
    if not hmac.compare_digest(body.secret.encode(), expected.encode()):
        raise HTTPException(403, "비밀번호가 틀렸습니다.")
    return _widget_state(stairs=body.count)


@app.post("/api/widget/button", dependencies=[Depends(rate_limit("button", 20))])
def press_button():
    return {"button_count": _widget_state(increment="button_count")["button_count"]}


@app.post("/api/widget/view", dependencies=[Depends(rate_limit("view", 40))])
def record_view():
    return _widget_state(increment="view_count")


def _increment_usage_count(tool: str):
    try:
        _widget_state(report_tool=tool)
    except HTTPException:
        pass


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000, reload=False)
