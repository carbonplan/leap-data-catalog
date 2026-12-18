"""Offline checks for scripts/build_thumbnails.py on synthetic data. Needs the script's own dependencies:
uv run --with xarray,zarr,icechunk,obstore,pandas,cftime,matplotlib,cmocean,gribberish,git+https://github.com/carbonplan/styles pytest tests/test_build_thumbnails.py
"""

from __future__ import annotations

from pathlib import Path

import pytest

np = pytest.importorskip('numpy')
xr = pytest.importorskip('xarray')
pytest.importorskip('carbonplan_styles')
pytest.importorskip('icechunk')
bt = pytest.importorskip('build_thumbnails')


def cube(lon: np.ndarray, lat: np.ndarray) -> xr.Dataset:
    data = np.random.default_rng(0).random((3, 2, lat.size, lon.size))
    da = xr.DataArray(data, dims=('time', 'member', 'lat', 'lon'), coords={'lat': lat, 'lon': lon})
    return xr.Dataset({'label': xr.DataArray(['a', 'b'], dims='member'), 't2m': da})


def test_slice_rolls_lon_flips_lat_and_strides() -> None:
    ds = cube(np.arange(0, 360, 0.25), np.arange(90, -90.01, -0.25))
    da = bt.slice2d(bt.candidates(ds, None)[0])
    assert da.dims == ('lat', 'lon')
    assert da.sizes['lon'] <= bt.WIDTH and da.sizes['lat'] <= bt.WIDTH
    assert float(da.lon.min()) < 0 < float(da.lon.max()) <= 180
    assert np.all(np.diff(da.lat) > 0) and np.all(np.diff(da.lon) > 0)


def test_curvilinear_is_rejected() -> None:
    ds = xr.Dataset({'eta': (('j', 'i'), np.zeros((4, 4)))})  # llc-style index dims, no usable axes
    with pytest.raises(ValueError):
        bt.candidates(ds, None)


def test_render_writes_webp(tmp_path: Path) -> None:
    ds = cube(np.linspace(-80, -60, 40), np.linspace(30, 45, 30))
    ds['t2m'][..., :5, :] = np.nan
    out = tmp_path / 'x.webp'
    bt.render(bt.slice2d(ds['t2m']), 'warm_light', out)
    assert out.read_bytes()[8:12] == b'WEBP'


def test_all_nan_fails(tmp_path: Path) -> None:
    ds = cube(np.linspace(0, 10, 5), np.linspace(0, 10, 5))
    ds['t2m'][:] = np.nan
    with pytest.raises(ValueError, match='NaN'):
        bt.render(bt.slice2d(ds['t2m']), 'warm_light', tmp_path / 'x.webp')


def test_max_mb_guard() -> None:
    da = cube(np.linspace(0, 10, 100), np.linspace(0, 10, 100))['t2m']
    da.encoding['chunks'] = (3, 1, 100, 100)  # 3 x 100 x 100 x 8 bytes = 0.24 MB
    assert bt.read_mb(da) == pytest.approx(0.24)
    with pytest.raises(ValueError, match='max-mb'):
        bt.slice2d(da, max_mb=0.1)


def test_map_source_prefers_virtual_twin() -> None:
    ids = [
        'noaa-gfs-forecast',
        'noaa-gfs-forecast-virtual',
        'noaa-gefs-forecast-35-day',
        'noaa-gefs-forecast-35-day-0-5-degree-virtual',
        'noaa-mrms-conus-analysis-hourly',
    ]
    by_id = {i: {'id': i} for i in ids}
    assert bt.map_source(by_id['noaa-gfs-forecast'], by_id)['id'] == 'noaa-gfs-forecast-virtual'
    assert bt.map_source(by_id['noaa-gefs-forecast-35-day'], by_id)['id'].endswith('0-5-degree-virtual')
    assert bt.map_source(by_id['noaa-mrms-conus-analysis-hourly'], by_id)['id'] == 'noaa-mrms-conus-analysis-hourly'
    assert bt.map_source(by_id['noaa-gfs-forecast-virtual'], by_id)['id'] == 'noaa-gfs-forecast-virtual'


