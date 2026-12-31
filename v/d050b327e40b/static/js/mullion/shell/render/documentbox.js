/* The document of a sandboxed plugin (the `document` control, `view.apart`): markup written by code the page does not trust.
 * plugins/docsviewer/docs/wiki/untrusted-plugins.md 書けるもの
 *
 *   cleanMarkup(html, { opens, shows })  the markup as elements for the page, only the tags and attributes named here kept.
 *                             Read in the inert document (render/markup.js: no script runs, nothing it names is loaded) and
 *                             handed over as elements, never written out and read again. What could load something is not
 *                             kept (an address tells whoever answers it what it likes): a picture's source is a data: one
 *                             or one it may show, as a video's (below), `style` goes, a drawing's url() names a part of itself.
 *   documentBox(host, styles) a box in `host` the markup is put in: { body }, an element inside a shadow root with the
 *                             plugin's own CSS (checked by the server, backend/handlers/plugin_css.py), which so reaches
 *                             nothing else of the page. Around it an element of the shell's, as tall as what is in it, keeps
 *                             what it draws within itself (`.mu-document-apart`, `contain: paint` in mullion.css): nothing
 *                             in it is laid over the rest, and no CSS of the plugin's reaches that element.
 *   documentFrame(host, onLoad)  the same markup in a frame, for a document that is a page of its own (`view.frame`): its
 *                             <body> is the frame's, and the CSS it is shown with -- stylesheets among the plugin's assets, then
 *                             its documentStyles -- reaches all of the frame and nothing else. No script runs in it and nothing
 *                             is loaded but the pictures and videos cleanMarkup lets be: the frame says so itself. Once it is
 *                             there `onLoad(doc)`; `dressFrame(doc, styles)` gives it the CSS.
 *
 * Links: "#id" stays as it is (a place in the document). A page the plugin may open (`opens(address)` answers its address)
 * keeps it. Any other has no address of its own to follow -- a middle click goes past the shell -- but says it in `data-href`,
 * which is what the shell tells the plugin when it is clicked. One that leads to a page out of here has no `href` then: the
 * shell asks before it opens it (render/controls.js), and its address is said while the pointer is on it.
 *
 * Pictures and videos: `shows(address)` answers the address of one of a host the plugin's permissions name (show:<host>).
 * One that is not shown is its address, to be followed as a link is: its words (`alt`) or the address in its place.
 */
import { document, window } from "./deps.js";
import { markup } from "./markup.js";

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const words = (text) => text.trim().split(/\s+/);

const HTML_TAGS = words(`a abbr acronym address article aside b bdi bdo big blockquote br button caption cite code col colgroup dd del details dfn div dl dt em
  figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark nav ol p pre q rp rt ruby s samp section small span
  strong sub summary sup table tbody td tfoot th thead time tr tt u ul var video wbr`);
const SVG_TAGS = words("svg g path rect circle ellipse line polyline polygon text tspan title desc defs marker clipPath linearGradient radialGradient stop");
const ATTRIBUTES = words(`id class title lang dir role href src alt width height colspan rowspan scope start reversed value type open datetime span abbr cite
  controls loop muted playsinline preload loading
  aria-label aria-hidden aria-labelledby aria-describedby aria-current
  viewBox preserveAspectRatio x y x1 y1 x2 y2 cx cy r rx ry d points dx dy transform fill fill-opacity fill-rule stroke stroke-width
  stroke-opacity stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit opacity font-family font-size
  font-weight font-style text-anchor text-decoration dominant-baseline alignment-baseline letter-spacing offset stop-color stop-opacity
  gradientUnits gradientTransform clip-path clip-rule marker-start marker-mid marker-end markerWidth markerHeight markerUnits refX refY orient
  vector-effect visibility`);

