/* Copyright © 2026 Seneca Project Contributors, MIT License. */

import type {
  // Base Types
  Seneca,
  LedgerSeneca,
  EntityQuery,
  SenecaEntity,
  DC,
  EntryKind,

  // Entity Types
  AccountEntity,
  BookEntity,
  CreditEntity,
  DebitEntity,

  // Options
  LedgerOptions,

  // Input Types
  CreateAccountInput,
  GetAccountInput,
  ListAccountInput,
  UpdateAccountInput,
  BalanceAccountInput,
  ExportAccountCSVInput,
  CloseAccountInput,
  CreateBookInput,
  GetBookInput,
  ListBookInput,
  UpdateBookInput,
  ExportBookCSVInput,
  CloseBookInput,
  CreateEntryInput,
  VoidEntryInput,
  ListEntryInput,
  ListBalanceInput,
  BalanceBookInput,
  AccountIdentifier,
  BookIdentifier,
  EntryAccountRef,

  // Output Types
  InvalidResult,
  CreateAccountResult,
  GetAccountResult,
  ListAccountResult,
  UpdateAccountResult,
  BalanceAccountResult,
  ExportAccountCSVResult,
  ClosedAccount,
  CreateBookResult,
  GetBookResult,
  ListBookResult,
  UpdateBookResult,
  ExportBookCSVResult,
  ClosedBook,
  OpeningBalanceCheck,
  CreateEntryResult,
  ListEntryResult,
  AccountExportItem,
  AccountClosureItem,
  BookSummaryCSVResult,
  BalanceTotals,
  ProcessedEntry,

  // Plugin Export Type
  LedgerPlugin,
} from './types'

/* NOTES
 * oref, aref, bref are mostly for human repl convenience
 *
 * Unique constraints:
 * ledger/account: aref
 */

