/* colorcard: a colour (type `color`, "#rrggbb", "#rrggbbaa" when it is not fully opaque, or "" for the
 * theme's own), as a card.
 * The shell's card header (grip, name, presets -- where the colours that were the only
 * choices now are), and in the body: a colour circle (hue round it, strength out from the
 * middle, at the brightness the colour has), the colour as a bar with the eyedropper beside it, a slider for
 * each of red, green, blue and alpha (0 clear, 255 solid), one for its brightness (the circle's shade, 0-100),
 * and the code. Every change is the value; the card redraws from it.
 *
 * The eyedropper is the shell's (core.eyedropper, render/eyedropper.js); the card has its button.
 */

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;

// "#rgb" / "#rgba" / "#rrggbb" / "#rrggbbaa" (with or without "#") -> "#rrggbb", or "#rrggbbaa" when not
// fully opaque; anything else -> null.
function normalColor(text) {
  let s = String(text || "").trim().toLowerCase();
  if (!s) return "";
  if (!s.startsWith("#")) s = `#${s}`;
  if (/^#[0-9a-f]{3,4}$/.test(s)) s = `#${[...s.slice(1)].map((c) => c + c).join("")}`;
  if (!HEX.test(s)) return null;
  return s.length === 9 && s.endsWith("ff") ? s.slice(0, 7) : s;
}

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const alphaOf = (hex) => (HEX.test(hex || "") && hex.length === 9 ? parseInt(hex.slice(7, 9), 16) : 255);
const byte = (n) => Math.max(0, Math.min(255, Math.round(n)));
const toHex = (rgb, alpha = 255) =>
  `#${rgb.map((n) => byte(n).toString(16).padStart(2, "0")).join("")}${byte(alpha) < 255 ? byte(alpha).toString(16).padStart(2, "0") : ""}`;

function rgbToHsv([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max / 255 };
}

function hsvToRgb({ h, s, v }) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function colorcard({ core, card }) {
  const { t } = core;
  // Looked up when shown: the words may not be loaded yet when the first card is made.
  const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
  // What the card shows of `hex`, without a write (the circle's marker, the sliders, the code).
  function paint(host, hex) {
    const { shade, marker, sample, sliders, alpha, light, code } = host.__parts;
    const set = HEX.test(hex);
    const rgb = set ? toRgb(hex) : [0, 0, 0];
    const a = set ? alphaOf(hex) : 255;
    const hsv = rgbToHsv(rgb);
    marker.hidden = !set;
    const angle = (hsv.h * Math.PI) / 180;
    core.look.set(marker, {
      left: `${50 + Math.sin(angle) * hsv.s * 50}%`,
      top: `${50 - Math.cos(angle) * hsv.s * 50}%`,
      "--colorcard-pick": set ? toHex(rgb) : "transparent",
    });
    core.look.set(shade, { opacity: set ? String(1 - hsv.v) : "0" });
    core.look.set(sample, { "--colorcard-pick": set ? hex : "var(--accent)" });
    sample.classList.toggle("is-default", !set);
    sample.title = set ? hex : t("mu.tint.default");
    for (const one of sliders) one.slider.set(rgb["rgb".indexOf(one.key)]);
    alpha.slider.set(a);
    core.look.set(alpha.row, { "--slider-accent": set ? toHex(rgb) : "var(--accent)" });
    // Black has no hue of its own: the bar keeps the one it was darkened from.
    if (set && hsv.v > 0) host.__hs = { h: hsv.h, s: hsv.s };
    const hs = host.__hs || { h: 0, s: 0 };
    light.slider.set(Math.round(hsv.v * 100));
    core.look.set(light.row, { "--slider-accent": toHex(hsvToRgb({ ...hs, v: 1 })) });
    if (document.activeElement !== code) code.value = hex;
  }
  const hooks = {
    render(desc, onChange) {
      // As the body of a card someone else makes (`inCard`: a Preview's, a named value's) it is a part of that card.
      const inCard = Boolean(desc.params && desc.params.inCard);
      const host = card.frame("mu-imagecard mu-colorcard", { part: inCard });
      // The least width the card is used in (the shell's window keeps at least it), also where a property
      // table draws the card and it is no control of its own.
      host.dataset.minWidth = "180";
      const parts = inCard ? {} : card.buildHead("mu-imagecard");
      const body = el("div", "mu-colorcard-body is-kept-shrunk");
      // The circle: hue round it, strength out from the middle; darkened to the colour's brightness.
      const wheel = el("div", "mu-colorcard-wheel");
      const shade = el("div", "mu-colorcard-shade");
      const marker = el("div", "mu-colorcard-marker");
      wheel.append(shade, marker);
      const side = el("div", "mu-colorcard-side");
      // The colour as a bar (over a checkerboard, so what alpha leaves clear shows), the eyedropper at its right.
      const sampleRow = el("div", "mu-colorcard-samplerow");
      const sample = el("div", "mu-colorcard-sample");
      // The shell's eyedropper: its button, and the colour it takes goes through write().
      const dropper = core.eyedropper.button(host, (hex) => write(normalColor(hex) || host.__value || ""), {
        className: "mu-colorcard-dropper",
        isReadonly: () => Boolean(host.__desc.readonly),
      });
      sampleRow.append(sample, dropper);
      const rgbaOf = () => (HEX.test(host.__value || "") ? { rgb: toRgb(host.__value), a: alphaOf(host.__value) } : { rgb: [0, 0, 0], a: 255 });
      // Each channel on the shell's slider (its number pressed takes one typed).
      const sliders = ["r", "g", "b"].map((key) => {
        const row = el("div", `mu-colorcard-slider is-${key}`);
        const name = el("span", "mu-colorcard-channel", { textContent: key.toUpperCase() });
        const slider = card.slider({
          min: 0,
          max: 255,
          step: 1,
          onInput: (n) => {
            const { rgb, a } = rgbaOf();
            rgb["rgb".indexOf(key)] = n;
            write(toHex(rgb, a));
          },
        });
        row.append(name, slider.el);
        side.append(row);
        return { key, row, slider };
      });
      // Alpha: how solid the colour is, 0 (clear) to 255 (solid).
      const alphaRow = el("div", "mu-colorcard-slider is-a");
      const alphaSlider = card.slider({
        min: 0,
        max: 255,
        step: 1,
        onInput: (n) => {
          const { rgb } = rgbaOf();
          write(toHex(rgb, n));
        },
      });
      alphaRow.append(el("span", "mu-colorcard-channel", { textContent: "A" }), alphaSlider.el);
      side.append(alphaRow);
      const alpha = { row: alphaRow, slider: alphaSlider };
      // Brightness: the colour's hue and strength kept, darker or lighter.
      const lightRow = el("div", "mu-colorcard-slider is-light");
      const lightSlider = card.slider({
        min: 0,
        max: 100,
        step: 1,
        onInput: (n) => {
          const { a } = rgbaOf();
          const now = HEX.test(host.__value || "") ? rgbToHsv(toRgb(host.__value)) : null;
          const hs = now && now.v > 0 ? { h: now.h, s: now.s } : host.__hs || { h: 0, s: 0 };
          write(toHex(hsvToRgb({ ...hs, v: n / 100 }), a));
        },
      });
      lightRow.append(el("span", "mu-colorcard-channel", { textContent: t("mu.colorcard.light") }), lightSlider.el);
      side.append(lightRow);
      const light = { row: lightRow, slider: lightSlider };
      const code = el("input", "input mu-colorcard-code", { type: "text", spellcheck: false, maxLength: 9 });
      side.prepend(sampleRow);
      side.append(code);
      body.append(wheel, side);
      host.append(...(parts.head ? [parts.head] : []), body);
      host.__parts = { ...parts, wheel, shade, marker, sample, dropper, sliders, alpha, light, code };

      const write = (hex) => {
        if (host.__desc.readonly || hex === host.__value) return;
        host.__value = hex;
        paint(host, hex);
        onChange(hex);
      };
      // The brightness the circle picks at: the colour's own, or full for none yet / black.
      const pickAt = (event) => {
        const box = wheel.getBoundingClientRect();
        const dx = event.clientX - (box.left + box.width / 2);
        const dy = event.clientY - (box.top + box.height / 2);
        const radius = box.width / 2;
        const s = Math.min(1, Math.hypot(dx, dy) / radius);
        const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
        const now = HEX.test(host.__value || "") ? rgbToHsv(toRgb(host.__value)) : null;
        const v = now && now.v > 0.05 ? now.v : 1;
        write(toHex(hsvToRgb({ h, s, v }), rgbaOf().a));
      };
      wheel.addEventListener("pointerdown", (event) => {
        if (host.__desc.readonly) return;
        event.preventDefault();
        event.stopPropagation();
        wheel.setPointerCapture(event.pointerId);
        pickAt(event);
      });
      wheel.addEventListener("pointermove", (event) => {
        if (wheel.hasPointerCapture(event.pointerId)) pickAt(event);
      });
      code.addEventListener("pointerdown", (event) => event.stopPropagation());
      const fromCode = () => {
        const hex = normalColor(code.value);
        if (hex === null) code.value = host.__value || "";
        else write(hex);
      };
      code.addEventListener("change", fromCode);
      code.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Enter") fromCode();
      });
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      host.__desc = desc;
      const value = normalColor(desc.value) || "";
      host.__value = value;
      const { wheel, sliders, alpha, dropper, code } = host.__parts;
      const readonly = Boolean(desc.readonly);
      host.__port = card.portOf(desc);
      // Shrunk (the shell's size button), the card is its code only: its body stays, the CSS hides the rest.
      if (host.__parts.head) card.syncHead(host, host.__parts, {
        port: host.__port,
        name: desc.label || "",
        sizeKey: `color:${desc.place || desc.key}`,
        presets: readonly ? null : (anchor) => core.openValuePicker(desc, anchor),
      });
      // (Pages site) Headed by the property's own name where it has one ("Start colour", "End colour"), not
      // by the colour type's: two colour cards side by side are told apart.
      const head = host.__parts.label;
      if (head && desc.label && head.textContent !== desc.label) {
        head.textContent = desc.label;
        head.hidden = false;
        head.classList.remove("is-type");
      }
      wheel.classList.toggle("is-readonly", readonly);
      for (const one of sliders) one.slider.disable(readonly);
      alpha.slider.disable(readonly);
      host.__parts.light.slider.disable(readonly);
      dropper.hidden = readonly;
      if (readonly && core.eyedropper.owner() === host) core.eyedropper.stop();
      code.readOnly = readonly;
      code.placeholder = t("mu.tint.default");
      paint(host, value);
      if (host.__parts.head) core.fitCardHead(host.__parts.head);
    },
  };
  return hooks;
}

