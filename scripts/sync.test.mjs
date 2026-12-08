import assert from "node:assert/strict";
import { test } from "node:test";
import { carryForward } from "./sync.mjs";

test("models that leave every upstream source stay, marked retired", () => {
  const previous = [
    { id: "a/gone", retired: null },
    { id: "a/long-gone", retired: { since: "2026-11-01" } },
    { id: "a/back", retired: { since: "2026-11-01" } },
    { id: "a/served", retired: null },
  ];
  const current = [
    { id: "a/back", retired: null },
    { id: "a/new", retired: null },
    { id: "a/served", retired: null },
  ];
  assert.deepEqual(carryForward(previous, current, "2026-12-08"), [
    { id: "a/back", retired: null },
    { id: "a/gone", retired: { since: "2026-12-08" } },
    { id: "a/long-gone", retired: { since: "2026-11-01" } },
    { id: "a/new", retired: null },
    { id: "a/served", retired: null },
  ]);
});
