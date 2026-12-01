// Fecho de mês: nomes dos meses e mensagem. O cálculo vive em lib/settle.ts.
import { addMonths } from './payments';
export type MonthClose = {
  id: string; family_id: string; ym: string; creditor: string | null; debtor: string | null; lists: Record<string, unknown>;
  diff_cents: number; paid_cents: number; carry_cents: number; settlement_id: string | null; is_deleted: boolean; closed_at: string;
};
export { MBWAY_MAX } from './settle';
/** Listas do mês e acerto: delegados no motor único (lib/settle.ts). */
export { monthLists as halvedLists, closeOf as closeCalc, type CloseCalc } from './settle';
import type { CloseCalc } from './settle';
export const prevYm = (ym: string) => addMonths(ym + '-01', -1).slice(0, 7);
export const nextYm = (ym: string) => addMonths(ym + '-01', 1).slice(0, 7);
const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const mesNome = (ym: string) => MES[Number(ym.slice(5, 7)) - 1];

export function closeMessage(ym: string, names: Record<string, string>, lists: Record<string, number>, c: CloseCalc, fmt: (c: number) => string, acertado = 0, gross?: CloseCalc) {
  const ls = Object.entries(lists).map(([k, v]) => `${names[k]}: ${fmt(v)}`).join(' · ');
  // fs-v49: com acertos avulsos no mês, a mensagem diz a diferença, o que já foi acertado e só o que falta
  if (acertado) {
    const g = gross ?? c; const head = `Acerto de ${mesNome(ym)}: ${ls}. Diferença ${fmt(g.diff)} · já acertado ${fmt(Math.abs(acertado))}.`;
    const tr = c.carry > 0 ? ` Os ${fmt(c.carry)} que sobram passam para ${mesNome(nextYm(ym))} (linha «mês ${mesNome(ym)}»).` : '';
    return c.debtor ? `${head} Falta ${names[c.debtor]} → ${names[c.creditor!]}: ${fmt(c.paid)} por MB WAY.${tr}` : `${head} Está tudo acertado 🙂`;
  }
  if (!c.debtor) return `Acerto de ${mesNome(ym)}: ${ls}. Estamos quites 🙂`;
  return `Acerto de ${mesNome(ym)}: ${ls}. ${names[c.debtor]} → ${names[c.creditor!]}: ${fmt(c.paid)} por MB WAY.` +
    (c.carry > 0 ? ` Os ${fmt(c.carry)} que sobram passam para ${mesNome(nextYm(ym))} (linha «mês ${mesNome(ym)}»).` : '');
}


/** Início do período em aberto: dia 1 do mês a seguir ao último fecho ativo (sem fechos → tudo). */
export function openFrom(closes: Pick<MonthClose, 'ym' | 'is_deleted'>[] = []): string | null {
  const yms = closes.filter((c) => !c.is_deleted).map((c) => c.ym).sort();
  return yms.length ? nextYm(yms[yms.length - 1]) + '-01' : null;
}
/** fs-v49: meses que um acerto avulso pode «referir»: do mês em aberto mais antigo até este (máx. 3). */
export function refMonths(closes: { ym: string; is_deleted: boolean }[], today: string): string[] {
  const cur = today.slice(0, 7); const from = openFrom(closes)?.slice(0, 7) ?? cur;
  const out: string[] = []; let y = from > cur ? cur : from;
  while (y <= cur && out.length < 12) { out.push(y); const [a, m] = y.split('-').map(Number); y = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`; }
  return out.slice(-3);
}

/** fs-v56: não se fecha um mês com o anterior em aberto. Exceção: o primeiro mês (nenhum fecho ativo anterior). Devolve o motivo ou null. */
export function closeBlock(ym: string, closes: { ym: string; is_deleted?: boolean }[] = []): string | null {
  const act = closes.filter((c) => !c.is_deleted);
  if (act.some((c) => c.ym === ym)) return null;
  if (!act.some((c) => c.ym < ym)) return null;
  const p = prevYm(ym);
  return act.some((c) => c.ym === p) ? null : `Fecha primeiro ${mesNome(p)}: não se fecha um mês com o anterior em aberto.`;
}
