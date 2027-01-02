"""Offline tablet regression checks. Run from a trusted checkout:
python frontend/tests/check_confocal.py --engine webkit
Use Playwright with the matching browser installed. No live site or user data.
"""

import argparse
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright

FRONTEND = Path(__file__).resolve().parents[1]
PUBLIC = FRONTEND / "public"
ORIGIN = "https://labs.invalid"
LANDSCAPE = (1112, 834)
PORTRAIT = (834, 1112)


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def serve(route):
    url = urlsplit(route.request.url)
    path = (PUBLIC / unquote(url.path).lstrip("/")).resolve()
    # Exercise the interactive fallback without depending on a video codec.
    if (
        url.hostname != "labs.invalid"
        or not path.is_relative_to(PUBLIC)
        or route.request.resource_type == "media"
    ):
        return route.abort()
    if not path.is_file():
        return route.fulfill(status=404, body="Missing offline asset")
    route.fulfill(path=path)


def entry(lab, lang):
    folder = "(ko)" if lang == "ko" else "en"
    wrapper = FRONTEND / "app" / folder / "tools" / lab / "page.tsx"
    iframe = re.search(
        r'<iframe\b[^>]*\bsrc=["\']([^"\']+)["\']', wrapper.read_text(encoding="utf8")
    )
    check(
        iframe and iframe[1] == f"/{lab}/index.html?lang={lang}",
        f"Incorrect {lang} entry in {wrapper}",
    )
    return ORIGIN + iframe[1]


def rotate(page, size):
    page.set_viewport_size(dict(zip(("width", "height"), size)))
    page.evaluate("""async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }""")
    check(
        page.evaluate("() => [innerWidth,innerHeight]") == list(size),
        f"Incorrect viewport {size}",
    )


def tap(page, selector):
    page.locator(selector).tap()


def links(page, lang):
    # The English wrapper keeps the Korean instrument lesson but returns to /en.
    page.goto(entry("surgery-trainer", lang), wait_until="domcontentloaded")
    expect(page.locator("#leave")).to_have_attribute(
        "href", "https://hellomymouse.com/" + ("en" if lang == "en" else "")
    )
    expect(page.locator("#leave")).to_have_attribute("target", "_top")
    expect(page.locator("#education")).to_be_visible()
    page.goto(entry("confocal-lab", lang), wait_until="domcontentloaded")
    expect(page.locator("#startScreen")).to_be_visible()
    for selector in (".seriesLink", ".startBack", ".brand.back"):
        expect(page.locator(selector)).to_have_attribute(
            "href", ("/en" if lang == "en" else "/") + "#lab-simulator"
        )
        expect(page.locator(selector)).to_have_attribute("target", "_top")
    print(lang, "both simulator entries and return links OK")


def buttons(page, selector, count):
    loc = page.locator(selector)
    expect(loc).to_have_count(count)
    bad = loc.evaluate_all("""els => els.filter(e=>{
      const b=e.getBoundingClientRect();
      return e.offsetHeight<44 || e.offsetWidth<44 || b.left < -1 || b.right>innerWidth+1 ||
        b.top < -1 || b.bottom>innerHeight+1 || !e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }).map(e=>e.id)""")
    check(not bad, f"Small, clipped or obstructed at {page.viewport_size}: {bad}")


def intro(page):
    tap(page, "#startIntro")
    titles = set()
    for i in range(1, 6):
        expect(page.locator("#introCount")).to_have_text(f"{i} / 5")
        title = page.locator("#introTitle").inner_text().strip()
        check(title and title not in titles, f"Missing or repeated intro {i}")
        titles.add(title)
        for size in (LANDSCAPE, PORTRAIT) if i % 2 else (PORTRAIT, LANDSCAPE):
            rotate(page, size)
            buttons(page, "#introPrev,#introNext,#introHome", 3)
            check(
                page.locator("#introTitle").evaluate(
                    "e=>parseFloat(getComputedStyle(e).fontSize)>=18"
                ),
                f"Small title {i}",
            )
        if i < 5:
            tap(page, "#introNext")
    tap(page, "#introPrev")
    expect(page.locator("#introCount")).to_have_text("4 / 5")
    tap(page, "#introHome")
    expect(page.locator("#intro")).not_to_be_visible()
    tap(page, "#startFree")
    expect(page.locator("#dtitle")).to_contain_text("자유연습")
    expect(page.locator("#slidePick0")).to_be_visible()
    tap(page, "#close")
    print("5 intro pages x 2 orientations, back and free practice OK")


