(function () {
  var d = document.documentElement;
  d.setAttribute("data-parsing", "");
  var android = Boolean(window.__FORM_PLATFORM__ && window.__FORM_PLATFORM__.os === "android");
  if (android) d.setAttribute("data-platform", "android");
  document.addEventListener("readystatechange", function () {
    if (document.readyState !== "loading") d.removeAttribute("data-parsing");
  });
  var grounds = { "form-dark": "#000000", studio: "#121110", "nodemode-dark": "#0a0a0a", light: "#f6f4f1", "harbor-dark": "#0d1117", midnight: "#0b1020", forest: "#0c130e", ember: "#140d0a", violet: "#100b1c", slate: "#101418", mono: "#0e0e0e", sand: "#efe8da", ocean: "#06131c", rose: "#170b10", terminal: "#050d05", contrast: "#000000", amoled: "#000000", paper: "#f4f4f2", mist: "#e6eaef", sage: "#e5ebe2", blossom: "#f1e6e8", graphite: "#16171a", dusk: "#15121c", fjord: "#1b212b", aurora: "#0a1716", cocoa: "#1a1411" };
  var lights = { light: 1, sand: 1, paper: 1, mist: 1, sage: 1, blossom: 1 };
  var oleds = { "form-dark": 1, amoled: 1 };
  var hue = "#f07a2e";
  var light = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
  var theme = light ? "light" : "form-dark";
  var accent = null;
  var paint = function () {
    var mode = lights[theme] ? "light" : "dark";
    d.setAttribute("data-theme", theme);
    d.setAttribute("data-mode", mode);
    if (oleds[theme]) d.setAttribute("data-oled", "");
    d.style.colorScheme = mode;
    d.style.backgroundColor = "var(--ground, " + grounds[theme] + ")";
    if (accent) d.style.setProperty("--fb-hue", accent);
    var n = parseInt((accent || hue).slice(1), 16), k = mode === "dark" ? 1 : 0.68;
    var lin = function (c) { var s = Math.round(c * k) / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    var lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    d.style.setProperty("--on-accent", (lum + 0.05) / 0.05 >= 1.05 / (lum + 0.05) ? "#000000" : "#ffffff");
  };
  try {
    var saved = localStorage.getItem("formbench-theme");
    if (saved === "dark") saved = "studio";
    if (saved && grounds[saved]) theme = saved;
    var tint = localStorage.getItem("formbench-accent");
    if (tint && /^#[0-9a-fA-F]{6}$/.test(tint)) accent = tint.toLowerCase();
    paint();
    var owner = document.querySelector('meta[name="fr-owner"]');
    var who = localStorage.getItem("formbench-who");
    if (owner) {
      d.setAttribute("data-local", "");
      d.setAttribute("data-signed-in", "");
      d.setAttribute("data-role", owner.getAttribute("content") || "tester");
    } else if (who) {
      var parts = who.split(":");
      d.setAttribute("data-signed-in", "");
      d.setAttribute("data-role", parts[1] || "tester");
    } else {
      d.setAttribute("data-role", "visitor");
    }
    var dock = JSON.parse(localStorage.getItem("formbench-dock") || "{}") || {};
    d.setAttribute("data-ft-dock", owner && !android && dock.open === true ? "open" : "closed");
    d.setAttribute("data-ft-dock-side", dock.side === "right" && window.innerWidth >= 1240 ? "right" : "bottom");
    var scale = localStorage.getItem("formbench-ui-scale");
    var zoom = scale === "90" || scale === "110" || scale === "125" ? Number(scale) / 100 : 1;
    var wide = window.innerWidth / zoom;
    var tall = window.innerHeight / zoom;
    if (typeof dock.h === "number") d.style.setProperty("--ft-dock-size", Math.round(Math.max(160, Math.min(tall * 0.7, dock.h))) + "px");
    if (typeof dock.w === "number") d.style.setProperty("--ft-dock-wsize", Math.round(Math.max(340, Math.min(wide * 0.45, wide - 900, dock.w))) + "px");
    if (localStorage.getItem("formbench-nav") === "folded") d.setAttribute("data-nav", "folded");
    if (scale === "90" || scale === "110" || scale === "125") d.setAttribute("data-ui-scale", scale);
    if (localStorage.getItem("formbench-motion") === "reduce") d.setAttribute("data-motion", "reduce");
  } catch (e) {
    paint();
    d.setAttribute("data-role", "visitor");
  }
})();
