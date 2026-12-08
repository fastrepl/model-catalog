import assert from "node:assert/strict";
import { test } from "node:test";
import { carryForward, keepPublishedIds, vercelModel } from "./sync.mjs";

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

test("a model keeps its published id when a route with another spelling is dropped or added", () => {
  const gatewayOnly = (id) => ({ id, kind: "llm", vendor: "mistralai", route_ids: { openrouter: null, vercel: "mistral/mistral-medium-3.5" } });
  const both = (id) => ({ ...gatewayOnly(id), route_ids: { openrouter: "mistralai/mistral-medium-3-5", vercel: "mistral/mistral-medium-3.5" } });

  const dropped = keepPublishedIds([gatewayOnly("mistralai/mistral-medium-3.5")], [both("mistralai/mistral-medium-3-5")]);
  assert.deepEqual(dropped.map((m) => m.id), ["mistralai/mistral-medium-3-5"]);

  const added = keepPublishedIds([both("mistralai/mistral-medium-3-5")], [gatewayOnly("mistralai/mistral-medium-3.5")]);
  assert.deepEqual(added.map((m) => [m.id, m.route_ids.openrouter]), [["mistralai/mistral-medium-3.5", "mistralai/mistral-medium-3-5"]]);
});

test("a similar spelling with no shared route is a different model", () => {
  const openrouterOnly = (id) => ({ id, kind: "llm", vendor: "example", route_ids: { openrouter: id, vercel: null } });
  const models = keepPublishedIds([openrouterOnly("example/chat-11")], [openrouterOnly("example/chat-1.1")]);
  assert.deepEqual(models.map((m) => m.id), ["example/chat-11"]);
});
