/* Copyright © 2026 Seneca Project Contributors, MIT License. */

import type { Instance } from 'seneca'
// Loads the entity members (`entity`, `make$`) that @seneca/entity declares
// on `Instance`.
import type {} from '@seneca/entity'

// ============================================================================
// Base Types
// ============================================================================

/**
 * The Seneca instance, as passed to the plugin by consumers.
 *
 * This alias is the plugin's public `this` type, so any real seneca instance
 * is accepted. Inside the plugin, the instance is used through `LedgerSeneca`
 * instead, which types the members the ledger calls.
 */
export type Seneca = Instance

/**
 * A seneca entity query: field filters plus seneca directives such as
 * `sort$` or `limit$`. Values are `unknown` because callers can filter on any
 * field.
 */
export type EntityQuery = Record<string, unknown>

/** Debit or Credit indicator */
export type DC = 'debit' | 'credit'

/** Entry kind indicator */
export type EntryKind = 'standard' | 'opening' | 'closing'

/** Organization identifier - can use either org_id or oref */
export interface OrgIdentifier {
  org_id?: string // Organization holding the ledger, defined externally
  oref?: string // Organization holding the ledger, defined externally
}

/** Account identifier - can use id, account_id, or aref */
export interface AccountIdentifier {
  id?: string
  account_id?: string
  aref?: string // Account ref: oref/account-name/account-start
}

/** Book identifier - can use id, book_id, or bref */
export interface BookIdentifier {
  id?: string
  book_id?: string
  bref?: string // Book ref: oref/book-name/book-start
}

// ============================================================================
// Entity Types
// ============================================================================

/**
 * A loaded seneca entity: the record's fields plus the entity methods the
 * ledger calls. `data$(false)` returns the plain record.
 */
export type SenecaEntity<T> = T & {
  data$(flag: false): T
  data$(data: Partial<T>): SenecaEntity<T>
  save$(): Promise<SenecaEntity<T>>
}

/** Account type. An account without a type is treated as permanent. */
export type AccountType = 'temporary' | 'permanent'

/** Account entity */
export type AccountEntity = {
  id: string
  org_id: string
  oref: string
  aref: string
  path: string[]
  name: string
  normal: DC
  type?: AccountType // absent => treated as permanent; never defaulted on save
  path0?: string
  path1?: string
  path2?: string
  [key: string]: unknown
}

/** Book entity */
export type BookEntity = {
  id: string
  org_id: string
  oref: string
  bref: string
  name: string
  start: number
  end: number
  time: TimeSpec
  closed?: boolean
  [key: string]: unknown
}

/** Credit entry entity */
export type CreditEntity = {
  id: string
  ref: string
  val: number
  desc: string
  kind: EntryKind
  oref: string
  org_id: string
  bref: string
  book_id: string
  credit_id: string
  caref: string
  custom: Record<string, unknown>
  date: number
  baseval: number
  basecur: string
  baserate: number
  [key: string]: unknown
}

/** Debit entry entity */
export type DebitEntity = {
  id: string
  ref: string
  val: number
  desc: string
  kind: EntryKind
  oref: string
  org_id: string
  bref: string
  book_id: string
  debit_id: string
  daref: string
  custom: Record<string, unknown>
  date: number
  baseval: number
  basecur: string
  baserate: number
  [key: string]: unknown
}

/** Balance entity */
export type BalanceEntity = {
  id: string
  account_id: string
  book_id: string
  balance: number
  creditTotal: number
  debitTotal: number
  when: number
  [key: string]: unknown
}

/** Time specification for books */
export type TimeSpec = {
  kind: string
  [key: string]: unknown
}

// ============================================================================
// Options Types
// ============================================================================

/** Ledger plugin options */
export interface LedgerOptions {
  debug: boolean
  path: {
    partSize: number
  }
  entity: {
    base: string
  }
}

// ============================================================================
// Message Input Types
// ============================================================================

/** Input for create:account message */
export interface CreateAccountInput {
  account: {
    id$?: string // specify id
    org_id?: string // Organization holding the ledger, defined externally
    oref?: string // Organization holding the ledger, defined externally
    path?: string | string[] // Classification path. e.g ['Asset']
    name: string
    normal: DC
    type?: AccountType // 'temporary' | 'permanent'; absent => not stored
  }
}

