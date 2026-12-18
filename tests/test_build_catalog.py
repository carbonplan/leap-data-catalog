"""Offline checks for scripts/build_catalog.py: structure plus JSON-schema validation against vendored schemas."""

from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

import build_catalog as bc
import jsonschema
import pytest
import rustac
import upload_catalog as uc
from referencing import Registry, Resource

SCHEMAS = Path(__file__).parent / 'schemas'
MANIFEST: dict[str, str] = json.loads((SCHEMAS / 'manifest.json').read_text())
CUBE_SCHEMA = 'https://stac-extensions.github.io/datacube/v2.2.0/schema.json'
ITEM_SCHEMA = 'https://schemas.stacspec.org/v1.1.0/item-spec/json-schema/item.json'
# STAC common-metadata fields and extension prefixes allowed in item properties.
STANDARD_PROPS = {
    'datetime',
    'start_datetime',
    'end_datetime',
    'title',
    'description',
    'keywords',
    'license',
    'providers',
}
# SPDX ids in use; add new ones here after checking https://spdx.org/licenses/.
LICENSES = {
    'Apache-2.0',
    'CC-BY-4.0',
    'CC-BY-NC-4.0',
    'CC-BY-NC-ND-4.0',
    'CC0-1.0',
    'other',
}
# Trimmed dynamical.org Collections: s3 native, s3 virtual, R2 https-only with license 'other'.
DYNAMICAL: list[dict] = json.loads((Path(__file__).parent / 'fixtures' / 'dynamical_collections.json').read_text())
NOW = '2026-11-23T00:00:00Z'


def retrieve(uri: str) -> Resource:
    return Resource.from_contents(json.loads((SCHEMAS / MANIFEST[uri]).read_text()))


REGISTRY = Registry(retrieve=retrieve)


@pytest.fixture(scope='module')
def items() -> list[dict]:
    return bc.load_items(collections=DYNAMICAL, now=NOW)


def validate(item: dict) -> None:
    for uri in [ITEM_SCHEMA, *item['stac_extensions']]:
        schema = retrieve(uri).contents
        cls = jsonschema.validators.validator_for(schema)
        cls(schema, registry=REGISTRY).validate(item)


def test_items_validate(items: list[dict]) -> None:
    for item in items:
        validate(item)


def test_invalid_item_fails_schema(items: list[dict]) -> None:
    bad = json.loads(json.dumps(items[0]))
    bad['properties']['providers'] = ['LEAP']  # providers must be objects
    with pytest.raises(jsonschema.ValidationError):
        validate(bad)


def test_ids_unique_and_slugs(items: list[dict]) -> None:
    ids = [i['id'] for i in items]
    assert len(ids) == len(set(ids))
    assert all(re.fullmatch(r'[a-z0-9]+(-[a-z0-9]+)*', i) for i in ids)


def test_custom_props_prefixed(items: list[dict]) -> None:
    for item in items:
        extra = set(item['properties']) - STANDARD_PROPS
        assert all(k.startswith('leap:') for k in extra), (item['id'], extra)
        for a in item['assets'].values():
            assert all(k in {'href', 'type', 'roles', 'title', 'alternate'} or k.startswith('leap:') for k in a)


def test_cubes_validate(items: list[dict]) -> None:
    schema = retrieve(CUBE_SCHEMA).contents
    fields = {'$ref': f'{CUBE_SCHEMA}#/definitions/fields'}
    check = jsonschema.validators.validator_for(schema)(fields, registry=REGISTRY)
    for item in items:
        cube = json.loads(item['properties'].get('leap:cube', '{}'))
        if item['properties']['leap:source'] != 'dynamical':
            assert set(cube) == set(item['assets']), item['id']  # run scripts/enrich_datasets.py for a new store
        for c in cube.values():
            check.validate(c)
            assert c['cube:variables']
            dims = {d for v in c['cube:variables'].values() for d in v['dimensions']}
            assert dims <= set(c['cube:dimensions']), item['id']


def test_bad_cube_fails_schema() -> None:
    fields = {'$ref': f'{CUBE_SCHEMA}#/definitions/fields'}
    bad = {'cube:dimensions': {'lat': {'type': 'spatial', 'axis': 'y'}}}  # no extent
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.Draft7Validator(fields, registry=REGISTRY).validate(bad)


