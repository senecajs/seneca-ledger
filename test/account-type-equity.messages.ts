/* Copyright © 2026 Seneca Project Contributors, MIT License. */

// The equity account temporary accounts close into (R4).
//
//   1. OVERRIDE   close:book with equity_account_aref naming an existing
//                 permanent account (o6/Equity/Owner Capital) with no
//                 entries in the book: the result lands on it and is carried
//                 forward; the default Retained Earnings is not created
//   2. REUSED     two consecutive books close into the default Retained
//                 Earnings: one account, and its balance accumulates (o6)
//   3. REJECTED   equity-account-not-found / -is-temporary /
//                 -is-opening-balance / -is-closing-target on close:book and
//                 close:account, with proof that nothing was posted, no book
//                 was marked closed and no account was created (o7)
//   4. CREATE FAIL equity-account-create-fail, reachable only for an account
//                 whose org was cleared with update:account (o8)
//
// Invariants as in account-type-closing: debits equal credits in each book;
// the Opening Balance account nets to zero in the target.
//
// The check and builder helpers repeat those of
// account-type-closing.messages.ts, so each suite stays self-contained.
// Self-contained — builds its own orgs (o6, o7, o8).

// seneca-msg-test calls verify with the finished call (call.result.out is the
// message result) and a map of earlier named calls. Returning true passes;
// returning a string fails the spec with that text.
type Out = Record<string, any>
type VerifyCall = { result: { out: Out } }
type CallMap = Record<string, { out: Out }>
type Check = (call: VerifyCall, callmap: CallMap) => true | string

const START = 20260101
const END = 20260331
const NEXT_START = 20260401
const NEXT_END = 20260630
const THIRD_START = 20260701
const THIRD_END = 20260930

// --- org o6: override and reuse ---

const O6_CASH = 'o6/Asset/Cash'
const O6_LOAN = 'o6/Liability/Loan'
const O6_REVENUE = 'o6/Income/Revenue'
const O6_COSTS = 'o6/Expense/Costs'
const O6_CAPITAL = 'o6/Equity/Owner Capital'
const O6_RE = 'o6/Equity/Retained Earnings'
const O6_OB = 'o6/Equity/Opening Balance'

const P1 = `o6/P1/${START}`
const N1 = `o6/N1/${NEXT_START}`
const A2 = `o6/A2/${START}`
const B2 = `o6/B2/${NEXT_START}`
const C2 = `o6/C2/${THIRD_START}`

// --- org o7: rejections ---

const O7_CASH = 'o7/Asset/Cash'
const O7_LOAN = 'o7/Liability/Loan'
const O7_REVENUE = 'o7/Income/Revenue'
const O7_COSTS = 'o7/Expense/Costs'
const O7_ZERO = 'o7/Income/Zero'
const O7_CAPITAL = 'o7/Equity/Owner Capital'
const O7_DRAWINGS = 'o7/Equity/Drawings'
const O7_OB = 'o7/Equity/Opening Balance'
const O7_START_BALANCE = 'o7/Equity/Start Balance'
const O7_MISSING = 'o7/Equity/Missing'
const O7_RE = 'o7/Equity/Retained Earnings'

const R3 = `o7/R3/${START}`
const RN3 = `o7/RN3/${NEXT_START}`
const E3 = `o7/E3/${START}`

// --- org o8: create fail ---

const O8_CASH = 'o8/Asset/Cash'
const O8_ORPHAN = 'o8/Income/Orphan'
const F4 = `o8/F4/${START}`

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

