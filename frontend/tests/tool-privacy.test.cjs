const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const shared = "../.next/cache/handbook-tests/tools/hypothesis-maker";
const { default: Kit, TOOL_CONFIG, navigationGuard, submitIssue } = require(shared + "/_HypothesisMaker.js");
const { UploadPrivacy, ReviewRating } = require(shared + "/ToolGuide.js");
const Privacy = require("../.next/cache/handbook-tests/Privacy.js").default;
const { saveRecovery, readRecovery, removeRecovery, deleteSession, recoveryEnabled, setRecoveryEnabled } =
  require(shared + "/toolSession.js");

const render = (component, props) => renderToStaticMarkup(createElement(component, props));

for (const locale of ["ko", "en"]) {
  const ko = locale === "ko";
  test(locale + " samples, API key guidance and privacy are available before first use", () => {
    const privacy = ko ? "/privacy" : "/en/privacy";
    for (const tool of ["handbook", "hypotheses"]) {
      const intro = render(Kit, { locale, tool });
      const sample = intro.indexOf('href="/samples/' + tool + '-' + locale + '.docx"');
      assert.ok(sample > 0 && sample < intro.indexOf('id="api-key"'));
      assert.ok(intro.slice(sample, intro.indexOf("</a>", sample)).includes(ko ? "무료 예시" : "Free sample"));
      assert.ok(intro.includes('href="' + privacy + '"'));
      assert.ok(intro.includes(ko ? "이 기기에 복구 정보 저장" : "Save recovery information on this device"));
      assert.ok(intro.includes(ko ? "분석 전 자료는 6시간" : "6 hours of inactivity before analysis"));
      assert.ok(intro.includes(ko ? "보고서 작업과 결과는 24시간" : "24 hours for report jobs and results"));
      assert.equal((intro.match(/name="provider"/g) || []).length, 4);
      assert.ok(intro.includes('aria-describedby="api-key-note"'));
    }
    const upload = render(UploadPrivacy, { locale });
    assert.ok(upload.includes('href="' + privacy + '"'));
    for (const term of ko ? ["6시간", "24시간", "자동 기록", "AI 제공사", "공개"] :
        ["6 hours", "24 hours", "automatically record", "AI provider", "public"]) {
      assert.ok(upload.includes(term));
    }
  });

  test(locale + " privacy notice covers public posts and the edit password policy", () => {
    const notice = render(Privacy, { locale });
    for (const phrase of ko
      ? ["사용 후기와 방명록", "전체 공개", "API 키나 보고서 없이", "후기에서는 선택 사항", "방명록에서는 필수", "해시값", "복구할 수 없습니다", "삭제를 요청"]
      : ["Reviews and guestbook", "All posts are public", "without an API key or a report", "optional for reviews", "required for the guestbook", "only a hash", "can’t recover", "request removal"]) {
      assert.ok(notice.includes(phrase), phrase);
    }
  });

  test(locale + " rating is a named native radio group with a clear action", () => {
    const title = ko ? "별점" : "Stars";
    const rating = render(ReviewRating, { locale, title, value: 3, onChange: assert.fail });
    assert.ok(rating.includes(title));
    assert.equal((rating.match(/type="radio"/g) || []).length, 5);
    assert.equal((rating.match(/checked=/g) || []).length, 1);
    assert.ok(rating.includes(ko ? "5점 만점에 3점" : "3 out of 5 stars"));
    assert.ok(rating.includes(ko ? "선택 취소" : "Clear rating"));
  });
}

test("recovery opt-out protects both app navigation and full unload only with unsaved work", t => {
  const browser = mockStorage(t);
  assert.equal(navigationGuard(true, true, "ko"), undefined);
  assert.equal(navigationGuard(false, false, "en"), undefined);
  for (const locale of ["ko", "en"]) {
    const guard = navigationGuard(false, true, locale);
    const event = () => ({ preventDefault: t.mock.fn() });
    const reload = event();
    guard.beforeUnload(reload);
    assert.equal(reload.preventDefault.mock.callCount(), 1);
    assert.equal(reload.returnValue, true);
    const cancel = event();
    browser.confirm = message => {
      assert.ok(message.includes(locale === "ko" ? "이동할까요" : "Leave anyway"));
      return false;
    };
    guard.onNavigate(cancel);
    assert.equal(cancel.preventDefault.mock.callCount(), 1);
    browser.confirm = () => true;
    const leave = event();
    guard.onNavigate(leave);
    guard.beforeUnload(leave);
    assert.equal(leave.preventDefault.mock.callCount(), 0);
  }
});

