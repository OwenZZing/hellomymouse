import hashlib
import math
import threading
import time
from collections import deque

if __package__:
    from .provider_errors import MinuteQuotaError, check_gemini_quota
else:
    from provider_errors import MinuteQuotaError, check_gemini_quota


_REPORT_RPM = {"gemini-3.5-flash-lite": 15, "gemini-helium": 5}
_requests = {}
_lock = threading.Lock()


def _pause(seconds, notify):
    notify(seconds)
    time.sleep(seconds)
    notify(0)


def _reserve(key, model, notify):
    limit = _REPORT_RPM.get(model)
    if not limit:
        return
    bucket = (hashlib.sha256(key.encode()).digest(), model)
    while True:
        with _lock:
            now = time.monotonic()
            for old in [k for k, times in _requests.items() if times[-1] <= now - 61]:
                del _requests[old]
            times = _requests.setdefault(bucket, deque())
            while times and times[0] <= now - 61:
                times.popleft()
            if not notify or len(times) < limit:
                times.append(now)
                return
            delay = math.ceil(times[0] + 61 - now)
        _pause(delay, notify)


def request(key, model, send, notify=None):
    for attempt in range(2):
        _reserve(key, model, notify)
        try:
            return send()
        except Exception as error:
            try:
                check_gemini_quota(error)
            except MinuteQuotaError as limit:
                if not notify or attempt:
                    raise
                _pause(limit.delay, notify)
                continue
            raise


def report_progress(client, progress, language):
    if getattr(client, "provider", None) != "gemini":
        return progress
    current = ("", 0)

    def update(message, percent):
        nonlocal current
        current = (message, percent)
        progress(message, percent)

    def waiting(seconds):
        if not seconds:
            progress(*current)
            return
        text = (f"Waiting for the Gemini rate limit. Resuming automatically in {seconds} seconds."
                if language == "en" else f"Gemini 분당 한도에 맞춰 {seconds}초 후 자동으로 이어갑니다.")
        progress(text, current[1])

    client.on_rate_wait = waiting
    return update
