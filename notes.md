## Catalog

## LEAP-data-catalog - modernization and updates

#### 1. Core catalog:

1.1 Previously we used the pangeo-forge model, where each dataset/feedstock contained a yaml file of metadata.
We would then collate all of those and combine them into a single unified web catalog. This is very bespoke and we don't use pangeo forge anymore.
We should take our current catalog, and switch it over to STAC and store it as a stac-geoparquet on GCS.
1.2
We should update the web / next-js app to read this STAC catalog, maybe there is some existing tooling stac-webmap? (devseed projects) we can use to not totally re-invent the stack.
In addition to the web viewer / catalog, we will have a snippet of how to access the STAC catalog with python.
1.3 + or future - let's have some basic usage examples of searching for datasets.

#### 2. Update catalog records

2.1 Let's take our leap catalog datasets and add in the STAC entries from the dynamical.org datasets, this will expand the public dataset options.
2.2 We could think about refining the metadata and description and titles for our datasets to make them more useful / discoverable.

#### 3. Web catalog search, discoverability and filters.

3.1 Let's use the new STAC spec and update metadata as needed to add keywords and filters, so we can have a nice click and fast search to discover datasets. Let's also have a light ranking of 'featured' datasets.
Look at dynamical.org's catalog, source-coops catalog and earthmover marketplace for earthscience catalog tips in design UI/UX.

#### 4.

Migrate GCS - LEAP datasets to LEAP's osn bucket and update encoding.
4.1 Once we feel good about the previous pieces, we should move over the LEAP public datasets stored on gcp to OSN.
We will want to update them from zarr v2 etc. to Icechunk 2+, we will want two branches (or main + viz?time-series?),
where we use the library spacetimer to create encoding/chunking/sharding recs. for a time-series and web viz copy.
4.2 Let's update our catalog to these dataset copies

#### 5.

Web catalog viz:
5.1 Let's replace any zarr-proxy with zarr-layer and point to the Icechunk stores (web branch) for Viz.
5.2 If needed, maybe not, we can create pyramids with topozarr for any very high-res leap datasets.
5.3 let's be sure to shut down the zarr-proxy fly.io? service.

- update to STAC
  - standardize catalog spec + allows programatic usage
  - Add dynamical.org datasets
  - migrate datasets (get checklist) to OSN from gcp
    - rechunk with time and web branches. spacetimer + topozarr for viz chunk/sharding recs
  - Replace zarr-proxy with zarr-layer
-

The plan is updated. The new branching comes first: step 0 commits the WIP to arco-icechunk2, pulls main, and cuts modernize. Every PR now branches from modernize and targets it, stacked in order.

The review is mostly right. I took 8 of its 10 points, dropped one, and changed one:

- Took:
  - Uncommitted changes: step 0 now saves the 15 modified files to arco-icechunk2 before any checkout.
  - OSN vs GCS: the plan now gives the reason in one line: the data is moving to OSN, OSN has no egress fees, and the October decision already chose it.
  - html-reprs: removal now happens only in PR 5, where the variable metadata that replaces it is added.
  - Rebuilds: manual on purpose until the dynamical.org merge. That PR adds a weekly GitHub Action and a rebuild on changes to datasets.yaml. The Action needs an OSN write key stored as a GitHub secret; that choice is
    yours.
  - Offline tests: the few STAC schemas get saved into the repo and the tests check against those copies, so they never hit the network.
  - Earlier viewer: the zarr-layer viewer is now PR 3 and points at the current stores. Only stores flagged as suitable for web display get a map. This removes the ncview-js and zarr-proxy dependency months earlier, so the
    fly.io shutdown can happen after PRs 3 and 5.
  - Storage extension: dropped. Each asset gets an https link plus an alternate s3:// link.
  - Design research: now its own step before PR 1, so PR 2's UI choices can use it.
- Dropped: the "repeated PR 9 heading". The heading appeared only once.
- Changed: the detail-page problem is already handled. next.config.mjs on main has no static export, so pages for new dataset ids render on demand. Data refetches hourly, so a new dataset shows up within about an hour with
  no redeploy. I only added an explicit revalidate = 3600 and a check for it.
