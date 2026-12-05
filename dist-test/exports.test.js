"use strict";
/* Copyright © 2026 Seneca Project Contributors, MIT License. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = require("node:test");
const strict_1 = __importDefault(require("node:assert/strict"));
const __1 = __importDefault(require(".."));
(0, node_test_1.test)('exports', () => {
    strict_1.default.doesNotThrow(() => require('../dist/types.js'));
    // The default export is typed as the full plugin, defaults and intern
    // included, and the public types are importable from the package root.
    const plugin = __1.default;
    strict_1.default.equal(plugin.defaults.entity.base, 'ledger');
    const totals = plugin.intern.calcTotals(null, [], []);
    strict_1.default.deepEqual(totals, { creditTotal: 0, debitTotal: 0, balance: 0 });
});
//# sourceMappingURL=exports.test.js.map