// fs-v49 — categorias: sugestão a partir da descrição e aviso «categoria duvidosa» no Supermercado. Lógica pura; nunca muda nada sozinha.
import { CATS } from './types';

export const normDesc = (s: string) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Palavras → categoria (a primeira que bate ganha: «IKEA restaurante» é Restaurantes, «IKEA» é Compras diversas). */
const RULES: [RegExp, string][] = [
  [/restaurante|almoco|jantar|\bcafe\b|sushi|pizz|take ?away|mcdonald|burger|tasca|churrasqueira|pastelaria/, 'Restaurantes'],
  [/\baction\b|ikea|zara|toys ?r ?us|\btedi\b|\bh ?& ?m\b|\bhem\b|leroy|primark|decathlon|worten|fnac|flying tiger|pepco|kiabi/, 'Compras diversas'],
  [/\bgpl\b|gasolina|gasoleo|combustivel|portage|via verde|estacionamento|\buber\b|\bbolt\b|oficina|pneus|lavar carro/, 'Transporte'],
  [/farmacia|soro fisiol|consulta|dentista|analises clinicas/, 'Saúde'],
  [/mercadona|\blidl\b|\baldi\b|continente|pingo doce|auchan|intermarche|minipreco|makro|primor|talho|padaria|peixaria|frutaria|supermercado|mercearia/, 'Supermercado'],
];
export const ruleCategory = (desc: string): string | null => { const n = normDesc(desc); if (n.length < 2) return null; return RULES.find(([r]) => r.test(n))?.[1] ?? null; };

type E = { description: string; category: string; date: string; is_deleted: boolean; created_at?: string; review?: string | null };
/** Categoria sugerida para uma descrição: a última usada para a mesma descrição (só categorias da lista atual, sem «Natal»); senão pelas palavras; senão nenhuma. */
export function suggestCategory(desc: string, exps: E[]): string | null {
  const n = normDesc(desc); if (n.length < 2) return null;
  let best: E | null = null;
  for (const e of exps) {
    if (!e || e.is_deleted || e.review === 'descartada' || normDesc(e.description) !== n || !CATS.includes(e.category) || e.category === 'Natal') continue;
    if (!best || e.date > best.date || (e.date === best.date && (e.created_at ?? '') > (best.created_at ?? ''))) best = e;
  }
  const rule = ruleCategory(desc);
  // a última vez ficou em Supermercado mas não é mercearia (ex.: «Almoço IKEA»)? propõe a categoria certa, como o aviso
  if (best?.category === 'Supermercado' && rule && rule !== 'Supermercado') return rule;
  return best?.category ?? rule;
}

/** Linha de Supermercado que parece não ser mercearia → categoria proposta (ou null). */
export function dubiousCategory(e: { description: string; category: string; is_deleted?: boolean }): string | null {
  if (!e || e.is_deleted || e.category !== 'Supermercado') return null;
  const c = ruleCategory(e.description); return c && c !== 'Supermercado' ? c : null;
}

/** «está certo» fica guardado neste telemóvel (não vai para o servidor). */
export const CAT_OK_KEY = 'fs-cat-ok';
export const catOkIds = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(CAT_OK_KEY) ?? '[]')); } catch { return new Set(); } };
export const setCatOk = (id: string) => { try { const s = catOkIds(); s.add(id); localStorage.setItem(CAT_OK_KEY, JSON.stringify([...s].slice(-500))); } catch { /* sem armazenamento */ } };