/** Input for get:account message */
export interface GetAccountInput extends AccountIdentifier {}

/** Input for list:account message */
export interface ListAccountInput extends OrgIdentifier {}

/** Input for update:account message */
export interface UpdateAccountInput extends AccountIdentifier {
  account: Partial<AccountEntity>
}

/** Input for balance:account message */
export interface BalanceAccountInput
  extends Omit<AccountIdentifier, 'id'>, Omit<BookIdentifier, 'id'> {
  save?: boolean // true => save to ledger/balance (not implemented yet)
  // true => ignore entries of kind 'closing' in this book, giving the
  // balance as it stood before the period was closed.
  pre_closing?: boolean
}

/** Input for export:account,format:csv message */
export interface ExportAccountCSVInput
  extends Omit<AccountIdentifier, 'id'>, Omit<BookIdentifier, 'id'> {}

/** Input for close:account message */
export interface CloseAccountInput
  extends Omit<AccountIdentifier, 'id'>, Omit<BookIdentifier, 'id'> {
  target_book_id?: string
  target_bref?: string
  end?: number
  opening_balance_aref?: string
  // Equity account that temporary accounts close into. Defaults to
  // '<oref>/Equity/Retained Earnings'.
  equity_account_aref?: string
}

/** Input for create:book message */
export interface CreateBookInput {
  book: {
    id$?: string
    org_id?: string
    oref?: string
    name: string // Not unique, repeated for time periods
    start: number // YYYYMMDD
    end?: number // YYYYMMDD. Omit / <= 0 for an open-ended (ongoing) book
    time?: TimeSpec // time spec - timezone etc
  }
}

/** Input for get:book message */
export interface GetBookInput extends BookIdentifier {}

/** Input for list:book message */
export interface ListBookInput extends OrgIdentifier {}

/** Input for update:book message */
export interface UpdateBookInput extends BookIdentifier {
  book: Partial<BookEntity>
}

/** Input for export:book,format:csv message */
export interface ExportBookCSVInput extends Omit<BookIdentifier, 'id'> {
  batch_size?: number
}

/** Input for close:book message */
export interface CloseBookInput extends Omit<BookIdentifier, 'id'> {
  target_book_id?: string
  target_bref?: string
  end?: number
  opening_balance_aref?: string
  // Equity account that temporary accounts close into. Defaults to
  // '<oref>/Equity/Retained Earnings'.
  equity_account_aref?: string
  batch_size?: number
}

/** Debit/Credit account reference for entries */
export interface EntryAccountRef {
  account_id?: string
  aref?: string
}

/** Input for create:entry message */
export interface CreateEntryInput extends BookIdentifier {
  account_id?: string
  aref?: string // Account ref: org_ref/path/name

  debit?: EntryAccountRef
  credit?: EntryAccountRef

  // convenience
  daref?: string
  caref?: string

  date: number // YYYYMMDD
  val: number
  desc: string

  // optional
  baseval?: number
  basecur?: string
  baserate?: number

  kind?: EntryKind

  // custom data
  custom?: Record<string, unknown>

  // custom fields
  entry?: Record<string, unknown>
}

/** Input for void:entry message */
export type VoidEntryInput = Record<string, unknown>

/** Input for list:entry message */
export interface ListEntryInput
  extends Omit<BookIdentifier, 'id'>, Omit<AccountIdentifier, 'id'> {
  oref: string
  credit?: boolean
  debit?: boolean
  q?: EntityQuery
}

/** Input for list:balance message */
export type ListBalanceInput = Record<string, unknown>

/** Input for balance:book message */
export type BalanceBookInput = Record<string, unknown>

// ============================================================================
// Message Output Types
// ============================================================================

/** Base result type */
export interface BaseResult {
  ok: boolean
}

/** Invalid/error result */
export interface InvalidResult extends BaseResult {
  ok: false
  why: string
  error?: InvalidResult
}

/** Result for create:account message */
export interface CreateAccountResult extends BaseResult {
  ok: true
  account: AccountEntity
}

