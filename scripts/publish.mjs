// Assembles the GitHub Pages site: the current manifest, every earlier
// version (copied back from the live site so deploys never drop one), an
// index of versions, and the schema at its $id URL.
import { createHash } from "node:crypto";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { buildManifest } from "./build.mjs";
import { checkRules, checkSchema } from "./validate.mjs";

const SITE_URL = process.env.SITE_URL ?? "https://fastrepl.github.io/model-catalog";
const site = new URL("../site/", import.meta.url);
const v1 = new URL("v1/", site);

const sha256 = (body) => createHash("sha256").update(body).digest("hex");
const withoutStamp = (m) => JSON.stringify({ ...m, generated_at: null });

async function fetchLive(path) {
  const res = await fetch(`${SITE_URL}/${path}`, { signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}

const generatedAt = process.env.GENERATED_AT;
if (!generatedAt) throw new Error("GENERATED_AT is required (the commit time, in UTC)");
const manifest = await buildManifest({ generatedAt });
const errors = [...(await checkSchema(manifest)), ...checkRules(manifest)];
if (errors.length) throw new Error(`refusing to publish an invalid manifest:\n${errors.join("\n")}`);

await mkdir(v1, { recursive: true });
const liveIndex = await fetchLive("v1/index.json");
const versions = liveIndex ? JSON.parse(liveIndex).versions : [];
let latest = null;
for (const v of versions) {
  const body = await fetchLive(`v1/${v.file}`);
  if (body == null || sha256(body) !== v.sha256) throw new Error(`v1/${v.file} is missing or changed on the live site`);
  await writeFile(new URL(v.file, v1), body);
  latest = body;
}

const body = JSON.stringify(manifest);
const unchanged = latest && withoutStamp(JSON.parse(latest)) === withoutStamp(manifest);
const current = unchanged ? latest : body;
if (!unchanged) {
  const file = `manifest-${generatedAt.replace(/:/g, "")}.json`;
  await writeFile(new URL(file, v1), body);
  versions.push({ generated_at: generatedAt, file, sha256: sha256(body), bytes: Buffer.byteLength(body) });
}
await writeFile(new URL("manifest.json", v1), current);
await writeFile(new URL("index.json", v1), `${JSON.stringify({ latest: versions.at(-1)?.file ?? null, versions }, null, 2)}\n`);
await mkdir(new URL("schema/", site), { recursive: true });
await copyFile(new URL("../schema/manifest.v1.schema.json", import.meta.url), new URL("schema/manifest.v1.schema.json", site));
await writeFile(new URL(".nojekyll", site), "");
console.log(unchanged ? "manifest unchanged; republishing the same version" : `published ${versions.at(-1).file}`);
