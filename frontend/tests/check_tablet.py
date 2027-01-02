"""Run offline intro and sound checks on a trusted Stereotaxic Lab checkout.
python frontend/tests/check_tablet.py frontend/public/surgery-trainer --engine webkit
Requires Python 3.10+ and Playwright. No live website, real accounts or speakers.
"""

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright

ORIGIN = "https://qa.invalid"
TABLET = "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
SIZES = [(1112, 834), (834, 1112)]
ROLES = {"ko": ["석사", "박사과정", "포닥"], "en": ["Master’s", "PhD", "Postdoc"]}
MIN_TEXT = 16
MIN_BUTTON = 44
# Observe both recorded audio buffers and synthesized tones.
OBSERVE = """() => {
 const records=window.audioQA=[];
 const proto=window.AudioNode?.prototype;
 if(!proto) return;
 const connect=proto.connect;
 proto.connect=function(...args){
   const result=connect.apply(this,args);
   const ctx=this.context;
   if(args[0]!==ctx.destination) return result;
   // Parallel probe at the final connection. No changes to the audible path.
   const meter=ctx.createAnalyser();
   meter.fftSize=32768;
   connect.call(this,meter);
   // The software-rendered scene can block JS longer than the analyser's
   // sample window. Retain short signals on the audio thread in a muted
   // delay loop. Each source gets its own loop, with no input of its own.
   const delay=ctx.createDelay(1), feedback=ctx.createGain(), sink=ctx.createGain();
   delay.delayTime.value=0.32;
   feedback.gain.value=0.96;
   sink.gain.value=0;
   connect.call(this,delay);
   connect.call(delay,feedback);
   connect.call(feedback,delay);
   connect.call(delay,meter);
   connect.call(meter,sink);
   connect.call(sink,ctx.destination);
   const samples=new Float32Array(meter.fftSize);
   const r={ctx,node:this.constructor.name,peak:0,t:ctx.currentTime};
   records.push(r);
   const take=()=>{
     meter.getFloatTimeDomainData(samples);
     let p=r.peak;
     for(let i=0;i<samples.length;i++)p=Math.max(p,Math.abs(samples[i]));
     r.peak=p;
   };
   const interval=setInterval(()=>{
     take();
     if(r.peak<=0.001 && ctx.currentTime-r.t<15 && ctx.state!=='closed')return;
     clearInterval(interval);
     for(const tap of [meter,delay]){try{this.disconnect(tap)}catch{}}
     for(const node of [delay,feedback,meter,sink])node.disconnect();
   },50);
   return result;
 };
}"""
MEASURE = """(dlg) => {
 const textEls=[...dlg.querySelectorAll('.story-talk p, .case-bubble')];
 const next=dlg.querySelector('.story-next');
 if(!textEls.length || !next)throw Error('missing dialogue or forward button');
 const clips=(el)=>{
   const b=el.getBoundingClientRect();
   if (!b.width || !b.height || b.left<-1 || b.right>innerWidth+1 ||
       b.top<-1 || b.bottom>innerHeight+1) return true;
   let node=el;
   while(node && node!==document.documentElement){
     const r=node.getBoundingClientRect(), s=getComputedStyle(node);
     if(s.visibility==='hidden'||s.display==='none')return true;
     if(s.overflowY!=='visible' && (b.top<r.top-1 || b.bottom>r.bottom+1 ||
        (node===el && el.scrollHeight>el.clientHeight+1)))return true;
     if(s.overflowX!=='visible' && (b.left<r.left-1 || b.right>r.right+1 ||
        (node===el && el.scrollWidth>el.clientWidth+1)))return true;
     node=node.parentElement;
   }
   return false;
 };
 const b=next.getBoundingClientRect();
 const hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
 const overlap=textEls.some(e=>{const r=e.getBoundingClientRect();return r.bottom>b.top+1&&r.top<b.bottom-1&&r.right>b.left+1&&r.left<b.right-1});
 return {textPx:Math.min(...textEls.map(x=>parseFloat(getComputedStyle(x).fontSize))),
   nextHeight:next.offsetHeight, nextWidth:next.offsetWidth,
   pressed:next.matches(':active'), visualHeight:b.height, scale:getComputedStyle(next).transform, textClipped:textEls.some(clips),
   blocked:clips(next)||!next.contains(hit)||next.disabled, overlap,
   scene:dlg.querySelector('[data-scene]').getAttribute('data-scene'),
   buttons:[...dlg.querySelectorAll('button')].filter(n=>n.getBoundingClientRect().width>0)
        .map(n=>({key:n.className,label:n.getAttribute('aria-label')||n.innerText,
         w:n.offsetWidth,h:n.offsetHeight,clipped:clips(n)})),
   viewport:[innerWidth, innerHeight]};
}"""


