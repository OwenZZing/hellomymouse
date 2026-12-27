const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const compiled = "../.next/cache/handbook-tests";
const shared = compiled + "/tools/hypothesis-maker";
const { default: StarterKit, matchesTool, usesNumberedReferences, TOOL_CONFIG } = require(shared + "/_HypothesisMaker.js");
const { default: Files, downloadParams, retryPlan } = require(shared + "/HandbookFiles.js");
const { default: Pricing } = require(shared + "/PriceGuide.js");
const { estimateReport, formatEstimate } = require(shared + "/reportCost.js");

test("cost per report includes paper analysis and tool-specific stages", () => {
  const cost = (tool, lab, refs = 0) => estimateReport("claude-sonnet-5-5", tool, lab, refs);
  assert.deepEqual(cost("handbook", 5), { low: 0.06665, high: 0.48909 });
  assert.deepEqual(cost("hypotheses", 5), { low: 0.05043, high: 0.22389 });
  for (const tool of ["handbook", "hypotheses"]) {
    assert.ok(cost(tool, 1).low < cost(tool, 1, 4).low);
    assert.ok(cost(tool, 1, 4).high < cost(tool, 5).high);
    assert.ok(cost(tool, 20, 20).low > cost(tool, 10).low);
    assert.equal(cost(tool, 0), null);
  }
  assert.equal(estimateReport("unknown", "handbook", 2, 0), null);
  for (const locale of ["ko", "en"]) {
    assert.equal(formatEstimate(cost("handbook", 5), locale), "$0.07 – $0.49");
    assert.equal(formatEstimate(cost("hypotheses", 5), locale), "$0.05 – $0.22");
    assert.match(formatEstimate(estimateReport("gpt-6-luna", "handbook", 1, 0), locale), /^\$0\.00[1-9]/);
  }
});

test("new models retain equivalent report prices for both tools", () => {
  for (const tool of ["handbook", "hypotheses"]) {
    for (const [model, previous] of [
      ["claude-sonnet-5-6", "claude-sonnet-5-5"],
      ["claude-opus-5-6", "claude-opus-5-5"],
      ["gemini-helium", "gemini-4-hydrogen"],
    ]) {
      assert.deepEqual(estimateReport(model, tool, 5, 1), estimateReport(previous, tool, 5, 1));
    }
    assert.deepEqual(estimateReport("prime-intellect/intellect-4:free", tool, 5, 1), { low: 0, high: 0 });
  }
});

test("scheduled Flash pricing applies to complete reports", () => {
  for (const model of ["gemini-3.8-flash", "gemini-3.6-flash"]) {
    const old = estimateReport(model, "handbook", 2, 1, "2026-12-31");
    const next = estimateReport(model, "handbook", 2, 1, "2027-01-01");
    assert.equal(next.low, 2 * old.low);
    assert.equal(next.high, 2 * old.high);
  }
});
const { WarningList, httpError } = require(shared + "/FailureNotice.js");
const { models } = require("../app/tools/hypothesis-maker/models.json");

const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const readyChapters = ["02", "03", "01", "04", "00"].map(id => ({ id, status: "ready" }));
const missingChapter = readyChapters.map(item => item.id === "03"
  ? { ...item, status: "failed", error: "provider_timeout", needs_api: true } : item);
const handbook = { id: "handbook", filename: "Your Lab Handbook.docx", status: "ready" };
const failedDocument = { ...handbook, status: "failed", error: "render_failed" };
const buttonCount = markup => (markup.match(/<button/g) ?? []).length;

test("Gemini starts with Flash Lite and offers a switch only after a daily limit", () => {
  const { supportedModel, canSwitchToLite } = require(shared + "/_HypothesisMaker.js");
  const daily = { status: "done", needs_api: true, warnings: [{ stage: "methods", reason: "quota_day" }] };
  assert.equal(supportedModel("gemini", ""), "gemini-3.5-flash-lite");
  assert.equal(supportedModel("gemini", "gemini-helium"), "gemini-helium");
  assert.ok(canSwitchToLite("gemini", "gemini-helium", daily));
  assert.ok(!canSwitchToLite("gemini", "gemini-3.5-flash-lite", daily));
  assert.ok(!canSwitchToLite("openai", "gpt-5.2", daily));
  assert.ok(!canSwitchToLite("gemini", "gemini-helium", { ...daily, warnings: [{ reason: "quota_minute" }] }));
});

