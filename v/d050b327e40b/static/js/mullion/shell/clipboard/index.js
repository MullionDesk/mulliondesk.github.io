import { connect } from "./deps.js";
import { available, writeText, connectSlots } from "./clipboard.js";
import { clipboardGrants } from "./grants.js";

export default {
  setup(ctx) {
    connect({ env: ctx.use("env") });
    connectSlots({ fallback: ctx.slot("fallback") });
    return { available, writeText, clipboardGrants };
  },
};
