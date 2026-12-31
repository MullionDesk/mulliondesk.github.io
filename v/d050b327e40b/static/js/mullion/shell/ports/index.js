import { connect } from "./deps.js";
import * as all from "./links.js";

const { connectEvents, registerWithOthers, carryOnSwitch, ...api } = all;

export default {
  setup(ctx) {
    connect({ registry: ctx.use("registry"), layout: ctx.use("layout"), items: ctx.use("items"), carry: ctx.use("carry"), values: ctx.use("values") });
    connectEvents(ctx.emitter());
    // A mode switched: what the new mode carries over from the old one is pasted in (links.js carryOnSwitch).
    ctx.on("values", "changed", carryOnSwitch);
    registerWithOthers();
    return { ...api };
  },
};
