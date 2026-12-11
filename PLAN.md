# LEAP data catalog modernization plan

This file holds the working plan and the context any agent or contributor needs to pick up the work. Update the status boxes as PRs land.

Last updated: 2026-12-02

## Status

| #   | PR                                                               | Covers        | Branch                           | Status                                                          |
| --- | ---------------------------------------------------------------- | ------------- | -------------------------------- | --------------------------------------------------------------- |
| 0   | Housekeeping: save the reference branch, cut `modernize`         | -             | -                                | [x]                                                             |
| 0.5 | Design research notes (no code)                                  | 3.1           | -                                | [x] `docs/design-research.md`                                   |
| 1   | STAC source of truth and stac-geoparquet build                   | 1.1           | `modernize-01-stac-build`        | [x] merged into `modernize` (#185, squash)                      |
| 2   | Web app reads the STAC parquet; Python snippet; search examples  | 1.2, 1.3      | `modernize-02-web-stac`          | [x] merged into `modernize` (#186)                              |
| 3   | zarr-layer viewer on current stores, ncview-js link removed      | 5.1           | `modernize-03-viewer`            | [x] merged into `modernize` (#187)                              |
| 3.5 | Quick UI fixes from the first review                             | -             | `modernize-03b-ui-fixes`         | [x] merged into `modernize` (#188); parquet uploaded 2026-11-23 |
| 4   | Merge dynamical.org STAC; scheduled rebuild                      | 2.1           | `modernize-04-dynamical`         | [x] merged into modernize (#189); first CI upload 2026-11-24    |
| 4.5 | Bug fixes from the PR 1-4 review                                 | -             | `modernize-04b-fixes`            | [x] merged into `modernize` (#190)                              |
| 4.6 | Look-back review fixes                                           | -             | `modernize-04c-review-fixes`     | [x] merged into `modernize` (#191)                              |
| 5   | Metadata enrichment, dataset descriptions and titles             | 2.2           | `modernize-05-06b-enrich-detail` | [x] merged into `modernize` (#193, with 6b)                     |
| 5c  | Copy edit: dataset text, licenses, variable labels               | 2.2           | `modernize-05c-copy-edit`        | [x] merged into `modernize` (#195)                              |
| 6   | Listing redesign: search, facets, featured (layout C)            | 3.1           | `modernize-06-listing`           | [x] merged into `modernize` (#192)                              |
| 6b  | Detail page redesign                                             | 3.1           | `modernize-05-06b-enrich-detail` | [x] merged into `modernize` (#193, with 5)                      |
| 6c  | UI review fixes (overflow, map section, variables, code wrap)    | 3.1           | `modernize-06c-ui-fixes`         | [x] merged into `modernize` (#196)                              |
| 6d  | Grouped-card click target; optional per-domain photo pool        | 3.1           | -                                | [ ] not started                                                 |
| 7   | icechunk 2 on OSN (web `main`, optional `timeseries`), repoint   | 4.1, 4.2, 5.2 | `modernize-07-arco`              | [ ] on hold (2026-11-24)                                        |
| 8   | Shut down the fly.io services                                    | 5.3           | -                                | [ ]                                                             |
| 9   | Map previews for 12 dynamical.org virtual GRIB stores            | 5.1           | `modernize-06c-ui-fixes`         | [x] merged into `modernize` (#196, with 6c)                     |
| 10  | Cleanup, dep bumps (maplibre 6, zarr-layer 0.12), `/access` page | 1.3           | `modernize-10-cleanup`           | [ ] local, not committed                                        |
| 15  | Map previews for 12 Lambert-grid dynamical.org stores            | 5.1           | `modernize-15-lambert-maps`      | [x] merged into `modernize`                                     |
| 16  | Map previews for 4 WeatherNext stores                            | 5.1           | `modernize-16-weathernext-maps`  | [x] merged into `modernize`                                     |

Next up:

1. PR 6d: grouped cards should expand only from the toggle line, not the whole card. Optional: about 30 stock photos picked by domain (the user wants stock photos, not data renders).
2. Check the `modernize` preview (draft #194): featured order, one LEAP and one dynamical page, one map. The user decides when to deploy by merging #194 into `main`.
3. PR 8 starts after that deploy. PR 7 stays on hold.

Small follow-ups:

- Vercel builds pass again since PR 4.6 renamed the variable to `CATALOG_URL`. Delete the stale `NEXT_PUBLIC_CATALOG_URL` from the Vercel settings if it is still there.
- eslint is pinned to 9 (PR 4.5). Go back to 10 once `eslint-config-next` supports it; dependabot will propose it before then.
- `maplibre-gl` 5 has a critical advisory (HTML sanitizer, <=6.4.0). The viewer renders no HTML through it (no popups, no attribution). Upgrade to 6 once checked with zarr-layer.
- `llc4320-agulhas`: the store's coordinates are in the southeast Pacific, not the Agulhas (see PR 5 notes). Ask the data's authors. Not featured until then.
- License gaps: modis-lai (none stated for the 8-day 0.05° files; ask the contact in the store's attributes), the enatl60 600 m files, and cm26-control.
- Unit gaps (PR 5c): pco2-testbed stores disagree on `pATM` and GFDL `SST` units, CESM `pCO2` has none; GOTM `l` has no label; Caravan streamflow has no unit.
- zarr-layer 0.11: the `fillValue` option is ignored when drawing, and area queries on 0-360 grids read one side only. Report upstream; then drop `withFillValues`.
- Rerun `scripts/enrich_datasets.py` by hand when a store changes (ERA5's end date moves monthly). The daily build does not run it.

Branching:

- `modernize` is a long-lived branch cut from an up-to-date `main`.
- Each PR branches from `modernize` once the previous PR has merged into it, and targets `modernize`.
- **Never merge `modernize` into `main`.** All PRs target `modernize`. Only the user merges to `main`. Agents also do not merge any PR unless the user explicitly asks.

---

## Context

### Why

The site still uses the pangeo-forge model:

- Every dataset ("feedstock") had a `meta.yaml` file.
- Those files were collated into `consolidated-web-catalog.json` in `leap-stc/data-management`, which the site fetches.

Pangeo-forge is no longer used, and the format is bespoke. The site also depends on two fly.io services:

- `html-reprs.fly.dev` renders xarray HTML reprs.
- `ncview-js.staging.carbonplan.org` is the old viewer, backed by zarr-proxy.

### Goals

1. A standard STAC catalog, stored as one stac-geoparquet file, that both the site and Python users can read.
2. The dynamical.org datasets merged in, to widen the public dataset options.
3. Better metadata, keyword facets and fast search, with a light "featured" ranking.
4. LEAP public datasets moved from GCS to OSN as icechunk 2 repos. Each repo has a web-map `main` branch (pyramids where needed) and, where useful, a `timeseries` branch.
5. A zarr-layer viewer reading icechunk directly, with the fly.io services shut down.

### What `main` looks like today

- Next.js 16 App Router on Vercel, with no static export (`next.config.mjs` is empty). The UI uses `@carbonplan/components` and theme-ui.
- `utils/get-feedstocks.ts` fetches `https://raw.githubusercontent.com/leap-stc/data-management/main/catalog/output/consolidated-web-catalog.json` with `revalidate: 3600`.
- `types/types.ts` defines the `Feedstock`, `Store`, `Provenance` and `Maintainer` types.
- `app/feedstock/[slug]/page.tsx` uses `generateStaticParams`. Because `dynamicParams` defaults to true, an unknown slug renders on demand.
- `utils/get-xarray-html-repr.ts` calls `html-reprs.fly.dev`. It is used by `app/feedstock/[slug]/dataset-repr*.tsx`.
- `app/feedstock/[slug]/data-viewer.tsx` links to ncview-js.
- The home page and search live in `components/catalog.tsx`, `components/search-box.tsx` and `components/tag-filter.tsx`.

### Reference branch: `arco-icechunk2`

An earlier prototype of almost all of this lives on `arco-icechunk2` (also on `origin`). Use it as a reference, not a base: copy a piece only where it holds up. It contains:

| Path on `arco-icechunk2`                                                                                  | What it is                                                                                    | Reuse?                                        |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `scripts/seed_datasets.py`                                                                                | consolidated JSON to `catalog/datasets.yaml`                                                  | Yes, adapted to one Item per dataset          |
| `scripts/build_catalog.py`                                                                                | yaml to stac-geoparquet via `rustac`; `asset()` href translation; dynamical merge; `--upload` | Yes, see the fixes below                      |
| `scripts/enrich_datasets.py`                                                                              | lazy metadata reads into `catalog/metadata.json`                                              | Yes, in PR 5; it writes datacube fields       |
| `scripts/build_pyramids.py`                                                                               | icechunk 2 rewrites (pyramid, flat, copy, upgrade, virtual layouts) into `arco/<id>.icechunk` | Partly, in PR 7, adding the two-branch layout |
| `scripts/with_osn.py`                                                                                     | runs a command with OSN keys from an rclone remote in env vars                                | Yes, as is                                    |
| `catalog/datasets.yaml`, `catalog/metadata.json`, `catalog/arco.json`                                     | curated entries (about 40), enriched metadata, ARCO build results                             | Yes, as input data                            |
| `utils/get-feedstocks.ts`                                                                                 | hyparquet loader                                                                              | Yes, in PR 2                                  |
| `app/feedstock/[slug]/zarr-map-viewer.tsx`, `utils/crs.ts`, `utils/store-schema.ts`, `utils/store-url.ts` | zarr-layer + maplibre viewer, CRS resolution, store probing                                   | Yes, in PR 3                                  |
| `components/catalog.tsx`, `components/feedstock-table.tsx`                                                | facet UI                                                                                      | Ideas only, in PR 6                           |

ARCO builds already done on the reference branch, recorded in `catalog/arco.json`. All of these are in `s3://leap-pangeo-pipeline/arco/`:

| Dataset                       | Layout  |
| ----------------------------- | ------- |
| climsim-lowres, enatl60-60m   | upgrade |
| corrdiff-nyc, llc4320-agulhas | virtual |
| gotm-raw, gotm-sf             | copy    |
| gpcp-daily, grace-tws         | flat    |

These are single-branch repos. PR 7 decides whether to keep them, add a `viz` branch, or rebuild them.

### Design flaws in the reference branch to fix

- **Items.** Use one STAC Item per dataset with one asset per store. The branch makes one row per store and regroups rows by `title`.
- **Providers.** `providers` must be STAC Provider objects (`{name, roles, url}`), not strings.
- **Custom fields.** Custom fields take a `leap:` prefix (`leap:featured`, `leap:source`, `leap:viewer`). Facet terms go in the standard `keywords` field.
- **Variables.** Use the Datacube extension (`cube:dimensions`, `cube:variables`) instead of the ad-hoc `variables` / `n_variables` fields. It also replaces html-reprs.
- **Asset access.** Do not use the storage extension for now. Each asset carries an https `href` (browser) plus `alternate.s3.href` (alternate-assets extension) with the `s3://` URI for Python.
- **Validation.** Every Item is checked against the vendored JSON schemas in tests. The branch never validated.

---

## Decisions

- **Catalog location: OSN, not GCS.**
  - Write path: `s3://leap-pangeo-pipeline/catalog/catalog.parquet` on endpoint `https://nyu1.osn.mghpcc.org`.
  - Public URL: `https://nyu1.osn.mghpcc.org/leap-pangeo-pipeline/catalog/catalog.parquet`.
  - Why: the data is moving to OSN (PR 7), OSN has no egress fees, and the team already chose this location in October 2026.
- **Source of truth: `catalog/datasets.yaml` in this repo.** It is hand-edited and reviewed in PRs. The per-feedstock yaml files in `leap-stc/data-management` are retired.
- **Rebuilds.**
  - Manual rebuild: `uv run scripts/build_catalog.py --out catalog.parquet`, then `uv run python scripts/with_osn.py uv run --locked scripts/upload_catalog.py catalog.parquet`. From PR 4 the `build-catalog` workflow does this. `with_osn.py` uses the `leappipeline` remote by default; pass `--remote <name>` first to pick another.
  - PR 4 adds a GitHub Action that rebuilds weekly and on pushes to `catalog/datasets.yaml`.
  - The Action uses an OSN write key stored as a GitHub secret. Picking or creating a scoped key is the user's call.
- **New datasets need no redeploy.** Detail pages render on demand and revalidate hourly. Keep this, and add `export const revalidate = 3600` to the detail page to make it explicit.
- **External tooling.** Add an "Open in stac-map" link (devseed) only. Do not embed stac-map or adopt stac-browser: both are item and map explorers, not dataset catalogs.
- **Data stays where it is when the bucket is not LEAP's.** ERA5 and cm26 (`gs://cmip6`), ldeo-hpd (CarbonPlan AWS), GLAD, NASA RASI and NEX-GDDP stay external. `leap-pangeo-manual` already counts as OSN.

## Constraints and conventions

- **Python.**
  - Use `uv` (never pip or conda). Scripts are PEP 723 (`# /// script`) so `uv run scripts/x.py` works.
  - Use `pathlib` for paths, type hints on every function signature, small functions, and no large nested try/except blocks.
  - Use `obstore` / `obspec` / `obspec-utils` for cloud I/O, not fsspec, gcsfs or s3fs.
- **Tests.** Run `uv run pytest tests/<file>.py`. Tests must pass offline (vendored schemas, saved fixtures).
- **Cloud data.**
  - Locally, only lazy reads: metadata, dims, coords.
  - Anything heavier (copies, rechunks, pyramids, value checks) runs on a Coiled VM in-region. Prefer graviton `r/m/c8g` or `c9g` instances.
  - Large GCS stores need an explicit go from the user before copying.
- **Credentials.**
  - OSN write keys come from the user's rclone remote `leappipeline` (pipeline bucket) or `leapinbox` (inbox bucket).
  - Pass them only as the `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` env vars. Never print them, write them to a file, or commit them.
  - Never pass pipeline keys through LEAP-batch-jobs `job_env`: those inputs and the SkyPilot logs are public.
- **Data safety.**
  - Never delete originals. Virtual icechunk refs depend on them.
  - Repoint catalog hrefs only after a verified build.
- **Process.** Ask for go / no-go before major changes, and keep diffs small.

## Known gotchas

- **icechunk-js 0.6.0:** `session.getSnapshotMetadata()` throws `RangeError: Offset is outside the bounds of the DataView` on typed-vector flexbuffer values. Read arrays directly and avoid that call.
- **SSR:** dynamically import `maplibre-gl`, `icechunk-js` and `@carbonplan/zarr-layer` (`next/dynamic`, `ssr: false`), or the build breaks.
- **Old Pangeo OSN (`ncsa.osn.xsede.org`)** times out on every request. Its 12 entries were dropped.
- **Curvilinear grids** (LLC4320, eNATL) get no pyramid.
- **CASM:** the old `CASM/casm.zarr` was all NaN and has been deleted. The real data is `CASM/obstore/casm.zarr`, and the raw `.nc` files are in `leap-pangeo-manual/CASM`. Invalid or empty stores may be wiped.
- **Virtualizing a zarr v2 source** with `ZarrParser` needs `arro3-core`.
- **Dotted bucket names** break virtual-hosted TLS. Use path-style https URLs for them (see `asset()` on the reference branch).
- **CORS on OSN:**
  - Simple GETs, including a bounded `Range: bytes=a-b` (CORS-safelisted), get `access-control-allow-origin: *` from any origin.
  - Preflights (OPTIONS) return 403 unless the origin is `https://catalog.leap.columbia.edu` and no headers are requested. So a suffix range `bytes=-N` or any custom header fails everywhere, including production.
  - Chromium on localhost: no range gives 200, `bytes=0-10` gives 206, `bytes=-10` fails to fetch.
- **CORS elsewhere:** every https href the browser reads needs a CORS rule on its bucket. `build_catalog.py` on the reference branch has a `browser_readable()` preflight check to reuse.
- **lat/lon jitter:** float32-jittered lat/lon must be snapped to an exact linspace before topozarr. See the reference branch's commit `87e073e`.

---

## Step 0: housekeeping

1. On `arco-icechunk2`, commit the modified files plus `utils/format.ts` as a WIP reference commit, then push it.
   - Do not commit `catalog.parquet`, `scripts/__pycache__/` or this `PLAN.md`.
2. Run `git checkout main && git pull`.
3. Run `git checkout -b modernize`, commit `PLAN.md` there, then `git push -u origin modernize`.

## Step 0.5: design research (about 1 hour, no code)

- Review dynamical.org's catalog, the source.coop catalog and the Earthmover marketplace.
- Write short notes covering card layout, facets, featured items, detail page structure, access snippets and the map preview.
- Done: notes are in `docs/design-research.md`, kept in the repo so agents can read them. They inform PR 2, PR 5 and PR 6.

## PR 1 (1.1): STAC source of truth and stac-geoparquet build

Python only; no web change.

New files:

- `catalog/datasets.yaml`: one entry per dataset with a `stores:` list. Start from the reference branch's file and regroup rows that share a `title`.
- `scripts/seed_datasets.py`: one-off conversion from consolidated-web-catalog.json.
  - Drop the `ncsa.osn.xsede.org` entries.
  - Map `stores[]` to assets.
  - Map `maintainers` to providers with role `processor`.
  - Map `links` to STAC links.
- `scripts/build_catalog.py` (PEP 723): reads the yaml, builds Items, and writes `catalog.parquet` with `rustac`. Upload moved to `scripts/upload_catalog.py` in PR 4.
- `scripts/with_osn.py`: copied from the reference branch.
- `tests/test_build_catalog.py`, offline:
  - Structural checks: required fields, unique ids, Provider objects, an https `href` for every `s3://` or `gs://` source, and `leap:` prefixes on custom fields.
  - Schema checks: Items validate against the STAC 1.1 Item and alternate-assets schemas, vendored in `tests/schemas/`, using `jsonschema`.
- `pyproject.toml`: minimal, dev deps only (pytest, jsonschema, rustac, pyyaml, obstore).

Item shape:

```yaml
type: Feature
stac_version: 1.1.0
stac_extensions: [alternate-assets]
id: <dataset-id>
bbox / geometry: global by default
properties:
  datetime: null
  start_datetime: ...
  end_datetime: ...
  title: ...
  description: ...
  keywords: [...]
  license: <SPDX id or "other">
  providers: [{ name, roles, url }]
links: [license link, source repo, docs]
assets:
  <store-name>:
    href: https://...
    type: <zarr/icechunk media type, matching dynamical.org>
    roles: [data]
    title: ...
    alternate:
      s3:
        href: s3://...
```

Done when:

- `uv run scripts/build_catalog.py --out catalog.parquet` writes a file that validates.
- `uv run pytest tests/test_build_catalog.py` passes with no network.
- `rustac.search("catalog.parquet", q="ocean")` returns rows.
- The file is uploaded to OSN, `curl -I` on the public URL returns 200, and a CORS preflight from a browser origin succeeds.

### PR 1 implementation notes (2026-11-23)

What was built:

- `catalog/datasets.yaml` holds 25 datasets and 40 stores. It was produced by a one-off regroup of the reference branch's curated yaml, not re-seeded from the consolidated JSON, so the curated summaries, domain/kind values and fixed hrefs are kept. `scripts/seed_datasets.py` was not ported because a re-seed would discard that curation.
- Each yaml entry now holds `stores: [{key, name, href, format, group?, virtual?}]`, and the `key` becomes the asset key.
  - Single-store datasets use `data`.
  - Multi-store dataset ids are the shared id prefix (`ldeo-hpd`, `era5`, `ceres-ebaf`, and so on).
- `start`, `end` and `bbox` come from the reference `metadata.json`, unioned across each dataset's stores.
- Licenses are normalized to SPDX ids. 10 datasets are `other`: they keep their original text in `leap:license_text`, or a `license` link when the original was a URL. That cleanup belongs to PR 5.
- Providers are objects. The build adds `LEAP` with role `host` when any store is in a `leap-pangeo-*` bucket.
- Two typos were fixed: `Zendodo` and a comma-joined name.
- The icechunk media type is `application/x-icechunk`, matching dynamical.org. Zarr uses `application/vnd+zarr`.
- Custom fields: `leap:summary`, `leap:spatial_domain`, `leap:coverage`, `leap:spatial_resolution`, `leap:time_resolution` and `leap:featured` (int rank, 4 datasets) on Items; `leap:group` and `leap:virtual` on assets.

Known limits:

- Four datasets have no known time range: corrdiff-nyc, gotm, caravan, glad-lclu. They get a placeholder `datetime` of 1970-01-01 plus `leap:temporal_unknown: true`. PR 5 must fill real extents.
  - Datasets with no known bbox default to global, so bbox searches over-match until PR 5.
- `rustac.search(..., q=...)` free-text search is ignored on geoparquet and returns every item. Use CQL2 instead, e.g. `filter="a_contains(keywords, 'ocean')"`. Use this in the PR 2 snippet and examples.

Checks:

- The OSN CORS preflight passes for origin `https://catalog.leap.columbia.edu` (GET).
- Preview and localhost origins are untested and may need a CORS rule for `npm run dev`.

Upload (done 2026-11-23, user approved overwrite):

- `uv run python scripts/with_osn.py uv run --locked scripts/upload_catalog.py catalog.parquet` (no bare `python` on PATH).
- `https://nyu1.osn.mghpcc.org/leap-pangeo-pipeline/catalog/catalog.parquet` returns 200, 83473 bytes. A remote `rustac.search_sync(url, filter="a_contains(keywords, 'ocean')")` returns 7 items.
- This replaced the reference branch's 2026-10-05 build, so `arco-icechunk2` previews now read the new schema and may break. That branch is reference only.

Follow-ups (2026-11-23):

- [x] PR #185 squash-merged into `modernize` (the repo allows squash merges only).
- [x] Step 0.5 notes: `docs/design-research.md`.
- [x] CORS check. Preflight from `http://localhost:3000` and Vercel preview origins returns 403; only `https://catalog.leap.columbia.edu` is allowed. The pipeline key gets AccessDenied on `GetBucketCors`, so it cannot change the rule either; that needs the OSN/LEAP bucket admins.
  - PR 2 is not blocked: `getFeedstocks` runs in server components (`app/page.tsx`, `app/feedstock/[slug]/page.tsx`), and server fetches do not use CORS. Keep the parquet read server-side.
  - PR 3 turned out not to be affected; see "PR 3 implementation notes". Browser reads skip the preflight.

Tests: `uv run pytest tests/test_build_catalog.py` runs 14 tests offline. Schemas are vendored in `tests/schemas/` with a `manifest.json` mapping each URL to its file. To refresh them, re-crawl `item.json` and the extension schemas.

## PR 2 (1.2 + 1.3): web app reads STAC; Python snippet; search examples

- `utils/get-feedstocks.ts`:
  - Read the parquet with `hyparquet` (`parquetReadObjects`) and map each Item to the existing `Feedstock` / `Store` types, so components barely change.
  - Read the URL from `NEXT_PUBLIC_CATALOG_URL`, with the OSN URL as the default. Keep the `?catalog=` override.
- `types/types.ts`: add the fields components need (`keywords`, assets). Remove the pangeo-forge-only fields once nothing uses them.
- `app/feedstock/[slug]/code-snippet.tsx`: Python access through the catalog: `rustac.search(url, ids=[...])`, then the asset href, then `xr.open_zarr(...)` or icechunk `open_session`.
- `app/feedstock/[slug]/page.tsx`: add `export const revalidate = 3600`.
- README section plus `examples/search_catalog.py`:
  - rustac search by keyword, bbox and datetime
  - DuckDB `read_parquet` over https
  - opening a found asset with xarray
- Add an "Open in stac-map" link pointing at the parquet URL.
- html-reprs stays until PR 5. (Superseded: removed in PR 3.5.)

Added after PR 1 and step 0.5 (2026-11-23):

- **Read the parquet on the server.** Keep `getFeedstocks` in server components (`app/page.tsx`, `app/feedstock/[slug]/page.tsx`). OSN CORS only allows `https://catalog.leap.columbia.edu`, so a browser read fails on localhost and Vercel previews.
- **Free-text search.** `rustac` `q=` free text does nothing on geoparquet. Snippets and examples use CQL2, e.g. `filter="a_contains(keywords, 'ocean')"`.
- **hyparquet decoding.**
  - The parquet is snappy-compressed, so `hyparquet` needs no extra codecs.
  - Nested columns (`assets`, `providers`, `links`) decode to JS objects. `datetime` / `start_datetime` / `end_datetime` decode as timestamps; check whether they come back as `Date` or BigInt.
  - `bbox` is a struct (`xmin`/`ymin`/`xmax`/`ymax`) in stac-geoparquet, not an array.
  - Geometry is WKB; skip it.
- **Mapping to the existing types** (keeps components mostly untouched):

  | `Feedstock` field         | From the Item                                                                                                                                                    |
  | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `slug`                    | `id`                                                                                                                                                             |
  | `title`                   | `title`                                                                                                                                                          |
  | `description`             | `description`                                                                                                                                                    |
  | `tags`                    | `keywords`                                                                                                                                                       |
  | `provenance.providers`    | `providers`                                                                                                                                                      |
  | `provenance.license`      | `license` (show `leap:license_text` when the license is `other`)                                                                                                 |
  | `provenance.license_link` | `links[rel=license]`                                                                                                                                             |
  | `links`                   | `links[rel=via]`                                                                                                                                                 |
  | `stores[]`                | one per asset; `url` is the native `alternate.*.href`, falling back to the https `href`; keep the https href for the browser; `name` is the asset `title` or key |
  - `maintainers` has no source. Default it to `[]` and hide the section when it is empty.
  - Slugs change from `slugify(title)` to the Item id, so old `/feedstock/<slug>` links can 404. This is acceptable; do not add redirects.

- **Snippet** (`code-snippet.tsx`), following `docs/design-research.md`. Use two tabs with a copy button if `@carbonplan/components` makes that cheap; otherwise use one block. Each tab must work as pasted:
  - **open:** an icechunk repo via `icechunk.s3_storage(bucket=..., prefix=..., endpoint_url=..., anonymous=True)` + `readonly_session("main")` + `xr.open_zarr(session.store)`, or a zarr store via `xr.open_zarr(<https or s3 href>)`.
  - **find:** `rustac.search_sync(CATALOG_URL, ids=[id])`, then `assets[key]["alternate"]["s3"]["href"]`.
- **Examples.** `examples/search_catalog.py` is a PEP 723 uv script. Its keyword and bbox queries run against the live OSN URL; it never opens data beyond metadata.

Done when:

- `npm run build` passes.
- `npm run dev` shows the home page, search, a detail page, and a correct snippet.
- A slug that is missing from the build renders on demand.

### PR 2 implementation notes (2026-11-23)

What was built (an agent wrote it and the lead reviewed it; 4 commits on `modernize-02-web-stac`):

- `utils/get-feedstocks.ts`: fetches the whole parquet on the server with `fetch(url, { next: { revalidate: 3600 } })`, decodes it with `hyparquet` `parquetReadObjects`, and maps Items per the table above.
  - hyparquet fills every key of the union asset struct, so absent fields come back as `null`; the mapper filters them.
- `Store.url` is the https href, used by the browser, html-reprs and the viewer. `Store.nativeUrl` is the `alternate.*.href`. `Store.format` is `zarr` or `icechunk`; `Store.virtual` comes from `leap:virtual`.
- `public` and `geospatial` are hard-coded true. `ncviewjs:meta_yaml_url` is set from the `via` link so the Repository block still renders.
- Snippet:
  - The `open` tab uses `icechunk.s3_storage(..., anonymous=True)`, with `endpoint_url` for OSN and `region` for AWS.
  - Virtual stores add `authorize_virtual_chunk_access` with anonymous credentials for every `config.virtual_chunk_containers` prefix. Without it, metadata opens but chunk reads fail.
  - The `find` tab does a `rustac` id lookup.
- The "Open in stac-map" link is `https://developmentseed.org/stac-map/?href=<encoded parquet url>`. It has not been opened in a browser.
- `examples/search_catalog.py` covers keyword (7 hits), bbox, datetime (14 hits) and DuckDB (7 rows).

Verified:

- `npm run build` passes, and `next start` lists 25 datasets.
- Snippets opened lazily for a zarr store (cm26), an icechunk store (GPCP-daily) and a virtual icechunk store (nasa-rasi HISTORICAL).
- `uv run pytest tests/` gives 14 passed.

Known issues:

- Corrected 2026-11-24: OSTIA is not empty. It and Caravan have `consolidated_metadata: null`, and https cannot list a bucket, so `open_zarr(<https>)` finds no arrays. Fixed in the snippet (PR 4.6).
- `/feedstock/[slug]` builds as dynamic (`ƒ`), not ISR, probably because of the `?catalog=` searchParams. The fetch is still cached for an hour.
- Not tested: the `find` tab run as pasted, and the tab and copy buttons in a real browser.

Merged as #186. The user ran it locally with `npm run dev` on 2026-11-23 and it works.

## PR 3 (5.1, early): zarr-layer viewer on current stores

- Add `@carbonplan/zarr-layer`, `zarrita` and `maplibre-gl`, dynamically imported. Port `zarr-map-viewer.tsx`, `utils/crs.ts`, `utils/store-schema.ts` and `utils/store-url.ts` from the reference branch.
- Show the viewer only where an asset has `leap:viewer: true` in `datasets.yaml`: rectilinear, web-sized chunks, CORS-readable. Other datasets show no map until their `viz` branch exists in PR 7.
- Remove the ncview-js link (`data-viewer.tsx`). After this PR nothing in the app uses zarr-proxy.

Decisions made at the start of PR 3 (2026-11-23):

- **CORS: read directly, no proxy.** The proxy planned at the start was built, then removed in review (`d86cb12`). The viewer's requests (icechunk-js + zarr-layer) are all CORS-safelisted (none, or bounded Range), and OSN answers them with `allow-origin: *`. See "Known gotchas". The browser test from localhost read every flagged store directly.
- **The `viewer: true` flag goes on stores in `datasets.yaml`.** `build_catalog.py` copies it to `leap:viewer`.
- **Local testing before upload:** serve a local build over http and set `CATALOG_URL` to it. After rebuilding the parquet, delete `.next/cache/fetch-cache`. Uploading to OSN needs the user's go.

### PR 3 implementation notes (2026-11-23)

What was built (an agent wrote it and the lead reviewed it; 4 commits on `modernize-03-viewer`, stacked on `modernize-02-web-stac`):

- `app/feedstock/[slug]/zarr-map-viewer.tsx`: maplibre + `@carbonplan/zarr-layer` + `icechunk-js`, loaded with `next/dynamic` and `ssr: false`. It has a variable select, a colorbar with a range control, and a slider for each non-spatial dim.
  - Icechunk only, EPSG:4326 only; `zarrita` and `crs.ts` are not ported.
  - It mounts only when the store expander is open.
- `utils/store-schema.ts`: `arraysFromStore()` reads per-node metadata and avoids `getSnapshotMetadata()`.
- `data-viewer.tsx`: the ncview-js link is gone. Nothing references zarr-proxy any more; the only remaining hit is a README link to the ncview-js issues page.
- Deps: `@carbonplan/zarr-layer` ^0.11, `maplibre-gl` ^5.24, `icechunk-js` ^0.6.

Viewer stores (8). Each passed a lazy metadata probe: 1-D lat/lon, chunks of 0.5 MB or less, on OSN.

- gpcp-daily, metaflux daily and monthly, grace-tws, glab-vod, lcspp-avhrr (about 265 requests per view, so slow), pisco eo and tmax.

Rejected, with the reason:

- Chunks too big: era5, chirps, casm, modis-lai, ldeo-hpd.
- Curvilinear or 2-D coords: cm26, llc4320, enatl60, corrdiff, srtm.
- Not a lat/lon grid: climsim, gotm, caravan.
- No CORS: ldeo-hpd, glad-lclu.
- Unknown dim names: pco2-testbed (`ylat`/`xlon`).
- Groups not supported by the viewer: ceres-ebaf. Chunks are 0.26 MB, so this is a cheap win once group support exists.
- nex-gddp: 1,414 arrays in groups.
- OSTIA: zarr, and SST objects of 6-10 MB (it was wrongly listed as empty; see PR 4.6).
- nasa-rasi: unverified. CORS and chunks are fine, but the virtual chunk read drew a near-blank canvas.

Verified:

- `npm run build` passes; `uv run pytest tests/` gives 15 passed.
- Playwright from `http://localhost:3000` with no proxy: all 8 stores create a map canvas and every OSN data request succeeds.
  - The only failures are the old `html-reprs.fly.dev` calls, which fail from localhost.
  - Canvas dumps for gpcp, grace, glab and lcspp show real colour variation (hundreds of colours).
  - metaflux and pisco show 2 colours, which is consistent with the 0-1 default range saturating. Check by eye.

Open issues (for PR 5 or PR 7):

- The default colour range is 0-1 when the metadata has no `valid_min`/`valid_max`, so several variables saturate until the range is dragged. Use per-variable defaults.
- The map does not fit to the dataset bbox.
- ceres-ebaf needs group support. pco2-testbed needs `ylat`/`xlon` added to the LAT/LON dim sets.
- Catalog rebuilt from `modernize-03-viewer` and uploaded 2026-11-23: 84674 bytes, 25 items, 8 `leap:viewer` assets. The live site reads it only once PR 2 is deployed.

## PR 3.5: quick UI fixes from the first review (2026-11-23)

From the user's first click-through of the local app. Small, bounded fixes only; design changes go to the UI/UX review in PR 6. All four are done; see the implementation notes below for what was actually built.

- **Next.js dev overlay shows "1 issue".** Open the overlay, record the error, fix it. Likely a hydration or key warning; unknown until read.
- **Metadata panel fails** with "Failed to load dataset representation: NetworkError". Cause: it calls `html-reprs.fly.dev` (`utils/get-xarray-html-repr.ts`), not OSN, so the OSN CORS fix does not help. Fix now: hide the panel (or show "coming soon"). PR 5 replaces it with a `cube:*` table and PR 8 shuts the service down.
- **"Access Data" section on a detail page (e.g. OSTIA).** The asset key renders as all-caps `DATA`. Make "Access Data" itself the expander/button and show the asset title, not the raw key (`app/feedstock/[slug]/stores.tsx:148`).
- **"Open in stac-map" draws the catalog wrong.** Bboxes in the parquet are valid (checked 2026-11-23), but 23 of 25 are global (-180..180, about -90..90), and stac-map draws those as thin lines along the antimeridian on its globe. Try: check the WKB geometry, densify the global polygon or clamp latitude to about +-85. If stac-map still cannot draw global footprints, remove the link (`app/feedstock/[slug]/details.tsx:39`).

Done when: `npm run build` passes; `npm run dev` shows no Next.js issue badge; OSTIA and gpcp-daily detail pages show no error panel.

### PR 3.5 implementation notes (2026-11-23)

- **Next.js issue:** `legacyBehavior` on the card `<Link>` (deprecated in Next 16). `components/feedstock-card.tsx` now uses a plain `<Link>` with an inline style; theme-ui `Box as={Link}` fails typecheck on `href`.
- **Metadata panel:** the html-repr code is deleted, not hidden: `utils/get-xarray-html-repr.ts` and `app/feedstock/[slug]/dataset-repr*.tsx`. PR 5 only adds the `cube:*` table.
- **Access Data:** with one store, "Access Data" is the expander itself. With several, the header stays and each expander shows the asset title. No uppercase.
- **stac-map:** the cause is the 4-corner polygon. On a globe, every corner of a global box sits on the antimeridian, so it draws as a line. `build_catalog.py` `footprint()` now adds a vertex every 10 degrees; `bbox` is unchanged.
  - Checked in Chrome by swapping the local build in for the OSN URL (Playwright route): global boxes draw as outlines along latitude lines.
  - Rebuilt parquet uploaded to OSN 2026-11-23 (90062 bytes); the live stac-map link reads it.
- Verified: `uv run pytest tests/` gives 16 passed; `npm run build` passes; Playwright on `/`, ostia, gpcp-daily and metaflux shows no console errors and no issue badge.

## PR 4 (2.1): merge dynamical.org STAC; scheduled rebuild

- In `build_catalog.py`, crawl `https://stac.dynamical.org/catalog.json` and convert its Collections to Items.
  - Set `leap:source: dynamical`, keep their assets and links, and dedupe by id.
  - Test the mapping against a saved fixture in `tests/fixtures/`.
- Add `.github/workflows/build-catalog.yml`: weekly cron plus a run on push to `catalog/datasets.yaml`. It installs uv, runs the tests, then builds and uploads with OSN secrets.
- The UI gets a source badge or filter for LEAP vs dynamical. (Moved to PR 6 facets; detail pages already list dynamical.org as a provider.)

### PR 4 implementation notes (2026-11-23)

- **Mapping** (`dynamical_entry()`): each Collection becomes a datasets.yaml-shaped entry, so `item()` builds it like any LEAP dataset.
  - One `data` asset: the `icechunk-https` href, plus `alternate.s3` from the `icechunk` asset. The 6 Google WeatherNext stores are https-only on Cloudflare R2 and get no alternate.
  - `leap:virtual` comes from `icechunk:virtual_chunk_containers`. Open-ended intervals end at the build time.
  - Links: their `root`/`self`/`parent` are dropped; `about`, `example`, `via` and `license` are kept.
  - `keywords`: `atmosphere` plus `forecast` or `analysis` from the id. License `other` (5 WeatherNext) gets `leap:license_text` from the first license link title.
  - A datasets.yaml entry with the same id wins. All 49 Collections are included, virtual twins too.
  - `cube:*` is not copied: it is keyed by variable name, so stac-geoparquet would make one struct column per variable across all Items. PR 5 must store it another way (JSON string column or a sidecar file).
- **Snippet:** https-only icechunk stores use `icechunk.http_storage`; virtual-container credentials use `Credentials.HttpAccess()` for http prefixes. GRIB-backed virtual stores need `gribberish`; the snippet says so.
  - Checked by opening noaa-gfs-analysis, noaa-gfs-analysis-virtual and google-weathernext2-forecast-operational-virtual lazily with the snippet code.
- **Upload split:** `scripts/upload_catalog.py` depends only on `obstore`, locked with hashes (`upload_catalog.py.lock`). It refuses non-parquet files and scrubs both key values from error messages. `build_catalog.py --upload` is gone; `--no-dynamical` skips the crawl.
- **Workflow** `.github/workflows/build-catalog.yml`:
  - Build job (no secrets): pytest, build with the live crawl, artifact.
  - Upload job: only on main/modernize, never on PRs. Environment `osn-catalog` (deployment branches main and modernize). Installs the locked dependency first; the upload step alone gets the secrets and runs `--offline`.
  - Actions pinned to commit SHAs. `contents: read`, `persist-credentials: false`, one upload at a time. zizmor reports no findings.
  - The weekly schedule only runs from the default branch, so it starts once `modernize` reaches `main`. Pushes to `modernize` that touch the catalog sources upload right away. Manual `workflow_dispatch` runs also need the workflow on the default branch.
  - Remaining risk: anyone who can push to main or modernize can edit the workflow to read the secrets. `main` does not require PR reviews.
- **Secrets (2026-11-23):** the user set `OSN_ACCESS_KEY_ID` and `OSN_SECRET_ACCESS_KEY` on the `osn-catalog` environment by piping them from the rclone `leappipeline` remote into `gh secret set`, so they never showed on screen.
  - Checked without printing values: environment-only (no repo-wide secrets), branches limited to main and modernize, both values non-empty with no stray whitespace.
  - Neither value appears in shell history, the Claude session transcripts, the working tree, or the repo's git history.
  - First use: run 45298954443 (push to modernize after the #189 merge). Both jobs passed; the log shows the keys only as `***`, and a local check confirmed neither real value appears in the saved log. The public parquet is 112,993 bytes, 74 Items (25 leap, 49 dynamical).
- **Verified:** `uv run pytest tests/` gives 20 passed; all 49 live Collections build and validate (74 Items, 113 KB); `npm run build` against the local 74-item catalog renders 77 pages; GFS virtual and WeatherNext detail pages return 200 with the right snippet.

## PR 4.5: bug fixes from the PR 1-4 review (2026-11-24)

- **Search:** `components/catalog.tsx` builds a `RegExp` from the raw text, so `(` crashes the page. Use a substring match. In `components/search-box.tsx`, Enter submits the form and reloads; prevent it. Both reproduced on production.
- **License links:** `components/feedstock/license.tsx` always builds an SPDX url. 15 items (10 LEAP, 5 WeatherNext) are not SPDX ids. Use the license link when there is one, else plain text.
- **Repository links:** `components/feedstock/repo.tsx` assumes github.com. 51 items (49 dynamical, 2 LEAP) have another host. For those, show a "Source" link with the STAC link title.
- **CERES groups:** carry `leap:group` through `utils/get-feedstocks.ts` and `types/types.ts`, and pass it to `xr.open_zarr` in `code-snippet.tsx`. Today all 5 CERES stores show the same snippet.
- **Dropped STAC fields:** `build_catalog.py` keeps dynamical `attribution`, `model_id`, `model_name` and `version`. The UI shows `about` and `example` links.
- **`?catalog=`** makes the server fetch any url. Allow only known hosts, or remove it.
- **CI:** add a workflow that runs `npm run build`. `npm run lint` calls `next lint`, which Next 16 removed; replace it.

Done when: each fix is checked on a local build, `uv run pytest tests/` passes, and the new workflow is green.

### PR 4.5 implementation notes (2026-11-24)

- **License:** the link is the STAC license link, else SPDX when the license is not `other`, else plain text.
- **Source:** `ncviewjs:meta_yaml_url` is now `source` (a `Link`). 23 pages show "Repository", 51 show "Source".
- **CERES:** opened all 5 groups lazily (45 variables each); the old snippet's root group has 0 variables.
- **dynamical fields** are `leap:attribution`, `leap:model_id`, `leap:model_name` and `leap:version`, set on all 49 items. The UI does not show the attribution until PR 6b.
- **`?catalog=`** (removed in PR 4.6) allows only `https://nyu1.osn.mghpcc.org/leap-pangeo-*` (`utils/catalog-url.ts`). Use `NEXT_PUBLIC_CATALOG_URL` for local files. A blocked url returns 500.
- **Lint:** pinned eslint 9, because eslint 10 crashes `eslint-plugin-react` in `eslint-config-next` 16. npm marks eslint 9 as unsupported. Flat config in `eslint.config.mjs`. The one error it found is fixed: `app/page.tsx` wrapped `notFound()` in a try/catch.
- **CI:** `.github/workflows/web.yml` runs lint, `npm test` (node's test runner) and build on every PR.
- **Checked:** 20 pytest tests and the url allowlist test; lint clean; builds on Node 20, 22 and 24. In a browser against a local build of the new catalog: all 74 detail pages, search (`(` and Enter), the license cases, an allowed and a blocked `?catalog=` url.
- **On merge:** `build_catalog.py` changed, so `build-catalog` rebuilds and replaces the parquet on OSN. The new fields go live then.
- **Not fixed:** Vercel previews (deferred; see the small follow-ups at the top). Bad metadata values (PR 5).

## PR 4.6: look-back review fixes (2026-11-24)

Code only; no dataset edits.

- **Snippets** are in `utils/snippet.ts` with tests. OSN zarr stores open through obstore and `zarr.storage.ObjectStore`.
- **Build:** fails on an empty dynamical crawl, an antimeridian bbox, or an `other` license with no titled link. Open-ended items get `leap:ongoing: true`. CI builds with the locked env the tests use. The cron is daily, and starts once the workflow is on `main`.
- **License test** checks a list of known ids; the old regex accepted anything. dynamical items from the live crawl are not checked.
- **`?catalog=` is removed.** `/` and all 74 detail pages are now static with hourly revalidation (they were server-rendered on every request). Use `CATALOG_URL` for another catalog (renamed, see the follow-ups at the top). The fetch error now names the url.
- **Viewer:** the zarr-layer module loads before the store is shown, so the first layer uses the current range and selectors. `valid_range` is read. Layer and selector errors show in the status line.
- **Next** 16.4.6 and generated config committed. Dead pangeo-forge code deleted.
- **Checked:** 22 pytest and 5 node tests, lint, types, build. OSTIA (4 variables), Caravan (40), chirps, casm, modis-lai, one CERES group and one virtual store opened lazily as pasted. In a browser: GRACE, GPCP and MetaFlux, slider and variable change, no errors; home shows 74 cards; an unknown slug gives 404.
- **For 6b:** GRACE declares +-30 m, so its map is now nearly flat, and its ocean cells draw as low values. MetaFlux has no range metadata and still saturates. Both need per-variable ranges.

## PR 5 (2.2): dataset metadata, descriptions and titles

**Go given 2026-11-24**, in one PR with 6b. The user also lifted the review-before-writing rule below: text went straight into `datasets.yaml`, reviewed in the PR.

### Metadata

- `scripts/enrich_datasets.py`:
  - Lazy reads only (metadata, dims, coords) that fill `cube:dimensions`, `cube:variables`, the temporal extent and the bbox.
  - Results go to `catalog/metadata.json`. Values in `datasets.yaml` override them.
  - Vendor the datacube schema for the tests.
  - Starting point: `arco-icechunk2` has metadata for 23 of the 25 LEAP datasets. CorrDiff NYC and NEX-GDDP need new reads.
- Known bad values (fixed): ERA5 ends in 2050, the CHIRPS license is "Just a Test", 24 of 25 LEAP items have no resolution, and 39 LEAP provider entries have no url.
- Maintainers: production credits people per dataset, and the regroup in PR 1 dropped them. Restore from the old consolidated JSON; PR 6b shows them.
- CorrDiff's description says NetCDF; the store is icechunk. CMIP6 (no stores) was dropped in PR 1 without a note; it stays unlisted.
- **Featured (user, 2026-11-24):** replace the four LEAP datasets with two LEAP or external and two dynamical.org ones. Done; see the notes below.
- Vocabulary check for `keywords` in `build_catalog.py` (moved from PR 6, which is front-end only).
- Add a variable and dimension table built from `cube:*` where the html-repr panel was (the html-repr code was removed in PR 3.5).

### Dataset research and descriptions

Read about each of the 25 LEAP datasets, then write one paragraph for it. Descriptions today run from 39 to 731 characters, and 9 are under 150.

1. **Read the store:** global attrs, variable attrs, dims and coords of every store (lazy reads only).
2. **Follow the links:** `source_url`, the feedstock repo README, the license link, any DOI or paper named in the attrs or description, and the producer's dataset page. Resolve each DOI to its landing page. Look for a DOI or paper when the entry names none.
3. **Record sources** in `datasets.yaml` as `references: [{title, href}]`. They become STAC links (`cite-as` for the dataset DOI, `about` for the rest) and the citation on the detail page.
4. **Write the paragraph** (about 60-120 words, plain language): what it is, who made it and how, coverage and resolution, what it is used for, how LEAP's copy differs from the original (subset, regrid, time range), and known limits.
5. **Update the one-line `summary`** (up to about 120 characters) to match.

Rules:

- Every claim traces to a listed source or to the store metadata. If sources disagree with the store, report it; the store wins for dims, dates and resolution.
- Use our own words; do not paste abstracts.
- Anything not found is listed as a gap (no DOI, no license, dead link), not guessed.
- License, provider url and citation are collected in the same pass.
- The 49 dynamical.org descriptions come from upstream on every build. Leave them; report problems only.

Review: in PR #193 (the user lifted the mark-up step). Its description has the before/after titles and licenses and the gaps.

### Dataset titles

Make titles consistent across the catalog. Propose a rule and a before/after list, reviewed with the descriptions.

- Proposed rule: `<short name> <what it is>`, with the provider only when the name is not known without it, and a place or period only when it is part of the product. No format or pipeline words ("ARCO", "virtual"), no versions unless two versions are listed. Up to about 50 characters so it fits a card.
- What is inconsistent today: some titles are a bare acronym ("ClimSim", "NASA RASI"), some name the process ("ERA5 (ARCO)"), some carry a version ("CHIRPS v2.0 Daily Precipitation"), and the order of provider, product and variable varies.
- LEAP uses title case and dynamical.org uses sentence case ("NOAA GFS forecast"). Pick one for LEAP. dynamical titles come from upstream, and the grouping in PR 6 relies on them starting with `leap:model_name`, so do not rename them without changing that.
- Item ids do not change: they are the page URLs and the ids in user code.
- Titles also pick the photo and colour today (`utils/colors.ts`, `utils/thumbnail.ts` hash the title), so renaming changes them until PR 6 replaces both.

Done when: every LEAP item has a reviewed title, summary and paragraph, at least one source or a listed gap, and a real or explicitly unknown license; `uv run pytest tests/` passes.

### PR 5 implementation notes (2026-11-24)

- **Metadata:** `scripts/enrich_datasets.py` writes `catalog/metadata.json` for all 48 stores. `datasets.yaml` wins. Rerun it after adding a store; a test fails until then.
- **`cube:*`** is one JSON string, `leap:cube`, by asset key. Real columns would give parquet a field per variable name. The parquet grows from 117 to about 310 KB.
- **Featured** order is `catalog/featured.yaml`: metaflux, noaa-gfs-forecast, era5, ecmwf-aifs-single-forecast (user, 2026-11-24; metaflux replaces llc4320-agulhas, see below). An unknown id fails the build.
- **ERA5** dates come from the store's `valid_time_*` attributes; its time axis is allocated to 2050.
- **Fixed on the way:** corrdiff-nyc and llc4320-agulhas are virtual but were not marked, so their snippets could not read data. corrdiff-nyc and nex-gddp-cmip6-virtual are datatrees, so their snippets opened an empty root; stores now name a group.
- **Licenses changed to match the source:** casm, caravan, climsim-lowres, pco2-testbed and glab-vod to CC-BY-4.0; era5 to the Copernicus licence (CC-BY-4.0 since PR 5c); ostia, grace-tws and srtm-dem to NASA EOSDIS open data; chirps-daily to public domain; modis-lai to the CC BY 4.0 of the authors' 4TU deposit, which covers the monthly 0.5° files only. The feedstock said CC BY-NC-ND for glab-vod; its Zenodo record says CC BY.
- **Wrong before:** grace-tws holds GRACE only, not GRACE-FO. srtm-dem is 32 sample tiles, not global. climsim-lowres has inputs only. nasa-rasi is the south-central US.
- **llc4320-agulhas is probably mislabelled at the source.** Its coordinates span 125W-110W, 55S-40S. The sibling store `australia.zarr` spans 20E-33E at the same latitudes, which is the Agulhas. The page says so.
- **Not listed:** CMIP6, which has no stores.
- **glab-vod follows Zenodo (10.5281/zenodo.10306095)** in three places: the catalog, the feedstock (leap-stc/VOD-GLAB#3, merged) and the store's root attributes (`license`, `doi`, `short_description`). The store commit is snapshot `1MHN49XVY9J8N6SPV4PG`; reset `main` to `BDRETC91RDB3B90SSQTG` to undo it. Arrays are unchanged.
- **modis-lai:** the producer's page (http only) states no license. The authors' 4TU deposit (10.4121/21858717) is CC BY 4.0 but holds the monthly 0.5° files. No support was found for the old CC0.
- **Links not checked:** many publisher and Zenodo pages block scripts, so those DOIs were checked by metadata.

### PR 5c implementation notes (2026-11-24)

- **Text:** the 25 LEAP entries get one-paragraph descriptions (about 90 words) and summaries of at most 120 characters, in US spelling. dynamical.org text stays as upstream writes it.
- **Variable labels and units:** `labels` and `units` in `datasets.yaml` override a variable in every store of the dataset; `relabel()` in `build_catalog.py` applies them and fails on an unknown variable. Stores are unchanged.
- **Corrected on the site:** CM2.6 u-wind units (1/s to m/s), RASI SSP5-8.5 soil moisture (m m-3 to m3 m-3).
- **Facts changed:** era5 is CC-BY-4.0 (adopted by the CDS, July 2025); ldeo-hpd is CC-BY-4.0; cm26-control is preindustrial; pco2-testbed CO2 flux is CESM only; nasa-rasi uses the Land Information System.

## PR 6 (3.1): listing redesign (search, facets, featured)

**Decision (2026-11-24): layout C.** The mockup is the visual reference: https://claude.ai/artifact/2zivn5sXUX5tNhdKnZNoS8 (private; version 2). It runs on the 74 published items.

| Option    | Layout                                                     | Status                                          |
| --------- | ---------------------------------------------------------- | ----------------------------------------------- |
| A. Rows   | Filter rail, text rows, no images                          | Not chosen; its rail and rows are reused in C   |
| B. Cards  | Filter chips on top, image cards                           | Not chosen; its cards and chips are reused in C |
| C. Hybrid | First screen with search and featured, then the list below | **Chosen**                                      |

First screen:

- Title, tagline, full-width search, four featured cards (photo, title, summary; no badge) ordered by `leap:featured`, and a "Browse all N datasets" link. It fills the viewport so no list cards show until you scroll.
- Typing in search hides the featured cards and brings the results up. Ticking a filter does not move the page.

List:

- Left filter rail with live counts: domain, kind, source, has map. OR inside a facet, AND across facets. On phones the rail sits behind a "Filters" button.
- Header line: result count, "Group by model" (on by default), removable filter chips with "Clear all", sort (featured, A-Z, longest record), and a Cards/Rows switch. **Cards are the default.**
- Card: 120px photo, title, summary, one spec line (coverage, resolution, frequency, dates), source and map badges.
- Row: same fields, no photo. A model group expands to list its datasets.
- Grouping uses dynamical's `model_name` (PR 4.5): 74 entries become 43. Featured items are not repeated at the top of the list.
- Photo tint and dot colour encode the first domain, replacing today's colour from the title hash.
- The "Query this catalog from Python" block sits below the list, collapsed.
- Empty state names the search text and offers "Clear search and filters".

Implementation:

- `components/catalog.tsx`, `components/feedstock-card.tsx`, `components/search-box.tsx`, `components/tag-filter.tsx`, `utils/colors.ts`, `utils/thumbnail.ts`. Ideas to reuse from `arco-icechunk2:components/catalog.tsx`: sorting and URL state.
- Search, filter, sort and layout state go in URL query params (not in the mockup).
- Controlled vocabularies, checked by `build_catalog.py`, both stored in `keywords`:
  - domain: atmosphere, ocean, land, hydrology, carbon, cryosphere
  - kind: observations, reanalysis, analysis, simulation, forecast, ML-ready
- `leap:featured` is an integer rank; lower comes first, and unset items are not featured.
- Images: request sized photos (`w=`, webp). Production sends about 7.4 MB for 32 cards; the mockup's 8 photos total about 120 KB. Grow the pool from 8 to about 30 in the same style (Unsplash license). Optional: a STAC asset with `roles: [thumbnail]` overrides the pool.
- Accessibility: `h1`/`h2`/`h3`, a `main` landmark, alt text, keyboard-reachable controls, label contrast of at least 4.5:1 (today about 2:1).

Done when: home matches the mockup at 1440 and 390 px with no sideways scroll, `(` and Enter work in search, and a shared URL restores the same view.

### PR 6 implementation notes (2026-11-24)

Front-end only; the live parquet is not rebuilt.

- **User answers:** grouped entries expand in place; blank spec fields ship as gaps; the photo pool stays at 8; the featured change waits for PR 5.
- **Logic** is in `utils/listing.ts`, tested in `tests/listing.test.mjs`. Titles sort with the `en` locale so server and browser agree.
- **URL state** (`utils/use-view.ts`): `q`, `domain`, `kind`, `source`, `map`, `sort`, `group`, `view`, and `open` for expanded groups. It is read with `useSyncExternalStore`, so `/` stays static and all 74 links are in its HTML. A hard load of a shared url shows the default view until hydration.
- **Back** on a detail page calls `router.back()` when it was opened from the list in this tab, otherwise it goes to `/`.
- **Different from the mockup:** "Longest record" sorts by end minus start (the mockup: earliest start). Group member names drop the model only at a word break ("NOAA RTMA-RU analysis"). Filter values with a count of 0 are not faded (contrast). The photo order differs past the featured four.
- **Detail pages until 6b:** new header, darker banner and dark "Access Data" text, because the domain colours are too pale for text.
- **Known:** a group shows the summary of its first dataset (A-Z), which can be too narrow (NASA IMERG says "Early Run").
- **Stale data:** `npm run build` reuses `.next/cache/fetch-cache` for up to an hour; delete it when a field or group is missing.

## PR 6b (3.1): detail page redesign

Visual reference: the three "Detail" views in the same mockup (GPCP, GFS forecast, CERES).

- No banner photo. Breadcrumb, badges, title and summary, then two columns: content on the left, facts on the right. On phones the facts come after the content.
- Content order: open this dataset, map, about, dimensions and variables, license and citation, other datasets of the same model.
- **One code block**, always visible, 14px, with a copy button. It replaces the "open" / "find" tabs. Datasets with several stores get a store picker, and the code passes `group`. dynamical example notebooks are listed below it.
- Dimensions and variables come from `cube:*` (PR 5), with a filter box when there are more than 8 variables.
- Facts: coverage, resolution, frequency, time range, format, version, license, providers, source, docs, dataset id.
- Map: dates instead of indices, coastlines, fit to the bbox, per-variable colour ranges. Datasets without a map say so.
- Discoverability: page titles use the dataset title (today `Feedstock: <slug>`), plus `sitemap`, `robots` and schema.org `Dataset` JSON-LD.
- User-facing text says "dataset", not "feedstock".

Done when: the three mockup pages match at 1440 and 390 px, and the shown snippets open lazily as pasted for one zarr, one icechunk, one grouped and one virtual store.

### PR 6b implementation notes (2026-11-24)

- **Detail-only fields** are in `FeedstockDetail` (`getFeedstockDetail`), so the home page does not carry them.
- **Colour range:** 2nd to 98th percentile of the first slice, through `ZarrLayer.queryData`; grids above 2 million cells are sampled around the centre. 0-360 grids answer for one half of the globe only (a zarr-layer limit, logged in the console).
- **Missing values:** zarr-layer 0.11 ignores its `fillValue` option when it draws, so `withFillValues` puts xarray's `_FillValue` into the zarr metadata. GRACE oceans are now blank.
- **Breadcrumb** replaces the Back button and restores the list view.
- **Coastlines:** Natural Earth 110m (public domain) in `public/`.
- **Checked:** 74 pages at 1440 and 390 px with no errors or sideways scroll, 8 maps, 74 JSON-LD blocks, and 7 snippets opened lazily (zarr, icechunk, grouped, virtual).

## PR 6c (3.1): UI review fixes (2026-12-01)

Review of the `modernize` preview at 1920, 1366 and 390 px, compared with Earthmover Marketplace, dynamical.org, Planetary Computer and source.coop.

- **Fixed in #196:** sideways scroll on home (`entrySpec` ran `line()` twice, so the spec had no break points); Map section hidden without a viewer; variables table shows 20 rows then "Show all"; code scrolls instead of wrapping in strings; hero min-height removed so "Browse all" sits under the featured cards; facet values with 0 matches disabled; footer says site code is MIT.
- **Decided:** keep stock photos on cards; no data-rendered thumbnails (user, 2026-12-01).
- **Later, each needs a go:** compact spec line under the detail title (as Earthmover and dynamical.org do); an "Add your dataset" link; "Open in" links for examples (Colab, Earthmover); `/` to focus search; the header "Datasets" link only matters once there are more pages.
- **Copy review (2026-12-01, in 6c):** all 25 LEAP descriptions rewritten in CarbonPlan's plain style. Each one now opens with what the dataset is and why it matters, with caveats and usage notes last (94 to 146 words). Summaries and titles are unchanged.
- **New kind `derived`:** a model or ML product that estimates something not measured directly (metaflux, casm, glab-vod, lcspp-avhrr, ldeo-hpd). ostia is now `analysis`. Retrievals such as modis-lai, grace-tws and glad-lclu stay `observations`.
- **License changes:** llc4320-agulhas is now "Not stated"; the CC-BY-NC-4.0 it had was the citing paper's license, not a data license. enatl60's CC0 covers only the one-month 60 m sample on Zenodo.
- **Open:** pco2-testbed CC-BY-4.0 and gpcp "No constraints" are unverified (figshare and NCEI blocked fetches; NCEI lists a use agreement PDF). The nasa-rasi producer and method are still not documented anywhere found.
- **Store kept over sources:** Caravan has 16,299 catchments in the store; the paper gives 6,830 (v1.4 added gauges). ClimSim low-res has 8 years in the store; the paper says 10. OSTIA ends in 2023 in the store; NASA lists data to 2024-01-01.
- **Newer versions upstream, stores not updated:** LDEO-HPD v2026 (1959 to 2025), Caravan 1.6 (store cites 1.5), CHIRPS v3 (v2 production ends after December 2026). The descriptions say so.
- **Not re-checked:** facts from the Nature, Wiley and AMS papers (pages blocked) come from PR 5's research.
- **Not checked in a browser:** the `derived` facet value and card layout with the new text.
- **Copy edit 3 (2026-12-11):**
  - **Style:**
    - Titles are sentence case, `<short name> <what it is>`, at most 50 characters.
    - Summaries are at most 120 characters; descriptions are 60 to 110 words. `test_leap_text_lengths` enforces these limits.
    - Providers are institutions. `host` is whoever serves our store, so Zenodo, Figshare, Hugging Face and the DAACs are now only in references.
  - **Fixed:**
    - ldeo-hpd stores hold fCO2, not pCO2.
    - climsim-lowres holds the 8 training and validation years.
    - LLC4320 was made by MIT, JPL and Ames for the ECCO project.
    - The OSTIA mask is only in the time-series store.
    - The GOTM heat-flux limit is on the absolute value.
    - GLAD built-up land shows expansion only.
  - **Resolved:** pco2-testbed is CC BY 4.0 (DataCite). The GPCP license matches the store attribute. The GRACE baseline stays 2005 to 2010, from the store's `time_mean_removed` (JPL's web page says 2004 to 2009).
  - **Checked by a data read (3 time steps, first member, all 3 stores):** in pco2-testbed, unsampled ocean cells in the `_socat` variables hold 0; NaN marks land only. The description says so and tells users to select with `socat_mask`.
- **dynamical.org (report only):** titles carry "virtual", which the LEAP title rule bans; variants share identical summaries. CHIRPS is listed twice: LEAP `chirps-daily` and dynamical "UCSB CHC CHIRPS analysis" (final and preliminary).

## PR 7 (4.1 + 4.2 + 5.2): icechunk 2 on OSN with web-map and optional time-series branches

**On hold (2026-11-24, user decision).** Do not start rewrites or transfers until the user says so.

1. **Checklist (go/no-go gate).** Inventory every LEAP store: size, zarr version, chunking, CRS, and whether it is curvilinear.
   - Done as a script; see "Storage inventory" below. The user approves a per-dataset list from it.
2. **Migrate.** Add `scripts/migrate_dataset.py <id>`, adapting `build_pyramids.py` from the reference branch. It runs on Coiled only.
   - Output repo: `s3://leap-pangeo-pipeline/arco/<id>.icechunk`.
   - Branch `main`: web-map chunking by default (changed 2026-12-01, see the decision matrix below). Pyramids where the grid needs them.
   - Optional branch `timeseries`: only for datasets where long point or regional time series are a main use.
   - Chunk and shard shapes come from spacetimer (`spacetimer.recommend(ds, mode)`, modes `time`, `space`, `balanced`, `web`; `spacetimer.report(ds, encoding)` counts chunks read per map and per time series). https://github.com/norlandrhagen/spacetimer
   - High-res rectilinear datasets get topozarr pyramids (`topozarr>=0.4.1`, the `arco` dependency group in `pyproject.toml`). Curvilinear datasets get no pyramid.
   - Virtualize instead of rewriting where the source chunks are already good and the original is kept (corrdiff, llc4320). Never delete the originals.
3. **Verify.** Open both branches and compare a sample of values against the source. Record the result in `catalog/arco.json`.
4. **Repoint.** For verified datasets only:
   - Add icechunk assets, with `roles: [data, visual]` for `main` and `roles: [data]` for `timeseries` where it exists, each recording its branch.
   - The viewer reads `main` through `icechunk-js` (see the gotcha above).
5. This PR can be split into batches of datasets if it gets too large.

### Migration script (2026-12-08)

The user's decisions replace the branch layout above:

- **Separate stores, not branches** (as dynamical.org does): `arco/<name>.icechunk` for web and `arco/<name>-timeseries.icechunk` for time series.
- **Script:** `scripts/migrate.py`, run on the LEAP JupyterHub. The job table at its top lists every store and its action:
  - `attrs`: chunks kept; geozarr attrs and `zarr-layer` 2/98% clims committed in place.
  - `rewrite`: spacetimer `web` chunks (casm, corrdiff-nyc; corrdiff is rewritten from its virtual refs into `corrdiff-nyc-chunked`).
  - `pyramid`: topozarr `levels="auto"` (modis-lai, lcspp-avhrr, chirps-daily, ostia).
  - Time-series stores: ostia, chirps-daily, pisco eo, metaflux daily.
- **Resumable:** every step is an icechunk commit `migrate:<step>`; a rerun skips committed steps.
- **Checks:** `--report` prints spacetimer read costs with no writes. Tests: `tests/test_migrate.py`.
- **Flag variables** (ostia `mask`, lcspp `lcspp_qa`) are left out of the pyramids, because topozarr allows one resampling method per store.

### Storage inventory (2026-12-01)

- **Script:** `uv run scripts/inventory.py` (about 2.5 min). Metadata reads and anonymous object listings only. `--only <ids>` for some datasets, `--html-only` to rebuild the page from the saved JSON, `--out-dir` for the output folder (default: repo root, gitignored).
  - Files: `scripts/inventory.py`, `scripts/inventory_template.html`, `tests/test_inventory.py`. Writes `inventory.json` and `inventory.html`.
  - Scope: LEAP buckets only (bucket name starts with `leap-`: OSN `leap-pangeo-*`, GCS `leap-*`). External stores in the catalog (era5, cm26, ldeo-hpd, glad, nasa-rasi, nex-gddp) are left out.
  - Status is a hint: `transfer` (LEAP bucket off OSN), `rewrite` (zarr v2 or icechunk v1 on OSN), `rechunk` (a stored object, the shard when sharded, over 100 MB, or every object under 1 MB), `leave` (virtual), `keep`.
- **Page:** https://claude.ai/artifact/MpdE8NrcK1sLpVN5LanS8W (private; version 5 replaces the hand-built 2026-10-14 survey).
- **Findings** (33 stores, all in OSN `leap-pangeo-pipeline`; the catalog points at no LEAP GCS bucket):
  - Rewrite (zarr v2): chirps-daily (65 GB), modis-lai (16 GB), casm (11 GB). All three also have 100-330 MB chunks.
  - Rechunk: ostia (zarr v3, 246 GB, 115-260 MB chunks). ceres-ebaf `record-mean` (0.3 MB, tiny; low priority).
  - Leave: corrdiff-nyc and llc4320-agulhas (virtual over the originals).
  - Keep: the rest are icechunk 2 with inner chunks of 0.5 MB or less in shards of about 100 MB. climsim, gotm, grace and enatl60-60m moved to `arco/` since October.
  - Not listed: anonymous listing of ldeo-hpd's bucket fails; it is external anyway.

### Decision matrix (ideas, 2026-12-01; not started)

Per dataset, answer two questions. Default chunking is for web maps (zarr-layer); a time-series branch is the exception.

1. **Pyramid?** Add topozarr multiscales when the grid is rectilinear and at least about 2048 px wide; zoomed out, a full-res global map would read hundreds of chunks.
2. **Time-series branch?** Add a `timeseries` branch (spacetimer `time` mode) only when long point or regional time series are a main use and the web layout makes them slow. Check with `spacetimer.report` on the `main` layout first; shards may already make it fast enough.

First pass from the inventory (grid is x by y):

| Dataset                                          | Grid                     | Now                    | Pyramid                        | Time-series branch                    |
| ------------------------------------------------ | ------------------------ | ---------------------- | ------------------------------ | ------------------------------------- |
| ostia                                            | 7200 x 3600, 15340 days  | zarr v3, 115-260 MB    | yes                            | candidate (daily SST since 1982)      |
| chirps-daily                                     | 7200 x 2000, 16010 days  | zarr v2, 115 MB        | yes                            | candidate (precip at stations/basins) |
| modis-lai                                        | 7200 x 3600, 874 steps   | zarr v2, 104 MB        | yes                            | probably not                          |
| lcspp-avhrr                                      | 7200 x 3600, 1008 steps  | icechunk 2, web chunks | yes (map on today, no pyramid) | probably not                          |
| enatl60 (60m, 600m)                              | 8354 x 4729, curvilinear | icechunk 2, web chunks | no (curvilinear)               | no                                    |
| pisco-eo                                         | 1422 x 1982, regional    | icechunk 2, web chunks | maybe (borderline)             | candidate (36 years daily)            |
| metaflux daily                                   | 1440 x 720, 7670 days    | icechunk 2, web chunks | no                             | candidate                             |
| gpcp-daily                                       | 360 x 180, 10378 days    | icechunk 2, web chunks | no                             | maybe (small; one shard set is cheap) |
| casm                                             | 1298 x 511               | zarr v2, 329 MB        | no                             | maybe                                 |
| glab-vod, pisco-tmax, grace, ceres, pco2-testbed | 1° to 0.25°              | icechunk 2, web chunks | no                             | no                                    |
| climsim, gotm, caravan                           | not a map                | icechunk 2 / zarr v3   | n/a                            | n/a; caravan is already per-basin     |
| srtm-dem                                         | 32 tiles of 3601 x 3601  | icechunk 2             | no (tiles, not a mosaic)       | n/a                                   |

**Visualization hints (user, 2026-12-01).** Every web-map copy, pyramid or flat, gets per-variable colormap hints from topozarr (https://carbonplan.github.io/topozarr/usage/#visualization-hints).

- API (topozarr 0.4.1 source; `layer_hints` exists since 0.0.6): `layer_hints={var: ZarrLayerVarConfig(colormap=..., clim=[lo, hi])}` (`topozarr.metadata`), passed to `create_pyramid(...)` or `create_geozarr_metadata(...)` for a flat store. They are written to the root group attrs as `"zarr-layer": {var: {"clim": [...], "colormap": ...}}`. Data is unchanged.
- topozarr does not compute `clim`; we do. Use xarray's `robust=True` rule: the 2nd and 98th percentiles (`xarray.plot` `ROBUST_PERCENTILE = 2.0`), NaNs and fill values dropped. Compute it on the Coiled VM from a sample (for example a few time slices spread over the record), not the full array. Record the sample used.
- Colormap per variable: a sequential map by default, a diverging map centered on 0 for anomalies and signed fluxes. Pick from the `@carbonplan/colormaps` names zarr-layer accepts.
- Viewer: read `zarr-layer` hints when present; keep today's client-side 2-98 percentile of the first slice (PR 6b) as the fallback. GRACE and MetaFlux (PR 4.6 notes) are the first checks.
- Pinned `topozarr>=0.4.1` (latest, 2026-12-01) in the `arco` dependency group: `uv run --group arco ...`. The `dev` group and CI do not install it. It needs Python 3.12+, so the requirement has a `python_version >= '3.12'` marker (the project allows 3.11).

Next steps when PR 7 starts:

- Run `spacetimer.report` on each candidate's current layout (lazy, local) to see chunks read per map and per time series.
- Ask the user which datasets have time-series users before building any `timeseries` branch.
- Add pyramid and time-series columns to `scripts/inventory.py` once the rules are settled.

## PR 8 (5.3): shut down the fly.io services

- Starts after PRs 3 and 5 are on `modernize` and the user has deployed them.
- Search the `leap-stc` and `carbonplan` orgs for other users of zarr-proxy, ncview-js and html-reprs.
- Confirm with the user, then scale the fly apps to zero. After one quiet week, destroy them.

---

## PR 9: map previews for dynamical.org virtual GRIB stores (2026-12-01)

The viewer decodes GRIB chunks in the browser with `@mattnucc/gribberish` (WASM), which is loaded only when the store is virtual.

- `scripts/build_catalog.py`: the `DYNAMICAL_VIEWER` set (12 ids: GFS 2, GEFS 4, IFS ENS 4, AIFS 2) sets `viewer`. The crawl raises if an id disappears upstream.
- Install: npm skips the `wasm32` optional package on every real CPU, and a direct dependency fails with EBADPLATFORM. A `postinstall` script (`npm install --no-save --cpu=wasm32`) adds it after `npm ci` without pruning native packages or touching the lockfile. Tested with a fresh `npm ci`. Vercel runs the same hook.
- `zarr-map-viewer.tsx`: gribberish 1.11 reads zarrita 0.5's `meta.data_type`, but zarrita 0.7 passes `dataType`. A small shim maps it; report upstream.
- **No COOP/COEP headers needed.** The decoder works without cross-origin isolation in Chromium, Firefox and WebKit (tested with the headers stripped). So client-side navigation from `/` and the Unsplash photos are unaffected.
- `lead_time` shows as `+6 h` (`cfDurations` in `utils/map.ts`).
- Browser checks (Playwright, local parquet): GFS, GEFS 35-day, IFS 0.25 and 0.1, and AIFS draw in all three engines with one ranged GET per frame to the NOAA or ECMWF bucket (ECMWF goes to `storage.googleapis.com/ecmwf-open-data`). On the IFS 0.1 store a lead-time step takes about 0.4 s and the JS heap is about 130 MB, so both 0.1 stores stay in. metaflux and gpcp-daily still draw and load no WASM.
- The "Has map" facet goes from 6 to 18 datasets (it counts datasets, not stores).
- Averaged variables (for example `albedo_surface`, first in the GFS list) have no chunk at lead 0, so the viewer opens on `temperature_2m` when a store has it.
- Known: on 0.1 grids the colour range is sampled near the centre, so the poles saturate.
- Follow-ups: Lambert grids are done in PR 15, WeatherNext in PR 16.

## PR 15: map previews for Lambert-grid GRIB stores (2026-12-11)

- `DYNAMICAL_VIEWER` gains 12 virtual stores: HRRR 3, RTMA 2, URMA 1, RRFS 4, REFS 2.
- Their variables have no `grid_mapping`, so the viewer passes `/spatial_ref`'s `crs_wkt` to zarr-layer as `proj4`. Virtual stores only: casm also has a `spatial_ref`, whose WKT2 proj4 cannot parse.
- REFS 3-hourly has no `temperature_2m`, so it opens on `total_precipitation_3_hour_surface`.
- Checked in Chromium against a local parquet: all 12 draw, line up with the coastline, and make one ranged GET per frame. GFS and casm still draw.
- The maps appear on the site once the catalog parquet is rebuilt and uploaded.

## PR 16: map previews for WeatherNext (2026-12-11)

- `DYNAMICAL_VIEWER` gains WeatherNext 2 (operational, historical) and the two 0.1 degree WeatherNext 3 stores. They are plain Zarr chunks, not GRIB.
- Their degree axes are named x/y. The viewer passes a store's WKT to zarr-layer only when it is projected, so these fall back to EPSG:4326.
- The 0.05 degree WeatherNext 3 stores are on hold: 78 MB per 2 m temperature frame. 0.1 degree is 20 MB, WeatherNext 2 is 2.4 MB (operational) and 9.6 MB (historical).
- Known: the grids run 0 to 360 degrees, and zarr-layer 0.12 samples the colour range from the eastern half only.

## Verification for every PR

- **Python:** `uv run pytest tests/` (offline), `uv run scripts/build_catalog.py --out catalog.parquet`, then a `rustac.search` smoke test.
- **Web:** `npm run build`, then `npm run dev`. Check the home page, the facets, one LEAP and one dynamical detail page, the snippet copy button, and the viewer where it is enabled.
- **Data:** only lazy reads locally. Heavier work runs on Coiled with the user's approval.

## Open questions

- spacetimer settings per dataset (PR 7). The API is known; see the decision matrix.
- OSN CORS preflights deny every origin except production and allow no request headers. Simple GETs work everywhere, so this only matters if a client starts sending suffix ranges or custom headers. Ask the admins to allow `Range` in preflights? (low priority)
- Whether to keep, add pyramids or a `timeseries` branch to, or rebuild the 8 existing single-branch ARCO repos (PR 7).
