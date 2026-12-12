import assert from 'node:assert/strict'
import { test } from 'node:test'
import { framesAhead, latestOnly } from '../utils/frames.ts'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('latestOnly skips targets that were replaced while busy', async () => {
  const shown = []
  const show = latestOnly(
    () => wait(5),
    async (n) => shown.push(n),
  )
  const first = show(1)
  show(2)
  show(3)
  await first
  assert.deepEqual(shown, [1, 3])
})

test('latestOnly moves past a stalled target only when a newer one waits', async () => {
  const shown = []
  const show = latestOnly(
    (n) => wait(n === 1 ? 60 : 1),
    async (n) => shown.push(n),
    10,
  )
  await show(1)
  assert.deepEqual(shown, [1])
  const stalled = show(1)
  await show(2)
  await stalled
  assert.deepEqual(shown, [1, 2])
})

test('latestOnly still works after a failure', async () => {
  const shown = []
  const show = latestOnly(
    async (n) => {
      if (n === 1) throw new Error('failed')
    },
    async (n) => shown.push(n),
  )
  await assert.rejects(show(1))
  await show(2)
  assert.deepEqual(shown, [2])
})

test('framesAhead follows the direction of travel and wraps', () => {
  assert.deepEqual(framesAhead(0, 1, 10, 3), [2, 3, 4])
  assert.deepEqual(framesAhead(5, 4, 10, 3), [3, 2, 1])
  assert.deepEqual(framesAhead(7, 8, 10, 3), [9, 0, 1])
  assert.deepEqual(framesAhead(1, 0, 10, 2), [9, 8])
})

test('framesAhead reads nothing ahead after a jump, or when nothing moved', () => {
  assert.deepEqual(framesAhead(0, 48, 15340, 4), [])
  assert.deepEqual(framesAhead(3, 3, 10, 4), [])
  assert.deepEqual(framesAhead(0, 1, 10, 0), [])
})

test('framesAhead never repeats a frame of a short dimension', () => {
  assert.deepEqual(framesAhead(0, 1, 2, 4), [0])
})
