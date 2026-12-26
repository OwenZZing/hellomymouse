const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const shared = "../.next/cache/handbook-tests/tools/hypothesis-maker";
const { uniquePdfs, readProjectScan } = require(shared + "/paperSelection.js");
const { WarningList, httpError, reasonText } = require(shared + "/FailureNotice.js");

const pdf = (name, data) => new File([data], name, { type: "application/pdf" });

test("same bytes are kept only once within a selection or across upload categories", async () => {
  const original = pdf("lab.pdf", "first");
  const another = pdf("new.pdf", "other");
  const { accepted, skipped } = await uniquePdfs([original], [
    original, pdf("reference.pdf", "first"), another, pdf("copy.pdf", "other"),
  ]);
  assert.deepEqual(accepted, [another]);
  assert.deepEqual(skipped, ["lab.pdf", "reference.pdf", "copy.pdf"]);
  assert.equal((await uniquePdfs([], [original])).accepted.length, 1);
});

test("same name and size with a different last byte after the first chunk is a separate PDF", async () => {
  const prefix = new Uint8Array(1024 * 1024);
  const first = new File([prefix, "a"], "paper.pdf");
  const second = new File([prefix, "b"], "paper.pdf");
  const { accepted, skipped } = await uniquePdfs([first], [second, new File([prefix, "b"], "copy.pdf")]);
  assert.equal(accepted[0], second);
  assert.deepEqual(skipped, ["copy.pdf"]);
});

test("file size alone can rule out a duplicate without reading either file", async () => {
  const selected = { name: "first.pdf", size: 10 };
  const incoming = { name: "second.pdf", size: 20 };
  assert.deepEqual(await uniquePdfs([selected], [incoming]), { accepted: [incoming], skipped: [] });
});

test("malformed project lists allow the all-papers workflow and retain valid projects", () => {
  const warning = { stage: "stage0", reason: "invalid_projects" };
  const existing = { stage: "stage0", reason: "pdf_unreadable", paper: 1 };
  for (const raw of [null, {}, [null, { name: {} }, { name: "   " }]]) {
    assert.deepEqual(readProjectScan(raw, [existing, null]), { projects: [], scanWarnings: [existing, warning] });
  }
  const saved = [{ name: "Good" }, null, { name: " Topic ", description: {} }, { name: "Topic" }];
  assert.deepEqual(readProjectScan(saved, [warning]), {
    projects: [{ name: "Good", description: "" }, { name: "Topic", description: "" }],
    scanWarnings: [warning],
  });
  assert.deepEqual(readProjectScan([{ name: "Good" }]), {
    projects: [{ name: "Good", description: "" }], scanWarnings: [],
  });
});

test("duplicate rejections and invalid projects are explained in both languages", async () => {
  const err = await httpError(Response.json({ detail: "duplicate_pdf" }, { status: 400 }));
  assert.equal(err.message, "duplicate_pdf");
  for (const locale of ["ko", "en"]) {
    assert.match(reasonText(err.message, locale), locale === "ko" ? /한 번만/ : /one copy/);
    const { scanWarnings } = readProjectScan([null]);
    const html = renderToStaticMarkup(createElement(WarningList, { locale, warnings: scanWarnings }));
    assert.match(html, locale === "ko" ? /전체 논문/ : /all papers/);
  }
});
