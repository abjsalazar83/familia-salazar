// Motor único do acerto. Cêntimos inteiros, sem rede. Usado pelo cartão de saldo, pelo «Saldar mês» e pelo histórico.
import { otherShare } from './income';
export type SettleExpense = { amount_cents: number; paid_by: string; type?: string; shares: Record<string, number> | null; is_deleted?: boolean; date?: string };
export type SettleIncome = { amount_cents: number | null; received_by: string; receiver_pct: number; is_deleted: boolean; date?: string };
export type SettleTransfer = { from_member: string; to_member: string; amount_cents: number; confirmed: boolean; is_deleted?: boolean };
export type Debt = { from: string; to: string; cents: number } | null;

/** Quanto cada um dos outros deve a quem pagou. Sem shares → metade (cêntimo ímpar fica com quem pagou). */
export function owedToPayer(e: SettleExpense, members: string[]): Record<string, number> {
  if (!e || e.is_deleted || e.type === 'pessoal') return {};
  const out: Record<string, number> = {};
  if (e.shares && Object.keys(e.shares).length) { for (const [m, c] of Object.entries(e.shares)) if (m !== e.paid_by) out[m] = Number(c) || 0; return out; }
  const others = members.filter((m) => m !== e.paid_by); if (!others.length) return out;
  const each = Math.floor((Number(e.amount_cents) || 0) / members.length);
  for (const m of others) out[m] = each;
  return out;
}

/** Saldo líquido por membro (positivo = tem a receber). Soma 0. */
export function netOf(members: string[], exps: SettleExpense[], transfers: SettleTransfer[] = [], incomes: SettleIncome[] = []) {
  const net: Record<string, number> = Object.fromEntries(members.map((m) => [m, 0]));
  const add = (m: string, v: number) => { net[m] = (net[m] ?? 0) + v; };
  for (const e of exps) for (const [m, c] of Object.entries(owedToPayer(e, members))) { add(e.paid_by, c); add(m, -c); }
  for (const s of transfers) { if (s.is_deleted || !s.confirmed) continue; add(s.from_member, s.amount_cents); add(s.to_member, -s.amount_cents); }
  if (members.length === 2) for (const i of incomes) {
    const s = otherShare(i as never); if (!s || !members.includes(i.received_by)) continue;
    const o = members.find((m) => m !== i.received_by)!; add(i.received_by, -s); add(o, s);
  }
  return net;
}
export function debtOf(net: Record<string, number>): Debt {
  const ids = Object.keys(net); if (ids.length !== 2) return null;
  const [a, b] = ids; return net[a] > 0 ? { from: b, to: a, cents: net[a] } : net[a] < 0 ? { from: a, to: b, cents: -net[a] } : null;
}
/** Saldo acumulado (todas as despesas + acertos confirmados + receitas partilhadas). */
export function householdBalance(members: string[], exps: SettleExpense[], transfers: SettleTransfer[] = [], incomes: SettleIncome[] = []) {
  const net = netOf(members, exps, transfers, incomes); return { net, debt: debtOf(net) };
}
/** Listas do mês (já a metade): o que cada um tem a receber do outro nesse mês. Mesmo motor que o saldo. */
export function monthLists(members: string[], exps: SettleExpense[], ym: string, incomes: SettleIncome[] = []) {
  const out: Record<string, number> = Object.fromEntries(members.map((m) => [m, 0]));
  const inM = (d?: string) => typeof d === 'string' && d.startsWith(ym);
  for (const e of exps) { if (!inM(e?.date) || !(e.paid_by in out)) continue; for (const c of Object.values(owedToPayer(e, members))) out[e.paid_by] += c; }
  if (members.length === 2) for (const i of incomes) { if (!inM(i?.date) || !(i.received_by in out)) continue; out[members.find((m) => m !== i.received_by)!] += otherShare(i as never); }
  return out;
}
/** Antigo limite por transferência (já não se aplica: o acerto propõe sempre a totalidade). */
export const MBWAY_MAX = 75000;
export type CloseCalc = { creditor: string | null; debtor: string | null; diff: number; paid: number; carry: number };
export function closeOf(lists: Record<string, number>): CloseCalc {
  const ids = Object.keys(lists); if (ids.length < 2) return { creditor: null, debtor: null, diff: 0, paid: 0, carry: 0 };
  const [a, b] = ids; const d = lists[a] - lists[b];
  if (d === 0) return { creditor: null, debtor: null, diff: 0, paid: 0, carry: 0 };
  const diff = Math.abs(d); const paid = diff; // totalidade, numa só vez
  return { creditor: d > 0 ? a : b, debtor: d > 0 ? b : a, diff, paid, carry: diff - paid };
}
export const monthSettlement = (members: string[], exps: SettleExpense[], ym: string, incomes: SettleIncome[] = []) => closeOf(monthLists(members, exps, ym, incomes));

