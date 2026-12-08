// Validates the built manifest against the JSON Schema and the rules the
// schema can't express. `--online` also checks that every listed model still
// resolves on the live OpenRouter and Vercel catalogs.
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { buildManifest } from "./build.mjs";

export const MAX_BYTES = 1024 * 1024;
const PUBLISHED_URL = "https://fastrepl.github.io/model-catalog/v1/manifest.json";
const ROUTE_ONLY_KEYS = new Set(["vercel"]);

export function checkRules(manifest) {
  const errors = [];
  const fail = (msg) => errors.push(msg);

  const providers = new Map();
  for (const p of manifest.providers) {
    if (providers.has(p.id)) fail(`duplicate provider ${p.id}`);
    providers.set(p.id, p);
    for (const kind of ["llm", "stt"]) {
      if (p.kinds.includes(kind) !== Boolean(p[kind])) fail(`provider ${p.id}: \`kinds\` and \`${kind}\` disagree`);
    }
    if (p.subscription_twin && !manifest.providers.some((q) => q.id === p.subscription_twin)) {
      fail(`provider ${p.id}: unknown subscription_twin ${p.subscription_twin}`);
    }
  }

  const models = new Map();
  for (const m of manifest.models) {
    if (models.has(m.id)) fail(`duplicate model ${m.id}`);
    models.set(m.id, m);
  }

  for (const m of manifest.models) {
    for (const route of Object.keys(m.route_ids)) {
      if (ROUTE_ONLY_KEYS.has(route)) continue;
      const p = providers.get(route);
      if (!p) fail(`model ${m.id}: unknown route ${route}`);
      else if (!p.kinds.includes(m.kind)) fail(`model ${m.id}: provider ${route} has no ${m.kind}`);
    }
    for (const route of Object.keys(m.zdr)) {
      if (!(route in m.route_ids)) fail(`model ${m.id}: zdr for missing route ${route}`);
    }
    for (const route of Object.keys(m.route_efforts)) {
      if (!m.route_ids[route]) fail(`model ${m.id}: route_efforts for a route that does not serve it: ${route}`);
    }
    if (m.kind === "llm" && !("openrouter" in m.route_ids)) fail(`model ${m.id}: LLM models carry route_ids.openrouter`);
    if (m.kind === "llm" && m.stt) fail(`model ${m.id}: LLM model with stt fields`);
    for (const route of Object.keys(m.stt?.mode_ids ?? {})) {
      if (!m.route_ids[route]) fail(`model ${m.id}: mode_ids for missing route ${route}`);
    }
    if (m.deprecated?.replaced_by && !models.has(m.deprecated.replaced_by)) {
      fail(`model ${m.id}: replaced_by unknown model ${m.deprecated.replaced_by}`);
    }
    if (m.retired) {
      for (const [app, listed] of Object.entries(m.listed)) {
        if (listed) fail(`model ${m.id}: retired since ${m.retired.since} but listed for ${app}`);
      }
    }
    if (m.kind === "llm" && m.listed.char && !(m.route_ids.openrouter && m.zdr.openrouter)) {
      fail(`model ${m.id}: listed for char without an OpenRouter ZDR route`);
    }
    if (m.kind === "llm" && m.listed.anarlog && m.route_ids.anarlog) {
      const served = (target) => target && !target.retired && target.route_ids.openrouter && target.zdr.openrouter;
      const regions = [m.route_ids.openrouter ? m : models.get(m.resolves?.global)];
      for (const [region, id] of Object.entries(m.resolves ?? {})) {
        if (region !== "global" && id) regions.push(models.get(id));
      }
      for (const target of regions) {
        const resolved = target?.route_ids.openrouter ? target : models.get(target?.resolves?.global);
        if (!(served(target) || served(resolved))) {
          fail(`model ${m.id}: hosted Anarlog model without an OpenRouter ZDR route${target && target !== m ? ` (resolves to ${target.id})` : ""}`);
        }
      }
    }
  }

  // A default must be a served model of the slot's kind, offered in the slot's mode.
  const offers = (m, provider, model, kind, mode) =>
    m.kind === kind && m.route_ids[provider] === model && (!mode || m.stt?.mode_ids?.[provider]?.[mode] !== null);
  const resolves = (provider, model, kind, mode) =>
    manifest.models.some((m) => !m.retired && offers(m, provider, model, kind, mode));
  const retiredOnly = (provider, model, kind) =>
    !resolves(provider, model, kind) && manifest.models.some((m) => m.retired && offers(m, provider, model, kind));
  const slots = { llm: ["llm"], stt_live: ["stt", "live"], stt_recorded: ["stt", "recorded"], stt_fallback: ["stt"] };
  for (const [app, d] of Object.entries(manifest.defaults)) {
    for (const [key, [kind, mode]] of Object.entries(slots)) {
      const ref = d[key];
      if (ref && !resolves(ref.provider, ref.model, kind, mode)) fail(`defaults.${app}.${key}: ${ref.provider} serves no model ${ref.model}`);
    }
    for (const [pid, byKind] of Object.entries(d.providers ?? {})) {
      const p = providers.get(pid);
      if (!p) {
        fail(`defaults.${app}.providers: unknown provider ${pid}`);
        continue;
      }
      for (const [kind, model] of Object.entries(byKind)) {
        if (!model) continue;
        if (!p[kind]) fail(`defaults.${app}.providers.${pid}: provider has no ${kind}`);
        else if (p[kind].model_source === "catalog" && !resolves(pid, model, kind)) {
          fail(`defaults.${app}.providers.${pid}.${kind}: ${model} is not served in the catalog`);
        } else if (retiredOnly(pid, model, kind)) {
          fail(`defaults.${app}.providers.${pid}.${kind}: ${model} is retired`);
        }
      }
    }
  }

  const bytes = Buffer.byteLength(JSON.stringify(manifest));
  if (bytes > MAX_BYTES) fail(`manifest is ${bytes} bytes, over the ${MAX_BYTES}-byte cap`);
  return errors;
}

