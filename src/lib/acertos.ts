// fs-v56 — editar e anular acertos (settlements) e rejeitar despesas. Lógica pura, sem rede; o servidor (migration_v25) repete as regras.
import type { Expense, Settlement } from './types';
import { nextYm } from './monthclose';

type Link = { id: string; ym: string; settlement_id: string | null; paid_cents: number; carry_cents: number; is_deleted?: boolean };

/** Fecho (ativo) ligado a um acerto. */
export const closeOfSettlement = (s: { id: string }, closes: Link[]) => closes.find((c) => !c.is_deleted && c.settlement_id === s.id);
/** Há um fecho ativo de um mês posterior? Então não se mexe neste fecho sem reabrir esse primeiro (a ordem dos meses não se parte). */
export const laterClose = (ym: string, closes: Link[]) => closes.find((c) => !c.is_deleted && c.ym > ym);

export type SettleEditForm = { amount_cents: number; date: string; method: string | null; ref_ym: string | null };
export type EditPlan = { error?: string; none?: boolean; patch: Record<string, unknown>; closePatch?: Record<string, unknown>; resets: boolean };

/** Quem pode manter a confirmação ao mudar o valor: só quem a deu (confirmed_by = utilizador). Outra pessoa → volta a «por confirmar». */
export function planSettlementEdit(s: Settlement, f: SettleEditForm, myUserId: string, closes: Link[]): EditPlan {
  const patch: Record<string, unknown> = {};
  if (!Number.isInteger(f.amount_cents) || f.amount_cents <= 0) return { error: 'Indica um valor maior que zero.', patch, resets: false };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return { error: 'Data inválida.', patch, resets: false };
  const method = (f.method ?? '').trim() || null;
  if (method && method.length > 40) return { error: 'Método demasiado longo (máx. 40).', patch, resets: false };
  if (f.amount_cents !== s.amount_cents) patch.amount_cents = f.amount_cents;
  if (f.date !== String(s.date).slice(0, 10)) patch.date = f.date;
  if (method !== (s.method ?? null)) patch.method = method;
  const link = closeOfSettlement(s, closes);
  if (!link && (f.ref_ym ?? null) !== (s.ref_ym ?? null)) patch.ref_ym = f.ref_ym ?? null;
  if (!Object.keys(patch).length) return { none: true, patch, resets: false };
  let closePatch: Record<string, unknown> | undefined;
  if (link && patch.amount_cents !== undefined) {
    const falta = link.paid_cents + link.carry_cents;
    if (f.amount_cents > falta) return { error: `Não pode passar o que faltava no fecho de ${link.ym.slice(5, 7)}/${link.ym.slice(0, 4)}.`, patch: {}, resets: false };
    if (laterClose(link.ym, closes)) return { error: 'Há meses seguintes já fechados: reabre-os primeiro (Resumo › Histórico › reabrir mês).', patch: {}, resets: false };
    closePatch = { paid_cents: f.amount_cents, carry_cents: falta - f.amount_cents };
  }
  const resets = !!s.confirmed && patch.amount_cents !== undefined && s.confirmed_by != null && s.confirmed_by !== myUserId;
  if (resets) { patch.confirmed = false; patch.confirmed_at = null; patch.confirmed_by = null; }
  return { patch, closePatch, resets };
}

export type CancelPlan = { error?: string; settlementPatch: Record<string, unknown>; closeId?: string; closePatch?: Record<string, unknown>; extraConfirm: boolean; reopens?: string };
/** Anular (soft delete). Ligado a um fecho → o fecho é anulado também (mês reaberto). Confirmado → pede confirmação extra na interface. */
export function planSettlementCancel(s: Settlement, closes: Link[]): CancelPlan {
  const link = closeOfSettlement(s, closes);
  if (link && laterClose(link.ym, closes)) return { error: 'Há meses seguintes já fechados: reabre-os primeiro (Resumo › Histórico › reabrir mês).', settlementPatch: {}, extraConfirm: false };
  return { settlementPatch: { is_deleted: true }, closeId: link?.id, closePatch: link ? { is_deleted: true } : undefined, extraConfirm: !!s.confirmed, reopens: link?.ym };
}

export const nextMonthOf = nextYm;

/** Rejeição: motivo obrigatório (1 a 200 caracteres). */
export function rejectPatch(me: string, reason: string, now: string): { error?: string; patch: Record<string, unknown> } {
  const r = reason.trim();
  if (!r) return { error: 'Indica o motivo da rejeição.', patch: {} };
  if (r.length > 200) return { error: 'Motivo demasiado longo (máx. 200).', patch: {} };
  return { patch: { rejected_by: me, rejected_at: now, reject_reason: r, confirmed_by: null, confirmed_at: null } };
}
export const CLEAR_REJECT = { rejected_by: null, rejected_at: null, reject_reason: null } as const;
/** Confirmar limpa uma rejeição anterior. */
export const confirmPatch = (e: Pick<Expense, 'rejected_by'>, me: string, now: string) => ({ confirmed_by: me, confirmed_at: now, ...(e.rejected_by ? CLEAR_REJECT : {}) });
/** Corrigir valor/divisão/pagador/tipo de uma despesa rejeitada limpa a rejeição (volta a «por confirmar»), como o trigger. */
export function editClearsReject(old: Expense, row: Record<string, unknown>): Record<string, unknown> {
  if (!old.rejected_by) return {};
  const changed = (['amount_cents', 'paid_by', 'type'] as const).some((k) => k in row && row[k] !== old[k]) || ('shares' in row && JSON.stringify(row.shares) !== JSON.stringify(old.shares));
  return changed ? { ...CLEAR_REJECT } : {};
}
