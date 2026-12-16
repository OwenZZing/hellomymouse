const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const compiled = "../.next/cache/handbook-tests";
const shared = compiled + "/tools/hypothesis-maker";
const { default: StarterKit, matchesTool, TOOL_CONFIG } = require(shared + "/_HypothesisMaker.js");
const { default: Files, downloadParams, retryPlan } = require(shared + "/HandbookFiles.js");
const { default: Pricing } = require(shared + "/PriceGuide.js");
const { WarningList, httpError } = require(shared + "/FailureNotice.js");
const { models } = require("../app/tools/hypothesis-maker/models.json");

const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const readyChapters = ["01", "02", "03", "04", "00"].map(id => ({ id, status: "ready" }));
const missingChapter = readyChapters.map(item => item.id === "03"
  ? { ...item, status: "failed", error: "provider_timeout", needs_api: true } : item);
const handbook = { id: "handbook", filename: "Your Lab Handbook.docx", status: "ready" };
const failedDocument = { ...handbook, status: "failed", error: "render_failed" };
const buttonCount = markup => (markup.match(/<button/g) ?? []).length;

for (const locale of ["ko", "en"]) {
  const ko = locale === "ko";
  const filename = ko ? "우리 연구실 사용설명서.docx" : "Your Lab Handbook.docx";
  const results = (chapters, file = handbook) =>
    render(Files, { files: [{ ...file, filename }], chapters, locale, onDownload: assert.fail });

  test(locale + " home links the two tools in order and each route keeps its own language switch", () => {
    const prefix = ko ? "" : "/en";
    const home = render(require(compiled + prefix + "/page.js").default);
    const paths = Array.from(home.matchAll(/href="([^"]*\/tools\/[^"]*)"/g), match => match[1]);
    assert.deepEqual(paths.slice(0, 3), ["hypothesis-maker", "hypotheses", "surgery-trainer"].map(slug => prefix + "/tools/" + slug));
    const kit = render(require(compiled + paths[0] + "/page.js").default);
    const hypotheses = render(require(compiled + paths[1] + "/page.js").default);
    assert.match(kit, />Research Starter Kit<\/h1>/);
    assert.match(hypotheses, />Hypothesis Maker<\/h1>/);
    assert.ok(hypotheses.includes(ko ? "가설 7개" : "seven hypotheses"));
    assert.ok(hypotheses.includes(ko ? "API 가격표" : "API pricing"));
    assert.ok(hypotheses.includes(ko ? 'href="/en/tools/hypotheses"' : 'href="/tools/hypotheses"'));
    assert.doesNotMatch(hypotheses, /사용설명서|Lab Handbook|Chapter 00/);
  });

  test(locale + " hypothesis report has its own download and no handbook chapters", () => {
    const file = { id: "hypotheses", status: "ready", filename: ko ? "가설 보고서.docx" : "Hypothesis Report.docx" };
    const report = resultsForReport(file);
    function resultsForReport(item) {
      return render(Files, { files: [item], chapters: [], locale, onDownload: assert.fail });
    }
    assert.equal(buttonCount(report), 1);
    assert.ok(report.includes(file.filename));
    assert.ok(report.includes(ko ? "임팩트 등급" : "impact ratings"));
    assert.doesNotMatch(report, /사용설명서|Lab Handbook|Chapter 00|<ol|ZIP/);
    assert.deepEqual(Object.fromEntries(downloadParams("owner", file)), { session: "owner", file: "hypotheses" });
    const failed = { ...file, status: "failed", error: "render_failed" };
    assert.equal(buttonCount(resultsForReport(failed)), 0);
    assert.equal(retryPlan({ status: "error", needs_api: false, files: [failed] }).needsKey, false);
  });

  test(locale + " setup and provider prices", () => {
    const setup = render(StarterKit, { locale });
    assert.ok(setup.includes(ko ? "신입 대학원생을 위한 연구실 입문 가이드" : "A Personalized Research Onboarding Guide for New Graduate Students"));
    assert.ok(setup.includes(ko ? "선배에게 물어보기엔 너무 애매하고,<br/>혼자하기엔 너무 막막한 것들을 위하여" : "Your Lab Handbook"));
    assert.ok(setup.includes(ko ? "Word 문서 한 권" : "one Word document"));
    assert.doesNotMatch(setup, /3개월|가설|hypotheses|roadmap|90 days|zip/i);
    for (const [provider, catalog] of Object.entries(models)) {
      const ids = Object.keys(catalog);
      const prices = render(Pricing, { provider, locale, model: ids[0] });
      assert.ok(ids.every(id => prices.includes(id)));
      assert.equal((prices.match(/\$\d+\.\d{2}<\/td>/g) ?? []).length, ids.length * 2);
    }
  });

  test(locale + " one download for five ordered chapters", () => {
    const full = results(readyChapters);
    assert.equal(buttonCount(full), 1);
    assert.ok(full.includes(filename));
    assert.ok(full.includes(ko ? "00 여기부터" : "00 Start Here"));
    assert.ok(full.indexOf("00 ") < full.indexOf("01 "));
    assert.equal((full.match(/<li /g) ?? []).length, 5);
    assert.doesNotMatch(full, /zip|0[0-4]\.docx/i);
    assert.equal(buttonCount(results(readyChapters, { ...handbook, status: "pending" })), 0);
  });

  test(locale + " missing chapter still offers one Word download and explains the cause", () => {
    const partial = results(missingChapter);
    assert.equal(buttonCount(partial), 1);
    assert.ok(partial.includes(ko ? "누락된 장 · 03" : "Missing chapters · 03"));
    assert.ok(partial.includes(ko ? "응답 시간이 초과" : "too long to respond"));
    const failed = results(readyChapters, failedDocument);
    assert.ok(failed.includes(ko ? "분석 내용을 Word" : "Word generation failed"));
    assert.equal(buttonCount(failed), 0);
    const noStart = results(readyChapters.map(ch => ch.id === "00" ? { ...ch, status: "failed" } : ch));
    assert.doesNotMatch(noStart, /처음엔 00만|Start with Chapter 00/);
  });

  test(locale + " previous sessions retain original downloads until rebuilt", () => {
    const files = readyChapters.map(ch => ({ ...ch, filename: ch.id + ".docx" }));
    const zip = { filename: "set.zip", status: "ready" };
    assert.equal(buttonCount(render(Files, { files, zip, locale, onDownload: assert.fail })), 6);
    assert.equal(buttonCount(render(Files, { files: [handbook], chapters: readyChapters, zip, locale, onDownload: assert.fail })), 1);
  });

  test(locale + " source coverage distinguishes excerpting from unreadable pages", () => {
    const warnings = render(WarningList, { locale, warnings: [
      { stage: "paper", reason: "unreadable_pages", paper: 3 },
      { stage: "paper", reason: "partial_excerpt", paper: 5 },
    ] });
    assert.ok(warnings.includes("P03") && warnings.includes("P05"));
    assert.ok(warnings.includes(ko ? "텍스트를 추출할 수 없는" : "Pages without readable text"));
    assert.ok(warnings.includes(ko ? "여러 쪽" : "different pages"));
  });
}

