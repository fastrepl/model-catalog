// Assembles the GitHub Pages site: the current manifest, every earlier
// version (copied back from the live site so deploys never drop one), an
// index of versions, and the schema at its $id URL.
import { createHash } from "node:crypto";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { buildManifest } from "./build.mjs";
import { checkRules, checkSchema } from "./validate.mjs";

const SITE_URL = process.env.SITE_URL ?? "https://fastrepl.github.io/model-catalog";

const sha256 = (body) => createHash("sha256").update(body).digest("hex");
const withoutStamp = (m) => JSON.stringify({ ...m, generated_at: null });

// The query string skips the Pages CDN cache, so a publish right after
// another one reads the index that publish deployed.
async function fetchLive(path) {
  const res = await fetch(`${SITE_URL}/${path}?at=${Date.now()}`, { signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}

// Every published version with its body. Only a site with nothing published
// starts empty; a missing or stale index fails instead of dropping versions.
export async function publishedVersions(fetchLive) {
  const [index, live] = await Promise.all([fetchLive("v1/index.json"), fetchLive("v1/manifest.json")]);
  if (!index) {
    if (live) throw new Error("v1/index.json is missing but v1/manifest.json is published");
    return [];
  }
  const versions = JSON.parse(index).versions;
  if (live && sha256(live) !== versions.at(-1)?.sha256) {
    throw new Error("v1/index.json is stale: its latest version isn't the published v1/manifest.json");
  }
  return Promise.all(
    versions.map(async (v) => {
      const body = await fetchLive(`v1/${v.file}`);
      if (body == null || sha256(body) !== v.sha256) throw new Error(`v1/${v.file} is missing or changed on the live site`);
      return { ...v, body };
    }),
  );
}

// Adds `manifest` as a new version unless it only differs from the latest by
// its timestamp. File names carry the content hash, so two manifests built
// in the same second never share a URL.
export function addVersion(versions, manifest) {
  const latest = versions.at(-1);
  if (latest && withoutStamp(JSON.parse(latest.body)) === withoutStamp(manifest)) return versions;
  const body = JSON.stringify(manifest);
  const hash = sha256(body);
  const file = `manifest-${manifest.generated_at.replace(/:/g, "")}-${hash.slice(0, 12)}.json`;
  if (versions.some((v) => v.file === file)) throw new Error(`v1/${file} is already published`);
  return [...versions, { generated_at: manifest.generated_at, file, sha256: hash, bytes: Buffer.byteLength(body), body }];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const generatedAt = process.env.GENERATED_AT;
  if (!generatedAt) throw new Error("GENERATED_AT is required (the commit time, in UTC)");
  const manifest = await buildManifest({ generatedAt });
  const errors = [...(await checkSchema(manifest)), ...checkRules(manifest)];
  if (errors.length) throw new Error(`refusing to publish an invalid manifest:\n${errors.join("\n")}`);

  const before = await publishedVersions(fetchLive);
  const versions = addVersion(before, manifest);
  const site = new URL("../site/", import.meta.url);
  const v1 = new URL("v1/", site);
  await mkdir(v1, { recursive: true });
  for (const v of versions) await writeFile(new URL(v.file, v1), v.body);
  await writeFile(new URL("manifest.json", v1), versions.at(-1).body);
  const index = versions.map(({ body, ...v }) => v);
  await writeFile(new URL("index.json", v1), `${JSON.stringify({ latest: index.at(-1).file, versions: index }, null, 2)}\n`);
  await mkdir(new URL("schema/", site), { recursive: true });
  await copyFile(new URL("../schema/manifest.v1.schema.json", import.meta.url), new URL("schema/manifest.v1.schema.json", site));
  await writeFile(new URL(".nojekyll", site), "");
  console.log(versions === before ? "manifest unchanged; republishing the same version" : `published ${versions.at(-1).file}`);
}
