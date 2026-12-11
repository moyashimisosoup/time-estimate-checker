import { defineConfig } from "cf/config";
export default defineConfig({
  worker: {
    name: "tec-local-evaluation",
    entrypoint: "./worker.mjs",
    compatibilityDate: "2026-12-08",
    compatibilityFlags: ["nodejs_compat"]
  }
});