function ledger(this: Seneca, options: LedgerOptions) {
  const seneca: LedgerSeneca = this

  const accountCanon = options.entity.base + '/account'
  const bookCanon = options.entity.base + '/book'
  const debitCanon = options.entity.base + '/debit'
  const creditCanon = options.entity.base + '/credit'
  const makeRef = seneca.util.Nid({ length: 16 })

  seneca
    .fix('biz:ledger')
    .message('create:account', msgCreateAccount)
    .message('get:account', msgGetAccount)
    .message('list:account', msgListAccount)
    .message('update:account', msgUpdateAccount)
    .message('balance:account', msgBalanceAccount)
    .message('export:account,format:csv', msgExportAccountCSV)
    .message('close:account', msgCloseAccount)
    .message('create:book', msgCreateBook)
    .message('get:book', msgGetBook)
    .message('update:book', msgUpdateBook)
    .message('list:book', msgListBook)
    .message('export:book,format:csv', msgExportBookCSV)
    .message('close:book', msgCloseBook)
    .message('list:balance', msgListBalance)
    .message('balance:book', msgBalanceBook)
    .message('create:entry', msgCreateEntry)
    .message('void:entry', msgVoidEntry)
    .message('list:entry', msgListEntry)

  async function msgCreateAccount(
    this: LedgerSeneca,
    msg: CreateAccountInput,
  ): Promise<CreateAccountResult | InvalidResult> {
    const seneca = this

    const account = msg.account

    if (null == account) {
      return { ok: false, why: 'no-account' }
    }

    let oref = null == account.oref ? account.org_id : account.oref
    let org_id = null == account.org_id ? account.oref : account.org_id

    if (null == org_id) {
      return { ok: false, why: 'no-org' }
    }

    let name = account.name

    if (null == name || '' == name) {
      return { ok: false, why: 'no-name' }
    }

    let path =
      ('string' === typeof account.path
        ? account.path.split('/')
        : account.path) || []
    let pathParts = Array(options.path.partSize)
      .fill(null)
      .reduce(
        (a: { [key: string]: string }, _: string, i: number) => (
          (a['path' + i] = null == path[i] ? '' : path[i]),
          a
        ),
        {} as { [key: string]: string },
      )

    let aref = oref + '/' + path.join('/') + '/' + name

    let normal = account.normal
    if ('credit' !== normal && 'debit' !== normal) {
      return { ok: false, why: 'invalid-normal' }
    }

    const type = account.type
    if (!isValidAccountType(type)) {
      return { ok: false, why: 'invalid-account-type' }
    }

    let accountEnt = await seneca
      .entity<AccountEntity>(accountCanon)
      .data$({
        id$: account.id$,
        ...pathParts,
        org_id,
        oref,
        aref,
        path,
        name,
        normal,
        // Only store type when the caller sent one; never default it.
        ...(null == type ? {} : { type }),
      })
      .save$()

    return { ok: true, account: accountEnt.data$(false) }
  }

  async function msgGetAccount(
    this: LedgerSeneca,
    msg: GetAccountInput,
  ): Promise<GetAccountResult | InvalidResult> {
    const seneca = this

    let accountEnt = await getAccount(seneca, accountCanon, msg)

    if (null == accountEnt) {
      return { ok: false, why: 'account-not-found' }
    }

    return { ok: true, account: accountEnt.data$(false) }
  }

  async function msgListAccount(
    this: LedgerSeneca,
    msg: ListAccountInput,
  ): Promise<ListAccountResult> {
    const seneca = this

    let org_id = null == msg.org_id ? msg.oref : msg.org_id

    let q: { org_id?: string } = {}
    if (null != org_id) {
      q.org_id = org_id
    }

    const list = (
      await seneca.entity<AccountEntity>(accountCanon).list$(q)
    ).map((ent) => ent.data$(false))
    return { ok: true, q, list }
  }

  // An absent type is valid (treated as permanent); otherwise it must be
  // one of the known account types.
  function isValidAccountType(type: unknown): boolean {
    return null == type || 'temporary' === type || 'permanent' === type
  }

  async function msgUpdateAccount(
    this: LedgerSeneca,
    msg: UpdateAccountInput,
  ): Promise<UpdateAccountResult | InvalidResult> {
    const seneca = this

    let accountEnt = await getAccount(seneca, accountCanon, msg)

    if (null == accountEnt) {
      return { ok: false, why: 'account-not-found' }
    }

    if (null == msg.account) {
      return { ok: false, why: 'no-account-update' }
    }

    // Reject before touching the entity so an invalid type leaves the
    // account unchanged. Updating the type never touches entries.
    if (!isValidAccountType(msg.account.type)) {
      return { ok: false, why: 'invalid-account-type' }
    }

    // As in create:account, a null or undefined type means "no type" and is
    // never stored, so an existing type is kept.
    const { type, ...otherFields } = msg.account
    await accountEnt.data$(null == type ? otherFields : msg.account).save$()

    return { ok: true, account: accountEnt.data$(false) }
  }

  // TODO: save to ledger/balance by book, default but optional
  async function msgBalanceAccount(
    this: LedgerSeneca,
    msg: BalanceAccountInput,
  ): Promise<BalanceAccountResult | InvalidResult> {
    const seneca = this

    let accountEnt = await getAccount(seneca, accountCanon, msg)

    if (null == accountEnt) {
      return { ok: false, why: 'account-not-found' }
    }

    let bookEnt = await getBook(seneca, bookCanon, msg)

    if (null == bookEnt) {
      return { ok: false, why: 'book-not-found' }
    }

    let cq = {
      credit_id: accountEnt.id,
      book_id: bookEnt.id,
    }

    let dq = {
      debit_id: accountEnt.id,
      book_id: bookEnt.id,
    }

    let credits = await seneca.entity<CreditEntity>(creditCanon).list$(cq)
    let debits = await seneca.entity<DebitEntity>(debitCanon).list$(dq)

    if (true === msg.pre_closing) {
      credits = excludeClosingEntries(credits)
      debits = excludeClosingEntries(debits)
    }

    let totals = calcTotals(accountEnt, credits, debits)
    const currUnixTime = Date.now()

    let out: BalanceAccountResult = {
      ok: true,
      ...totals,
      account_id: accountEnt.id,
      aref: accountEnt.aref,
      book_id: bookEnt.id,
      bref: bookEnt.bref,
      start: bookEnt.start,
      end: bookEnt.end,
      creditCount: credits.length,
      debitCount: debits.length,
      normal: accountEnt.normal,
      when: currUnixTime,
      date: formatDateToYYYYMMDD(currUnixTime),
      time: timestamp2timestr(currUnixTime),
    }

    return out
  }

  async function msgExportAccountCSV(
    this: LedgerSeneca,
    msg: ExportAccountCSVInput,
  ): Promise<ExportAccountCSVResult | InvalidResult> {
    const seneca = this

    const [accountEnt, bookEnt] = await Promise.all([
      getAccount(seneca, accountCanon, msg),
      getBook(seneca, bookCanon, msg),
    ])

    if (!accountEnt) {
      return { ok: false, why: 'account-not-found' }
    }

    if (!bookEnt) {
      return { ok: false, why: 'book-not-found' }
    }

    const [balanceResult, entriesResult]: [
      BalanceAccountResult | InvalidResult,
      ListEntryResult | InvalidResult,
    ] = await Promise.all([
      seneca.post('biz:ledger,balance:account', {
        account_id: accountEnt.id,
        book_id: bookEnt.id,
      }),
      seneca.post('biz:ledger,list:entry', {
        oref: accountEnt.oref,
        book_id: bookEnt.id,
        account_id: accountEnt.id,
      }),
    ])

    if (!balanceResult.ok) {
      return {
        ok: false,
        why: 'balance-calculation-failed',
        error: balanceResult,
      }
    }

    if (!entriesResult.ok) {
      return { ok: false, why: 'entries-fetch-failed', error: entriesResult }
    }

    const entries = processEntries(
      entriesResult,
      bookEnt.start,
      accountEnt.normal,
    )

    const csvContent = generateAccountCSV(
      accountEnt,
      bookEnt,
      entries,
      balanceResult,
    )

    let closingBalance = 0
    if (accountEnt.name !== 'Opening Balance' && entries.length > 0) {
      const closingEntry = entries.find((entry) => entry.kind === 'closing')
      closingBalance = closingEntry ? closingEntry.val : 0
    }

    return {
      ok: true,
      account_id: accountEnt.id,
      aref: accountEnt.aref,
      normal: accountEnt.normal,
      book_id: bookEnt.id,
      bref: bookEnt.bref,
      content: csvContent,
      entry_count: entries.length,
      final_balance: balanceResult.balance,
      closing_balance: closingBalance,
    }
  }

  // Load and check an equity account the caller named. Never creates one:
  // a missing account is an error, not a cue to fall back to the default.
  async function validateEquityAccount(
    seneca: LedgerSeneca,
    equityAref: string,
    obAref: string,
    closingAccountId?: string,
  ): Promise<
    { ok: true; account: SenecaEntity<AccountEntity> } | InvalidResult
  > {
    const equityEnt = await getAccount(seneca, accountCanon, {
      aref: equityAref,
    })

    if (null == equityEnt) {
      return { ok: false, why: 'equity-account-not-found' }
    }

    // Absent type means permanent, so only an explicit 'temporary' fails.
    if ('temporary' === equityEnt.type) {
      return { ok: false, why: 'equity-account-is-temporary' }
    }

    if (equityEnt.aref === obAref) {
      return { ok: false, why: 'equity-account-is-opening-balance' }
    }

    if (null != closingAccountId && equityEnt.id === closingAccountId) {
      return { ok: false, why: 'equity-account-is-closing-target' }
    }

    return { ok: true, account: equityEnt }
  }

  // Load the default equity account, creating it on first use the same way
  // the opening balance account is created.
  async function ensureDefaultEquityAccount(
    seneca: LedgerSeneca,
    org_id: string,
    oref: string,
  ): Promise<{ ok: true; account: AccountEntity } | InvalidResult> {
    const equityEnt = await getAccount(seneca, accountCanon, {
      aref: `${oref}/Equity/Retained Earnings`,
    })

    if (null != equityEnt) {
      return { ok: true, account: equityEnt }
    }

    const createResult: CreateAccountResult | InvalidResult = await seneca.post(
      'biz:ledger,create:account',
      {
        account: {
          org_id,
          oref,
          path: ['Equity'],
          name: 'Retained Earnings',
          normal: 'credit',
        },
      },
    )

    if (!createResult?.ok) {
      return {
        ok: false,
        why: 'equity-account-create-fail',
        error: createResult,
      }
    }

    return { ok: true, account: createResult.account }
  }

  // Move a temporary account's balance into the equity account. Temporary
  // accounts start each period at zero, so nothing is carried into the
  // target book.
  async function closeTemporaryAccount(
    seneca: LedgerSeneca,
    args: {
      accountEnt: AccountEntity
      bookEnt: BookEntity
      targetBookEnt: BookEntity | null
      equityEnt: AccountEntity
      currentBalance: number
      closingDate: number
    },
  ): Promise<ClosedAccount | InvalidResult> {
    const {
      accountEnt,
      bookEnt,
      targetBookEnt,
      equityEnt,
      currentBalance,
      closingDate,
    } = args

    const absBalance = Math.abs(currentBalance)
    const isDebitBalance =
      (accountEnt.normal === 'debit' && currentBalance > 0) ||
      (accountEnt.normal === 'credit' && currentBalance < 0)

    const closingEntry: CreateEntryInput = {
      val: absBalance,
      desc: 'Closing Balance',
      book_id: bookEnt.id,
      date: closingDate,
      kind: 'closing',
      daref: isDebitBalance ? equityEnt.aref : accountEnt.aref,
      caref: isDebitBalance ? accountEnt.aref : equityEnt.aref,
    }

    const closingResult: CreateEntryResult | InvalidResult = await seneca.post(
      'biz:ledger,create:entry',
      closingEntry,
    )

    if (!closingResult || !closingResult.ok) {
      return { ok: false, why: 'closing-entry-failed', error: closingResult }
    }

    const verifyClosingBalance: BalanceAccountResult | InvalidResult =
      await seneca.post('biz:ledger,balance:account', {
        account_id: accountEnt.id,
        book_id: bookEnt.id,
      })

    // The closing entry is saved by now, but the balance reported back
    // must come from a successful check, not be assumed.
    if (!verifyClosingBalance || !verifyClosingBalance.ok) {
      return {
        ok: false,
        why: 'closing-balance-check-failed',
        error: verifyClosingBalance,
      }
    }

    return {
      ok: true,
      account_id: accountEnt.id,
      aref: accountEnt.aref,
      book_id: bookEnt.id,
      bref: bookEnt.bref,
      target_book_id: targetBookEnt?.id,
      target_bref: targetBookEnt?.bref,
      original_balance: currentBalance,
      closing_balance: verifyClosingBalance.balance,
      opening_balance: null,
      opening_balance_aref: null,
      closing_entries: [closingResult],
      opening_entries: [],
      closing_date: closingDate,
    }
  }

  // True when any of the accounts has a non-zero balance in the book, using
  // the same balance close:account will close.
  async function anyNonZeroBalance(
    seneca: LedgerSeneca,
    accounts: AccountEntity[],
    book_id: string,
  ): Promise<boolean> {
    const balances: (BalanceAccountResult | InvalidResult)[] =
      await Promise.all(
        accounts.map((accountEnt) =>
          seneca.post('biz:ledger,balance:account', {
            account_id: accountEnt.id,
            book_id,
          }),
        ),
      )
    return balances.some((result) => result.ok && 0 !== result.balance)
  }

  async function msgCloseAccount(
    this: LedgerSeneca,
    msg: CloseAccountInput,
  ): Promise<ClosedAccount | InvalidResult> {
    const seneca = this

    const [accountEnt, bookEnt] = await Promise.all([
      getAccount(seneca, accountCanon, msg),
      getBook(seneca, bookCanon, msg),
    ])

    if (null == accountEnt) {
      return { ok: false, why: 'account-not-found' }
    }

    if (null == bookEnt) {
      return { ok: false, why: 'book-not-found' }
    }

    if (
      accountEnt.name === 'Opening Balance' &&
      accountEnt.path?.includes('Equity')
    ) {
      return {
        ok: false,
        why: 'cannot-close-opening-balance-account',
      }
    }

    let targetBookEnt: BookEntity | null = null
    if (msg.target_book_id || msg.target_bref) {
      targetBookEnt = await getBook(seneca, bookCanon, {
        book_id: msg.target_book_id,
        bref: msg.target_bref,
      })

      if (null == targetBookEnt) {
        return { ok: false, why: 'target-book-not-found' }
      }
    }

    const obAref =
      msg.opening_balance_aref || `${accountEnt.oref}/Equity/Opening Balance`

    // Check a caller-named equity account before anything is written.
    let namedEquityEnt: AccountEntity | null = null
    if (null != msg.equity_account_aref) {
      const equityCheck = await validateEquityAccount(
        seneca,
        msg.equity_account_aref,
        obAref,
        accountEnt.id,
      )
      if (!equityCheck.ok) {
        return equityCheck
      }
      namedEquityEnt = equityCheck.account
    }

    const balanceResult: BalanceAccountResult | InvalidResult =
      await seneca.post('biz:ledger,balance:account', {
        account_id: accountEnt.id,
        book_id: bookEnt.id,
      })

    if (!balanceResult.ok) {
      return { ok: false, why: 'balance-result-failed', error: balanceResult }
    }

    const closingDate = msg.end || bookEnt.end
    const currentBalance = balanceResult.balance

    if (currentBalance === 0) {
      return {
        ok: true,
        account_id: accountEnt.id,
        aref: accountEnt.aref,
        book_id: bookEnt.id,
        bref: bookEnt.bref,
        target_book_id: targetBookEnt?.id,
        target_bref: targetBookEnt?.bref,
        original_balance: 0,
        closing_balance: 0,
        // Temporary accounts carry nothing forward, so they have no
        // opening balance at all.
        opening_balance: 'temporary' === accountEnt.type ? null : 0,
        opening_balance_aref: null,
        closing_entries: [],
        opening_entries: [],
        closing_date: closingDate,
      }
    }

    if ('temporary' === accountEnt.type) {
      let equityEnt = namedEquityEnt
      if (null == equityEnt) {
        const equityResult = await ensureDefaultEquityAccount(
          seneca,
          accountEnt.org_id,
          accountEnt.oref,
        )
        if (!equityResult.ok) {
          return equityResult
        }
        equityEnt = equityResult.account
      }

      return closeTemporaryAccount(seneca, {
        accountEnt,
        bookEnt,
        targetBookEnt,
        equityEnt,
        currentBalance,
        closingDate,
      })
    }

    let obEnt: AccountEntity | null = await getAccount(seneca, accountCanon, {
      aref: obAref,
    })

    if (null == obEnt) {
      const createResult: CreateAccountResult | InvalidResult =
        await seneca.post('biz:ledger,create:account', {
          account: {
            org_id: accountEnt.org_id,
            oref: accountEnt.oref,
            path: ['Equity'],
            name: 'Opening Balance',
            normal: 'credit',
          },
        })

      if (!createResult?.ok) {
        return {
          ok: false,
          why: 'opening-balance-create-fail',
          error: createResult,
        }
      }

      obEnt = createResult.account
    }

    const absBalance = Math.abs(currentBalance)
    const isDebitBalance =
      (accountEnt.normal === 'debit' && currentBalance > 0) ||
      (accountEnt.normal === 'credit' && currentBalance < 0)

    const baseEntry = {
      val: absBalance,
    }

    const entryPromises: Promise<CreateEntryResult | InvalidResult>[] = []

    const closingEntry: CreateEntryInput = {
      ...baseEntry,
      desc: 'Closing Balance',
      book_id: bookEnt.id,
      date: closingDate,
      kind: 'closing',
      daref: isDebitBalance ? obEnt.aref : accountEnt.aref,
      caref: isDebitBalance ? accountEnt.aref : obEnt.aref,
    }
    entryPromises.push(seneca.post('biz:ledger,create:entry', closingEntry))

    if (targetBookEnt) {
      const openingEntry: CreateEntryInput = {
        ...baseEntry,
        desc: 'Opening Balance',
        book_id: targetBookEnt.id,
        date: targetBookEnt.start,
        kind: 'opening',
        daref: isDebitBalance ? accountEnt.aref : obEnt.aref,
        caref: isDebitBalance ? obEnt.aref : accountEnt.aref,
      }
      entryPromises.push(seneca.post('biz:ledger,create:entry', openingEntry))
    }

    const results = await Promise.all(entryPromises)

    const closingResult = results[0]
    const openingResult = results[1]

    if (!closingResult || !closingResult.ok) {
      return { ok: false, why: 'closing-entry-failed', error: closingResult }
    }

    if (openingResult && !openingResult.ok) {
      return { ok: false, why: 'opening-entry-failed', error: openingResult }
    }

    const verifyPromises: Promise<BalanceAccountResult | InvalidResult>[] = [
      seneca.post('biz:ledger,balance:account', {
        account_id: accountEnt.id,
        book_id: bookEnt.id,
      }),
    ]

    if (targetBookEnt) {
      verifyPromises.push(
        seneca.post('biz:ledger,balance:account', {
          account_id: accountEnt.id,
          book_id: targetBookEnt.id,
        }),
      )
    }

    const [verifyClosingBalance, verifyOpeningBalance] =
      await Promise.all(verifyPromises)

    // The closing (and opening) entries are saved by now, but the balances
    // reported back must come from a successful check, not be assumed.
    if (!verifyClosingBalance || !verifyClosingBalance.ok) {
      return {
        ok: false,
        why: 'closing-balance-check-failed',
        error: verifyClosingBalance,
      }
    }

    if (verifyOpeningBalance && !verifyOpeningBalance.ok) {
      return {
        ok: false,
        why: 'opening-balance-check-failed',
        error: verifyOpeningBalance,
      }
    }

    return {
      ok: true,
      account_id: accountEnt.id,
      aref: accountEnt.aref,
      book_id: bookEnt.id,
      bref: bookEnt.bref,
      target_book_id: targetBookEnt?.id,
      target_bref: targetBookEnt?.bref,
      original_balance: currentBalance,
      closing_balance: verifyClosingBalance.balance,
      opening_balance: verifyOpeningBalance?.balance || null,
      opening_balance_aref: obEnt.aref,
      closing_entries: [closingResult],
      opening_entries: openingResult ? [openingResult] : [],
      closing_date: closingDate,
    }
  }

  async function msgCreateBook(
    this: LedgerSeneca,
    msg: CreateBookInput,
  ): Promise<CreateBookResult | InvalidResult> {
    const seneca = this

    let book = msg.book

    if (null == book) {
      return { ok: false, why: 'no-book' }
    }

    let start = book.start
    if (null == start) {
      return { ok: false, why: 'no-start' }
    }

    let oref = null == book.oref ? book.org_id : book.oref
    let org_id = null == book.org_id ? book.oref : book.org_id

    if (null == org_id) {
      return { ok: false, why: 'no-org' }
    }

    let end = book.end || -1
    let time = book.time || { kind: 'basic' }

    let name = book.name
    if (null == name || '' == name) {
      return { ok: false, why: 'no-name' }
    }

    let bref = oref + '/' + name + '/' + start

    let bookEnt = await seneca
      .entity<BookEntity>(bookCanon)
      .data$({
        id$: book.id$,
        org_id,
        oref,
        bref,
        name,
        start,
        end,
        time,
      })
      .save$()

    return { ok: true, book: bookEnt.data$(false) }
  }

  async function msgGetBook(
    this: LedgerSeneca,
    msg: GetBookInput,
  ): Promise<GetBookResult | InvalidResult> {
    const seneca = this

    let bookEnt = await getBook(seneca, bookCanon, msg)

    if (null == bookEnt) {
      return { ok: false, why: 'book-not-found' }
    }

    return { ok: true, book: bookEnt.data$(false) }
  }

  async function msgListBook(
    this: LedgerSeneca,
    msg: ListBookInput,
  ): Promise<ListBookResult> {
    const seneca = this

    let org_id = null == msg.org_id ? msg.oref : msg.org_id

    let q: { org_id?: string } = {}
    if (null != org_id) {
      q.org_id = org_id
    }

    const list = (await seneca.entity<BookEntity>(bookCanon).list$(q)).map(
      (ent) => ent.data$(false),
    )

    return { ok: true, q, list }
  }

  async function msgExportBookCSV(
    this: LedgerSeneca,
    msg: ExportBookCSVInput,
  ): Promise<ExportBookCSVResult | InvalidResult> {
    const seneca = this

    const bookEnt = await getBook(seneca, bookCanon, msg)

    if (!bookEnt) {
      return { ok: false, why: 'book-not-found' }
    }

    const [allCredits, allDebits] = await Promise.all([
      seneca.entity<CreditEntity>(creditCanon).list$({
        book_id: bookEnt.id,
        fields$: ['credit_id', 'caref'],
      }),
      seneca.entity<DebitEntity>(debitCanon).list$({
        book_id: bookEnt.id,
        fields$: ['debit_id', 'daref'],
      }),
    ])

    const accountIds: string[] = [
      ...new Set([
        ...allCredits.map((entry) => entry.credit_id),
        ...allDebits.map((entry) => entry.debit_id),
      ]),
    ]

    if (accountIds.length === 0) {
      return {
        ok: true,
        book_id: bookEnt.id,
        bref: bookEnt.bref,
        note: 'No accounts found in this book',
        total_accounts: 0,
        successful_exports: 0,
        failed_exports: 0,
        exports: [],
      }
    }

    const accountPromises = accountIds.map((accountId) =>
      getAccount(seneca, accountCanon, { account_id: accountId }),
    )
    const accounts = await Promise.all(accountPromises)

    const validAccounts = accounts
      .filter(
        (acc): acc is SenecaEntity<AccountEntity> =>
          acc !== null && acc.aref !== `${bookEnt.oref}/Equity/Opening Balance`,
      )
      .sort(
        (a, b) =>
          a.normal.localeCompare(b.normal, 'en') ||
          a.name.localeCompare(b.name, 'en') ||
          a.aref.localeCompare(b.aref, 'en'),
      )

    if (validAccounts.length === 0) {
      return {
        ok: true,
        book_id: bookEnt.id,
        bref: bookEnt.bref,
        note: 'No valid accounts found',
        total_accounts: 0,
        successful_exports: 0,
        failed_exports: 0,
        exports: [],
      }
    }

    const batchSize = msg.batch_size || 5
    const exportResults: AccountExportItem[] = []
    let successfulExports = 0
    let failedExports = 0

    for (let i = 0; i < validAccounts.length; i += batchSize) {
      const batch = validAccounts.slice(i, i + batchSize)

      const exportPromises = batch.map((accountEnt) =>
        seneca.post('biz:ledger,export:account,format:csv', {
          account_id: accountEnt.id,
          book_id: bookEnt.id,
        }),
      )

      const batchResults = await Promise.all(exportPromises)

      batchResults.forEach((exportResult, idx) => {
        const accountEnt = batch[idx]!

        exportResults.push({
          account_id: accountEnt.id,
          aref: accountEnt.aref,
          name: accountEnt.name,
          result: exportResult,
        })

        if (exportResult.ok) {
          successfulExports++
        } else {
          failedExports++
        }
      })
    }

    const summaryResult = await generateBookSummaryCSV(
      bookEnt,
      exportResults.filter((r) => r.result.ok),
    )

    return {
      ok: failedExports === 0,
      book_id: bookEnt.id,
      bref: bookEnt.bref,
      book_name: bookEnt.name,
      total_accounts: validAccounts.length,
      successful_exports: successfulExports,
      failed_exports: failedExports,
      exports: exportResults,
      summary: summaryResult,
    }
  }

  async function msgCloseBook(
    this: LedgerSeneca,
    msg: CloseBookInput,
  ): Promise<ClosedBook | InvalidResult> {
    const seneca = this

    const bookEnt = await getBook(seneca, bookCanon, msg)

    if (null == bookEnt) {
      return { ok: false, why: 'book-not-found' }
    }

    if (bookEnt.closed === true) {
      return { ok: false, why: 'book-already-closed' }
    }

    let targetBookEnt: BookEntity | null = null

    if (msg.target_book_id || msg.target_bref) {
      targetBookEnt = await getBook(seneca, bookCanon, {
        book_id: msg.target_book_id,
        bref: msg.target_bref,
      })

      if (null == targetBookEnt) {
        return { ok: false, why: 'target-book-not-found' }
      }
    }

    const obAref =
      msg.opening_balance_aref || `${bookEnt.oref}/Equity/Opening Balance`

    // Check a caller-named equity account before anything is written.
    let equityAccountId: string | undefined
    if (null != msg.equity_account_aref) {
      const equityCheck = await validateEquityAccount(
        seneca,
        msg.equity_account_aref,
        obAref,
      )
      if (!equityCheck.ok) {
        return equityCheck
      }
      equityAccountId = equityCheck.account.id
    }

    const [allCredits, allDebits] = await Promise.all([
      seneca
        .entity<CreditEntity>(creditCanon)
        .list$({ book_id: bookEnt.id, fields$: ['credit_id'] }),
      seneca
        .entity<DebitEntity>(debitCanon)
        .list$({ book_id: bookEnt.id, fields$: ['debit_id'] }),
    ])

    const accountIds: string[] = [
      ...new Set([
        ...allCredits.map((entry) => entry.credit_id),
        ...allDebits.map((entry) => entry.debit_id),
      ]),
    ]

    if (bookEnt.end <= 0) {
      bookEnt.end = msg.end || formatDateToYYYYMMDD(Date.now())
    }

    if (accountIds.length === 0) {
      bookEnt.closed = true
      await bookEnt.save$()

      return {
        ok: true,
        book_id: bookEnt.id,
        bref: bookEnt.bref,
        target_book_id: targetBookEnt?.id,
        target_bref: targetBookEnt?.bref,
        note: 'No account entries in this book',
        account_closures: [],
        summary: {
          total_accounts: 0,
          successful_closures: 0,
          failed_closures: 0,
          total_balance_transferred: 0,
          all_accounts_zeroed: true,
        },
        op_balance_check: null,
        closure_successful: true,
      }
    }

    let obEnt: AccountEntity | null = await getAccount(seneca, accountCanon, {
      aref: obAref,
    })

    if (null == obEnt) {
      const createResult: CreateAccountResult | InvalidResult =
        await seneca.post('biz:ledger,create:account', {
          account: {
            org_id: bookEnt.org_id,
            oref: bookEnt.oref,
            path: ['Equity'],
            name: 'Opening Balance',
            normal: 'credit',
          },
        })

      if (!createResult?.ok) {
        return {
          ok: false,
          why: 'opening-balance-create-fail',
          error: createResult,
        }
      }

      obEnt = createResult.account
    }

    const accountPromises = accountIds.map((accountId) =>
      getAccount(seneca, accountCanon, { account_id: accountId }),
    )
    const accounts = await Promise.all(accountPromises)
    const accountsToClose = accounts.filter(
      (acc): acc is SenecaEntity<AccountEntity> =>
        acc !== null && acc.aref !== obAref,
    )

    if (accountsToClose.length === 0) {
      bookEnt.closed = true
      await bookEnt.save$()

      return {
        ok: true,
        book_id: bookEnt.id,
        bref: bookEnt.bref,
        target_book_id: targetBookEnt?.id,
        target_bref: targetBookEnt?.bref,
        note: 'No accounts to close in this book',
        account_closures: [],
        summary: {
          total_accounts: 0,
          successful_closures: 0,
          failed_closures: 0,
          total_balance_transferred: 0,
          all_accounts_zeroed: true,
        },
        op_balance_check: null,
        closure_successful: true,
      }
    }

    const batchSize = msg.batch_size || 5
    const accountClosures: AccountClosureItem[] = []
    let successfulClosures = 0
    let failedClosures = 0
    let totalBalanceTransferred = 0

    // Close a list of accounts in parallel batches of batchSize, recording
    // each result.
    const closeInBatches = async (list: AccountEntity[]) => {
      for (let i = 0; i < list.length; i += batchSize) {
        const batch = list.slice(i, i + batchSize)

        const closurePromises = batch.map((accountEnt) =>
          seneca.post('biz:ledger,close:account', {
            account_id: accountEnt.id,
            book_id: bookEnt.id,
            target_book_id: targetBookEnt?.id,
            target_bref: targetBookEnt?.bref,
            end: bookEnt.end,
            opening_balance_aref: obAref,
            ...(null == equityAccountId || accountEnt.id === equityAccountId
              ? {}
              : { equity_account_aref: msg.equity_account_aref }),
          }),
        )

        const batchResults = await Promise.all(closurePromises)

        batchResults.forEach((closeResult, idx) => {
          const accountEnt = batch[idx]!

          accountClosures.push({
            account_id: accountEnt.id,
            result: closeResult,
          })

          if (closeResult.ok) {
            successfulClosures++
            totalBalanceTransferred += Math.abs(
              closeResult.original_balance || 0,
            )
          } else {
            failedClosures++
          }
        })
      }
    }

    // Temporary accounts close into the equity account, so they must all be
    // closed before the equity account is carried forward. The equity
    // account is held back and closed on its own, after everything else.
    const equityAref =
      msg.equity_account_aref || `${bookEnt.oref}/Equity/Retained Earnings`
    const isEquity = (acc: AccountEntity) => acc.aref === equityAref

    const temporaryAccounts = accountsToClose.filter(
      (acc) => !isEquity(acc) && 'temporary' === acc.type,
    )
    const permanentAccounts = accountsToClose.filter(
      (acc) => !isEquity(acc) && 'temporary' !== acc.type,
    )

    // Create the default equity account once, before the temporary accounts
    // close in parallel: otherwise each parallel close:account finds none
    // and creates its own. A named equity account was validated above and
    // is never created; nor is the default when nothing will close into it.
    if (
      null == msg.equity_account_aref &&
      (await anyNonZeroBalance(seneca, temporaryAccounts, bookEnt.id))
    ) {
      const equityResult = await ensureDefaultEquityAccount(
        seneca,
        bookEnt.org_id,
        bookEnt.oref,
      )
      if (!equityResult.ok) {
        return equityResult
      }
    }

    await closeInBatches(temporaryAccounts)
    await closeInBatches(permanentAccounts)

    // Load the equity account only now: the temporary closings may have
    // created it, or given it its first entries in this book.
    let totalAccounts = temporaryAccounts.length + permanentAccounts.length
    const equityEnt = await getAccount(seneca, accountCanon, {
      aref: equityAref,
    })
    if (null != equityEnt && equityEnt.aref !== obAref) {
      const hadEntries = accountsToClose.some(isEquity)
      const hasEntries =
        hadEntries ||
        0 <
          (
            await seneca.entity<CreditEntity>(creditCanon).list$({
              book_id: bookEnt.id,
              credit_id: equityEnt.id,
              limit$: 1,
            })
          ).length +
            (
              await seneca.entity<DebitEntity>(debitCanon).list$({
                book_id: bookEnt.id,
                debit_id: equityEnt.id,
                limit$: 1,
              })
            ).length

      if (hasEntries) {
        await closeInBatches([equityEnt])
        totalAccounts++
      }
    }

    let obCheck: OpeningBalanceCheck | null = null

    if (targetBookEnt) {
      const obBalanceResult: BalanceAccountResult | InvalidResult =
        await seneca.post('biz:ledger,balance:account', {
          aref: obAref,
          book_id: targetBookEnt.id,
        })

      if (obBalanceResult.ok) {
        obCheck = {
          aref: obAref,
          balance: obBalanceResult.balance,
          creditTotal: obBalanceResult.creditTotal,
          debitTotal: obBalanceResult.debitTotal,
          balanced: Math.abs(obBalanceResult.balance) < 0.01,
        }
      }
    }

    const allAccZeroed = accountClosures.every(
      (ac) => ac.result.ok && ac.result.closing_balance === 0,
    )
    const closureSuccessful = failedClosures === 0 && allAccZeroed

    const outClosure: ClosedBook = {
      ok: true,
      book_id: bookEnt.id,
      bref: bookEnt.bref,
      target_book_id: targetBookEnt?.id,
      target_bref: targetBookEnt?.bref,
      closing_date: bookEnt.end,
      account_closures: accountClosures,
      summary: {
        total_accounts: totalAccounts,
        successful_closures: successfulClosures,
        failed_closures: failedClosures,
        total_balance_transferred: totalBalanceTransferred,
        all_accounts_zeroed: allAccZeroed,
      },
      op_balance_check: obCheck,
      closure_successful: closureSuccessful,
    }

    if (!closureSuccessful) {
      outClosure.ok = false
      outClosure.note = 'Book closure failed'
      return outClosure
    }

    bookEnt.closed = true
    await bookEnt.save$()

    return outClosure
  }

  async function msgUpdateBook(
    this: LedgerSeneca,
    msg: UpdateBookInput,
  ): Promise<UpdateBookResult | InvalidResult> {
    const seneca = this

    let bookEnt = await getBook(seneca, bookCanon, msg)

    if (null == bookEnt) {
      return { ok: false, why: 'book-not-found' }
    }

    if (null == msg.book) {
      return { ok: false, why: 'no-book-update' }
    }

    await bookEnt.data$(msg.book).save$()

    return { ok: true, book: bookEnt.data$(false) }
  }

  async function msgListBalance(this: LedgerSeneca, _msg: ListBalanceInput) {
    // TODO: list ledger/balance for book
  }

  async function msgBalanceBook(this: LedgerSeneca, _msg: BalanceBookInput) {
    // TODO: for all accounts in book (from entries), balance account,
    // and save to ledger/balance
  }

  // TODO: mark ledger/balance stale
  async function msgCreateEntry(
    this: LedgerSeneca,
    msg: CreateEntryInput,
  ): Promise<CreateEntryResult | InvalidResult> {
    const seneca = this

    let debit: EntryAccountRef = msg.debit || { aref: msg.daref }
    let credit: EntryAccountRef = msg.credit || { aref: msg.caref }

    let bookEnt = await getBook(seneca, bookCanon, msg)

    if (null == bookEnt) {
      return { ok: false, why: 'book-not-found' }
    }

    if (bookEnt.closed) {
      return { ok: false, why: 'book-closed' }
    }

    // end <= 0 is the sentinel for an open-ended (ongoing) book: only the
    // start bound applies until the book is given a real end date.
    if (
      bookEnt.start > msg.date ||
      (bookEnt.end > 0 && bookEnt.end < msg.date)
    ) {
      return { ok: false, why: 'invalid-entry-period' }
    }

    let debitAccountEnt = await getAccount(seneca, accountCanon, {
      ...debit,
    })

    if (null == debitAccountEnt) {
      return { ok: false, why: 'debit-account-not-found' }
    }

    let creditAccountEnt = await getAccount(seneca, accountCanon, {
      ...credit,
    })

    if (null == creditAccountEnt) {
      return { ok: false, why: 'credit-account-not-found' }
    }

    let val = msg.val

    if (null == val) {
      return { ok: false, why: 'no-val' }
    }

    // If derived from a base currency
    let baseval = msg.baseval || -1
    let basecur = msg.basecur || '---' // currency code, EUR, GBP, USD, etc
    let baserate = msg.baserate || 0

    let desc = msg.desc

    if (null == desc || '' === desc) {
      return { ok: false, why: 'no-desc' }
    }

    let date = msg.date

    if (null == date) {
      return { ok: false, why: 'no-date' }
    }

    let kind: EntryKind = msg.kind || 'standard'

    // custom data
    let custom = msg.custom || {}

    let customFields = 'object' === typeof msg.entry ? msg.entry : {}

    let sharedEntry = {
      ...customFields,
      id$: msg.id,
      ref: makeRef(),
      val,
      desc,
      kind,
      oref: bookEnt.oref,
      org_id: bookEnt.org_id,
      bref: bookEnt.bref,
      book_id: bookEnt.id,
      custom,
      date,
      baseval,
      basecur,
      baserate,
    }

    let creditEntry = {
      ...sharedEntry,
      credit_id: creditAccountEnt.id,
      caref: creditAccountEnt.aref,
    }

    let creditEnt = await seneca
      .entity<CreditEntity>(creditCanon)
      .data$(creditEntry)
      .save$()

    // The debit entry shares the credit entry's id.
    const debitEntry = {
      ...sharedEntry,
      id$: creditEnt.id,
      debit_id: debitAccountEnt.id,
      daref: debitAccountEnt.aref,
    }

    let debitEnt = await seneca
      .entity<DebitEntity>(debitCanon)
      .data$(debitEntry)
      .save$()

    return {
      ok: true,
      credit: creditEnt.data$(false),
      debit: debitEnt.data$(false),
    }
  }

  async function msgVoidEntry(this: LedgerSeneca, _msg: VoidEntryInput) {
    // TODO: generate counter entries
  }

  async function msgListEntry(
    this: LedgerSeneca,
    msg: ListEntryInput,
  ): Promise<ListEntryResult | InvalidResult> {
    const seneca = this

    // Copy the caller's filter so it is not mutated (and so a frozen q works).
    let q: EntityQuery = { ...msg.q }

    if (null == msg.oref) {
      return { ok: false, why: 'org-required' }
    }

    q.oref = msg.oref

    let bookEnt = await getBook(seneca, bookCanon, msg)

    if (null == bookEnt && (null != msg.bref || null != msg.book_id)) {
      return { ok: false, why: 'book-not-found' }
    }

    if (null != bookEnt) {
      q.book_id = bookEnt.id
    }

    let accountEnt = await getAccount(seneca, accountCanon, msg)

    let credits: CreditEntity[] = []
    let cq: EntityQuery = { ...q }
    if (null != accountEnt) {
      cq.credit_id = accountEnt.id
    }
    if (null == msg.credit || !!msg.credit) {
      credits = (await seneca.entity<CreditEntity>(creditCanon).list$(cq)).map(
        (entry) => entry.data$(false),
      )
    }

    let debits: DebitEntity[] = []
    let dq: EntityQuery = { ...q }
    if (null != accountEnt) {
      dq.debit_id = accountEnt.id
    }
    if (null == msg.debit || !!msg.debit) {
      debits = (await seneca.entity<DebitEntity>(debitCanon).list$(dq)).map(
        (entry) => entry.data$(false),
      )
    }

    let totals = calcTotals(accountEnt, credits, debits)

    let out: ListEntryResult = {
      ok: true,
      ...totals,
      credits,
      debits,
      cq,
      dq,
    }

    return out
  }
}

