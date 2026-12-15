/* Copyright © 2026 Seneca Project Contributors, MIT License. */

// Closing results for temporary accounts (R5-R7): close:book with a target
// closes temporary accounts into Retained Earnings, then carries only the
// permanent accounts into the next book. Assertions are made on the posted
// entries (list:entry) and on balances (balance:account, including
// pre_closing), not only on the close:book reply.
//
//   1. PROFIT     revenue 800, expense 200: Retained Earnings +600
//   2. LOSS       revenue 800, expense 1000: Retained Earnings -200
//   3. BREAK-EVEN revenue 500, expense 500: Retained Earnings unchanged
//   4. OPPOSITE   temporary accounts holding a balance opposite to normal
//   5. ZERO       a temporary account with a zero balance posts nothing
//
// Every scenario uses its own pair of books (Pn closed into Nn) and asserts:
// debits equal credits in each book; only permanent accounts have a balance
// in the target; Retained Earnings changes by exactly revenues minus
// expenses; Cash and Loan open in the target at their pre_closing balance in
// the closed book; the Opening Balance account nets to zero in the target.
//
// Retained Earnings is the exception to "opens at its pre_closing balance":
// the entries that close temporary accounts into it have kind 'closing', so
// its pre_closing balance leaves out the period's result. Its target balance
// is checked as pre_closing + revenues - expenses instead.
//
// Self-contained — builds its own org (o3). The accounts are shared by all
// scenarios; balances are per book, so the scenarios do not interact.

import { isDeepStrictEqual } from 'node:util'

// seneca-msg-test calls verify with the finished call (call.result.out is the
// message result) and a map of earlier named calls. Returning true passes;
// returning a string fails the spec with that text.
type Out = Record<string, any>
type VerifyCall = { result: { out: Out } }
type CallMap = Record<string, { out: Out }>
type Check = (call: VerifyCall, callmap: CallMap) => true | string

const CASH = 'o3/Asset/Cash'
const LOAN = 'o3/Liability/Loan'
const REVENUE = 'o3/Income/Revenue'
const COSTS = 'o3/Expense/Costs'
const RE = 'o3/Equity/Retained Earnings'
const OB = 'o3/Equity/Opening Balance'

const START = 20260101
const END = 20260331
const NEXT_START = 20260401
const NEXT_END = 20260630

// --- checks used by verify ---

function all(...checks: Check[]): Check {
  return (call, callmap) => {
    for (const check of checks) {
      const result = check(call, callmap)
      if (true !== result) return result
    }
    return true
  }
}

// An `out` block matches list items by position but does not fail on extra
// items, so row counts are checked here.
function rowCounts(credits: number, debits: number): Check {
  return (call) => {
    const out = call.result.out
    return credits === out.credits?.length && debits === out.debits?.length
      ? true
      : `expected ${credits} credit and ${debits} debit rows, got ` +
          `${out.credits?.length} and ${out.debits?.length}`
  }
}

// Every row of a list:entry result belongs to one of these accounts.
function onlyAccounts(arefs: string[]): Check {
  return (call) => {
    const out = call.result.out
    const used = [
      ...out.credits.map((e: Out) => e.caref),
      ...out.debits.map((e: Out) => e.daref),
    ]
    const other = used.filter((aref) => !arefs.includes(aref))
    return 0 === other.length
      ? true
      : 'unexpected accounts in the book: ' + JSON.stringify(other)
  }
}

function allOfKind(kind: string): Check {
  return (call) => {
    const out = call.result.out
    const kinds = [...out.credits, ...out.debits].map((e: Out) => e.kind)
    return kinds.every((k) => k === kind)
      ? true
      : `expected only ${kind} entries, got ` + JSON.stringify(kinds)
  }
}

// The balance an earlier named balance:account call returned (NaN if none,
// so any comparison with it fails).
function balanceOf(callmap: CallMap, name: string): number {
  const balance = callmap[name]?.out?.balance
  return 'number' === typeof balance ? balance : NaN
}

// A permanent account opens in the target at its pre_closing balance.
function opensAt(preClosing: string): Check {
  return (call, callmap) => {
    const expected = balanceOf(callmap, preClosing)
    return expected === call.result.out.balance
      ? true
      : `opening balance ${call.result.out.balance} is not the ` +
          `pre_closing balance ${expected} (${preClosing})`
  }
}