def flag(row):
    errors = []
    if row["scene"] == "conference":
        if row["textPx"] < 18:
            errors.append("postdoc text<18")
    elif row["textPx"] < MIN_TEXT:
        errors.append("text<16")
    exits = [b for b in row["buttons"] if b["key"] == "story-exit"]
    if len(exits) != 1 or exits[0]["h"] < 44 or exits[0]["clipped"]:
        errors.append("skip/close missing, clipped or <44")
    if min(row["nextHeight"], row["nextWidth"]) < MIN_BUTTON:
        errors.append("button<44")
    errors.extend(k for k in ("textClipped", "blocked", "overlap") if row[k])
    return errors


def require(ok, label):
    if not ok:
        raise AssertionError(label)


def run(engine, root, executable, results, audio_only, screens):
    def serve(route):
        u = urlsplit(route.request.url)
        path = unquote(u.path)
        if u.hostname != "qa.invalid":
            return route.abort()
        if path == "/visual-mode.js":
            f = root.parent / "visual-mode.js"
        elif path.startswith("/surgery-trainer/"):
            f = (root / (path[len("/surgery-trainer/") :] or "index.html")).resolve()
            if not f.is_relative_to(root):
                return route.abort()
        else:
            return route.abort()
        if not f.is_file():
            return route.fulfill(status=404, body="Unavailable offline")
        return route.fulfill(path=f)

    with sync_playwright() as pw:
        launch = {"executable_path": executable} if executable else {}
        browser = getattr(pw, engine).launch(**launch)
        results["version"] = browser.version
        for lang in ROLES:
            ctx = browser.new_context(
                viewport=dict(width=1112, height=834),
                user_agent=TABLET,
                is_mobile=True,
                has_touch=True,
                reduced_motion="reduce",
                locale="ko-KR" if lang == "ko" else "en-US",
            )
            ctx.route("**/*", serve)
            ctx.add_init_script("(" + OBSERVE + ")()")
            page = ctx.new_page()
            page.set_default_timeout(20000)
            page.on("pageerror", lambda e: results["errors"].append(str(e)[:160]))

            def btn(name):
                return page.get_by_role("button", name=name, exact=True)

            def begin():
                page.goto(ORIGIN + "/surgery-trainer/?lang=" + lang, wait_until="domcontentloaded")
                expect(page.locator("#education")).to_be_visible()
                expect(page.locator("#notice-body")).to_be_visible()
                expect(page.locator("html")).to_have_attribute("lang", lang)
                expect(page.locator("#root")).to_have_count(0)
                page.locator("#start").tap()
                btn(ROLES[lang][0]).wait_for()
                expect(page.locator("#notice")).to_have_count(0)

            begin()
            if lang == "ko":
                # Compare a real touch, persisted mute after a reload, and reactivation.
                def inspect_audio():
                    return page.evaluate("""()=>audioQA.map(r=>({node:r.node,peak:+r.peak.toFixed(5),signal:r.peak>0.001, state:r.ctx.state,
                         elapsed:Math.round(1000*(r.ctx.currentTime-r.t))}))""")

                def sample(label):
                    try:
                        page.wait_for_function(
                            "audioQA.some(r=>r.peak>0.001 && r.ctx.state==='running' && r.ctx.currentTime-r.t>0.05)",
                            polling=50, timeout=15000,
                        )
                    except Exception as e:
                        results["errors"].append(label + " no active signal: " + str(e)[:90])
                    results["sound"][label] = inspect_audio()

                sample("firstTap")
                btn("효과음 끄기").tap()
                expect(btn("효과음 켜기")).to_have_attribute("aria-pressed", "false")
                begin()
                expect(btn("효과음 켜기")).to_have_attribute("aria-pressed", "false")
                results["sound"]["mutedReload"] = inspect_audio()
                require(not inspect_audio(), "sound after muted reload")
                btn("효과음 켜기").tap()
                expect(btn("효과음 끄기")).to_have_attribute("aria-pressed", "true")
                sample("unmute")
                print("audio", results["sound"], flush=True)
            if audio_only:
                ctx.close()
                break
            for mode, name in enumerate(ROLES[lang]):
                if mode:
                    begin()
                btn(name).tap()
                expect(btn(name)).to_have_attribute("aria-pressed", "true")
                btn("인트로 시작" if lang == "ko" else "Start intro").tap()
                dialog = page.get_by_role("dialog")
                expect(dialog).to_be_visible()
                for pos in range([13, 3, 1][mode]):
                    if mode != 2:
                        expect(dialog.locator(".story-num")).to_have_text(
                            f"{pos + 1} / {[13, 3][mode]}"
                        )
                    for w, h in SIZES if pos % 2 == 0 else SIZES[::-1]:
                        if page.viewport_size["width"] != w:
                            page.set_viewport_size(dict(width=w, height=h))
                        page.evaluate("""async()=>{await document.fonts.ready;
                            await Promise.all(document.querySelector('dialog').getAnimations({subtree:true})
                              .filter(a=>a.effect.getTiming().iterations!==Infinity&&a.effect.getComputedTiming().endTime<1400)
                              .map(a=>a.finished.catch(()=>{})));
                            await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))) }""")
                        row = dialog.evaluate(MEASURE)
                        require(
                            row["viewport"] == [w, h],
                            f"viewport {row['viewport']} expected {[w, h]}",
                        )
                        require((row["scene"] == "conference") == (mode == 2), "wrong intro mode")
                        row.update(lang=lang, role=name, n=pos + 1, flags=flag(row))
                        results["rows"].append(row)
                        if row["flags"]:
                            print("FAIL", name, pos + 1, w, h, row["flags"], flush=True)
                        if (
                            screens
                            and lang == "ko"
                            and ((mode == 0 and pos == 0) or (mode == 1 and pos == 2) or mode == 2)
                        ):
                            screens.mkdir(exist_ok=True, parents=True)
                            page.screenshot(path=screens / f"{mode}-{w}.png", animations="disabled")
                        if len(results["rows"]) == 1:
                            # Inject faults only in this isolated page and immediately roll them back.
                            css = page.add_style_tag(
                                content="dialog .story-talk p {font-size:10px!important} dialog .story-next{height:20px!important;min-height:0!important;padding:0!important}"
                            )
                            bad = flag(dialog.evaluate(MEASURE))
                            require(
                                "text<16" in bad and "button<44" in bad,
                                "missed smaller text/touch control",
                            )
                            css.evaluate("e=>e.remove()")
                            css = page.add_style_tag(
                                content="dialog .story-talk p{position:relative!important;left:-3000px!important}"
                            )
                            require(
                                "textClipped" in flag(dialog.evaluate(MEASURE)),
                                "missed offscreen text",
                            )
                            css.evaluate("e=>e.remove()")
                            css = page.add_style_tag(
                                content="dialog .story-heading .story-exit{height:42px!important;min-height:42px!important;padding:0!important}"
                            )
                            require(
                                "skip/close missing, clipped or <44"
                                in flag(dialog.evaluate(MEASURE)),
                                "missed short skip button",
                            )
                            css.evaluate("e=>e.remove()")
                            results["controls"] = [
                                "small font",
                                "small button",
                                "offscreen dialogue",
                                "42px skip",
                            ]
                        if mode == 2 and lang == "ko" and w == 1112:
                            css = page.add_style_tag(
                                content="dialog .case-bubble{font-size:16px!important}"
                            )
                            require(
                                "postdoc text<18" in flag(dialog.evaluate(MEASURE)),
                                "missed postdoc regression",
                            )
                            css.evaluate("e=>e.remove()")
                            results["controls"].append("16px postdoc")
                    if pos + 1 < [13, 3, 1][mode]:
                        dialog.locator(".story-next").tap()
                print(lang, name, len(results["rows"]), "views checked", flush=True)
            ctx.close()
        browser.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("root", type=Path)
    ap.add_argument("--engine", choices=["webkit", "chromium"], default="webkit")
    ap.add_argument("--screens", type=Path)
    ap.add_argument("--audio-only", action="store_true")
    ap.add_argument("--executable")
    ap.add_argument("--output", type=Path)
    args = ap.parse_args()
    report = dict(engine=args.engine, rows=[], sound={}, errors=[], controls=[])
    try:
        run(
            args.engine, args.root.resolve(), args.executable, report, args.audio_only, args.screens
        )
    except Exception as e:
        report["errors"].append(str(e)[:650])
        raise
    finally:
        if args.output:
            args.output.write_text(
                json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
            )
    issues = [r for r in report["rows"] if r["flags"]]
    print("Views", len(report["rows"]), "flagged", len(issues), "errors", report["errors"])
    for r in issues[:4]:
        print(r)
    if (not args.audio_only and len(report["rows"]) != 68) or issues or report["errors"]:
        sys.exit(1)