/** Result for get:account message */
export interface GetAccountResult extends BaseResult {
  ok: true
  account: AccountEntity
}

/** Result for list:account message */
export interface ListAccountResult extends BaseResult {
  ok: true
  q: EntityQuery
  list: AccountEntity[]
}

/** Result for update:account message */
export interface UpdateAccountResult extends BaseResult {
  ok: true
  account: AccountEntity
}

/** Balance totals */
export interface BalanceTotals {
  creditTotal: number
  debitTotal: number
  balance: number
}

/** Result for balance:account message */
export interface BalanceAccountResult extends BaseResult, BalanceTotals {
  ok: true
  account_id: string
  aref: string
  book_id: string
  bref: string
  start: number
  end: number
  creditCount: number
  debitCount: number
  normal: DC
  when: number // Unix epoch ms — the canonical, precise timestamp
  date: number // YYYYMMDD
  time: string // Zero-padded 'HHMMSS' clock string (string to keep leading zeros)
}

/** Result for export:account,format:csv message */
export interface ExportAccountCSVResult extends BaseResult {
  ok: true
  account_id: string
  aref: string
  normal: DC
  book_id: string
  bref: string
  content: string
  entry_count: number
  final_balance: number
  closing_balance: number
}

/** Result for close:account message */
export interface ClosedAccount extends BaseResult {
  ok: true
  account_id: string
  aref: string
  book_id: string
  bref: string
  target_book_id?: string
  target_bref?: string
  original_balance: number
  closing_balance: number
  opening_balance: number | null
  opening_balance_aref: string | null
  closing_entries: CreateEntryResult[]
  opening_entries: CreateEntryResult[]
  closing_date: number
}

/** Result for create:book message */
export interface CreateBookResult extends BaseResult {
  ok: true
  book: BookEntity
}

/** Result for get:book message */
export interface GetBookResult extends BaseResult {
  ok: true
  book: BookEntity
}

/** Result for list:book message */
export interface ListBookResult extends BaseResult {
  ok: true
  q: EntityQuery
  list: BookEntity[]
}

/** Result for update:book message */
export interface UpdateBookResult extends BaseResult {
  ok: true
  book: BookEntity
}

/** Account export result within book export */
export interface AccountExportItem {
  account_id: string
  aref: string
  name: string
  result: ExportAccountCSVResult | InvalidResult
}

/** Book summary CSV result */
export interface BookSummaryCSVResult extends BaseResult {
  content?: string
  why?: string
  error?: string
}

/** Result for export:book,format:csv message */
export interface ExportBookCSVResult extends BaseResult {
  book_id: string
  bref: string
  book_name?: string
  note?: string
  total_accounts: number
  successful_exports: number
  failed_exports: number
  exports: AccountExportItem[]
  summary?: BookSummaryCSVResult
}

/** Summary of closed book */
export interface ClosedBookSummary {
  total_accounts: number
  successful_closures: number
  failed_closures: number
  total_balance_transferred: number
  all_accounts_zeroed: boolean
}

/** Opening balance check result */
export interface OpeningBalanceCheck {
  aref: string
  balance: number
  creditTotal: number
  debitTotal: number
  balanced: boolean
}

/** Account closure item within book closure */
export interface AccountClosureItem {
  account_id: string
  result: ClosedAccount | InvalidResult
}

/** Result for close:book message */
export interface ClosedBook extends BaseResult {
  book_id: string
  bref: string
  target_book_id?: string
  target_bref?: string
  closing_date?: number
  note?: string
  account_closures: AccountClosureItem[]
  summary: ClosedBookSummary
  op_balance_check: OpeningBalanceCheck | null
  closure_successful: boolean
}

/** Result for create:entry message */
export interface CreateEntryResult extends BaseResult {
  ok: true
  credit: CreditEntity
  debit: DebitEntity
}

/** Result for list:entry message */
export interface ListEntryResult extends BaseResult, BalanceTotals {
  ok: true
  credits: CreditEntity[]
  debits: DebitEntity[]
  cq: EntityQuery
  dq: EntityQuery
}

