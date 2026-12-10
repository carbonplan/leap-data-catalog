# /// script
# requires-python = ">=3.11"
# dependencies = ["xarray", "zarr>=3", "icechunk>=2", "obstore", "pandas", "cftime", "pyyaml", "rustac"]
# ///
"""Storage inventory of every LEAP store: location, format, size and chunking, as JSON and an HTML table.

Metadata reads and object listings only; never reads data.

Usage:
    uv run scripts/inventory.py [--only ID ...] [--html-only] [--out-dir DIR]
"""

from __future__ import annotations

import argparse
import json
import math
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

import yaml
from build_catalog import DATASETS, ROOT

MB = 1e6
BIG_CHUNK_MB = 100  # above this a single chunk read is slow for time series and for the browser
SMALL_CHUNK_MB = 1  # below this there are too many objects per read
VIEWER_CHUNK_MB = 0.5  # the web viewer's limit (PLAN.md, PR 3)
NO_LIST = {'gcp-public-data-arco-era5'}  # PB-scale and not ours
HOSTS = {
    'leap-pangeo-pipeline': 'OSN pipeline',
    'leap-pangeo-manual': 'OSN manual',
    'us-west-2.opendata.source.coop': 'Source Coop',
}


def is_leap(href: str) -> bool:
    """LEAP-owned bucket (OSN leap-pangeo-*, GCS leap-*); external buckets are out of scope."""
    return urlsplit(href).netloc.startswith('leap-')


def host_group(href: str) -> str:
    scheme, bucket = urlsplit(href).scheme, urlsplit(href).netloc
    return HOSTS.get(bucket, {'gs': 'GCS', 's3': 'AWS'}.get(scheme, 'Other'))


def chunk_mb(chunks: list[int], itemsize: int) -> float:
    return math.prod(chunks) * itemsize / MB


def status(row: dict) -> tuple[str, str]:
    """Suggested next step and why; a hint for the reader, not a decision."""
    if not row['host'].startswith('OSN'):
        return 'transfer', 'LEAP bucket off OSN'
    if row['virtual']:
        return 'leave', 'virtual refs to the originals'
    if row['fmt'] in ('zarr v2', 'icechunk v1'):
        return 'rewrite', f'{row["fmt"]} to icechunk 2'
    lo, hi = row.get('chunk_mb_min'), row.get('chunk_mb_max')
    if hi is not None and hi > BIG_CHUNK_MB:
        return 'rechunk', f'objects up to {hi:.0f} MB'
    if lo is not None and hi < SMALL_CHUNK_MB:
        return 'rechunk', f'objects under {SMALL_CHUNK_MB} MB'
    return 'keep', ''


def list_prefix(href: str) -> tuple[int | None, int | None]:
    """Bytes and object count under a store prefix, from an anonymous listing."""
    import obstore
    from enrich_datasets import s3_location
    from obstore.store import GCSStore, S3Store

    parts = urlsplit(href)
    if parts.netloc in NO_LIST:
        return None, None
    if parts.scheme == 'gs':
        store = GCSStore(parts.netloc, prefix=parts.path.strip('/'), skip_signature=True)
    else:
        bucket, prefix, where = s3_location(href)
        store = S3Store(bucket, prefix=prefix, skip_signature=True, virtual_hosted_style_request=False, **where)
    size = count = 0
    for batch in obstore.list(store, chunk_size=1000):
        size += sum(o['size'] for o in batch)
        count += len(batch)
    return size, count