def test_metadata_fills_gaps_and_yaml_wins() -> None:
    entry = {'id': 'x', 'stores': [{'key': 'a'}, {'key': 'b'}, {'key': 'new'}], 'spatial_resolution': '25 km'}
    cube = {'cube:dimensions': {}, 'cube:variables': {}}
    metadata = {
        'x/a': cube | {'start': '2000', 'end': '2005', 'bbox': [0, 0, 5, 5], 'time_resolution': 'daily'},
        'x/b': cube
        | {
            'start': '1990',
            'end': '2001',
            'bbox': [-5, 1, 2, 9],
            'time_resolution': 'monthly',
            'spatial_resolution': '1°',
        },
    }
    out = bc.with_metadata(entry, metadata)
    assert (out['start'], out['end'], out['bbox']) == ('1990', '2005', [-5, 0, 5, 9])
    assert out['time_resolution'] == 'daily, monthly' and out['spatial_resolution'] == '25 km'
    assert set(out['cube']) == {'a', 'b'}


def test_featured_ranks_both_sources() -> None:
    ranked = bc.load_items(collections=DYNAMICAL, now=NOW, featured=['noaa-gfs-analysis', 'era5'])
    ranks = {i['id']: i['properties']['leap:featured'] for i in ranked if 'leap:featured' in i['properties']}
    assert ranks == {'noaa-gfs-analysis': 1, 'era5': 2}


def test_references_and_maintainers(items: list[dict]) -> None:
    casm = next(i for i in items if i['id'] == 'casm')
    assert next(ln['title'] for ln in casm['links'] if ln['rel'] == 'cite-as') == 'CASM data (Zenodo)'
    assert {'name': 'Mitra Cattry', 'github': 'mitraA90'} in casm['properties']['leap:maintainers']
    for item in items:
        if item['properties']['leap:source'] != 'dynamical':
            assert any(ln['rel'] in ('cite-as', 'about') for ln in item['links']), item['id']


def test_variable_labels() -> None:
    cube = {'a': {'cube:variables': {'t': {'dimensions': [], 'unit': 'm s**-1'}, 'u': {'dimensions': []}}}}
    out = bc.relabel({'id': 'x', 'labels': {'u': 'Wind'}, 'units': {'u': 'K'}}, cube)['a']['cube:variables']
    assert out == {'t': {'dimensions': [], 'unit': 'm s-1'}, 'u': {'dimensions': [], 'long_name': 'Wind', 'unit': 'K'}}
    assert cube['a']['cube:variables']['t']['unit'] == 'm s**-1'
    with pytest.raises(ValueError, match='unknown variables'):
        bc.relabel({'id': 'x', 'labels': {'typo': ''}}, cube)


def test_viewer_flag_copied(items: list[dict]) -> None:
    assert any(a.get('leap:viewer') is True for i in items for a in i['assets'].values())


def test_web_and_timeseries_assets(items: list[dict]) -> None:
    ostia = next(i for i in items if i['id'] == 'ostia')['assets']
    web, ts = ostia['data'], ostia['data-timeseries']
    assert web['roles'] == ['data', 'visual'] and web['leap:pyramid'] and web['leap:group'] == '0'
    assert (
        ts['roles'] == ['data'] and ts['leap:timeseries'] and ts['href'].endswith('/arco/ostia-timeseries-v2.icechunk')
    )
    assert not any('leap:source' in a for i in items for a in i['assets'].values())


def test_zarr_format_required(items: list[dict]) -> None:
    by_id = {i['id']: i for i in items}
    assert by_id['caravan']['assets']['data']['leap:zarr_format'] == 3
    assert by_id['era5']['assets']['model-levels']['leap:zarr_format'] == 2
    with pytest.raises(ValueError, match='zarr_format'):
        bc.asset({'href': 's3://b/a.zarr', 'format': 'zarr'})


def test_license_and_providers(items: list[dict]) -> None:
    for item in items:
        p = item['properties']
        assert p['license'] in LICENSES, (item['id'], p['license'])
        assert p['providers'] and all(isinstance(x, dict) and x['name'] for x in p['providers'])


