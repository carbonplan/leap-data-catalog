# Handoff: rewrite the 4 time-series stores (2026-12-14)

Paste this into a fresh Claude Code session in `leap-data-catalog` on the `modernize` branch.

## Problem

The PR 7 `-timeseries` stores were written by `migrate.py` (removed in `1223c20`). Its
`TS_BATCH_BYTES = 12e9` cap cut the time chunks to what one full-grid batch fits in 12 GB, overriding
spacetimer's `time` recommendation. As a result, one point's full series takes 6 to 270 reads.

| store (`s3://leap-pangeo-pipeline/arco/`)                                        | chunks now     | reads/point | spacetimer `time` | reads/point |
| -------------------------------------------------------------------------------- | -------------- | ----------- | ----------------- | ----------- |
| ostia-timeseries.icechunk (analysed_sst, analysis_error, mask, sea_ice_fraction) | (57, 32, 32)   | 270         | (8960, 32, 32)    | 2           |
| chirps-daily-timeseries.icechunk (precip)                                        | (208, 32, 32)  | 77          | (4480, 32, 32)    | 4           |
| pisco-eo-timeseries.icechunk (eo)                                                | (1064, 32, 32) | 13          | (4480, 32, 32)    | 3           |
| metaflux-daily-timeseries.icechunk (GPP, RECO, *_std)                            | (1446, 32, 32) | 6           | (4480, 32, 32)    | 2           |

These are all of the `timeseries: true` stores in `catalog/datasets.yaml`. The web/map stores were never
capped, because the cap only applied in `time` mode. `--check` confirms this.

## Script: `scripts/rewrite_timeseries.py` (commit `d853373`)

