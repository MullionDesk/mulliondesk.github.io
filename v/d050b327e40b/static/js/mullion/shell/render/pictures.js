/* Pictures worked on in the page, for plugins (every item's api.pictures, permissions' BASE):
 * a plugin's scripts do not draw on a canvas of their own (plugins/docsviewer/docs/archive/single-dom-module-proposal.md,
 * stage 6). Each takes a picture as a data URL or an address the page can load, and answers a
 * data URL.
 *
 *   fit(src, { maxChars, sides | shrink, type, quality, background, inline })
 *       src itself when it is short enough; else drawn again smaller until it is: at each of
 *       `sides` (the longer side, px), or from `shrink.from` px down by `shrink.factor` for
 *       `shrink.tries` times. null when none is. `inline`: an address is not short enough --
 *       the picture is drawn, first at its own size, so what comes back is a data URL.
 *   scale(src, { area, step, type, quality, background })
 *       about `area` pixels, each side a multiple of `step` (and at least four of them).
 *   columns(src, count)
 *       the picture cut into `count` equal columns, left to right (PNG).
 *   size(src, { file })
 *       { width, height } of the picture, in pixels (a sandboxed plugin cannot fetch a picture to measure it); with `file`,
 *       `bytes` too: how long its file is (null where it cannot be read).
 *   bytes(src)
 *       the bytes at an address (or a data URL), for a plugin that reads a file itself (a model, a depth mesh): a
 *       sandbox has no network of its own. A refusal of the server says why.
 *   check(src)
 *       src itself, where the caller may read it (a sandboxed plugin is refused the rest: shell/plugins/sandboxguard.js).
 *   resize(blob | address, { maxSide, type, quality })
 *       no side longer than `maxSide`, decoded from the bytes (a hidden window is never drawn,
 *       and a picture decoded through an <img> there waits for it).
 */
import { document, t, window } from "./deps.js";

const load = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t("mu.value.imageFailed")));
    img.src = src;
  });

function draw(source, width, height, { background = null, from = null } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const g = canvas.getContext("2d");
  if (background) {
    g.fillStyle = background;
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  g.imageSmoothingQuality = "high";
  if (from) g.drawImage(source, from.x, from.y, from.w, from.h, 0, 0, canvas.width, canvas.height);
  else g.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const sizeOf = (img) => ({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });

export const pictureTools = Object.freeze({
  async fit(src, { maxChars, sides = null, shrink = null, type = "image/jpeg", quality = 0.9, background = null, inline = false } = {}) {
    const address = Boolean(src) && !String(src).startsWith("data:");
    if (!src || (src.length <= maxChars && !(inline && address))) return src || "";
    let img;
    try {
      img = await load(src);
    } catch {
      return null;
    }
    const { w, h } = sizeOf(img);
    const longest = Math.max(w, h);
    const scales = [
      ...(inline && address ? [1] : []),
      ...(sides
        ? sides.map((side) => Math.min(1, side / longest))
        : Array.from({ length: shrink.tries }, (_, k) => Math.min(1, shrink.from / longest) * shrink.factor ** k)),
    ];
    for (const scale of scales) {
      const out = draw(img, w * scale, h * scale, { background }).toDataURL(type, quality);
      if (out.length <= maxChars) return out;
    }
    return null;
  },
  async scale(src, { area, step = 16, type = "image/png", quality, background = "#ffffff" } = {}) {
    const img = await load(src);
    const { w, h } = sizeOf(img);
    const s = Math.sqrt(area / (w * h));
    const width = Math.max(step * 4, Math.round((w * s) / step) * step);
    const height = Math.max(step * 4, Math.round((h * s) / step) * step);
    return draw(img, width, height, { background }).toDataURL(type, quality);
  },
  async bytes(src) {
    const response = await window.fetch(src);
    if (!response.ok) {
      // The server says why in its answer ({error}): ComfyUI not running, or the file gone from it.
      const said = await response.json().then((body) => (body && body.error ? String(body.error) : ""), () => "");
      throw new Error(`${response.status} ${response.statusText}${said ? ` -- ${said}` : ""}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  },
  async check(src) {
    return src;
  },
  async size(src, { file = false } = {}) {
    const { w, h } = sizeOf(await load(src));
    if (!file) return { width: w, height: h };
    const bytes = await window.fetch(src).then((response) => (response.ok ? response.blob() : null)).then((blob) => (blob ? blob.size : null), () => null);
    return { width: w, height: h, bytes };
  },
  async columns(src, count) {
    const img = await load(src);
    const { w: whole, h } = sizeOf(img);
    const w = Math.floor(whole / count);
    return Array.from({ length: count }, (_, index) => draw(img, w, h, { from: { x: index * w, y: 0, w, h } }).toDataURL("image/png"));
  },
  // (An address is read here: a plugin in a sandbox has no bytes of its own to give.)
  async resize(source, { maxSide, type = "image/jpeg", quality = 0.85 } = {}) {
    const picture = typeof source === "string" ? await load(source) : await createImageBitmap(source);
    const { w, h } = sizeOf(picture);
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const out = draw(picture, w * scale, h * scale).toDataURL(type, quality);
    picture.close?.();
    return out;
  },
});