def test_rain_cards_average_the_time_series_store() -> None:
    by_id = {i: {'id': i} for i in ('google-pardig-lr-analysis', 'google-pardig-lr-analysis-virtual')}
    for entry in by_id.values():
        assert bt.map_source(entry, by_id)['id'] == 'google-pardig-lr-analysis'
    assert bt.mean_cmap({'id': 'noaa-mrms-conus-analysis-hourly'}) == 'turbo'
    assert bt.mean_cmap({'id': 'gpcp-daily'}) is None
    from build_catalog import DYNAMICAL_VIEWER

    assert not [i for i in DYNAMICAL_VIEWER if bt.mean_cmap({'id': i})]  # else the card and the page's map would differ


def test_time_mean_covers_first_chunk_only() -> None:
    da = cube(np.arange(0, 360, 1.0), np.arange(90, -91, -1.0))['t2m'].isel(member=0, drop=True)
    da[0], da[1], da[2] = 1.0, 3.0, 99.0
    da.encoding['chunks'] = (2, 181, 360)
    mean = bt.time_mean(da)
    assert mean.dims == ('lat', 'lon') and np.allclose(mean, 2.0)
    assert float(mean.lon.min()) == -180 and float(mean.lat[0]) == -90
    with pytest.raises(ValueError, match='max-mb'):
        bt.time_mean(da, max_mb=0.1)


def test_map_source_icosahedral_uses_regular_grid() -> None:
    by_id = {i: {'id': i} for i in ('dwd-icon-eu-forecast-5-day', 'dwd-icon-eu-forecast-5-day-icosahedral')}
    source = bt.map_source(by_id['dwd-icon-eu-forecast-5-day-icosahedral'], by_id)
    assert source['id'] == 'dwd-icon-eu-forecast-5-day'


def test_x_in_degrees_is_rolled_but_not_metres() -> None:
    da = cube(np.arange(0, 360, 1.0), np.arange(-90, 91, 1.0))['t2m'].rename(lat='y', lon='x')
    da['x'].attrs['units'] = 'degree_east'
    assert float(bt.slice2d(da).x.min()) == -180
    da['x'].attrs['units'] = 'm'
    assert float(bt.slice2d(da).x.max()) == 359


def test_regular_axes_only_on_separable_grid() -> None:
    lon, lat = np.meshgrid(np.linspace(-125, -110, 6), np.linspace(-55, -40, 5))
    data = np.random.default_rng(0).random((5, 6))
    ds = xr.Dataset(
        {'Theta': (('j', 'i'), data)},
        coords={'XC': (('j', 'i'), lon), 'YC': (('j', 'i'), lat), 'i': np.arange(6), 'j': np.arange(5)},
    )
    da = bt.slice2d(bt.candidates(bt.regular_axes(ds), 'Theta')[0])
    assert da.dims == ('lat', 'lon') and float(da.lon[0]) == -125 and float(da.lat[-1]) == -40
    with pytest.raises(ValueError):
        bt.candidates(bt.regular_axes(ds.assign_coords(XC=ds.XC + ds.YC)), 'Theta')


def test_candidates_prefer_instantaneous_fields() -> None:
    ds = cube(np.linspace(0, 10, 5), np.linspace(0, 10, 5))
    ds['average_cloud_cover'] = ds['t2m'] * np.nan
    ds = ds.rename({'t2m': 'temperature_2m'})
    assert [v.name for v in bt.candidates(ds, None)] == ['temperature_2m', 'average_cloud_cover']
    assert bt.candidates(ds, 'average_cloud_cover')[0].name == 'average_cloud_cover'


def test_constant_slice_is_not_usable() -> None:
    ds = cube(np.linspace(0, 10, 5), np.linspace(0, 10, 5))
    assert bt.usable(ds['t2m'].isel(time=0, member=0))
    assert not bt.usable(ds['t2m'].isel(time=0, member=0) * 0)


