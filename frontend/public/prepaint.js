(function () {
  var d = document.documentElement;
  d.setAttribute("data-parsing", "");
  document.addEventListener("readystatechange", function () {
    if (document.readyState !== "loading") d.removeAttribute("data-parsing");
  });
  var light = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
  try {
    var mode = localStorage.getItem("formranker-theme");
    if (mode === "light" || (mode !== "dark" && light)) d.setAttribute("data-theme", "light");
    var who = localStorage.getItem("formranker-who");
    if (who) {
      var parts = who.split(":");
      d.setAttribute("data-signed-in", "");
      d.setAttribute("data-role", parts[1] || "tester");
    } else {
      var owner = document.querySelector('meta[name="fr-owner"]');
      if (owner) {
        d.setAttribute("data-signed-in", "");
        d.setAttribute("data-role", owner.getAttribute("content") || "admin");
      } else {
        d.setAttribute("data-role", "visitor");
      }
    }
    if (localStorage.getItem("formranker-nav") === "folded") d.setAttribute("data-nav", "folded");
  } catch (e) {
    if (light) d.setAttribute("data-theme", "light");
    d.setAttribute("data-role", "visitor");
  }
})();
