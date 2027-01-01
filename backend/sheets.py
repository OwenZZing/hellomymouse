"""Google Sheets helper for persistent reviews & widget data."""
from __future__ import annotations
import hashlib
import json
import os
import re
import gspread
from google.oauth2.service_account import Credentials
from gspread.utils import rowcol_to_a1

_SCOPES = ["https://www.googleapis.com/auth/spreadsheets"]
_SPREADSHEET_ID = "16CnsaRjxfECbpE4mnoPdpGMydpbtSDEb5NltslfBO5s"

_gc: gspread.Client | None = None

_REVIEW_FIELDS = ["name", "field", "position", "stars", "comment", "provider", "model", "created"]
_REVIEW_HEADERS = [*_REVIEW_FIELDS, "tool"]
_POST_HEADERS = [*_REVIEW_HEADERS, "id", "edit_hash", "updated"]
_GUESTBOOK_HEADERS = ["id", "name", "comment", "created", "updated", "edit_hash"]
_POST_ID = re.compile(r"[0-9a-f]{32}")
_BOARD_TABS = {"reviews": "Reviews", "guestbook": "Guestbook"}
_EDIT_FIELDS = {"reviews": {"name", "field", "position", "stars", "comment", "updated"},
                "guestbook": {"name", "comment", "updated"}}
_WIDGET_HEADERS = ["date", "stairs", "button_count", "hypotheses_count", "view_count", "handbook_count"]
_FAILURE_HEADERS = [
    "created", "provider", "model", "paper_count", "stage",
    "error", "user_comment", "contact",
]
_TAB_HEADERS = {
    "Reviews": _REVIEW_HEADERS,
    "Guestbook": _GUESTBOOK_HEADERS,
    "Stairs": _WIDGET_HEADERS,
    "Failures": _FAILURE_HEADERS,
}


def _client() -> gspread.Client:
    global _gc
    if _gc is None:
        raw = os.environ.get("GOOGLE_CREDENTIALS", "")
        if not raw:
            raise RuntimeError("GOOGLE_CREDENTIALS env var not set")
        # Railway may insert real newlines — collapse all whitespace
        raw = " ".join(raw.split())
        creds_dict = json.loads(raw)
        creds = Credentials.from_service_account_info(creds_dict, scopes=_SCOPES)
        _gc = gspread.authorize(creds)
    return _gc


def _sheet(tab: str) -> gspread.Worksheet:
    spreadsheet = _client().open_by_key(_SPREADSHEET_ID)
    try:
        ws = spreadsheet.worksheet(tab)
    except gspread.WorksheetNotFound:
        header_count = len(_TAB_HEADERS.get(tab, [])) or 8
        ws = spreadsheet.add_worksheet(title=tab, rows=1000, cols=max(header_count, 8))
    headers = _TAB_HEADERS.get(tab)
    if headers and not ws.row_values(1):
        ws.append_row(headers)
    return ws


# ── Reviews ──────────────────────────────────────────────────


def review_tool(value: object) -> str:
    return value if isinstance(value, str) and value in ("handbook", "surgery-trainer", "confocal-lab") else "hypotheses"


def _append_post(kind: str, entry: dict, columns: list[str]):
    if "id" in columns and not _POST_ID.fullmatch(entry.get("id") or ""):
        raise ValueError("invalid_post_id")
    ws = _sheet(_BOARD_TABS[kind])
    headers = list(ws.row_values(1))
    if len(set(headers)) != len(headers):
        raise ValueError("duplicate_post_column")
    missing = [key for key in columns if key not in headers]
    if missing and len(headers) + len(missing) > ws.col_count:
        ws.add_cols(len(headers) + len(missing) - ws.col_count)
    for key in missing:
        headers.append(key)
        ws.update_cell(1, len(headers), key)
    row = [entry.get(key, "") if key in columns else "" for key in headers]
    if "id" in columns:
        ws.append_row(row, value_input_option="RAW")
    else:
        ws.append_row(row)


def append_review(review: dict):
    values = {**review, "tool": review_tool(review.get("tool"))}
    _append_post("reviews", values, _POST_HEADERS if "id" in review else _REVIEW_HEADERS)


def append_guestbook(entry: dict):
    _append_post("guestbook", entry, _GUESTBOOK_HEADERS)


def _post_metadata(row: dict) -> dict:
    post_id = row.get("id")
    if not isinstance(post_id, str) or not _POST_ID.fullmatch(post_id):
        return {}
    return {"id": post_id, "updated": row.get("updated") or 0, "editable": bool(row.get("edit_hash"))}


def get_reviews() -> list[dict]:
    ws = _sheet("Reviews")
    reviews = []
    for row in ws.get_all_records(numericise_ignore=["all"], value_render_option="UNFORMATTED_VALUE"):
        review = {key: row.get(key, "") for key in _REVIEW_FIELDS}
        if not any(review.values()):
            continue
        stars = review["stars"]
        review["stars"] = int(stars) if stars in range(6) or stars in ("0", "1", "2", "3", "4", "5") else 0
        review["tool"] = review_tool(row.get("tool"))
        review.update(_post_metadata(row))
        reviews.append(review)
    return reviews


def get_guestbook() -> list[dict]:
    ws = _sheet("Guestbook")
    result = []
    for row in ws.get_all_records(numericise_ignore=["all"], value_render_option="UNFORMATTED_VALUE"):
        metadata = _post_metadata(row)
        if metadata and row.get("comment"):
            result.append({**metadata, "name": row.get("name", ""), "comment": row["comment"],
                           "created": row.get("created", "")})
    return result


