// fs-v49 — lista de verificação antes de fechar o mês. Lógica pura: só aponta; nada muda sozinho e pode-se sempre continuar.
import { dubiousCategory, normDesc } from './categories';
import { closeBlock } from './monthclose';

type E = { id: string; description: string; category: string; amount_cents: number; date: string; is_deleted: boolean; type?: string; review?: string | null; confirmed_by?: string | null; rejected_by?: string | null; reject_reason?: string | null; paid_by?: string };
type I = { id?: string; amount_cents: number | null; date: string; is_deleted: boolean; category?: string; note?: string | null };
type S = { id: string; amount_cents: number; date: string; confirmed: boolean; is_deleted?: boolean; from_member: string; to_member: string };
export type CheckRow = { id: string; text: string; cents?: number | null; date?: string };
export type CheckItem = { key: 'confirmar' | 'contestadas' | 'anterior' | 'fixas' | 'repetidas' | 'abonos' | 'cem' | 'categorias' | 'acertos'; label: string; n: number; tone: 'ok' | 'warn' | 'info' | 'block'; rows: CheckRow[] };

const inM = (d: string | undefined, ym: string) => typeof d === 'string' && d.startsWith(ym);
const live = (e: E) => e && !e.is_deleted && e.review !== 'por_rever' && e.review !== 'descartada';
/** Palavras genéricas que não identificam o fornecedor («Luz Energia X» = «Energia X»). */
const GENERIC = new Set(['luz', 'agua', 'gas', 'fatura', 'factura', 'pagamento', 'conta', 'mensalidade', 'de', 'da', 'do', 'e']);
const supplierKey = (d: string) => normDesc(d).split(/[^a-z0-9]+/).filter((w) => w && !GENERIC.has(w)).join('');
/** Categorias em que várias linhas no mês são normais (não se procuram repetidas por nome). */
const MANY = new Set(['Supermercado', 'Restaurantes', 'Compras diversas', 'Transporte', 'Natal', 'Lazer', 'Viagem', 'Outros']);

/** Possíveis repetidas: mesma descrição + valor + dia; ou, em contas (Casa, Saúde, Subscrições…), o mesmo fornecedor duas vezes no mês. */
export function possibleDuplicates(exps: E[], ym: string): CheckRow[][] {
  const xs = exps.filter((e) => live(e) && inM(e.date, ym));
  const groups: E[][] = []; const used = new Set<string>();
  for (let i = 0; i < xs.length; i++) {
    if (used.has(xs[i].id)) continue; const g = [xs[i]];
    for (let j = i + 1; j < xs.length; j++) {
      if (used.has(xs[j].id)) continue; const a = xs[i], b = xs[j];
      const exact = a.amount_cents === b.amount_cents && a.date === b.date && normDesc(a.description) === normDesc(b.description);
      const ka = supplierKey(a.description), kb = supplierKey(b.description);
      const same = !MANY.has(a.category) && a.category === b.category && ka.length >= 5 && kb.length >= 5 && (ka.includes(kb) || kb.includes(ka));
      if (exact || same) { g.push(b); used.add(b.id); }
    }
    if (g.length > 1) { used.add(xs[i].id); groups.push(g); }
  }
  return groups.map((g) => g.sort((a, b) => a.date.localeCompare(b.date)).map((e) => ({ id: e.id, text: e.description, cents: e.amount_cents, date: e.date })));
}

export type CheckInput = {
  ym: string; expenses: E[]; incomes: I[]; settlements: S[];
  fixas: { id: string; name: string; date: string; amount: number | null }[]; // fixas por lançar (até ao fim do mês)
  cem: { id: string; name: string; date: string; amount: number | null; who: string }[]; // próximas a 100% de uma pessoa, ainda neste mês
  catOk?: Set<string>;
  /** fs-v56: fechos ativos; sem isto não se verifica a ordem dos meses. */
  closes?: { ym: string; is_deleted?: boolean }[];
};
export function closeChecklist(x: CheckInput): CheckItem[] {
  const { ym } = x; const xs = x.expenses.filter((e) => live(e) && inM(e.date, ym));
  const unconf = xs.filter((e) => e.type === 'partilhada' && !e.confirmed_by && !e.rejected_by);
  const rej = xs.filter((e) => e.type === 'partilhada' && !e.confirmed_by && e.rejected_by);
  const blocked = x.closes ? closeBlock(ym, x.closes) : null;
  const dups = possibleDuplicates(x.expenses, ym);
  const abonos = x.incomes.filter((i) => !i.is_deleted && inM(i.date, ym) && i.category === 'Abono');
  const dub = xs.filter((e) => dubiousCategory(e) && !x.catOk?.has(e.id));
  const pend = x.settlements.filter((s) => !s.is_deleted && !s.confirmed);
  const pl = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const row = (e: E): CheckRow => ({ id: e.id, text: e.description, cents: e.amount_cents, date: e.date });
  return [
    ...(blocked ? [{ key: 'anterior' as const, label: blocked, n: 1, tone: 'block' as const, rows: [] }] : []),
    ...(rej.length ? [{ key: 'contestadas' as const, label: pl(rej.length, 'despesa contestada (rejeitada pelo outro)', 'despesas contestadas (rejeitadas pelo outro)'), n: rej.length, tone: 'warn' as const, rows: rej.map((e) => ({ ...row(e), text: `${e.description}${e.reject_reason ? ' — ' + e.reject_reason : ''}` })) }] : []),
    { key: 'confirmar', label: pl(unconf.length, 'despesa por confirmar', 'despesas por confirmar'), n: unconf.length, tone: unconf.length ? 'warn' : 'ok', rows: unconf.map(row) },
    { key: 'fixas', label: pl(x.fixas.length, 'fixa por lançar', 'fixas por lançar'), n: x.fixas.length, tone: x.fixas.length ? 'warn' : 'ok', rows: x.fixas.map((f) => ({ id: f.id + f.date, text: f.name, cents: f.amount, date: f.date })) },
    { key: 'repetidas', label: pl(dups.length, 'possível repetida', 'possíveis repetidas'), n: dups.length, tone: dups.length ? 'warn' : 'ok', rows: dups.map((g) => ({ id: g.map((r) => r.id).join('+'), text: g.map((r) => r.text).join(' · '), cents: null, date: g[0].date })) },
    { key: 'abonos', label: pl(abonos.length, 'abono neste mês', 'abonos neste mês'), n: abonos.length, tone: 'info', rows: abonos.map((i, k) => ({ id: i.id ?? 'ab' + k, text: i.note?.trim() || 'abono', cents: i.amount_cents, date: i.date })) },
    { key: 'cem', label: pl(x.cem.length, 'fixa a 100% de uma pessoa ainda este mês', 'fixas a 100% de uma pessoa ainda este mês'), n: x.cem.length, tone: x.cem.length ? 'warn' : 'ok', rows: x.cem.map((c) => ({ id: c.id + c.date, text: `${c.name} (${c.who})`, cents: c.amount, date: c.date })) },
    { key: 'categorias', label: pl(dub.length, 'categoria duvidosa no Supermercado', 'categorias duvidosas no Supermercado'), n: dub.length, tone: dub.length ? 'warn' : 'ok', rows: dub.map((e) => ({ ...row(e), text: `${e.description} → ${dubiousCategory(e)}?` })) },
    { key: 'acertos', label: pl(pend.length, 'acerto por confirmar', 'acertos por confirmar'), n: pend.length, tone: pend.length ? 'warn' : 'ok', rows: pend.map((s) => ({ id: s.id, text: 'acerto', cents: s.amount_cents, date: s.date })) },
  ];
}
