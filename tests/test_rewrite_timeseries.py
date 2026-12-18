"""rewrite_timeseries.py on a small local icechunk store: block plan, and an exact copy with new chunks."""

from __future__ import annotations

import pytest

np = pytest.importorskip('numpy')
xr = pytest.importorskip('xarray')
icechunk = pytest.importorskip('icechunk')
pytest.importorskip('spacetimer')
rt = pytest.importorskip('rewrite_timeseries')


def test_blocks_cover_the_grid_once():
    got = rt.blocks(70, 300, (32, 64), per_block=2)
    seen = np.zeros((70, 300), int)
    for ys, xs in got:
        seen[ys, xs] += 1
        assert ys.start % 32 == 0 and xs.start % 64 == 0
    assert (seen == 1).all()


def test_rewrite_copies_values_exactly(tmp_path, monkeypatch):
    rng = np.random.default_rng(1)
    t, ny, nx = 300, 70, 300  # wider than one 128-cell shard
    src = xr.Dataset(
        {
            'sst': (('time', 'lat', 'lon'), rng.integers(-500, 500, (t, ny, nx)).astype('int16')),
            'mask': (('time', 'lat', 'lon'), rng.integers(0, 3, (t, ny, nx)).astype('int8')),
        },
        coords={'time': np.arange(t), 'lat': np.linspace(-60, 60, ny), 'lon': np.linspace(-170, 170, nx)},
    )
    src['sst'].attrs = {'scale_factor': 0.01, 'add_offset': 273.15}
    src['sst'].encoding = {'_FillValue': np.int16(-32768), 'chunks': (7, 32, 32)}
    repo = icechunk.Repository.create(icechunk.local_filesystem_storage(str(tmp_path / 'src.icechunk')))
    session = repo.writable_session('main')
    src.to_zarr(session.store, zarr_format=3, consolidated=False)
    session.commit('source')

    monkeypatch.setattr(rt, 'icechunk_store', lambda store: repo.readonly_session('main').store)
    monkeypatch.setattr(rt, 'BLOCK_BYTES', 1)  # one shard column per block
    # A grid this small is one chunk to spacetimer; small shards make the writer cover it in several blocks.
    import spacetimer

    monkeypatch.setattr(
        spacetimer, 'recommend',
        lambda ds, *a, **k: {n: {'chunks': (100, 32, 32), 'shards': (100, 64, 64)} for n in ds.data_vars},
    )  # fmt: skip
    store = {'href': 's3://bucket/arco/x-timeseries.icechunk', 'format': 'icechunk'}
    out = tmp_path / 'out'
    out.mkdir()
    dst = rt.out_href(store['href'])
    rt.rewrite(store, dst, out)
    rt.rewrite(store, dst, out)  # resumes: nothing left to do

    new_repo = icechunk.Repository.open(rt.storage(dst, out))
    blocks = [s.message for s in new_repo.ancestry(branch='main') if s.message.startswith('rewrite-ts:block')]
    assert len(blocks) > 1
    new = xr.open_zarr(new_repo.readonly_session('main').store, consolidated=False)
    xr.testing.assert_identical(new.load(), xr.open_zarr(repo.readonly_session('main').store).load())
    rt.verify(store, dst, out, points=5)


def test_map_store_names_its_copy():
    assert rt.map_store('gpcp-daily/data')[1] == 's3://leap-pangeo-pipeline/arco/gpcp-daily-timeseries.icechunk'
    store, dst = rt.map_store('pisco/tmax')
    assert store['href'] == 's3://leap-pangeo-pipeline/tmax'
    assert dst == 's3://leap-pangeo-pipeline/arco/pisco-tmax-timeseries.icechunk'
    with pytest.raises(AssertionError):
        rt.map_store('pisco/eo-timeseries')