for (const locale of ["ko", "en"]) {
  const ko = locale === "ko";
  const filename = ko ? "우리 연구실 사용설명서.docx" : "Your Lab Handbook.docx";
  const results = (chapters, file = handbook) =>
    render(Files, { files: [{ ...file, filename }], chapters, locale, onDownload: assert.fail });

  test(locale + " missing background is flagged even when the main chapter exists", () => {
    const snippet = render(Files, { files: [handbook], chapters: readyChapters, locale, onDownload: assert.fail,
      warnings: [{ stage: "foundations", reason: "json_parse_failure" }] });
    assert.ok(snippet.includes(ko ? "보완 필요" : "Incomplete"));
    assert.ok(snippet.includes(ko ? "부분 결과" : "partial report"));
    assert.equal(buttonCount(snippet), 1);
  });

  test(locale + " partial methods keep the document available and identify the failed step", () => {
    const warnings = [{ stage: "methods", paper: 2, reason: "partial_methods" },
      { stage: "methods", paper: 2, reason: "quota_day" }];
    const snippet = render(Files, { files: [handbook], chapters: readyChapters, locale, onDownload: assert.fail, warnings });
    assert.ok(snippet.includes(ko ? "보완 필요" : "Incomplete"));
    assert.ok(snippet.includes(ko ? "부분 결과" : "partial report"));
    assert.equal(buttonCount(snippet), 1);
    assert.equal(retryPlan({ status: "done", files: [handbook], warnings, needs_api: true }).issue.reason, "quota_day");
  });

  test(locale + " home links the two tools in order and each route keeps its own language switch", () => {
    const prefix = ko ? "" : "/en";
    const routeRoot = compiled + (ko ? "/(ko)" : "");
    const home = render(require(routeRoot + prefix + "/page.js").default);
    const paths = Array.from(home.matchAll(/href="([^"]*\/tools\/[^"]*)"/g), match => match[1]);
    assert.deepEqual(paths.slice(0, 3), ["hypothesis-maker", "hypotheses", "surgery-trainer"].map(slug => prefix + "/tools/" + slug));
    const kit = render(require(routeRoot + paths[0] + "/page.js").default);
    const hypotheses = render(require(routeRoot + paths[1] + "/page.js").default);
    assert.match(kit, />Research Starter Kit<\/h1>/);
    assert.doesNotMatch(home + kit, /00에서|00부터|내 말로|자기 말로|Chapter 00|your own words/i);
    const intro = ko
      ? "우리 연구실에서 하는 연구가 뭘까? 그리고 왜 중요할까? 연구실에서 게재한 논문 PDF를 올려주세요. 아무도 가르쳐주지 않은 험난한 대학원생 생활의 첫 번째 청사진을 만들어드릴게요."
      : "What does our lab study? And why does it matter? Upload PDFs of papers your lab has published.";
    assert.ok(home.includes(intro));
    assert.ok(kit.includes(intro));
    assert.ok(!hypotheses.includes(intro));
    assert.ok(home.includes(ko ? "Word 문서 한 권" : "One Word document"));
    assert.match(hypotheses, />Hypothesis Maker<\/h1>/);
    assert.ok(hypotheses.includes(ko ? "가설 7개" : "seven hypotheses"));
    assert.ok(hypotheses.includes(ko ? "보고서 1회 예상 비용" : "Estimated cost per report"));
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
    assert.ok(setup.includes(ko
      ? "선배에게 물어보기엔 너무 애매하고,<br/>혼자하기엔 너무 막막한 것들을 위하여"
      : "For the questions you hesitate to ask a labmate and the things that feel too daunting to tackle alone."));
    assert.doesNotMatch(setup, /3개월|가설|hypotheses|roadmap|90 days|zip/i);
    for (const [provider, catalog] of Object.entries(models)) {
      for (const model of Object.keys(catalog)) {
        const props = { provider, locale, model, tool: "handbook" };
        const prices = render(Pricing, props);
        const chosen = render(Pricing, { ...props, lab: 2, refs: 3 });
        assert.ok(prices.includes(model));
        assert.doesNotMatch(prices, /100만 토큰|per million|산정 불가|Estimate unavailable/i);
        assert.doesNotMatch(prices + chosen, /\d원|환율|환산|KRW|₩/);
        assert.match(chosen, /\$\d+\.\d{2}/);
        assert.ok(chosen.includes(ko ? "연구실 2편 + 외부 3편" : "2 lab + 3 external"));
        if (provider === "openrouter") {
          assert.ok(prices.includes("$0.00"));
          assert.ok(prices.includes(ko ? "API 키" : "OpenRouter key"));
        } else {
          assert.ok(prices.includes(ko ? "10편" : "10 papers"));
          assert.ok(prices.includes(ko ? "논문 읽기 길라잡이" : "paper reading guide"));
          assert.doesNotMatch(prices, /연습 구성|exercises/i);
          assert.ok(estimateReport(model, "handbook", 2, 3).low > 0);
        }
        assert.ok(chosen.includes(formatEstimate(estimateReport(model, "handbook", 2, 3), locale)));
      }
    }
  });

  test(locale + " one download with five ordered analysis statuses", () => {
    const full = results(readyChapters);
    assert.equal(buttonCount(full), 1);
    assert.ok(full.includes(filename));
    const labels = ko
      ? ["배경지식과 용어", "연구 방법과 분석 도구", "연구실의 연구 흐름과 프로젝트", "논문 읽기 길라잡이", "참고 문헌"]
      : ["Concepts and Terms", "Methods and Tools", "Lab Research and Projects", "Paper Reading Guide", "References"];
    const list = full.slice(full.indexOf("<ol"));
    assert.ok(list.includes(ko ? "분석 항목별 상태" : "Analysis status by topic"));
    assert.deepEqual([...list.matchAll(/<li [^>]*><div [^>]*><span [^>]*>([^<]+)/g)].map(match => match[1]), labels);
    assert.match(full, ko ? /서론에서.+핵심 질문.+중요한 이유.+배경지식과 용어.+정의하거나 측정.+예와 함께/ : /introduction.+why it matters.+Concepts and Terms.+define or measure.+examples/);
    assert.ok(full.includes(ko ? "본문의 [1] 같은 번호" : "[1] point to the references"));
    assert.doesNotMatch(full, />0[0-4] |0[0-4]장|Chapter 0[0-4]/);
    assert.equal((full.match(/<li /g) ?? []).length, 5);
    assert.doesNotMatch(full, /zip|0[0-4]\.docx/i);
    assert.equal(buttonCount(results(readyChapters, { ...handbook, status: "pending" })), 0);
  });

  test(locale + " missing chapter still offers one Word download and explains the cause", () => {
    const partial = results(missingChapter);
    assert.equal(buttonCount(partial), 1);
    assert.ok(partial.includes(ko ? "누락된 장 · 연구 방법과 분석 도구" : "Missing chapters · Methods and Tools"));
    assert.ok(partial.includes(ko ? "응답 시간이 초과" : "too long to respond"));
    const failed = results(readyChapters, failedDocument);
    assert.ok(failed.includes(ko ? "분석 내용을 Word" : "Word generation failed"));
    assert.equal(buttonCount(failed), 0);
    const without = id => results(readyChapters.map(ch => ch.id === id ? { ...ch, status: "failed" } : ch));
    const noStart = without("02");
    assert.ok(noStart.includes(ko ? "누락된 장 · 배경지식과 용어" : "Missing chapters · Concepts and Terms"));
    assert.doesNotMatch(noStart, /서론에서|The introduction explains|· 02|>02 /);
    const noReferences = without("00");
    assert.ok(noReferences.includes(ko ? "누락된 장 · 참고 문헌" : "Missing chapters · References"));
    assert.doesNotMatch(noReferences, /\[1\]|· 00|>00 /);
  });

  test(locale + " previous sessions retain original downloads until rebuilt", () => {
    const previous = results([...readyChapters].sort((a, b) => a.id.localeCompare(b.id)));
    assert.ok(previous.includes(ko ? "먼저 읽을 논문과 핵심 개념" : "First Papers and Key Concepts"));
    assert.ok(previous.includes(ko ? "연구실과 프로젝트" : "Lab and Projects"));
    assert.ok(previous.includes(ko ? "논문 읽기와 연습" : "Reading and Practice"));
    assert.doesNotMatch(previous, /서론에서|The introduction explains|참고 문헌|References|\[1\]/);
    const files = readyChapters.map(ch => ({ ...ch, filename: ch.id + ".docx" }));
    const zip = { filename: "set.zip", status: "ready" };
    assert.equal(buttonCount(render(Files, { files, zip, locale, onDownload: assert.fail })), 6);
    assert.equal(buttonCount(render(Files, { files: [handbook], chapters: readyChapters, zip, locale, onDownload: assert.fail })), 1);
  });

  test(locale + " warnings identify the relevant handbook chapter", () => {
    for (const [stage, label] of [
      ["concepts", ko ? "배경지식과 용어" : "Concepts and Terms"],
      ["foundations", ko ? "배경지식과 용어" : "Concepts and Terms"],
      ["overview", ko ? "연구실의 연구 흐름과 프로젝트" : "Lab Research and Projects"],
      ["reading", ko ? "논문 읽기 길라잡이" : "Paper Reading Guide"],
    ]) {
      const warning = render(WarningList, { locale, warnings: [{ stage, reason: "provider_timeout" }] });
      assert.ok(warning.includes(label));
    }
  });

  test(locale + " source coverage distinguishes excerpting from unreadable pages", () => {
    const props = { locale, warnings: [
      { stage: "paper", reason: "unreadable_pages", paper: 3 },
      { stage: "paper", reason: "partial_excerpt", paper: 5 },
    ] };
    const coverage = (status, tool = "handbook") =>
      render(WarningList, { ...props, numberedReferences: usesNumberedReferences(tool, status) });
    const numbered = coverage({ chapters: readyChapters });
    assert.ok(numbered.includes("[3]") && numbered.includes("[5]"));
    assert.doesNotMatch(numbered, /P03|P05/);
    const warnings = coverage({ files: [{ id: "00", status: "ready", filename: "00.docx" }] });
    assert.ok(warnings.includes("P03") && warnings.includes("P05"));
    assert.equal(coverage({ chapters: [] }), warnings);
    assert.equal(coverage({ chapters: [...readyChapters].sort((a, b) => a.id.localeCompare(b.id)) }), warnings);
    assert.equal(coverage({ chapters: readyChapters }, "hypotheses"), warnings);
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

test("reviews open at the correct homepage form without starting a report or losing the current tab", () => {
  for (const locale of ["ko", "en"]) {
    const ko = locale === "ko";
    for (const tool of ["handbook", "hypotheses"]) {
      const markup = render(StarterKit, { locale, tool });
      const anchors = [...markup.matchAll(/<a\b([^>]*)>(.*?)<\/a>/gs)].filter(([, props]) => props.includes("#reviews-"));
      assert.equal(anchors.length, 1);
      const [link, props, title] = anchors[0];
      assert.ok(props.includes(`href="${ko ? "/" : "/en"}#reviews-${tool}-write"`));
      assert.ok(props.includes('target="_blank"'));
      assert.ok(props.includes('rel="noopener noreferrer"'));
      assert.ok(title.includes(ko ? "후기 남기기" : "Leave a review"));
      assert.ok(markup.indexOf(link) < markup.indexOf('id="api-key"'));
    }
  }
});

test("legacy reviews belong to Hypothesis Maker and only published names appear on their own page", () => {
  const { reviewsForTool } = require(shared + "/Reviews.js");
  const { default: ReviewSky } = require(shared + "/ReviewSky.js");
  const reviews = [
    { name: "Legacy", stars: 4 },
    { name: "Old", tool: "", stars: 5 },
    { name: "Anonymous", tool: null, stars: 3 },
    { name: "Reader", tool: "handbook", stars: 2 },
    { name: "Guest", tool: "handbook", stars: 0 },
    { name: "Researcher", tool: "hypotheses", stars: 4 },
    { name: "Unrelated", tool: "other", stars: 1 },
  ];
  const names = tool => reviewsForTool(reviews, tool).map(row => row.name);
  assert.deepEqual(names("hypotheses"), ["Legacy", "Old", "Anonymous", "Researcher"]);
  assert.deepEqual(names("handbook"), ["Reader", "Guest"]);
  for (const locale of ["ko", "en"]) {
    const sky = tool => render(ReviewSky, { names: names(tool), tool, locale });
    const starter = sky("handbook");
    assert.match(starter, />Reader</);
    assert.doesNotMatch(starter, /Legacy|Guest|Researcher|kseo_nkook|★/);
    const maker = sky("hypotheses");
    assert.ok(["Legacy", "Old", "Researcher", "kseo_nkook"].every(name => maker.includes(name)));
    assert.doesNotMatch(maker, /Reader|Anonymous|Unrelated|★/);
    assert.equal(render(ReviewSky, { names: [], tool: "handbook", locale }), "");
  }
});

test("homepage rating follows the tool slug, excludes unrated feedback and hides zero counts", () => {
  const { AverageRating } = require(shared + "/Reviews.js");
  const reviews = [{ stars: 5 }, { stars: 4, tool: "hypotheses" }, { stars: 0, tool: "handbook" }];
  for (const locale of ["ko", "en"]) {
    const rating = (slug, rows = reviews) => render(AverageRating, { slug, reviews: rows, locale });
    assert.equal(rating("hypothesis-maker"), "");
    assert.equal(rating("hypotheses", []), "");
    assert.equal(rating("surgery-trainer"), "");
    const updated = [...reviews, { tool: "handbook", stars: 2 }];
    const starter = rating("hypothesis-maker", updated);
    assert.match(starter, />2</);
    assert.ok(starter.includes(locale === "ko" ? "평가 1건" : "1 rating"));
    assert.equal(rating("hypotheses"), rating("hypotheses", updated));
    assert.match(rating("hypotheses"), />4\.5</);
    assert.ok(rating("hypotheses").includes(locale === "ko" ? "평가 2건" : "2 ratings"));
  }
});

test("both homepages show separate report totals and share the stair widget response", t => {
  const widget = {
    usage_counts: { handbook: 0, hypotheses: 1234 },
    usage_count: 1234, stairs: 5, button_count: 3, view_count: 88,
  };
  const data = t.mock.method(require(compiled + "/Widget.js"), "useWidget", () => widget);
  for (const locale of ["ko", "en"]) {
    const ko = locale === "ko";
    const prefix = ko ? "" : "/en";
    const home = render(require(compiled + (ko ? "/(ko)" : prefix) + "/page.js").default);
    const plain = html => html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ");
    const cards = new Map([...home.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)]
      .map(match => [match[1], plain(match[2])]));
    const kit = cards.get(prefix + "/tools/hypothesis-maker");
    const maker = cards.get(prefix + "/tools/hypotheses");
    assert.ok(kit.includes(ko ? "누적 보고서 0건" : "0 reports generated"));
    assert.ok(!kit.includes("1,234"));
    assert.ok(maker.includes(ko ? "누적 보고서 1,234건" : "1,234 reports generated"));
    assert.doesNotMatch(cards.get(prefix + "/tools/surgery-trainer"), /누적 보고서|reports generated/);
    assert.ok(plain(home).includes(ko ? "조회 88회" : "88 views"));
    assert.ok(plain(home).includes(ko ? "응원 3회" : "3 cheers"));
  }
  assert.equal(data.mock.callCount(), 2);
});

test("legacy totals belong to Hypothesis Maker, while invalid or missing counts stay hidden", () => {
  const { ReportCount } = require(compiled + "/Widget.js");
  const label = (slug, widget) => render(ReportCount, { slug, widget, locale: "en" }).replace(/<[^>]*>/g, "");
  assert.equal(label("hypothesis-maker", { usage_count: 75 }), "0 reports generated");
  assert.equal(label("hypotheses", { usage_count: 75 }), "75 reports generated");
  assert.equal(label("hypotheses", { usage_count: 0 }), "0 reports generated");
  const counts = { usage_count: 41, usage_counts: { handbook: 1, hypotheses: 40 } };
  assert.equal(label("hypothesis-maker", counts), "1 report generated");
  assert.equal(label("hypotheses", counts), "40 reports generated");
  for (const widget of [null, {}, { usage_count: null }, { usage_count: -1 }, { usage_count: "3" },
    { usage_count: 32, usage_counts: null }, { usage_counts: { handbook: 1.2, hypotheses: -2 } }]) {
    assert.equal(label("hypothesis-maker", widget), "");
    assert.equal(label("hypotheses", widget), "");
  }
});

test("the first view POST supplies both totals and refreshes use a single GET", async () => {
  const { requestWidget } = require(compiled + "/Widget.js");
  const calls = [];
  const state = new Map();
  const storage = { getItem: key => state.get(key), setItem: (key, value) => state.set(key, value) };
  const widget = { stairs: 5, view_count: 77, usage_counts: { handbook: 0, hypotheses: 9 } };
  const request = async (url, options) => {
    calls.push([options.method, url.slice(url.indexOf("/api/"))]);
    return Response.json(widget);
  };
  const initial = requestWidget(storage, request);
  assert.equal(requestWidget(storage, request), initial);
  assert.deepEqual(await initial, widget);
  assert.equal(state.get("hmm_view_counted"), "1");
  assert.deepEqual(await requestWidget(storage, request), widget);
  assert.deepEqual(calls, [["POST", "/api/widget/view"], ["GET", "/api/widget"]]);
});

test("failed view recording falls back to GET without recording a false view or a zero total", async () => {
  const { requestWidget } = require(compiled + "/Widget.js");
  const storage = { getItem: () => null, setItem: assert.fail };
  const calls = [];
  const unavailable = () => Response.json({ usage_count: 0 }, { status: 503 });
  const data = await requestWidget(storage, async (_url, options) => {
    calls.push(options.method);
    return options.method === "POST" ? unavailable() : Response.json({ usage_count: 17 });
  });
  assert.deepEqual(calls, ["POST", "GET"]);
  assert.equal(data.usage_count, 17);
  await assert.rejects(requestWidget(null, unavailable), /Widget unavailable/);
});