# The bubble arrow is a pseudo-element. Measure the text range itself, as scrollHeight
# includes the arrow below the box even when all lines fit.
GUIDE = """target => {
    const g=document.querySelector('#goal'), s=getComputedStyle(g);
    const range=document.createRange();range.selectNodeContents(g);
    const b=g.getBoundingClientRect(), t=target.getBoundingClientRect(), text=range.getBoundingClientRect();
    const inside=(r,l,u,x,y)=>r.left>=l-1&&r.top>=u-1&&r.right<=x+1&&r.bottom<=y+1&&r.width>0&&r.height>0;
    return {
      font:parseFloat(s.fontSize), visible:s.visibility==='visible' && inside(b,0,0,innerWidth,innerHeight)
        && inside(text,b.left,b.top,b.right,b.bottom),
      separate:b.right<=t.left||b.left>=t.right||b.bottom<=t.top||b.top>=t.bottom,
      reachable:inside(t,0,0,innerWidth,innerHeight) && target.contains(document.elementFromPoint(t.x+t.width/2,t.y+t.height/2))
    }
}"""


def guide(page, system):
    tap(page, "#choose" + system)
    expect(page.locator("#choose" + system)).to_have_attribute("aria-pressed", "true")
    tap(page, "#startLessons")
    tap(page, "#firstPhoto")
    switch = page.locator("#stepSwitch")
    expect(switch).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#goal")).to_contain_text(
        "Find Focus" if system == "Zen" else "Autofocus"
    )
    tap(page, "#stepSwitch")
    expect(switch).to_have_attribute("aria-pressed", "false")
    expect(page.locator(".cueTarget")).to_have_count(0)
    tap(page, "#stepSwitch")
    expect(switch).to_have_attribute("aria-pressed", "true")
    tap(page, "#hint")
    explanation = page.locator(".stepExplanation")
    expect(explanation).to_be_visible()
    check(
        explanation.evaluate("e=>parseFloat(getComputedStyle(e).fontSize)>=18"),
        "Small explanation",
    )
    tap(page, "#close")
    for n, selector in enumerate(("#findSample", "#padMag20"), 1):
        expect(page.locator("#taskNum")).to_contain_text(f"{n} /")
        target = page.locator(selector + ".cueTarget")
        expect(target).to_be_visible()
        expect(page.locator(".cueTarget")).to_have_count(1)
        for size in (LANDSCAPE, PORTRAIT) if n == 1 else (PORTRAIT, LANDSCAPE):
            rotate(page, size)
            buttons(page, "#stepSwitch,#hint,#judge", 3)
            result = target.evaluate(GUIDE)
            print(system, selector, size, result)
            check(
                result["font"] >= 18 and all(result.values()),
                f"{system} unusable guide {result}",
            )
        tap(page, selector)
        expect(page.locator("#judge")).to_contain_text("다음", timeout=15000)
        tap(page, "#judge")
    expect(page.locator("#taskNum")).to_contain_text("3 /")


