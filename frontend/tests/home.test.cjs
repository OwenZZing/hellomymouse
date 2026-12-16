const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const compiled = "../.next/cache/handbook-tests";
const { parseCommits, recentCommits } = require(compiled + "/RecentCommits.js");

for (const locale of ["ko", "en"]) {
  const ko = locale === "ko";
  const prefix = ko ? "" : "/en";
  const root = compiled + (ko ? "/(ko)" : "/en");

  test(locale + " tools come first and both Word samples are separate downloads", () => {
    const html = renderToStaticMarkup(createElement(require(root + "/page.js").default));
    assert.ok(html.indexOf('id="research-tools"') < html.indexOf("Life in Squares"));
    assert.ok(html.indexOf("Life in Squares") < html.indexOf("<details"));
    assert.doesNotMatch(html, /<details[^>]*\bopen\b/);
    assert.ok(html.includes(`href="${prefix}/privacy"`));
    assert.ok(html.includes("https://www.amazon.com/dp/B0HVC47CG8"));
    assert.ok(html.includes("Coming soon"));
    const articles = html.match(/<article\b.*?<\/article>/gs);
    for (const [i, slug, sample] of [[0, "hypothesis-maker", "handbook"], [1, "hypotheses", "hypotheses"]]) {
      const article = articles[i];
      assert.ok(article.includes(ko ? "개인 API 키 필요" : "Your own API key is required"));
      assert.ok(article.includes(ko ? "무료 모델 선택 가능" : "Free models available"));
      const anchors = [...article.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)];
      assert.equal(anchors.length, 2);
      assert.ok(anchors[0][1].includes(`href="${prefix}/tools/${slug}"`));
      assert.ok(anchors[1][1].includes(`href="/samples/${sample}-${locale}.docx"`));
      assert.match(anchors[1][1], /\bdownload\b/);
      assert.ok(anchors[1][2].includes(ko ? "무료 예시" : "Free sample"));
      assert.doesNotMatch(anchors[0][2], /<a\b/);
    }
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