async function getBook(
  seneca: LedgerSeneca,
  bookCanon: string,
  msg: BookIdentifier,
): Promise<SenecaEntity<BookEntity> | null> {
  let bookEnt: SenecaEntity<BookEntity> | null = null

  if (null != msg.bref) {
    bookEnt = await seneca
      .entity<BookEntity>(bookCanon)
      .load$({ bref: msg.bref })
  }

  if (null == bookEnt && null != msg.id) {
    bookEnt = await seneca.entity<BookEntity>(bookCanon).load$(msg.id)
  }

  if (null == bookEnt && null != msg.book_id) {
    bookEnt = await seneca.entity<BookEntity>(bookCanon).load$(msg.book_id)
  }

  return bookEnt
}

async function getAccount(
  seneca: LedgerSeneca,
  accountCanon: string,
  msg: AccountIdentifier,
): Promise<SenecaEntity<AccountEntity> | null> {
  let accountEnt: SenecaEntity<AccountEntity> | null = null
  if (null != msg.aref) {
    accountEnt = await seneca
      .entity<AccountEntity>(accountCanon)
      .load$({ aref: msg.aref })
  }
  if (null == accountEnt && null != msg.id) {
    accountEnt = await seneca.entity<AccountEntity>(accountCanon).load$(msg.id)
  }
  if (null == accountEnt && null != msg.account_id) {
    accountEnt = await seneca
      .entity<AccountEntity>(accountCanon)
      .load$(msg.account_id)
  }

  return accountEnt
}

