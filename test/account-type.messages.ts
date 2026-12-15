/* Copyright © 2026 Seneca Project Contributors, MIT License. */

// Account type (R1-R3): create:account and update:account accept the type
// 'temporary' or 'permanent', store it only when sent, reject anything else
// with 'invalid-account-type' without saving, and never touch entries when
// the type changes.
// Self-contained — builds its own org (o2) so it never collides with other
// suites.

import { isDeepStrictEqual } from 'node:util'

// seneca-msg-test calls verify with the finished call (call.result.out is the
// message result) and a map of earlier named calls. Returning true passes;
// returning a string fails the spec with that text.
type Out = Record<string, any>
type VerifyCall = { result: { out: Out } }
type CallMap = Record<string, { out: Out }>

// An `out` block only checks the fields it lists, so the absence of a field
// has to be checked here.
function accountHasNoType(call: VerifyCall) {
  const account = call.result.out.account
  return null != account && !('type' in account)
    ? true
    : 'expected an account with no type field, got: ' + JSON.stringify(account)
}

function sameEntriesAs(before: string) {
  return (call: VerifyCall, callmap: CallMap) => {
    const prev = callmap[before]?.out
    const curr = call.result.out
    return null != prev &&
      isDeepStrictEqual(prev.credits, curr.credits) &&
      isDeepStrictEqual(prev.debits, curr.debits)
      ? true
      : 'entries changed: before ' +
          JSON.stringify(prev) +
          ', after ' +
          JSON.stringify(curr)
  }
}