def test_leap_text_lengths(items: list[dict]) -> None:
    """Our copy rules: card-sized title and summary, a one-paragraph description."""
    for item in items:
        p = item['properties']
        if p['leap:source'] == 'dynamical':
            continue
        assert len(p['title']) <= 50, item['id']
        assert len(p['leap:summary']) <= 120, item['id']
        assert 60 <= len(p['description'].split()) <= 110, item['id']


def test_assets_have_https_and_native_href(items: list[dict]) -> None:
    for item in items:
        for a in item['assets'].values():
            assert a['href'].startswith('https://'), a
            native = next(iter(a.get('alternate', {}).values()), {}).get('href', a['href'])
            assert native.startswith(('s3://', 'gs://', 'https://'))


@pytest.mark.parametrize(
    ('href', 'expected'),
    [
        ('s3://leap-pangeo-pipeline/GPCP-daily', 'https://nyu1.osn.mghpcc.org/leap-pangeo-pipeline/GPCP-daily'),
        ('s3://carbonplan-data-viewer/a.zarr', 'https://carbonplan-data-viewer.s3.us-west-2.amazonaws.com/a.zarr'),
        (
            's3://us-west-2.opendata.source.coop/x/store.icechunk',
            'https://s3.us-west-2.amazonaws.com/us-west-2.opendata.source.coop/x/store.icechunk',
        ),
        ('gs://cmip6/GFDL_CM2_6/control/surface', 'https://storage.googleapis.com/cmip6/GFDL_CM2_6/control/surface'),
        ('https://example.org/a.zarr', 'https://example.org/a.zarr'),
    ],
)
def test_https_href(href: str, expected: str) -> None:
    assert bc.https_href(href) == expected


def test_leap_host_added() -> None:
    entry = {'providers': [{'name': 'Zenodo'}], 'stores': [{'href': 's3://leap-pangeo-pipeline/x'}]}
    assert bc.providers(entry)[-1] == bc.LEAP_HOST
    entry['providers'] = [{'name': 'LEAP'}]
    assert bc.providers(entry) == [{'name': 'LEAP', 'roles': ['host'], 'url': bc.LEAP_HOST['url']}]
    entry['stores'] = [{'href': 'gs://cmip6/x'}]
    assert bc.providers(entry) == [{'name': 'LEAP'}]


def test_temporal(items: list[dict]) -> None:
    for item in items:
        p = item['properties']
        if p['datetime'] is None:
            assert p['start_datetime'] <= p['end_datetime'], item['id']
        else:
            assert p['leap:temporal_unknown'] is True


def test_parquet_roundtrip(items: list[dict], tmp_path: Path) -> None:
    out = tmp_path / 'catalog.parquet'
    asyncio.run(bc.write(items, out))
    hits = rustac.search_sync(str(out), ids=['ostia'])
    assert [h['id'] for h in hits] == ['ostia']
    assert hits[0]['assets']['data']['alternate']['s3']['href'].startswith('s3://')


def test_footprint_densified_and_closed() -> None:
    ring = bc.footprint(-180, -90, 180, 90)
    assert ring[0] == ring[-1] == [-180, -90]
    assert len(ring) == 2 * (36 + 18) + 1
    assert {tuple(p) for p in ring} >= {(-180, -90), (180, -90), (180, 90), (-180, 90)}
    assert bc.footprint(0, 0, 1, 1) == [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]


