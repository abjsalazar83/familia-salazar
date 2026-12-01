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

// ---- v56 completa: ordem dos meses, rejeitar, editar/anular acertos, anulados fora do histórico. Só dados inventados. ----
import { closeBlock, closeMessage, prevYm } from './monthclose';
import { closeChecklist } from './closecheck';
import { closeOfSettlement, confirmPatch, editClearsReject, planSettlementCancel, planSettlementEdit, rejectPatch } from './acertos';
import { inboxItems } from './inbox';
import { confirmCount } from './anomaly';
import { keepText } from './keep';
import type { Expense, Settlement } from './types';
import mig from '../../supabase/migration_v25.sql?raw';
import useFamily from './useFamily.ts?raw';
import month from '../Month.tsx?raw';
import plan from '../Plan.tsx?raw';
import inboxSrc from '../Inbox.tsx?raw';
import app from '../App.tsx?raw';

const CL = (ym: string, o: Record<string, unknown> = {}) => ({ id: 'c' + ym, ym, is_deleted: false, settlement_id: null as string | null, paid_cents: 0, carry_cents: 0, ...o });
describe('v56 · ordem dos meses', () => {
  it('sem nenhum fecho antes: o primeiro mês fecha-se (exceção)', () => {
    expect(closeBlock('2026-11', [])).toBeNull();
    expect(closeBlock('2026-11', [CL('2026-12')])).toBeNull();             // só há fechos depois
  });
  it('com o mês anterior fechado fecha-se; com um buraco, bloqueia e diz qual', () => {
    expect(closeBlock('2026-11', [CL('2026-10')])).toBeNull();
    expect(closeBlock('2026-12', [CL('2026-10')])).toMatch(/Fecha primeiro novembro/);
    expect(closeBlock('2027-01', [CL('2026-11')])).toMatch(/dezembro/);     // vira o ano
    expect(prevYm('2027-01')).toBe('2026-12');
  });
  it('fecho anulado (reaberto) conta como aberto; mês já fechado não bloqueia', () => {
    expect(closeBlock('2026-12', [CL('2026-10'), CL('2026-11', { is_deleted: true })])).toMatch(/novembro/);
    expect(closeBlock('2026-10', [CL('2026-10')])).toBeNull();
  });
  it('a lista «antes de fechar» traz o bloqueio e as contestadas só quando existem', () => {
    const E = (id: string, o: Record<string, unknown> = {}) => ({ id, description: 'x' + id, category: 'Casa', amount_cents: 100, date: '2026-12-02', is_deleted: false, type: 'partilhada', paid_by: 'a', confirmed_by: null, ...o });
    const base = { ym: '2026-12', incomes: [], settlements: [], fixas: [], cem: [], catOk: new Set<string>() };
    const k = closeChecklist({ ...base, expenses: [E('1'), E('2', { rejected_by: 'b', reject_reason: 'valor errado' })] as never, closes: [CL('2026-10')] });
    expect(k[0].key).toBe('anterior'); expect(k[0].tone).toBe('block');
    expect(k.find((x) => x.key === 'contestadas')!.rows[0].text).toBe('x2 — valor errado');
    expect(k.find((x) => x.key === 'confirmar')!.n).toBe(1);                // a contestada não conta duas vezes
    const ok = closeChecklist({ ...base, expenses: [E('1')] as never, closes: [CL('2026-11')] });
    expect(ok.some((x) => x.key === 'anterior' || x.key === 'contestadas')).toBe(false);
  });
});

