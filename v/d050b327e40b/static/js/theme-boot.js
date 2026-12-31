/* Applies the persisted theme and skin before first paint (avoids a flash of
 * the wrong one). Loaded as a plain blocking <script> in <head>, before the
 * stylesheets finish, so a synchronous request is the simplest fix here --
 * it's a single localhost round trip. Also stashes the settings payload on
 * window so the server module (shell/server) does not fetch them again.
 *
 * It also decides where the backend is (__MU_BACKEND__, read by
 * shell/preload): "standalone" -- answered in the page, kept in this browser
 * (shell/server/standalone.js) -- when the address asks for it
 * (?backend=standalone) or when no Mullion server answers (the page put on a
 * web site as plain files); "server" otherwise. A page made to be one of plain files
 * says so itself (<html data-backend="standalone">, tools/standalone.py --page), and nothing is asked. A server error (5xx) is a
 * server's answer, not the lack of one. Without a server, the theme, skin and
 * language come from what standalone.js left in localStorage, and the language is the
 * browser's where none was left.
 *
 * __MU_DATA__ is which data the server read them from (its X-Mullion-Data):
 * the server module says it back with what it writes (shell/server). */
(function () {
  var root = document.documentElement;
  function apply(settings, backend, data) {
    window.__MU_SETTINGS__ = settings;
    window.__MU_BACKEND__ = backend;
    window.__MU_DATA__ = data || "";
    root.dataset.theme = settings.theme || "dark";
    root.dataset.skin = settings.skin || "prompt";
  }
  function standalone() {
    var look = {};
    try {
      look = JSON.parse(localStorage.getItem("mullion.standalone.look") || "{}") || {};
    } catch (e) {
      look = {};
    }
    if (!look.language) look.language = /^ja\b/i.test(navigator.language || "") ? "ja" : "en";
    apply(look, "standalone");
  }
  if (root.dataset.backend === "standalone" || /[?&]backend=standalone(&|$)/.test(location.search)) return standalone();
  try {
    var xhr = new XMLHttpRequest();
    xhr.open("GET", "/api/settings", false);
    xhr.send(null);
    // A server that fails (503 problem: true when it cannot open its data, 500,
    // a proxy's 502) is still the server: the page's own backend would show an
    // empty profile in its place without a word. The shell says what went wrong
    // (shell/boot profileProblems).
    if (xhr.status >= 500) return apply({}, "server");
    var settings = xhr.status === 200 ? JSON.parse(xhr.responseText) : null;
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) return standalone();
    apply(settings, "server", xhr.getResponseHeader("X-Mullion-Data"));
  } catch (e) {
    standalone();
  }
})();