def test_dynamical_items(items: list[dict]) -> None:
    by_id = {i['id']: i for i in items}
    gfs = by_id['noaa-gfs-analysis']
    assert gfs['properties']['leap:source'] == 'dynamical'
    assert gfs['properties']['leap:model_name'] == 'NOAA GFS'
    assert gfs['properties']['leap:attribution'].startswith('NOAA NWS NCEP GFS data')
    cube = json.loads(gfs['properties']['leap:cube'])['data-timeseries']
    assert cube['cube:variables']['temperature_2m'] == {
        'dimensions': ['time', 'latitude', 'longitude'],
        'type': 'data',
        'unit': 'degree_Celsius',
        'long_name': '2 metre temperature',
    }
    assert gfs['properties']['end_datetime'] == NOW and gfs['properties']['leap:ongoing'] is True
    assert 'leap:ongoing' not in by_id['ostia']['properties']
    assert not {link['rel'] for link in gfs['links']} & bc.DYNAMICAL_TREE_RELS
    # The virtual copy merged in: it draws the map, the native store serves time series.
    assert 'noaa-gfs-analysis-virtual' not in by_id
    data, ts = gfs['assets']['data'], gfs['assets']['data-timeseries']
    assert data['leap:virtual'] and data['leap:viewer'] and data['leap:containers'] == ['s3://noaa-gfs-bdp-pds/']
    assert ts['href'] == 'https://dynamical-noaa-gfs.s3.us-west-2.amazonaws.com/noaa-gfs-analysis/v0.1.0.icechunk'
    assert ts['alternate']['s3']['href'] == 's3://dynamical-noaa-gfs/noaa-gfs-analysis/v0.1.0.icechunk'
    assert ts['leap:timeseries'] and ts['leap:virtual'] is False and 'leap:containers' not in ts
    assert (data['leap:dynamical_id'], ts['leap:dynamical_id']) == ('noaa-gfs-analysis-virtual', 'noaa-gfs-analysis')
    assert not [
        i['id']
        for i in items
        for a in i['assets'].values()
        if i['properties']['leap:source'] != 'dynamical' and 'leap:dynamical_id' in a
    ]
    assert set(json.loads(gfs['properties']['leap:cube'])) == {'data', 'data-timeseries'}
    assert by_id['nex-gddp-cmip6-virtual']['assets']['ssp245']['leap:containers'] == ['s3://nex-gddp-cmip6/']
    wn = by_id['google-weathernext2-forecast-operational-virtual']
    assert wn['assets']['data']['href'].startswith('https://google-weathernext2.r2.dynamical.org/')
    assert 'alternate' not in wn['assets']['data']
    assert wn['properties']['license'] == 'other' and wn['properties']['leap:license_text']
    assert by_id['ostia']['properties']['leap:source'] == 'leap'


def test_closed_interval_is_not_ongoing() -> None:
    c = json.loads(json.dumps(DYNAMICAL[0]))
    c['extent']['temporal']['interval'][0][1] = '2025-01-01T00:00:00Z'
    assert 'ongoing' not in bc.dynamical_entry(c, NOW)


