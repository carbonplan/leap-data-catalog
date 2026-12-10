# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "xarray", "zarr>=3", "icechunk>=2,<3", "obstore", "pandas", "cftime", "pyyaml", "rustac", "numpy",
#   "xproj", "pyproj", "dask", "topozarr>=0.4.1", "spacetimer @ git+https://github.com/norlandrhagen/spacetimer", "tqdm",
# ]
# ///
"""Migrate LEAP map stores to icechunk 2 on OSN: web stores, time-series stores, geozarr attrs, zarr-layer hints.

Runs on the LEAP JupyterHub. Every step is an icechunk commit named `migrate:<step>`; a rerun reads the
branch history and skips steps already committed, so a failed run is resumed by running it again.

  attrs     chunks kept; geozarr attrs (rectilinear grids) and zarr-layer clims committed in place
  rewrite   new store with spacetimer `web` chunks, written in time batches
  pyramid   new store with a topozarr pyramid (levels="auto"), one commit per variable
  + timeseries: a second store, arco/<name>-timeseries.icechunk, with spacetimer `time` chunks

clim = 2nd/98th percentile of a sample, as xarray.plot(robust=True). Sources are read anonymously and never changed,
except attrs-only commits. Writes need OSN keys in AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY.

Usage:
    uv run scripts/migrate.py --report                    # read costs now vs proposed; no writes
    uv run scripts/migrate.py [--only ID[/KEY] ...]       # migrate
    uv run scripts/migrate.py --only casm --out-root DIR  # write new stores to a local folder (test run)
"""

from __future__ import annotations

import argparse
import os
import sys
import traceback
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import numcodecs
import numpy as np
import xarray as xr
import yaml
from tqdm.auto import tqdm

numcodecs.blosc.use_threads = False  # global blosc state is not thread-safe under zarr's threaded decode

sys.path.insert(0, str(Path(__file__).parent))
from build_catalog import DATASETS
from enrich_datasets import open_store, s3_location

BUCKET, PREFIX = 'leap-pangeo-pipeline', 'arco'
BATCH_BYTES = 4e9  # raw bytes of one variable per write batch; the hub server needs about 3x this
TS_BATCH_BYTES = 12e9  # a time-series batch is one full time chunk, so it may be larger
CLIM_STEPS = 12  # time steps sampled for clims, spread over the record
CLIM_PX = 1024  # spatial stride caps the sample at about this many pixels per side
PACKING = ('dtype', 'scale_factor', 'add_offset', '_FillValue', 'units', 'calendar')
EASE2_CELL = 25025.26000812306


@dataclass(frozen=True)
class Job:
    id: str
    key: str
    web: Literal['attrs', 'rewrite', 'pyramid']
    timeseries: bool = False
    out: str | None = None  # name under arco/; default id, or id-key for multi-store datasets
    skip: tuple[str, ...] = ()  # flag vars left out of pyramids: topozarr allows one resampling method per store
    ease2: bool = False  # gappy lat/lon EASE-Grid 2.0: reindexed to its full x/y grid in metres
    all_groups: bool = False  # rewrite every group of the source repo, not only the catalog's


# Small to large, so the long runs come last.
JOBS = [
    *(Job('ceres-ebaf', k, 'attrs') for k in ('monthly', 'clim-monthly', 'clim-seasonal', 'annual', 'record-mean')),
    Job('grace-tws', 'data', 'attrs'),
    Job('gpcp-daily', 'data', 'attrs'),
    Job('pisco', 'tmax', 'attrs'),
    Job('glab-vod', 'data', 'attrs'),  # gappy EASE2 axes: clims only, no geozarr
    Job('metaflux', 'monthly', 'attrs'),
    *(Job('pco2-testbed', k, 'attrs') for k in ('cesm', 'canesm2', 'gfdl')),
    Job('enatl60', '600m', 'attrs'),  # curvilinear: clims only
    Job('enatl60', '60m', 'attrs'),
    Job('casm', 'data', 'rewrite', ease2=True),
    Job('corrdiff-nyc', 'target', 'rewrite', out='corrdiff-nyc-chunked', all_groups=True),  # 2D lat/lon: no geozarr
    Job('pisco', 'eo', 'attrs', timeseries=True),
    Job('metaflux', 'daily', 'attrs', timeseries=True),
    Job('modis-lai', 'data', 'pyramid'),
    Job('lcspp-avhrr', 'data', 'pyramid', out='lcspp-avhrr', skip=('lcspp_qa',)),  # 'all' store keeps the QA flag
    Job('chirps-daily', 'data', 'pyramid', timeseries=True),
    Job('ostia', 'data', 'pyramid', timeseries=True, skip=('mask',)),
]


