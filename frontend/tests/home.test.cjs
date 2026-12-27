const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const compiled = "../.next/cache/handbook-tests";
const { parseCommits, recentCommits } = require(compiled + "/RecentCommits.js");
const { default: PostDialog, postError } = require(compiled + "/PostDialog.js");

for (const locale of ["ko", "en"]) {
  const ko = locale === "ko";
  const prefix = ko ? "" : "/en";
  const root = compiled + (ko ? "/(ko)" : "/en");

  test(locale + " guestbook requires an edit password, reviews allow a rating alone", () => {
    const form = (tool, editor = { action: "create" }) =>
      renderToStaticMarkup(createElement(PostDialog, { locale, tool, editor }));
    const password = html => html.match(/<input\b[^>]*type="password"[^>]*>/)[0];
    const guestbook = form();
    assert.match(password(guestbook), /\brequired\b/);
    assert.match(guestbook, /<textarea\b[^>]*\brequired\b/);
    assert.doesNotMatch(guestbook, /review-stars/);
    for (const tool of ["handbook", "hypotheses"]) {
      const review = form(tool);
      assert.match(review, /review-stars/);
      assert.doesNotMatch(password(review), /\brequired\b/);
      assert.doesNotMatch(review, /<textarea\b[^>]*\brequired\b/);
      assert.ok(review.includes(tool === "handbook" ? "Research Starter Kit" : "Hypothesis Maker"));
    }
    for (const action of ["edit", "delete"]) {
      for (const tool of [undefined, "handbook", "hypotheses"]) {
        const html = form(tool, { action, post: { comment: "<b>Plain text</b>", name: "Reader" } });
        assert.match(password(html), /\brequired\b/);
        assert.doesNotMatch(password(html), /\bvalue=/);
        assert.ok(html.includes("&lt;b&gt;Plain text&lt;/b&gt;"));
      }
    }
    assert.ok(postError(403, ko).includes(ko ? "비밀번호" : "password"));
    assert.notEqual(postError(403, ko), postError(503, ko));
  });

  test(locale + " tools come first and both Word samples are separate downloads", () => {
    const html = renderToStaticMarkup(createElement(require(root + "/page.js").default));
    assert.ok(html.indexOf('id="research-tools"') < html.indexOf("Life in Squares"));
    assert.ok(html.indexOf("Life in Squares") < html.indexOf("<details"));
    assert.doesNotMatch(html, /<details[^>]*\bopen\b/);
    assert.ok(html.includes(`href="${prefix}/privacy"`));
    const books = [...html.matchAll(/<a\b([^>]*href="https:\/\/www\.amazon\.com\/dp\/([^"]+)"[^>]*)>(.*?)<\/a>/gs)];
    assert.deepEqual(books.map(match => match[2]), ["B0HVC47CG8", "B0HXYHTQ61"]);
    for (const [i, [, attrs, , body]] of books.entries()) {
      assert.match(attrs, /target="_blank"/);
      assert.match(attrs, /rel="noopener noreferrer"/);
      assert.ok(body.includes(i === 0 ? "Brain in Squares" : "Surgery in Squares"));
      assert.ok(body.includes(ko ? "Amazon에서 보기" : "View on Amazon"));
    }
    assert.ok(books[1][3].includes(ko ? "수술 기구" : "surgical instrument"));
    assert.doesNotMatch(html, /Coming soon/i);
    const articles = html.match(/<article\b.*?<\/article>/gs);
    for (const [i, slug, sample] of [[0, "hypothesis-maker", "handbook"], [1, "hypotheses", "hypotheses"]]) {
      const article = articles[i];
      assert.ok(article.includes(ko ? "개인 API 키 필요" : "Your own API key is required"));
      assert.ok(article.includes(ko ? "무료 모델 선택 가능" : "Free models available"));
      const anchors = [...article.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)];
      assert.equal(anchors.length, 3);
      assert.ok(anchors[0][1].includes(`href="${prefix}/tools/${slug}"`));
      assert.ok(anchors[1][1].includes(`href="/samples/${sample}-${locale}.docx"`));
      assert.match(anchors[1][1], /\bdownload\b/);
      assert.ok(anchors[1][2].includes(ko ? "무료 예시" : "Free sample"));
      assert.ok(anchors[2][1].includes(`href="#reviews-${sample}"`));
      assert.ok(html.includes(`id="reviews-${sample}"`));
      assert.doesNotMatch(anchors[0][2], /<a\b/);
    }
    assert.ok(html.includes('href="#guestbook"'));
    assert.ok(html.includes('id="guestbook"'));
    assert.ok(html.includes(ko ? "후기 남기기" : "Write a review"));
    assert.ok(html.includes(ko ? "글 남기기" : "Sign guestbook"));
  });

  test(locale + " canonical, language alternates, preview and simulator locale match the URL", () => {
    for (const path of ["", "/tools/hypothesis-maker", "/tools/hypotheses", "/tools/surgery-trainer"]) {
      const page = require(root + path + "/page.js");
      const { alternates, openGraph, twitter } = page.metadata;
      assert.equal(alternates.canonical, prefix + path || "/");
      assert.equal(alternates.languages.ko, path || "/");
      assert.equal(alternates.languages.en, "/en" + path);
      assert.equal(openGraph.url, alternates.canonical);
      assert.equal(openGraph.locale, ko ? "ko_KR" : "en_US");
      assert.equal(twitter.images[0].url, "/site-card.png");
      if (path === "/tools/surgery-trainer") {
        assert.match(openGraph.title, /Mouse Stereotaxic Trainer/);
        const html = renderToStaticMarkup(createElement(page.default));
        assert.ok(html.includes(`src="/surgery-trainer/index.html?lang=${locale}"`));
      }
    }
  });
}

test("GitHub errors and missing details do not create invalid update entries", () => {
  const sha = "1".repeat(40);
  const commit = { message: "Update labels\n\nDetails", author: { date: "2026-01-01T00:00:00Z" } };
  assert.deepEqual(parseCommits({ message: "Not available" }), []);
  assert.deepEqual(parseCommits([null, { sha }, { sha: "?", commit }, { sha, commit: { message: "Broken" } }, { sha, commit }]),
    [{ sha, subject: "Update labels", date: "2026-01-01" }]);
});

test("recent updates share a single list request and reuse the successful response", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json([{
    sha: "a".repeat(40), commit: { message: "Update", author: { date: "2026-01-01" } },
  }]));
  const [first, second] = await Promise.all([recentCommits(), recentCommits()]);
  assert.deepEqual(first, second);
  assert.deepEqual(await recentCommits(), first);
  assert.equal(fetch.mock.callCount(), 1);
  assert.match(fetch.mock.calls[0].arguments[0], /commits\?per_page=5$/);
});