// colorview: a colour shown, not changed -- the colour as a bar (over a checkerboard, so what alpha leaves clear shows)
// and its code. A card of its own, or a part of the card around it (`inCard`). colorcard is the one that writes it.
function colorview({ core, card }) {
  const { t } = core;
  const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), { className: cls, ...props });
  const hooks = {
    render(desc) {
      const inCard = Boolean(desc.params && desc.params.inCard);
      const host = card.frame("mu-imagecard mu-colorcard mu-colorview", { part: inCard });
      const parts = inCard ? {} : card.buildHead("mu-imagecard");
      const sample = el("div", "mu-colorcard-sample");
      const code = el("span", "mu-colorcard-code is-shown");
      const body = el("div", "mu-colorcard-body");
      body.append(sample, code);
      host.append(...(parts.head ? [parts.head] : []), body);
      host.__parts = { ...parts, sample, code };
      hooks.update(host, desc);
      return host;
    },
    update(host, desc) {
      const hex = normalColor(desc.value) || "";
      const { sample, code } = host.__parts;
      if (host.__parts.head) card.syncHead(host, host.__parts, { port: card.portOf(desc), name: desc.label || "" });
      core.look.set(sample, { "--colorcard-pick": hex || "var(--accent)" });
      sample.classList.toggle("is-default", !hex);
      code.textContent = hex || t("mu.tint.default");
      if (host.__parts.head) core.fitCardHead(host.__parts.head);
    },
  };
  return hooks;
}

export const controls = { colorcard, colorview };
