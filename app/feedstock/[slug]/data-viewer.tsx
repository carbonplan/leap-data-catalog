/** @jsxImportSource theme-ui */
'use client'
import { Feedstock } from '@/types/types'
import dynamic from 'next/dynamic'

const ZarrMapViewer = dynamic(
  () => import('./zarr-map-viewer').then((m) => m.ZarrMapViewer),
  { ssr: false, loading: () => <p sx={{ m: 0, fontSize: 1 }}>loading...</p> },
)

interface DataViewerProps {
  url: string
  virtual?: boolean
  bbox: Feedstock['bbox']
}

export const DataViewer = ({ url, virtual, bbox }: DataViewerProps) => (
  <ZarrMapViewer url={url} virtual={virtual} bbox={bbox} />
)