def test_bad_input_fails_the_build(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(ValueError, match='antimeridian'):
        bc.footprint(170, -10, -170, 10)
    no_license_link = dict(DYNAMICAL[0], license='other', links=[])
    with pytest.raises(ValueError, match='license'):
        bc.dynamical_entry(no_license_link, NOW)
    with pytest.raises(ValueError, match='unknown domain or kind'):
        bc.keywords({'id': 'x', 'domain': ['space']})
    monkeypatch.setattr(bc, 'fetch_json', lambda url: {'links': []})
    with pytest.raises(ValueError, match='no child collections'):
        bc.dynamical_collections()
    monkeypatch.setattr(bc, 'fetch_json', lambda url: {'links': [{'rel': 'child', 'href': 'c'}], 'id': 'renamed'})
    with pytest.raises(ValueError, match='DYNAMICAL_VIEWER ids'):
        bc.dynamical_collections()


def test_new_version_moves_the_store() -> None:
    bumped = json.loads(json.dumps(DYNAMICAL).replace('noaa-gfs-analysis/v0.1.0', 'noaa-gfs-analysis/v0.2.0'))
    [gfs] = [i for i in bc.load_items(collections=bumped, now=NOW) if i['id'] == 'noaa-gfs-analysis']
    assert gfs['assets']['data-timeseries']['href'].endswith('/noaa-gfs-analysis/v0.2.0.icechunk')


def test_drift_lists_hand_edits() -> None:
    gone = 'noaa-gfs-forecast-virtual'
    cs = [{'id': i} for i in (bc.DYNAMICAL_VIEWER - {gone}) | bc.DYNAMICAL_NO_MAP]
    items = bc.load_items(collections=DYNAMICAL[:1], now=NOW, featured=['ostia', 'nope'])  # unknown id is skipped
    [bare] = [i for i in items if i['properties']['leap:source'] == 'dynamical']
    assert bc.drift([*cs, {'id': 'new-virtual'}], items, ['ostia', 'nope']) == [
        f'`{gone}` is gone upstream: remove it from `DYNAMICAL_VIEWER`',
        '`nope` is not in the catalog: remove it from `featured.yaml`',
        '`new-virtual` is new: add it to `DYNAMICAL_VIEWER` or `DYNAMICAL_NO_MAP`',
        f'`{bare["id"]}` has no thumbnail: run `build_thumbnails.py --only {bare["id"]}`',
    ]
    bare['assets']['thumbnail'] = {}
    assert bc.drift([*cs, {'id': gone}], items, ['ostia']) == []


def test_few_missing_viewer_ids_do_not_stop_the_build(monkeypatch: pytest.MonkeyPatch) -> None:
    kept = sorted(bc.DYNAMICAL_VIEWER)[bc.MAX_MISSING :]
    links = [{'rel': 'child', 'href': i} for i in kept]
    monkeypatch.setattr(bc, 'fetch_json', lambda url: {'links': links} if url == bc.DYNAMICAL else {'id': url})
    assert len(bc.dynamical_collections()) == len(kept)
    links.pop()
    with pytest.raises(ValueError, match='DYNAMICAL_VIEWER ids'):
        bc.dynamical_collections()


def test_leap_id_wins_over_dynamical() -> None:
    clash = dict(DYNAMICAL[0], id='ostia')
    items = bc.load_items(collections=[clash], now=NOW)
    assert [i['properties']['leap:source'] for i in items if i['id'] == 'ostia'] == ['leap']


def test_upload_scrubs_keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv('AWS_ACCESS_KEY_ID', 'AKIDEXAMPLE')
    monkeypatch.setenv('AWS_SECRET_ACCESS_KEY', 's3cr3t')
    assert uc.scrub('<AWSAccessKeyId>AKIDEXAMPLE</AWSAccessKeyId> s3cr3t') == '<AWSAccessKeyId>***</AWSAccessKeyId> ***'


def test_upload_refuses_non_parquet(tmp_path: Path) -> None:
    bad = tmp_path / 'catalog.parquet'
    bad.write_text('not parquet')
    with pytest.raises(SystemExit, match='not a parquet file'):
        uc.main(bad)
    assert uc.is_parquet(b'PAR1' + b'x' * 8 + b'PAR1')


THUMB = {'variable': '2m_temperature', 'cmap': 'cmo.thermal', 'rescale': [245.0, 305.0]}


def test_thumbnail_assets_and_render() -> None:
    first = bc.load_items(collections=DYNAMICAL, now=NOW)[0]['id']
    items = bc.load_items(collections=DYNAMICAL, now=NOW, thumbnails={first: THUMB})
    [hit] = [i for i in items if 'thumbnail' in i['assets']]
    assert hit['id'] == first
    assert hit['assets']['thumbnail']['href'].endswith(f'/{first}.webp')
    assert hit['assets']['thumbnail-dark']['href'].endswith(f'/{first}-dark.webp')
    r = hit['properties']['renders']['thumbnail']
    assert r['colormap_name'] == 'thermal' and r['variable'] == '2m_temperature' and r['rescale'] == [[245.0, 305.0]]
    assert r['assets'][0] in hit['assets']
    assert bc.RENDER_EXTENSION in hit['stac_extensions']
    validate(hit)
    others = [i for i in items if i['id'] != first]
    assert not any('renders' in i['properties'] or bc.RENDER_EXTENSION in i['stac_extensions'] for i in others)


@pytest.mark.parametrize(
    ('mpl', 'render'),
    [('cmo.thermal', 'thermal'), ('cmo.rain_r', 'rain_r'), ('RdYlBu_r', 'rdylbu_r'), ('viridis', 'viridis')],
)
def test_cmap_names_roundtrip(mpl: str, render: str) -> None:
    assert bc.render_cmap(mpl) == render
    assert bc.matplotlib_cmap(render, ['RdYlBu_r', 'viridis', 'Greys_r']) == mpl


def test_merge_needs_a_map_and_one_copy() -> None:
    def entry(i: str, viewer: bool = False) -> dict:
        return {'id': i, 'source': 'dynamical', 'start': 'a', 'end': 'b', 'stores': [{'key': 'data', 'viewer': viewer}]}

    unmapped = bc.merge_virtual_copies([entry('x'), entry('x-virtual')])
    assert [e['id'] for e in unmapped] == ['x', 'x-virtual']
    with pytest.raises(ValueError, match='two virtual copies'):
        bc.merge_virtual_copies([entry('x'), entry('x-virtual', True), entry('x-1-degree-virtual', True)])
