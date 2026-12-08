// Fetches the public OpenRouter and Vercel AI Gateway catalogs and rewrites
// catalog/synced.json. Curated facts live in the overlays and apps.json, so
// this file is never edited by hand.
import { readFile, writeFile } from "node:fs/promises";

const SOURCES = {
  openrouter: "https://openrouter.ai/api/v1/models",
  openrouter_stt: "https://openrouter.ai/api/v1/models?output_modalities=transcription",
  openrouter_zdr: "https://openrouter.ai/api/v1/endpoints/zdr",
  vercel: "https://ai-gateway.vercel.sh/v1/models",
};

// Vercel's vendor prefixes that differ from OpenRouter's.
const VERCEL_VENDOR = {
  alibaba: "qwen",
  bytedance: "bytedance-seed",
  meta: "meta-llama",
  mistral: "mistralai",
  particle: "particle-ai",
  spacexai: "x-ai",
  zai: "z-ai",
};

// Same model under ids that differ by more than punctuation.
const VERCEL_SAME_AS = {
  "mistral/voxtral-mini-transcribe-3": "mistralai/voxtral-mini-transcribe-3-0",
  "mistral/voxtral-small-transcribe-3": "mistralai/voxtral-small-transcribe-3-0",
};

const OUTPUT = new URL("../catalog/synced.json", import.meta.url);

const PREVIEW = /(preview|alpha|beta|experimental)/i;

const EFFORT_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
const effortRank = (e) => (EFFORT_ORDER.includes(e) ? EFFORT_ORDER.indexOf(e) : EFFORT_ORDER.length);
const sortEfforts = (efforts) => [...efforts].sort((a, b) => effortRank(a) - effortRank(b));

// Vercel lists reasoning as a `toggle` and/or an `effort` option with its values.
function vercelEfforts(v) {
  return sortEfforts(v.reasoning_options?.find((o) => o.type === "effort")?.values ?? []);
}

