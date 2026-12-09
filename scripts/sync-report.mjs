// Compares the previous catalog/synced.json with the freshly synced one and
// writes the sync PR body. Exits 0 always; prints `needs_human=true|false`.
import { readFile, writeFile } from "node:fs/promises";

export const PRICE_MOVE = 0.25;
export const RETIRED_SHARE = 0.1;

const priceParts = (p) =>
  p.unit === "usd_per_mtok"
    ? { input: p.input, output: p.output, audio_input: p.audio_input, cache_read: p.cache_read }
    : { amount: p.amount };

// Each price component counts on its own, and a free one that becomes paid always counts.
export function priceMoved(before, after) {
  if (!before || !after) return false;
  if (before.unit !== after.unit) return true;
  const was = priceParts(before);
  return Object.entries(priceParts(after)).some(([part, now]) => {
    const then = was[part];
    if (then == null || now == null) return false;
    return then === 0 ? now > 0 : Math.abs(now - then) / then > PRICE_MOVE;
  });
}

export function compare(before, after, apps) {
  const old = new Map(before.models.map((m) => [m.id, m]));
  const now = new Map(after.models.map((m) => [m.id, m]));
  const listed = new Set(Object.values(apps).flatMap((a) => a.listed));
  const served = (m) => m && !m.retired;

  const added = [...now.keys()].filter((id) => !old.has(id));
  // The sync never deletes ids, so a vanished id is a bug; treat it like a retirement.
  const retired = [...old.keys()].filter((id) => served(old.get(id)) && !served(now.get(id)));
  const returned = [...now.keys()].filter((id) => old.get(id)?.retired && served(now.get(id)));
  const changed = [...now.keys()].filter(
    (id) => served(old.get(id)) && served(now.get(id)) && JSON.stringify(old.get(id)) !== JSON.stringify(now.get(id)),
  );

  const reasons = [];
  const listedRetired = retired.filter((id) => listed.has(id));
  if (listedRetired.length) reasons.push(`Listed models no longer served upstream (unlist them in apps.json): ${listedRetired.join(", ")}`);
  const servedBefore = [...old.values()].filter(served).length;
  if (servedBefore && retired.length / servedBefore > RETIRED_SHARE) {
    reasons.push(`${retired.length} of ${servedBefore} served ids retired (over ${RETIRED_SHARE * 100}%)`);
  }
  const priceMoves = changed.filter((id) => listed.has(id) && priceMoved(old.get(id).price, now.get(id).price));
  if (priceMoves.length) reasons.push(`Listed models whose price moved more than ${PRICE_MOVE * 100}%: ${priceMoves.join(", ")}`);
  const zdrLost = changed.filter((id) => listed.has(id) && old.get(id).zdr.openrouter && !now.get(id).zdr.openrouter);
  if (zdrLost.length) reasons.push(`Listed models that lost their OpenRouter zero-data-retention endpoint: ${zdrLost.join(", ")}`);

  return { added, retired, returned, changed, reasons };
}

export function body({ added, retired, returned, changed, reasons }) {
  const list = (ids) => (ids.length ? ids.map((id) => `- \`${id}\``).join("\n") : "None.");
  return [
    "Daily sync of catalog/synced.json from OpenRouter and Vercel AI Gateway. New models arrive unlisted for every app; models that left every upstream source stay, marked retired.",
    ...(reasons.length ? ["", "## Needs human merge", "", ...reasons.map((r) => `- ${r}`)] : []),
    "",
    `## Added (${added.length})`,
    "",
    list(added),
    "",
    `## Retired (${retired.length})`,
    "",
    list(retired),
    "",
    `## Served again (${returned.length})`,
    "",
    list(returned),
    "",
    `## Changed (${changed.length})`,
    "",
    changed.length ? "Prices, limits, capabilities, ZDR or deprecation dates; see the diff." : "None.",
    "",
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [beforePath, afterPath, outPath] = process.argv.slice(2);
  const readJson = async (p) => JSON.parse(await readFile(p, "utf8"));
  const apps = await readJson(new URL("../catalog/apps.json", import.meta.url));
  const result = compare(await readJson(beforePath), await readJson(afterPath), apps);
  await writeFile(outPath, body(result));
  console.log(`needs_human=${result.reasons.length > 0}`);
}