- PR count: I merged more than the reviewer suggested: 11 PRs down to 8. The search examples went into PR 2, and the GCS checklist, migration and repoint went into PR 7.

I didn't check the spacetimer API or the OSN bucket's CORS settings; both are listed as steps in the plan. PR 7 is large and may need splitting into batches of datasets.

─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
Ready to code?

Here is Claude's plan:
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
LEAP data catalog modernization: multi-PR plan

Context

main still reads the retired pangeo-forge catalog. It fetches consolidated-web-catalog.json from leap-stc/data-management in utils/get-feedstocks.ts. It also depends on two fly.io services: html-reprs.fly.dev
(utils/get-xarray-html-repr.ts) and ncview-js/zarr-proxy (app/feedstock/[slug]/data-viewer.tsx).

Goal: a standard STAC catalog stored as stac-geoparquet, a Next.js app that reads it, the dynamical.org datasets merged in, better search, LEAP data moved from GCS to icechunk 2 on OSN, a zarr-layer viewer, and the fly
services shut down.

Decisions (2026-11-23)

- Branching.
  - Pull main and cut a long-lived modernize branch from it.
  - Each PR below branches from modernize and targets modernize, stacked in order.
  - modernize merges to main when a usable milestone is reached: after PR 2, then after PR 7.
- Reference branch. Keep arco-icechunk2 as a reference only. It prototypes most of this. Copy pieces only where they hold up.
- Catalog location. The catalog is on OSN, not GCS: s3://leap-pangeo-pipeline/catalog/catalog.parquet. Public URL: https://nyu1.osn.mghpcc.org/leap-pangeo-pipeline/catalog/catalog.parquet.
  - Why: the data is moving to OSN (section 4). OSN has no egress fees. The October decision already set this location.
- Rebuilds. Manual on purpose until PR 4 (uv run scripts/with_osn.py ... build_catalog.py --upload). PR 4 adds a weekly GitHub Action plus a rebuild on push to catalog/datasets.yaml.
  - The Action needs an OSN write key stored as a GitHub secret. Never pass it through public batch-job inputs.
  - Choosing a scoped key for the Action is the user's call.
- New datasets. Detail pages already render on demand. next.config.mjs has no static export, so dynamicParams defaults to true. Pages are pre-rendered through generateStaticParams, and fetches use revalidate: 3600.
  - A new Item gets a page within about an hour with no redeploy.
  - Keep this. Add export const revalidate = 3600 on the page to make it explicit.

Branch design flaws to fix

- One Item per dataset, one asset per store. The branch makes one row per store and regroups rows by title.
- Spec-valid fields. providers must be objects ({name, roles, url}), not strings. Custom fields get a leap: prefix (leap:featured, leap:source). Facets go in standard keywords.
- Datacube extension (cube:dimensions, cube:variables) replaces variables/n_variables and the html-reprs dependency.
- Access fields. No storage extension for now. Each asset gets an https href plus the alternate-assets field alternate.s3.href, which carries the s3:// URI for Python.
- Validation in tests. The branch never validates Items. The test suite now does.

---

Step 0: housekeeping (before PR 1)

1.  On arco-icechunk2, commit the 15 modified files plus utils/format.ts as a WIP reference commit, then push.
    - Leave catalog.parquet and scripts/**pycache**/ untracked, or add them to .gitignore.
2.  Run git checkout main && git pull, then git checkout -b modernize && git push -u origin modernize.

Step 0.5: design research (about 1 hour, no code)

- Notes on UI/UX from dynamical.org/catalog, source.coop, and the Earthmover marketplace. Cover card layout, facets, featured items, detail page structure, and access snippets.
- Output: one short notes artifact. It informs PR 2 and PR 6.

PR 1 (1.1): STAC source of truth and stac-geoparquet build (Python only, no web change)

New files:

