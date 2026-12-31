import config from "./google-config.mjs";
import {startGoogleSync} from "./sync/google-entry.mjs";
// The timer and the records work without sync, so a failure here only leaves the cloud button out.
startGoogleSync(config).catch(()=>console.warn("sync is not available"));
