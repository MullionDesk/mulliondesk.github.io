/* The clipboard's way where the browser gives no clipboard API (a page opened by an address that is neither
 * localhost nor https): the text is put in an off-screen field, selected and copied as a key press would. It
 * has to run inside the press that asked for it (the browser allows nothing else), so it is not awaited. */
import { document } from "./deps.js";

export function copyThroughPage(text) {
  const field = document.createElement("textarea");
  field.className = "mu-copy-scratch";
  field.value = text;
  field.readOnly = true;
  field.setAttribute("aria-hidden", "true");
  field.tabIndex = -1;
  const before = document.activeElement;
  document.body.append(field);
  field.select();
  let went = false;
  try {
    went = document.execCommand("copy");
  } catch {
    went = false;
  }
  field.remove();
  if (before && typeof before.focus === "function") before.focus();
  return went;
}