// fs-v49 — acertos avulsos dentro do mês (MB WAY a meio do mês). Regra ÚNICA, usada pelo Keep e pelo «Fechar o mês».
export type MonthTransfer = SettleTransfer & { id?: string; date?: string; ref_ym?: string | null; method?: string | null };
export type CloseLink = { ym: string; settlement_id: string | null; is_deleted?: boolean };
/** Mês a que um acerto diz respeito: «referente a» (ref_ym); senão o mês do fecho a que está ligado; senão o mês da data. */
export function transferYm(s: MonthTransfer, closes: CloseLink[] = []): string | null {
  if (s.ref_ym) return s.ref_ym;
  const c = s.id ? closes.find((x) => !x.is_deleted && x.settlement_id === s.id) : undefined;
  if (c) return c.ym;
  return typeof s.date === 'string' && s.date.length >= 7 ? s.date.slice(0, 7) : null;
}
/** É o pagamento do próprio fecho desse mês? (não é avulso: é o resultado do fecho) */
export const isCloseOf = (s: MonthTransfer, ym: string, closes: CloseLink[] = []) => !!s.id && closes.some((c) => !c.is_deleted && c.ym === ym && c.settlement_id === s.id);
/** Acertos do mês (não apagados): confirmados contam, por confirmar só se mostram. `withClose` inclui o pagamento do fecho desse mês. */
export function monthTransfers<T extends MonthTransfer>(ts: T[], ym: string, closes: CloseLink[] = [], withClose = false) {
  const inM = ts.filter((s) => s && !s.is_deleted && transferYm(s, closes) === ym && (withClose || !isCloseOf(s, ym, closes)));
  return { done: inM.filter((s) => s.confirmed), pending: inM.filter((s) => !s.confirmed) };
}
export type Remaining = { gross: CloseCalc; acertado: number; creditor: string | null; debtor: string | null; diff: number; paid: number; carry: number };
/** Diferença do mês (listas a metade) − acertos confirmados desse mês = o que falta. Nunca deixa resto para o mês seguinte (carry 0).
 *  `acertado` = quanto já foi pago no sentido de quem devia (negativo se foi no sentido contrário). */
export function remainingOf(lists: Record<string, number>, done: MonthTransfer[], pay?: number | null): Remaining {
  const ids = Object.keys(lists); const gross = closeOf(lists);
  if (ids.length !== 2) return { gross, acertado: 0, creditor: gross.creditor, debtor: gross.debtor, diff: gross.diff, paid: gross.paid, carry: 0 };
  const [a, b] = ids;
  // sinal: positivo = b deve a a (como closeOf: lists[a] − lists[b])
  const d = lists[a] - lists[b]; let paidBA = 0;
  for (const s of done) { if (s.from_member === b && s.to_member === a) paidBA += s.amount_cents; else if (s.from_member === a && s.to_member === b) paidBA -= s.amount_cents; }
  const r = d - paidBA;
  const acertado = gross.debtor === a ? -paidBA : paidBA; // no sentido de quem devia (se não havia dívida: b→a positivo)
  if (r === 0) return { gross, acertado, creditor: null, debtor: null, diff: 0, paid: 0, carry: 0 };
  const diff = Math.abs(r);
  // v56: pagamento parcial. `pay` (cêntimos) entre 0 e o que falta; o resto transita (month_closes.carry_cents) e o fecho guarda paid + carry = o que faltava.
  const paid = pay == null ? diff : Math.max(0, Math.min(Math.round(pay), diff));
  return { gross, acertado, creditor: r > 0 ? a : b, debtor: r > 0 ? b : a, diff, paid, carry: diff - paid };
}