def quiz(page):
    tap(page, "#startChallenge")
    total = 0
    missed = {}
    seen = set()

    def score(maximum):
        expect(page.locator(".huntScore")).to_have_text(f"{total} / {maximum}점")

    def answer(n, resume):
        expect(page.locator("#huntSubmit")).to_be_disabled()
        options = page.locator(".huntAnswers button")
        expect(options).to_have_count(n)
        choice = options.first
        label = choice.evaluate("e=>e.lastChild.textContent.trim()")
        choice.tap()
        expect(choice).to_have_attribute("aria-pressed", "true")
        if resume:
            tap(page, "#close")
            tap(page, "#startChallenge")
            expect(page.locator(".huntSymptom")).to_have_text(symptom)
            expect(choice).to_have_attribute("aria-pressed", "true")
            check(
                choice.evaluate("e=>e.lastChild.textContent.trim()") == label,
                "Resume changed selection",
            )
            expect(page.locator("#huntSubmit")).to_be_enabled()
        tap(page, "#huntSubmit")
        return label

    for i in range(5):
        expect(page.locator(".huntHeader b").first).to_have_text(f"문제 {i + 1} / 5")
        symptom = page.locator(".huntSymptom").inner_text()
        check(symptom and symptom not in seen, "Repeated or missing quiz question")
        seen.add(symptom)
        score(100)
        if i == 0:
            photo = page.locator("#huntImage")
            expect(photo).to_be_visible()
            original = photo.evaluate("c=>c.toDataURL()")
            tap(page, "#huntCompare")
            expect(page.locator("#huntView")).to_have_text("정상 예시")
            check(
                original != photo.evaluate("c=>c.toDataURL()"),
                "Comparison did not repaint",
            )
            tap(page, "#huntCompare")
        before = total
        answers = []
        for j, n in enumerate((4, 3)):
            pick = answer(n, i == 0 and j == 0)
            verdict = page.locator(".huntVerdict").nth(j)
            correct = verdict.locator("b").inner_text().split(" · ", 1)[1]
            answers.append(correct)
            ok = pick == correct
            expect(verdict).to_contain_text("+10점" if ok else "0점")
            total += 10 if ok else 0
            score(100)
        if total - before < 20:
            missed[symptom] = answers
        tap(page, "#huntSubmit")

    expect(page.locator(".huntReview")).to_have_count(5)
    score(100)
    print("5 unique quiz cases, compare, resume and scoring OK", total, "/100")
    if missed:
        count = len(missed)
        tap(page, "#huntRetry")
        total = 0
        for i in range(count):
            expect(page.locator(".huntHeader b").first).to_have_text(
                f"오답 재도전 {i + 1} / {count}"
            )
            symptom = page.locator(".huntSymptom").inner_text()
            check(
                symptom in missed,
                "Retry contains an unseen, solved or duplicated question",
            )
            for expected in missed.pop(symptom):
                page.locator(".huntAnswers button").filter(has_text=expected).tap()
                tap(page, "#huntSubmit")
                total += 10
                score(count * 20)
            tap(page, "#huntSubmit")
        expect(page.locator(".huntReview")).to_have_count(count)
        score(count * 20)
        print("Solved every missed case in retry", count)
    expect(page.locator("#huntRetry")).to_have_count(0)
    tap(page, "#huntNew")
    total = 0
    score(100)
    expect(page.locator(".huntHeader b").first).to_have_text("문제 1 / 5")
    tap(page, "#close")


def run(engine, executable):
    errors = []
    with sync_playwright() as pw:
        browser = getattr(pw, engine).launch(executable_path=executable)
        for lang, system in (("ko", "Zen"), ("en", "Las")):
            page = browser.new_page(
                viewport={"width": 1112, "height": 834},
                is_mobile=True,
                has_touch=True,
                reduced_motion="reduce",
                locale="ko-KR",
            )
            page.set_default_timeout(20000)
            page.on("pageerror", lambda error: errors.append(str(error)[:180]))
            page.route("**/*", serve)
            links(page, lang)
            buttons(
                page,
                "#chooseZen,#chooseLas,#startIntro,#startLessons,#startFree,#startChallenge",
                6,
            )
            if lang == "ko":
                intro(page)
                rotate(page, LANDSCAPE)
                quiz(page)
            guide(page, system)
            page.close()
        browser.close()
    check(not errors, errors)
    print(engine, "OK")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=["webkit", "chromium"], required=True)
    parser.add_argument("--executable")
    args = parser.parse_args()
    run(args.engine, args.executable)