// Drop closing entries so a closed period can be reported as it stood
// before closing. Opening and standard entries are kept.
function excludeClosingEntries<T extends { kind?: EntryKind }>(
  entries: T[],
): T[] {
  return entries.filter((entry) => entry.kind !== 'closing')
}

function calcTotals(
  accountEnt: AccountEntity | null,
  creditEnts: CreditEntity[],
  debitEnts: DebitEntity[],
): BalanceTotals {
  let creditTotal = creditEnts
    .map((entry) => entry.val)
    .reduce((total, val) => val + total, 0)

  let debitTotal = debitEnts
    .map((entry) => entry.val)
    .reduce((total, val) => val + total, 0)

  let balance = accountEnt
    ? 'credit' === accountEnt.normal
      ? creditTotal - debitTotal
      : debitTotal - creditTotal
    : undefined

  return {
    creditTotal,
    debitTotal,
    balance: balance ?? 0,
  }
}

// 1748459422656 -> 20250528
function formatDateToYYYYMMDD(unixTime: number): number {
  const date = new Date(unixTime)
  let year = date.getUTCFullYear()

  if (year <= 1970) {
    throw new Error('invalid-time')
  }

  let month = (date.getUTCMonth() + 1).toString().padStart(2, '0')
  let day = date.getUTCDate().toString().padStart(2, '0')

  return Number(`${year}${month}${day}`)
}

