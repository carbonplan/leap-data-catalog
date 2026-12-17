/** @jsxImportSource theme-ui */
'use client'
import { Cube, Feedstock } from '@/types/types'
import type { MapView } from '@/utils/snippet'
import dynamic from 'next/dynamic'

const ZarrMapViewer = dynamic(
  () => import('./zarr-map-viewer').then((m) => m.ZarrMapViewer),
  {
    ssr: false,
    loading: () => <p sx={{ m: 0, fontSize: 1 }}>Loading map...</p>,
  },
)

interface DataViewerProps {
  url: string
  virtual?: boolean
  group?: string
  bbox: Feedstock['bbox']
  mask?: Feedstock['mask']
  variables?: Cube['cube:variables']
  onView?: (view: MapView) => void
  timeseries?: string
  /** Where the data is from, for the top of a CSV download. */
  about?: string[]
  seriesStore?: { name: string; open: () => void }
}

export const DataViewer = (props: DataViewerProps) => (
  <ZarrMapViewer {...props} />
)