// The equity account in the target = its pre_closing balance in the closed
// book + revenues - expenses (pre_closing balances of the temporary
// accounts).
function equityChange(
  equityPreClosing: string,
  revenues: string[],
  expenses: string[],
): Check {
  return (call, callmap) => {
    const sum = (names: string[]) =>
      names.reduce((total, name) => total + balanceOf(callmap, name), 0)
    const expected =
      balanceOf(callmap, equityPreClosing) + sum(revenues) - sum(expenses)
    return expected === call.result.out.balance
      ? true
      : `equity account is ${call.result.out.balance}, expected ` +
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

// list:account result holds exactly `expected` accounts with this aref.
function accountCount(aref: string, expected: number): Check {
  return (call) => {
    const found = (call.result.out.list || []).filter(
      (account: Out) => account.aref === aref,
    ).length
    return expected === found
      ? true
      : `expected ${expected} account(s) ${aref}, found ${found}`
  }
}

// list:account result holds exactly the accounts an earlier list:account
// returned: nothing was created or removed in between.
function sameAccountsAs(earlier: string): Check {
  return (call, callmap) => {
    const ids = (list: Out[] | undefined) =>
      (list || []).map((account) => account.id).sort()
    const before = ids(callmap[earlier]?.out?.list)
    const after = ids(call.result.out.list)
    return 0 < before.length && JSON.stringify(before) === JSON.stringify(after)
      ? true
      : `accounts changed: before ${JSON.stringify(before)}, ` +
          `after ${JSON.stringify(after)}`
  }
}

function bookNotClosed(call: VerifyCall) {
  const book = call.result.out.book
  return null != book && true !== book.closed
    ? true
    : 'expected the book not to be closed, got: ' + JSON.stringify(book)
}

// --- spec builders: every expected value stays visible at the call site ---

// The org is the first part of a bref: 'o6/P1/20260101' -> 'o6'.
function orgOf(bref: string): string {
  return bref.split('/')[0]!
}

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

// list:entry for one account; the expected rows also fix the row counts.
function entries(
  name: string,
  aref: string,
  bref: string,
  expected: { credits: Out[]; debits: Out[] },
  ...checks: Check[]
) {
  return {
    name,
    pattern: 'list:entry',
    params: { oref: orgOf(bref), bref, aref },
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
    params: { oref: orgOf(bref), bref },
    out: { ok: true, creditTotal: total, debitTotal: total },
    verify: all(rowCounts(rows, rows), ...checks),
  }
}

function listAccounts(name: string, org: string, ...checks: Check[]) {
  return {
    name,
    pattern: 'list:account',
    params: { oref: org },
    out: { ok: true },
    verify: all(...checks),
  }
}

function bookIsOpen(name: string, bref: string) {
  return {
    name,
    pattern: 'get:book',
    params: { bref },
    out: { ok: true, book: { bref } },
    verify: bookNotClosed,
  }
}

function createBook(
  id: string,
  org: string,
  name: string,
  start: number,
  end: number,
) {
  return {
    name: `eq-book-${org}-${name}`,
    pattern: 'create:book',
    params: { book: { id$: id, oref: org, name, start, end } },
    out: { ok: true, book: { id, bref: `${org}/${name}/${start}` } },
  }
}

function createEntry(
  id: string,
  bref: string,
  daref: string,
  caref: string,
  val: number,
  desc: string,
  // must fall inside the book's period
  date = 20260115,
) {
  return {
    name: 'eq-entry-' + id,
    pattern: 'create:entry',
    params: { id, bref, daref, caref, val, desc, date },
    out: {
      ok: true,
      credit: { id, caref, val, kind: 'standard' },
      debit: { id, daref, val, kind: 'standard' },
    },
  }
}

function createAccount(
  id: string,
  org: string,
  path: string,
  name: string,
  normal: 'debit' | 'credit',
  type: 'temporary' | 'permanent',
) {
  const aref = `${org}/${path}/${name}`
  return {
    name: `eq-account-${org}-${name.toLowerCase().replace(/ /g, '-')}`,
    pattern: 'create:account',
    params: { account: { id$: id, oref: org, path, name, normal, type } },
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

export default {
  print: false,
  pattern: 'biz:ledger',
  allow: { missing: true },

  calls: [
    // =====================================================================
    // 1. OVERRIDE — revenue 900, expense 300: the result of 600 closes
    //    into o6/Equity/Owner Capital, which has no entries in P1 before
    //    closing, and is carried into N1. No Retained Earnings is created.
    // =====================================================================

    createAccount('eq-o6-cash', 'o6', 'Asset', 'Cash', 'debit', 'permanent'),
    createAccount(
      'eq-o6-loan',
      'o6',
      'Liability',
      'Loan',
      'credit',
      'permanent',
    ),
    createAccount(
      'eq-o6-revenue',
      'o6',
      'Income',
      'Revenue',
      'credit',
      'temporary',
    ),
    createAccount(
      'eq-o6-costs',
      'o6',
      'Expense',
      'Costs',
      'debit',
      'temporary',
    ),
    createAccount(
      'eq-o6-capital',
      'o6',
      'Equity',
      'Owner Capital',
      'credit',
      'permanent',
    ),

    createBook('eq-b-p1', 'o6', 'P1', START, END),
    createBook('eq-b-n1', 'o6', 'N1', NEXT_START, NEXT_END),

    createEntry('eq-s1-e1', P1, O6_CASH, O6_LOAN, 400, 'Loan received'),
    createEntry('eq-s1-e2', P1, O6_CASH, O6_REVENUE, 900, 'Sales'),
    createEntry('eq-s1-e3', P1, O6_COSTS, O6_CASH, 300, 'Supplies'),

    bookTotals('eq-s1-p-before', P1, 1600, 3),
    // Owner Capital starts with no entries in P1
    balance('eq-s1-capital-before', O6_CAPITAL, P1, ZERO_NO_ROWS),

    {
      name: 'eq-s1-close',
      pattern: 'close:book',
      params: { bref: P1, target_bref: N1, equity_account_aref: O6_CAPITAL },
      out: {
        ok: true,
        closure_successful: true,
        summary: {
          // Revenue, Costs, Cash, Loan, then Owner Capital
          total_accounts: 5,
          successful_closures: 5,
          failed_closures: 0,
          // |900| + |300| + |1000| + |400| + |600|
          total_balance_transferred: 3200,
          all_accounts_zeroed: true,
        },
        op_balance_check: {
          aref: O6_OB,
          balance: 0,
          creditTotal: 1000,
          debitTotal: 1000,
          balanced: true,
        },
      },
    },

    // the default was not created: Owner Capital took its place
    listAccounts(
      'eq-s1-accounts',
      'o6',
      accountCount(O6_RE, 0),
      accountCount(O6_CAPITAL, 1),
    ),

    balance(
      'eq-s1-revenue-pre',
      O6_REVENUE,
      P1,
      {
        creditTotal: 900,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 900,
      },
      { pre_closing: true },
    ),
    balance(
      'eq-s1-costs-pre',
      O6_COSTS,
      P1,
      {
        creditTotal: 0,
        debitTotal: 300,
        creditCount: 0,
        debitCount: 1,
        balance: 300,
      },
      { pre_closing: true },
    ),
    balance(
      'eq-s1-cash-pre',
      O6_CASH,
      P1,
      {
        creditTotal: 300,
        debitTotal: 1300,
        creditCount: 1,
        debitCount: 2,
        balance: 1000,
      },
      { pre_closing: true },
    ),
    balance(
      'eq-s1-loan-pre',
      O6_LOAN,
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
    balance('eq-s1-capital-pre', O6_CAPITAL, P1, ZERO_NO_ROWS, {
      pre_closing: true,
    }),

    balance('eq-s1-revenue-after', O6_REVENUE, P1, {
      creditTotal: 900,
      debitTotal: 900,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('eq-s1-costs-after', O6_COSTS, P1, {
      creditTotal: 300,
      debitTotal: 300,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('eq-s1-capital-after', O6_CAPITAL, P1, {
      creditTotal: 900,
      debitTotal: 900,
      creditCount: 1,
      debitCount: 2,
      balance: 0,
    }),

    // the temporary closing entries are the other halves of the rows on
    // Owner Capital; Owner Capital then closes its 600 into Opening Balance
    entries('eq-s1-revenue-entries', O6_REVENUE, P1, {
      credits: [{ id: 'eq-s1-e2', val: 900, kind: 'standard' }],
      debits: [{ val: 900, kind: 'closing', date: END, daref: O6_REVENUE }],
    }),
    entries('eq-s1-costs-entries', O6_COSTS, P1, {
      credits: [{ val: 300, kind: 'closing', date: END, caref: O6_COSTS }],
      debits: [{ id: 'eq-s1-e3', val: 300, kind: 'standard' }],
    }),
    entries(
      'eq-s1-capital-entries',
      O6_CAPITAL,
      P1,
      {
        credits: [{ val: 900, kind: 'closing', caref: O6_CAPITAL }],
        debits: [
          { val: 300, kind: 'closing', daref: O6_CAPITAL },
          { val: 600, kind: 'closing', daref: O6_CAPITAL },
        ],
      },
      sameEntryAs('credits', 0, 'eq-s1-revenue-entries', 'debits', 0),
      sameEntryAs('debits', 0, 'eq-s1-costs-entries', 'credits', 0),
    ),

    // 1600 posted + 900 + 300 + 1000 + 400 + 600 closing
    bookTotals('eq-s1-p-after', P1, 4800, 8),

    balance(
      'eq-s1-cash-next',
      O6_CASH,
      N1,
      {
        creditTotal: 0,
        debitTotal: 1000,
        creditCount: 0,
        debitCount: 1,
        balance: 1000,
      },
      { verify: opensAt('eq-s1-cash-pre') },
    ),
    balance(
      'eq-s1-loan-next',
      O6_LOAN,
      N1,
      {
        creditTotal: 400,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 400,
      },
      { verify: opensAt('eq-s1-loan-pre') },
    ),
    balance(
      'eq-s1-capital-next',
      O6_CAPITAL,
      N1,
      {
        creditTotal: 600,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 600,
      },
      {
        verify: equityChange(
          'eq-s1-capital-pre',
          ['eq-s1-revenue-pre'],
          ['eq-s1-costs-pre'],
        ),
      },
    ),
    balance('eq-s1-ob-next', O6_OB, N1, {
      creditTotal: 1000,
      debitTotal: 1000,
      creditCount: 1,
      debitCount: 2,
      balance: 0,
    }),
    bookTotals(
      'eq-s1-n-after',
      N1,
      2000,
      3,
      onlyAccounts([O6_CASH, O6_LOAN, O6_CAPITAL, O6_OB]),
      allOfKind('opening'),
    ),

    // =====================================================================
    // 2. REUSED — A2 closes into B2, then B2 into C2, both into the default
    //    Retained Earnings. A2 makes 300 (500 - 200) and creates it; B2
    //    makes 300 more (400 - 100) and reuses it. It opens C2 at 600.
    // =====================================================================

    createBook('eq-b-a2', 'o6', 'A2', START, END),
    createBook('eq-b-b2', 'o6', 'B2', NEXT_START, NEXT_END),
    createBook('eq-b-c2', 'o6', 'C2', THIRD_START, THIRD_END),

    createEntry('eq-s2-e1', A2, O6_CASH, O6_REVENUE, 500, 'Sales'),
    createEntry('eq-s2-e2', A2, O6_COSTS, O6_CASH, 200, 'Supplies'),

    listAccounts('eq-s2-accounts-before', 'o6', accountCount(O6_RE, 0)),

    {
      name: 'eq-s2-close-a',
      pattern: 'close:book',
      params: { bref: A2, target_bref: B2 },
      out: {
        ok: true,
        closure_successful: true,
        summary: {
          // Revenue, Costs, Cash, then Retained Earnings
          total_accounts: 4,
          successful_closures: 4,
          failed_closures: 0,
          // |500| + |200| + |300| + |300|
          total_balance_transferred: 1300,
          all_accounts_zeroed: true,
        },
        op_balance_check: {
          aref: O6_OB,
          balance: 0,
          creditTotal: 300,
          debitTotal: 300,
          balanced: true,
        },
      },
    },

    listAccounts('eq-s2-accounts-after-a', 'o6', accountCount(O6_RE, 1)),

    // 700 posted + 500 + 200 + 300 + 300 closing
    bookTotals('eq-s2-a-after', A2, 2000, 6),

    // B2 opens with Cash 300 and Retained Earnings 300, then trades
    createEntry('eq-s2-e3', B2, O6_CASH, O6_REVENUE, 400, 'Sales', 20260415),
    createEntry('eq-s2-e4', B2, O6_COSTS, O6_CASH, 100, 'Supplies', 20260415),

    // 600 from the opening entries + 500 posted
    bookTotals('eq-s2-b-before', B2, 1100, 4),

    {
      name: 'eq-s2-close-b',
      pattern: 'close:book',
      params: { bref: B2, target_bref: C2 },
      out: {
        ok: true,
        closure_successful: true,
        summary: {
          total_accounts: 4,
          successful_closures: 4,
          failed_closures: 0,
          // |400| + |100| + |600| + |600|
          total_balance_transferred: 1700,
          all_accounts_zeroed: true,
        },
        op_balance_check: {
          aref: O6_OB,
          balance: 0,
          creditTotal: 600,
          debitTotal: 600,
          balanced: true,
        },
      },
    },

    // still exactly one default account
    listAccounts('eq-s2-accounts-after-b', 'o6', accountCount(O6_RE, 1)),

    // pre_closing keeps the opening entry: Retained Earnings had 300 in B2
    balance(
      'eq-s2-re-pre-b',
      O6_RE,
      B2,
      {
        creditTotal: 300,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 300,
      },
      { pre_closing: true },
    ),
    balance(
      'eq-s2-revenue-pre-b',
      O6_REVENUE,
      B2,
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
      'eq-s2-costs-pre-b',
      O6_COSTS,
      B2,
      {
        creditTotal: 0,
        debitTotal: 100,
        creditCount: 0,
        debitCount: 1,
        balance: 100,
      },
      { pre_closing: true },
    ),
    balance(
      'eq-s2-cash-pre-b',
      O6_CASH,
      B2,
      {
        creditTotal: 100,
        debitTotal: 700,
        creditCount: 1,
        debitCount: 2,
        balance: 600,
      },
      { pre_closing: true },
    ),

    // 1100 + 400 + 100 + 600 + 600 closing
    bookTotals('eq-s2-b-after', B2, 2800, 8),

    // accumulated: 300 + 400 - 100
    balance(
      'eq-s2-re-next',
      O6_RE,
      C2,
      {
        creditTotal: 600,
        debitTotal: 0,
        creditCount: 1,
        debitCount: 0,
        balance: 600,
      },
      {
        verify: equityChange(
          'eq-s2-re-pre-b',
          ['eq-s2-revenue-pre-b'],
          ['eq-s2-costs-pre-b'],
        ),
      },
    ),
    balance(
      'eq-s2-cash-next',
      O6_CASH,
      C2,
      {
        creditTotal: 0,
        debitTotal: 600,
        creditCount: 0,
        debitCount: 1,
        balance: 600,
      },
      { verify: opensAt('eq-s2-cash-pre-b') },
    ),
    balance('eq-s2-ob-next', O6_OB, C2, {
      creditTotal: 600,
      debitTotal: 600,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    bookTotals(
      'eq-s2-c-after',
      C2,
      1200,
      2,
      onlyAccounts([O6_CASH, O6_RE, O6_OB]),
      allOfKind('opening'),
    ),

    // =====================================================================
    // 3. REJECTED — book R3 holds revenue 800, expense 200 and a temporary
    //    Zero account at a zero balance. Every invalid equity account is
    //    rejected before anything is written; afterwards R3 is unchanged,
    //    open, and closes normally into Owner Capital.
    // =====================================================================

    createAccount('eq-o7-cash', 'o7', 'Asset', 'Cash', 'debit', 'permanent'),
    createAccount(
      'eq-o7-loan',
      'o7',
      'Liability',
      'Loan',
      'credit',
      'permanent',
    ),
    createAccount(
      'eq-o7-revenue',
      'o7',
      'Income',
      'Revenue',
      'credit',
      'temporary',
    ),
    createAccount(
      'eq-o7-costs',
      'o7',
      'Expense',
      'Costs',
      'debit',
      'temporary',
    ),
    createAccount('eq-o7-zero', 'o7', 'Income', 'Zero', 'credit', 'temporary'),
    createAccount(
      'eq-o7-capital',
      'o7',
      'Equity',
      'Owner Capital',
      'credit',
      'permanent',
    ),
    createAccount(
      'eq-o7-drawings',
      'o7',
      'Equity',
      'Drawings',
      'debit',
      'temporary',
    ),
    // the default Opening Balance aref, created up front so it can be named
    createAccount(
      'eq-o7-ob',
      'o7',
      'Equity',
      'Opening Balance',
      'credit',
      'permanent',
    ),
    // a caller-supplied opening balance account
    createAccount(
      'eq-o7-start-balance',
      'o7',
      'Equity',
      'Start Balance',
      'credit',
      'permanent',
    ),

    createBook('eq-b-r3', 'o7', 'R3', START, END),
    createBook('eq-b-rn3', 'o7', 'RN3', NEXT_START, NEXT_END),
    createBook('eq-b-e3', 'o7', 'E3', START, END),

    createEntry('eq-s3-e1', R3, O7_CASH, O7_LOAN, 400, 'Loan received'),
    createEntry('eq-s3-e2', R3, O7_CASH, O7_REVENUE, 800, 'Sales'),
    createEntry('eq-s3-e3', R3, O7_COSTS, O7_CASH, 200, 'Supplies'),
    createEntry('eq-s3-e4', R3, O7_CASH, O7_ZERO, 50, 'Deposit'),
    createEntry('eq-s3-e5', R3, O7_ZERO, O7_CASH, 50, 'Deposit refunded'),

    // snapshot before any rejection
    listAccounts('eq-s3-accounts-before', 'o7'),
    bookTotals('eq-s3-r-before', R3, 1500, 5),

    // --- close:book rejections ---

    // no such account; nothing else is created in its place
    {
      name: 'eq-s3-book-not-found',
      pattern: 'close:book',
      params: { bref: R3, target_bref: RN3, equity_account_aref: O7_MISSING },
      out: { ok: false, why: 'equity-account-not-found' },
    },
    {
      name: 'eq-s3-book-temporary',
      pattern: 'close:book',
      params: { bref: R3, target_bref: RN3, equity_account_aref: O7_DRAWINGS },
      out: { ok: false, why: 'equity-account-is-temporary' },
    },
    // the default Opening Balance aref
    {
      name: 'eq-s3-book-opening-balance',
      pattern: 'close:book',
      params: { bref: R3, target_bref: RN3, equity_account_aref: O7_OB },
      out: { ok: false, why: 'equity-account-is-opening-balance' },
    },
    // a caller-supplied opening_balance_aref
    {
      name: 'eq-s3-book-custom-opening-balance',
      pattern: 'close:book',
      params: {
        bref: R3,
        target_bref: RN3,
        opening_balance_aref: O7_START_BALANCE,
        equity_account_aref: O7_START_BALANCE,
      },
      out: { ok: false, why: 'equity-account-is-opening-balance' },
    },
    // a book with no entries at all is still rejected
    {
      name: 'eq-s3-empty-book-not-found',
      pattern: 'close:book',
      params: { bref: E3, equity_account_aref: O7_MISSING },
      out: { ok: false, why: 'equity-account-not-found' },
    },

    // --- close:account rejections ---

    {
      name: 'eq-s3-account-not-found',
      pattern: 'close:account',
      params: {
        aref: O7_REVENUE,
        bref: R3,
        target_bref: RN3,
        equity_account_aref: O7_MISSING,
      },
      out: { ok: false, why: 'equity-account-not-found' },
    },
    {
      name: 'eq-s3-account-temporary',
      pattern: 'close:account',
      params: {
        aref: O7_REVENUE,
        bref: R3,
        target_bref: RN3,
        equity_account_aref: O7_DRAWINGS,
      },
      out: { ok: false, why: 'equity-account-is-temporary' },
    },
    {
      name: 'eq-s3-account-opening-balance',
      pattern: 'close:account',
      params: {
        aref: O7_REVENUE,
        bref: R3,
        target_bref: RN3,
        equity_account_aref: O7_OB,
      },
      out: { ok: false, why: 'equity-account-is-opening-balance' },
    },
    {
      name: 'eq-s3-account-custom-opening-balance',
      pattern: 'close:account',
      params: {
        aref: O7_REVENUE,
        bref: R3,
        target_bref: RN3,
        opening_balance_aref: O7_START_BALANCE,
        equity_account_aref: O7_START_BALANCE,
      },
      out: { ok: false, why: 'equity-account-is-opening-balance' },
    },
    // an account cannot close into itself (close:account only: close:book
    // never names the equity account as its own target)
    {
      name: 'eq-s3-account-closing-target',
      pattern: 'close:account',
      params: {
        aref: O7_CAPITAL,
        bref: R3,
        target_bref: RN3,
        equity_account_aref: O7_CAPITAL,
      },
      out: { ok: false, why: 'equity-account-is-closing-target' },
    },

    // --- rejections on a zero balance: checked before the balance ---

    {
      name: 'eq-s3-zero-not-found',
      pattern: 'close:account',
      params: { aref: O7_ZERO, bref: R3, equity_account_aref: O7_MISSING },
      out: { ok: false, why: 'equity-account-not-found' },
    },
    {
      name: 'eq-s3-zero-temporary',
      pattern: 'close:account',
      params: { aref: O7_ZERO, bref: R3, equity_account_aref: O7_DRAWINGS },
      out: { ok: false, why: 'equity-account-is-temporary' },
    },
    {
      name: 'eq-s3-zero-opening-balance',
      pattern: 'close:account',
      params: { aref: O7_ZERO, bref: R3, equity_account_aref: O7_OB },
      out: { ok: false, why: 'equity-account-is-opening-balance' },
    },

    // --- proof that nothing was written ---

    // same accounts as before: none created (not Missing, not Retained
    // Earnings, not anything else)
    listAccounts(
      'eq-s3-accounts-after',
      'o7',
      sameAccountsAs('eq-s3-accounts-before'),
      accountCount(O7_MISSING, 0),
      accountCount(O7_RE, 0),
    ),

    // no entries posted: same totals and rows, all standard
    bookTotals('eq-s3-r-after-rejections', R3, 1500, 5, allOfKind('standard')),
    bookTotals('eq-s3-rn-after-rejections', RN3, 0, 0),
    bookTotals('eq-s3-e-after-rejections', E3, 0, 0),
    entries('eq-s3-revenue-entries', O7_REVENUE, R3, {
      credits: [{ id: 'eq-s3-e2', val: 800, kind: 'standard' }],
      debits: [],
    }),

    // balances unchanged
    balance('eq-s3-revenue-unchanged', O7_REVENUE, R3, {
      creditTotal: 800,
      debitTotal: 0,
      creditCount: 1,
      debitCount: 0,
      balance: 800,
    }),
    balance('eq-s3-costs-unchanged', O7_COSTS, R3, {
      creditTotal: 0,
      debitTotal: 200,
      creditCount: 0,
      debitCount: 1,
      balance: 200,
    }),
    balance('eq-s3-cash-unchanged', O7_CASH, R3, {
      creditTotal: 250,
      debitTotal: 1250,
      creditCount: 2,
      debitCount: 3,
      balance: 1000,
    }),
    balance('eq-s3-zero-unchanged', O7_ZERO, R3, {
      creditTotal: 50,
      debitTotal: 50,
      creditCount: 1,
      debitCount: 1,
      balance: 0,
    }),
    balance('eq-s3-capital-unchanged', O7_CAPITAL, R3, ZERO_NO_ROWS),
    balance('eq-s3-ob-unchanged', O7_OB, RN3, ZERO_NO_ROWS),

    // neither book was marked closed
    bookIsOpen('eq-s3-r-open', R3),
    bookIsOpen('eq-s3-e-open', E3),

    // R3 still closes normally into a valid equity account
    {
      name: 'eq-s3-close-valid',
      pattern: 'close:book',
      params: { bref: R3, target_bref: RN3, equity_account_aref: O7_CAPITAL },
      out: {
        ok: true,
        closure_successful: true,
        summary: {
          // Revenue, Costs, Zero, Cash, Loan, then Owner Capital
          total_accounts: 6,
          successful_closures: 6,
          failed_closures: 0,
          // |800| + |200| + |0| + |1000| + |400| + |600|
          total_balance_transferred: 3000,
          all_accounts_zeroed: true,
        },
        op_balance_check: {
          aref: O7_OB,
          balance: 0,
          creditTotal: 1000,
          debitTotal: 1000,
          balanced: true,
        },
      },
    },

    // 1500 posted + 800 + 200 + 1000 + 400 + 600 closing
    bookTotals('eq-s3-r-after-close', R3, 4500, 10),
    balance('eq-s3-capital-next', O7_CAPITAL, RN3, {
      creditTotal: 600,
      debitTotal: 0,
      creditCount: 1,
      debitCount: 0,
      balance: 600,
    }),
    bookTotals(
      'eq-s3-rn-after-close',
      RN3,
      2000,
      3,
      onlyAccounts([O7_CASH, O7_LOAN, O7_CAPITAL, O7_OB]),
      allOfKind('opening'),
    ),
    listAccounts('eq-s3-accounts-end', 'o7', accountCount(O7_RE, 0)),

    // =====================================================================
    // 4. CREATE FAIL — the default equity account is created from the org
    //    of the account being closed. update:account accepts clearing that
    //    org, and then creating the default fails with 'no-org'. This is
    //    the only way to reach 'equity-account-create-fail' through
    //    messages; nothing is posted.
    // =====================================================================

    createAccount('eq-o8-cash', 'o8', 'Asset', 'Cash', 'debit', 'permanent'),
    createAccount(
      'eq-o8-orphan',
      'o8',
      'Income',
      'Orphan',
      'credit',
      'temporary',
    ),
    createBook('eq-b-f4', 'o8', 'F4', START, END),
    createEntry('eq-s4-e1', F4, O8_CASH, O8_ORPHAN, 70, 'Sales'),

    {
      name: 'eq-s4-clear-org',
      pattern: 'update:account',
      params: { aref: O8_ORPHAN, account: { org_id: null, oref: null } },
      out: { ok: true, account: { aref: O8_ORPHAN } },
    },

    {
      name: 'eq-s4-close-create-fail',
      pattern: 'close:account',
      params: { aref: O8_ORPHAN, bref: F4 },
      out: {
        ok: false,
        why: 'equity-account-create-fail',
        error: { ok: false, why: 'no-org' },
      },
    },

    // nothing posted, and no equity account created anywhere
    bookTotals('eq-s4-f-after', F4, 70, 1, allOfKind('standard')),
    balance('eq-s4-orphan-unchanged', O8_ORPHAN, F4, {
      creditTotal: 70,
      debitTotal: 0,
      creditCount: 1,
      debitCount: 0,
      balance: 70,
    }),
    {
      name: 'eq-s4-no-default-equity',
      pattern: 'get:account',
      params: { aref: 'null/Equity/Retained Earnings' },
      out: { ok: false, why: 'account-not-found' },
    },
    listAccounts(
      'eq-s4-accounts',
      'o8',
      accountCount('o8/Equity/Retained Earnings', 0),
    ),
  ],
}
