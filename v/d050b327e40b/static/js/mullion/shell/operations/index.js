import { connect, connectNotice } from "./deps.js";
import * as all from "./operations.js";
import { operationsGrants } from "./grants.js";

const { connectEvents, createHistory, ...api } = all;

export default {
  setup(ctx) {
    connect({ server: ctx.use("server"), layout: ctx.use("layout"), items: ctx.use("items"), apps: ctx.use("apps"), history: ctx.use("history"), registry: ctx.use("registry"), values: ctx.use("values") });
    connectEvents(ctx.emitter());
    // What operations asks of others is a slot each, filled by render (or boot); until then the default answers.
    for (const kind of ["halted", "resizing", "deferring", "settle"]) all.operationsHooks[kind] = ctx.slot(kind, all.operationsHooks[kind]);
    connectNotice(ctx.slot("notice"));
    createHistory();
    return { ...api, operationsGrants };
  },
};