def describe(store: dict) -> dict:
    """Format and per-variable chunking of one store."""
    import icechunk
    from enrich_datasets import open_store, s3_location

    ds = open_store(store)
    variables = []
    for name, v in ds.data_vars.items():
        enc = v.encoding
        chunks = list(enc.get('chunks') or v.shape)
        shards = enc.get('shards')
        variables.append(
            {
                'name': name,
                'dims': dict(zip(v.dims, v.shape)),
                'chunks': chunks,
                'shards': list(shards) if shards else None,
                'bytes': v.size * v.dtype.itemsize,
                # size of one stored object: the shard when sharded, else the chunk
                'chunk_mb': chunk_mb(list(shards or chunks), v.dtype.itemsize),
                'inner_mb': chunk_mb(chunks, v.dtype.itemsize),
            }
        )
        is_v3 = 'serializer' in enc or shards is not None
    if store['format'] == 'icechunk':
        bucket, prefix, where = s3_location(store['href'])
        storage = icechunk.s3_storage(
            bucket=bucket,
            prefix=prefix,
            region=where['region'],
            endpoint_url=where.get('endpoint'),
            force_path_style=True,
            anonymous=True,
        )
        fmt = f'icechunk {str(icechunk.Repository.open(storage).spec_version).split(".")[-1]}'
    else:
        fmt = 'zarr v3' if is_v3 else 'zarr v2'
    big = max(variables, key=lambda v: v['bytes'])
    return {
        'fmt': fmt,
        'raw': sum(v['bytes'] for v in variables),
        'nvars': len(variables),
        'grid': big['dims'],
        'chunks': big['chunks'],
        'shards': big['shards'],
        'chunk_mb_min': min(v['chunk_mb'] for v in variables),
        'chunk_mb_max': max(v['chunk_mb'] for v in variables),
        'chunk_mb_big': big['chunk_mb'],
        'inner_mb_big': big['inner_mb'],
    }


def collect(entry: dict, store: dict, listed: dict[str, tuple]) -> dict:
    href = store['href'].rstrip('/')
    row = {
        'id': entry['id'],
        'key': store['key'],
        'title': entry['title'],
        'store': store.get('name', ''),
        'href': href,
        'host': host_group(href),
        'group': store.get('group'),
        'virtual': bool(store.get('virtual')),
        'viewer': bool(store.get('viewer')),
        'fmt': store['format'],
        'disk': None,
        'objs': None,
        'error': '',
    }
    try:
        row |= describe(store)
    except Exception as e:  # one bad store must not stop the inventory
        row['error'] = f'{type(e).__name__}: {e}'[:200]
    row['disk'], row['objs'] = listed.get(href, (None, None))
    row['status'], row['why'] = status(row)
    return row


def run(entries: list[dict]) -> list[dict]:
    jobs = [(e, s) for e in entries for s in e.get('stores', []) if is_leap(s['href'])]
    hrefs = sorted({s['href'].rstrip('/') for _, s in jobs})

    def safe_list(href: str) -> tuple:
        try:
            return list_prefix(href)
        except Exception as e:
            print(f'list failed {href}: {type(e).__name__}')
            return None, None

    with ThreadPoolExecutor(8) as pool:
        listed = dict(zip(hrefs, pool.map(safe_list, hrefs)))
        return list(pool.map(lambda job: collect(*job, listed), jobs))


def html(rows: list[dict]) -> str:
    template = (Path(__file__).parent / 'inventory_template.html').read_text()
    return template.replace('__ROWS__', json.dumps(rows, default=str)).replace('__DATE__', date.today().isoformat())


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--only', nargs='+', help='dataset ids')
    p.add_argument('--html-only', action='store_true', help='rebuild the HTML from the saved JSON')
    p.add_argument('--out-dir', type=Path, default=ROOT)
    args = p.parse_args()
    out_json, out_html = args.out_dir / 'inventory.json', args.out_dir / 'inventory.html'
    if args.html_only:
        rows = json.loads(out_json.read_text())
    else:
        entries = yaml.safe_load(DATASETS.read_text())
        if args.only:
            entries = [e for e in entries if e['id'] in args.only]
        rows = run(entries)
        out_json.write_text(json.dumps(rows, indent=1, default=str))
    out_html.write_text(html(rows))
    for r in rows:
        print(f'{r["id"]}/{r["key"]}: {r["fmt"]} {r["status"]} {r["error"]}')
    print(f'wrote {out_json} and {out_html}')


if __name__ == '__main__':
    main()
