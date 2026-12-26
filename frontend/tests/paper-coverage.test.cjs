const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { default: HandbookFiles, hasMissingPapers } = require("../.next/cache/handbook-tests/tools/hypothesis-maker/HandbookFiles.js");

const gap = { stage: "paper", paper: 2, reason: "json_parse_failure" };
const notes = [
  { stage: "paper", paper: 1, reason: "partial_excerpt" },
  { stage: "paper", paper: 3, reason: "unreadable_pages" },
  { stage: "stage0", paper: 2, reason: "pdf_unreadable" },
];

function render(tool, locale, props) {
  return renderToStaticMarkup(createElement(HandbookFiles, {
    files: [{ id: tool, filename: "report.docx", status: "ready" }],
    chapters: tool === "handbook" ? [{ id: "02", status: "ready" }] : [],
    locale, onDownload: assert.fail, totalPapers: 3, ...props,
  }));
}

test("only failed paper analyses signal incomplete coverage", () => {
  assert.equal(hasMissingPapers(), false);
  assert.equal(hasMissingPapers(notes), false);
  assert.equal(hasMissingPapers([...notes, gap]), true);
  assert.equal(hasMissingPapers([{ ...gap, reason: "pdf_unreadable" }]), true);
});

for (const locale of ["ko", "en"]) {
  const ko = locale === "ko";
  for (const tool of ["handbook", "hypotheses"]) {
    test(`${locale} ${tool} identifies omitted papers once before download and clears the warning on recovery`, () => {
      const html = render(tool, locale, {
        warnings: [...notes, gap, gap], canRetry: true,
        paperNames: ["first.pdf", "second&test.pdf", "third.pdf"],
      });
      const notice = html.slice(0, html.indexOf("<button"));
      assert.ok(notice.includes(ko ? "논문 3편 중 1편" : "1 of 3 papers"));
      assert.ok(notice.includes(ko ? "업로드 순서" : "Upload order"));
      assert.ok(notice.includes(tool === "handbook" ? "[2]" : "P02"));
      assert.equal((notice.match(/second&amp;test.pdf/g) || []).length, 1);
      assert.ok(notice.includes(ko ? "다시 시도" : "retry"));
      assert.doesNotMatch(html, /first.pdf|third.pdf|>완성<|>Ready</);
      assert.match(html, ko ? /Word 문서 다운로드 \(부분 결과\)/ : /Download Word document \(partial report\)/);
      for (const warnings of [notes, undefined]) {
        const complete = render(tool, locale, { warnings });
        assert.doesNotMatch(complete, /부분 결과|partial report|업로드 순서|Upload order/);
        if (tool === "handbook") assert.match(complete, ko ? />완성</ : />Ready</);
      }
    });
  }

  test(`${locale} unreadable PDFs require replacement, even without saved filenames`, () => {
    const unreadable = { stage: "paper", paper: 3, reason: "pdf_unreadable" };
    const html = render("handbook", locale, { warnings: [unreadable], canRetry: true });
    assert.ok(html.includes("[3]"));
    assert.ok(html.includes(ko ? "파일로 교체" : "selectable text"));
    assert.doesNotMatch(html, /다시 시도|retry/);
    const mixed = render("handbook", locale, { warnings: [gap, unreadable], canRetry: true });
    assert.ok(mixed.includes(ko ? "논문 3편 중 2편" : "2 of 3 papers"));
    assert.ok(mixed.includes(ko ? "다시 시도" : "retry"));
    const expired = render("handbook", locale, { warnings: [gap], canRetry: false });
    assert.doesNotMatch(expired, /다시 시도|retry/);
  });
}
