/**
 * Who may run which CCare Vas Service operation.
 * - Admins (a MyTPlus admin, or a CCare account marked as manager) may run all of them.
 * - Everyone else (CCare staff, MyTPlus viewers) may only run what is listed
 *   below: the checks (they change nothing) and adding a package.
 * To let staff do more, add the operation's exact name here ('*' = the whole card).
 */
export const STAFF_OPERATIONS = Object.freeze({
  action: ['Check sim type', 'Check Data', 'Refill inform', 'Register inform', 'Check SIM OR IMSI'],
  code: ['Check PostPaid Debit'],
  package: ['*'], // staff may add any package
  kyc: ['Show KYC', 'Check KYC status'],
});

/** A MyTPlus admin or a CCare manager. */
export const isVasAdmin = (me) =>
  (me?.kind === 'admin' && me.role === 'admin') || (me?.kind === 'ccare' && !!me.canManage);

/** May `me` run this operation? */
export const canRunVas = (me, group, operation) =>
  isVasAdmin(me) || (STAFF_OPERATIONS[group] ?? []).some((o) => o === '*' || o === operation);