# --- stores -------------------------------------------------------------------------------------------------


def storage(href: str, out_root: Path | None = None):
    """icechunk storage with write keys from env, or a local folder for test runs."""
    import icechunk

    if out_root is not None:
        return icechunk.local_filesystem_storage(str(out_root / Path(href).name))
    bucket, prefix, where = s3_location(href)
    return icechunk.s3_storage(
        bucket=bucket, prefix=prefix, region=where['region'], endpoint_url=where.get('endpoint'),
        force_path_style=True, from_env=True,
    )  # fmt: skip


def done_steps(repo) -> set[str]:
    return {
        s.message.removeprefix('migrate:') for s in repo.ancestry(branch='main') if s.message.startswith('migrate:')
    }


def run_step(repo, name: str, done: set[str], write) -> None:
    """Run `write(store)` in a new session and commit it as `migrate:<name>`, unless that commit exists."""
    if name in done:
        return
    session = repo.writable_session('main')
    write(session.store)
    session.commit(f'migrate:{name}', allow_empty=True)  # 'done' markers carry no changes
    done.add(name)


# --- dataset preparation ------------------------------------------------------------------------------------


def spatial_dims(ds: xr.Dataset) -> tuple[str, str]:
    """(y, x): the last two dims of the largest variable."""
    big = max(ds.data_vars.values(), key=lambda v: v.size)
    return big.dims[-2], big.dims[-1]


def map_vars(ds: xr.Dataset, skip: tuple[str, ...] = ()) -> list[str]:
    y, x = spatial_dims(ds)
    return [
        str(n) for n, v in ds.data_vars.items()
        if v.dims[-2:] == (y, x) and np.issubdtype(v.dtype, np.number) and n not in skip
    ]  # fmt: skip


def geo_crs(ds: xr.Dataset) -> str | None:
    """CRS when both spatial dims have regular 1D coords; None for curvilinear, gappy or unlabelled grids."""
    y, x = spatial_dims(ds)
    for d in (x, y):
        if d not in ds.coords or ds[d].ndim != 1:
            return None
        step = np.diff(ds[d].values.astype('float64'))
        if not step.size or np.ptp(step) > 0.01 * abs(np.median(step)):
            return None
    return 'EPSG:6933' if x == 'x' and ds.x.attrs.get('units') == 'm' else 'EPSG:4326'


def to_ease2(ds: xr.Dataset) -> xr.Dataset:
    """Reindex a gappy lat/lon EASE2 dataset onto its full regular EPSG:6933 x/y grid (lazy, from arco-icechunk2).

    The grid is anchored at the store's own coordinates: rows sit a constant 0.29 cell off the nominal EASE2
    origin, so snapping to it would shift the data about 7 km.
    """
    from pyproj import Transformer

    t = Transformer.from_crs('EPSG:4326', 'EPSG:6933', always_xy=True)
    x = t.transform(ds.lon.values, np.zeros(ds.lon.size))[0]
    y = t.transform(np.zeros(ds.lat.size), ds.lat.values)[1]
    ix, iy = np.rint((x - x.min()) / EASE2_CELL), np.rint((y.max() - y) / EASE2_CELL)
    assert np.abs((x - x.min()) / EASE2_CELL - ix).max() < 0.05 and np.unique(iy).size == iy.size
    first = ds[next(iter(ds.data_vars))]
    ds = ds.chunk(dict(zip(first.dims, first.encoding['chunks'])))  # dask, so the reindex stays lazy
    ds = ds.rename({'lon': 'x', 'lat': 'y'}).assign_coords(x=x.min() + EASE2_CELL * ix, y=y.max() - EASE2_CELL * iy)
    ds = ds.reindex(x=x.min() + EASE2_CELL * np.arange(ix.max() + 1), y=y.max() - EASE2_CELL * np.arange(iy.max() + 1))
    ds.x.attrs = {'standard_name': 'projection_x_coordinate', 'units': 'm'}
    ds.y.attrs = {'standard_name': 'projection_y_coordinate', 'units': 'm'}
    return ds