// Retained Earnings in the target = its pre_closing balance in the closed
// book + revenues - expenses (pre_closing balances of the temporary
// accounts).
function retainedEarningsChange(
  rePreClosing: string,
  revenues: string[],
  expenses: string[],
): Check {
  return (call, callmap) => {
    const sum = (names: string[]) =>
      names.reduce((total, name) => total + balanceOf(callmap, name), 0)
    const expected =
      balanceOf(callmap, rePreClosing) + sum(revenues) - sum(expenses)
    return expected === call.result.out.balance
      ? true
      : `Retained Earnings is ${call.result.out.balance}, expected ` +
          `${expected} (before + revenues - expenses)`
  }
}

// The credit and debit rows of one entry share its id: the row at
// out[side][index] is the other half of the entry in an earlier list.
function sameEntryAs(
  side: 'credits' | 'debits',
  index: number,
  other: string,
  otherSide: 'credits' | 'debits',
  otherIndex: number,
): Check {
  return (call, callmap) => {
    const id = call.result.out[side]?.[index]?.id
    const otherId = callmap[other]?.out?.[otherSide]?.[otherIndex]?.id
    return null != id && id === otherId
      ? true
      : `${side}[${index}] (${id}) is not the same entry as ` +
          `${other} ${otherSide}[${otherIndex}] (${otherId})`
  }
}

function accountHasNoType(call: VerifyCall) {
  const account = call.result.out.account
  return null != account && !('type' in account)
    ? true
    : 'expected an account with no type field, got: ' + JSON.stringify(account)
}

// close:account of a zero balance posts nothing and carries nothing.
function postedNothing(call: VerifyCall) {
  const out = call.result.out
  return isDeepStrictEqual(out.closing_entries, []) &&
    isDeepStrictEqual(out.opening_entries, []) &&
    null === out.opening_balance &&
    null === out.opening_balance_aref
    ? true
    : 'expected no entries and no opening balance, got: ' + JSON.stringify(out)
}

// --- spec builders: every expected value stays visible at the call site ---

type Totals = {
  creditTotal: number
  debitTotal: number
  creditCount: number
  debitCount: number
  balance: number
}

function balance(
  name: string,
  aref: string,
  bref: string,
  totals: Totals,
  opts: { pre_closing?: boolean; verify?: Check } = {},
) {
  return {
    name,
    pattern: 'balance:account',
    params: {
      aref,
      bref,
      ...(opts.pre_closing ? { pre_closing: true } : {}),
    },
    out: { ok: true, aref, bref, ...totals },
    ...(opts.verify ? { verify: opts.verify } : {}),
  }
}

// list:entry for one account (aref) or the whole book (aref null); the
// expected rows also fix the row counts.
function entries(
  name: string,
  aref: string | null,
  bref: string,
  expected: {
    creditTotal?: number
    debitTotal?: number
    credits: Out[]
    debits: Out[]
  },
  ...checks: Check[]
) {
  return {
    name,
    pattern: 'list:entry',
    params: { oref: 'o3', bref, ...(null == aref ? {} : { aref }) },
    out: { ok: true, ...expected },
    verify: all(
      rowCounts(expected.credits.length, expected.debits.length),
      ...checks,
    ),
  }
}

// Whole-book list: only the totals and the row counts are pinned.
function bookTotals(
  name: string,
  bref: string,
  total: number,
  rows: number,
  ...checks: Check[]
) {
  return {
    name,
    pattern: 'list:entry',
    params: { oref: 'o3', bref },
    out: { ok: true, creditTotal: total, debitTotal: total },
    verify: all(rowCounts(rows, rows), ...checks),
  }
}

function createBook(id: string, name: string, start: number, end: number) {
  return {
    name: 'cl-book-' + name,
    pattern: 'create:book',
    params: { book: { id$: id, oref: 'o3', name, start, end } },
    out: { ok: true, book: { id, bref: `o3/${name}/${start}` } },
  }
}

function createEntry(
  id: string,
  bref: string,
  daref: string,
  caref: string,
  val: number,
  desc: string,
) {
  return {
    name: 'cl-entry-' + id,
    pattern: 'create:entry',
    params: { id, bref, daref, caref, val, desc, date: 20260115 },
    out: {
      ok: true,
      credit: { id, caref, val, kind: 'standard' },
      debit: { id, daref, val, kind: 'standard' },
    },
  }
}

function createAccount(
  id: string,
  path: string,
  name: string,
  normal: 'debit' | 'credit',
  type: 'temporary' | 'permanent',
) {
  const aref = `o3/${path}/${name}`
  return {
    name: 'cl-account-' + name.toLowerCase(),
    pattern: 'create:account',
    params: { account: { id$: id, oref: 'o3', path, name, normal, type } },
    out: { ok: true, account: { id, aref, normal, type } },
  }
}

