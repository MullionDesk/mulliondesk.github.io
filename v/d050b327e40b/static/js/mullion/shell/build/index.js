import { connect } from "./registry.js";
import { API_VERSION, apiProblem, buildPlugin, contributedBy, contributedTo, contributorsTo } from "./build.js";
import { registerService } from "./action-registry.js";
import { hooksPending } from "./declared-hooks.js";
import { noteChanged } from "./compile-item.js";
import { pluginName } from "./reads.js";

export default {
  setup(ctx) {
    connect(ctx.use("registry"), ctx.use("values"), ctx.use("media"));
    ctx.on("values", "changed", ({ itemId }) => noteChanged(itemId));
    return { API_VERSION, apiProblem, buildPlugin, contributedBy, contributedTo, contributorsTo, registerService, hooksPending, pluginName };
  },
};