export async function checkSchema(manifest) {
  const schema = JSON.parse(await readFile(new URL("../schema/manifest.v1.schema.json", import.meta.url), "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  if (validate(manifest)) return [];
  return validate.errors.slice(0, 50).map((e) => `${e.instancePath || "/"} ${e.message}`);
}

async function liveIds() {
  const get = async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return (await res.json()).data.map((m) => m.id);
  };
  const [or, orStt, vercel] = await Promise.all([
    get("https://openrouter.ai/api/v1/models"),
    get("https://openrouter.ai/api/v1/models?output_modalities=transcription"),
    get("https://ai-gateway.vercel.sh/v1/models"),
  ]);
  return { openrouter: new Set([...or, ...orStt]), vercel: new Set(vercel) };
}

// Ids are never deleted: every id already published must still be in the manifest.
export function checkPublished(manifest, published) {
  const ids = new Set(manifest.models.map((m) => m.id));
  return published.models
    .filter((m) => !ids.has(m.id))
    .map((m) => `model ${m.id}: published, so it can't be deleted; mark it retired instead`);
}

async function published() {
  const res = await fetch(`${PUBLISHED_URL}?at=${Date.now()}`, { signal: AbortSignal.timeout(60_000) });
  if (res.status === 404) return { models: [] };
  if (!res.ok) throw new Error(`${PUBLISHED_URL}: HTTP ${res.status}`);
  return res.json();
}

export async function checkOnline(manifest) {
  const live = await liveIds();
  const errors = checkPublished(manifest, await published());
  for (const m of manifest.models) {
    if (!Object.values(m.listed).some(Boolean)) continue;
    for (const route of ["openrouter", "vercel"]) {
      const id = m.route_ids[route];
      if (id && !live[route].has(id)) errors.push(`model ${m.id}: listed, but ${route} no longer serves ${id}`);
    }
  }
  return errors;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const manifest = await buildManifest();
  const errors = [...(await checkSchema(manifest)), ...checkRules(manifest)];
  if (process.argv.includes("--online")) errors.push(...(await checkOnline(manifest)));
  for (const e of errors) console.error(e);
  if (errors.length) process.exit(1);
  console.log(`valid: ${manifest.providers.length} providers, ${manifest.models.length} models`);
}
