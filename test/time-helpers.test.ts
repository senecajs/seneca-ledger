/* Copyright © 2026 Seneca Project Contributors, MIT License. */

// Direct unit tests for the internal time / totals helpers. These run on every
// balance and close, but their output fields (when/date/time) are derived from
// Date.now() and so are never asserted by the message suites. Exercising them
// here guards the date math, the leading-zero clock formatting, and the
// debit/credit balance sign rules against regression.

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import Ledger from '..'

const intern = (Ledger as any).intern
const { formatDateToYYYYMMDD, timestamp2timestr, calcTotals } = intern

// A fixed instant: 2025-05-28 19:10:22 UTC.
const T = Date.UTC(2025, 4, 28, 19, 10, 22)

describe('time-helpers', () => {
  test('formatDateToYYYYMMDD-basic', async () => {
    assert.equal(formatDateToYYYYMMDD(T), 20250528)
  })

  test('formatDateToYYYYMMDD-zero-pads-month-and-day', async () => {
    // 2025-01-09 -> 20250109, not 202519.
    assert.equal(formatDateToYYYYMMDD(Date.UTC(2025, 0, 9, 12, 0, 0)), 20250109)
  })

  test('formatDateToYYYYMMDD-rejects-epoch', async () => {
    // year <= 1970 is treated as an invalid / unset timestamp.
    assert.throws(() => formatDateToYYYYMMDD(0), { message: 'invalid-time' })
  })

  test('timestamp2timestr-basic', async () => {
    assert.equal(timestamp2timestr(T), '191022')
  })

  test('timestamp2timestr-keeps-leading-zero', async () => {
    // 09:05:03 must stay '090503' — as a number it would collapse to 90503.
    assert.equal(timestamp2timestr(Date.UTC(2024, 0, 2, 9, 5, 3)), '090503')
  })

  test('timestamp2timestr-midnight', async () => {
    assert.equal(timestamp2timestr(Date.UTC(2024, 0, 2, 0, 0, 0)), '000000')
  })

  test('calcTotals-debit-normal', async () => {
    const out = calcTotals(
      { normal: 'debit' } as any,
      [{ val: 20 }] as any,
      [{ val: 100 }] as any,
    )
    assert.deepEqual(out, { creditTotal: 20, debitTotal: 100, balance: 80 })
  })

  test('calcTotals-credit-normal', async () => {
    const out = calcTotals(
      { normal: 'credit' } as any,
      [{ val: 100 }] as any,
      [{ val: 20 }] as any,
    )
    assert.deepEqual(out, { creditTotal: 100, debitTotal: 20, balance: 80 })
  })

  test('calcTotals-null-account-yields-zero-balance', async () => {
    const out = calcTotals(null, [{ val: 5 }] as any, [{ val: 3 }] as any)
    assert.deepEqual(out, { creditTotal: 5, debitTotal: 3, balance: 0 })
  })
})
