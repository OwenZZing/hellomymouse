const root = document.getElementById("root");
const initial = new URLSearchParams(location.search).get("lang") === "en" ? "en" : "ko";

function connectLanguage() {
  const toggle = root.querySelector(".top-actions button:first-child");
  if (!toggle) return;
  mounting.disconnect();
  const sync = () => {
    const english = toggle.textContent.includes("한국어");
    document.documentElement.lang = english ? "en" : "ko";
    toggle.setAttribute("aria-label", english ? "한국어" : "English");
  };
  new MutationObserver(sync).observe(toggle, { subtree: true, childList: true, characterData: true });
  sync();
  if (document.documentElement.lang !== initial) toggle.click();
}

const mounting = new MutationObserver(connectLanguage);
mounting.observe(root, { childList: true });
connectLanguage();
