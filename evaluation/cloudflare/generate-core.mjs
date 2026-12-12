import { readFileSync, writeFileSync } from "node:fs";
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const matches = [...html.matchAll(/<script id="core">([\s\S]*?)<\/script>/g)];
if (matches.length !== 1) throw Error("expected exactly one core");
writeFileSync(new URL("./core.generated.mjs", import.meta.url), matches[0][1] + "\nexport const core = makeCore();\n");
