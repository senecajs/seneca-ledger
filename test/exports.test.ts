/* Copyright © 2026 Seneca Project Contributors, MIT License. */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import Ledger from '..'
import type { LedgerPlugin, BalanceTotals } from '..'

test('exports', () => {
  assert.doesNotThrow(() => require('../dist/types.js'))

  // The default export is typed as the full plugin, defaults and intern
  // included, and the public types are importable from the package root.
  const plugin: LedgerPlugin = Ledger
  assert.equal(plugin.defaults.entity.base, 'ledger')
  const totals: BalanceTotals = plugin.intern.calcTotals(null, [], [])
  assert.deepEqual(totals, { creditTotal: 0, debitTotal: 0, balance: 0 })
})
