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

Each build reads the dynamical.org datasets, versions and store paths from [their STAC catalog](https://stac.dynamical.org/catalog.json), so new ones appear by themselves. What needs a hand edit (a map or thumbnail for a new dataset, an id that is gone) is listed in one GitHub issue, which the daily run opens, updates and closes. The schedule runs only from `main`.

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
