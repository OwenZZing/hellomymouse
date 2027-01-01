const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const compiled = "../.next/cache/handbook-tests";
const { parseCommits, recentCommits } = require(compiled + "/RecentCommits.js");
const { default: PostDialog, postError } = require(compiled + "/PostDialog.js");
const { reviewLink, reviewsForTool, AverageRating } = require(compiled + "/tools/hypothesis-maker/Reviews.js");

test("Lab Simulator links and ratings stay separate from research tools and legacy reviews", () => {
  const tool = "surgery-trainer";
  const anchor = "#reviews-surgery-trainer";
  assert.deepEqual(reviewLink(anchor + "-write"), { tool, anchor, write: true });
  assert.deepEqual(reviewLink(anchor), { tool, anchor, write: false });
  assert.equal(reviewLink("#reviews-handbook-write").tool, "handbook");
  assert.equal(reviewLink("#reviews-hypotheses").tool, "hypotheses");
  assert.equal(reviewLink(anchor + "-write-extra"), undefined);
  assert.equal(reviewLink("#guestbook"), undefined);
  const rows = [{ stars: 1 }, { tool: "handbook", stars: 2 }, { tool, stars: 5 }, { tool, stars: 0 }, { tool, stars: 4 }];
  assert.deepEqual(reviewsForTool(rows, tool), rows.slice(2));
  assert.deepEqual(reviewsForTool(rows, "hypotheses"), [rows[0]]);
  const rating = renderToStaticMarkup(createElement(AverageRating, { reviews: rows, slug: tool, locale: "en" }));
  assert.match(rating, />4\.5</);
  assert.match(rating, /2 ratings/);
});