const ZERO_NO_ROWS: Totals = {
  creditTotal: 0,
  debitTotal: 0,
  creditCount: 0,
  debitCount: 0,
  balance: 0,
}

const P1 = `o3/P1/${START}`
const N1 = `o3/N1/${NEXT_START}`
const P2 = `o3/P2/${START}`
const N2 = `o3/N2/${NEXT_START}`
const P3 = `o3/P3/${START}`
const N3 = `o3/N3/${NEXT_START}`
const P4 = `o3/P4/${START}`
const N4 = `o3/N4/${NEXT_START}`
const P5 = `o3/P5/${START}`
const N5 = `o3/N5/${NEXT_START}`

export default {
  print: false,
  pattern: 'biz:ledger',
  allow: { missing: true },

  calls: [
    // --- chart of accounts, with explicit types ---

    createAccount('cl-a-cash', 'Asset', 'Cash', 'debit', 'permanent'),
    createAccount('cl-a-loan', 'Liability', 'Loan', 'credit', 'permanent'),
    createAccount('cl-a-revenue', 'Income', 'Revenue', 'credit', 'temporary'),
    createAccount('cl-a-costs', 'Expense', 'Costs', 'debit', 'temporary'),

    // =====================================================================
    // 1. PROFIT — revenue 800, expense 200, so Retained Earnings +600.
    //    Retained Earnings does not exist yet: closing creates it.
    // =====================================================================

    createBook('cl-b-p1', 'P1', START, END),
    createBook('cl-b-n1', 'N1', NEXT_START, NEXT_END),

    createEntry('cl-s1-e1', P1, CASH, LOAN, 400, 'Loan received'),
    createEntry('cl-s1-e2', P1, CASH, REVENUE, 800, 'Sales'),
    createEntry('cl-s1-e3', P1, COSTS, CASH, 200, 'Supplies'),

    bookTotals('cl-s1-p-before', P1, 1400, 3),

    {
      name: 'cl-s1-re-absent',
      pattern: 'get:account',
      params: { aref: RE },
      out: { ok: false, why: 'account-not-found' },
    },

    {
      name: 'cl-s1-close',
      pattern: 'close:book',
      params: { bref: P1, target_bref: N1 },
      out: {
        ok: true,
        bref: P1,
        target_bref: N1,
        closing_date: END,
        closure_successful: true,
        summary: {
          total_accounts: 5,
          successful_closures: 5,
          failed_closures: 0,
          // |800| + |200| + |1000| + |400| + |600|
          total_balance_transferred: 3000,
          all_accounts_zeroed: true,
        },
        op_balance_check: {
          aref: OB,
          balance: 0,
          creditTotal: 1000,
          debitTotal: 1000,
          balanced: true,
        },
      },
    },

    // the default Retained Earnings was created, credit-normal, permanent
    {
      name: 'cl-s1-re-created',
      pattern: 'get:account',
      params: { aref: RE },
      out: { ok: true, account: { aref: RE, name: 'Retained Earnings' } },
      verify: all(accountHasNoType, (call) =>
        'credit' === call.result.out.account.normal
          ? true
          : 'Retained Earnings is not credit-normal',
      ),
    },

    // closed book, ignoring the closing entries
    balance(
      'cl-s1-revenue-pre',
      REVENUE,
      P1,
      {
        creditTotal: 800,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 800,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s1-costs-pre',
      COSTS,
      P1,
      {
        creditTotal: 0,
        debitTotal: 200,
        creditCount: 0,
        debitCount: 1,
        balance: 200,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s1-cash-pre',
      CASH,
      P1,
      {
        creditTotal: 200,
        debitTotal: 1200,
        creditCount: 1,
        debitCount: 2,
        balance: 1000,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s1-loan-pre',
      LOAN,
      P1,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { pre_closing: true },
    ),
    // every Retained Earnings entry in P1 is a closing entry
    balance('cl-s1-re-pre', RE, P1, ZERO_NO_ROWS, { pre_closing: true }),

    // closed book, with the closing entries: everything is zero
    balance('cl-s1-revenue-after', REVENUE, P1, {
      creditTotal: 800,
      debitTotal: 800,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s1-costs-after', COSTS, P1, {
      creditTotal: 200,
      debitTotal: 200,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s1-cash-after', CASH, P1, {
      creditTotal: 1200,
      debitTotal: 1200,
      creditCount: 2,
      debitCount: 2,
      balance: 0,
    }),
    balance('cl-s1-loan-after', LOAN, P1, {
      creditTotal: 400,
      debitTotal: 400,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s1-re-after', RE, P1, {
      creditTotal: 800,
      debitTotal: 800,
      creditCount: 1,
      debitCount: 2,
      balance: 0,
    }),

    // the closing entries posted in P1
    entries('cl-s1-revenue-entries', REVENUE, P1, {
      credits: [{ id: 'cl-s1-e2', val: 800, kind: 'standard' }],
      debits: [
        {
          val: 800,
          kind: 'closing',
          desc: 'Closing Balance',
          date: END,
          daref: REVENUE,
        },
      ],
    }),
    entries('cl-s1-costs-entries', COSTS, P1, {
      credits: [
        {
          val: 200,
          kind: 'closing',
          desc: 'Closing Balance',
          date: END,
          caref: COSTS,
        },
      ],
      debits: [{ id: 'cl-s1-e3', val: 200, kind: 'standard' }],
    }),
    // Revenue closes into a Retained Earnings credit, Costs into a debit;
    // then Retained Earnings itself closes 600 into Opening Balance.
    entries(
      'cl-s1-re-entries',
      RE,
      P1,
      {
        credits: [{ val: 800, kind: 'closing', caref: RE }],
        debits: [
          { val: 200, kind: 'closing', daref: RE },
          { val: 600, kind: 'closing', daref: RE },
        ],
      },
      sameEntryAs('credits', 0, 'cl-s1-revenue-entries', 'debits', 0),
      sameEntryAs('debits', 0, 'cl-s1-costs-entries', 'credits', 0),
    ),

    // 1400 posted + 800 + 200 + 1000 + 400 + 600 closing
    bookTotals('cl-s1-p-after', P1, 4400, 8),

    // target book: only permanent accounts, all from opening entries
    balance(
      'cl-s1-cash-next',
      CASH,
      N1,
      {
        creditTotal: 0,
        debitTotal: 1000,
        creditCount: 0,
        debitCount: 1,
        balance: 1000,
      },
      { verify: opensAt('cl-s1-cash-pre') },
    ),
    balance(
      'cl-s1-loan-next',
      LOAN,
      N1,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { verify: opensAt('cl-s1-loan-pre') },
    ),
    balance(
      'cl-s1-re-next',
      RE,
      N1,
      {
        creditTotal: 600,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 600,
      },
      {
        verify: retainedEarningsChange(
          'cl-s1-re-pre',
          ['cl-s1-revenue-pre'],
          ['cl-s1-costs-pre'],
        ),
      },
    ),
    balance('cl-s1-ob-next', OB, N1, {
      creditTotal: 1000,
      debitTotal: 1000,
      creditCount: 1,
      debitCount: 2,
      balance: 0,
    }),
    balance('cl-s1-revenue-next', REVENUE, N1, ZERO_NO_ROWS),
    balance('cl-s1-costs-next', COSTS, N1, ZERO_NO_ROWS),
    entries('cl-s1-revenue-next-entries', REVENUE, N1, {
      credits: [],
      debits: [],
    }),
    entries('cl-s1-costs-next-entries', COSTS, N1, {
      credits: [],
      debits: [],
    }),
    bookTotals(
      'cl-s1-n-after',
      N1,
      2000,
      3,
      onlyAccounts([CASH, LOAN, RE, OB]),
      allOfKind('opening'),
    ),

    // =====================================================================
    // 2. LOSS — revenue 800, expense 1000, so Retained Earnings -200: a
    //    debit balance of 200, carried into the next book with that sign.
    // =====================================================================

    createBook('cl-b-p2', 'P2', START, END),
    createBook('cl-b-n2', 'N2', NEXT_START, NEXT_END),

    createEntry('cl-s2-e1', P2, CASH, LOAN, 400, 'Loan received'),
    createEntry('cl-s2-e2', P2, CASH, REVENUE, 800, 'Sales'),
    createEntry('cl-s2-e3', P2, COSTS, CASH, 1000, 'Supplies'),

    bookTotals('cl-s2-p-before', P2, 2200, 3),

    {
      name: 'cl-s2-close',
      pattern: 'close:book',
      params: { bref: P2, target_bref: N2 },
      out: {
        ok: true,
        closure_successful: true,
        summary: {
          total_accounts: 5,
          successful_closures: 5,
          failed_closures: 0,
          // |800| + |1000| + |200| + |400| + |-200|
          total_balance_transferred: 2600,
          all_accounts_zeroed: true,
        },
        op_balance_check: {
          aref: OB,
          balance: 0,
          creditTotal: 400,
          debitTotal: 400,
          balanced: true,
        },
      },
    },

    balance(
      'cl-s2-revenue-pre',
      REVENUE,
      P2,
      {
        creditTotal: 800,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 800,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s2-costs-pre',
      COSTS,
      P2,
      {
        creditTotal: 0,
        debitTotal: 1000,
        creditCount: 0,
        debitCount: 1,
        balance: 1000,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s2-cash-pre',
      CASH,
      P2,
      {
        creditTotal: 1000,
        debitTotal: 1200,
        creditCount: 1,
        debitCount: 2,
        balance: 200,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s2-loan-pre',
      LOAN,
      P2,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { pre_closing: true },
    ),
    balance('cl-s2-re-pre', RE, P2, ZERO_NO_ROWS, { pre_closing: true }),

    balance('cl-s2-revenue-after', REVENUE, P2, {
      creditTotal: 800,
      debitTotal: 800,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s2-costs-after', COSTS, P2, {
      creditTotal: 1000,
      debitTotal: 1000,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s2-cash-after', CASH, P2, {
      creditTotal: 1200,
      debitTotal: 1200,
      creditCount: 2,
      debitCount: 2,
      balance: 0,
    }),
    balance('cl-s2-loan-after', LOAN, P2, {
      creditTotal: 400,
      debitTotal: 400,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s2-re-after', RE, P2, {
      creditTotal: 1000,
      debitTotal: 1000,
      creditCount: 2,
      debitCount: 1,
      balance: 0,
    }),

    // Revenue closes in as a credit (800), Costs as a debit (1000); the
    // resulting debit balance of 200 closes out as a credit of 200.
    entries('cl-s2-re-entries', RE, P2, {
      credits: [
        { val: 800, kind: 'closing', caref: RE },
        { val: 200, kind: 'closing', caref: RE },
      ],
      debits: [{ val: 1000, kind: 'closing', daref: RE }],
    }),

    // 2200 posted + 800 + 1000 + 200 + 400 + 200 closing
    bookTotals('cl-s2-p-after', P2, 4800, 8),

    balance(
      'cl-s2-cash-next',
      CASH,
      N2,
      {
        creditTotal: 0,
        debitTotal: 200,
        creditCount: 0,
        debitCount: 1,
        balance: 200,
      },
      { verify: opensAt('cl-s2-cash-pre') },
    ),
    balance(
      'cl-s2-loan-next',
      LOAN,
      N2,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { verify: opensAt('cl-s2-loan-pre') },
    ),
    // a debit balance on a credit-normal account is reported as negative
    balance(
      'cl-s2-re-next',
      RE,
      N2,
      {
        creditTotal: 0,
        debitTotal: 200,
        creditCount: 0,
        debitCount: 1,
        balance: -200,
      },
      {
        verify: retainedEarningsChange(
          'cl-s2-re-pre',
          ['cl-s2-revenue-pre'],
          ['cl-s2-costs-pre'],
        ),
      },
    ),
    entries('cl-s2-re-next-entries', RE, N2, {
      credits: [],
      debits: [
        {
          val: 200,
          kind: 'opening',
          desc: 'Opening Balance',
          date: NEXT_START,
          daref: RE,
        },
      ],
    }),
    balance('cl-s2-ob-next', OB, N2, {
      creditTotal: 400,
      debitTotal: 400,
      creditCount: 2,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s2-revenue-next', REVENUE, N2, ZERO_NO_ROWS),
    balance('cl-s2-costs-next', COSTS, N2, ZERO_NO_ROWS),
    bookTotals(
      'cl-s2-n-after',
      N2,
      800,
      3,
      onlyAccounts([CASH, LOAN, RE, OB]),
      allOfKind('opening'),
    ),

    // =====================================================================
    // 3. BREAK-EVEN — revenue 500, expense 500. Retained Earnings already
    //    holds 300 in this book and opens at exactly 300 in the next.
    // =====================================================================

    createBook('cl-b-p3', 'P3', START, END),
    createBook('cl-b-n3', 'N3', NEXT_START, NEXT_END),

    createEntry('cl-s3-e1', P3, CASH, LOAN, 400, 'Loan received'),
    createEntry('cl-s3-e2', P3, CASH, RE, 300, 'Earlier profit'),
    createEntry('cl-s3-e3', P3, CASH, REVENUE, 500, 'Sales'),
    createEntry('cl-s3-e4', P3, COSTS, CASH, 500, 'Supplies'),

    bookTotals('cl-s3-p-before', P3, 1700, 4),

    {
      name: 'cl-s3-close',
      pattern: 'close:book',
      params: { bref: P3, target_bref: N3 },
      out: {
        ok: true,
        closure_successful: true,
        summary: {
          total_accounts: 5,
          successful_closures: 5,
          failed_closures: 0,
          // |500| + |500| + |700| + |400| + |300|
          total_balance_transferred: 2400,
          all_accounts_zeroed: true,
        },
        op_balance_check: {
          aref: OB,
          balance: 0,
          creditTotal: 700,
          debitTotal: 700,
          balanced: true,
        },
      },
    },

    balance(
      'cl-s3-revenue-pre',
      REVENUE,
      P3,
      {
        creditTotal: 500,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 500,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s3-costs-pre',
      COSTS,
      P3,
      {
        creditTotal: 0,
        debitTotal: 500,
        creditCount: 0,
        debitCount: 1,
        balance: 500,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s3-cash-pre',
      CASH,
      P3,
      {
        creditTotal: 500,
        debitTotal: 1200,
        creditCount: 1,
        debitCount: 3,
        balance: 700,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s3-loan-pre',
      LOAN,
      P3,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s3-re-pre',
      RE,
      P3,
      {
        creditTotal: 300,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 300,
      },
      { pre_closing: true },
    ),

    balance('cl-s3-revenue-after', REVENUE, P3, {
      creditTotal: 500,
      debitTotal: 500,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s3-costs-after', COSTS, P3, {
      creditTotal: 500,
      debitTotal: 500,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s3-cash-after', CASH, P3, {
      creditTotal: 1200,
      debitTotal: 1200,
      creditCount: 2,
      debitCount: 3,
      balance: 0,
    }),
    balance('cl-s3-loan-after', LOAN, P3, {
      creditTotal: 400,
      debitTotal: 400,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s3-re-after', RE, P3, {
      creditTotal: 800,
      debitTotal: 800,
      creditCount: 2,
      debitCount: 2,
      balance: 0,
    }),

    // revenue and expense cancel out inside Retained Earnings
    entries('cl-s3-re-entries', RE, P3, {
      credits: [
        { id: 'cl-s3-e2', val: 300, kind: 'standard' },
        { val: 500, kind: 'closing', caref: RE },
      ],
      debits: [
        { val: 500, kind: 'closing', daref: RE },
        { val: 300, kind: 'closing', daref: RE },
      ],
    }),

    // 1700 posted + 500 + 500 + 700 + 400 + 300 closing
    bookTotals('cl-s3-p-after', P3, 4100, 9),

    balance(
      'cl-s3-cash-next',
      CASH,
      N3,
      {
        creditTotal: 0,
        debitTotal: 700,
        creditCount: 0,
        debitCount: 1,
        balance: 700,
      },
      { verify: opensAt('cl-s3-cash-pre') },
    ),
    balance(
      'cl-s3-loan-next',
      LOAN,
      N3,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { verify: opensAt('cl-s3-loan-pre') },
    ),
    // unchanged: equal to its pre_closing balance, and to before + 0
    balance(
      'cl-s3-re-next',
      RE,
      N3,
      {
        creditTotal: 300,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 300,
      },
      {
        verify: all(
          opensAt('cl-s3-re-pre'),
          retainedEarningsChange(
            'cl-s3-re-pre',
            ['cl-s3-revenue-pre'],
            ['cl-s3-costs-pre'],
          ),
        ),
      },
    ),
    balance('cl-s3-ob-next', OB, N3, {
      creditTotal: 700,
      debitTotal: 700,
      creditCount: 1,
      debitCount: 2,
      balance: 0,
    }),
    balance('cl-s3-revenue-next', REVENUE, N3, ZERO_NO_ROWS),
    balance('cl-s3-costs-next', COSTS, N3, ZERO_NO_ROWS),
    bookTotals(
      'cl-s3-n-after',
      N3,
      1400,
      3,
      onlyAccounts([CASH, LOAN, RE, OB]),
      allOfKind('opening'),
    ),

    // =====================================================================
    // 4. OPPOSITE SIDE — the debit-normal Costs holds a credit balance
    //    (a refund of 150) and the credit-normal Revenue holds a debit
    //    balance (a return of 100). A balance on the side opposite to
    //    normal is reported as negative. Both still close to zero, and
    //    Retained Earnings changes by -100 - (-150) = +50.
    // =====================================================================

    createBook('cl-b-p4', 'P4', START, END),
    createBook('cl-b-n4', 'N4', NEXT_START, NEXT_END),

    createEntry('cl-s4-e1', P4, CASH, LOAN, 400, 'Loan received'),
    createEntry('cl-s4-e2', P4, CASH, COSTS, 150, 'Supplier refund'),
    createEntry('cl-s4-e3', P4, REVENUE, CASH, 100, 'Customer return'),

    bookTotals('cl-s4-p-before', P4, 650, 3),

    {
      name: 'cl-s4-close',
      pattern: 'close:book',
      params: { bref: P4, target_bref: N4 },
      out: {
        ok: true,
        closure_successful: true,
        summary: {
          total_accounts: 5,
          successful_closures: 5,
          failed_closures: 0,
          // |-150| + |-100| + |450| + |400| + |50|
          total_balance_transferred: 1150,
          all_accounts_zeroed: true,
        },
        op_balance_check: {
          aref: OB,
          balance: 0,
          creditTotal: 450,
          debitTotal: 450,
          balanced: true,
        },
      },
    },

    balance(
      'cl-s4-revenue-pre',
      REVENUE,
      P4,
      {
        creditTotal: 0,
        debitTotal: 100,
        creditCount: 0,
        debitCount: 1,
        balance: -100,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s4-costs-pre',
      COSTS,
      P4,
      {
        creditTotal: 150,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: -150,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s4-cash-pre',
      CASH,
      P4,
      {
        creditTotal: 100,
        debitTotal: 550,
        creditCount: 1,
        debitCount: 2,
        balance: 450,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s4-loan-pre',
      LOAN,
      P4,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { pre_closing: true },
    ),
    balance('cl-s4-re-pre', RE, P4, ZERO_NO_ROWS, { pre_closing: true }),

    balance('cl-s4-revenue-after', REVENUE, P4, {
      creditTotal: 100,
      debitTotal: 100,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s4-costs-after', COSTS, P4, {
      creditTotal: 150,
      debitTotal: 150,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s4-cash-after', CASH, P4, {
      creditTotal: 550,
      debitTotal: 550,
      creditCount: 2,
      debitCount: 2,
      balance: 0,
    }),
    balance('cl-s4-re-after', RE, P4, {
      creditTotal: 150,
      debitTotal: 150,
      creditCount: 1,
      debitCount: 2,
      balance: 0,
    }),

    // each closing entry sits on the opposite side to the usual one
    entries('cl-s4-revenue-entries', REVENUE, P4, {
      credits: [
        {
          val: 100,
          kind: 'closing',
          desc: 'Closing Balance',
          date: END,
          caref: REVENUE,
        },
      ],
      debits: [{ id: 'cl-s4-e3', val: 100, kind: 'standard' }],
    }),
    entries('cl-s4-costs-entries', COSTS, P4, {
      credits: [{ id: 'cl-s4-e2', val: 150, kind: 'standard' }],
      debits: [
        {
          val: 150,
          kind: 'closing',
          desc: 'Closing Balance',
          date: END,
          daref: COSTS,
        },
      ],
    }),
    entries(
      'cl-s4-re-entries',
      RE,
      P4,
      {
        credits: [{ val: 150, kind: 'closing', caref: RE }],
        debits: [
          { val: 100, kind: 'closing', daref: RE },
          { val: 50, kind: 'closing', daref: RE },
        ],
      },
      sameEntryAs('credits', 0, 'cl-s4-costs-entries', 'debits', 0),
      sameEntryAs('debits', 0, 'cl-s4-revenue-entries', 'credits', 0),
    ),

    // 650 posted + 150 + 100 + 450 + 400 + 50 closing
    bookTotals('cl-s4-p-after', P4, 1800, 8),

    balance(
      'cl-s4-cash-next',
      CASH,
      N4,
      {
        creditTotal: 0,
        debitTotal: 450,
        creditCount: 0,
        debitCount: 1,
        balance: 450,
      },
      { verify: opensAt('cl-s4-cash-pre') },
    ),
    balance(
      'cl-s4-loan-next',
      LOAN,
      N4,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { verify: opensAt('cl-s4-loan-pre') },
    ),
    balance(
      'cl-s4-re-next',
      RE,
      N4,
      {
        creditTotal: 50,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 50,
      },
      {
        verify: retainedEarningsChange(
          'cl-s4-re-pre',
          ['cl-s4-revenue-pre'],
          ['cl-s4-costs-pre'],
        ),
      },
    ),
    balance('cl-s4-ob-next', OB, N4, {
      creditTotal: 450,
      debitTotal: 450,
      creditCount: 1,
      debitCount: 2,
      balance: 0,
    }),
    balance('cl-s4-revenue-next', REVENUE, N4, ZERO_NO_ROWS),
    balance('cl-s4-costs-next', COSTS, N4, ZERO_NO_ROWS),
    bookTotals(
      'cl-s4-n-after',
      N4,
      900,
      3,
      onlyAccounts([CASH, LOAN, RE, OB]),
      allOfKind('opening'),
    ),

    // =====================================================================
    // 5. ZERO BALANCE — Revenue takes 50 and gives it back. close:account
    //    on it posts nothing and returns ok; close:book then carries only
    //    Cash and Loan, and Retained Earnings is not touched.
    // =====================================================================

    createBook('cl-b-p5', 'P5', START, END),
    createBook('cl-b-n5', 'N5', NEXT_START, NEXT_END),

    createEntry('cl-s5-e1', P5, CASH, LOAN, 400, 'Loan received'),
    createEntry('cl-s5-e2', P5, CASH, REVENUE, 50, 'Deposit'),
    createEntry('cl-s5-e3', P5, REVENUE, CASH, 50, 'Deposit refunded'),

    bookTotals('cl-s5-p-before', P5, 500, 3),

    balance(
      'cl-s5-revenue-pre',
      REVENUE,
      P5,
      {
        creditTotal: 50,
        debitTotal: 50,
        creditCount: 1,
        debitCount: 1,
        balance: 0,
      },
      { pre_closing: true },
    ),

    {
      name: 'cl-s5-close-revenue',
      pattern: 'close:account',
      params: { aref: REVENUE, bref: P5, target_bref: N5 },
      out: {
        ok: true,
        aref: REVENUE,
        bref: P5,
        target_bref: N5,
        original_balance: 0,
        closing_balance: 0,
        closing_date: END,
      },
      verify: postedNothing,
    },

    // nothing was posted: same two rows, same book totals, and nothing
    // reached Retained Earnings
    entries('cl-s5-revenue-entries', REVENUE, P5, {
      credits: [{ id: 'cl-s5-e2', val: 50, kind: 'standard' }],
      debits: [{ id: 'cl-s5-e3', val: 50, kind: 'standard' }],
    }),
    bookTotals('cl-s5-p-after-close-account', P5, 500, 3),
    balance('cl-s5-re-pre', RE, P5, ZERO_NO_ROWS, { pre_closing: true }),
    balance('cl-s5-re-after-close-account', RE, P5, ZERO_NO_ROWS),

    // close:book: Revenue posts nothing again; Retained Earnings has no
    // entries in P5, so it is not closed or counted
    {
      name: 'cl-s5-close',
      pattern: 'close:book',
      params: { bref: P5, target_bref: N5 },
      out: {
        ok: true,
        closure_successful: true,
        summary: {
          total_accounts: 3,
          successful_closures: 3,
          failed_closures: 0,
          // |0| + |400| + |400|
          total_balance_transferred: 800,
          all_accounts_zeroed: true,
        },
        op_balance_check: {
          aref: OB,
          balance: 0,
          creditTotal: 400,
          debitTotal: 400,
          balanced: true,
        },
      },
    },

    balance(
      'cl-s5-cash-pre',
      CASH,
      P5,
      {
        creditTotal: 50,
        debitTotal: 450,
        creditCount: 1,
        debitCount: 2,
        balance: 400,
      },
      { pre_closing: true },
    ),
    balance(
      'cl-s5-loan-pre',
      LOAN,
      P5,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { pre_closing: true },
    ),

    entries('cl-s5-revenue-entries-after', REVENUE, P5, {
      credits: [{ id: 'cl-s5-e2', val: 50, kind: 'standard' }],
      debits: [{ id: 'cl-s5-e3', val: 50, kind: 'standard' }],
    }),

    // 500 posted + 400 + 400 closing
    bookTotals('cl-s5-p-after', P5, 1300, 5),

    balance(
      'cl-s5-cash-next',
      CASH,
      N5,
      {
        creditTotal: 0,
        debitTotal: 400,
        creditCount: 0,
        debitCount: 1,
        balance: 400,
      },
      { verify: opensAt('cl-s5-cash-pre') },
    ),
    balance(
      'cl-s5-loan-next',
      LOAN,
      N5,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { verify: opensAt('cl-s5-loan-pre') },
    ),
    balance('cl-s5-re-next', RE, N5, ZERO_NO_ROWS, {
      verify: retainedEarningsChange('cl-s5-re-pre', ['cl-s5-revenue-pre'], []),
    }),
    balance('cl-s5-ob-next', OB, N5, {
      creditTotal: 400,
      debitTotal: 400,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('cl-s5-revenue-next', REVENUE, N5, ZERO_NO_ROWS),
    entries('cl-s5-revenue-next-entries', REVENUE, N5, {
      credits: [],
      debits: [],
    }),
    bookTotals(
      'cl-s5-n-after',
      N5,
      800,
      2,
      onlyAccounts([CASH, LOAN, OB]),
      allOfKind('opening'),
    ),
  ],
}