test("a failed issue report can be retried with the same message until acknowledged", async t => {
  const report = { job_id: "job", provider: "openai", paper_count: 1, model: "test",
    stage: "download", error: "report_missing", user_comment: "try again", contact: "" };
  const sender = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 503 }));
  assert.equal(await submitIssue(report), "failed");
  sender.mock.mockImplementation(async () => { throw new Error("offline"); });
  assert.equal(await submitIssue(report), "failed");
  sender.mock.mockImplementation(async () => Response.json({ ok: false }));
  assert.equal(await submitIssue(report), "failed");
  sender.mock.mockImplementation(async () => Response.json({ ok: true }));
  assert.equal(await submitIssue(report), "sent");
  assert.equal(sender.mock.callCount(), 4);
  for (const { arguments: [url, options] } of sender.mock.calls) {
    assert.match(url, /\/api\/failure-feedback$/);
    assert.deepEqual(JSON.parse(options.body), report);
  }
});

function mockStorage(t) {
  function area() {
    const values = new Map();
    return {
      setItem: (key, value) => values.set(key, value),
      getItem: key => values.get(key) ?? null,
      removeItem: key => values.delete(key),
    };
  }
  const previous = globalThis.window;
  globalThis.window = { localStorage: area(), sessionStorage: area() };
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  return globalThis.window;
}

const { flowKey, pendingKey } = TOOL_CONFIG.handbook;
const draft = () => ({
  sessionId: "owner", createdAt: Date.now(), step: "configure", model: "test-model",
  projects: [{ name: "private project" }], profile: { major: "private field" },
  assignedProject: "private project", profInstructions: "private notes", apiKey: "do-not-persist",
});

test("legacy draft moves to this tab, then drops on completion without storing an API key", t => {
  const { localStorage, sessionStorage } = mockStorage(t);
  const flow = draft();
  localStorage.setItem(flowKey, JSON.stringify(flow));
  const restored = readRecovery(flowKey);
  assert.deepEqual(restored.projects, flow.projects);
  assert.equal(restored.apiKey, undefined);
  assert.doesNotMatch(localStorage.getItem(flowKey), /private|do-not-persist/);
  assert.doesNotMatch(sessionStorage.getItem(flowKey), /do-not-persist/);
  assert.deepEqual(readRecovery(flowKey).profile, flow.profile);
  saveRecovery(flowKey, { ...flow, step: "done", jobId: "job" });
  assert.equal(sessionStorage.getItem(flowKey), null);
  assert.equal(readRecovery(flowKey).jobId, "job");
});

test("opting out clears both stores, blocks further saves and leaves the other tool alone", t => {
  const { localStorage, sessionStorage } = mockStorage(t);
  const otherKey = TOOL_CONFIG.hypotheses.flowKey;
  saveRecovery(flowKey, draft());
  saveRecovery(otherKey, draft());
  saveRecovery(pendingKey, { sessionId: "owner", jobId: "job", createdAt: Date.now() }, flowKey);
  assert.equal(setRecoveryEnabled(flowKey, pendingKey, false), true);
  assert.equal(recoveryEnabled(flowKey), false);
  saveRecovery(flowKey, draft());
  saveRecovery(pendingKey, { sessionId: "owner", jobId: "job", createdAt: Date.now() }, flowKey);
  for (const store of [localStorage, sessionStorage]) {
    assert.equal(store.getItem(flowKey), null);
    assert.equal(store.getItem(pendingKey), null);
    assert.ok(store.getItem(otherKey));
  }
  assert.equal(setRecoveryEnabled(flowKey, pendingKey, true), true);
  assert.ok(saveRecovery(flowKey, draft()));
  removeRecovery(flowKey, "unrelated");
  assert.equal(readRecovery(flowKey).sessionId, "owner");
  removeRecovery(flowKey, "owner");
  assert.equal(readRecovery(flowKey), null);
});

test("a session expires in both stores on the first read after 24 hours", t => {
  const { localStorage, sessionStorage } = mockStorage(t);
  saveRecovery(flowKey, { ...draft(), createdAt: Date.now() - 24 * 3600 * 1000 });
  assert.equal(readRecovery(flowKey), null);
  assert.equal(localStorage.getItem(flowKey), null);
  assert.equal(sessionStorage.getItem(flowKey), null);
});

test("deletion sends only the current session and distinguishes busy, offline and confirmed responses", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  assert.equal(await deleteSession("", ""), "deleted");
  assert.equal(request.mock.callCount(), 0);
  assert.equal(await deleteSession("", "this-session"), "deleted");
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url, "/api/session/delete");
  assert.equal(options.method, "POST");
  assert.deepEqual(JSON.parse(options.body), { session_id: "this-session" });
  request.mock.mockImplementation(async () => Response.json({}, { status: 409 }));
  assert.equal(await deleteSession("", "this-session"), "busy");
  request.mock.mockImplementation(async () => Response.json({ ok: false }));
  assert.equal(await deleteSession("", "this-session"), "failed");
  request.mock.mockImplementation(async () => { throw new Error("offline"); });
  assert.equal(await deleteSession("", "this-session"), "failed");
});
