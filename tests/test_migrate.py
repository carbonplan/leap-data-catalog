"""migrate.py on synthetic data and in-memory icechunk repos: values round-trip and a failed run resumes."""

import pytest

np = pytest.importorskip('numpy')  # migrate deps are not in the project env; CI skips this file
xr = pytest.importorskip('xarray')
pytest.importorskip('topozarr')
pytest.importorskip('spacetimer')
icechunk = pytest.importorskip('icechunk')
zarr = pytest.importorskip('zarr')
migrate = pytest.importorskip('migrate')


def sample(nx: int = 720, ny: int = 360, nt: int = 40) -> xr.Dataset:
    rng = np.random.default_rng(0)
    lon = np.linspace(-179.75, 179.75, nx).astype('float32')
    lat = np.linspace(89.75, -89.75, ny).astype('float32')
    ds = xr.Dataset(
        {
            'sst': (('time', 'lat', 'lon'), rng.normal(15, 5, (nt, ny, nx))),
            'mask': (('time', 'lat', 'lon'), rng.integers(0, 3, (nt, ny, nx)).astype('float32')),
            'lat_bounds': (('lat', 'nv'), np.zeros((ny, 2), 'float32')),
        },
        coords={'time': ('time', np.arange(nt), {'units': 'days since 2000-01-01'}), 'lat': lat, 'lon': lon},
        attrs={'title': 'test'},
    )
    ds.sst.encoding = {'dtype': np.dtype('int16'), 'scale_factor': 0.01, '_FillValue': -32768, 'chunks': (5, ny, nx)}
    return ds


def repo():
    return icechunk.Repository.create(icechunk.in_memory_storage())


def read(r, group=None):
    return xr.open_zarr(r.readonly_session('main').store, group=group, consolidated=False, decode_times=False)


def test_clims_match_robust_percentiles():
    ds = sample()
    hints = migrate.clims(ds, migrate.map_vars(ds))
    assert set(hints) == {'sst', 'mask'}  # lat_bounds is not on the map grid
    lo, hi = np.nanpercentile(ds.sst.values, [2, 98])
    assert hints['sst'].clim == pytest.approx([lo, hi], abs=0.2)


def test_geo_crs():
    ds = sample()
    assert migrate.geo_crs(ds) == 'EPSG:4326'
    gappy = ds.isel(lon=[0, 1, 2, 10, 11])
    assert migrate.geo_crs(gappy) is None


def test_batched_dask_input_with_ragged_chunks():
    """to_ease2 leaves irregular dask chunks (casm); the template must still write."""
    ds = sample(nt=10)
    out = migrate.flat(ds, 'EPSG:4326').chunk({'time': 3, 'lat': 100, 'lon': 333})
    enc = migrate.encoding(out, 'web')
    r = repo()
    migrate.write_batched(r, out, enc, None, 'web:root', budget=ds.sst[:5].nbytes)
    np.testing.assert_allclose(read(r).sst.values, ds.sst.values, atol=0.006)


@pytest.mark.parametrize('mode', ['web', 'time'])
def test_batched_round_trip_and_resume(monkeypatch, mode):
    ds = sample()
    crs = migrate.geo_crs(ds)
    hints = migrate.clims(ds, migrate.map_vars(ds))
    out = migrate.flat(ds, crs, hints)
    enc = migrate.encoding(out, mode)
    r = repo()
    real = migrate.run_step
    calls = {'n': 0}

    def flaky(repo_, name, done, write):
        calls['n'] += 1
        if calls['n'] == 3:
            raise RuntimeError('network blip')
        return real(repo_, name, done, write)

    monkeypatch.setattr(migrate, 'run_step', flaky)
    with pytest.raises(RuntimeError):
        migrate.write_batched(r, out, enc, None, 'web:root', budget=ds.sst[:5].nbytes)
    monkeypatch.setattr(migrate, 'run_step', real)
    migrate.write_batched(r, out, enc, None, 'web:root', budget=ds.sst[:5].nbytes)

    messages = [s.message for s in r.ancestry(branch='main')]
    assert messages[0] == 'migrate:web:root:done'
    assert len(messages) == len(set(messages))  # nothing written twice
    got = read(r)
    np.testing.assert_allclose(got.sst.values, ds.sst.values, atol=0.006)  # int16 packing kept
    np.testing.assert_array_equal(got.mask.values, ds.mask.values)
    assert got.sst.encoding['dtype'] == np.int16
    assert got.mask.dtype == np.float32
    assert got.attrs['zarr-layer']['sst']['clim'] == hints['sst'].clim
    assert 'proj:code' in got.attrs and got.attrs['title'] == 'test'
    if mode == 'time':  # one chunk holds the whole record at a point
        assert got.sst.encoding['chunks'][0] == ds.sizes['time']