test("Confocal Lab deep links and ratings use only microscope reviews", () => {
  const tool = "confocal-lab";
  const anchor = "#reviews-confocal-lab";
  assert.deepEqual(reviewLink(anchor + "-write"), { tool, anchor, write: true });
  assert.deepEqual(reviewLink(anchor), { tool, anchor, write: false });
  const rows = [{ stars: 1 }, { tool: "surgery-trainer", stars: 2 }, { tool, stars: 4 }, { tool, stars: 0 }];
  assert.deepEqual(reviewsForTool(rows, tool), rows.slice(2));
  assert.deepEqual(reviewsForTool(rows, "surgery-trainer"), [rows[1]]);
  const rating = renderToStaticMarkup(createElement(AverageRating, { reviews: rows, slug: tool, locale: "en" }));
  assert.match(rating, />4</);
  assert.match(rating, /1 rating\)/);
});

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
    for (const tool of ["handbook", "hypotheses", "surgery-trainer", "confocal-lab"]) {
      const review = form(tool);
      assert.match(review, /review-stars/);
      assert.doesNotMatch(password(review), /\brequired\b/);
      assert.doesNotMatch(review, /<textarea\b[^>]*\brequired\b/);
      if (tool === "surgery-trainer" || tool === "confocal-lab") {
        assert.ok(review.includes(tool === "confocal-lab" ? "Confocal Lab" : "Lab Simulator"));
        assert.ok(review.includes(ko ? "플레이 소감" : "Your review"));
        assert.doesNotMatch(review, /name="(field|position)"|API /);
      } else {
        assert.ok(review.includes(tool === "handbook" ? "Research Starter Kit" : "Hypothesis Maker"));
        assert.match(review, /name="field"/);
      }
    }
    for (const action of ["edit", "delete"]) {
      for (const tool of [undefined, "handbook", "hypotheses", "surgery-trainer", "confocal-lab"]) {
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
    const shopUrl = "https://hellomymouse.rollingoctopus3.chatgpt.site/" + (ko ? "index-ko" : "");
    const shopLinks = [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)]
      .filter(([, attrs]) => attrs.includes('href="' + shopUrl + '"'));
    assert.equal(shopLinks.length, 2);
    const link = href => {
      const matches = [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)]
        .filter(([, attrs]) => attrs.includes(`href="${href}"`));
      assert.equal(matches.length, 1, href);
      return matches[0];
    };
    const labMenu = link("#lab-simulator");
    const surgery = link(prefix + "/tools/surgery-trainer");
    const confocal = link(prefix + "/tools/confocal-lab");
    assert.equal(labMenu[2], "Lab Simulator");
    assert.ok(labMenu.index < html.indexOf('id="research-tools"'));
    assert.doesNotMatch(html, /figurelabs?/i);
    const researchTools = html.indexOf('id="research-tools"');
    const sectionEnd = html.indexOf("</section>", researchTools);
    const labStart = html.indexOf('id="lab-simulator"');
    const labEnd = html.indexOf("</section>", labStart);
    assert.ok(researchTools >= 0 && sectionEnd > researchTools && labStart > sectionEnd);
    assert.equal(html.slice(researchTools, sectionEnd).match(/<article\b/g)?.length, 2);
    for (const card of [surgery, confocal]) {
      assert.ok(labStart < card.index && card.index < labEnd);
      assert.doesNotMatch(card[2], /<a\b/);
      assert.match(card[2], /<svg\b[^>]*aria-hidden="true"/);
    }
    assert.match(surgery[2], /Stereotaxic Lab/);
    const warning = ko ? "동물 수술 장면 포함" : "Contains animal surgery";
    assert.ok(surgery[2].includes(warning));
    assert.ok(!confocal[2].includes(warning));
    assert.match(confocal[2], /Confocal Lab/);
    assert.ok(confocal[2].includes(ko ? ">베타<" : ">Beta<"));
    assert.match(confocal[2], /ZEN Blue/);
    assert.match(confocal[2], /Z-Stack · Tile Scan/);
    if (!ko) assert.match(confocal[2], /Korean tutorial/);
    assert.ok(html.includes('href="#reviews-surgery-trainer"'));
    assert.ok(html.includes('id="reviews-surgery-trainer"'));
    assert.ok(link("#reviews-confocal-lab")[2].includes(ko ? "게임 후기 보기" : "Game reviews"));
    assert.ok(html.includes('id="reviews-confocal-lab"'));
    assert.doesNotMatch(html, /Mouse Stereotaxic Trainer|<iframe|surgery-trainer\/assets/);
    const [menu, icon] = shopLinks;
    const tools = html.indexOf('id="research-tools"');
    assert.ok(menu.index < tools && tools < icon.index && icon.index < html.indexOf("<details"));
    assert.equal(menu[2], ko ? "굿즈" : "Shop");
    assert.match(icon[2], /<svg\b[^>]*aria-hidden="true"/);
    assert.ok(icon[2].includes(ko ? "굿즈샵" : "Gift Shop"));
    assert.doesNotMatch(html, /Life in Squares|amazon\.com\/dp\//i);
    assert.doesNotMatch(html, /<details[^>]*\bopen\b/);
    assert.ok(html.includes(`href="${prefix}/privacy"`));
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
    for (const path of ["", "/tools/hypothesis-maker", "/tools/hypotheses", "/tools/surgery-trainer", "/tools/confocal-lab"]) {
      const page = require(root + path + "/page.js");
      const { alternates, openGraph, twitter } = page.metadata;
      assert.equal(alternates.canonical, prefix + path || "/");
      assert.equal(alternates.languages.ko, path || "/");
      assert.equal(alternates.languages.en, "/en" + path);
      assert.equal(openGraph.url, alternates.canonical);
      assert.equal(openGraph.locale, ko ? "ko_KR" : "en_US");
      assert.equal(twitter.images[0].url, "/site-card.png");
      if (path === "") {
        for (const data of [page.metadata, openGraph, twitter]) {
          assert.doesNotMatch(data.description, /figurelabs?|plot data/i);
        }
      }
      if (path === "/tools/surgery-trainer") {
        assert.match(openGraph.title, /Mouse Stereotaxic Trainer/);
        const html = renderToStaticMarkup(createElement(page.default));
        assert.ok(html.includes(`src="/surgery-trainer/index.html?lang=${locale}"`));
      }
      if (path === "/tools/confocal-lab") {
        assert.match(openGraph.title, /Confocal Lab/);
        assert.match(openGraph.title, /ZEN Blue/);
        assert.ok(openGraph.title.includes(ko ? "베타" : "Beta"));
        const html = renderToStaticMarkup(createElement(page.default));
        assert.ok(html.includes(`src="/confocal-lab/index.html?lang=${locale}"`));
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
