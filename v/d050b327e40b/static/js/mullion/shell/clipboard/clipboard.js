/* clipboard: the one way to the system clipboard. The browser gives it only
 * to a secure page that has the focus, and may refuse; so a write says whether
 * it went (true / false) instead of throwing, and a caller with nothing to show
 * for a failed copy can ignore it. Plugins have it as the permission
 * clipboard:write (shell/permissions). */
import { navigator } from "./deps.js";

const clip = () => (navigator && navigator.clipboard) || null;

/** Whether this page can write to the clipboard by the browser's API (the fallback may still work). */
export const available = () => Boolean(clip() && typeof clip().writeText === "function");

// The page's own way to copy (render fills it), for where the browser gives no clipboard API: a page opened
// by an address that is not localhost or https (Mullion opened by the PC's IP address on the network).
//   fallback(text) -> true when it went
let environment = { fallback: () => false };
export function connectSlots(slots) {
  environment = slots;
}

/** Writes `text`; resolves true when it went, false when the browser said no. */
export async function writeText(text) {
  const said = String(text ?? "");
  if (available()) {
    try {
      await clip().writeText(said);
      return true;
    } catch {
      // Refused (not focused, no permission): the page's own way is tried below.
    }
  }
  try {
    return Boolean(environment.fallback(said));
  } catch {
    return false;
  }
}
