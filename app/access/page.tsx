import { SITE } from '@/utils/json-ld'
import { Metadata } from 'next'
import { AccessPage } from './access-page'

const description =
  'Search the LEAP catalog from Python with rustac or DuckDB, and load results into pandas.'

export const metadata: Metadata = {
  title: 'Programmatic access',
  description,
  alternates: { canonical: `${SITE}/access` },
}

export default function Page() {
  return <AccessPage />
}
