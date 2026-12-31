/* A picture carried where an image size is taken.
 *
 * A picture dropped or linked onto an image size (`image_size`) gives the size it is: its width and
 * height, as they are. The size of a picture is
 * only known once it is loaded, so the conversion answers at once when it has seen the picture and with a promise
 * when it has not (the port waits for it, see writePort in shell/ports).
 */

const SIZES = new Map(); // src -> [width, height]
const LOADING = new Map(); // src -> promise

function load(src) {
  if (!LOADING.has(src)) {
    LOADING.set(
      src,
      new Promise((resolve) => {
        const picture = new Image();
        picture.onload = () => {
          const size = picture.naturalWidth > 0 && picture.naturalHeight > 0 ? [picture.naturalWidth, picture.naturalHeight] : null;
          if (size) SIZES.set(src, size);
          LOADING.delete(src);
          resolve(size);
        };
        picture.onerror = () => {
          LOADING.delete(src);
          resolve(null);
        };
        picture.src = src;
      }),
    );
  }
  return LOADING.get(src);
}

export const actions = {};

export function initialize({ core }) {
  const sizeOf = (src) => {
    if (typeof src !== "string" || !src) return undefined; // no picture: the size stays as it is
    return SIZES.get(src) || load(src);
  };
  // (What is read as a picture -- a list of pictures, a path to a picture file, a run of the history -- is read as its
  // size by way of that picture: the shell finds the way through the conversions.)
  core.registerPortConversion("image", "image_size", sizeOf);
}
