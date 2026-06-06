// Quick sanity check: manifest is valid JSON and icons are real PNGs.
// Run: npm run validate
const fs = require("fs");
const path = require("path");

const srcDir = path.join(__dirname, "..", "src");
const manifest = JSON.parse(fs.readFileSync(path.join(srcDir, "manifest.json"), "utf8"));
console.log("manifest OK:", manifest.name, manifest.version);

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
for (const size of [16, 48, 128]) {
  const file = path.join(srcDir, "icons", `icon${size}.png`);
  const buf = fs.readFileSync(file);
  const ok = buf.subarray(0, 8).equals(SIG);
  console.log(`icon${size}.png:`, ok ? "valid PNG" : "BAD", `(${buf.length} bytes)`);
  if (!ok) process.exit(1);
}
console.log("ALL_OK");
