/* The frame a sandboxed plugin runs behind (sandbox's slot `frame`, plugins/docsviewer/docs/archive/untrusted-plugins-proposal.md §3).
 * Hidden, never drawn in: sandbox="allow-scripts" without allow-same-origin, so its origin is opaque and
 * the page, its storage and the server's /api/ (which refuses Origin null) are out of its reach; the CSP
 * in the document it is given closes the network. */
import { document, window } from "./deps.js";

export function openSandboxFrame(doc) {
  return new Promise((yes, no) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.hidden = true;
    frame.onload = () => {
      frame.onload = null;
      const win = frame.contentWindow;
      if (!win) return no(new Error("the sandbox frame did not open"));
      yes({
        post: (message, transfer = []) => frame.contentWindow?.postMessage(message, "*", transfer),
        remove: () => frame.remove(),
        // A drawing's picture (shell/sandbox, §5.8) is taken only if it is one.
        isPicture: (value) => typeof window.ImageBitmap === "function" && value instanceof window.ImageBitmap,
      });
    };
    frame.srcdoc = String(doc);
    document.body.append(frame);
  });
}
