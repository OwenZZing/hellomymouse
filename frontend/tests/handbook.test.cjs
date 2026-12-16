const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { default: StarterKit } = require("../.next/cache/handbook-tests/_HypothesisMaker.js");
const { default: Files, retryPlan } = require("../.next/cache/handbook-tests/HandbookFiles.js");
const { default: Pricing } = require("../.next/cache/handbook-tests/PriceGuide.js");
const { WarningList, httpError } = require("../.next/cache/handbook-tests/FailureNotice.js");
const { models } = require("../app/tools/hypothesis-maker/models.json");

const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const readyFiles = ["01", "02", "03", "04", "00"].map(id => ({ id, filename: id + ".docx", status: "ready" }));
const readyZip = { filename: "set.zip", status: "ready" };
const failedFiles = readyFiles.map(file => file.id === "03" ? { ...file, status: "failed", error: "render_failed" } : file);
const failedZip = { ...readyZip, status: "failed", error: "zip_failed" };
const buttonCount = markup => (markup.match(/<button/g) ?? []).length;

for (const locale of ["ko", "en"]) {
  const ko = locale === "ko";
  const results = (files, zip) => render(Files, { files, zip, locale, onDownload: assert.fail });

  test(locale + " setup and provider prices", () => {
    const setup = render(StarterKit, { locale });
    assert.ok(setup.includes(ko ? "신입 대학원생을 위한 연구실 입문 가이드" : "A Personalized Research Onboarding Guide for New Graduate Students"));
    assert.ok(setup.includes(ko ? "선배에게 물어보기엔 너무 애매하고,<br/>혼자하기엔 너무 막막한 것들을 위하여" : "Your Lab Handbook"));
    assert.doesNotMatch(setup, /3개월|가설|hypotheses|roadmap|90 days/i);
    for (const [provider, catalog] of Object.entries(models)) {
      const ids = Object.keys(catalog);
      const prices = render(Pricing, { provider, locale, model: ids[0] });
      assert.ok(ids.every(id => prices.includes(id)));
      assert.equal((prices.match(/\$\d+\.\d{2}<\/td>/g) ?? []).length, ids.length * 2);
    }
  });

  test(locale + " start here first and individual downloads as files become ready", () => {
    const full = results(readyFiles, readyZip);
    assert.equal(buttonCount(full), 6);
    assert.ok(full.includes(ko ? "00 여기부터 읽기" : "00 Start Here"));
    assert.ok(full.indexOf("00.docx") < full.indexOf("01.docx"));
    const pending = readyFiles.map(file => file.id === "01" ? file : { ...file, status: "pending" });
    assert.equal(buttonCount(results(pending, { ...readyZip, status: "pending" })), 1);
  });

  test(locale + " failed document and ZIP leave other downloads intact", () => {
    const partial = results(failedFiles, readyZip);
    assert.equal(buttonCount(partial), 5);
    assert.ok(partial.includes(ko ? "완성된 4개 ZIP 받기" : "Download ZIP (4 ready)"));
    assert.ok(partial.includes(ko ? "분석 내용을 Word" : "Word generation failed"));
    assert.equal(buttonCount(results(failedFiles, failedZip)), 4);
    assert.equal(buttonCount(results(readyFiles, failedZip)), 5);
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

test("only failures requiring a model call ask for an API key", () => {
  const complete = { status: "done", files: readyFiles, zip: readyZip };
  assert.equal(retryPlan(complete), undefined);
  assert.equal(retryPlan({ ...complete, files: failedFiles }).needsKey, false);
  assert.equal(retryPlan({ ...complete, zip: failedZip }).needsKey, false);
  const warnings = [{ stage: "paper", reason: "partial_excerpt" }, { stage: "paper", reason: "provider_timeout" }];
  assert.deepEqual(retryPlan({ ...complete, needs_api: true, warnings }),
    { needsKey: true, issue: { stage: "paper", reason: "provider_timeout" } });
  assert.equal(retryPlan({ status: "running", needs_api: true }), undefined);
  assert.equal(retryPlan({ status: "error", error: "provider_timeout", needs_api: true }).needsKey, true);
  assert.equal(retryPlan({ status: "error", error: "pdf_unreadable", needs_api: false }), undefined);
});

test("expired or inaccessible sessions use safe error messages", async () => {
  const missing = () => Response.json({ detail: "Job not found" }, { status: 404 });
  assert.equal((await httpError(missing(), "job_missing")).message, "job_missing");
  assert.equal((await httpError(missing(), "report_missing")).message, "report_missing");
  assert.equal((await httpError(Response.json({ detail: "session_expired" }, { status: 404 }))).message, "session_expired");
});
