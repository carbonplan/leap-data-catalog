import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inlineParts } from '../utils/inline.ts'

test('splits code, bold and https links out of text', () => {
  assert.deepEqual(
    inlineParts('**Stop.** Use `init_time` or [the other](https://x.org/a).'),
    [
      { kind: 'bold', text: 'Stop.' },
      { kind: 'text', text: ' Use ' },
      { kind: 'code', text: 'init_time' },
      { kind: 'text', text: ' or ' },
      { kind: 'link', text: 'the other', url: 'https://x.org/a' },
      { kind: 'text', text: '.' },
    ],
  )
})

test('leaves plain text and non-http links alone', () => {
  assert.deepEqual(inlineParts('a [b](javascript:x) c'), [
    { kind: 'text', text: 'a [b](javascript:x) c' },
  ])
  assert.deepEqual(inlineParts(''), [])
})
