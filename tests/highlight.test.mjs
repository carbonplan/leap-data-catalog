import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultProps } from 'prism-react-renderer'
import '../utils/highlight.ts'

test('calls are coloured as functions, keywords before a bracket are not', () => {
  const { Prism } = defaultProps
  const kinds = Object.fromEntries(
    Prism.tokenize(
      'ds = xr.open_zarr(store)\nif (a): pass',
      Prism.languages.python,
    )
      .filter((t) => typeof t !== 'string')
      .map((t) => [t.content, t.alias ?? t.type]),
  )
  assert.equal(kinds.open_zarr, 'function')
  assert.equal(kinds.if, 'keyword')
})
