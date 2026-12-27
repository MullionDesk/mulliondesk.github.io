import { CONTRACT, backend, connect, endRun, hasService, fetch, fetchJSON, qs, relay, resumeRun, runTask, settings, startTask } from "./server.js";
import { serverGrants } from "./grants.js";
import { takePage } from "./page.js";

export default {
  setup(ctx) {
    connect(ctx.emitter(), ctx.slot("problem"), ctx.use("preload"), ctx.slot("otherData", () => {}));
    return { fetchJSON, fetch, qs, relay, startTask, runTask, resumeRun, endRun, settings, backend, hasService, CONTRACT, serverGrants, takePage };
  },
};
