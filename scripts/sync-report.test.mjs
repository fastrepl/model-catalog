import assert from "node:assert/strict";
import { test } from "node:test";
import { compare } from "./sync-report.mjs";

const m = (id, { input = 1, zdr = true, retired = null } = {}) => ({
  id,
  price: { unit: "usd_per_mtok", route: "openrouter", input, output: 0 },
  zdr: { openrouter: zdr },
  retired,
});
const gone = { retired: { since: "2026-12-08" } };
const apps = { anarlog: { listed: ["a/listed"] }, char: { listed: [] } };

test("a quiet sync needs no human merge", () => {
  const before = { models: [m("a/listed"), ...Array.from({ length: 20 }, (_, i) => m(`a/${i}`))] };
  const after = { models: [...before.models, m("a/new")] };
  const result = compare(before, after, apps);
  assert.deepEqual(result.reasons, []);
  assert.deepEqual(result.added, ["a/new"]);
});

test("each threshold asks for a human merge", () => {
  const before = { models: [m("a/listed"), m("a/1"), m("a/2"), m("a/old", gone)] };
  assert.match(compare(before, { models: [m("a/listed", gone), m("a/1"), m("a/2"), m("a/old", gone)] }, apps).reasons[0], /no longer served upstream.*a\/listed/);
  assert.match(compare(before, { models: [m("a/listed"), m("a/1", gone), m("a/2"), m("a/old", gone)] }, apps).reasons[0], /1 of 3 served ids retired/);
  assert.match(compare(before, { models: [m("a/listed", { input: 1.3 }), m("a/1"), m("a/2"), m("a/old", gone)] }, apps).reasons[0], /price moved/);
  assert.match(compare(before, { models: [m("a/listed", { zdr: false }), m("a/1"), m("a/2"), m("a/old", gone)] }, apps).reasons[0], /zero-data-retention/);
});

test("a retired model served again is reported, not counted as retired", () => {
  const before = { models: [m("a/listed"), m("a/old", gone)] };
  const result = compare(before, { models: [m("a/listed"), m("a/old")] }, apps);
  assert.deepEqual(result.returned, ["a/old"]);
  assert.deepEqual(result.retired, []);
  assert.deepEqual(result.reasons, []);
});

test("any part of a listed model's price moving asks for a human merge", () => {
  const priced = (price) => ({ ...m("a/listed"), price: { unit: "usd_per_mtok", route: "openrouter", output: 10, audio_input: null, cache_read: null, ...price } });
  const reasons = (before, after) => compare({ models: [priced(before)] }, { models: [priced(after)] }, apps).reasons;
  assert.match(reasons({ input: 1 }, { input: 2 })[0], /price moved/);
  assert.match(reasons({ input: 0 }, { input: 0.5 })[0], /price moved/);
  assert.deepEqual(reasons({ input: 1 }, { input: 1.1 }), []);
});
