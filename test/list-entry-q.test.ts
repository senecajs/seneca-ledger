/* Copyright © 2026 Seneca Project Contributors, MIT License. */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { makeSeneca } from './helper'

test('list:entry does not mutate the caller q', async () => {
  const seneca = await makeSeneca()

  const q = { val: 20 }
  const out = await seneca.post('biz:ledger,list:entry', { oref: 'o0', q })
  assert.equal(out.ok, true)
  assert.deepEqual(out.cq, { val: 20, oref: 'o0' })
  assert.deepEqual(q, { val: 20 })

  const frozen = Object.freeze({ val: 20 })
  const outFrozen = await seneca.post('biz:ledger,list:entry', {
    oref: 'o0',
    q: frozen,
  })
  assert.equal(outFrozen.ok, true)
  assert.deepEqual(outFrozen.cq, { val: 20, oref: 'o0' })
})
