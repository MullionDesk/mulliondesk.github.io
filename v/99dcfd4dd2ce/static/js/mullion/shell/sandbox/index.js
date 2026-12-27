import { connect } from "./deps.js";
import { createSandbox } from "./sandbox.js";
import { lazySandbox, sandboxMemory, sandboxVersion } from "./lazy.js";

export default {
  setup(ctx) {
    connect({
      frame: ctx.slot("frame", () => Promise.reject(new Error("sandbox: no page to make a frame in"))),
    }, ctx.use("registry"));
    // lazySandbox: the same object as createSandbox answers, started when it is used (lazy.js).
    return { createSandbox, lazySandbox: (args, options) => lazySandbox(args, { create: createSandbox, ...options }), sandboxMemory, sandboxVersion };
  },
};