// ============================================================================
// Typed Seneca Boundary
// ============================================================================

/**
 * Every `biz:ledger` action: its message input and its result. Used to type
 * both `seneca.message(...)` registration and `seneca.post(...)` calls.
 */
export interface LedgerActions {
  'create:account': {
    in: CreateAccountInput
    out: CreateAccountResult | InvalidResult
  }
  'get:account': { in: GetAccountInput; out: GetAccountResult | InvalidResult }
  'list:account': { in: ListAccountInput; out: ListAccountResult }
  'update:account': {
    in: UpdateAccountInput
    out: UpdateAccountResult | InvalidResult
  }
  'balance:account': {
    in: BalanceAccountInput
    out: BalanceAccountResult | InvalidResult
  }
  'export:account,format:csv': {
    in: ExportAccountCSVInput
    out: ExportAccountCSVResult | InvalidResult
  }
  'close:account': { in: CloseAccountInput; out: ClosedAccount | InvalidResult }
  'create:book': { in: CreateBookInput; out: CreateBookResult | InvalidResult }
  'get:book': { in: GetBookInput; out: GetBookResult | InvalidResult }
  'update:book': { in: UpdateBookInput; out: UpdateBookResult | InvalidResult }
  'list:book': { in: ListBookInput; out: ListBookResult }
  'export:book,format:csv': {
    in: ExportBookCSVInput
    out: ExportBookCSVResult | InvalidResult
  }
  'close:book': { in: CloseBookInput; out: ClosedBook | InvalidResult }
  'list:balance': { in: ListBalanceInput; out: void }
  'balance:book': { in: BalanceBookInput; out: void }
  'create:entry': {
    in: CreateEntryInput
    out: CreateEntryResult | InvalidResult
  }
  'void:entry': { in: VoidEntryInput; out: void }
  'list:entry': { in: ListEntryInput; out: ListEntryResult | InvalidResult }
}

export type LedgerAction = keyof LedgerActions

/**
 * The declared field names of T, without its index signature, so a typo in
 * a field name is a compile error rather than an `unknown` field.
 */
export type DeclaredKeys<T> = keyof {
  [
    P in keyof T as string extends P ? never : number extends P ? never : P
  ]: T[P]
}

/** A seneca entity handle, as returned by `seneca.entity(canon)`. */
export interface SenecaEntityHandle<T> {
  /**
   * With `fields$`, seneca loads only those fields (plus `id`), so the
   * result is typed with only those fields.
   */
  list$<K extends DeclaredKeys<T>>(
    q: EntityQuery & { fields$: readonly K[] },
  ): Promise<SenecaEntity<Pick<T, K | Extract<'id', keyof T>>>[]>
  list$(q?: EntityQuery & { fields$?: never }): Promise<SenecaEntity<T>[]>
  load$(q: string | EntityQuery): Promise<SenecaEntity<T> | null>
  data$(data: Partial<T>): SenecaEntity<T>
}

/**
 * The members of the seneca instance the ledger plugin uses, typed. The
 * plugin's `this` is the untyped `Seneca`; it is used through this interface.
 */
export interface LedgerSeneca {
  fix(pattern: 'biz:ledger'): LedgerSeneca
  message<A extends LedgerAction>(
    pattern: A,
    action: (
      this: LedgerSeneca,
      msg: LedgerActions[A]['in'],
    ) => Promise<LedgerActions[A]['out']>,
  ): LedgerSeneca
  post<A extends LedgerAction>(
    pattern: `biz:ledger,${A}`,
    msg: LedgerActions[A]['in'],
  ): Promise<LedgerActions[A]['out']>
  entity<T>(canon: string): SenecaEntityHandle<T>
  util: { Nid(opts: { length: number }): () => string }
}

// ============================================================================
// Internal/Helper Types
// ============================================================================

/** Processed entry for CSV generation */
export interface ProcessedEntry {
  date: number
  desc: string
  type: 'credit' | 'debit'
  val: number
  ref: string
  kind: EntryKind
}

// ============================================================================
// Function Types
// ============================================================================

