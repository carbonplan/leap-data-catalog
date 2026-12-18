# carbonplan / leap-data-catalog

**LEAP data catalog**

![GitHub deployments](https://img.shields.io/github/deployments/carbonplan/leap-data-catalog/production?label=vercel)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)

The [LEAP](https://leap.columbia.edu/) data catalog: a [STAC](https://stacspec.org/) catalog of LEAP and [dynamical.org](https://dynamical.org/) datasets, stored as one stac-geoparquet file on OSN, and a [Next.js](https://nextjs.org/) site that browses it and previews data with [zarr-layer](https://github.com/carbonplan/zarr-layer).

## run the site locally

```shell
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The site reads the live catalog from OSN; set `CATALOG_URL` to read another file. `npm run lint`, `npm test` and `npm run build` are what CI runs.

## build the catalog

Datasets are curated in `catalog/datasets.yaml`; `catalog/featured.yaml` sets the featured order.

```shell
uv run pytest
uv run scripts/build_catalog.py --out catalog.parquet
```

The `build-catalog` workflow rebuilds and uploads `catalog.parquet` daily and on pushes to `catalog/`. After adding or changing a store, rerun `scripts/enrich_datasets.py` by hand to refresh `catalog/metadata.json`.

### dynamical.org updates

Each build reads [their STAC catalog](https://stac.dynamical.org/catalog.json), so new datasets, versions and store paths, and removed datasets, reach the site without an edit. Page snippets open datasets by id, so they hold no version. The daily schedule runs only from `main`.

Some changes need a person. The daily run lists them in one GitHub issue, "dynamical.org changes need a catalog edit", and closes it when none are left:

| The issue says        | What to do                                                                                                                                                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| is gone upstream      | Remove the id from `DYNAMICAL_VIEWER` in `scripts/build_catalog.py`. If it was renamed, the new id has its own line.                                                                                                                                              |
| is not in the catalog | Remove or replace the id in `catalog/featured.yaml`.                                                                                                                                                                                                              |
| is new                | In `scripts/build_catalog.py`, add the id to `DYNAMICAL_VIEWER` if the map can draw it: a lat/lon or Lambert grid, with one small chunk per frame (78 MB is too much). Check the map with `npm run dev` on a local build. Otherwise add it to `DYNAMICAL_NO_MAP`. |
| has no thumbnail      | Run the command below, then commit `catalog/thumbnails.json`. To choose the variable, first add the id's prefix to `DYNAMICAL_VARS` in `scripts/build_thumbnails.py`. Until then the card shows a stock photo.                                                    |

```shell
uv run python scripts/with_osn.py uv run scripts/build_thumbnails.py --upload --only <id>
```

This needs the OSN write keys in an rclone remote named `leappipeline`. Leave out `--upload` and `scripts/with_osn.py` to preview the image locally first.

If the `build-catalog` run fails, the last good catalog stays live. Likely causes:

- `DYNAMICAL_VIEWER ids not in the dynamical.org catalog`: more than 5 are missing at once, so their catalog may be broken. Check it before removing ids.
- `two virtual copies`: two ids in `DYNAMICAL_VIEWER` match the same native dataset. Keep one.
- No runs at all: GitHub can disable the schedule after 60 days without repository activity. Re-enable the workflow in the Actions tab.

## search the catalog

The site's [Search with Python](https://catalog.leap.columbia.edu/access) page has copy-paste snippets for rustac, DuckDB and pandas. A runnable version:

```bash
uv run examples/search_catalog.py
```

Browse the catalog on a map with [stac-map](https://developmentseed.org/stac-map/?href=https%3A%2F%2Fnyu1.osn.mghpcc.org%2Fleap-pangeo-pipeline%2Fcatalog%2Fcatalog.parquet).

## license

All the code in this repository is [MIT](https://choosealicense.com/licenses/mit/)-licensed, but we request that you please provide attribution if reusing any of our digital content (graphics, logo, articles, etc.).

## about us

CarbonPlan is a nonprofit organization that uses data and science for climate action. We aim to improve the transparency and scientific integrity of climate solutions with open data and tools. Find out more at [carbonplan.org](https://carbonplan.org/) or get in touch by [opening an issue](https://github.com/carbonplan/leap-data-catalog/issues/new) or [sending us an email](mailto:hello@carbonplan.org).
