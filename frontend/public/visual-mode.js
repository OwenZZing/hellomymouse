// Optional visual comparison for the simulator and its same-origin Next.js wrapper.
(() => {
  const previousLook = win => new URLSearchParams(win.location.search).get("look") === "before";
  const style = document.getElementById("hmm-theme");
  if (!style) return;
  if (previousLook(window)) {
    style.disabled = true;
  } else if (window.parent !== window) {
    try {
      if (previousLook(window.parent)) style.disabled = true;
    } catch {
      // Embeds on another origin always use the current design.
    }
  }
})();
