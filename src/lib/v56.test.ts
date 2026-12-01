// v56 (protótipo da proposta) — pagamento parcial: o resto transita e o saldo de sempre não conta duas vezes. Só dados inventados.
import { describe, it, expect } from 'vitest';
import { householdBalance, monthLists, remainingOf, type MonthTransfer } from './settle';

const ids = ['a', 'b'];
const E = (v: number, by: string, date: string) => ({ amount_cents: v, paid_by: by, type: 'partilhada', shares: null, is_deleted: false, date });
const T = (from: string, to: string, v: number, date: string, o: Partial<MonthTransfer> = {}): MonthTransfer => ({ id: from + date + v, from_member: from, to_member: to, amount_cents: v, confirmed: true, is_deleted: false, date, ...o });
// novembro: a pagou 2000 (metade 1000); b pagou 400 (metade 200) → b deve 800 a a
const NOV = [E(200000, 'a', '2026-11-03'), E(40000, 'b', '2026-11-04')];
const DEZ = [E(4000, 'b', '2026-12-02')];                  // dezembro: b pagou 40 → a deve 20 a b
const headline = (exps: ReturnType<typeof E>[], ts: MonthTransfer[]) => householdBalance(ids, exps, ts).debt;

describe('v56 · pagamento parcial', () => {
  it('sem valor: paga tudo, carry 0 (comportamento da v55)', () => {
    const c = remainingOf(monthLists(ids, NOV, '2026-11'), []);
    expect([c.debtor, c.creditor, c.paid, c.carry]).toEqual(['b', 'a', 80000, 0]);
  });
  it('paga menos: settlement do valor pago, resto em carry; paid + carry = o que faltava', () => {
    const c = remainingOf(monthLists(ids, NOV, '2026-11'), [], 75000);
    expect([c.paid, c.carry, c.paid + c.carry]).toEqual([75000, 5000, 80000]);
  });
  it('limites: acima do que falta → o que falta; negativo → 0 (tudo transita)', () => {
    expect(remainingOf(monthLists(ids, NOV, '2026-11'), [], 999999).carry).toBe(0);
    const z = remainingOf(monthLists(ids, NOV, '2026-11'), [], -5); expect([z.paid, z.carry]).toEqual([0, 80000]);
  });
  it('saldo de sempre: desce só o pago; carry não entra (não conta duas vezes) e bate com o fecho seguinte', () => {
    const close = remainingOf(monthLists(ids, NOV, '2026-11'), [], 75000);
    const pay = T('b', 'a', close.paid, '2026-11-30');
    expect(headline(NOV, [pay])).toEqual({ from: 'b', to: 'a', cents: close.carry });                  // topo = só o que transitou
    // dezembro: lista de a recebe o carry (como Plan.tsx carryIn); diferença = a headline
    const L = monthLists(ids, DEZ, '2026-12'); L.a += close.carry;
    const dez = remainingOf(L, []);
    expect(headline([...NOV, ...DEZ], [pay])).toEqual({ from: dez.debtor, to: dez.creditor, cents: dez.paid });
    // paga o resto em dezembro → topo a zero
    const pay2 = T('b', 'a', dez.paid, '2026-12-31');
    expect(headline([...NOV, ...DEZ], [pay, pay2])).toBeNull();
  });
  it('acerto por confirmar ou anulado não desconta no topo', () => {
    expect(headline(NOV, [T('b', 'a', 75000, '2026-11-30', { confirmed: false })])?.cents).toBe(80000);
    expect(headline(NOV, [T('b', 'a', 75000, '2026-11-30', { is_deleted: true })])?.cents).toBe(80000);
  });
});