// 1748459422656 -> '191022'. Returned as a zero-padded 'HHMMSS' string:
// times before 10:00 (e.g. '090503') lose their leading zero — and meaning —
// when coerced to a number, so the clock value must stay a string.
function timestamp2timestr(unixTime: number): string {
  const date = new Date(unixTime)

  return (
    date.getUTCHours().toString().padStart(2, '0') +
    date.getUTCMinutes().toString().padStart(2, '0') +
    date.getUTCSeconds().toString().padStart(2, '0')
  )
}

function processEntries(
  entriesResult: ListEntryResult,
  bookStart: number,
  accountNormal: DC,
): ProcessedEntry[] {
  const entries: ProcessedEntry[] = []

  entriesResult.credits.forEach((credit) => {
    entries.push({
      date: credit.date || bookStart,
      desc: credit.desc,
      type: 'credit',
      val: credit.val,
      ref: credit.ref,
      kind: credit.kind || 'standard',
    })
  })

  entriesResult.debits.forEach((debit) => {
    entries.push({
      date: debit.date || bookStart,
      desc: debit.desc,
      type: 'debit',
      val: debit.val,
      ref: debit.ref,
      kind: debit.kind || 'standard',
    })
  })

  return entries.sort((a, b) => {
    if (a.date !== b.date) {
      return a.date - b.date
    }

    if (a.kind === 'opening' && b.kind !== 'opening') return -1
    if (a.kind !== 'opening' && b.kind === 'opening') return 1

    if (accountNormal === 'debit') {
      if (a.type === 'debit' && b.type === 'credit') return -1
      if (a.type === 'credit' && b.type === 'debit') return 1
    } else if (accountNormal === 'credit') {
      if (a.type === 'credit' && b.type === 'debit') return -1
      if (a.type === 'debit' && b.type === 'credit') return 1
    }

    return 0
  })
}

