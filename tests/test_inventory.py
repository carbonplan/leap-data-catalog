"""Offline checks for the pure parts of scripts/inventory.py."""

from inventory import chunk_mb, host_group, is_leap, status


def row(**kw) -> dict:
    return {'host': 'OSN pipeline', 'virtual': False, 'fmt': 'icechunk v2', 'chunk_mb_min': 2, 'chunk_mb_max': 20} | kw


def test_host_group() -> None:
    assert host_group('s3://leap-pangeo-pipeline/x') == 'OSN pipeline'
    assert host_group('gs://cmip6/x') == 'GCS'
    assert host_group('s3://nasa-waterinsight/x') == 'AWS'


def test_is_leap() -> None:
    assert is_leap('s3://leap-pangeo-pipeline/x')
    assert is_leap('gs://leap-persistent/x')
    assert not is_leap('gs://cmip6/x')
    assert not is_leap('s3://nasa-waterinsight/x')


def test_chunk_mb() -> None:
    assert chunk_mb([100, 100, 100], 4) == 4.0


def test_status() -> None:
    assert status(row())[0] == 'keep'
    assert status(row(host='GCS'))[0] == 'transfer'
    assert status(row(virtual=True))[0] == 'leave'
    assert status(row(fmt='zarr v2'))[0] == 'rewrite'
    assert status(row(chunk_mb_max=500))[0] == 'rechunk'
    assert status(row(chunk_mb_min=0.1, chunk_mb_max=0.5))[0] == 'rechunk'
    assert status(row(chunk_mb_min=None, chunk_mb_max=None))[0] == 'keep'
