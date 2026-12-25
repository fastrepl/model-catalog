import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOverlay, buildManifest } from "./build.mjs";

test("an overlay can't bring back a route the sync dropped", () => {
  const id = "microsoft/mai-transcribe-2";
  const synced = { id, kind: "stt", route_ids: { openrouter: null, vercel: id }, zdr: {}, route_efforts: {}, stt: null };
  const models = new Map([[id, synced]]);
  const modes = { live: null, recorded: id };
  applyOverlay(
    models,
    { id, route_ids: { openrouter: id, azure_speech: "mai-transcribe-2" }, stt: { mode_ids: { openrouter: modes, azure_speech: modes } } },
    "stt-overlay.json",
  );
  const model = models.get(id);
  assert.deepEqual(model.route_ids, { openrouter: null, vercel: id, azure_speech: "mai-transcribe-2" });
  assert.deepEqual(Object.keys(model.stt.mode_ids), ["azure_speech"]);
});

test("Anarlog lists both Gemini transcription generations with matching recorded fallback", async () => {
  const manifest = await buildManifest();
  for (const [live, recorded] of [
    ["gemini-transcribe-live-1", "gemini-transcribe-1"],
    ["gemini-3.5-transcribe-live", "gemini-3.5-transcribe"],
  ]) {
    const liveModel = manifest.models.find((model) => model.id === "google/" + live);
    const recordedModel = manifest.models.find((model) => model.id === "google/" + recorded);
    assert.ok(liveModel?.listed.anarlog);
    assert.ok(recordedModel?.listed.anarlog);
    assert.deepEqual(liveModel.stt.mode_ids.google_generative_ai, { live, recorded });
    assert.deepEqual(recordedModel.stt.mode_ids.google_generative_ai, { live: null, recorded });
  }
});
