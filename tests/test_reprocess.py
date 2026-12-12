"""Offline checks for scripts/reprocess.py on synthetic data. Needs the script's own dependencies:
uv run --with xarray,zarr,icechunk,obstore,pandas,cftime,pyyaml,rustac,xproj,pyproj,dask,bottleneck,topozarr,tqdm pytest tests/test_reprocess.py
"""

from __future__ import annotations

from pathlib import Path

import pytest

np = pytest.importorskip('numpy')
xr = pytest.importorskip('xarray')
pytest.importorskip('topozarr')
pytest.importorskip('pyproj')
rp = pytest.importorskip('reprocess')


def ease2_cube() -> xr.Dataset:
    """Lat/lon labels of EASE2 cells 0..9 with column 3 and row 4 dropped, plus a 6-column gap (cols 12..17)."""
    from pyproj import Transformer

    t = Transformer.from_crs('EPSG:6933', 'EPSG:4326', always_xy=True)
    cols = [c for c in range(24) if c != 3 and not 12 <= c < 18]
    rows = [r for r in range(10) if r != 4]
    x0, y0 = -3_000_000.0, 3_000_000.0
    lon = t.transform(x0 + rp.EASE2_CELL * np.array(cols), np.zeros(len(cols)))[0]
    lat = t.transform(np.zeros(len(rows)), y0 - rp.EASE2_CELL * np.array(rows))[1][::-1]  # ascending, like casm
    data = np.tile(np.arange(len(cols), dtype='float64'), (2, len(rows), 1))
    data[:, 0, 0] = np.nan  # NaN inside the source must stay NaN
    data[0, :, 6] = np.nan  # a column the source has but leaves all-NaN in one frame
    data[0, 1:, 9] = np.nan  # and one that is nearly empty
    return xr.Dataset({'sm': (('time', 'lat', 'lon'), data)}, coords={'lat': lat, 'lon': lon, 'time': [0, 1]})


def test_ease2_fills_only_source_gaps() -> None:
    out = rp.to_ease2(ease2_cube().chunk({'time': 1, 'lat': -1, 'lon': -1})).compute()
    assert out.sizes['x'] == 24 and out.sizes['y'] == 10
    assert np.allclose(np.diff(out.x), rp.EASE2_CELL) and np.allclose(np.diff(out.y), -rp.EASE2_CELL)
    sm = out.sm.isel(time=0)
    assert np.isfinite(sm.isel(x=3)).sum() >= 8  # dropped column interpolated
    assert np.isfinite(sm.isel(y=4)).sum() >= 16  # dropped row interpolated
    assert np.isnan(sm.isel(x=slice(12, 18))).all()  # wide gap stays NaN
    assert np.isfinite(sm.isel(x=7)).sum() >= 8  # all-NaN source column (cols 0..6 shift by one at x=3) filled
    assert np.isfinite(sm.isel(x=10)).sum() >= 8  # nearly empty source column filled
    assert np.isnan(sm.isel(y=9, x=0))  # source NaN (first row of ascending lat is the last y)
    assert 'leap:gap_filled' in out.attrs


def test_roll_edges_to_centres() -> None:
    lon, lat = np.arange(0.0, 360.0), np.arange(-90.0, 90.0)
    ds = xr.Dataset(
        {'p': (('time', 'latitude', 'longitude'), np.random.default_rng(0).random((2, 180, 360)))},
        coords={'longitude': ('longitude', lon, {'bounds': 'lon_bounds'}), 'latitude': lat, 'time': [0, 1]},
    )
    ds['lon_bounds'] = (('longitude', 'nv'), np.stack([lon, lon + 1], axis=-1))
    out = rp.roll_lon(ds, edges=True)
    assert out.longitude[0] == -179.5 and out.longitude[-1] == 179.5 and out.latitude[0] == -89.5
    assert out.lon_bounds[0].values.tolist() == [-180.0, -179.0]
    assert float(out.p.sel(longitude=0.5)[0, 0]) == float(ds.p.isel(longitude=0)[0, 0])


def test_roll_bounds_with_extra_dim() -> None:
    lon = np.arange(0.5, 360.0)
    ds = xr.Dataset(
        {'p': (('time', 'ylat', 'xlon'), np.zeros((3, 4, 360)))},
        coords={'xlon': ('xlon', lon, {'bounds': 'lon_bounds'}), 'ylat': np.arange(4.0), 'time': [0, 1, 2]},
    )
    ds['lon_bounds'] = (('time', 'xlon', 'nv'), np.zeros((3, 360, 2)))  # pco2: bounds repeated per time step
    out = rp.roll_lon(ds, edges=False)
    assert out.lon_bounds.dims == ('time', 'xlon', 'nv')
    assert out.lon_bounds[2, 0].values.tolist() == [-180.0, -179.0]


def test_local_write_round_trip(tmp_path: Path) -> None:
    import icechunk
    import zarr

    ds = rp.to_ease2(ease2_cube().chunk({'time': 1, 'lat': -1, 'lon': -1}))
    ds, crs = rp.prepare(ds)
    assert crs == 'EPSG:6933'
    ds.attrs['zarr-layer'] = rp.clims(ds)
    repo = icechunk.Repository.open_or_create(rp.storage('t', tmp_path))
    rp.write(repo, ds, rp.encoding(ds))
    assert 'done' in rp.done_steps(repo)
    g = zarr.open_group(repo.readonly_session('main').store, mode='r')
    assert g['sm'].chunks == (1, 10, 24) and g.attrs['zarr-layer']['sm']['clim']
    assert 'spatial:transform' in g.attrs
    back = xr.open_zarr(repo.readonly_session('main').store, consolidated=False)
    assert np.allclose(back.sm.values, ds.sm.values, equal_nan=True)
