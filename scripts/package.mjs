#!/usr/bin/env node
// History Cleaner - distribution packaging script (cross-platform).
// Copies src/ into a clean dist/extension/ tree and builds a Chrome Web
// Store-ready zip. Run with: npm run package

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, "..");

const srcDir = path.join(root, "src");
const distDir = path.join(root, "dist");
const extDir = path.join(distDir, "extension");

// Files that make up the actual extension. Keep in sync with manifest.json.
const EXTENSION_FILES = [
  "manifest.json",
  "background.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "options.html",
  "options.js",
];

const log = (msg) => console.log(msg);

// Read version from the manifest so the zip name never drifts from the source.
const manifest = JSON.parse(
  fs.readFileSync(path.join(srcDir, "manifest.json"), "utf8"),
);
const version = manifest.version;
const zipName = `history-cleaner-v${version}.zip`;
const zipPath = path.join(distDir, zipName);

log(`\nHistory Cleaner - packaging v${version}\n`);

// 1. Clean and recreate the dist tree.
fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(path.join(extDir, "icons"), { recursive: true });

// 2. Copy extension source files, failing loudly if one is missing.
log("Copying extension files...");
for (const file of EXTENSION_FILES) {
  const from = path.join(srcDir, file);
  if (!fs.existsSync(from)) {
    console.error(`  ERROR: missing source file: src/${file}`);
    process.exit(1);
  }
  fs.copyFileSync(from, path.join(extDir, file));
}
fs.cpSync(path.join(srcDir, "icons"), path.join(extDir, "icons"), {
  recursive: true,
});

// 3. Build the extension zip with files at the archive root (not nested under
//    extension/). Excludes macOS cruft. Uses the system `zip`, present on
//    macOS and Linux.
log(`Creating ${zipName}...`);
try {
  execFileSync("zip", ["-r", "-X", zipPath, ".", "-x", "*.DS_Store"], {
    cwd: extDir,
    stdio: "ignore",
  });
} catch {
  console.error(
    "  ERROR: `zip` command not found or failed. Install zip and retry.",
  );
  process.exit(1);
}

// 4. Write a package manifest listing exactly what shipped.
const packagedFiles = [...EXTENSION_FILES, "icons/"].map((f) => `- ${f}`);
fs.writeFileSync(
  path.join(distDir, "PACKAGE_MANIFEST.txt"),
  `EXTENSION PACKAGE CONTENTS\n=========================\n\nFiles in ${zipName}:\n${packagedFiles.join("\n")}\n`,
);

const { size } = fs.statSync(zipPath);
log("\nDistribution package created.");
log(`  Zip:       dist/${zipName} (${(size / 1024).toFixed(1)} KB)`);
log(`  Unpacked:  dist/extension/  (load this folder for testing)`);
log("");
