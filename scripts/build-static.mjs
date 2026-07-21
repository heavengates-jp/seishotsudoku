import { cp, mkdir, rm } from "node:fs/promises";

const outputDir = new URL("../dist/", import.meta.url);
const files = [
  "index.html",
  "install.html",
  "app.js",
  "app-core.js",
  "public-config.js",
  "sw.js",
  "sw-utils.js",
  "manifest.webmanifest",
  "icons",
  "data"
];

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });

for (const file of files) {
  await cp(new URL(`../${file}`, import.meta.url), new URL(file, outputDir), {
    recursive: true
  });
}

console.log("Static PWA prepared in dist/.");
