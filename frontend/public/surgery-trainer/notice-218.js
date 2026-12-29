// An explicit start is required on every visit, including direct links.
const el = id => document.getElementById(id);
const root = document.documentElement;
const notice = el("notice");
const start = el("start");
const toggle = el("switch");
const params = new URLSearchParams(location.search);
let en = params.has("lang") ? params.get("lang") === "en" : !navigator.language.startsWith("ko");
const korean = {};
const english = {
  label: "Content notice",
  "notice-title": "This game depicts animal surgery",
  "notice-body": "The simulation shows a scalp incision, drilling a small hole in the skull, and stitches on a virtual mouse. If you’d prefer not to see these scenes, you can return to the homepage.",
  education: "This educational game uses a virtual model. Its dials, timing and failure rules are fictional and cannot guide real anesthesia or surgery.",
  leave: "Back to home",
  "start-label": "I understand, start game",
};
for (const key of Object.keys(english)) korean[key] = el(key).textContent;
function render() {
  root.lang = en ? "en" : "ko";
  toggle.lang = en ? "ko" : "en";
  toggle.textContent = en ? "한국어" : "English";
  el("leave").href = en ? "/en" : "/";
  for (const key of Object.keys(english)) el(key).textContent = (en ? english : korean)[key];
}
render();
toggle.hidden = start.hidden = false;
toggle.addEventListener("click", () => { en = !en; render(); });
start.addEventListener("click", async () => {
  if (start.disabled) return;
  start.disabled = toggle.disabled = true;
  el("status").textContent = en ? "Loading simulator…" : "시뮬레이터를 불러오고 있어요…";
  const style = document.createElement("link");
  const game = document.createElement("div");
  game.id = "root";
  game.tabIndex = -1;
  try {
    await new Promise((resolve, reject) => {
      style.rel = "stylesheet";
      style.href = "./lab-542e4dfa80.css";
      style.onload = resolve;
      style.onerror = reject;
      document.head.append(style);
    });
    root.dataset.labLocale = root.lang;
    document.body.append(game);
    await import("./lab-d086b11320.js");
    notice.remove();
    game.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } catch {
    style.remove();
    game.remove();
    start.disabled = toggle.disabled = false;
    el("status").textContent = en ? "Couldn’t load the game. Reload this page to try again." : "게임을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.";
  }
});
