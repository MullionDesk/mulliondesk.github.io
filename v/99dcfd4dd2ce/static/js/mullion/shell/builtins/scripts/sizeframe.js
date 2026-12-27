/* The image size (value type `image_size`, types/image_size.json) and its frame (control `sizeframe`, declared in
 * controls/sizeframe.json).
 *
 * The preview of an image size: a frame of its shape, as large as the room lets it
 * be, with its width × height in it and its aspect ratio and pixel count under that. Drawn on the shell's
 * canvas; it touches no element of the page.
 *
 * The aspect ratio's words are worked out in ratio.js, which the image size editor (plugins/imagesize) takes
 * in as the library core.ratio, so it says a ratio the same way.
 */

import { ratioText } from "./ratio.js";

const HEIGHT = 200;

let core;
export function initialize(api) {
  core = api.core;
}

// How an image size reads, and how the picker groups the ones it holds: by the shape they have.
export const types = {
  image_size: {
    format: (value) => (Array.isArray(value) ? `${value[0]} × ${value[1]}` : ""),
    groups: {
      of: (value) => {
        const [w, h] = Array.isArray(value) ? value.map(Number) : [0, 0];
        if (!w || !h) return "";
        return core.t(w === h ? "mu.orientation.square" : w < h ? "mu.orientation.portrait" : "mu.orientation.landscape");
      },
    },
  },
};

const sizeOf = (value) => {
  const [w, h] = Array.isArray(value) ? value.map(Number) : [0, 0];
  return [w > 0 ? w : 0, h > 0 ? h : 0];
};

export const canvases = {
  sizeframe: {
    attach(surface) {
      surface.setHeight(HEIGHT);
    },
    draw(surface) {
      // Said again at every draw: a card the frame is put in may have given the box a shape of its own.
      surface.setHeight(HEIGHT);
      const { width, height, ratio } = surface.size;
      const theme = surface.theme();
      const g = surface.canvas.getContext("2d");
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, width, height);
      const [w, h] = sizeOf(surface.value);
      if (!w || !h) {
        surface.setNote("—");
        return;
      }
      surface.setNote("");
      const small = theme.fontSize;
      const pad = 8;
      // The two lines under the frame: width × height, then the ratio, its decimal and the pixel count.
      const under = small * 3.2;
      const roomW = Math.max(1, width - 2 * pad);
      const roomH = Math.max(1, height - 2 * pad - under);
      const scale = Math.min(roomW / w, roomH / h);
      const fw = Math.max(2, w * scale);
      const fh = Math.max(2, h * scale);
      const x = (width - fw) / 2;
      const y = pad + (roomH - fh) / 2;

      g.fillStyle = theme.accent;
      g.globalAlpha = 0.08;
      g.fillRect(x, y, fw, fh);
      g.globalAlpha = 1;
      g.strokeStyle = theme.accent;
      g.lineWidth = 1.5;
      g.strokeRect(x + 0.75, y + 0.75, fw - 1.5, fh - 1.5);

      // Its middle lines, faint: where the centre of the picture falls.
      g.strokeStyle = theme.border;
      g.lineWidth = 1;
      g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(x + fw / 2, y + 2);
      g.lineTo(x + fw / 2, y + fh - 2);
      g.moveTo(x + 2, y + fh / 2);
      g.lineTo(x + fw - 2, y + fh / 2);
      g.stroke();
      g.setLineDash([]);

      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `600 ${small * 1.1}px ${theme.mono}`;
      g.fillStyle = theme.fg;
      g.fillText(`${w} × ${h}`, width / 2, height - pad - under + small * 0.6);
      g.font = `${small}px ${theme.sans}`;
      g.fillStyle = theme.muted;
      g.fillText(`${ratioText(w, h)}  ·  ${(w / h).toFixed(3)}  ·  ${((w * h) / 1e6).toFixed(2)} MP`, width / 2, height - pad - small * 0.6);
    },
  },
};
