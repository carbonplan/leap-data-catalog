/** @jsxImportSource theme-ui */
'use client'

import { CodeBlock } from '@/components/code-block'
import { CopyButton } from '@/components/copy-button'
import { headingSx, wrapSx } from '@/components/styles'
import { CATALOG_URL as url } from '@/utils/listing'
import { ReactNode } from 'react'

const pSx = { m: 0, fontSize: 2, lineHeight: 1.45, maxWidth: '68ch' }

const Section = ({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) => (
  <section sx={{ display: 'grid', gridTemplateColumns: '100%', gap: '12px' }}>
    <h2 sx={{ ...headingSx, fontSize: '22px' }}>{title}</h2>
    {children}
  </section>
)

export const AccessPage = () => (
  <div
    sx={{
      ...wrapSx,
      display: 'grid',
      gridTemplateColumns: 'minmax(0, 1fr)',
      gap: '40px',
      pt: '32px',
    }}
  >
    <header sx={{ display: 'grid', gap: '12px' }}>
      <h1
        sx={{
          ...headingSx,
          fontSize: 'clamp(28px, 4vw, 42px)',
          lineHeight: 1.08,
        }}
      >
        Search with Python
      </h1>
      <p sx={{ ...pSx, fontSize: 3 }}>
        The whole catalog is one{' '}
        <a href='https://github.com/stac-utils/stac-geoparquet'>
          stac-geoparquet
        </a>{' '}
        file. Search it from Python with{' '}
        <a href='https://github.com/stac-utils/rustac-py'>rustac</a> or query it
        with SQL in DuckDB. No API key or account is needed.
      </p>
      <div
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '4px 16px',
        }}
      >
        <code sx={{ minWidth: 0, fontSize: 1, overflowWrap: 'anywhere' }}>
          {url}
        </code>
        <CopyButton text={url} label='catalog URL' />
      </div>
    </header>

    <Section title='Install'>
      <CodeBlock
        code={`pip install 'rustac[arrow]' duckdb pandas geopandas pyarrow`}
      />
    </Section>

    <Section title='Search by keyword'>
      <p sx={pSx}>
        Filter on <code>keywords</code> with CQL2. Free-text search (
        <code>q=</code>) does not work on a geoparquet file.
      </p>
      <CodeBlock
        code={`import rustac

url = '${url}'
items = rustac.search_sync(url, filter="a_contains(keywords, 'ocean')")
for item in items:
    print(item['id'], item['properties']['title'])
`}
      />
    </Section>

    <Section title='Search by place and time'>
      <p sx={pSx}>
        Datasets whose extent overlaps a bounding box and a date range.
      </p>
      <CodeBlock
        code={`nearby = rustac.search_sync(
    url,
    bbox=[-75, 35, -65, 45],  # west, south, east, north
    datetime='2020-01-01T00:00:00Z/2020-12-31T23:59:59Z',
)
`}
      />
    </Section>

    <Section title='Results as a DataFrame'>
      <CodeBlock
        code={`import geopandas as gpd
import pandas as pd

# Plain pandas: nested fields become columns like 'properties.title'
df = pd.json_normalize(items)

# GeoPandas, with typed columns and footprint geometries
gdf = gpd.GeoDataFrame.from_arrow(rustac.to_arrow(items))
gdf[['id', 'title', 'start_datetime', 'end_datetime']]
`}
      />
    </Section>

    <Section title='Save the results'>
      <CodeBlock
        code={`rustac.write_sync('ocean.parquet', items)  # stac-geoparquet
rustac.write_sync('ocean.json', items)     # GeoJSON FeatureCollection
gdf.drop(columns='geometry').to_csv('ocean.csv', index=False)
`}
      />
    </Section>

    <Section title='Query with SQL in DuckDB'>
      <p sx={pSx}>
        The file is plain parquet, so DuckDB reads it over https. Each STAC
        property is a column.
      </p>
      <CodeBlock
        code={`import duckdb

url = '${url}'
df = duckdb.sql(f"""
    SELECT id, title, start_datetime, end_datetime
    FROM read_parquet('{url}')
    WHERE list_contains(keywords, 'ocean')
      AND end_datetime >= '2020-01-01'
    ORDER BY id
""").df()
`}
      />
    </Section>

    <Section title='Open the data'>
      <p sx={pSx}>
        Each item&apos;s assets point at its Zarr or Icechunk stores. Every
        dataset page has a snippet that opens its data with xarray.
      </p>
    </Section>
  </div>
)
