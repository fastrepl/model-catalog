// Merges the synced upstream catalog, the curated overlays and the per-app
// lists into the published manifest.
import { mkdir, readFile, writeFile } from "node:fs/promises";

const catalog = new URL("../catalog/", import.meta.url);
const readJson = async (name) => JSON.parse(await readFile(new URL(name, catalog), "utf8"));

const EMPTY_MODEL = {
  zdr: {},
  route_efforts: {},
  status: "ga",
  tier: null,
  capabilities: [],
  efforts: null,
  context_tokens: null,
  max_output_tokens: null,
  resolves: null,
  stt: null,
  price: null,
  source_url: null,
  deprecated: null,
  retired: null,
};

const SYNCED_ROUTES = ["openrouter", "vercel"];

export function applyOverlay(models, entry, file) {
  const current = models.get(entry.id);
  if (!current) {
    for (const field of ["kind", "vendor", "label"]) {
      if (!entry[field]) throw new Error(`${file}: new model ${entry.id} needs \`${field}\``);
    }
    models.set(entry.id, { ...EMPTY_MODEL, ...entry, route_ids: { ...entry.route_ids } });
    return;
  }
  if (entry.kind && entry.kind !== current.kind) {
    throw new Error(`${file}: ${entry.id} is ${current.kind} upstream, not ${entry.kind}`);
  }
  // The sync decides whether OpenRouter and the Gateway still serve a synced
  // model, so an overlay can't bring back a route it dropped.
  const route_ids = { ...current.route_ids, ...entry.route_ids };
  const dropped = SYNCED_ROUTES.filter((route) => route in current.route_ids && !current.route_ids[route]);
  for (const route of dropped) route_ids[route] = null;
  const stt = entry.stt && {
    ...entry.stt,
    mode_ids: Object.fromEntries(Object.entries(entry.stt.mode_ids ?? {}).filter(([route]) => !dropped.includes(route))),
  };
  models.set(entry.id, {
    ...current,
    ...entry,
    ...(stt && { stt }),
    route_ids,
    zdr: { ...current.zdr, ...entry.zdr },
    route_efforts: { ...current.route_efforts, ...entry.route_efforts },
  });
}

export async function buildManifest({ generatedAt } = {}) {
  const [synced, sttOverlay, llmOverlay, providers, apps] = await Promise.all([
    readJson("synced.json"),
    readJson("stt-overlay.json"),
    readJson("llm-overlay.json"),
    readJson("providers.json"),
    readJson("apps.json"),
  ]);

  const models = new Map(synced.models.map((m) => [m.id, m]));
  for (const entry of llmOverlay) applyOverlay(models, entry, "llm-overlay.json");
  for (const entry of sttOverlay) applyOverlay(models, entry, "stt-overlay.json");

  const appIds = Object.keys(apps);
  for (const app of appIds) {
    for (const id of apps[app].listed) {
      if (!models.has(id)) throw new Error(`apps.json: ${app} lists unknown model ${id}`);
    }
  }

  const listed = Object.fromEntries(appIds.map((app) => [app, new Set(apps[app].listed)]));
  const out = [...models.values()]
    .map((m) => ({
      ...m,
      route_ids: m.kind === "llm" ? { openrouter: null, ...m.route_ids } : m.route_ids,
      listed: Object.fromEntries(appIds.map((app) => [app, listed[app].has(m.id)])),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const newestSync = synced.sources.map((s) => s.fetched_at).sort().at(-1);
  return {
    schema_version: 1,
    generated_at: generatedAt ?? newestSync,
    sources: [
      ...synced.sources,
      { id: "llm-overlay", url: "catalog/llm-overlay.json", fetched_at: null },
      { id: "stt-overlay", url: "catalog/stt-overlay.json", fetched_at: null },
    ],
    providers,
    models: out,
    defaults: Object.fromEntries(appIds.map((app) => [app, apps[app].defaults])),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const generatedAt = process.env.GENERATED_AT || undefined;
  const manifest = await buildManifest({ generatedAt });
  const dir = new URL("../dist/v1/", import.meta.url);
  await mkdir(dir, { recursive: true });
  const body = JSON.stringify(manifest);
  await writeFile(new URL("manifest.json", dir), body);
  const stamp = manifest.generated_at.replace(/[:]/g, "");
  await writeFile(new URL(`manifest-${stamp}.json`, dir), body);
  console.log(`dist/v1/manifest.json: ${manifest.models.length} models, ${body.length} bytes`);
}
