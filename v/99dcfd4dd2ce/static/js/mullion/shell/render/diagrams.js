/* Diagrams in a document (the `document` control, `view.diagrams`)
 *
 * A fenced ```mermaid block of a plugin's markup (`<pre data-lang="mermaid">`) is drawn as the diagram it says, by the
 * Mermaid library kept in static/vendor/mermaid (one script, loaded the first time a document has a diagram). What the
 * block says is the plugin's to write, and Mermaid takes addresses in it (a picture, a style), so it runs apart: in a
 * hidden frame with no origin, whose policy lets it load Mermaid and nothing else. What it draws comes back as SVG text
 * and is shown as a picture (`<img>`), in which a browser runs no script and loads no file. A block it cannot read stays
 * as the code it is (with the reason as its title). The plugin makes no diagram itself and runs nothing on the page: it
 * only says its blocks may be drawn.
 */
import { document, getComputedStyle, t, window } from "./deps.js";
import { look } from "./look.js";

// Beside this file's own place (static/js/mullion/shell/render/), not the page's: the serverless site keeps static/
// under a folder of its own version.
const SCRIPT = new URL("../../../../vendor/mermaid/mermaid.min.js", import.meta.url).href;

// What runs in the frame: one diagram at a time, as it is asked ({ id, source, theme, font }), answered { id, svg, width,
// height } or { id, error }. "ready" once Mermaid is there.
const DRAWER = `
let themed = "";
let queue = Promise.resolve();
const say = (message) => parent.postMessage(message, "*");
async function draw({ id, source, theme, font }) {
  if (themed !== theme + font) {
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme, suppressErrorRendering: true, fontFamily: font });
    themed = theme + font;
  }
  try {
    const { svg } = await mermaid.render("d" + id, source);
    const box = document.createElement("div");
    box.innerHTML = svg;
    const made = box.firstElementChild;
    const [, , width, height] = (made.getAttribute("viewBox") || "").split(/[\\s,]+/).map(Number);
    made.setAttribute("width", width || 300);
    made.setAttribute("height", height || 150);
    say({ id, svg: new XMLSerializer().serializeToString(made), width: width || 300, height: height || 150 });
  } catch (error) {
    say({ id, error: String((error && error.message) || error) });
  } finally {
    document.body.replaceChildren();
  }
}
onmessage = (event) => {
  if (event.source === parent) queue = queue.then(() => draw(event.data));
};
say({ ready: typeof mermaid !== "undefined" });
`;
const page = () => {
  const policy = `default-src 'none'; script-src 'unsafe-inline' ${new URL(SCRIPT).origin}/; style-src 'unsafe-inline'; img-src data:; font-src data:`;
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${policy}"></head><body><script src="${SCRIPT}"></script><script>${DRAWER}</script></body></html>`;
};

let drawer = null; // a promise of ask(message) -> its answer
function open() {
  if (drawer) return drawer;
  const frame = document.createElement("iframe");
  const waiting = new Map();
  let count = 0;
  drawer = new Promise((yes, no) => {
    const hear = (event) => {
      if (event.source !== frame.contentWindow || !event.data) return;
      const { ready, id } = event.data;
      if (ready === true) {
        yes((message) => new Promise((answered) => {
          count += 1;
          waiting.set(count, answered);
          frame.contentWindow.postMessage({ ...message, id: count }, "*");
        }));
      } else if (ready === false) {
        window.removeEventListener("message", hear);
        frame.remove();
        drawer = null;
        no(null);
      } else {
        waiting.get(id)?.(event.data);
        waiting.delete(id);
      }
    };
    window.addEventListener("message", hear);
  });
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.className = "mu-diagram-drawer";
  frame.tabIndex = -1;
  frame.srcdoc = page();
  document.body.append(frame);
  return drawer;
}

// What was drawn is kept by its source, the theme and the font.
const drawn = new Map();
const themeNow = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "default");
async function draw(source) {
  const theme = themeNow();
  const font = getComputedStyle(document.body).fontFamily;
  const key = `${theme}\n${font}\n${source}`;
  if (!drawn.has(key)) {
    const answer = await (await open())({ source, theme, font });
    if (typeof answer.svg !== "string") throw answer.error ? new Error(String(answer.error)) : null;
    drawn.set(key, answer);
  }
  return drawn.get(key);
}

// Draws the diagrams under `root`; `done()` when every one has been answered, if `root` still holds the page it was
// asked about (a document drawn over this one in the meantime is not touched).
export function drawDiagrams(root, done) {
  const blocks = [...root.querySelectorAll('pre[data-lang="mermaid"]')];
  if (!blocks.length) return;
  Promise.all(
    blocks.map(async (block) => {
      const source = block.textContent || "";
      try {
        const { svg, width, height } = await draw(source);
        if (!root.contains(block)) return;
        const picture = Object.assign(document.createElement("img"), { alt: source, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` });
        picture.width = Math.round(Number(width) || 0);
        picture.height = Math.round(Number(height) || 0);
        await picture.decode().catch(() => {});
        if (!root.contains(block)) return;
        const figure = Object.assign(document.createElement("div"), { className: "mu-diagram" });
        // Said here, not in the page's stylesheet: a document may stand in a box of its own, where that is not read.
        look.set(figure, { margin: "0 0 0.85em", overflowX: "auto", textAlign: "center" });
        look.set(picture, { maxWidth: "100%", height: "auto" });
        figure.append(picture);
        block.replaceWith(figure);
      } catch (error) {
        if (root.contains(block)) block.title = error?.message ? t("mu.value.diagramFailedWhy", { error: error.message.split("\n")[0] }) : t("mu.value.diagramFailed");
      }
    })
  ).then(() => root.isConnected && done && done());
}