test("tool endpoints and session keys stay separate while old Starter Kit sessions recover", () => {
  const { handbook: starter, hypotheses } = TOOL_CONFIG;
  assert.equal(starter.pendingKey, "hypothesis_maker_pending_job");
  assert.equal(starter.flowKey, "hypothesis_maker_flow_state");
  assert.equal(starter.endpoint, "/api/analyze");
  assert.equal(hypotheses.endpoint, "/api/hypotheses");
  assert.equal(new Set([starter.pendingKey, starter.flowKey, hypotheses.pendingKey, hypotheses.flowKey]).size, 4);
  assert.equal(matchesTool("handbook", { files: readyChapters }), true);
  assert.equal(matchesTool("hypotheses", { files: readyChapters }), false);
  assert.equal(matchesTool("hypotheses", { tool: "handbook" }), false);
  assert.equal(matchesTool("handbook", { files: [{ id: "hypotheses" }] }), false);
  assert.equal(matchesTool("hypotheses", { tool: "hypotheses", files: [{ id: "hypotheses" }] }), true);
});

test("only failures requiring a model call ask for an API key", () => {
  const complete = { status: "done", files: [handbook], chapters: readyChapters };
  assert.equal(retryPlan(complete), undefined);
  assert.equal(retryPlan({ ...complete, files: [failedDocument] }).needsKey, false);
  const renderFailure = { id: "03", status: "failed", error: "render_failed", needs_api: false };
  assert.equal(retryPlan({ ...complete, chapters: [renderFailure] }).needsKey, false);
  assert.deepEqual(retryPlan({ ...complete, chapters: missingChapter }),
    { needsKey: true, issue: { stage: "chapter_03", reason: "provider_timeout" } });
  const warnings = [{ stage: "paper", reason: "partial_excerpt" }, { stage: "paper", reason: "provider_timeout" }];
  assert.deepEqual(retryPlan({ ...complete, needs_api: true, warnings }),
    { needsKey: true, issue: { stage: "paper", reason: "provider_timeout" } });
  assert.equal(retryPlan({ status: "running", needs_api: true }), undefined);
  assert.equal(retryPlan({ status: "error", error: "provider_timeout", needs_api: true }).needsKey, true);
  assert.equal(retryPlan({ status: "error", error: "pdf_unreadable", needs_api: false }), undefined);
});

test("download passes only the session and file selector, never the document name", () => {
  assert.deepEqual(Object.fromEntries(downloadParams("owner", handbook)), { session: "owner", file: "handbook" });
  assert.deepEqual(Object.fromEntries(downloadParams("old", { id: "03" })), { session: "old", file: "03" });
  assert.deepEqual(Object.fromEntries(downloadParams("older")), { session: "older" });
});

test("expired or inaccessible sessions use safe error messages", async () => {
  const missing = () => Response.json({ detail: "Job not found" }, { status: 404 });
  assert.equal((await httpError(missing(), "job_missing")).message, "job_missing");
  assert.equal((await httpError(missing(), "report_missing")).message, "report_missing");
  assert.equal((await httpError(Response.json({ detail: "session_expired" }, { status: 404 }))).message, "session_expired");
});