def _find_post(kind: str, post_id: str):
    if not _POST_ID.fullmatch(post_id):
        return None
    ws = _sheet(_BOARD_TABS[kind])
    rows = ws.get_all_values(value_render_option="UNFORMATTED_VALUE")
    if not rows or "id" not in rows[0] or len(set(rows[0])) != len(rows[0]):
        return None
    headers = rows[0]
    column = headers.index("id")
    matches = [(index, row) for index, row in enumerate(rows[1:], 2)
               if column < len(row) and row[column] == post_id]
    if len(matches) != 1:
        return None
    index, row = matches[0]
    return ws, index, headers, dict(zip(headers, row))


def get_post(kind: str, post_id: str) -> dict | None:
    match = _find_post(kind, post_id)
    return match[3] if match else None


def update_post(kind: str, post_id: str, changes: dict) -> bool:
    if not changes or not changes.keys() <= _EDIT_FIELDS[kind]:
        return False
    match = _find_post(kind, post_id)
    if not match:
        return False
    ws, index, headers, _ = match
    if not changes.keys() <= set(headers):
        return False
    ws.batch_update([{"range": rowcol_to_a1(index, headers.index(key) + 1), "values": [[value]]}
                     for key, value in changes.items()], raw=True)
    return True


def delete_post(kind: str, post_id: str) -> bool:
    match = _find_post(kind, post_id)
    if not match:
        return False
    ws, index, _, _ = match
    ws.delete_rows(index)
    return True


def delete_review(row_index: int):
    """Delete a review row (1-based, header=1 so first data row=2)."""
    ws = _sheet("Reviews")
    ws.delete_rows(row_index)


# ── Widget (Stairs) ──────────────────────────────────────────


def save_widget(date: str, stairs: int, button_count: int,
                usage_counts: dict[str, int], view_count: int) -> dict[str, int]:
    ws = _sheet("Stairs")
    rows = ws.get_all_values()
    counts = _report_counts(rows)
    for tool in counts:
        counts[tool] = max(counts[tool], usage_counts[tool])
    values = [stairs, button_count, counts["hypotheses"], view_count, counts["handbook"]]
    for i, row in enumerate(rows[1:], start=2):
        if row and row[0] == date:
            ws.update(range_name=f"B{i}:F{i}", values=[values])
            break
    else:
        ws.append_row([date, *values])
    return counts


def _max_col_value(rows: list[list[str]], col_index: int) -> int:
    """Return the max int value found in col_index (0-based) across data rows."""
    best = 0
    for r in rows[1:]:
        if len(r) > col_index and r[col_index]:
            try:
                best = max(best, int(r[col_index]))
            except ValueError:
                pass
    return best


def _report_counts(rows: list[list[str]]) -> dict[str, int]:
    # D contains the historical cumulative total, now assigned to Hypothesis Maker.
    return {"hypotheses": _max_col_value(rows, 3), "handbook": _max_col_value(rows, 5)}


# ── Failures (analyzer failure feedback) ─────────────────────


_CONTACT_TTL = 30 * 86400


def _expiring_contact(contact: str, expires: int) -> str:
    digest = hashlib.sha256(f"{expires}:{contact}".encode()).hexdigest()[:16]
    return f"{contact} [hmm-exp:{expires}:{digest}]"


def append_failure(entry: dict):
    """Append a failure feedback entry. Auto-creates header row if missing."""
    ws = _sheet("Failures")
    headers = ws.row_values(1)
    if entry.get("contact"):
        if headers.count("contact") != 1:
            raise ValueError("invalid_contact_column")
        contact = " ".join(entry["contact"].split())
        entry = {**entry, "contact": _expiring_contact(contact, int(entry["created"]) + _CONTACT_TTL)}
    if not all(h in headers for h in _FAILURE_HEADERS):
        if entry.get("contact") and headers.index("contact") != _FAILURE_HEADERS.index("contact"):
            raise ValueError("invalid_contact_column")
        headers = _FAILURE_HEADERS
    ws.append_row([entry.get(h, "") for h in headers])


def clear_expired_contacts(now: float):
    ws = _sheet("Failures")
    headers = ws.row_values(1)
    if headers.count("contact") != 1:
        return
    column = headers.index("contact")
    requests = []
    for index, cell in enumerate(ws.col_values(column + 1)[1:], 1):
        match = re.fullmatch(r"(.+) \[hmm-exp:([0-9]{10}):[0-9a-f]{16}\]", str(cell))
        if not match:
            continue
        expires = int(match[2])
        if expires > now or _expiring_contact(match[1], expires) != cell:
            continue
        requests.append({"findReplace": {
            "range": {"sheetId": ws.id, "startRowIndex": index, "endRowIndex": index + 1,
                      "startColumnIndex": column, "endColumnIndex": column + 1},
            "find": cell, "replacement": "", "matchEntireCell": True,
            "matchCase": True, "includeFormulas": False, "searchByRegex": False,
        }})
    if requests and ws.row_values(1) == headers:
        ws.spreadsheet.batch_update({"requests": requests})


def get_widget() -> dict:
    from datetime import datetime, timezone
    ws = _sheet("Stairs")
    rows = ws.get_all_values()
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    counts = _report_counts(rows)
    if len(rows) <= 1:
        return {"stairs": 0, "button_count": 0, "last_updated": "",
                "usage_counts": counts, "view_count": 0}
    last = rows[-1]
    last_date = last[0]
    # button_count, view_count: 오늘 row가 있으면 오늘 값, 없으면 0 (하루 단위 리셋)
    if last_date == today:
        today_button = int(last[2]) if len(last) > 2 and last[2] else 0
        today_views = int(last[4]) if len(last) > 4 and last[4] else 0
    else:
        today_button = 0
        today_views = 0
    return {
        "stairs": int(last[1]) if last[1] else 0,
        "button_count": today_button,
        "last_updated": last_date,
        "usage_counts": counts,
        "view_count": today_views,
    }
