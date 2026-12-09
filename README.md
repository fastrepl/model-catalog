# model-catalog

Open-source catalog of LLM and speech-to-text providers and models, used by Char and Anarlog for bring-your-own-key setups.

Both apps read one manifest and keep a bundled copy for offline use. Schema major 1 is published at `https://fastrepl.github.io/model-catalog/v1/manifest.json`.

## Layout

| Path | What it holds | Edited by |
| --- | --- | --- |
| `schema/manifest.v1.schema.json` | JSON Schema for the published manifest | hand |
| `types/manifest.v1.d.ts` | TypeScript types generated from the schema (`npm run types`) | generated |
| `catalog/providers.json` | Providers: credential, protocol, base URL, live model listing, regions, hosts | hand |
| `catalog/synced.json` | Models from the OpenRouter and Vercel AI Gateway catalogs (`npm run sync`) | generated |
| `catalog/llm-overlay.json` | LLM facts the upstream catalogs lack: direct-provider ids, hosted aliases | hand |
| `catalog/stt-overlay.json` | Speech-to-text models and their per-provider ids and modes | hand |
| `catalog/apps.json` | Per app: which models are listed, and the defaults | hand |

`npm run build` merges these into `dist/v1/manifest.json`. An overlay entry adds to or overrides the synced record with the same id; `route_ids`, `zdr` and `route_efforts` merge key by key.

## Rules

- Consumers ignore unknown fields. A breaking change publishes a new major path, and v1 keeps being served.
- Model ids are stable. A rename is a new id plus `deprecated.replaced_by` on the old one, so a saved choice always resolves.
- Ids are never deleted. A model that leaves every upstream source stays, with `retired: { since }`; it is listed for no app and is no app's default. `deprecated` is different: the model is still served and has a replacement.
- `zdr.<route>` is true when the route can serve the model with zero data retention. On the Vercel AI Gateway that includes `"some"`: a request that asks for zero data retention goes only to those providers.
- `route_efforts.<route>` lists the reasoning efforts the route accepts, in order from `none` to `max`; an empty list means it accepts none. A route without an entry falls back to `efforts`. The sync fills it for OpenRouter and the Vercel AI Gateway.
- New models arrive unlisted for every app. Listing and defaults are per app, in `catalog/apps.json`.
- A PR that changes Char's listing or defaults asks a Char maintainer to review it.
- `npm run validate` checks the schema and the rules it can't express:
  - every LLM listed for Char, and every hosted Anarlog LLM in each region it resolves to, has an OpenRouter route with zero data retention;
  - defaults name a model the catalog still serves on that provider, of the slot's kind and in its live or recorded mode, and never a retired one;
  - retired models are listed for no app;
  - `route_efforts` names only routes that serve the model;
  - the manifest stays under 1 MB.

  `--online` also checks that each listed model is still served on its OpenRouter and Vercel routes, and that every id already published at the Pages URL is still present.
- The sync owns the `openrouter` and `vercel` routes of synced models: an overlay can't bring back a route the sync dropped. A model keeps its published id when a route that spells it differently is added or dropped.
- The manifest never decides where a key is sent: apps take base URLs and hosts for providers they already know from their own code.

## Publishing

Every merge to `main` runs `.github/workflows/publish.yaml`, which deploys GitHub Pages:

- `v1/manifest.json`: the current manifest. Pages serves it with an ETag and `Access-Control-Allow-Origin: *`, and sets no cookies.
- `v1/manifest-<generated_at>-<sha256 prefix>.json`: an immutable copy of each version, so a client can pin around a bad publish. `generated_at` is the merge commit's time; the hash keeps two versions built in the same second apart.
- `v1/index.json`: every version with its SHA-256.
- `schema/manifest.v1.schema.json`: the schema at its `$id`.

The workflow copies earlier versions back from the live site before each deploy, checking each one's hash. It fails rather than drop a version when the live index is missing or older than the live manifest, and it refuses to publish an invalid manifest. A merge that doesn't change the manifest republishes the same version. One-time setup: in the repository's Pages settings, set the source to GitHub Actions.

## Daily sync

`.github/workflows/sync.yaml` runs every day at 03:17 UTC. It refreshes `catalog/synced.json` and opens or updates one PR from `chore/sync-upstream-catalog`. It never merges. The PR is labeled `needs human merge`, with the reasons in its body, when:

- a listed model is no longer served upstream (it is marked retired, and must be unlisted before the PR validates);
- more than 10% of the served ids are retired;
- any part of a listed model's price (input, output, audio input, cached input, or per hour) moves more than 25%, or goes from free to paid;
- a listed model loses its OpenRouter zero-data-retention endpoint.

A change to any app's defaults only comes from a hand-edited `catalog/apps.json`, so it never arrives through the sync.

Each run rebuilds the PR from `main`. It leaves an open sync PR alone once a maintainer has pushed to it, and stops if it can't tell. When upstream matches `main` again, it closes the PR and keeps the branch. It runs only from `main`, including manual dispatch, and only touches this repository's own PR into `main`.

One-time setup, in this order:

1. Create a GitHub App for the sync with Contents, Pull requests and Issues set to read and write, and install it only on this repository. Store its Client ID as the `MODEL_CATALOG_APP_CLIENT_ID` secret and a private key as `MODEL_CATALOG_APP_PRIVATE_KEY`. The job mints a token from them after the sync has run, limited to this repository and those three permissions.
2. Protect `main`: require a pull request with an approving review and the `validate` check, block direct and force pushes, and allow no bypass, including for the App. Its token can write contents, so this rule is what limits it to opening PRs.

Because the App opens and updates the sync PR, its `ci` run starts on its own. No workflow here approves PRs, and the App can't approve its own.

## Commands

```sh
npm ci
npm run sync       # refresh catalog/synced.json from OpenRouter and Vercel
npm run validate   # schema and catalog rules (add --online for upstream checks)
npm run build      # write dist/v1/manifest.json
npm test
```
