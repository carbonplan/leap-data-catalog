import type { Cube } from '@/types/types'

const isTime = (type: string) => type === 'temporal'

const bound = (value: string | number | null, type: string): string => {
  if (value === null) return isTime(type) ? 'present' : ''
  if (typeof value === 'number') return String(Number(value.toPrecision(7)))
  return value.replace(/T00:00:00Z$/, '').replace(/(T\d\d:\d\d):\d\dZ$/, '$1')
}

// Forecast lead times are stored in seconds; hours are what people look for.
const inHours = (value: string) => String(+(Number(value) / 3600).toFixed(2))

interface DimensionRow {
  name: string
  size: string
  from: string
  to: string
  unit: string
}

export const dimensionRows = (cube: Cube): DimensionRow[] =>
  Object.entries(cube['cube:dimensions']).map(([name, d]) => {
    const [from, to] = d.extent ?? [
      d.values?.[0] ?? null,
      d.values?.at(-1) ?? null,
    ]
    const row = {
      name,
      // An open-ended time axis has no fixed size: it grows as data arrive.
      size:
        d.size?.toLocaleString('en') ??
        (isTime(d.type) && to === null ? 'growing' : ''),
      from: bound(from, d.type),
      to: bound(to, d.type),
      // A time unit such as "seconds since 1970" describes the encoding, not the dates shown.
      unit: isTime(d.type) ? '' : (d.unit ?? ''),
    }
    if (row.unit !== 'seconds' || !row.from || !row.to) return row
    return {
      ...row,
      from: inHours(row.from),
      to: inHours(row.to),
      unit: 'hours',
    }
  })

/** Like the Dimensions line of xarray's repr. */
export const shapeLine = (cube?: Cube) =>
  cube &&
  dimensionRows(cube)
    .map((d) => (d.size ? `${d.name}: ${d.size}` : d.name))
    .join(' · ')

interface VariableRow {
  name: string
  label: string
  comment: string
  unit: string
  dimensions: string[]
}

export const variableRows = (cube: Cube, query = ''): VariableRow[] => {
  const q = query.trim().toLowerCase()
  return Object.entries(cube['cube:variables'])
    .map(([name, v]) => ({
      name,
      label: v.long_name ?? '',
      comment: v.comment && v.comment !== 'none' ? v.comment : '',
      unit: v.unit ?? '',
      dimensions: v.dimensions,
    }))
    .filter((v) =>
      `${v.name} ${v.label} ${v.comment}`.toLowerCase().includes(q),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
}

/** The dimensions most variables have, so that only the others name theirs. */
export const sharedDimensions = (cube: Cube) => {
  const all = Object.values(cube['cube:variables']).map((v) => v.dimensions)
  const count = (dims: string[]) =>
    all.filter((d) => d.join() === dims.join()).length
  return all.find((dims) => count(dims) > all.length / 2)
}

/** How a variable's dimensions differ from the shared ones; empty when they do not. */
export const dimensionNote = (dims: string[], shared: string[] = []) => {
  if (dims.join() === shared.join()) return ''
  const extra = dims.filter((d) => !shared.includes(d))
  return shared.length > 0 &&
    shared.every((d) => dims.includes(d)) &&
    extra.length
    ? `+ ${extra.join(', ')}`
    : `(${dims.join(', ')})`
}
