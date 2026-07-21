import { cp, mkdir, rm, writeFile } from "node:fs/promises";

const outputDir = new URL("../dist/", import.meta.url);
const publicDir = new URL("client/", outputDir);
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
await mkdir(publicDir, { recursive: true });

for (const file of files) {
  await cp(new URL(`../${file}`, import.meta.url), new URL(file, publicDir), {
    recursive: true
  });
}

await mkdir(new URL("server/", outputDir), { recursive: true });
await mkdir(new URL(".openai/", outputDir), { recursive: true });
await cp(new URL("../.openai/hosting.json", import.meta.url), new URL(".openai/hosting.json", outputDir));
await writeFile(new URL("server/index.js", outputDir), `export default {
  async fetch(request, env) {
    return env.ASSETS.fetch(request);
  }
};
`);

console.log("Static PWA prepared in dist/.");