function generateAccountCSV(
  accountEnt: AccountEntity,
  bookEnt: BookEntity,
  entries: ProcessedEntry[],
  balanceResult: BalanceAccountResult,
): string {
  let csv = `# ${accountEnt.name} - ${bookEnt.name} - ${bookEnt.oref}\n`
  csv += 'Date,Description,Debit,Credit,Balance\n'

  let runningBalance = 0

  const openingEntry = entries.find((e) => e.kind === 'opening')

  const isDebit = accountEnt.normal === 'debit'
  if (openingEntry) {
    if (isDebit) {
      runningBalance =
        openingEntry.type === 'debit' ? openingEntry.val : -openingEntry.val
    } else {
      runningBalance =
        openingEntry.type === 'credit' ? openingEntry.val : -openingEntry.val
    }

    csv += `${bookEnt.start},${'Opening Balance'},${
      runningBalance > 0 && isDebit ? runningBalance : ''
    },${
      runningBalance > 0 && !isDebit ? runningBalance : ''
    },${runningBalance}\n`
  }

  entries.forEach((entry) => {
    if (entry.kind === 'opening') return

    const dateStr = entry.date
    const debitVal = entry.type === 'debit' ? entry.val : ''
    const creditVal = entry.type === 'credit' ? entry.val : ''

    if (isDebit) {
      runningBalance += entry.type === 'debit' ? entry.val : -entry.val
    } else {
      runningBalance += entry.type === 'credit' ? entry.val : -entry.val
    }

    csv += `${dateStr},${entry.desc},${debitVal},${creditVal},${runningBalance}\n`
  })

  if (balanceResult.balance != runningBalance) {
    throw Error('invalid-balance-total')
  }

  if (bookEnt.end == -1) {
    csv += `Total,,,${balanceResult.balance}\n`
  }

  return csv
}