const X = (o: Partial<Expense> = {}): Expense => ({ id: 'e', family_id: 'f', amount_cents: 1000, description: 'Teste', category: 'Casa', paid_by: 'a', type: 'partilhada', split_mode: '50/50', shares: { a: 500, b: 500 }, date: '2026-12-02', is_deleted: false, created_at: '', ...o }) as Expense;
describe('v56 · rejeitar despesa', () => {
  it('motivo obrigatório; rejeitar retira a minha confirmação', () => {
    expect(rejectPatch('b', '   ', 'now').error).toMatch(/motivo/);
    expect(rejectPatch('b', 'x'.repeat(201), 'now').error).toMatch(/longo/);
    expect(rejectPatch('b', ' valor errado ', 'T').patch).toEqual({ rejected_by: 'b', rejected_at: 'T', reject_reason: 'valor errado', confirmed_by: null, confirmed_at: null });
  });
  it('confirmar limpa a rejeição; corrigir o valor limpa; mudar só a descrição não', () => {
    expect(confirmPatch(X(), 'b', 'T')).toEqual({ confirmed_by: 'b', confirmed_at: 'T' });
    expect(confirmPatch(X({ rejected_by: 'b' }), 'b', 'T')).toMatchObject({ rejected_by: null, reject_reason: null });
    const r = X({ rejected_by: 'b', reject_reason: 'x' });
    expect(editClearsReject(r, { amount_cents: 1200 })).toMatchObject({ rejected_by: null });
    expect(editClearsReject(r, { amount_cents: 1000, description: 'Outro nome', shares: { a: 500, b: 500 } })).toEqual({});
    expect(editClearsReject(X(), { amount_cents: 1200 })).toEqual({});
  });
  it('continua no saldo (como por confirmar) e fica fora de «por confirmar» de quem rejeitou', () => {
    const rej = X({ rejected_by: 'b', reject_reason: 'x' });
    expect(householdBalance(ids, [rej as never, E(2000, 'b', '2026-12-03') as never], []).debt).toEqual(householdBalance(ids, [X() as never, E(2000, 'b', '2026-12-03') as never], []).debt);
    const d = { expenses: [rej], review: [], incomes: [] };
    expect(inboxItems(d as never, 'b')).toEqual([]);                                         // quem rejeitou não vê
    expect(inboxItems(d as never, 'a').map((i) => i.kind)).toEqual(['contestada']);          // quem pagou vê, para corrigir
    expect(inboxItems({ ...d, expenses: [X()] } as never, 'b').map((i) => i.kind)).toEqual(['confirmar']);
    expect(confirmCount([rej], '2026-12')).toEqual({ done: 0, total: 1, rejected: 1 });
  });
  it('a interface tem o ✗ (Inbox e Mês) e o ✓ de retirar rejeição', () => {
    expect(inboxSrc).toContain('Rejeitar valor'); expect(inboxSrc).toContain('askReject');
    expect(app).toContain('Rejeitar valor de'); expect(app).toContain('rejeitada por'); expect(month).toContain('Rejeição retirada');
  });
});

const S = (o: Partial<Settlement> = {}): Settlement => ({ id: 's1', family_id: 'f', from_member: 'b', to_member: 'a', amount_cents: 75000, date: '2026-11-30', method: 'MB WAY', confirmed: true, confirmed_at: 'T', confirmed_by: 'uA', is_deleted: false, created_at: '', ref_ym: '2026-11', ...o });
const form = (o: Record<string, unknown> = {}) => ({ amount_cents: 75000, date: '2026-11-30', method: 'MB WAY', ref_ym: '2026-11', ...o }) as never;
describe('v56 · editar e anular acertos', () => {
  it('sem alterações; valor e data inválidos', () => {
    expect(planSettlementEdit(S(), form(), 'uA', []).none).toBe(true);
    expect(planSettlementEdit(S(), form({ amount_cents: 0 }), 'uA', []).error).toMatch(/maior que zero/);
    expect(planSettlementEdit(S(), form({ date: '30/11' }), 'uA', []).error).toMatch(/Data/);
  });
  it('quem confirmou mantém a confirmação; o outro obriga a confirmar de novo (só se o valor mudar)', () => {
    expect(planSettlementEdit(S(), form({ amount_cents: 70000 }), 'uA', []).patch).toEqual({ amount_cents: 70000 });
    const o = planSettlementEdit(S(), form({ amount_cents: 70000 }), 'uB', []);
    expect(o.resets).toBe(true); expect(o.patch).toEqual({ amount_cents: 70000, confirmed: false, confirmed_at: null, confirmed_by: null });
    expect(planSettlementEdit(S(), form({ date: '2026-11-29', method: '' }), 'uB', []).resets).toBe(false);          // data/nota não pedem nova confirmação
    expect(planSettlementEdit(S({ confirmed: false, confirmed_by: null }), form({ amount_cents: 70000 }), 'uB', []).resets).toBe(false);
  });
  it('ligado a um fecho: o fecho acompanha, o resto transita, não passa o que faltava, «referente a» fica fixo', () => {
    const l = [CL('2026-11', { settlement_id: 's1', paid_cents: 75000, carry_cents: 5000 })];
    expect(closeOfSettlement(S(), l)?.id).toBe('c2026-11');
    const p = planSettlementEdit(S(), form({ amount_cents: 60000, ref_ym: '2026-10' }), 'uA', l);
    expect(p.closePatch).toEqual({ paid_cents: 60000, carry_cents: 20000 }); expect(p.patch.ref_ym).toBeUndefined();
    expect(planSettlementEdit(S(), form({ amount_cents: 80001 }), 'uA', l).error).toMatch(/faltava/);
    expect(planSettlementEdit(S(), form({ amount_cents: 80000 }), 'uA', l).closePatch).toEqual({ paid_cents: 80000, carry_cents: 0 });
    expect(planSettlementEdit(S(), form({ amount_cents: 60000 }), 'uA', [...l, CL('2026-12')]).error).toMatch(/reabre/);   // mês seguinte já fechado
  });
  it('anular: soft delete; ligado reabre o fecho; confirmado pede confirmação extra; mês seguinte fechado bloqueia', () => {
    const l = [CL('2026-11', { settlement_id: 's1', paid_cents: 75000, carry_cents: 5000 })];
    expect(planSettlementCancel(S({ confirmed: false }), [])).toEqual({ settlementPatch: { is_deleted: true }, closeId: undefined, closePatch: undefined, extraConfirm: false, reopens: undefined });
    const c = planSettlementCancel(S(), l);
    expect(c).toMatchObject({ settlementPatch: { is_deleted: true }, closeId: 'c2026-11', closePatch: { is_deleted: true }, extraConfirm: true, reopens: '2026-11' });
    expect(planSettlementCancel(S(), [...l, CL('2026-12')]).error).toMatch(/reabre/);
  });
  it('saldo: anular um acerto confirmado devolve a dívida; editar o valor ajusta; por confirmar não conta', () => {
    const d = (t: MonthTransfer[]) => householdBalance(ids, NOV, t).debt?.cents;
    expect(d([T('b', 'a', 75000, '2026-11-30')])).toBe(5000);
    expect(d([T('b', 'a', 75000, '2026-11-30', { is_deleted: true })])).toBe(80000);
    expect(d([T('b', 'a', 60000, '2026-11-30')])).toBe(20000);
    expect(d([T('b', 'a', 60000, '2026-11-30', { confirmed: false })])).toBe(80000);
  });
  it('anulados fora do histórico: useFamily filtra, Mês mostra com «mostrar retiradas»', () => {
    expect(useFamily).toContain('.filter((x) => !x.is_deleted), goneSettlements');
    expect(month).toContain('data.goneSettlements'); expect(month).toContain('showGone ?'); expect(month).toContain('(anulado)'); expect(month).toContain('Anular acerto'); expect(month).toContain('Editar acerto');
    expect(month).toContain('histórico de acertos · {data.settlements.length}');
  });
});

