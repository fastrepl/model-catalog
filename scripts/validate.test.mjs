import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPublished, checkRules } from "./validate.mjs";

const provider = (id, kinds) => ({
  id,
  label: id,
  kinds,
  credential: "api_key",
  subscription: false,
  built_in: false,
  local: null,
  hosts: [],
  ...Object.fromEntries(
    kinds.map((k) => [k, { protocol: "native", base_url: null, base_url_required: false, models_endpoint: null, model_source: "catalog" }]),
  ),
});

const model = (overrides) => ({
  id: "anthropic/claude-x",
  kind: "llm",
  vendor: "anthropic",
  label: "Claude X",
  route_ids: { openrouter: "anthropic/claude-x" },
  zdr: { openrouter: true },
  route_efforts: {},
  status: "ga",
  listed: { anarlog: false, char: false },
  deprecated: null,
  stt: null,
  ...overrides,
});

const manifest = (models, defaults = {}) => ({
  schema_version: 1,
  providers: [provider("openrouter", ["llm", "stt"]), provider("groq", ["stt"])],
  models,
  defaults: {
    anarlog: { llm: null, stt_live: null, stt_recorded: null, providers: {} },
    char: { llm: null, stt_live: null, stt_recorded: null, providers: {} },
    ...defaults,
  },
});

test("a model listed for Char needs an OpenRouter route with zero data retention", () => {
  const listed = { anarlog: false, char: true };
  assert.deepEqual(checkRules(manifest([model({ listed })])), []);
  assert.deepEqual(checkRules(manifest([model({ listed, zdr: { openrouter: false } })])), [
    "model anthropic/claude-x: listed for char without an OpenRouter ZDR route",
  ]);
});

test("defaults must name a model the catalog serves on that provider", () => {
  const stt = model({ id: "openai/whisper-large-v3", kind: "stt", vendor: "openai", route_ids: { groq: "whisper-large-v3" }, zdr: {} });
  const defaults = (id) => ({
    anarlog: { llm: null, stt_live: null, stt_recorded: { provider: "groq", model: id }, providers: { groq: { stt: id } } },
  });
  assert.deepEqual(checkRules(manifest([stt], defaults("whisper-large-v3"))), []);
  assert.deepEqual(checkRules(manifest([stt], defaults("whisper-2"))), [
    "defaults.anarlog.stt_recorded: groq serves no model whisper-2",
    "defaults.anarlog.providers.groq.stt: whisper-2 is not served in the catalog",
  ]);
});

test("a retired model is listed for no app and is no app's default", () => {
  const retired = { since: "2026-12-08" };
  assert.deepEqual(checkRules(manifest([model({ retired, listed: { anarlog: true, char: false } })])), [
    "model anthropic/claude-x: retired since 2026-12-08 but listed for anarlog",
  ]);
  const defaults = { anarlog: { llm: { provider: "openrouter", model: "anthropic/claude-x" }, stt_live: null, stt_recorded: null, providers: {} } };
  assert.deepEqual(checkRules(manifest([model({ retired })], defaults)), [
    "defaults.anarlog.llm: openrouter serves no model anthropic/claude-x",
  ]);
});

test("route_efforts only names routes that serve the model", () => {
  const route_ids = { openrouter: "moonshotai/kimi-k3", vercel: null };
  const kimi = (route_efforts) => model({ id: "moonshotai/kimi-k3", vendor: "moonshotai", route_ids, route_efforts });
  assert.deepEqual(checkRules(manifest([kimi({ openrouter: ["low", "high"] })])), []);
  assert.deepEqual(checkRules(manifest([kimi({ vercel: ["low", "high"] })])), [
    "model moonshotai/kimi-k3: route_efforts for a route that does not serve it: vercel",
  ]);
});

test("a hosted Anarlog model needs an OpenRouter ZDR route in every region it resolves to", () => {
  const glm = (id, zdr) => model({ id, vendor: "z-ai", route_ids: { openrouter: id }, zdr: { openrouter: zdr } });
  const alias = model({
    id: "~z-ai/glm-latest",
    vendor: "z-ai",
    route_ids: { openrouter: "~z-ai/glm-latest", anarlog: "glm" },
    listed: { anarlog: true, char: false },
    resolves: { global: "z-ai/glm-5.4", eu: "z-ai/glm-5.3" },
  });
  const hosted = (euZdr) => {
    const m = manifest([alias, glm("z-ai/glm-5.4", true), glm("z-ai/glm-5.3", euZdr)]);
    m.providers.push(provider("anarlog", ["llm"]));
    return m;
  };
  assert.deepEqual(checkRules(hosted(true)), []);
  assert.deepEqual(checkRules(hosted(false)), [
    "model ~z-ai/glm-latest: hosted Anarlog model without an OpenRouter ZDR route (resolves to z-ai/glm-5.3)",
  ]);
  const retiredEu = hosted(true);
  retiredEu.models[2].retired = { since: "2026-12-08" };
  assert.deepEqual(checkRules(retiredEu), [
    "model ~z-ai/glm-latest: hosted Anarlog model without an OpenRouter ZDR route (resolves to z-ai/glm-5.3)",
  ]);
});

test("a default must be a model of its slot's kind, offered in its mode", () => {
  const stt = model({
    id: "aws/transcribe",
    kind: "stt",
    vendor: "aws",
    route_ids: { groq: "transcribe" },
    zdr: {},
    stt: { mode_ids: { groq: { live: null, recorded: "transcribe" } } },
  });
  const slot = (key) => ({ anarlog: { llm: null, stt_live: null, stt_recorded: null, providers: {}, [key]: { provider: "groq", model: "transcribe" } } });
  assert.deepEqual(checkRules(manifest([stt], slot("stt_recorded"))), []);
  assert.deepEqual(checkRules(manifest([stt], slot("stt_live"))), ["defaults.anarlog.stt_live: groq serves no model transcribe"]);
  assert.deepEqual(checkRules(manifest([stt], slot("llm"))), ["defaults.anarlog.llm: groq serves no model transcribe"]);
});

test("a provider default can't name a retired model, even where the provider lists models live", () => {
  const defaults = { anarlog: { llm: null, stt_live: null, stt_recorded: null, providers: { openrouter: { llm: "anthropic/claude-x" } } } };
  const m = manifest([model({ retired: { since: "2026-12-01" } })], defaults);
  m.providers[0].llm.model_source = "live";
  assert.deepEqual(checkRules(m), ["defaults.anarlog.providers.openrouter.llm: anthropic/claude-x is retired"]);
});

test("an id that was published can't be deleted", () => {
  const published = { models: [{ id: "anthropic/claude-x" }, { id: "anthropic/claude-old" }] };
  assert.deepEqual(checkPublished(manifest([model()]), published), [
    "model anthropic/claude-old: published, so it can't be deleted; mark it retired instead",
  ]);
});
