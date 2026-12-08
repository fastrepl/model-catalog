import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOverlay } from "./build.mjs";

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
