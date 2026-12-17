import { expect, test } from 'vitest'
import { shopDate, shopDayBounds, shopInstant } from '../src/components/staffScheduleTime'

test('shop date and shift times use the shop timezone across UTC midnight', () => {
  expect(shopDate(new Date('2026-12-17T02:00:00Z'), 'America/Denver')).toBe('2026-12-16')
  expect(shopInstant('2026-12-17', '09:00', 'America/Denver')).toBe('2026-12-17T16:00:00.000Z')
  expect(shopInstant('2026-12-17', '09:00', 'America/New_York')).toBe('2026-12-17T14:00:00.000Z')
})

test('shop days cover DST changes and ambiguous or skipped clock times are rejected', () => {
  expect(shopDayBounds('2026-03-08', 'America/Denver')).toEqual([
    '2026-03-08T07:00:00.000Z', '2026-03-09T06:00:00.000Z',
  ])
  expect(shopDayBounds('2026-11-01', 'America/Denver')).toEqual([
    '2026-11-01T06:00:00.000Z', '2026-11-02T07:00:00.000Z',
  ])
  expect(shopInstant('2026-03-08', '02:30', 'America/Denver')).toBeNull()
  expect(shopInstant('2026-11-01', '01:30', 'America/Denver')).toBeNull()
})
