import json


_RULES = (
    ("invalid_api_key", ("api key not valid", "invalid api key", "authentication", "api 키가 올바르지", "api 키가 유효하지", "invalid_api_key")),
    ("quota_minute", ("분당 할당량", "requestsperminute", "requests per minute", "quota exceeded per minute")),
    ("quota_day", ("일일 할당량", "requestsperday", "requests per day", "quota exceeded per day", "free-models-per-day", "daily limit")),
    ("credit_exhausted", ("insufficient_quota", "credit_balance_exhausted", "credit balance", "add 10 credits")),
    ("quota_exhausted", ("quota exceeded", "resource_exhausted", "할당량", "spend_limit_exceeded")),
    ("context_length", ("context_length_exceeded", "context length", "too many tokens", "input token count", "prompt is too long")),
    ("sheets_rate_limit", ("sheets api", "read requests", "spreadsheets", "sheets error")),
    ("rate_limit", ("rate limit", "too many requests", "429", "요청이 너무 많습니다")),
    ("provider_timeout", ("timed out", "timeout", "deadline_exceeded", "시간 초과")),
    ("model_unavailable", ("model is no longer available", "model models/", "model_not_found", "model not found", "model is unavailable", "model does not exist", "model that does not exist")),
    ("service_overloaded", ("503", "unavailable", "overloaded", "high demand", "과부하", "응답하지 않습니다")),
    ("connection_lost", ("서버 연결이 끊겼", "server connection lost", "connection error", "connection reset", "failed to fetch")),
    ("gemini_safety_block", ("safety", "recitation", "차단", "안전 필터")),
    ("json_parse_failure", ("json", "parse", "truncated")),
    ("download_session_expired", ("session expired", "세션이 만료")),
    ("file_too_large", ("50mb", "파일이 너무 큽니다")),
    ("total_upload_too_large", ("500mb", "전체 파일 크기")),
    ("pdf_unreadable", ("읽을 수 있는 pdf", "bad pdf", "cannot open broken document", "password required")),
    ("provider_error", ("api 오류", "api error")),
)
_CODES = {code for code, _ in _RULES} | {
    "job_interrupted", "report_missing", "job_missing", "report_failed",
    "server_error", "session_expired", "unknown",
    "render_failed", "analysis_failed", "zip_failed", "partial_excerpt", "unreadable_pages", "partial_methods",
}


def failure_reason(error: Exception | str) -> str:
    if isinstance(error, json.JSONDecodeError):
        return "json_parse_failure"
    if isinstance(error, TimeoutError):
        return "provider_timeout"
    message = str(error).strip().lower()
    if message in _CODES:
        return message
    for code, needles in _RULES:
        if any(needle in message for needle in needles):
            return code
    return "unknown"


def failure_signature(error: str) -> str:
    reason = failure_reason(error)
    if reason in {"quota_minute", "quota_day", "credit_exhausted"}:
        return "quota_exhausted"
    return reason
