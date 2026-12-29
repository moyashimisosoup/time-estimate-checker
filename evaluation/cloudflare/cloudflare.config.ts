import { defineConfig } from "cf/config";
export default defineConfig({
  worker: {
    name: "tec-local-evaluation",
    entrypoint: "./worker.mjs",
    compatibilityDate: "2026-11-23",
    compatibilityFlags: ["nodejs_compat"]
  }
});
