/* About Mullion: what it is and runs on (GET /api/about), its logo, the software it carries -- and a puzzle, for who keeps clicking the logo. */
import { puzzle, speak } from "./game.js";
import { drawLogo } from "./logo.js";

export function initialize(api) {
  speak(api.core.t);
}

const FACTS = ["version", "commit", "data", "plugins", "python", "system", "dataDir"];

// One answer for every source that reads from it, asked again when they are.
let asked = null;
let askedAt = 0;
function info(api) {
  if (!asked || Date.now() - askedAt > 5000) {
    askedAt = Date.now();
    asked = api.about.info();
    asked.catch(() => { asked = null; });
  }
  return asked;
}
const fact = (read) => async (api) => String(read((await info(api)) || {}) ?? "");

// What is carried in static/vendor and the plugins' vendor folders (`plugin`: only where that one is), and what the server's
// side is made with (`server`: there is none in a page put on the web as plain files). A copy that is given out has the
// same in backend/tools/release/THIRD-PARTY.txt.
const SOFTWARE = [
  { name: "Python", license: "PSF-2.0", copyright: "2001 Python Software Foundation", server: true },
  { name: "WebView2 SDK 1.0.4443.33", license: "BSD-3-Clause", copyright: "Microsoft Corporation", server: true },
  { name: "Bootstrap Icons 1.11.3", license: "MIT", copyright: "2019-2024 The Bootstrap Authors" },
  { name: "three.js r185", license: "MIT", copyright: "2010-2026 three.js authors", plugin: "pose2img" },
  { name: "three-vrm, three-vrm-animation 3.5.5", license: "MIT", copyright: "2019-2026 pixiv Inc.", plugin: "pose2img" },
  { name: "Mermaid 11.17.2", license: "MIT", copyright: "2014-2022 Knut Sveidqvist" },
  { name: "abcjs 6.4.4 (modified)", license: "MIT", copyright: "2009-2024 Paul Rosen and Gregory Dyke", plugin: "yue2" },
];

export const sources = {
  "about.version": fact((one) => one.version),
  "about.commit": fact((one) => [one.commit, one.date].filter(Boolean).join(" · ")),
  "about.data": fact((one) => one.data),
  "about.python": fact((one) => one.python),
  "about.system": fact((one) => one.system),
  // In the Mullion launcher the folder is its own, and no profile's.
  "about.dataDir": async (api, { t }) => {
    const { dataDir = "", launcher } = (await info(api)) || {};
    return launcher ? t("about.value.launcherDir", { dir: dataDir }) : String(dataDir);
  },
  // Whether there is a launcher to go to: in a profile's page, on the PC Mullion runs on.
  "about.hasManager": async (api) => {
    const { python, launcher } = (await info(api)) || {};
    return Boolean(python && !launcher && (await api.app.profile()).manager);
  },
  "about.plugins": (api, { t }) => {
    // (The programs Mullion works with are listed with them.)
    const all = api.plugins.list().filter((one) => !one.module);
    return t("about.value.plugins", { on: all.filter((one) => one.status === "loaded").length, all: all.length });
  },
  // Kept by the list as { id, value }: each named by its name.
  "about.software": async (api) => {
    const { python = "" } = (await info(api)) || {};
    const there = new Set(api.plugins.list().map((one) => one.id));
    return SOFTWARE.filter((one) => (one.server ? python : !one.plugin || there.has(one.plugin)))
      .map(({ name, license, copyright }) => ({ id: name, value: { name: name === "Python" ? `Python ${python}` : name, license, copyright } }));
  },
};

// The data a plugin brings (a dictionary), of those here: its own license, and whose work it is.
const datasets = (api) => (api ? api.plugins.list().filter((one) => one.data) : []);

export const derived = {
  "about.datasets": (api) => datasets(api).map((one) => ({ id: one.id, value: {
    name: `${one.name} ${one.version}`.trim(), license: one.license, hasLicense: Boolean(one.license),
    notice: `${one.id}/${one.notice}`, hasNotice: Boolean(one.notice),
  } })),
  "about.hasDatasets": (api) => datasets(api).length > 0,
};

export const actions = {
  "about.copy": {
    async run(inputs, { api, t, status }) {
      const text = ["Mullion", ...FACTS.filter((key) => inputs[key]).map((key) => `${t(`about.prop.${key}`)}: ${inputs[key]}`)].join("\n");
      status((await api.clipboard.writeText(text)) ? "about.status.copied" : "about.status.copyFailed");
      return {};
    },
  },
};

const HEIGHT = 168;

const CLICKS = 10; // on the logo, for the puzzle behind it
const PRESSED = 160; // ms the logo gives way under a click

export const canvases = {
  "about.logo": {
    attach(surface) {
      surface.setHeight(HEIGHT);
      surface.clicks = 0;
    },
    draw(surface) {
      const { width, height, ratio } = surface.size;
      const theme = surface.theme();
      const g = surface.canvas.getContext("2d");
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      const size = 80;
      const name = theme.fontSize * 1.9;
      const small = theme.fontSize;
      const version = surface.params.version ? `v${surface.params.version}` : "";
      const top = Math.max(0, (height - size - 12 - name * 1.2 - small * 1.5) / 2);
      surface.logo = { x: (width - size) / 2, y: top, size };
      const pressed = (performance.now() - (surface.pressedAt ?? -PRESSED)) / PRESSED;
      const shown = pressed < 1 ? size * (1 - 0.08 * Math.sin(Math.PI * pressed)) : size;
      drawLogo(g, (width - shown) / 2, top + (size - shown) / 2, shown);
      if (pressed < 1) surface.nextFrame(() => surface.requestDraw());
      g.textAlign = "center";
      g.textBaseline = "top";
      g.fillStyle = theme.fg;
      g.font = `600 ${name}px ${theme.sans}`;
      g.fillText("Mullion", width / 2, top + size + 12);
      g.fillStyle = theme.muted;
      g.font = `${small}px ${theme.sans}`;
      g.fillText(version, width / 2, top + size + 12 + name * 1.25);
    },
    pointer(surface, { kind, x, y, button = 0 }) {
      const { logo } = surface;
      if (kind !== "down" || button !== 0 || !logo || x < logo.x || y < logo.y || x > logo.x + logo.size || y > logo.y + logo.size) return;
      surface.pressedAt = performance.now();
      surface.clicks += 1;
      if (surface.clicks === CLICKS) {
        surface.clicks = 0;
        surface.params.play?.();
      }
      surface.requestDraw();
    },
  },
  "about.puzzle": puzzle,
};