def test_conventional_cmaps() -> None:
    assert bt.cmap_for('wind_u_100m') == 'RdBu_r'
    assert bt.cmap_for('downward_short_wave_radiation_flux_surface') == 'cmo.solar'
    assert bt.cmap_for('sensible_heat_flux_surface') == 'RdBu_r'
    assert bt.cmap_for('analysed_sst') == 'cmo.thermal'
    assert bt.cmap_for('Theta') == 'cmo.thermal'
    assert bt.cmap_for('2m_temperature') == 'RdYlBu_r'
    assert bt.cmap_for('dew_point_temperature_2m') == 'BrBG'
    assert bt.cmap_for('wind_v_10m') == 'PRGn'
    assert bt.cmap_for('wind_direction_10m') == 'twilight'
    assert bt.cmap_for('wind_gust_surface') == 'magma'
    assert bt.cmap_for('precip') == 'cmo.rain'
    assert bt.cmap_for('precipitable_water_atmosphere') == 'YlGnBu'
    assert bt.cmap_for('total_cloud_cover_atmosphere') == 'Greys_r'
    assert bt.cmap_for('pCO2') == 'viridis'
    import matplotlib as mpl

    for _, cmap in bt.CMAP_RULES:
        mpl.colormaps[cmap]  # every name is registered


def test_dynamical_vars_by_prefix() -> None:
    assert bt.thumbnail_var({'id': 'noaa-gefs-forecast-35-day-0-5-degree-virtual'}) == 'temperature_2m'
    assert bt.thumbnail_var({'id': 'ecmwf-ifs-subs-forecast-46-day-daily-1-5-degree'}) == 'sea_surface_temperature'
    assert bt.thumbnail_var({'id': 'ecmwf-ifs-subs-forecast-46-day-6-hourly-1-5-degree'}) == 'wind_v_10m'
    assert bt.thumbnail_var({'id': 'noaa-rrfs-ens-forecast-virtual'}) == 'relative_humidity_2m'
    assert bt.thumbnail_var({'id': 'noaa-rrfs-forecast-18-hour-virtual'}) == 'wind_gust_surface'
    assert bt.thumbnail_var({'id': 'ecmwf-ifs-ens-forecast-15-day-0-25-degree'}) == 'wind_u_100m'
    assert bt.thumbnail_var({'id': 'nasa-imerg-analysis-late'}) == 'precipitation_surface'
    assert bt.thumbnail_var({'id': 'era5', 'thumbnail_var': 'total_column_water_vapour'}) == 'total_column_water_vapour'
    assert bt.thumbnail_var({'id': 'metaflux'}) is None


def test_projected_grid_drawn_on_y_x(tmp_path: Path) -> None:
    data = np.random.default_rng(0).random((2, 30, 40))
    ds = xr.Dataset(
        {'t2m': (('time', 'y', 'x'), data)}, coords={'y': np.arange(30)[::-1] * 3e3, 'x': np.arange(40) * 3e3}
    )
    da = bt.slice2d(bt.candidates(ds, None)[0])
    assert da.dims == ('y', 'x') and np.all(np.diff(da.y) > 0)
    bt.render(da, 'viridis', tmp_path / 'p.webp')


def test_rain_limits_ignore_dry_cells(tmp_path: Path) -> None:
    ds = cube(np.linspace(-80, -60, 40), np.linspace(30, 45, 30))
    da = bt.slice2d(ds['t2m'] * 0)
    da[0, :12] = 5.0  # 1% of the map is wet, so the 98th percentile of all cells is 0
    assert bt.render(da, 'cmo.rain', tmp_path / 'r.webp') == (0.0, 5.0)


def test_dry_precip_is_transparent(tmp_path: Path) -> None:
    from PIL import Image

    ds = cube(np.linspace(-80, -60, 40), np.linspace(30, 45, 30))
    ds['t2m'][..., :, :20] = 0.0  # west half dry
    out = tmp_path / 'rain.webp'
    bt.render(bt.slice2d(ds['t2m']), 'cmo.rain', out)
    alpha = np.asarray(Image.open(out).convert('RGBA'))[..., 3]
    assert (alpha[:, : alpha.shape[1] // 3] == 0).all()
    assert (alpha[:, -alpha.shape[1] // 3 :] > 0).mean() > 0.9