async function getJson(url) {
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

const perMillion = (v) => (v == null || v === "" ? null : round(Number(v) * 1e6));
const round = (n) => Math.round(n * 1e6) / 1e6;
const slugKey = (id) => id.replace(/^~/, "").toLowerCase().replace(/[^a-z0-9/]/g, "");
const stripVendor = (name) => name.replace(/^[^:]+:\s*/, "");

function canonicalVercelId(id) {
  if (VERCEL_SAME_AS[id]) return VERCEL_SAME_AS[id];
  const [vendor, ...rest] = id.split("/");
  return `${VERCEL_VENDOR[vendor] ?? vendor}/${rest.join("/")}`;
}

function status(id, name) {
  return PREVIEW.test(id) || PREVIEW.test(name) ? "preview" : "ga";
}

// OpenRouter sends an ISO date; Vercel sends epoch milliseconds.
function deprecated(date) {
  if (!date) return null;
  const day = typeof date === "number" ? new Date(date).toISOString() : date;
  return { replaced_by: null, since: null, removal_date: day.slice(0, 10) };
}

function openrouterLlm(m, zdr) {
  const input = m.architecture?.input_modalities ?? [];
  const params = m.supported_parameters ?? [];
  const capabilities = ["chat"];
  if (input.includes("image")) capabilities.push("vision");
  if (input.includes("audio")) capabilities.push("audio");
  if (params.includes("tools")) capabilities.push("tools");
  if (params.includes("structured_outputs")) capabilities.push("json_schema");
  const zdrId = m.alias_target?.slug ?? m.id;
  return {
    id: m.id,
    kind: "llm",
    vendor: m.id.replace(/^~/, "").split("/")[0],
    label: stripVendor(m.name),
    route_ids: { openrouter: m.id, vercel: null },
    zdr: { openrouter: zdr.has(zdrId), vercel: false },
    route_efforts: { openrouter: sortEfforts(m.reasoning?.supported_efforts ?? []) },
    status: status(m.id, m.name),
    tier: null,
    capabilities,
    efforts: m.reasoning?.supported_efforts ?? null,
    context_tokens: m.context_length || null,
    max_output_tokens: m.top_provider?.max_completion_tokens || null,
    resolves: m.alias_target ? { global: m.alias_target.slug, eu: null } : null,
    stt: null,
    // Routers price per request and report -1.
    price:
      Number(m.pricing?.prompt) < 0 || Number(m.pricing?.completion) < 0
        ? null
        : {
            unit: "usd_per_mtok",
            route: "openrouter",
            input: perMillion(m.pricing?.prompt) ?? 0,
            output: perMillion(m.pricing?.completion) ?? 0,
            audio_input: perMillion(m.pricing?.audio),
            cache_read: perMillion(m.pricing?.input_cache_read),
          },
    source_url: `https://openrouter.ai/${m.id}`,
    deprecated: deprecated(m.expiration_date),
    retired: null,
  };
}

// OpenRouter prices most transcription models per second of audio in
// `prompt`, but some per token; only the unambiguous per-second ones count.
function openrouterSttPrice(m) {
  const prompt = Number(m.pricing?.prompt);
  const completion = Number(m.pricing?.completion);
  if (!(prompt > 0) || completion !== 0 || prompt >= 0.01) return null;
  return { unit: "usd_per_hour", route: "openrouter", amount: round(prompt * 3600), until: null };
}

function openrouterStt(m, zdr) {
  return {
    id: m.id,
    kind: "stt",
    vendor: m.id.split("/")[0],
    label: stripVendor(m.name),
    route_ids: { openrouter: m.id, vercel: null },
    zdr: { openrouter: zdr.has(m.id), vercel: false },
    route_efforts: {},
    status: status(m.id, m.name),
    tier: null,
    capabilities: [],
    efforts: null,
    context_tokens: null,
    max_output_tokens: null,
    resolves: null,
    stt: null,
    price: openrouterSttPrice(m),
    source_url: `https://openrouter.ai/${m.id}`,
    deprecated: deprecated(m.expiration_date),
    retired: null,
  };
}

export function vercelModel(v, kind) {
  const id = canonicalVercelId(v.id);
  const input = v.modalities?.input ?? [];
  const tags = v.tags ?? [];
  const capabilities = kind === "llm" ? ["chat"] : [];
  if (kind === "llm") {
    if (input.includes("image") || tags.includes("vision")) capabilities.push("vision");
    if (input.includes("audio")) capabilities.push("audio");
    if (tags.includes("tool-use")) capabilities.push("tools");
    if (tags.includes("structured-output")) capabilities.push("json_schema");
  }
  const perSecond = Number(v.pricing?.transcription_duration_cost_per_second);
  const price =
    kind === "stt"
      ? perSecond > 0
        ? { unit: "usd_per_hour", route: "vercel", amount: round(perSecond * 3600), until: null }
        : null
      : {
          unit: "usd_per_mtok",
          route: "vercel",
          input: perMillion(v.pricing?.input) ?? 0,
          output: perMillion(v.pricing?.output) ?? 0,
          audio_input: perMillion(v.pricing?.audio_input_token_cost),
          cache_read: perMillion(v.pricing?.input_cache_read),
        };
  return {
    id,
    kind,
    vendor: id.split("/")[0],
    label: v.name,
    route_ids: { openrouter: null, vercel: v.id },
    // "some" still has a ZDR route: the Gateway picks it when a request asks for zero data retention.
    zdr: { openrouter: false, vercel: v.zdr === "all" || v.zdr === "some" },
    route_efforts: kind === "llm" ? { vercel: vercelEfforts(v) } : {},
    status: status(v.id, v.name),
    tier: null,
    capabilities,
    efforts: null,
    context_tokens: v.context_window || null,
    max_output_tokens: v.max_tokens || null,
    resolves: null,
    stt: null,
    price,
    source_url: `https://vercel.com/ai-gateway/models/${v.id.split("/").pop()}`,
    deprecated: deprecated(v.deprecated_at),
    retired: null,
  };
}

function addVercel(models, vercel, kind) {
  const byKey = new Map(models.filter((m) => m.kind === kind).map((m) => [slugKey(m.id), m]));
  for (const v of vercel) {
    const candidate = vercelModel(v, kind);
    const match = byKey.get(slugKey(candidate.id));
    if (match) {
      match.route_ids.vercel = v.id;
      match.zdr.vercel = candidate.zdr.vercel;
      if (kind === "llm") match.route_efforts.vercel = candidate.route_efforts.vercel;
      if (!match.price) match.price = candidate.price;
    } else {
      models.push(candidate);
      byKey.set(slugKey(candidate.id), candidate);
    }
  }
}

// A model keeps the id it was published under when a route is added or
// dropped and the other route spells it differently (mistral-medium-3-5 on
// OpenRouter, mistral-medium-3.5 on the Gateway). Only a native route id that
// survives proves it's the same model; route ids keep each route's spelling.
export function keepPublishedIds(models, previous) {
  const ids = new Set(models.map((m) => m.id));
  const before = new Set(previous.map((m) => m.id));
  const routes = ["openrouter", "vercel"];
  const key = (m, route) => m.route_ids[route] && `${m.kind} ${route} ${m.route_ids[route]}`;
  const published = new Map(previous.flatMap((p) => routes.filter((r) => key(p, r)).map((r) => [key(p, r), p.id])));
  for (const m of models) {
    if (before.has(m.id)) continue;
    const id = routes.map((r) => published.get(key(m, r))).find(Boolean);
    if (!id || ids.has(id)) continue;
    ids.delete(m.id);
    ids.add(id);
    m.id = id;
    m.vendor = id.replace(/^~/, "").split("/")[0];
  }
  return models;
}

// Ids are never deleted: a model that left every upstream source stays,
// marked retired since the first sync that missed it. One that comes back is
// served again.
export function carryForward(previous, current, today) {
  const served = new Set(current.map((m) => m.id));
  const kept = previous
    .filter((m) => !served.has(m.id))
    .map((m) => ({ ...m, retired: m.retired ?? { since: today } }));
  return [...current, ...kept].sort((a, b) => a.id.localeCompare(b.id));
}

async function main() {
  const fetchedAt = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const [or, orStt, orZdr, vercel] = await Promise.all(Object.values(SOURCES).map(getJson));
  // An empty answer is an outage, not every model retiring at once.
  for (const [name, body] of Object.entries({ or, orStt, orZdr, vercel })) {
    if (!body.data?.length) throw new Error(`${name}: empty catalog`);
  }
  const zdr = new Set(orZdr.data.map((e) => e.model_id));
  const isVariant = (id) => id.includes(":");

  const models = [
    ...or.data
      .filter((m) => !isVariant(m.id) && m.architecture?.output_modalities?.includes("text"))
      .map((m) => openrouterLlm(m, zdr)),
    ...orStt.data.filter((m) => !isVariant(m.id)).map((m) => openrouterStt(m, zdr)),
  ];
  addVercel(models, vercel.data.filter((v) => v.type === "language"), "llm");
  addVercel(models, vercel.data.filter((v) => v.type === "transcription"), "stt");
  const previous = JSON.parse(await readFile(OUTPUT, "utf8").catch(() => '{"models":[]}')).models;
  const synced = carryForward(previous, keepPublishedIds(models, previous), fetchedAt.slice(0, 10));

  const sources = [
    { id: "openrouter", url: SOURCES.openrouter, fetched_at: fetchedAt },
    { id: "openrouter-transcription", url: SOURCES.openrouter_stt, fetched_at: fetchedAt },
    { id: "openrouter-zdr", url: SOURCES.openrouter_zdr, fetched_at: fetchedAt },
    { id: "vercel-ai-gateway", url: SOURCES.vercel, fetched_at: fetchedAt },
  ];
  await writeFile(OUTPUT, `${JSON.stringify({ sources, models: synced }, null, 2)}\n`);
  console.log(`synced ${models.length} served models, ${synced.length - models.length} retired`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