/** Get book helper function */
export type GetBookFn = (
  seneca: Seneca,
  bookCanon: string,
  msg: BookIdentifier,
) => Promise<SenecaEntity<BookEntity> | null>

/** Get account helper function */
export type GetAccountFn = (
  seneca: Seneca,
  accountCanon: string,
  msg: AccountIdentifier,
) => Promise<SenecaEntity<AccountEntity> | null>

/** Calculate totals helper function */
export type CalcTotalsFn = (
  accountEnt: AccountEntity | null,
  creditEnts: CreditEntity[],
  debitEnts: DebitEntity[],
) => BalanceTotals

/** Format date to YYYYMMDD helper function */
export type FormatDateToYYYYMMDDFn = (unixTime: number) => number

/** Timestamp to time string helper function */
export type Timestamp2TimestrFn = (unixTime: number) => string

/** Process entries helper function */
export type ProcessEntriesFn = (
  entriesResult: ListEntryResult,
  bookStart: number,
  accountNormal: DC,
) => ProcessedEntry[]

/** Generate account CSV helper function */
export type GenerateAccountCSVFn = (
  accountEnt: AccountEntity,
  bookEnt: BookEntity,
  entries: ProcessedEntry[],
  balanceResult: BalanceAccountResult,
) => string

/** Generate book summary CSV helper function */
export type GenerateBookSummaryCSVFn = (
  bookEnt: BookEntity,
  successfulExports: AccountExportItem[],
) => Promise<BookSummaryCSVResult>

// ============================================================================
// Message Handler Types
// ============================================================================

export type MsgCreateAccountFn = (
  msg: CreateAccountInput,
) => Promise<CreateAccountResult | InvalidResult>
export type MsgGetAccountFn = (
  msg: GetAccountInput,
) => Promise<GetAccountResult | InvalidResult>
export type MsgListAccountFn = (
  msg: ListAccountInput,
) => Promise<ListAccountResult>
export type MsgUpdateAccountFn = (
  msg: UpdateAccountInput,
) => Promise<UpdateAccountResult | InvalidResult>
export type MsgBalanceAccountFn = (
  msg: BalanceAccountInput,
) => Promise<BalanceAccountResult | InvalidResult>
export type MsgExportAccountCSVFn = (
  msg: ExportAccountCSVInput,
) => Promise<ExportAccountCSVResult | InvalidResult>
export type MsgCloseAccountFn = (
  msg: CloseAccountInput,
) => Promise<ClosedAccount | InvalidResult>

export type MsgCreateBookFn = (
  msg: CreateBookInput,
) => Promise<CreateBookResult | InvalidResult>
export type MsgGetBookFn = (
  msg: GetBookInput,
) => Promise<GetBookResult | InvalidResult>
export type MsgListBookFn = (msg: ListBookInput) => Promise<ListBookResult>
export type MsgUpdateBookFn = (
  msg: UpdateBookInput,
) => Promise<UpdateBookResult | InvalidResult>
export type MsgExportBookCSVFn = (
  msg: ExportBookCSVInput,
) => Promise<ExportBookCSVResult | InvalidResult>
export type MsgCloseBookFn = (
  msg: CloseBookInput,
) => Promise<ClosedBook | InvalidResult>

export type MsgCreateEntryFn = (
  msg: CreateEntryInput,
) => Promise<CreateEntryResult | InvalidResult>
export type MsgVoidEntryFn = (msg: VoidEntryInput) => Promise<void>
export type MsgListEntryFn = (
  msg: ListEntryInput,
) => Promise<ListEntryResult | InvalidResult>

export type MsgListBalanceFn = (msg: ListBalanceInput) => Promise<void>
export type MsgBalanceBookFn = (msg: BalanceBookInput) => Promise<void>

// ============================================================================
// Plugin Export Type
// ============================================================================

/** Ledger plugin function */
export interface LedgerPlugin {
  (this: Seneca, options: LedgerOptions): void
  defaults: LedgerOptions
  intern: {
    getBook: GetBookFn
    formatDateToYYYYMMDD: FormatDateToYYYYMMDDFn
    timestamp2timestr: Timestamp2TimestrFn
    calcTotals: CalcTotalsFn
  }
}