def test_pyramid_per_variable_with_skip():
    ds = sample(nx=2048, ny=1024, nt=2)
    hints = migrate.clims(ds, migrate.map_vars(ds, ('mask',)))
    web = migrate.prepare(ds.copy(), 'EPSG:4326').drop_vars(['mask'])
    r = repo()
    attrs = ds.attrs | {'zarr-layer': migrate.hint_attrs(hints)}
    migrate.write_pyramid(r, web, attrs, 'web:root')
    migrate.write_pyramid(r, web, attrs, 'web:root')  # rerun is a no-op
    root = zarr.open_group(r.readonly_session('main').store, mode='r')
    assert sorted(root.group_keys()) == ['0', '1', '2']
    assert 'mask' not in root['0']
    assert root.attrs['zarr-layer'] == {'sst': {'clim': hints['sst'].clim}}
    assert 'multiscales' in root.attrs
    np.testing.assert_allclose(read(r, '0').sst.values, ds.sst.values, atol=0.006)
    assert len(list(r.ancestry(branch='main'))) == 3  # init, var, done; the rerun adds nothing


def test_add_attrs_on_group():
    ds = sample(nt=3)
    r = repo()
    s = r.writable_session('main')
    ds.to_zarr(s.store, group='monthly', zarr_format=3, consolidated=False)
    s.commit('seed')
    hints = migrate.clims(ds, migrate.map_vars(ds))
    migrate.add_attrs(r, ds, 'monthly', 'EPSG:4326', hints, 'attrs:monthly')
    migrate.add_attrs(r, ds, 'monthly', 'EPSG:4326', hints, 'attrs:monthly')
    got = read(r, 'monthly')
    assert got.attrs['zarr-layer']['sst']['clim'] == hints['sst'].clim
    assert got.attrs['proj:code'] == 'EPSG:4326'
    assert [m.message for m in r.ancestry(branch='main')][:2] == ['migrate:attrs:monthly', 'seed']


def test_verify_flags_changed_values_and_missing_attrs():
    verify = pytest.importorskip('verify_migrated')
    ds = sample(nx=2048, ny=1024, nt=4)
    ds.sst.encoding = {}  # unpacked, so source and copy match to float32 precision
    names = migrate.map_vars(ds, ('mask',))
    hints = migrate.clims(ds, names)
    web = migrate.prepare(ds.copy(), 'EPSG:4326').drop_vars(['mask'])
    r = repo()
    migrate.write_pyramid(r, web, ds.attrs | {'zarr-layer': migrate.hint_attrs(hints)}, 'web:root')
    new = read(r, '0').load()
    root = zarr.open_group(r.readonly_session('main').store, mode='r').attrs.asdict()
    rng = np.random.default_rng(0)
    assert verify.check_attrs(root, names, 'EPSG:4326', True) == []
    assert verify.compare(ds, new, names, rng) == []
    new['sst'] = new.sst + 1
    assert verify.compare(ds, new, names, rng)
    assert verify.check_attrs({}, names, 'EPSG:4326', True) == [
        "clim missing or invalid: ['sst']",
        'no proj: attrs',
        'no spatial: attrs',
        'no multiscales attrs',
    ]
