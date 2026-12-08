import assert from "node:assert/strict";
import { test } from "node:test";
import { addVersion, publishedVersions } from "./publish.mjs";

const manifest = (models) => ({ schema_version: 1, generated_at: "2026-12-08T10:00:00Z", models });

test("two manifests built in the same second are published under different files", () => {
  const first = addVersion([], manifest([{ id: "a/one" }]));
  const both = addVersion(first, manifest([{ id: "a/one" }, { id: "a/two" }]));
  assert.equal(both.length, 2);
  assert.notEqual(both[0].file, both[1].file);
  assert.equal(addVersion(both, { ...manifest([{ id: "a/one" }, { id: "a/two" }]), generated_at: "2026-12-09T10:00:00Z" }), both);
});

test("a missing or stale index fails instead of dropping published versions", async () => {
  const [old, latest] = addVersion(addVersion([], manifest([{ id: "a/one" }])), manifest([{ id: "a/two" }]));
  const site = (files) => async (path) => files[path] ?? null;
  const index = (...versions) => JSON.stringify({ versions: versions.map(({ body, ...v }) => v) });
  const files = { [`v1/${old.file}`]: old.body, [`v1/${latest.file}`]: latest.body, "v1/manifest.json": latest.body };

  assert.deepEqual(await publishedVersions(site({})), []);
  assert.equal((await publishedVersions(site({ ...files, "v1/index.json": index(old, latest) }))).length, 2);
  await assert.rejects(publishedVersions(site(files)), /index.json is missing/);
  await assert.rejects(publishedVersions(site({ ...files, "v1/index.json": index(old) })), /index.json is stale/);
});