- Reads each store raw (`decode_cf=False`), so the copy is bit-for-bit. Writes `<name>-v2.icechunk` next to it.
- Encoding: `spacetimer.recommend(ds, 'time')`. Narrow dtypes take the widest dtype's spatial tiles, so all
  variables share 32x32 chunks in 128x128 shards. (ostia's int8 vars would otherwise get 34x34.)
- Writes spatial blocks of whole shards over the full time axis, with `BLOCK_BYTES = 4e9` raw per variable
  per block (the server needs ~3x that). It uses plain zarr assignment, not an xarray region write, because
  xarray would re-apply the stored `scale_factor` to raw values.
- Each step is a commit `rewrite-ts:<step>`; rerunning resumes.
- Tests: `tests/test_rewrite_timeseries.py`, run with
  `uv run --with xarray --with "zarr>=3" --with "icechunk>=2,<3" --with obstore --with pandas --with cftime --with pyyaml --with rustac --with dask --with tqdm --with "spacetimer @ git+https://github.com/norlandrhagen/spacetimer" pytest -q tests/test_rewrite_timeseries.py`

## Run on the hub

1. `uv run scripts/rewrite_timeseries.py --check` (no writes; every row should say REWRITE)
2. Smallest first: `uv run python scripts/with_osn.py uv run scripts/rewrite_timeseries.py --only metaflux`
3. `uv run scripts/rewrite_timeseries.py --verify --only metaflux` (20 random points per variable, old == new)
4. Then `pisco`, `chirps-daily`, `ostia`, verifying each one. OSTIA is the long one: it reads ~6.8M small
   source chunks, so expect hours. Run it in tmux; a crash resumes from the last committed block.

## Untested / watch for

- Only tested on synthetic local stores. Not tested against OSN, and not at real scale or real memory.
- Throughput: `zarr.config async.concurrency` is 64. If reads are slow, raise it, or check the icechunk
  storage concurrency settings.
- If spacetimer's `recommend` gives a time chunk longer than a year, it warns; that warning is expected here.

## After all 4 verify

1. In `catalog/datasets.yaml`, point the 4 `*-timeseries` hrefs at `...-timeseries-v2.icechunk`.
2. Rebuild the catalog and run the tests, then commit to `modernize`. CI re-uploads `catalog.parquet` on merge.
3. Delete the old stores only after the site reads the new ones.
4. The point time-series UI (main session) assumes these chunk sizes: it enables the button at <= 8 reads per point.

## New time-series copies of map stores (`--from`, 2026-12-14)

`--from ID/KEY` copies a map store to `arco/<id>[-<key>]-timeseries.icechunk` with the same encoding and blocks.
Small batch (minutes each): gpcp-daily/data grace-tws/data ldeo-hpd/monthly pisco/tmax glab-vod/data casm/data.
Overnight: modis-lai/data (26 blocks), lcspp-avhrr/data (42 blocks). glab-vod and casm are on projected y/x grids,
which the site's point series does not handle yet: their copies help Python users only.
After each: `--verify --from ID/KEY`, then add a `<key>-timeseries` store with `timeseries: true` to datasets.yaml.

## Status at 20:00 UTC, 2026-12-14 (`origin/modernize` = `3d93943`)

Done, in the live catalog:

- v2 rewrites: metaflux daily, chirps-daily, pisco-eo.
- New `--from` copies: gpcp-daily, grace-tws, ldeo-hpd monthly, pisco tmax, glab-vod, casm.
  - Checked: done commit, and 3 sample windows equal to the source (`scratchpad/check_from.py`).
  - Not checked: `--verify`, which is too heavy locally (it reads full series from the map stores).
  - glab-vod and casm: Python snippet only (projected y/x grids).
- Map:
  - Point series for dynamical.org forecasts, read from their native stores (`85618a2`).
  - "Time series on click" switch.
  - Variables with a series are marked in the picker (`82022aa`).

Running on the hub:

- ostia v2: 91/261, about 2.5 h left.
- modis-lai: 7/26. lcspp-avhrr: 7/42.

When each finishes:

- ostia: point `ostia/data-timeseries` at `-timeseries-v2.icechunk`.
- modis-lai, lcspp-avhrr: add `data-timeseries` stores with `timeseries: true`.
- Then:
  1. Check with `check_from.py` (lcspp/modis), or `--verify --only ostia` on the hub.
  2. Run `uv run scripts/enrich_datasets.py --only ID`.
  3. Run `uv run --locked pytest tests/`.
  4. Commit and push `modernize`.
  5. Confirm the live `catalog.parquet` has the new hrefs.

Old stores to delete: each needs a yes right before the delete (`rclone purge leappipeline:leap-pangeo-pipeline/arco/<name>`).

| Store                                | Size    | Live catalog off it since       |
| ------------------------------------ | ------- | ------------------------------- |
| `metaflux-daily-timeseries.icechunk` | 23.0 GB | 19:28 UTC                       |
| `chirps-daily-timeseries.icechunk`   | 40.6 GB | 19:47 UTC                       |
| `pisco-eo-timeseries.icechunk`       | 66.2 GB | 19:47 UTC                       |
| `ostia-timeseries.icechunk`          |         | Only after the ostia v2 repoint |

Notes:

- The site re-reads the catalog hourly, and local dev caches it for an hour too.
- `main` has no workflows and no catalog, so the 06:00 cron can't overwrite the catalog.

Later / open:

- Analysis "last N days" series for dynamical.org GFS and PARDIG analysis.
- Point series on projected grids (glab-vod, casm, HRRR).
- Backlog (ask go/no-go first): place/time search, citation export, JupyterHub button, llms.txt.

## Status at about 22:20 UTC, 2026-12-14 (`origin/modernize` = `e21f28e`)

All rewrites and copies are finished and in the live catalog:

- ostia: v2.
- modis-lai, lcspp-avhrr: new copies.

Old stores:

- Deleted: `metaflux-daily-timeseries.icechunk`, `chirps-daily-timeseries.icechunk`, `pisco-eo-timeseries.icechunk`.
- Deleted 2026-12-15: `ostia-timeseries.icechunk`.
