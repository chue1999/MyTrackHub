import './setup-env.js';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canRunVas, isVasAdmin } from '../src/data/vas-permissions.js';
import { packageCodeOf, spnvMsisdn } from '../src/services/spnv.service.js';

const mytplusAdmin = { kind: 'admin', role: 'admin' };
const viewer = { kind: 'admin', role: 'viewer' };
const ccareAdmin = { kind: 'ccare', role: 'ccare', canManage: true };
const ccareStaff = { kind: 'ccare', role: 'ccare', canManage: false };

describe('Vas Service roles', () => {
  it('admins (MyTPlus admin, CCare manager) may run everything', () => {
    for (const me of [mytplusAdmin, ccareAdmin]) {
      assert.equal(isVasAdmin(me), true);
      assert.equal(canRunVas(me, 'package', '101 (5,000k/5G/5Days)'), true);
      assert.equal(canRunVas(me, 'action', 'Delete_Pool_SIM'), true);
      assert.equal(canRunVas(me, 'code', 'Delete SPNV Profile'), true);
    }
  });
  it('staff and viewers may run the checks and add packages, nothing else', () => {
    for (const me of [ccareStaff, viewer]) {
      assert.equal(isVasAdmin(me), false);
      assert.equal(canRunVas(me, 'action', 'Check sim type'), true);
      assert.equal(canRunVas(me, 'kyc', 'Show KYC'), true);
      assert.equal(canRunVas(me, 'code', 'Check PostPaid Debit'), true);
      assert.equal(canRunVas(me, 'package', '101 (5,000k/5G/5Days)'), true);
      assert.equal(canRunVas(me, 'package', 'Free 5G/3Day'), true);
      assert.equal(canRunVas(me, 'action', 'Delete_Pool_SIM'), false);
      assert.equal(canRunVas(me, 'kyc', 'Re-Add package KYC'), false);
    }
  });
  it('a check name in the wrong card is not allowed', () => {
    assert.equal(canRunVas(ccareStaff, 'kyc', 'Check sim type'), false);
  });
  it('no identity → nothing', () => {
    assert.equal(canRunVas(undefined, 'action', 'Delete_Pool_SIM'), false);
  });
});

describe('SPNV helpers', () => {
  it('takes the package code from the option', () => {
    assert.equal(packageCodeOf('101 (5,000k/5G/5Days)'), '101');
    assert.equal(packageCodeOf('25 (25,000k/25G/7Day)'), '25');
    assert.equal(packageCodeOf('Free 5G/3Day'), null);
  });
  it('writes the number as SPNV expects', () => {
    assert.equal(spnvMsisdn('020 5555 1234'), '2055551234');
    assert.equal(spnvMsisdn('+8562055551234'), '2055551234');
  });
});