export default {
  print: false,
  pattern: 'biz:ledger',
  allow: { missing: true },

  calls: [
    // --- create:account with a valid type, or none ---

    {
      name: 'at-create-temporary',
      pattern: 'create:account',
      params: {
        account: {
          id$: 'at-a0',
          oref: 'o2',
          path: 'Income',
          name: 'Sales',
          normal: 'credit',
          type: 'temporary',
        },
      },
      out: {
        ok: true,
        account: { id: 'at-a0', aref: 'o2/Income/Sales', type: 'temporary' },
      },
    },

    {
      name: 'at-get-temporary',
      pattern: 'get:account',
      params: { id: 'at-a0' },
      out: {
        ok: true,
        account: { id: 'at-a0', aref: 'o2/Income/Sales', type: 'temporary' },
      },
    },

    {
      name: 'at-create-permanent',
      pattern: 'create:account',
      params: {
        account: {
          id$: 'at-a1',
          oref: 'o2',
          path: 'Asset',
          name: 'Cash',
          normal: 'debit',
          type: 'permanent',
        },
      },
      out: {
        ok: true,
        account: { id: 'at-a1', aref: 'o2/Asset/Cash', type: 'permanent' },
      },
    },

    {
      name: 'at-get-permanent',
      pattern: 'get:account',
      params: { id: 'at-a1' },
      out: {
        ok: true,
        account: { id: 'at-a1', aref: 'o2/Asset/Cash', type: 'permanent' },
      },
    },

    // no type sent: none is stored (no default)
    {
      name: 'at-create-untyped',
      pattern: 'create:account',
      params: {
        account: {
          id$: 'at-a2',
          oref: 'o2',
          path: 'Expense',
          name: 'Rent',
          normal: 'debit',
        },
      },
      out: { ok: true, account: { id: 'at-a2', aref: 'o2/Expense/Rent' } },
    },

    {
      name: 'at-get-untyped',
      pattern: 'get:account',
      params: { id: 'at-a2' },
      out: { ok: true, account: { id: 'at-a2', aref: 'o2/Expense/Rent' } },
      verify: accountHasNoType,
    },

    // --- create:account with an invalid type: rejected, nothing saved ---

    {
      name: 'at-create-bogus-type',
      pattern: 'create:account',
      params: {
        account: {
          id$: 'at-a-bogus',
          oref: 'o2',
          path: 'Expense',
          name: 'Bogus',
          normal: 'debit',
          type: 'bogus',
        },
      },
      out: { ok: false, why: 'invalid-account-type' },
    },

    // looked up by aref and then by id: neither finds it
    {
      name: 'at-get-bogus-type-not-saved',
      pattern: 'get:account',
      params: { aref: 'o2/Expense/Bogus', id: 'at-a-bogus' },
      out: { ok: false, why: 'account-not-found' },
    },

    {
      name: 'at-create-empty-type',
      pattern: 'create:account',
      params: {
        account: {
          id$: 'at-a-empty',
          oref: 'o2',
          path: 'Expense',
          name: 'Blank',
          normal: 'debit',
          type: '',
        },
      },
      out: { ok: false, why: 'invalid-account-type' },
    },

    {
      name: 'at-get-empty-type-not-saved',
      pattern: 'get:account',
      params: { aref: 'o2/Expense/Blank', id: 'at-a-empty' },
      out: { ok: false, why: 'account-not-found' },
    },

    // --- update:account sets, then changes, a type ---

    {
      name: 'at-create-supplies',
      pattern: 'create:account',
      params: {
        account: {
          id$: 'at-a3',
          oref: 'o2',
          path: 'Expense',
          name: 'Supplies',
          normal: 'debit',
        },
      },
      out: { ok: true, account: { id: 'at-a3', aref: 'o2/Expense/Supplies' } },
    },

    {
      name: 'at-update-set-type',
      pattern: 'update:account',
      params: { aref: 'o2/Expense/Supplies', account: { type: 'temporary' } },
      out: {
        ok: true,
        account: {
          id: 'at-a3',
          aref: 'o2/Expense/Supplies',
          type: 'temporary',
        },
      },
    },

    {
      name: 'at-get-after-set-type',
      pattern: 'get:account',
      params: { id: 'at-a3' },
      out: {
        ok: true,
        account: {
          id: 'at-a3',
          aref: 'o2/Expense/Supplies',
          type: 'temporary',
        },
      },
    },

    {
      name: 'at-update-change-type',
      pattern: 'update:account',
      params: { aref: 'o2/Expense/Supplies', account: { type: 'permanent' } },
      out: {
        ok: true,
        account: {
          id: 'at-a3',
          aref: 'o2/Expense/Supplies',
          type: 'permanent',
        },
      },
    },

    {
      name: 'at-get-after-change-type',
      pattern: 'get:account',
      params: { id: 'at-a3' },
      out: {
        ok: true,
        account: {
          id: 'at-a3',
          aref: 'o2/Expense/Supplies',
          type: 'permanent',
        },
      },
    },

    // --- update:account with an invalid type: rejected, account unchanged ---

    // the other field in the same update must not be saved either
    {
      name: 'at-update-bogus-type',
      pattern: 'update:account',
      params: {
        aref: 'o2/Expense/Supplies',
        account: { type: 'bogus', custom_field: 'should-not-save' },
      },
      out: { ok: false, why: 'invalid-account-type' },
    },

    {
      name: 'at-update-empty-type',
      pattern: 'update:account',
      params: { aref: 'o2/Expense/Supplies', account: { type: '' } },
      out: { ok: false, why: 'invalid-account-type' },
    },

    {
      name: 'at-get-after-invalid-updates',
      pattern: 'get:account',
      params: { id: 'at-a3' },
      out: {
        ok: true,
        account: {
          id: 'at-a3',
          aref: 'o2/Expense/Supplies',
          name: 'Supplies',
          normal: 'debit',
          type: 'permanent',
        },
      },
      verify: (call: VerifyCall) =>
        !('custom_field' in call.result.out.account)
          ? true
          : 'rejected update saved custom_field',
    },

    // --- update:account without a type leaves an untyped account untyped ---

    {
      name: 'at-update-untyped-no-type',
      pattern: 'update:account',
      params: { aref: 'o2/Expense/Rent', account: { custom_field: 'value' } },
      out: {
        ok: true,
        account: {
          id: 'at-a2',
          aref: 'o2/Expense/Rent',
          custom_field: 'value',
        },
      },
      verify: accountHasNoType,
    },

    {
      name: 'at-get-untyped-after-update',
      pattern: 'get:account',
      params: { id: 'at-a2' },
      out: {
        ok: true,
        account: {
          id: 'at-a2',
          aref: 'o2/Expense/Rent',
          custom_field: 'value',
        },
      },
      verify: accountHasNoType,
    },

    // --- update:account with type null stores no type, keeps an existing one ---

    {
      name: 'at-update-untyped-null-type',
      pattern: 'update:account',
      params: { aref: 'o2/Expense/Rent', account: { type: null } },
      out: { ok: true, account: { id: 'at-a2', aref: 'o2/Expense/Rent' } },
      verify: accountHasNoType,
    },

    {
      name: 'at-get-untyped-after-null-type',
      pattern: 'get:account',
      params: { id: 'at-a2' },
      out: { ok: true, account: { id: 'at-a2', aref: 'o2/Expense/Rent' } },
      verify: accountHasNoType,
    },

    {
      name: 'at-create-travel',
      pattern: 'create:account',
      params: {
        account: {
          id$: 'at-a4',
          oref: 'o2',
          path: 'Expense',
          name: 'Travel',
          normal: 'debit',
          type: 'temporary',
        },
      },
      out: {
        ok: true,
        account: { id: 'at-a4', aref: 'o2/Expense/Travel', type: 'temporary' },
      },
    },

    {
      name: 'at-update-typed-null-type',
      pattern: 'update:account',
      params: { aref: 'o2/Expense/Travel', account: { type: null } },
      out: {
        ok: true,
        account: { id: 'at-a4', aref: 'o2/Expense/Travel', type: 'temporary' },
      },
    },

    {
      name: 'at-get-typed-after-null-type',
      pattern: 'get:account',
      params: { id: 'at-a4' },
      out: {
        ok: true,
        account: { id: 'at-a4', aref: 'o2/Expense/Travel', type: 'temporary' },
      },
    },

    // --- changing the type does not create, change or remove entries ---

    {
      name: 'at-create-book',
      pattern: 'create:book',
      params: {
        book: {
          id$: 'at-b0',
          oref: 'o2',
          name: 'Q1',
          start: 20260101,
          end: 20260331,
        },
      },
      out: { ok: true, book: { id: 'at-b0', bref: 'o2/Q1/20260101' } },
    },

    {
      name: 'at-create-entry',
      pattern: 'create:entry',
      params: {
        id: 'at-e0',
        bref: 'o2/Q1/20260101',
        daref: 'o2/Asset/Cash',
        caref: 'o2/Income/Sales',
        val: 250,
        desc: 'Jan Sales',
        date: 20260115,
      },
      out: {
        ok: true,
        credit: { id: 'at-e0', book_id: 'at-b0', caref: 'o2/Income/Sales' },
        debit: { id: 'at-e0', book_id: 'at-b0', daref: 'o2/Asset/Cash' },
      },
    },

    {
      name: 'at-entries-before-type-change',
      pattern: 'list:entry',
      params: { oref: 'o2', bref: 'o2/Q1/20260101' },
      out: {
        ok: true,
        creditTotal: 250,
        debitTotal: 250,
        credits: [
          {
            id: 'at-e0',
            val: 250,
            desc: 'Jan Sales',
            kind: 'standard',
            caref: 'o2/Income/Sales',
          },
        ],
        debits: [
          {
            id: 'at-e0',
            val: 250,
            desc: 'Jan Sales',
            kind: 'standard',
            daref: 'o2/Asset/Cash',
          },
        ],
      },
    },

    {
      name: 'at-update-type-with-entries',
      pattern: 'update:account',
      params: { aref: 'o2/Income/Sales', account: { type: 'permanent' } },
      out: {
        ok: true,
        account: { id: 'at-a0', aref: 'o2/Income/Sales', type: 'permanent' },
      },
    },

    // same exact values as before, and the full lists are deeply equal
    {
      name: 'at-entries-after-type-change',
      pattern: 'list:entry',
      params: { oref: 'o2', bref: 'o2/Q1/20260101' },
      out: {
        ok: true,
        creditTotal: 250,
        debitTotal: 250,
        credits: [
          {
            id: 'at-e0',
            val: 250,
            desc: 'Jan Sales',
            kind: 'standard',
            caref: 'o2/Income/Sales',
          },
        ],
        debits: [
          {
            id: 'at-e0',
            val: 250,
            desc: 'Jan Sales',
            kind: 'standard',
            daref: 'o2/Asset/Cash',
          },
        ],
      },
      verify: sameEntriesAs('at-entries-before-type-change'),
    },
  ],
}