def prepare(ds: xr.Dataset, crs: str | None) -> xr.Dataset:
    """Keep only CF packing in encodings (v2 codecs break v3 writes), write float64 as float32, regularize axes."""
    for v in ds.variables.values():
        packed = 'scale_factor' in v.encoding
        v.encoding = {k: v.encoding[k] for k in PACKING if k in v.encoding}
        if v.dtype == np.float64 and not packed and v.ndim > 1:
            v.encoding['dtype'] = np.dtype('float32')
    if crs is None:
        return ds
    import xproj  # noqa: F401  registers .proj

    y, x = spatial_dims(ds)
    # float32 axes (chirps, modis) jitter about 1e-4 cell; the affine transform needs exact spacing
    for d in (x, y):
        v = ds[d].values.astype('float64')
        ds = ds.assign_coords({d: (d, np.linspace(v[0], v[-1], v.size), ds[d].attrs)})
    return ds.proj.assign_crs(spatial_ref=crs, allow_override=True)


def clims(ds: xr.Dataset, names: list[str]) -> dict:
    """{var: ZarrLayerVarConfig} with 2/98 percentile clims from a strided sample, as xarray robust=True."""
    from topozarr import ZarrLayerVarConfig

    out = {}
    for name in tqdm(names, desc='clims', leave=False):
        da = ds[name]
        sel = {d: slice(None, None, max(1, da.sizes[d] // CLIM_PX)) for d in da.dims[-2:]}
        others = da.dims[:-2]
        if others:  # spread over the longest other dim (time); first index of the rest (member, depth)
            long = max(others, key=lambda d: da.sizes[d])
            sel |= {d: 0 for d in others if d != long}
            sel[long] = np.unique(np.linspace(0, da.sizes[long] - 1, CLIM_STEPS).astype(int))
        values = da.isel(sel).values
        if np.isfinite(values).any():
            lo, hi = np.nanpercentile(values, [2, 98])
            out[name] = ZarrLayerVarConfig(clim=[float(lo), float(hi)])
    return out


def hint_attrs(hints: dict) -> dict:
    return {k: {'clim': h.clim} | ({'colormap': h.colormap} if h.colormap else {}) for k, h in hints.items()}


# --- encodings ----------------------------------------------------------------------------------------------


def time_dim(ds: xr.Dataset) -> str | None:
    big = max(ds.data_vars.values(), key=lambda v: v.size)
    return big.dims[0] if big.ndim > 2 else None


def encoding(ds: xr.Dataset, mode: Literal['web', 'time']) -> dict:
    """spacetimer chunks and shards merged with each variable's CF packing.

    Time-series chunks are capped so one full time chunk of the whole grid fits in TS_BATCH_BYTES.
    """
    import spacetimer

    y, x = spatial_dims(ds)
    t = time_dim(ds)
    plain = ds.drop_vars([c for c in ds.coords if c not in ds.dims])  # spacetimer can't take xproj's CRSIndex
    rec = spacetimer.recommend(plain, mode, spatial_dims={x, y}, time_dim=t)
    out = {}
    for name, v in ds.variables.items():
        e = dict(v.encoding) | dict(rec.get(name, {}))
        if mode == 'time' and name in rec and t in v.dims:
            i = v.dims.index(t)
            cap = max(1, int(TS_BATCH_BYTES // (v.size / v.sizes[t] * v.dtype.itemsize)))
            for k in ('chunks', 'shards'):
                if k in e:
                    e[k] = tuple(min(c, cap) if j == i else c for j, c in enumerate(e[k]))
        out[str(name)] = e
    return out


def batch_len(ds: xr.Dataset, enc: dict, t: str, budget: float) -> int:
    """Time steps per batch: whole shards (or source chunks, if larger) of the biggest variable, within budget."""
    big = max((n for n, v in ds.data_vars.items() if t in v.dims), key=lambda n: ds[n].size)
    v, i = ds[big], ds[big].dims.index(t)
    unit = (enc[big].get('shards') or enc[big]['chunks'])[i]
    src = (v.encoding.get('preferred_chunks') or {}).get(t, 1)
    step_bytes = v.size / v.sizes[t] * v.dtype.itemsize
    n = max(1, int(budget // (step_bytes * unit))) * unit
    return max(n, -(-src // unit) * unit)  # never split a source chunk across batches; it would be read twice


# --- writers ------------------------------------------------------------------------------------------------


def write_batched(repo, ds: xr.Dataset, enc: dict, group: str | None, tag: str, budget: float) -> None:
    """Template commit (metadata, coords, non-time vars), then one commit per time batch, variable by variable."""
    done = done_steps(repo)
    t = time_dim(ds)
    timed = [n for n, v in ds.data_vars.items() if t and t in v.dims]
    # data vars as dask so compute=False writes metadata only; coords and small vars are written now
    template = ds.assign({n: ds[n].chunk() for n in timed})
    for n in timed:
        template[n].encoding = ds[n].encoding
    run_step(
        repo, f'{tag}:template', done,
        lambda s: template.to_zarr(
            s, group=group, mode='w', compute=False, encoding=enc, zarr_format=3, consolidated=False,
            safe_chunks=False,  # metadata only: no dask chunk is written, so their alignment can't corrupt data
        ),
    )  # fmt: skip
    if not timed:
        run_step(repo, f'{tag}:done', done, lambda s: None)
        return
    n = batch_len(ds, enc, t, budget)
    starts = range(0, ds.sizes[t], n)
    for k, i in enumerate(tqdm(starts, desc=tag, leave=False)):
        region = slice(i, min(i + n, ds.sizes[t]))

        def write(s, region=region):
            for name in timed:
                part = ds[[name]].isel({t: region})
                part = part.drop_vars([c for c in part.coords if t not in part[c].dims]).load()
                part.to_zarr(s, group=group, region={t: region}, consolidated=False)

        run_step(repo, f'{tag}:batch:{k + 1}/{len(starts)}', done, write)
    run_step(repo, f'{tag}:done', done, lambda s: None)


def write_pyramid(repo, ds: xr.Dataset, attrs: dict, tag: str) -> None:
    """One topozarr pyramid commit per variable (mode='a' adds it to the existing levels), then the root attrs."""
    import zarr
    from topozarr import create_pyramid

    done = done_steps(repo)
    y, x = spatial_dims(ds)
    names = map_vars(ds)
    for k, name in enumerate(tqdm(names, desc=tag, leave=False)):
        mode = 'a' if any(s.startswith(f'{tag}:var:') for s in done) else 'w'

        def write(s, name=name, mode=mode):
            create_pyramid(ds[[name]], levels='auto', x_dim=x, y_dim=y).write(s, mode=mode, progress=True)

        run_step(repo, f'{tag}:var:{name}', done, write)

    def finish(s):  # each pyramid write replaced the root attrs; add back the source attrs and every var's hints
        zarr.open_group(s, mode='a').attrs.update(attrs)

    run_step(repo, f'{tag}:done', done, finish)


def add_attrs(repo, ds: xr.Dataset, group: str | None, crs: str | None, hints: dict, tag: str) -> None:
    """Attrs-only commit: geozarr conventions (when rectilinear) and zarr-layer hints on the store's group."""
    import zarr
    from topozarr import attach_geozarr_metadata

    def write(s):
        attrs = {'zarr-layer': hint_attrs(hints)}
        if crs is not None:
            y, x = spatial_dims(ds)
            geo = attach_geozarr_metadata(prepare(ds.copy(), crs), x_dim=x, y_dim=y, crs=crs)
            attrs = {k: v for k, v in geo.attrs.items() if k not in ds.attrs} | attrs
        zarr.open_group(s, path=group or '', mode='a').attrs.update(attrs)

    run_step(repo, tag, done_steps(repo), write)


# --- jobs ---------------------------------------------------------------------------------------------------


def out_href(name: str) -> str:
    return f's3://{BUCKET}/{PREFIX}/{name}.icechunk'


def source_groups(store: dict) -> list[str]:
    """Every group holding arrays in the source icechunk repo (corrdiff: one per year)."""
    import zarr
    from enrich_datasets import icechunk_store

    root = zarr.open_group(icechunk_store(store | {'group': None}), mode='r')
    return sorted(k for k, g in root.groups() if any(True for _ in g.array_keys()))


def flat(ds: xr.Dataset, crs: str | None, hints: dict | None = None) -> xr.Dataset:
    """Prepared copy with geozarr attrs (rectilinear grids) and zarr-layer hints in the root attrs."""
    from topozarr import attach_geozarr_metadata

    out = prepare(ds.copy(), crs)
    if crs is not None:
        y, x = spatial_dims(out)
        out = attach_geozarr_metadata(out, x_dim=x, y_dim=y, crs=crs)
    if hints:
        out.attrs['zarr-layer'] = hint_attrs(hints)
    return out


def migrate(job: Job, store: dict, name: str, out_root: Path | None) -> None:
    import icechunk

    groups = source_groups(store) if job.all_groups else [store.get('group')]
    for group in tqdm(groups, desc=name, leave=False):
        ds = open_store(store | {'group': group})
        if job.ease2:
            ds = to_ease2(ds)
        crs = geo_crs(ds)
        g = group or 'root'
        out_group = group if job.all_groups else None
        if job.web == 'attrs' and out_root is None:  # in place; skipped in local test runs
            repo = icechunk.Repository.open(storage(store['href']))
            if f'attrs:{g}' not in done_steps(repo):
                add_attrs(repo, ds, group, crs, clims(ds, map_vars(ds)), f'attrs:{g}')
        elif job.web != 'attrs':
            repo = icechunk.Repository.open_or_create(storage(out_href(name), out_root))
            if f'web:{g}:done' not in done_steps(repo):
                hints = clims(ds, map_vars(ds, job.skip))
                web = prepare(ds.copy(), crs).drop_vars(list(job.skip))
                if job.web == 'pyramid':
                    write_pyramid(repo, web, ds.attrs | {'zarr-layer': hint_attrs(hints)}, f'web:{g}')
                else:
                    web = flat(ds, crs, hints).drop_vars(list(job.skip))
                    write_batched(repo, web, encoding(web, 'web'), out_group, f'web:{g}', BATCH_BYTES)
        if job.timeseries:
            repo = icechunk.Repository.open_or_create(storage(out_href(f'{name}-timeseries'), out_root))
            if f'ts:{g}:done' not in done_steps(repo):
                ts = flat(ds, crs)
                write_batched(repo, ts, encoding(ts, 'time'), out_group, f'ts:{g}', TS_BATCH_BYTES)


def report(job: Job, store: dict) -> None:
    """spacetimer read costs of the current layout and of the proposed web and time-series layouts."""
    import spacetimer

    ds = open_store(store)
    y, x = spatial_dims(ds)
    kw = {'spatial_dims': {x, y}, 'time_dim': time_dim(ds)}
    print(f'\n## {job.id}/{job.key} ({job.web}{", timeseries" if job.timeseries else ""})')
    print('now:', spacetimer.report(ds, **kw), sep='\n')
    if job.web != 'attrs':
        print('web:', spacetimer.report(ds, encoding(ds, 'web'), **kw), sep='\n')
    if job.timeseries:
        print('timeseries:', spacetimer.report(ds, encoding(ds, 'time'), **kw), sep='\n')


def load_stores() -> tuple[dict, dict]:
    entries = {e['id']: e for e in yaml.safe_load(DATASETS.read_text())}
    # Migrated stores keep their original location under `source`; time-series stores are outputs, not sources.
    return entries, {
        (e, s['key']): {'key': s['key']} | s['source'] if 'source' in s else s
        for e, entry in entries.items() for s in entry.get('stores', []) if not s.get('timeseries')
    }  # fmt: skip


def store_name(job: Job, entries: dict) -> str:
    many = sum(not s.get('timeseries') for s in entries[job.id]['stores']) > 1 and not job.all_groups
    return job.out or (f'{job.id}-{job.key}' if many else job.id)


def select(jobs: list[Job], only: list[str] | None) -> list[Job]:
    if not only:
        return jobs
    return [j for j in jobs if j.id in only or f'{j.id}/{j.key}' in only]


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--only', nargs='+', help='dataset ids or id/key')
    p.add_argument('--report', action='store_true', help='print read costs, write nothing')
    p.add_argument('--out-root', type=Path, help='write new stores (not attrs) to this local folder')
    args = p.parse_args()
    entries, stores = load_stores()
    jobs = select(JOBS, args.only)
    if not args.report and not args.out_root and not os.environ.get('AWS_ACCESS_KEY_ID'):
        sys.exit('set AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY (OSN pipeline keys) first')
    failed = []
    for job in tqdm(jobs, desc='stores'):
        store = stores[(job.id, job.key)]
        name = store_name(job, entries)
        try:
            report(job, store) if args.report else migrate(job, store, name, args.out_root)
        except Exception as e:  # one failed store must not stop the run; a rerun resumes it
            failed.append(f'{job.id}/{job.key}: {type(e).__name__}: {e}')
            tqdm.write(f'FAILED {failed[-1]}\n{traceback.format_exc()}')
    print('\n'.join(['', f'{len(jobs) - len(failed)}/{len(jobs)} ok', *failed]))
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