- catalog/datasets.yaml: hand-edited source, one entry per dataset with a list of stores.
- scripts/seed_datasets.py: one-off conversion of consolidated-web-catalog.json to datasets.yaml. Reference: branch scripts/seed_datasets.py.
  - Drop the ncsa.osn.xsede.org entries, which time out.
  - Map stores[] to assets.
  - Map maintainers to providers (role processor).
  - Map links to STAC links.
- scripts/build_catalog.py: PEP 723 uv script that reads the yaml, writes catalog.parquet with rustac, and takes an optional --upload. Reference: the branch's asset() and item() (https href translation, dotted-bucket
  path-style).
- scripts/with_osn.py: copy from the branch. It injects the rclone leappipeline keys as env vars and never prints them.
- tests/test_build_catalog.py, offline by default:
  - Structural checks: required fields, unique ids, provider objects, an https href for each s3/gs asset, leap: prefixes.
  - Schema validation: vendor the few JSON schemas the Items use (STAC 1.1 item, alternate-assets; datacube added in PR 5) into tests/schemas/ and validate with jsonschema. No network.
- pyproject.toml: minimal, dev deps only (pytest, jsonschema, rustac, pyyaml, obstore), so uv run pytest works.

Item shape:

- id, bbox/geometry (global default), start_datetime/end_datetime (null datetime)
- title, description, keywords, license (SPDX id, or other plus a license link), providers[]
- assets.<store-name>: href (https), type (match dynamical.org's zarr/icechunk media types), roles: [data], alternate.s3.href

Upload: obstore S3Store to the OSN endpoint, run through with_osn.py. Check that the bucket's CORS allows a browser GET of the parquet.

Done when:

- uv run scripts/build_catalog.py --out catalog.parquet writes a file that validates.
- uv run pytest tests/test_build_catalog.py passes offline.
- rustac.search("catalog.parquet", q="ocean") returns rows.
- The file is uploaded and fetchable over https.

PR 2 (1.2 + 1.3): web app reads STAC parquet, Python snippet, search examples

- Replace the fetch in utils/get-feedstocks.ts with hyparquet (parquetReadObjects), as on the branch. Map each Item into the existing Feedstock/Store types in types/types.ts, so components stay mostly untouched.
- Keep the ?catalog= override and add NEXT_PUBLIC_CATALOG_URL.
- Rewrite app/feedstock/[slug]/code-snippet.tsx: STAC lookup with rustac.search(url, ids=[...]), then the asset href, then xr.open_zarr / icechunk.
- Add a README section plus examples/search_catalog.py covering:
  - rustac search by keyword, bbox and datetime
  - DuckDB read_parquet over https
  - opening a found asset with xarray
- Add only an "Open in stac-map" link pointing at the parquet URL. Do not embed stac-map or adopt stac-browser: both are item and map explorers, not dataset catalogs.
- html-reprs stays until PR 5, because there is no variable metadata to replace it yet.

PR 3 (5.1, early): zarr-layer viewer on current stores

- Add @carbonplan/zarr-layer + zarrita + maplibre-gl, dynamically imported to avoid SSR breakage. Point the viewer at the current zarr v2/v3 stores over https. Reference: the branch's zarr-map-viewer.tsx.
- Show the viewer only for stores that suit web display: rectilinear, small enough chunks, CORS-readable. Use a per-asset flag set in datasets.yaml. Other stores show no map until their viz branch exists (PR 7).
- Remove the ncview-js link from data-viewer.tsx. Nothing in this app uses zarr-proxy after this PR.

PR 4 (2.1): merge dynamical.org STAC and scheduled rebuild

- Add to build_catalog.py: crawl https://stac.dynamical.org/catalog.json and convert its Collections to Items with leap:source = "dynamical", keeping their assets and links. Dedupe by id, and add a mapping test against a
  saved fixture (offline).
- Add .github/workflows/build-catalog.yml: weekly cron plus a run on push to catalog/datasets.yaml. It builds, tests, and uploads with an OSN secret.

PR 5 (2.2): metadata enrichment and editorial pass

- Add scripts/enrich_datasets.py: lazy reads only (metadata, dims, coords) that fill cube:dimensions, cube:variables, temporal extent and bbox. It writes to catalog/metadata.json, and values in datasets.yaml override it.
  Vendor the datacube schema for tests.
- Rewrite titles, summaries and descriptions (user review needed).
- Remove html-reprs.fly.dev (utils/get-xarray-html-repr.ts, the dataset-repr components) and use a variable table built from cube:variables.

PR 6 (3.1): search, facets, featured

- Controlled vocabularies, checked in the build: domain (atmosphere, ocean, land, hydrology, carbon, cryosphere) and kind (observations, reanalysis, simulation, forecast, ML-ready), both stored in keywords. Add
  leap:featured (a rank integer).
- UI, following the step 0.5 notes: client-side text search over title, summary and keywords; select-only facet chips; featured first. Update components/catalog.tsx, components/search-box.tsx and components/tag-filter.tsx.

PR 7 (4.0 + 4.1 + 4.2 + 5.2): migrate to icechunk 2 on OSN and repoint

1.  Checklist (go/no-go gate). Inventory each GCS store: size, zarr version, chunking, CRS, and whether it is curvilinear. Reuse the inventory artifact (⧉ https://claude.ai/artifact/MpdE8NrcK1sLpVN5LanS8W) where it is still
    valid.
    - The user approves a per-dataset list. Large stores need an explicit go.
    - Datasets in other buckets stay external: ERA5/cm26 in gs://cmip6, ldeo-hpd.
      - The user approves a per-dataset list. Large stores need an explicit go.
      - Datasets in other buckets stay external: ERA5/cm26 in gs://cmip6, ldeo-hpd.
    2.  Migrate. Add scripts/migrate_dataset.py <id>, run on a Coiled VM in-region (graviton r/m/c8g or c9g). It never runs locally. Output repo: s3://leap-pangeo-pipeline/arco/<id>.icechunk.
        - Branch main: time-series chunking and sharding chosen by spacetimer. Check spacetimer's API before writing code.
        - Branch viz: spatial chunks for web display. High-res rectilinear datasets get topozarr pyramids. Curvilinear datasets (LLC4320, eNATL) get no pyramid.
        - Virtualize instead of rewriting where chunks are already good and the original is kept (corrdiff, llc4320). Never delete the originals.
    3.  Verify. Record status in catalog/arco.json. Verify by opening both branches and comparing a sample of values.
    4.  Repoint. For verified datasets only, add icechunk assets (roles: [data] for main, [visual] for viz, with a branch field). Switch the viewer to viz through icechunk-js.
        - Known issue: the icechunk-js 0.6.0 flexbuffer metadata bug. Avoid getSnapshotMetadata().
        - Large: this can be split per dataset batch if needed.

    PR 8 (5.3): shut down the fly.io services

    - Can start right after PRs 3 and 5 merge to main.
    - Grep the leap-stc org for other consumers of zarr-proxy and html-reprs.
    - Confirm with the user, then scale the fly apps to zero, wait one week, then destroy them.

    ***

    Verification (each PR)

    - Python: uv run pytest tests/ (offline), then uv run scripts/build_catalog.py --out catalog.parquet and a rustac.search smoke test.
    - Web: npm run build && npm run dev. Check the home page, the facets, one LEAP and one dynamical detail page, and the snippet copy. Load a page for an id missing from the build to confirm on-demand rendering.
    - Data PRs: only lazy reads locally. Anything heavier runs on Coiled and is approved by the user.

    Next session

    Run step 0 (commit the WIP to arco-icechunk2, then pull main and cut modernize). Then cut stac-1 from modernize and start PR 1.

## Dataset feedback review (2026-12-11)

Status key: FIX-UI (frontend only), FIX-META (attrs or small arrays on OSN, pipeline keys), FIX-DATA (rewrite on an in-region VM), NO (won't do, with reason), OK (no action).

---

### A. Listing and home page

**A1. Default vs A-Z sort look the same.** Status: FIX-UI.

- Cause: `utils/listing.ts:149-163`. With no search query, Default gives every dataset the same rank and only pushes dynamical.org to the end. Ties then fall back to title order. The first 6 entries are identical in both orders (Caravan, CASM, CERES, CHIRPS, ClimSim, CorrDiff).
- Fix: rank with no query by (LEAP first, has map, has thumbnail, title). Reuse `rank`/`compareTitles` and `hasMap` (`listing.ts:42`).

**A2. Format facet (zarr / icechunk / virtual / parquet / csv).** Status: FIX-UI.

- Data is there per store: `Store.format` plus `Store.virtual` (`utils/get-feedstocks.ts:61-79`).
- Current counts: 42 icechunk, 44 virtual icechunk, 11 zarr. There is no parquet or csv yet.
- `get-feedstocks.ts:72` would label any non-icechunk store "zarr". Fix that line too.
- Work: add `'format'` to the facet machinery in `utils/listing.ts` (FACETS, facetValues, View, parseView, clearedFilters, facetCounts). `filter-rail.tsx` renders it with no change. Update `tests/listing.test.mjs:116`.

**A3. Featured: 2 best LEAP, 1 dynamical, 1 other external.** Status: FIX-META (catalog yaml only).

- Today (`catalog/featured.yaml`): metaflux, noaa-gfs-forecast, era5, ecmwf-aifs-single-forecast.
- Two of those (gfs, aifs) point at the non-virtual store, which has no map. era5 has no map either.
- Proposed:
  - LEAP: ostia and grace-tws (map, thumbnail, smooth playback). metaflux is an alternative.
  - dynamical.org: `noaa-gfs-forecast-virtual` (map and thumbnail).
  - Other external: era5 (thumbnail only). No non-dynamical external dataset has a working map; nex-gddp-cmip6-virtual is the other option.
- Rebuild catalog.parquet afterwards. The local copy is stale (Dec 1).

**A4. Pyramid icon.** Status: FIX-UI.

- `Store.pyramid` already exists (`leap:pyramid`). It is set on ostia, chirps-daily, modis-lai and lcspp-avhrr.
- Add a `PyramidBadge` next to `MapBadge` in `components/entry-parts.tsx:58-75`. It then shows on the card, the row and the detail header.
- Add one line to `facts.tsx:54`.

---

### B. Datasets with no map

How the gate works: a map shows only for stores with `viewer: true` in `catalog/datasets.yaml` (`dataset-page.tsx:178`). The viewer also needs lat/lon or y/x dims (`zarr-map-viewer.tsx:22-29`), opens icechunk only, and has no group prop.

| Dataset         | Finding                                                                                                                | Verdict                                                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| ceres-ebaf      | Regular 1° lat/lon, good chunks. Data sits in groups (`monthly`).                                                      | FIX-UI: add group support, set `viewer: true` on `monthly`                                                                            |
| pco2-testbed    | Regular 1°, dims `ylat`/`xlon`, already has geozarr attrs. Longitudes run 0-360.                                       | FIX-UI: add `ylat`/`xlon` to the LAT/LON sets, `viewer: true`, test 0-360                                                             |
| ldeo-hpd        | Regular 1°, plain zarr v2 on `s3://carbonplan-data-viewer`                                                             | FIX-DATA (small): copy to OSN icechunk with the migrate pattern, then `viewer: true`                                                  |
| corrdiff-nyc    | HRRR Lambert grid, exactly regular 3 km once projected. Only 2-D lat/lon, no 1-D x/y. Chunks 128².                     | FIX-META: write 1-D x/y and `proj:` attrs per group, add group support                                                                |
| cm26-control    | `gs://cmip6` zarr v2. Ocean grid is 2700x3600 with irregular lat and lon -280..80, 39 MB frames, no pyramid.           | FIX-DATA: web copy, wrap lon, regrid lat, pyramid. VM job.                                                                            |
| enatl60         | Curvilinear NEMO grid (2-D nav_lat/lon, not separable), 39.5M cells per frame, float64, about 47% zero nav_lat padding | FIX-DATA: regrid plus pyramid. zarr-layer reprojects regular grids in any proj4 CRS but does not take 2-D curvilinear coords. VM job. |
| llc4320-agulhas | Confirmed SE Pacific (lon -125..-110, lat -55..-40), not Agulhas. Virtual 148 MB 3-D chunks, irregular lat.            | FIX-DATA: surface-only web copy, regridded. Fix the title and description first.                                                      |
| gotm            | 1-D table of ML samples (`indexes`, `sigma`), no grid                                                                  | NO: not a map                                                                                                                         |
| srtm-dem        | 32 unrelated 1°x1° tiles stacked on `tile_id` (3601²), coords on the wrong dims                                        | NO for now. Options: a tile picker, or rebuild as a sparse mosaic with a pyramid. The user's "weird processing" read is correct.      |

---

### C. Data quality and colormaps

**C1. CASM lines.** Status: FIX-DATA. This overturns the 12-11 "missing in source, not a bug" note in part.

- The lines are rows and columns missing from the source, which is `s3://leap-pangeo-pipeline/CASM/obstore/casm.zarr` on OSN. That source is also missing them, so the old version would show the same lines.
- But `to_ease2` (`git show 0ff67c0:scripts/migrate.py:153-168`) reindexed onto the full grid and made the gaps visible: 90 columns and 19 rows, mostly single cells every 7-8° of longitude.
- Fix: `interpolate_na(limit=4)` on x/y in the rewrite, then rewrite `arco/casm.icechunk`. The viewer's EPSG:6933 handling is correct.

**C2. CHIRPS daily.** Status: FIX-UI.

- Colormap: `cmo.rain`. Its lowest color is near-white (`eeedf3`), so dry land renders white.
- Fix: add a zarr-layer `customFrag` that discards values below 0.1 mm for precip rules only. Apply the same mask in `scripts/build_thumbnails.py` so cards match the map.
- Keep `cmo.rain`. It is in the white-blue-purple family that NOAA and CHC use for precip.
- 50S-50N: correct. CHIRPS is quasi-global by design, and the alignment is correct.

**C3. GLAB-VOD patchy and misaligned.** Status: FIX-DATA. This is a real processing bug.

- The store holds EASE-2 lat/lon as plain 1-D arrays. Latitude spacing is non-uniform, and 142 longitude columns are missing (about 37°, with one 53-column gap).
- zarr-layer assumes uniform spacing, so cells shift by up to tens of degrees in lon and more than 1° in lat. That explains the basemap mismatch.
- Patchiness is part real (VOD has no retrieval over water, ice and desert) and part dropped columns.
- Fix: the same `ease2=True` rewrite as CASM (regular EPSG:6933 x/y, geozarr attrs, fill gaps), then point the catalog at `arco/glab-vod.icechunk`.

**C4. GPCP daily colormap.** Status: FIX-UI plus FIX-META.

- Keep `cmo.rain` and apply the same dry-pixel discard as C2.
- Separate bug: the store's `spatial:transform` treats cell-edge labels as centers, so the map sits 0.5° south and west. Fix: an attrs-only commit setting the transform to `[1,0,0,0,1,-90]`.

**C5. Datasets that look good** (grace-tws, lcspp-avhrr, metaflux, modis-lai, ostia, pisco). Status: OK.

- Possible featured picks (A3).

---

### D. Map: performance, globe, masks

**D1. Performance.** Status: FIX-UI. The cause is mostly our viewer, partly OSN.

- Store choice: the viewer does use the web `arco/` store, not the timeseries store. Time chunk is 1 everywhere, and the big grids are pyramided.
- Chunk and shard shapes:

  | Store        | Chunks      | Shards        |
  | ------------ | ----------- | ------------- |
  | grace-tws    | (1,180,360) | (32,…)        |
  | gpcp-daily   | (1,180,360) | (32,…)        |
  | chirps-daily | (1,334,360) | (1,1336,1440) |
  | ostia        | (1,450,480) | (1,1800,1920) |
  | lcspp-avhrr  | (1,360,360) | (1,1440,1440) |
  | modis-lai    | (1,360,360) | (1,1440,1440) |

- zarr-layer is 0.13.0, the same as the demo. Not a version issue.
- Ranked causes:
  1. Our warm-then-show pipeline. Each slider step runs `layer.queryData` over the whole view, copies it to JS, then calls `setSelector`. It also prefetches 4 more frames the same way (`zarr-map-viewer.tsx:350-392`). The demo calls `layer.setSelector` directly.
  2. OSN latency with no CDN. The demo is served from AWS S3.
  3. Read-ahead on big shards: each prefetched frame is a different shard, so it is another cold read.
- Fixes:
  - Call `setSelector` directly, keeping the stale-selector guard.
  - Drop the `queryData` read-ahead, or run it only after the current frame renders.
  - Throttle `setSel` to one update per animation frame.
  - Then time one chunk GET on OSN vs S3 to size the host gap.
- grace-tws feels fast because its frames are tiny and 32 of them share one shard.

**D2. Globe toggle.** Status: FIX-UI, small.

- zarr-layer supports MapLibre globe. The demo uses `map.setProjection({type})`.
- Add flat/globe state and an effect, plus a chip next to Play.
- Test pyramids and the coastline layer on the globe.

**D3. Land/ocean mask toggles.** Status: FIX-UI.

- The demo has no shader mask: it draws the raster below some basemap layers.
- Our map has only a dark background and a 110m coastline line.
- Add Natural Earth 50m land and ocean polygons to `public/`. Add two fill layers in the background color between the zarr layer and `coast`. Toggle them with `setLayoutProperty('visibility')`.

---

### Proposed batches (each needs its own go)

1. UI batch (frontend only, about half a day):
   - A1, A2, A4
   - D1, D2, D3
   - C2/C4 dry-pixel discard
   - B: ceres-ebaf and pco2-testbed gate fixes
2. Catalog batch (about 1 hour): A3 featured; the llc4320 title and description fix; rebuild and upload the parquet.
3. Metadata commits (pipeline keys, about 1 hour): GPCP transform, corrdiff 1-D x/y plus group support.
4. VM rewrites (the user runs them on Coiled; about a day of work plus run time):
   - CASM gap fill
   - GLAB-VOD ease2 rewrite
   - ldeo-hpd copy
   - cm26, enatl60 and llc4320 regrid plus pyramid, lowest priority

### Verification (for the later batches)

- Run `uv run pytest` and `npm test` (`tests/listing.test.mjs`).
- In `npm run dev`:
  - sort order differs
  - Format facet counts match
  - pyramid badge shows on 4 datasets
  - globe and mask toggles work
  - chirps dry land is transparent
  - CASM and GLAB-VOD line up with the coastline after the rewrite
- Compare slider scrubbing on ostia before and after D1.

### Not checked by agents

- No browser timings.
- zarr-layer on 0-360 longitudes and irregular lat was not tested.
- Whether proj4 parses the corrdiff WKT.
- No data arrays were sampled.

### Status after batches 1-3 (2026-12-11, branch `modernize-13-feedback`, not committed)

- A1 done: Default (no search) orders LEAP, other, dynamical.org; inside each, map first, then data-map thumbnail (`utils/listing.ts` sorters.featured).
- A2 done: Format facet (icechunk / virtual icechunk / zarr, plus netcdf/parquet/csv when present); `get-feedstocks.ts` maps every media type.
- A3 done: featured = ostia, grace-tws, noaa-gfs-forecast-virtual, era5.
- A4 done: Pyramid badge on card/row/detail header (`entry-parts.tsx`), note under Format on the detail page.
- B done: ceres-ebaf (`monthly`), pco2-testbed (all 3 models; `ylat`/`xlon` axes), corrdiff-nyc (5 stores) have `viewer: true`. The viewer filters arrays to the store's `group` and reads that group's `zarr-layer` hints. llc4320 title/description were already corrected.
- C2/C4 done: precip (cmo.rain) discards values below 1% of the colour range, so dry land shows the basemap; same mask in `build_thumbnails.py`. Thumbnails for chirps-daily and gpcp-daily need a rebuild to match (VM).
- C4 OSN: gpcp-daily `spatial:transform` [1,0,0,0,1,-90], `spatial:bbox` [0,-90,360,90] (commit YRT97K591SPZWHWMMT3G).
- corrdiff OSN: `proj:wkt2` + affine `spatial:*` (3 km LCC, fitted from 2-D lat/lon, all 46 groups identical) on 374 (y, x) arrays (commit 0NGZEZPDVX0G61DJW8R0). zarr-layer reads these from array attrs, not nested groups, so no 1-D x/y arrays were written.
- D1 done: slider shows frames with `setSelector` directly (no whole-view `queryData` before each frame); read-ahead runs only while playing. Not done: rAF throttle (latestOnly already coalesces), CDN/host timing.
- D2 done: Globe toggle (`map.setProjection`).
- D3 done: Hide land / Hide ocean toggles; Natural Earth 50m polygons in `public/` (about 1 MB each, fetched on first toggle).
- Batch 4 (VM rewrites) open.

### To-do from review of batches 1-3 (2026-12-11)

- [x] Format facet: drop the virtual/non-virtual split (`utils/listing.ts` facetValues.format). Hide the Format facet unless some dataset has a tabular store (csv/parquet); today none does, so it disappears.
- [x] ceres-ebaf map error "Failed to load bounds from coordinate arrays ... Not found: v3 array or group". Cause: with a non-pyramid store, zarr-layer looks for `lat`/`lon` at the store root (or under `<variable>/`), not beside `monthly/<var>`, so `monthly/lat` is never found (`zarr-layer/dist/index.js` ~2109-2127). Fix: hand the layer a store rooted at the group (proxy that prefixes keys with `/<group>`) and the bare variable name. The same applies to corrdiff, though its spatial:bbox attrs may hide it.
- [ ] Slider scrubbing still slower than the zarr-layer demo. Needs measured browser timings before more changes: per-frame time in `setSelector` vs network (OSN GET latency, shard index reads on (1,1440,1440) shards). Candidates: call `setSelector` on every change like the demo (let it cancel) instead of waiting for each frame; compare the same store on S3; smaller shards for the web stores.

### Round 2 (2026-12-11, pushed to `modernize` as 74fd2ab)

- Format facet: values are icechunk / zarr / netcdf / parquet / csv; hidden until some store is csv or parquet.
- ceres-ebaf: the layer gets a store rooted at the group (`rootedAt` in zarr-map-viewer.tsx) and the bare variable name.
- [ ] Slider scrubbing: still open (see above); needs browser timings.
- GRACE wedges over the Americas: zarr-layer breaks triangles across the dateline for 0..360 grids (grace-tws, gpcp-daily, pco2-testbed). Worked around by -180..180 copies in `scripts/reprocess.py`; worth an upstream zarr-layer issue.
- [ ] Batch 4 run on the LEAP hub: `uv run scripts/reprocess.py` writes arco/ casm-v2, glab-vod, ldeo-hpd-{monthly,annual}, grace-tws-v2, gpcp-daily, pco2-testbed-{cesm,canesm2,gfdl}. Gap fill (<=4 cells) on casm/glab-vod, noted in `leap:gap_filled`.
- [ ] After the run: repoint `catalog/datasets.yaml` at the new stores (ldeo-hpd gets `viewer: true`), rebuild and upload the catalog, rebuild chirps/gpcp/casm/glab-vod thumbnails.
- [ ] Later: cm26-control, enatl60, llc4320 regrid plus pyramid.

### Batch 4 run (2026-12-11)

- [x] Hub run finished: all 9 stores are on OSN under arco/. Checked metadata only: lon -180..180, EASE-2 x/y, 1-frame chunks, clims present.
- [x] datasets.yaml points at the new stores (ldeo-hpd now on OSN with viewer: true). catalog.parquet rebuilt locally; tests pass.
- [x] Upload catalog.parquet to OSN
- [x] Thumbnails rebuilt (chirps/gpcp/casm/glab-vod); CASM rewritten as casm-v3 (empty/sparse lines filled), pushed 5ad0df6
- [x] Deleted 2026-12-15: arco/casm, arco/casm-v2, arco/grace-tws, tmp2/ (aborted eNATL60 write)
- [ ] carbonplan-data-viewer ldeo is no longer referenced: delete later, or keep
