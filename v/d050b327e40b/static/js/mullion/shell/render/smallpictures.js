/* The pictures of a list, shown small. An <img> holds its picture at the size of its file, however small it is shown: a list
 * of a hundred kept pictures was a hundred full ones, to be decoded and handed to the graphics each time the list came
 * in sight, and no frame was drawn meanwhile. So the page never holds the full ones: each is read and drawn small in a
 * Worker once it comes near the sight, and only the small one is shown. The small one of a kept picture is
 * handed to the server, which keeps it: the next time the page is read nothing has to be drawn. */
import { smallAddress, window } from "./deps.js";

const SIDE = 320; // px: the shorter side of the small one (a tile is at most about 220 across)
const KEPT = 600; // how many small ones are kept
const AT_ONCE = 6; // how many are asked for at a time (those to be drawn are, one after another)
const NEAR = "300px"; // how far out of sight one is asked for
const small = new Map(); // address -> the small one's address, or its own where it is to stay as it is
const shows = new WeakMap(); // <img> -> the address it is to show
const waiting = new Map(); // address -> the <img>s that wait for it, the last asked for at the end
const asked = new Map(); // address -> what to do with the answer
const SHOW_MS = 150; // the ones that are ready are shown together this often: each time is a drawing of the window
const ready = new Set(); // <img>s whose small one is there
let showing = 0;
let worker = null;
let sight = null;

// (Not a GIF, mostly a moving one, nor an SVG, which has no size. One of these that moves stays as it is, below.)
const still = (src) => /\.(png|jpe?g|webp)$/i.test(src) || /^data:image\/(png|jpeg|webp);/i.test(src);

// The Worker's whole program: an address and a side in; out the small picture, or null where it stays as it is (it is
// small already, it moves, or it could not be read). `kept`: where the server keeps the small one, "" where it does not.
function drawing() {
  // ImageDecoder where there is one: Firefox decodes for createImageBitmap by way of the page, holding it for each picture.
  const read = async (blob) => {
    if (!self.ImageDecoder || !(await self.ImageDecoder.isTypeSupported(blob.type))) return blob.type === "image/webp" ? null : createImageBitmap(blob);
    const decoder = new self.ImageDecoder({ type: blob.type, data: await blob.arrayBuffer() });
    try {
      await decoder.tracks.ready;
      return decoder.tracks.selectedTrack.animated ? null : (await decoder.decode()).image;
    } finally {
      decoder.close();
    }
  };
  const draw = async ({ address, kept, side }) => {
    const answer = await self.fetch(address);
    const picture = answer.ok ? await read(await answer.blob()) : null;
    if (!picture) return null;
    try {
      const width = picture.displayWidth || picture.width;
      const height = picture.displayHeight || picture.height;
      const scale = side / Math.min(width, height);
      if (scale > 0.67) return null;
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
      const g = canvas.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const made = await canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
      if (kept && made.type === "image/webp") self.fetch(kept, { method: "POST", body: made }).catch(() => {});
      return made;
    } finally {
      picture.close();
    }
  };
  let line = Promise.resolve(); // one after another: each holds a full picture meanwhile
  self.onmessage = async ({ data }) => {
    let made = null;
    try {
      const there = data.kept ? await self.fetch(data.kept) : null;
      if (there?.status === 200 && there.headers.get("Content-Type") === "image/webp") made = await there.blob();
      else {
        const mine = line.then(() => draw(data));
        line = mine.catch(() => {});
        made = await mine;
      }
    } catch {
      made = null;
    }
    self.postMessage({ src: data.src, made });
  };
}

function start() {
  const address = window.URL.createObjectURL(new window.Blob([`(${drawing})()`], { type: "text/javascript" }));
  worker = new window.Worker(address);
  window.URL.revokeObjectURL(address);
  worker.onmessage = ({ data }) => asked.get(data.src)?.(data.made);
  // (No Worker may be made here: every picture stays as it is.)
  worker.onerror = (event) => {
    event.preventDefault();
    for (const answer of [...asked.values()]) answer(null);
  };
}

function keep(src, address) {
  small.set(src, address);
  if (small.size <= KEPT) return;
  const [oldest, was] = small.entries().next().value;
  small.delete(oldest);
  if (was !== oldest) window.URL.revokeObjectURL(was);
}

function showReady() {
  showing = 0;
  for (const img of ready) if (small.has(shows.get(img))) img.setAttribute("src", small.get(shows.get(img)));
  ready.clear();
}

function next() {
  while (asked.size < AT_ONCE && waiting.size) {
    const [src, images] = [...waiting].at(-1);
    waiting.delete(src);
    // (Gone from the page, or showing another by now.)
    const wanted = () => [...images].filter((img) => img.isConnected && shows.get(img) === src);
    if (!wanted().length) continue;
    asked.set(src, (blob) => {
      asked.delete(src);
      keep(src, blob ? window.URL.createObjectURL(blob) : src);
      for (const img of wanted()) ready.add(img);
      showing ||= window.setTimeout(showReady, SHOW_MS);
      next();
    });
    if (!worker) start();
    const whole = (address) => new window.URL(address, window.location.href).href;
    const kept = smallAddress(src);
    worker.postMessage({ src, address: whole(src), kept: kept && whole(kept), side: SIDE });
  }
}

function inSight(img) {
  const src = shows.get(img);
  if (!src) return;
  if (small.has(src)) {
    img.setAttribute("src", small.get(src));
    return;
  }
  const images = waiting.get(src) || new Set();
  waiting.delete(src);
  waiting.set(src, images.add(img));
  next();
}

/** `img` shows the picture at `src` (none: ""), small. The address given is asked for back with `smallPicture.of(img)`:
 * its own `src` is the small one's, and none until that is there. */
export function smallPicture(img, src) {
  if ((shows.get(img) || "") === (src || "")) return;
  shows.set(img, src || "");
  sight?.unobserve(img);
  if (src && (small.has(src) || !still(src))) {
    img.setAttribute("src", small.get(src) || src);
    return;
  }
  img.removeAttribute("src");
  if (!src) return;
  sight ||= new window.IntersectionObserver((seen) => {
    for (const one of seen) {
      if (!one.isIntersecting) continue;
      sight.unobserve(one.target);
      inSight(one.target);
    }
  }, { rootMargin: NEAR });
  sight.observe(img);
}
smallPicture.of = (img) => shows.get(img) || "";
