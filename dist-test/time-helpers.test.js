"use strict";
/* Copyright © 2026 Seneca Project Contributors, MIT License. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// Direct unit tests for the internal time / totals helpers. These run on every
// balance and close, but their output fields (when/date/time) are derived from
// Date.now() and so are never asserted by the message suites. Exercising them
// here guards the date math, the leading-zero clock formatting, and the
// debit/credit balance sign rules against regression.
const node_test_1 = require("node:test");
const strict_1 = __importDefault(require("node:assert/strict"));
const __1 = __importDefault(require(".."));
const intern = __1.default.intern;
const { formatDateToYYYYMMDD, timestamp2timestr, calcTotals } = intern;
// A fixed instant: 2025-05-28 19:10:22 UTC.
const T = Date.UTC(2025, 4, 28, 19, 10, 22);
(0, node_test_1.describe)('time-helpers', () => {
    (0, node_test_1.test)('formatDateToYYYYMMDD-basic', async () => {
        strict_1.default.equal(formatDateToYYYYMMDD(T), 20250528);
    });
    (0, node_test_1.test)('formatDateToYYYYMMDD-zero-pads-month-and-day', async () => {
        // 2025-01-09 -> 20250109, not 202519.
        strict_1.default.equal(formatDateToYYYYMMDD(Date.UTC(2025, 0, 9, 12, 0, 0)), 20250109);
    });
    (0, node_test_1.test)('formatDateToYYYYMMDD-rejects-epoch', async () => {
        // year <= 1970 is treated as an invalid / unset timestamp.
        strict_1.default.throws(() => formatDateToYYYYMMDD(0), { message: 'invalid-time' });
    });
    (0, node_test_1.test)('timestamp2timestr-basic', async () => {
        strict_1.default.equal(timestamp2timestr(T), '191022');
    });
    (0, node_test_1.test)('timestamp2timestr-keeps-leading-zero', async () => {
        // 09:05:03 must stay '090503' — as a number it would collapse to 90503.
        strict_1.default.equal(timestamp2timestr(Date.UTC(2024, 0, 2, 9, 5, 3)), '090503');
    });
    (0, node_test_1.test)('timestamp2timestr-midnight', async () => {
        strict_1.default.equal(timestamp2timestr(Date.UTC(2024, 0, 2, 0, 0, 0)), '000000');
    });
    (0, node_test_1.test)('calcTotals-debit-normal', async () => {
        const out = calcTotals({ normal: 'debit' }, [{ val: 20 }], [{ val: 100 }]);
        strict_1.default.deepEqual(out, { creditTotal: 20, debitTotal: 100, balance: 80 });
    });
    (0, node_test_1.test)('calcTotals-credit-normal', async () => {
        const out = calcTotals({ normal: 'credit' }, [{ val: 100 }], [{ val: 20 }]);
        strict_1.default.deepEqual(out, { creditTotal: 100, debitTotal: 20, balance: 80 });
    });
    (0, node_test_1.test)('calcTotals-null-account-yields-zero-balance', async () => {
        const out = calcTotals(null, [{ val: 5 }], [{ val: 3 }]);
        strict_1.default.deepEqual(out, { creditTotal: 5, debitTotal: 3, balance: 0 });
    });
});
//# sourceMappingURL=time-helpers.test.js.map