# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "xarray", "zarr>=3", "icechunk>=2,<3", "obstore", "pandas", "cftime", "pyyaml", "rustac", "numpy", "dask", "tqdm",
#   "spacetimer @ git+https://github.com/norlandrhagen/spacetimer",
# ]
# ///
"""Rewrite LEAP time-series stores with spacetimer's uncapped `time` chunks (2026-12-14).

The `-timeseries` stores from PR 7 had their time chunks cut to what one full-grid batch fits in 12 GB
(migrate.py's TS_BATCH_BYTES), e.g. ostia (57, 32, 32): 270 reads for one point. This copies each one, values
unchanged (read without CF decoding), to `<name>-v2.icechunk` with spacetimer's `time` encoding, written in
spatial blocks of whole shards over the full time axis, so memory stays bounded without shortening chunks.

Every step is an icechunk commit `rewrite-ts:<step>`; a rerun skips committed steps, so a failed run resumes by
running it again. Writes need OSN keys in AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (scripts/with_osn.py).

`--from ID/KEY` instead copies a map store (one time step per chunk) to a new `<id>[-<key>]-timeseries.icechunk`
under arco/, for datasets that have no time-series copy yet; add it to datasets.yaml with `timeseries: true`.

Usage:
    uv run scripts/rewrite_timeseries.py --from gpcp-daily/data pisco/tmax   # new time-series copies of map stores
    uv run scripts/rewrite_timeseries.py --check                      # every time-series store: chunks now vs spacetimer
    uv run scripts/rewrite_timeseries.py [--only ID ...]              # rewrite the ones that differ
    uv run scripts/rewrite_timeseries.py --only pisco --out-root DIR  # write to a local folder (test run)
    uv run scripts/rewrite_timeseries.py --verify [--only ID ...]     # random points: old == new, bit for bit
"""

from __future__ import annotations

import argparse
import math
import os
import sys
from pathlib import Path

import numcodecs
import numpy as np
import xarray as xr
import yaml
import zarr
from tqdm.auto import tqdm

numcodecs.blosc.use_threads = False  # global blosc state is not thread-safe under zarr's threaded decode
zarr.config.set({'async.concurrency': 64})  # the source has many small chunks; reads are latency-bound

sys.path.insert(0, str(Path(__file__).parent))
from build_catalog import DATASETS
from enrich_datasets import icechunk_store, s3_location

BLOCK_BYTES = 4e9  # raw bytes of one variable per spatial block; the hub server needs about 3x this
TAG = 'rewrite-ts'


def ts_stores() -> list[tuple[str, dict]]:
    return [
        (e['id'], s) for e in yaml.safe_load(DATASETS.read_text()) for s in e.get('stores', []) if s.get('timeseries')
    ]  # fmt: skip


def out_href(href: str) -> str:
    return href.removesuffix('.icechunk') + '-v2.icechunk'


def map_store(ref: str) -> tuple[dict, str]:
    """('ID/KEY') -> (that store, the href of its new time-series copy)."""
    id, key = ref.split('/')
    (store,) = [
        s for e in yaml.safe_load(DATASETS.read_text()) if e['id'] == id for s in e['stores'] if s['key'] == key
    ]
    assert not store.get('timeseries'), f'{ref} is already a time-series store'
    name = id if key == 'data' else f'{id}-{key}'
    return store, f's3://leap-pangeo-pipeline/arco/{name}-timeseries.icechunk'


def storage(href: str, out_root: Path | None):
    import icechunk

    if out_root is not None:
        return icechunk.local_filesystem_storage(str(out_root / Path(href).name))
    bucket, prefix, where = s3_location(href)
    return icechunk.s3_storage(
        bucket=bucket, prefix=prefix, region=where['region'], endpoint_url=where.get('endpoint'),
        force_path_style=True, from_env=True,
    )  # fmt: skip


def open_raw(store: dict) -> xr.Dataset:
    """Stored values, not decoded, so the copy is exact; _FillValue moves to encoding for the write."""
    ds = xr.open_zarr(icechunk_store(store), group=store.get('group'), chunks=None, decode_cf=False, consolidated=False)
    for v in ds.variables.values():
        v.encoding = {'_FillValue': v.attrs.pop('_FillValue')} if '_FillValue' in v.attrs else {}
    return ds


def dims_of(ds: xr.Dataset) -> tuple[str, str, str]:
    """(time, y, x) of the largest variable."""
    big = max(ds.data_vars.values(), key=lambda v: v.size)
    assert big.ndim == 3, f'expected (time, y, x), got {big.dims}'
    return big.dims  # type: ignore[return-value]


def encoding(ds: xr.Dataset) -> dict:
    import spacetimer

    t, y, x = dims_of(ds)
    plain = ds.drop_vars([c for c in ds.coords if c not in ds.dims])
    rec = spacetimer.recommend(plain, 'time', spatial_dims={y, x}, time_dim=t)
    out = {str(n): dict(v.encoding) | dict(rec.get(n, {})) for n, v in ds.variables.items()}
    # Narrow dtypes (ostia's int8 mask) get wider tiles; all variables take the widest dtype's, so blocks align.
    ref = out[max(timed(ds), key=lambda n: (ds[n].dtype.itemsize, ds[n].size))]
    for n in timed(ds):
        for k in ('chunks', 'shards'):
            if k in out[n]:
                out[n][k] = (out[n][k][0], *ref[k][1:])
    return out


def timed(ds: xr.Dataset) -> list[str]:
    t, y, x = dims_of(ds)
    return [str(n) for n, v in ds.data_vars.items() if v.dims == (t, y, x)]