async function generateBookSummaryCSV(
  bookEnt: BookEntity,
  successfulExports: AccountExportItem[],
): Promise<BookSummaryCSVResult> {
  try {
    let summaryContent = `# Book Summary: ${bookEnt.name}\n`
    summaryContent += `# Organization: ${bookEnt.oref}\n`
    summaryContent += `# Period: ${bookEnt.start} to ${
      bookEnt.end === -1 ? 'ongoing' : bookEnt.end
    }\n`
    summaryContent += '\n'
    summaryContent += `Account,Normal Balance,Type,${
      bookEnt.closed ? 'Closing Balance' : 'Total Balance'
    },Entry Count\n`

    successfulExports.forEach((exp) => {
      const result = exp.result as ExportAccountCSVResult
      const accountType = exp.aref.split('/')[1] || 'Unknown'
      summaryContent += `${exp.name},${result.normal},${accountType},${
        bookEnt.closed ? result.closing_balance : result.final_balance
      },${result.entry_count}\n`
    })

    return {
      ok: true,
      content: summaryContent,
    }
  } catch (err: unknown) {
    return {
      ok: false,
      why: 'summary-generation-failed',
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

// Default options.
const defaults: LedgerOptions = {
  debug: false,

  path: {
    partSize: 3,
  },

  entity: {
    base: 'ledger',
  },
}

const plugin: LedgerPlugin = Object.assign(ledger, {
  defaults,
  intern: {
    getBook,
    formatDateToYYYYMMDD,
    timestamp2timestr,
    calcTotals,
  },
})

export default plugin

// Re-export the public types so consumers can
// `import type { ... } from '@seneca/ledger'`.
export type * from './types'

if ('undefined' !== typeof module) {
  module.exports = plugin
}
