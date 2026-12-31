import { connect } from "./deps.js";
import { diskAddress, extensionOf, isMadeAddress, isPassingPicture, isResultAddress, locate, mediaOfName, smallAddress } from "./media.js";

export default {
  setup(ctx) {
    connect({ server: ctx.use("server") });
    return { extensionOf, mediaOfName, locate, isPassingPicture, isMadeAddress, isResultAddress, diskAddress, smallAddress };
  },
};
