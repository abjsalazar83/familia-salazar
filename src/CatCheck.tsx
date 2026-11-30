// fs-v49 — aviso «categoria duvidosa»: linhas do Supermercado que parecem não ser mercearia. Um toque muda; «está certo» fica guardado neste telemóvel. Nunca muda nada sozinho.
import { useState } from 'react';
import { IcCat } from './Icons';
import { eur, ptDate } from './lib/money';
import { catOkIds, dubiousCategory, setCatOk } from './lib/categories';
import type { Expense } from './lib/types';
import type { Mutate } from './lib/outbox';

export function CatWarn({ exps, from, mutate }: { exps: Expense[]; from: string | null; mutate: Mutate }) {
  const [ok, setOk] = useState(catOkIds); const [all, setAll] = useState(false);
  const xs = exps.filter((e) => !e.is_deleted && !e.review && (!from || e.date >= from) && !ok.has(e.id) && dubiousCategory(e)).sort((a, b) => a.date.localeCompare(b.date));
  if (!xs.length) return null;
  const fine = (id: string) => { setCatOk(id); setOk(catOkIds()); };
  return <>{(all ? xs : xs.slice(0, 3)).map((e) => { const to = dubiousCategory(e)!; return <div key={e.id} className="av-row cat-w" role="status">
    <span className="av-i" aria-hidden="true"><IcCat cat={to} /></span>
    <span className="grow">«{e.description}» está em Supermercado<span className="dim small block">{ptDate(e.date)} · {eur(e.amount_cents)} · parece {to}</span>
      <span className="cat-acts"><button className="link" onClick={() => mutate(`«${e.description}» passou para ${to}.`, 'expenses', 'patch', e.id, { category: to })}>Mudar para {to}</button>
      <button className="link dim" onClick={() => fine(e.id)}>está certo</button></span></span>
  </div>; })}
  {xs.length > 3 && !all && <button className="link small" onClick={() => setAll(true)}>+{xs.length - 3} categorias duvidosas</button>}</>;
}
