/* Media -- a picture or a video (value type `media`, the library `core.media`).
 *
 *   {kind: "image" | "video", media}
 *
 * `media` is the picture or video (an address, or a data URL). Nothing here draws anything; the control that does is the
 * shell's `mediacard`. */

const isRecord = (value) => !!value && typeof value === "object" && !Array.isArray(value);

// Whether an address is a video's: by its media type, or the extension of the file it was kept as.
export const isVideoMedia = (src) =>
  /^data:video\//i.test(src || "") || /\.(webm|mp4|m4v|mov)($|[?&#])/i.test(src || "");

// The empty one, and what it is when something has been put in.
export function coerceMedia(value) {
  const one = isRecord(value) ? value : {};
  const media = typeof one.media === "string" ? one.media : "";
  if (media) return { kind: isVideoMedia(media) ? "video" : "image", media };
  return { kind: "image", media: "" };
}

export const hasMedia = (value) => Boolean(coerceMedia(value).media);

// What is shown.
export function shownOf(value) {
  const one = coerceMedia(value);
  return { src: one.media, kind: one.kind };
}

// ---- carried and put down -------------------------------------------------
// The kind it is carried as is what is in it: a picture goes where a picture is wanted.
export const portKindOf = (value) => {
  const one = coerceMedia(value);
  return one.media ? one.kind : null;
};
export const portRead = (value) => coerceMedia(value).media;
export const portWrite = (carried, kind) => coerceMedia({ kind: kind === "video" ? "video" : "image", media: String(carried || "") });