describe('v56 · pagamento parcial na interface e no Keep', () => {
  it('Plan: campo, resto no fecho, bloqueio de ordem', () => {
    expect(plan).toContain('carry_cents: c.carry'); expect(plan).toContain('Valor a pagar agora'); expect(plan).toContain('closeBlock(ym, allCloses)');
    expect(plan).toContain('disabled={already || !!block'); expect(plan).toContain('transitam para');
  });
  it('mensagem do fecho diz o que transita (também com acertos avulsos)', () => {
    const lists = monthLists(ids, NOV, '2026-11'); const eur = (c: number) => (c / 100).toFixed(2) + '€';
    const r = remainingOf(lists, [], 75000);
    expect(closeMessage('2026-11', { a: 'A', b: 'B' }, lists, r, eur, 0, r.gross)).toMatch(/Os 50.00€ que sobram passam para dezembro/);
    const r2 = remainingOf(lists, [T('b', 'a', 10000, '2026-11-10')], 50000);
    expect(closeMessage('2026-11', { a: 'A', b: 'B' }, lists, r2, eur, r2.acertado, r2.gross)).toMatch(/passam para dezembro/);
  });
  it('Keep do mês fechado com resto acrescenta «transitam para»; o do mês seguinte tem a linha «mês»', () => {
    const ms = [{ id: 'b', display_name: 'Ana' }, { id: 'a', display_name: 'António' }];
    const ex = NOV.map((e, i) => ({ ...e, id: 'x' + i, description: 'd' + i, type: 'partilhada', category: 'Casa', shares: null, is_deleted: false })) as never;
    const close = [{ ym: '2026-11', creditor: 'a', carry_cents: 5000, is_deleted: false, settlement_id: 's' }];
    const nov = keepText(ex, ms, '2026-11', 'Bruno', [], close, [T('b', 'a', 75000, '2026-11-30', { ref_ym: '2026-11' })]);
    expect(nov).toContain('50,00 € transitam para dezembro');
    expect(keepText([], ms, '2026-12', 'Bruno', [], close, [])).toContain('50 mês novembro');
  });
});

describe('v56 · migration_v25', () => {
  it('só acrescenta e é idempotente; sem DELETE nem DROP de dados', () => {
    expect(mig).toMatch(/add column if not exists rejected_by/); expect(mig).toMatch(/add column if not exists edit_log/);
    expect(mig).not.toMatch(/\bdelete\s+from\b|drop\s+(table|column)|truncate/i);
    expect(mig).toMatch(/create or replace function public\.sync_close_with_settlement/);
    expect(mig).toMatch(/drop trigger if exists settlements_sync_close/);
  });
});
