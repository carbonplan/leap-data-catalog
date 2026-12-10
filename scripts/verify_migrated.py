# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "xarray", "zarr>=3", "icechunk>=2,<3", "obstore", "pandas", "cftime", "pyyaml", "rustac", "numpy",
#   "xproj", "pyproj", "dask", "topozarr>=0.4.1", "spacetimer @ git+https://github.com/norlandrhagen/spacetimer", "tqdm",
# ]
# ///
"""Check migrated stores against their sources: sizes, coords, sampled values, zarr-layer clims, geozarr attrs.

Reads small samples only: 3 time slices and 3 point windows per variable, 3 groups at most per store.
Attrs-only jobs check their hints in place. Run on the hub with the OSN keys loaded:
    uv run scripts/verify_migrated.py [--only ID[/KEY] ...]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import xarray as xr
from tqdm.auto import tqdm

sys.path.insert(0, str(Path(__file__).parent))
from migrate import (
    JOBS,
    Job,
    geo_crs,
    load_stores,
    map_vars,
    open_store,
    out_href,
    select,
    source_groups,
    spatial_dims,
    storage,
    store_name,
    time_dim,
    to_ease2,
)  # fmt: skip

N = 3  # time slices, point windows and groups sampled
WINDOW = 60  # time steps per point window; a full series would read every source chunk
LOAD_BYTES = 12e9  # smaller source vars are read once: a corrdiff chunk is a whole array, re-read on every isel


def same(a: np.ndarray, b: np.ndarray) -> bool:
    """Equal up to the float64 -> float32 cast migrate applies."""
    return a.shape == b.shape and np.allclose(
        a.astype('float64'), b.astype('float64'), rtol=1e-6, atol=0, equal_nan=True
    )


def close_axis(a: np.ndarray, b: np.ndarray) -> bool:
    """1D coords within 1% of a step: migrate regularizes jittery float32 axes."""
    if a.shape != b.shape or not np.issubdtype(a.dtype, np.number) or a.size < 2:
        return a.shape == b.shape and bool(np.all(a == b))
    a, b = a.astype('float64'), b.astype('float64')
    return float(np.abs(a - b).max()) <= 0.01 * float(np.median(np.abs(np.diff(a))))


def check_attrs(attrs: dict, names: list[str], crs: str | None, pyramid: bool) -> list[str]:
    hints = attrs.get('zarr-layer', {})
    bad = [n for n in names if not (c := hints.get(n, {}).get('clim')) or not np.all(np.isfinite(c)) or c[0] > c[1]]
    errs = [f'clim missing or invalid: {bad}'] if bad else []
    if crs is not None:
        errs += [f'no {p} attrs' for p in ('proj:', 'spatial:') if not any(k.startswith(p) for k in attrs)]
    if pyramid and 'multiscales' not in attrs:
        errs.append('no multiscales attrs')
    return errs


def compare(
    src: xr.Dataset, new: xr.Dataset, names: list[str], rng: np.random.Generator, slices: bool = True
) -> list[str]:
    """Sizes, coords, N time slices (if `slices`) and N point windows per variable."""
    dims = {d for n in names for d in src[n].dims}  # pyramids drop non-map vars such as bounds
    sizes = [f'size {d}: {src.sizes[d]} vs {new.sizes.get(d)}' for d in dims if new.sizes.get(d) != src.sizes[d]]
    if sizes:
        return sizes
    errs = [f'coord {d} differs' for d in dims if d in src.coords and d in new.coords
            and not close_axis(src[d].values, new[d].values)]  # fmt: skip
    t, (y, x) = time_dim(src), spatial_dims(src)
    for name in names:
        if name not in new:
            errs.append(f'{name} missing')
            continue
        sels = [{}]
        if t in src[name].dims:
            nt, w = src.sizes[t], min(WINDOW, src.sizes[t])
            sels = [{t: sorted(rng.choice(nt, min(N, nt), replace=False).tolist())}] if slices else []
            for _ in range(N):
                start = int(rng.integers(nt - w + 1))
                sels.append(
                    {t: slice(start, start + w), y: int(rng.integers(src.sizes[y])), x: int(rng.integers(src.sizes[x]))}
                )
        a = src[name].load() if src[name].nbytes < LOAD_BYTES else src[name]
        errs += [f'{name} differs at {s}' for s in sels if not same(a.isel(s).values, new[name].isel(s).values)]
    return errs


def open_new(href: str, group: str | None) -> tuple[xr.Dataset, dict]:
    """Dataset at `group` and the root group attrs of a migrated store."""
    import icechunk
    import zarr

    z = icechunk.Repository.open(storage(href)).readonly_session('main').store
    ds = xr.open_zarr(z, group=group, chunks=None, decode_times=False, consolidated=False)
    return ds, zarr.open_group(z, mode='r').attrs.asdict()


def verify(job: Job, store: dict, name: str, rng: np.random.Generator) -> list[str]:
    groups = source_groups(store) if job.all_groups else [store.get('group')]
    if len(groups) > N:
        groups = sorted(rng.choice(groups, N, replace=False).tolist())
    errs = []
    for group in groups:
        src = open_store(store | {'group': group})
        src = to_ease2(src) if job.ease2 else src
        crs, g = geo_crs(src), group or 'root'
        out_group = group if job.all_groups else None
        if job.web == 'attrs':
            e = check_attrs(src.attrs, map_vars(src), crs, False)
        elif job.web == 'pyramid':
            new, root = open_new(out_href(name), '0')  # level 0 is full res
            names = map_vars(src, job.skip)
            e = check_attrs(root, names, crs, True) + compare(src, new, names, rng)
        else:
            new, _ = open_new(out_href(name), out_group)
            names = map_vars(src, job.skip)
            e = check_attrs(new.attrs, names, crs, False) + compare(src, new, names, rng)
        if job.timeseries:
            new, _ = open_new(out_href(f'{name}-timeseries'), out_group)
            # a full slice of a time-series store reads a whole time chunk (about 13 GB raw for ostia): points only
            e += [f'timeseries: {m}' for m in compare(src, new, map_vars(src), rng, slices=False)]
        errs += [f'{g}: {m}' for m in e]
    return errs


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--only', nargs='+', help='dataset ids or id/key')
    args = p.parse_args()
    entries, stores = load_stores()
    jobs = select(JOBS, args.only)
    failed = 0
    for job in tqdm(jobs, desc='stores'):
        name = store_name(job, entries)
        try:
            errs = verify(job, stores[(job.id, job.key)], name, np.random.default_rng(0))
        except Exception as e:  # report and go on: one unreadable store must not hide the rest
            errs = [f'{type(e).__name__}: {e}']
        failed += bool(errs)
        tqdm.write(f'{"FAIL" if errs else "OK  "} {name} ({job.web}{", timeseries" if job.timeseries else ""})')
        for m in errs:
            tqdm.write(f'     {m}')
    print(f'\n{len(jobs) - failed}/{len(jobs)} ok')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
