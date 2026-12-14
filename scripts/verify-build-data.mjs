import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

const dir = resolve(".next");
const root = resolve(".");
const traces = readdirSync(dir, { recursive: true }).filter((file) => file.endsWith(".nft.json"));
assert.ok(traces.length > 0, "No traces found. Run npm run build first.");
for (const file of traces) {
  const path = resolve(dir, file);
  for (const name of JSON.parse(readFileSync(path, "utf8")).files) {
    const asset = resolve(dirname(path), name);
    if (asset.startsWith(root + sep)) {
      const segments = asset.slice(root.length + 1).split(sep);
      assert.ok(!["data", "private", "exports", ".git"].includes(segments[0]), "User data traced: " + asset);
      assert.ok(!segments.at(-1).startsWith(".env") &&
        !["impliedby-catalog.json", "impliedby-nse.config.json"].includes(segments.at(-1)), "Private configuration traced: " + asset);
      assert.ok(!/(?:[.-]snapshot\.json|\.(?:pem|key|gz)|^INTEGRATED_FILING_.*\.html|^BhavCopy_NSE_.*\.(?:csv|zip))$/i.test(segments.at(-1)), "Sensitive asset traced: " + asset);
    }
  }
}
console.log("Checked " + traces.length + " production traces: no private assets.");
