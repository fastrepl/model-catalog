import assert from "node:assert/strict";
import { test } from "node:test";
import { carryForward, vercelModel } from "./sync.mjs";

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

const gateway = (overrides) => ({ id: "moonshotai/kimi-k3", name: "Kimi K3", type: "language", zdr: "none", ...overrides });

test("a Gateway model with zero data retention on only some providers still has a ZDR route", () => {
  assert.equal(vercelModel(gateway({ zdr: "some" }), "llm").zdr.vercel, true);
  assert.equal(vercelModel(gateway({ zdr: "none" }), "llm").zdr.vercel, false);
});

test("Gateway reasoning options become the route's efforts, an empty list for a toggle only", () => {
  const efforts = { type: "effort", values: ["max", "low", "high"] };
  assert.deepEqual(vercelModel(gateway({ reasoning_options: [efforts] }), "llm").route_efforts, { vercel: ["low", "high", "max"] });
  assert.deepEqual(vercelModel(gateway({ reasoning_options: [{ type: "toggle" }] }), "llm").route_efforts, { vercel: [] });
});
