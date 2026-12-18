# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "xarray", "zarr>=3", "icechunk>=2,<3", "obstore", "pandas", "cftime", "pyyaml", "rustac", "numpy",
#   "xproj", "pyproj", "dask", "bottleneck", "topozarr>=0.4.1", "tqdm",
# ]
# ///
"""Rewrite LEAP map stores whose grids zarr-layer cannot draw as they are (2026-12-11 feedback, batch 4).

  ease2  casm, glab-vod: gappy lat/lon EASE-Grid 2.0 axes reindexed onto the full regular EPSG:6933 x/y grid.
         Rows/columns missing from the source (gaps of up to 4 cells) are linearly interpolated; wider gaps
         (ocean) stay NaN. The `leap:gap_filled` attr says so.
  roll   grace-tws, gpcp-daily, pco2-testbed: 0..360 longitudes moved to -180..180 (zarr-layer breaks
         triangles across the dateline for 0..360 grids). gpcp's labels are cell edges and become centres.
  copy   ldeo-hpd: zarr v2 on carbonplan-data-viewer copied to OSN icechunk.

Each output is a new store under s3://leap-pangeo-pipeline/arco/ with one map frame per chunk, 32 frames per
shard, geozarr attrs and zarr-layer clims. Sources are read anonymously and never changed. Every step is an
icechunk commit `reprocess:<step>`; a rerun skips committed steps, so a failed run resumes by running it again.
Writes need OSN keys in AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY.

Usage:
    uv run scripts/reprocess.py --list
    uv run scripts/reprocess.py [--only NAME ...]           # all jobs, smallest first
    uv run scripts/reprocess.py --only casm --out-root DIR  # write to a local folder instead (test run)
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass
from pathlib import Path

import numcodecs
import numpy as np
import xarray as xr
from tqdm.auto import tqdm

numcodecs.blosc.use_threads = False  # global blosc state is not thread-safe under zarr's threaded decode

sys.path.insert(0, str(Path(__file__).parent))
from enrich_datasets import open_store, s3_location

BUCKET, PREFIX = 'leap-pangeo-pipeline', 'arco'
EASE2_CELL = 25025.26000812306
MAX_GAP = 5  # index distance between valid neighbours: fills gaps of up to 4 missing cells
SHARD_T = 32
BATCH_BYTES = 2e9  # raw bytes of one variable per write batch
CLIM_STEPS, CLIM_PX = 12, 1024
PACKING = ('dtype', 'scale_factor', 'add_offset', '_FillValue', 'units', 'calendar')
GAP_NOTE = (
    'Rows and columns missing from the source grid or nearly empty in a time step (gaps of up to 4 cells) are linearly '
    'interpolated; wider gaps stay NaN.'
)
OSN = 's3://leap-pangeo-pipeline'
LDEO = 's3://carbonplan-data-viewer/demo/leap-data-stories'


@dataclass(frozen=True)
class Job:
    src: dict
    kind: str  # 'ease2' | 'roll' | 'copy'
    edges: bool = False  # lat/lon labels are south/west cell edges (gpcp)


def zarr2(href: str) -> dict:
    return {'href': href, 'format': 'zarr', 'zarr_format': 2}


def ic(href: str) -> dict:
    return {'href': href, 'format': 'icechunk'}


# Output store name under arco/ -> job. Small to large.
JOBS: dict[str, Job] = {
    'ldeo-hpd-annual': Job(zarr2(f'{LDEO}/annual-sfco2.zarr'), 'copy'),
    'ldeo-hpd-monthly': Job(zarr2(f'{LDEO}/GCB-2023_dataprod_LDEO-HPD_1959-2022-updated-flipped-lon.zarr'), 'copy'),
    # Source deleted 2026-12-15; recreate arco/grace-tws.icechunk before rerunning.
    'grace-tws-v2': Job(ic(f'{OSN}/arco/grace-tws.icechunk'), 'roll'),
    'pco2-testbed-cesm': Job(ic(f'{OSN}/CESM'), 'roll'),
    'pco2-testbed-canesm2': Job(ic(f'{OSN}/CanESM2'), 'roll'),
    'pco2-testbed-gfdl': Job(ic(f'{OSN}/GFDL'), 'roll'),
    'gpcp-daily': Job(ic(f'{OSN}/GPCP-daily'), 'roll', edges=True),
    'glab-vod': Job(ic(f'{OSN}/GLAB-VOD'), 'ease2'),
    'casm-v3': Job(zarr2(f'{OSN}/CASM/obstore/casm.zarr'), 'ease2'),
}


# --- grids --------------------------------------------------------------------------------------------------


def spatial_dims(ds: xr.Dataset) -> tuple[str, str]:
    """(y, x): the last two dims of the largest variable."""
    big = max(ds.data_vars.values(), key=lambda v: v.size)
    return big.dims[-2], big.dims[-1]


def map_vars(ds: xr.Dataset) -> list[str]:
    y, x = spatial_dims(ds)
    return [str(n) for n, v in ds.data_vars.items() if v.dims[-2:] == (y, x) and np.issubdtype(v.dtype, np.number)]


def sparse(v: xr.DataArray, dim: str) -> xr.DataArray:
    """Lines along `dim` that are empty, or have under half the valid cells of both neighbouring lines, per frame."""
    n = v.notnull().sum(dim)
    other = next(d for d in ('x', 'y') if d != dim)
    return (n == 0) | (n < 0.5 * np.minimum(n.shift({other: 1}), n.shift({other: -1})))


def to_ease2(ds: xr.Dataset) -> xr.Dataset:
    """Gappy lat/lon EASE2 dataset on its full regular EPSG:6933 x/y grid; source gaps of up to 4 cells filled.

    The grid is anchored at the store's own coordinates (rows sit 0.29 cell off the nominal EASE2 origin).
    """
    from pyproj import Transformer

    t = Transformer.from_crs('EPSG:4326', 'EPSG:6933', always_xy=True)
    x = t.transform(ds.lon.values, np.zeros(ds.lon.size))[0]
    y = t.transform(np.zeros(ds.lat.size), ds.lat.values)[1]
    ix, iy = np.rint((x - x.min()) / EASE2_CELL).astype(int), np.rint((y.max() - y) / EASE2_CELL).astype(int)
    assert np.abs((x - x.min()) / EASE2_CELL - ix).max() < 0.05 and np.unique(iy).size == iy.size
    full_x = x.min() + EASE2_CELL * np.arange(ix.max() + 1)
    full_y = y.max() - EASE2_CELL * np.arange(iy.max() + 1)
    ds = ds.rename({'lon': 'x', 'lat': 'y'}).assign_coords(x=full_x[ix], y=full_y[iy])
    ds = ds.reindex(x=full_x, y=full_y).chunk({'x': -1, 'y': -1})  # interpolate_na needs whole rows and columns
    new_x = xr.DataArray(~np.isin(np.arange(full_x.size), ix), dims='x')
    new_y = xr.DataArray(~np.isin(np.arange(full_y.size), iy), dims='y')
    for name in map_vars(ds):
        v = ds[name]
        # casm also has rows and columns that exist in the source but are (nearly) empty in a frame; fill those too
        gap = new_x | new_y | sparse(v, 'x') | sparse(v, 'y')
        filled = v.interpolate_na('x', use_coordinate=False, max_gap=MAX_GAP)
        filled = filled.interpolate_na('y', use_coordinate=False, max_gap=MAX_GAP)
        # only missing or all-NaN rows and columns are filled; NaN inside the source (water, ice) stays NaN
        ds[name] = xr.where(gap, filled, v, keep_attrs=True).transpose(*v.dims)
        ds[name].encoding = v.encoding
    ds.x.attrs = {'standard_name': 'projection_x_coordinate', 'units': 'm'}
    ds.y.attrs = {'standard_name': 'projection_y_coordinate', 'units': 'm'}
    ds.attrs['leap:gap_filled'] = GAP_NOTE
    return ds


def roll_lon(ds: xr.Dataset, edges: bool) -> xr.Dataset:
    """0..360 longitudes to -180..180, sorted; edge labels (gpcp) become cell centres, bounds recomputed."""
    y, x = spatial_dims(ds)
    if edges:
        ds = ds.assign_coords({d: ds[d] + 0.5 for d in (x, y)})
    ds = ds.assign_coords({x: ((ds[x] + 180) % 360) - 180}).sortby(x)
    for d in (x, y):
        bounds = ds[d].attrs.get('bounds')
        if bounds in ds:
            step = float(np.median(np.diff(ds[d].values)))
            b = ds[bounds]  # (.., d, nv); pco2's carry an extra leading dim
            new = xr.concat([ds[d] - step / 2, ds[d] + step / 2], dim=b.dims[-1]).drop_vars(d)
            ds[bounds] = new.broadcast_like(b).transpose(*b.dims).assign_attrs(b.attrs)
    return ds


def prepare(ds: xr.Dataset) -> tuple[xr.Dataset, str]:
    """CF packing only in encodings, float64 as float32, exact axis spacing, geozarr attrs."""
    import xproj  # noqa: F401  registers .proj
    from topozarr import attach_geozarr_metadata

    for v in ds.variables.values():
        packed = 'scale_factor' in v.encoding
        v.encoding = {k: v.encoding[k] for k in PACKING if k in v.encoding}
        if v.dtype == np.float64 and not packed and v.ndim > 1:
            v.encoding['dtype'] = np.dtype('float32')
    y, x = spatial_dims(ds)
    crs = 'EPSG:6933' if x == 'x' and ds.x.attrs.get('units') == 'm' else 'EPSG:4326'
    for d in (x, y):  # float32 axes jitter; the affine transform needs exact spacing
        v = ds[d].values.astype('float64')
        ds = ds.assign_coords({d: (d, np.linspace(v[0], v[-1], v.size), ds[d].attrs)})
    ds = ds.proj.assign_crs(spatial_ref=crs, allow_override=True)
    return attach_geozarr_metadata(ds, x_dim=x, y_dim=y, crs=crs), crs


def clims(ds: xr.Dataset) -> dict:
    """{var: {'clim': [lo, hi]}}: 2/98 percentiles of a strided sample, as xarray robust=True."""
    out = {}
    for name in tqdm(map_vars(ds), desc='clims', leave=False):
        da = ds[name]
        sel = {d: slice(None, None, max(1, da.sizes[d] // CLIM_PX)) for d in da.dims[-2:]}
        others = da.dims[:-2]
        if others:
            long = max(others, key=lambda d: da.sizes[d])
            sel |= {d: 0 for d in others if d != long}
            sel[long] = np.unique(np.linspace(0, da.sizes[long] - 1, CLIM_STEPS).astype(int))
        values = np.asarray(da.isel(sel).values, dtype='float64')
        if np.isfinite(values).any():
            lo, hi = np.nanpercentile(values, [2, 98])
            out[name] = {'clim': [float(lo), float(hi)]}
    return out


def encoding(ds: xr.Dataset) -> dict:
    """One map frame per chunk, SHARD_T frames per shard along the longest leading dim."""
    y, x = spatial_dims(ds)
    out = {}
    for name in map_vars(ds):
        v = ds[name]
        lead = v.dims[:-2]
        t = max(lead, key=lambda d: v.sizes[d]) if lead else None
        chunks = tuple(1 for _ in lead) + (v.sizes[y], v.sizes[x])
        shards = tuple(min(SHARD_T, v.sizes[d]) if d == t else 1 for d in lead) + chunks[-2:]
        out[name] = dict(v.encoding) | {'chunks': chunks, 'shards': shards}
    return out


# --- writing ------------------------------------------------------------------------------------------------


def storage(name: str, out_root: Path | None):
    import icechunk

    if out_root is not None:
        return icechunk.local_filesystem_storage(str(out_root / f'{name}.icechunk'))
    bucket, prefix, where = s3_location(f's3://{BUCKET}/{PREFIX}/{name}.icechunk')
    return icechunk.s3_storage(
        bucket=bucket, prefix=prefix, region=where['region'], endpoint_url=where.get('endpoint'),
        force_path_style=True, from_env=True,
    )  # fmt: skip


def done_steps(repo) -> set[str]:
    return {
        s.message.removeprefix('reprocess:') for s in repo.ancestry(branch='main') if s.message.startswith('reprocess:')
    }


def run_step(repo, name: str, done: set[str], write) -> None:
    if name in done:
        return
    session = repo.writable_session('main')
    write(session.store)
    session.commit(f'reprocess:{name}', allow_empty=True)
    done.add(name)


def write(repo, ds: xr.Dataset, enc: dict) -> None:
    """Template commit (metadata, coords, small vars), then one commit per batch of whole shards."""
    done = done_steps(repo)
    names = list(enc)
    big = max(names, key=lambda n: ds[n].size)
    lead = ds[big].dims[:-2]
    t = max(lead, key=lambda d: ds[big].sizes[d]) if lead else None
    timed = [n for n in names if t in ds[n].dims] if t else []
    template = ds.assign({n: ds[n].chunk() for n in timed})
    for n in timed:
        template[n].encoding = ds[n].encoding
    run_step(
        repo, 'template', done,
        lambda s: template.to_zarr(
            s, mode='w', compute=False, encoding=enc, zarr_format=3, consolidated=False, safe_chunks=False,
        ),
    )  # fmt: skip
    if timed:
        step_bytes = ds[big].size / ds[big].sizes[t] * 4
        n = max(1, int(BATCH_BYTES // (step_bytes * SHARD_T))) * SHARD_T
        starts = range(0, ds.sizes[t], n)
        for k, i in enumerate(tqdm(starts, desc='batches', leave=False)):
            region = slice(i, min(i + n, ds.sizes[t]))

            def put(s, region=region):
                for name in timed:
                    part = ds[[name]].isel({t: region})
                    part = part.drop_vars([c for c in part.coords if t not in part[c].dims]).load()
                    part.to_zarr(s, region={t: region}, consolidated=False)

            run_step(repo, f'batch:{k + 1}/{len(starts)}', done, put)
    run_step(repo, 'done', done, lambda s: None)


def build(job: Job) -> xr.Dataset:
    ds = open_store(job.src)
    if job.kind == 'ease2':
        t = ds[map_vars(ds)[0]].dims[0]
        ds = to_ease2(ds.chunk({t: SHARD_T, 'lat': -1, 'lon': -1}))
    elif job.kind == 'roll':
        ds = roll_lon(ds, job.edges)
    ds, _ = prepare(ds)
    ds.attrs['zarr-layer'] = clims(ds)
    return ds


def main() -> None:
    import icechunk

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--only', nargs='+', choices=list(JOBS), help='output store names (default: all)')
    ap.add_argument('--out-root', type=Path, help='write to this local folder instead of OSN')
    ap.add_argument('--list', action='store_true', help='print the jobs and exit')
    args = ap.parse_args()
    if args.list:
        for name, job in JOBS.items():
            print(f'{name:24} {job.kind:6} {job.src["href"]}')
        return
    for name in args.only or list(JOBS):
        repo = icechunk.Repository.open_or_create(storage(name, args.out_root))
        if 'done' in done_steps(repo):
            print(f'{name}: already done')
            continue
        print(f'{name}: building')
        ds = build(JOBS[name])
        write(repo, ds, encoding(ds))
        where = args.out_root or f's3://{BUCKET}/{PREFIX}'
        print(f'{name}: done -> {where}/{name}.icechunk')


if __name__ == '__main__':
    main()
