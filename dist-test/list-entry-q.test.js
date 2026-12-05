"use strict";
/* Copyright © 2026 Seneca Project Contributors, MIT License. */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = require("node:test");
const strict_1 = __importDefault(require("node:assert/strict"));
const helper_1 = require("./helper");
(0, node_test_1.test)('list:entry does not mutate the caller q', async () => {
    const seneca = await (0, helper_1.makeSeneca)();
    const q = { val: 20 };
    const out = await seneca.post('biz:ledger,list:entry', { oref: 'o0', q });
    strict_1.default.equal(out.ok, true);
    strict_1.default.deepEqual(out.cq, { val: 20, oref: 'o0' });
    strict_1.default.deepEqual(q, { val: 20 });
    const frozen = Object.freeze({ val: 20 });
    const outFrozen = await seneca.post('biz:ledger,list:entry', {
        oref: 'o0',
        q: frozen,
    });
    strict_1.default.equal(outFrozen.ok, true);
    strict_1.default.deepEqual(outFrozen.cq, { val: 20, oref: 'o0' });
});
//# sourceMappingURL=list-entry-q.test.js.map