const kept = { [HTML]: new Set(HTML_TAGS), [SVG]: new Set(SVG_TAGS) };
const keptAttributes = new Set(ATTRIBUTES.map((name) => name.toLowerCase()));
const OWN_PART = /^url\(\s*#[\w-]+\s*\)$/;
const PICTURE = /^data:image\/(png|jpeg|gif|webp|avif|svg\+xml)[;,]/i;

// The address of a page out of here, as the browser reads it; null for what is no page's.
export function pageAddress(href) {
  try {
    const url = new URL(String(href));
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function cleanLink(el, opens) {
  const href = (el.getAttribute("href") || "").trim();
  el.removeAttribute("href");
  // (One that is script is dropped, as setHTML drops it: no link, here or there.)
  if (!href || /^javascript:/i.test(href.replace(/[\u0000-\u0020]/g, ""))) return;
  el.removeAttribute("data-href");
  if (href.startsWith("#")) return void el.setAttribute("href", href);
  const open = opens(href);
  if (open) {
    el.setAttribute("href", open);
    el.setAttribute("rel", "noopener noreferrer");
    return;
  }
  el.setAttribute("data-href", href);
  const page = pageAddress(href);
  if (page) {
    for (const [name, value] of [["role", "link"], ["tabindex", "0"], ["title", page]]) el.setAttribute(name, value);
  } else if (!/^mailto:/i.test(href)) el.setAttribute("href", "#");
}

// A picture or a video, its source taken off before (`source`): put back where it may be shown. Its referrer would be this
// page's address, which is nobody's business. One of a host that is not named is a link to it, or its words where it is in one.
function cleanMedia(el, source, { opens, shows }) {
  const picture = el.localName === "img";
  if (picture && PICTURE.test(source)) return void el.setAttribute("src", source);
  const shown = shows(source);
  if (shown) {
    el.setAttribute("referrerpolicy", "no-referrer");
    return void el.setAttribute("src", shown);
  }
  const page = pageAddress(source);
  if (!page) return picture ? undefined : el.remove();
  const words = (el.getAttribute("alt") || "").trim() || page;
  if (el.closest("a")) return void el.replaceWith(words);
  const link = Object.assign(markup.element("a"), { textContent: words });
  link.setAttribute("href", page);
  cleanLink(link, opens);
  // (A space after it: pictures stand side by side, addresses would run into one.)
  el.replaceWith(link, " ");
}

function clean(el, may) {
  if (!kept[el.namespaceURI]?.has(el.localName)) return el.remove();
  const svg = el.namespaceURI === SVG;
  const media = !svg && ["img", "video"].includes(el.localName);
  const source = media ? (el.getAttribute("src") || "").trim() : "";
  for (const { name, value } of [...el.attributes]) {
    const low = name.toLowerCase();
    if (low === "href") {
      if (svg || el.localName !== "a") el.removeAttribute(name);
    } else if (low === "src") {
      el.removeAttribute(name);
    } else if (low.startsWith("data-")) {
      // The shell's own marks and the plugin's; nothing reads one as an address but the shell's click.
    } else if (!keptAttributes.has(low) || (svg && /url|\\/i.test(value) && !OWN_PART.test(value.trim()))) {
      el.removeAttribute(name);
    }
  }
  if (el.localName === "a" && !svg) cleanLink(el, may.opens);
  for (const child of [...el.children]) clean(child, may);
  if (media) cleanMedia(el, source, may);
}

// Where the browser has a sanitizer of its own (setHTML) the markup is read through it, told the same tags and attributes;
// what is kept is decided by `clean` either way.
const SANITIZER = {
  elements: [...HTML_TAGS, ...SVG_TAGS.map((name) => ({ name, namespace: SVG }))],
  attributes: ATTRIBUTES,
  dataAttributes: true,
  comments: false,
};
function read(html) {
  const box = markup.element("div");
  if (typeof box.setHTML === "function") {
    try {
      box.setHTML(html, { sanitizer: SANITIZER });
      return box;
    } catch {
      // An older form of it that does not know these words: read as elsewhere.
    }
  }
  return markup.parse(html);
}

const nothing = () => null;
export function cleanMarkup(html, { opens = nothing, shows = nothing, page = null } = {}) {
  const box = read(String(html ?? ""));
  for (const child of [...box.children]) clean(child, { opens, shows });
  // In a page of its own a link looks as its CSS has it, which may tell by `href` (Bootstrap does): the shell follows it all the same.
  if (page) for (const link of box.querySelectorAll("a[data-href]:not([href])")) link.setAttribute("href", "#");
  const out = document.createDocumentFragment();
  for (const node of [...box.childNodes]) if (node.nodeType === 1 || node.nodeType === 3) out.append(node);
  return out;
}

// A link that has no `href` (one asked about before it opens) looks like the others; the plugin's own CSS comes after this.
const LINKS = ":where(a[data-href]) { cursor: pointer; } :where(a[data-href]:not([href])) { color: LinkText; text-decoration: underline; }";

const FRAME_CSP = "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src https: data:; media-src https: data:";
export function documentFrame(host, onLoad) {
  const frame = Object.assign(document.createElement("iframe"), { className: "mu-document-frame", title: "document" });
  // Of this origin, so the shell hears its clicks; scripts do not run in it.
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.addEventListener("load", () => frame.contentDocument && onLoad(frame.contentDocument));
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body></body></html>`;
  host.append(frame);
  return frame;
}
export function dressFrame(doc, styles) {
  const worn = [...doc.head.querySelectorAll("style[data-of]")];
  if (worn.length === styles.length && worn.every((one, at) => one.textContent === styles[at])) return;
  for (const one of worn) one.remove();
  // Put in as elements: what they say is only ever read as CSS.
  for (const text of styles) {
    const style = Object.assign(doc.createElement("style"), { textContent: text });
    style.setAttribute("data-of", "document");
    doc.head.append(style);
  }
}

// One sheet for each text of CSS, shared by the boxes it is in.
const sheets = new Map();
function sheetOf(text) {
  if (!sheets.has(text)) {
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync(text);
    sheets.set(text, sheet);
  }
  return sheets.get(text);
}

export function documentBox(host, styles = []) {
  const box = document.createElement("div");
  const root = box.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [LINKS, ...styles].map(sheetOf);
  const body = Object.assign(document.createElement("div"), { className: "mu-document-body" });
  root.append(body);
  const around = Object.assign(document.createElement("div"), { className: "mu-document-apart" });
  around.append(box);
  host.append(around);
  return { body };
}