def blocks(ny: int, nx: int, shard: tuple[int, int], per_block: int) -> list[tuple[slice, slice]]:
    """Spatial blocks of whole shards: one shard row tall, up to `per_block` shards wide."""
    sy, sx = shard
    width = sx * max(1, per_block)
    return [
        (slice(i, min(i + sy, ny)), slice(j, min(j + width, nx))) for i in range(0, ny, sy) for j in range(0, nx, width)
    ]  # fmt: skip


def plan(ds: xr.Dataset, enc: dict) -> list[tuple[slice, slice]]:
    t, y, x = dims_of(ds)
    names = timed(ds)
    shards = {tuple((enc[n].get('shards') or enc[n]['chunks'])[1:]) for n in names}
    assert len(shards) == 1, f'variables disagree on spatial shards: {shards}'
    (shard,) = shards
    biggest = max(ds[n].dtype.itemsize for n in names)
    column = ds.sizes[t] * shard[0] * shard[1] * biggest
    return blocks(ds.sizes[y], ds.sizes[x], shard, int(BLOCK_BYTES // column))


def chunk_reads(ds: xr.Dataset, chunks: tuple[int, ...]) -> int:
    return math.ceil(ds.sizes[dims_of(ds)[0]] / chunks[0])


def check() -> None:
    for id, store in ts_stores():
        ds = open_raw(store)
        enc = encoding(ds)
        for n in timed(ds):
            now = tuple(zarr.open_array(icechunk_store(store), path=n, mode='r').chunks)
            want = tuple(enc[n]['chunks'])
            flag = 'REWRITE' if now != want else 'ok'
            print(
                f'{id}/{store["key"]} {n}: now {now} ({chunk_reads(ds, now)} reads/point) '
                f'-> {want} ({chunk_reads(ds, want)} reads/point) {flag}'
            )


def done_steps(repo) -> set[str]:
    return {s.message.removeprefix(f'{TAG}:') for s in repo.ancestry(branch='main') if s.message.startswith(f'{TAG}:')}


def commit(repo, name: str, done: set[str], write) -> None:
    if name in done:
        return
    session = repo.writable_session('main')
    write(session.store)
    session.commit(f'{TAG}:{name}', allow_empty=True)
    done.add(name)


def rewrite(store: dict, dst: str, out_root: Path | None) -> None:
    import icechunk

    ds = open_raw(store)
    enc = encoding(ds)
    _, y, x = dims_of(ds)
    names = timed(ds)
    repo = icechunk.Repository.open_or_create(storage(dst, out_root))
    done = done_steps(repo)
    if 'done' in done:
        return
    template = ds.assign({n: ds[n].chunk() for n in names})
    for n in names:
        template[n].encoding = ds[n].encoding
    commit(
        repo, 'template', done,
        lambda s: template.to_zarr(
            s, mode='w', compute=False, encoding=enc, zarr_format=3, consolidated=False, safe_chunks=False,
        ),
    )  # fmt: skip
    todo = plan(ds, enc)
    for k, (ys, xs) in enumerate(tqdm(todo, desc=dst.rsplit('/', 1)[-1], leave=False)):
        # Plain zarr assignment: an xarray region write would apply the stored scale_factor to raw values again.
        def write(s, ys=ys, xs=xs):
            for n in names:
                zarr.open_array(s, path=n, mode='r+')[:, ys, xs] = ds[n].isel({y: ys, x: xs}).values

        commit(repo, f'block:{k + 1}/{len(todo)}', done, write)
    commit(repo, 'done', done, lambda s: None)


def verify(store: dict, dst: str, out_root: Path | None, points: int = 20) -> None:
    import icechunk

    old = open_raw(store)
    session = icechunk.Repository.open(storage(dst, out_root)).readonly_session('main')
    new = xr.open_zarr(session.store, chunks=None, decode_cf=False, consolidated=False)
    _, y, x = dims_of(old)
    rng = np.random.default_rng(0)
    for n in timed(old):
        for _ in range(points):
            at = {y: int(rng.integers(old.sizes[y])), x: int(rng.integers(old.sizes[x]))}
            a, b = old[n].isel(at).values, new[n].isel(at).values
            assert np.array_equal(a, b, equal_nan=a.dtype.kind == 'f'), f'{n} differs at {at}'
        print(f'{dst} {n}: {points} points equal; chunks {new[n].encoding.get("chunks")}')


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--only', nargs='+', help='dataset ids')
    p.add_argument('--from', dest='sources', nargs='+', metavar='ID/KEY', help='new time-series copies of map stores')
    p.add_argument('--check', action='store_true', help='print chunks now vs spacetimer, write nothing')
    p.add_argument('--verify', action='store_true', help='compare random points of old and new stores')
    p.add_argument('--out-root', type=Path, help='write new stores to this local folder')
    args = p.parse_args()
    if args.check:
        return check()
    if args.sources:
        jobs = [(ref, *map_store(ref)) for ref in args.sources]
    else:
        jobs = [(f'{i}/{s["key"]}', s, out_href(s['href'])) for i, s in ts_stores() if not args.only or i in args.only]
    if not args.verify and not args.out_root and not os.environ.get('AWS_ACCESS_KEY_ID'):
        sys.exit('no OSN keys: run under scripts/with_osn.py, or pass --out-root')
    for ref, store, dst in jobs:
        print(f'## {ref} -> {dst}')
        (verify if args.verify else rewrite)(store, dst, args.out_root)


if __name__ == '__main__':
    main()
