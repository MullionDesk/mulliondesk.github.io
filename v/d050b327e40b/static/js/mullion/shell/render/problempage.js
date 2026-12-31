/* The page that says why the shell did not start (boot's startupProblems
 * found something): the shell's own look, drawn without the shell -- frames
 * and mount are what was stopped. It is the same page the server shows when
 * it cannot open the data (backend/problems.py).
 *
 * `problems`: [{ source, kind, message, said }], `said` ({ key, args }) in place of the message where there are words for it. Kinds "server" (the server failed)
 * and "contract" (it speaks another version) have words of their own; the
 * others are about what was loaded. */
import { document, window, t, preloadedProblemRestart } from "./deps.js";
import { titlebarMarkup } from "./chrome.js";
import { escapeHtml } from "./pagesettings.js";

const make = (tag, className = "", props = {}) => Object.assign(document.createElement(tag), { className, ...props });

// What the page is when its profile is not open on it (boot's openAlone): `taken` -- another page has it --, `ended` or
// `restarting` -- its server has gone, for good or for a moment. `again()`: `taken`, and the person wants it here.
export function showPageOver(kind, again) {
  const main = make("main", "mu-problem");
  main.setAttribute("role", "alert");
  const head = make("header", "mu-problem-head");
  head.append(make("h1", "", { textContent: t(`mu.page.${kind}.title`) }), make("p", "", { textContent: t(`mu.page.${kind}.body`) }));
  main.append(head);
  if (kind === "taken") {
    const button = make("button", "btn", { type: "button", textContent: t("mu.page.taken.again") });
    button.addEventListener("click", () => {
      button.disabled = true;
      button.textContent = t("mu.page.taken.moving");
      again();
    });
    const section = make("section", "mu-problem-section is-button");
    section.append(button);
    main.append(section);
  }
  replacePage(kind, { taken: "bi-window-stack", ended: "bi-stop-circle", restarting: "bi-arrow-repeat" }[kind], t(`mu.page.${kind}.window`), main);
}

// The whole page: the shell's window, with what was found, and what to do.
export function showProblemPage(problems) {
  const facts = make("div", "mu-problem-facts");
  for (const one of problems) {
    const row = make("div", "mu-problem-fact");
    row.dataset.state = "failed";
    const dot = make("span", "mu-statusrow-dot");
    dot.dataset.state = "failed";
    row.append(
      dot,
      make("span", "mu-problem-fact-label", { textContent: `${one.source} · ${t(`mu.startup.kind.${one.kind}`)}` }),
      make("span", "mu-problem-fact-value", { textContent: one.said ? t(one.said.key, one.said.args) : one.message })
    );
    facts.append(row);
  }

  const kinds = problems.map((one) => one.kind);
  const about = kinds.includes("contract") ? "mu.startup.contract" : kinds.every((kind) => kind === "server") ? "mu.startup.server" : "mu.startup";
  const steps = make("ol");
  for (const key of ["step1", "step2"]) steps.append(make("li", "", { textContent: t(`${about}.${key}`) }));

  const main = make("main", "mu-problem");
  main.setAttribute("role", "alert");
  main.append(
    Object.assign(make("header", "mu-problem-head"), {}),
    Object.assign(make("section", "mu-problem-section"), {}),
    Object.assign(make("section", "mu-problem-section"), {})
  );
  const [head, found, how] = main.children;
  head.append(make("h1", "", { textContent: t(`${about}.title`) }), make("p", "", { textContent: t(`${about}.body`) }));
  found.append(make("h2", "", { textContent: t("mu.startup.found", { n: problems.length }) }), facts);
  how.append(make("h2", "", { textContent: t("mu.startup.how") }), steps);
  const restart = make("section", "mu-problem-section");
  main.append(restart);
  // The restart button is problem.js's (the server's own problem page has it too), handed in by preload.
  const addRestart = preloadedProblemRestart();
  if (addRestart) addRestart(restart, { restart: t("mu.action.restart"), confirm: t("mu.confirm.restartBody"), working: t("mu.status.restarting"), restartFailed: t("mu.status.restartFailed") });

  replacePage("startup", "bi-exclamation-triangle-fill", t("mu.startup.window"), main);
}

// `main` in place of the page, in a window as the shell's: it cannot be moved or closed.
function replacePage(kind, icon, label, main) {
  if (!document.querySelector("link[data-startup-style]")) {
    const style = make("link", "", { rel: "stylesheet", href: new URL("../../../../css/problem.css", import.meta.url).href });
    style.dataset.startupStyle = "1";
    document.head.append(style);
  }
  document.title = `Mullion — ${label}`;
  // The shell's title bar (view/chrome.js), without its buttons: nothing here can move or close.
  const win = make("section", "mu-window is-focused");
  win.dataset.problem = kind;
  win.innerHTML = titlebarMarkup({
    id: "mullion",
    draggable: false,
    middle: `<span class="mu-window-title"><i class="bi ${icon} mu-problem-icon"></i><span class="mu-problem-window-title">${escapeHtml(label)}</span></span>`,
  });
  const body = make("div", "mu-body");
  body.append(main);
  win.append(body);
  const stage = make("div", "mu-stage");
  stage.append(win);
  const content = make("div", "app-content");
  content.append(stage);
  const shell = make("div", "app-shell");
  shell.append(content);
  document.body.replaceChildren(shell);
}
