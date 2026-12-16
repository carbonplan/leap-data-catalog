# /// script
# requires-python = ">=3.12"
# dependencies = [
#     "xarray", "zarr>=3", "icechunk>=2", "obstore", "pandas", "cftime", "pyyaml", "rustac",
#     "matplotlib", "gribberish", "cmocean",
#     # shortcut: 0.6 (set_theme(mode), mpl 3.9+ colormaps) is not on PyPI yet; pin a release once it is.
#     "carbonplan-styles @ git+https://github.com/carbonplan/styles",
# ]
# ///
"""Render a map of the first time step of each gridded dataset to <out>/<id>.webp and <id>-dark.webp.

Reads one 2D slice per dataset. Datasets listed in catalog/thumbnails.json are skipped unless --force; the run
adds the rest, with the variable, colormap and color limits that build_catalog.py turns into `thumbnail` assets
and a `renders` entry. Curvilinear and non-gridded datasets fail and keep a stock photo. Without --upload it only
writes local previews; with it, each image goes to OSN and into the manifest. Then commit the manifest and rebuild.

Usage:
    uv run scripts/build_thumbnails.py [--only ID ...] [--force] [--no-dynamical] [--out thumbnails]
    uv run python scripts/with_osn.py uv run scripts/build_thumbnails.py --upload [...]
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
from datetime import UTC, datetime
from pathlib import Path

import carbonplan_styles as cps
import cmocean  # noqa: F401  registers the cmo.* colormaps
import gribberish.zarr  # noqa: F401  registers the GRIB codec of dynamical.org's virtual stores
import matplotlib.pyplot as plt
import numpy as np
import xarray as xr
import yaml
from build_catalog import DATASETS, THUMBNAILS, THUMBNAILS_MANIFEST, dynamical_collections, dynamical_entry, map_store
from enrich_datasets import LAT, LON, open_store
from matplotlib.colors import Colormap, ListedColormap
from obstore.store import S3Store
from upload_catalog import BUCKET, OSN, scrub

PREFIX = 'catalog/thumbnails'  # in BUCKET; build_catalog.THUMBNAILS is its https URL
# Variable shown per dynamical.org id prefix (they are not in datasets.yaml, which uses `thumbnail_var`),
# so the weather cards differ instead of all showing 2 m temperature.
DYNAMICAL_VARS = {
    'noaa-gfs-': 'precipitable_water_atmosphere',
    'noaa-gefs-': 'temperature_2m',
    'ecmwf-aifs-': 'pressure_reduced_to_mean_sea_level',
    'ecmwf-ifs-subs-forecast-46-day-daily-': 'sea_surface_temperature',  # the 6-hourly store has none
    'ecmwf-ifs-subs-': 'wind_v_10m',  # before 'ecmwf-ifs-': the first matching prefix wins
    'ecmwf-ifs-': 'wind_u_100m',
    'google-weathernext2-': 'wind_u_100m',
    'nasa-imerg-': 'precipitation_surface',  # not the quality index
    'noaa-mrms-': 'precipitation_surface',  # not the precipitation type
    'noaa-rrfs-ens-': 'relative_humidity_2m',  # before 'noaa-rrfs-'
    'noaa-rrfs-': 'wind_gust_surface',
    'noaa-rtma-': 'dew_point_temperature_2m',
    'noaa-urma-': 'wind_direction_10m',
    'dwd-icon-eu-': 'pressure_reduced_to_mean_sea_level',
    'eccc-hrdps-': 'wind_speed_10m',
    'noaa-refs-forecast-3-hourly': 'total_precipitation_3_hour_surface',  # no temperature; mostly probabilities
}
# Rain-only datasets, by id prefix: one step is mostly dry, so the card averages the first time chunk, which one step
# reads whole anyway. Each has its own colormap, as none has a map on its dataset page that the card must match.
MEAN_CMAPS = {
    'google-pardig-': 'cmo.ice',
    'nasa-imerg-': 'plasma',
    'noaa-mrms-': 'turbo',
    'ucsb-chc-chirps-': 'YlGnBu',
}
MEAN_STEPS = 100  # about how many steps of the chunk are averaged, to bound memory
# Conventional colormap by variable name: the first rule with a substring in the lowercased name wins.
# Keep in step with COLORMAP_RULES in utils/map.ts, which colors the dataset page's map.
# cmocean (Thyng et al. 2016) for ocean fields; matplotlib's ColorBrewer maps as in ECMWF/NOAA-style plots.
# Diverging maps are centred on zero: fluxes, anomalies, wind components.
CMAP_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    # One-way radiation is never negative, so it comes before the zero-centred 'flux'.
    (('ward_long_wave', 'ward_short_wave', 'downward_solar'), 'cmo.solar'),
    (('fgco2', 'flux', 'lwe_thickness', 'anomal', 'wind_u', 'u_component'), 'RdBu_r'),
    (('wind_v', 'v_component'), 'PRGn'),  # so northward wind differs from eastward
    (('wind_direction',), 'twilight'),  # cyclic: 0 and 360 degrees are the same color
    (('sst', 'surface_temp', 'theta'), 'cmo.thermal'),
    (('sw_down', 'solar'), 'cmo.solar'),
    (('dew_point',), 'BrBG'),  # dry brown to moist green; before 'temp'
    (('wind_speed', 'wind_gust'), 'magma'),
    (('temp', 'tas', 't2m'), 'RdYlBu_r'),
    (('vapour', 'precipitable', 'column_water', 'hurs', 'humid', 'soil_moisture'), 'YlGnBu'),  # before 'precip'
    (('precip', 'rain'), 'cmo.rain'),
    (('cloud_cover',), 'Greys_r'),
    (('chl', 'biomass'), 'cmo.algae'),
    (('salt', 'sss', 'salinity'), 'cmo.haline'),
    (('lai', 'vod', 'gpp', 'reco', 'ndvi', 'lcspp'), 'YlGn'),
    (('elev', 'dem', 'orography'), 'cmo.topo'),
)
DIVERGING = {'RdBu_r', 'PRGn'}
DEFAULT_CMAP = 'viridis'
RAIN_SPAN = (0.1, 0.7)  # part of cmo.rain drawn: its near-white end vanishes on light cards, its near-black on dark
# Instantaneous fields with data at the first step; averages and accumulations are NaN at lead time 0.
PREFERRED = ('temperature_2m', '2m_temperature', 't2m', 'tas', 'analysed_sst', 'sst')
MIN_FINITE = 0.05  # a slice with less data than this is treated as empty
TRIES = 5
WIDTH = 1200  # max pixels per axis read; the card shows 640


def spatial_dims(da: xr.DataArray) -> tuple[str, str]:
    lat = [d for d in da.dims if d in LAT]
    lon = [d for d in da.dims if d in LON]
    if len(lat) == 1 and len(lon) == 1:
        return lat[0], lon[0]
    # Projected grids (HRRR, RTMA, RRFS: Lambert conformal) are drawn on their own y/x axes, north up.
    if {'y', 'x'} <= set(da.dims):
        return 'y', 'x'
    raise ValueError(f'no 1D lat/lon or y/x dims in {da.dims}')


def candidates(ds: xr.Dataset, name: str | None) -> list[xr.DataArray]:
    """Variables on a lat/lon grid: `name`, then the PREFERRED ones, then the rest by name."""
    gridded = []
    for v in ds.data_vars.values():
        try:
            spatial_dims(v)
            gridded.append(v)
        except ValueError:
            continue
    if not gridded:
        raise ValueError('no variable on a lat/lon or y/x grid')
    first = [name] if name else list(PREFERRED)
    # Sorted by name after the preferred ones: icechunk lists arrays in no fixed order.
    return sorted(gridded, key=lambda v: (first.index(v.name) if v.name in first else len(first), str(v.name)))


def read_mb(da: xr.DataArray) -> float:
    """Uncompressed MB of the chunks holding the first index of every non-spatial dim."""
    lat, lon = spatial_dims(da)
    chunks = dict(zip(da.dims, da.encoding.get('chunks') or da.shape))
    return math.prod(da.sizes[d] if d in (lat, lon) else chunks[d] for d in da.dims) * da.dtype.itemsize / 1e6


def regular_axes(ds: xr.Dataset) -> xr.Dataset:
    """MITgcm cell centers (2D XC/YC) as 1D lon/lat dims, if the grid is regular; a curvilinear one is returned as is."""
    if not {'XC', 'YC'} <= set(ds.coords):
        return ds
    lon, lat = ds['XC'].load(), ds['YC'].load()
    if not ((lon == lon.isel(j=0)).all() and (lat == lat.isel(i=0)).all()):
        return ds
    axes = {'i': ('i', lon.isel(j=0).values), 'j': ('j', lat.isel(i=0).values)}
    return ds.assign_coords(axes).rename(i='lon', j='lat')


def slice2d(da: xr.DataArray, max_mb: float = math.inf, at: float = 0.0) -> xr.DataArray:
    """Fraction `at` (0 first, 1 last) of every non-spatial dim, strided to <= WIDTH per axis, lon in -180..180, lat ascending."""
    lat, lon = spatial_dims(da)
    # Time-series chunking makes one step cost the whole time chunk, e.g. 60 GB for MRMS.
    if (mb := read_mb(da)) > max_mb:
        raise ValueError(f'first step reads {mb:.0f} MB > --max-mb {max_mb:g}')
    step = {d: max(1, math.ceil(da.sizes[d] / WIDTH)) for d in (lat, lon)}
    da = da.isel({d: round(at * (da.sizes[d] - 1)) for d in da.dims if d not in (lat, lon)}).isel(
        {d: slice(None, None, s) for d, s in step.items()}
    )
    da = da.load()
    # WeatherNext names its longitude `x`; on projected grids `x` is in metres.
    in_degrees = lon in LON or str(da[lon].attrs.get('units', '')).startswith('degree')
    if in_degrees and float(da[lon].max()) > 180:
        da = da.assign_coords({lon: (da[lon] + 180) % 360 - 180})
    return da.sortby([lat, lon]).transpose(lat, lon)


def time_mean(da: xr.DataArray, max_mb: float = math.inf) -> xr.DataArray:
    """Mean over about MEAN_STEPS evenly spaced steps of the first time chunk, strided like slice2d."""
    if (mb := read_mb(da)) > max_mb:
        raise ValueError(f'first time chunk reads {mb:.0f} MB > --max-mb {max_mb:g}')
    n = dict(zip(da.dims, da.encoding.get('chunks') or da.shape))['time']
    stride = {d: slice(None, None, max(1, math.ceil(da.sizes[d] / WIDTH))) for d in spatial_dims(da)}
    steps = slice(0, n, max(1, n // MEAN_STEPS))
    return slice2d(da.isel(time=steps, **stride).load().mean('time', keep_attrs=True))


def usable(da: xr.DataArray) -> bool:
    """Enough data, and not one value everywhere (e.g. pco2-testbed's Chl_socat is 0 off the ship tracks)."""
    values = da.values
    if np.isfinite(values).mean() < MIN_FINITE:
        return False
    lo, hi = np.nanpercentile(values, [2, 98])
    return bool(hi > lo)


def cmap_for(name: str) -> str:
    lower = name.lower()
    return next((cmap for keys, cmap in CMAP_RULES if any(k in lower for k in keys)), DEFAULT_CMAP)


def colors(cmap: str) -> Colormap:
    full = plt.get_cmap(cmap)
    return ListedColormap(full(np.linspace(*RAIN_SPAN, 256))) if cmap == 'cmo.rain' else full


def rain_max(values: np.ndarray, hi: float) -> float:
    """98th percentile of the wet cells; `hi`, that of all cells, is near zero when most are dry. Same as rainRange in utils/map.ts."""
    wet = values[values > max(0.01 * hi, 0)]
    return float(np.percentile(wet, 98)) if wet.size else hi


def render(da: xr.DataArray, cmap: str, path: Path) -> tuple[float, float]:
    """Plate carree image of `da` with robust (2-98 pct; wet cells only for rain) limits, no axes, transparent where NaN."""
    lat, lon = da.dims
    values = da.values.astype('float64')
    if not np.isfinite(values).any():
        raise ValueError('slice is all NaN')
    vmin, vmax = np.nanpercentile(values, [2, 98])
    if cmap in DIVERGING:
        vmax = max(abs(vmin), abs(vmax))
        vmin = -vmax
    if cmap == 'twilight':
        vmin, vmax = 0.0, 360.0
    if cmap == 'cmo.rain':
        vmin, vmax = 0.0, rain_max(values, vmax)
        # Dry cells show the basemap; keep in step with dryMask in zarr-map-viewer.tsx
        values = np.where(values < vmin + 0.01 * (vmax - vmin), np.nan, values)
    x0, x1 = float(da[lon][0]), float(da[lon][-1])
    y0, y1 = float(da[lat][0]), float(da[lat][-1])
    aspect = min(max((x1 - x0) / max(y1 - y0, 1e-9), 1.0), 4.0)
    fig = plt.figure(figsize=(6.4, 6.4 / aspect))
    ax = fig.add_axes((0, 0, 1, 1))
    ax.set_axis_off()
    ax.imshow(
        values,
        origin='lower',
        extent=(x0, x1, y0, y1),
        cmap=colors(cmap),
        vmin=vmin,
        vmax=vmax,
        aspect='auto',
        interpolation='nearest',
    )
    fig.savefig(path, dpi=100, transparent=True, format='webp', pil_kwargs={'quality': 80})
    plt.close(fig)
    return float(vmin), float(vmax)


def entries(dynamical: bool) -> list[dict]:
    out = yaml.safe_load(DATASETS.read_text())
    if dynamical:
        now = datetime.now(UTC).strftime('%Y-%m-%dT%H:%M:%SZ')
        ids = {e['id'] for e in out}
        out += [dynamical_entry(c, now) for c in dynamical_collections() if c['id'] not in ids]
    return out


def map_source(entry: dict, by_id: dict[str, dict]) -> dict:
    """The entry to read the map from. A dynamical.org store is chunked for time series, so a step reads GBs;
    its `<id>-...-virtual` twin holds the original GRIB, one field per chunk, so a step reads a few MB. An icosahedral store is drawn from its regular-grid sibling."""
    if mean_cmap(entry):  # averaged over a time chunk, so the time-series store is the one to read
        return by_id.get(entry['id'].removesuffix('-virtual'), entry)
    entry = by_id.get(entry['id'].removesuffix('-icosahedral'), entry)
    twins = [v for i, v in by_id.items() if i.startswith(f'{entry["id"]}-') and i.endswith('-virtual')]
    return min(twins, key=lambda v: len(v['id']), default=entry)


def mean_cmap(entry: dict) -> str | None:
    return next((c for p, c in MEAN_CMAPS.items() if entry['id'].startswith(p)), None)


def thumbnail_var(entry: dict) -> str | None:
    return entry.get('thumbnail_var') or next((v for p, v in DYNAMICAL_VARS.items() if entry['id'].startswith(p)), None)


def thumbnail(entry: dict, out: Path, name: str, max_mb: float) -> dict:
    """Write <out>/<name>.webp and <name>-dark.webp, styled like topozarr's docs (cps.style per mode).
    Returns the manifest entry: variable, colormap and color limits."""
    ds = regular_axes(open_store(map_store(entry)))
    averaged = mean_cmap(entry)
    # Later steps cover stores padded with empty years around the data (ERA5 spans 1900 to past today).
    tries = ((v, at) for v in candidates(ds, thumbnail_var(entry))[:TRIES] for at in (0.0, 0.5, 1.0))
    if averaged:
        da = time_mean(candidates(ds, thumbnail_var(entry))[0], max_mb)
    else:
        da = next((da for v, at in tries if usable(da := slice2d(v, max_mb, at))), None)
    if da is None:
        raise ValueError(f'first {TRIES} variables are empty or constant at the first, middle and last step')
    cmap = averaged or cmap_for(str(da.name))
    for mode, suffix in (('light', ''), ('dark', '-dark')):
        with plt.style.context(cps.style(mode)):
            vmin, vmax = render(da, cmap, out / f'{name}{suffix}.webp')
    return {'variable': str(da.name), 'cmap': cmap, 'rescale': [float(f'{vmin:.4g}'), float(f'{vmax:.4g}')]}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--only', nargs='*', help='ids to render')
    ap.add_argument('--force', action='store_true', help=f'render even if {THUMBNAILS_MANIFEST.name} lists it')
    ap.add_argument('--no-dynamical', action='store_true', help='skip dynamical.org datasets')
    ap.add_argument('--out', type=Path, default=Path('thumbnails'))
    ap.add_argument('--max-mb', type=float, default=1000, help='skip datasets whose first step reads more')
    ap.add_argument('--upload', action='store_true', help='put each image on OSN and record it in the manifest')
    args = ap.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    failed = []
    manifest: dict[str, dict] = json.loads(THUMBNAILS_MANIFEST.read_text()) if THUMBNAILS_MANIFEST.exists() else {}
    # Keys from AWS_* env vars (scripts/with_osn.py). The manifest only lists uploaded ids, so the catalog never
    # links an image that is not on OSN.
    store = S3Store(BUCKET, prefix=PREFIX, endpoint=OSN, region='us-east-1', virtual_hosted_style_request=False)
    store = store if args.upload else None
    rendered: dict[str, str] = {}  # source id -> name it was rendered as; twins share one map
    results: dict[str, dict] = {}  # source id -> manifest entry
    all_entries = entries(not args.no_dynamical)
    by_id = {e['id']: e for e in all_entries}
    for entry in all_entries:
        i = entry['id']
        if args.only and i not in args.only:
            continue
        if not args.force and i in manifest:
            print(f'skip {i}: in {THUMBNAILS_MANIFEST.name}')
            continue
        try:
            source = map_source(entry, by_id)
            if done := rendered.get(source['id']):
                for suffix in ('', '-dark'):
                    shutil.copyfile(args.out / f'{done}{suffix}.webp', args.out / f'{i}{suffix}.webp')
            else:
                results[source['id']] = thumbnail(source, args.out, i, args.max_mb)
                rendered[source['id']] = i  # only after success, so a failed twin is not copied
            m = results[source['id']]
            if store:
                for suffix in ('', '-dark'):
                    data = (args.out / f'{i}{suffix}.webp').read_bytes()
                    store.put(f'{i}{suffix}.webp', data, attributes={'Content-Type': 'image/webp'})
                manifest[i] = m
            print(f'ok   {i}: {m["variable"]} {m["cmap"]}' + (f' (from {source["id"]})' if source is not entry else ''))
        except Exception as e:  # one bad store keeps its stock photo; the rest still render
            failed.append(i)
            print(scrub(f'fail {i}: {type(e).__name__}: {e}'))  # S3 errors can echo the key id
    print(f'{len(failed)} failed: {failed}' if failed else 'all rendered')
    if store:
        THUMBNAILS_MANIFEST.write_text(json.dumps(dict(sorted(manifest.items())), indent=1) + '\n')
        print(f'uploaded to {THUMBNAILS}/ and updated {THUMBNAILS_MANIFEST.name}: commit it, then rebuild the catalog')
    else:
        print(f'preview only, in {args.out}; publish with --upload under scripts/with_osn.py')


if __name__ == '__main__':
    main()
