/* Copyright © 2026 Seneca Project Contributors, MIT License. */

import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import Seneca from 'seneca'
import SenecaMsgTest from 'seneca-msg-test'
// import { Maintain } from '@seneca/maintain'

import LedgerDoc from '..'
import Ledger from '..'

import { makeSeneca } from './helper'

import LedgerLifecycleMessages from './ledger-lifecycle.messages'
import AccountValidationMessages from './account-validation.messages'
import AccountRetrievalMessages from './account-retrieval.messages'
import AccountBalanceCloseExportMessages from './account-balance-close-export.messages'
import BookSingleMessages from './book-single.messages'
import BookIsolationMessages from './book-isolation.messages'
import EntryValidationMessages from './entry-validation.messages'
import AccountTypeMessages from './account-type.messages'
import AccountTypeClosingMessages from './account-type-closing.messages'
import AccountTypeEquityMessages from './account-type-equity.messages'

// Each suite runs against its own fresh seneca instance so test contexts stay
// isolated. The lifecycle suite is the only intentionally ordered, stateful
// scenario; every other suite is a coherent set of edge cases that seeds just
// the state it needs (see ./seed).
const suites = {
  'ledger-lifecycle': LedgerLifecycleMessages,
  'account-validation': AccountValidationMessages,
  'account-retrieval': AccountRetrievalMessages,
  'account-balance-close-export': AccountBalanceCloseExportMessages,
  'book-single': BookSingleMessages,
  'book-isolation': BookIsolationMessages,
  'entry-validation': EntryValidationMessages,
  'account-type': AccountTypeMessages,
  'account-type-closing': AccountTypeClosingMessages,
  'account-type-equity': AccountTypeEquityMessages,
}

describe('ledger', () => {
  test('happy', async () => {
    assert.ok(null != LedgerDoc)

    const seneca = Seneca({ legacy: false })
      .test()
      .use('@seneca/entity')
      .use(Ledger)
    await seneca.ready()
  })

  for (const [name, messages] of Object.entries(suites)) {
    test(name, async () => {
      const seneca = await makeSeneca()
      await SenecaMsgTest(seneca, messages)()
    })
  }

  // test('maintain', Maintain)
})
