// fs-v49 — Keep «Já acertado», Fechar o mês (Diferença / Já acertado / Falta), ref_ym, categorias, aviso e lista antes de fechar. Só dados inventados.
import { describe, it, expect } from 'vitest';
import { keepBlocks, keepText, keepAcertos } from './keep';
import { householdBalance, monthLists, monthTransfers, remainingOf, transferYm, type MonthTransfer } from './settle';
import { closeMessage } from './monthclose';
import { dubiousCategory, ruleCategory, suggestCategory } from './categories';
import { closeChecklist, possibleDuplicates } from './closecheck';
import { parseVoice } from './voice';
import { CATS } from './types';
import { refMonths } from './monthclose';
import icons from '../Icons.tsx?raw';
import app from '../App.tsx?raw';
import plan from '../Plan.tsx?raw';
import mig from '../../supabase/migration_v24.sql?raw';

const A = { id: 'a', display_name: 'António' }, B = { id: 'b', display_name: 'Ana' }; const ids = ['a', 'b'];
const E = (v: number, d: string, by: string, date: string, o: Record<string, unknown> = {}) => ({ id: d + date + v, amount_cents: v, description: d, category: 'Supermercado', paid_by: by, type: 'partilhada', date, is_deleted: false, created_at: date + 'T10:00', shares: null, ...o });
const I = (v: number, by: string, date: string, note: string) => ({ amount_cents: v, received_by: by, receiver_pct: 50, is_deleted: false, date, note, category: 'Abono', created_at: date + 'T09:00' });
const T = (id: string, from: string, to: string, v: number, date: string, o: Partial<MonthTransfer> = {}): MonthTransfer => ({ id, from_member: from, to_member: to, amount_cents: v, confirmed: true, is_deleted: false, date, method: 'MB WAY', ...o });
// exemplo da proposta (valores inventados): Bruno pagou 40 supermercado + 80 luz; Bruno recebeu 30 de abono
const EX = [E(4000, 'supermercado', 'a', '2026-11-02'), E(8000, 'luz', 'a', '2026-11-05')];
const INC = [I(3000, 'a', '2026-11-08', 'abono')];

describe('Keep · Já acertado', () => {
  it('sem acertos: texto igual ao da fs-v48', () => {
    expect(keepText(EX, [A, B], '2026-11', 'Bruno', INC, [], [])).toBe(keepText(EX, [A, B], '2026-11', 'Bruno', INC));
    expect(keepText(EX, [A, B], '2026-11', 'Bruno', INC).split('\n').pop()).toBe('Ana deve 45,00 € a Bruno.');
  });
  it('exemplo da proposta: acerto por inteiro, conta e «deve ainda»', () => {
    const t = keepText(EX, [A, B], '2026-11', 'Bruno', INC, [], [T('t1', 'b', 'a', 3000, '2026-11-10')]);
    expect(t).toBe(['Novembro 2026', '', 'Ana', '20 supermercado', '40 luz', '', '60,00', '', 'Bruno', '15 abono', '', '15,00 €', '60,00-15,00=45,00 euros', '',
      'Já acertado', '30 MB WAY 10/11 Ana→Bruno', '', '45,00-30,00=15,00 euros', '', 'Ana deve ainda 15,00 € a Bruno (já acertado 30,00 €).'].join('\n'));
  });
  it('por confirmar: nota no fim, não desconta', () => {
    const t = keepText(EX, [A, B], '2026-11', 'Bruno', INC, [], [T('p', 'b', 'a', 3000, '2026-11-10', { confirmed: false })]).split('\n');
    expect(t).toContain('Ana deve 45,00 € a Bruno.'); expect(t.slice(-2)).toEqual(['Por confirmar (não conta)', '30 MB WAY 10/11 Ana→Bruno']);
  });
  it('pago a mais: inverte quem deve; certo: contas certas', () => {
    expect(keepText(EX, [A, B], '2026-11', 'Bruno', INC, [], [T('t', 'b', 'a', 5000, '2026-11-10')]).split('\n').slice(-3)).toEqual(['45,00-50,00=-5,00 euros', '', 'Bruno deve 5,00 € a Ana (já acertado 50,00 €).']);
    expect(keepText(EX, [A, B], '2026-11', 'Bruno', INC, [], [T('t', 'b', 'a', 4500, '2026-11-10')]).split('\n').pop()).toBe('Contas certas: já acertado 45,00 €.');
  });
  it('acertos de outro mês, apagados, ou com «referente a» outro mês não entram', () => {
    const t = keepText(EX, [A, B], '2026-11', 'Bruno', INC, [], [T('x', 'b', 'a', 1000, '2026-10-30'), T('y', 'b', 'a', 1000, '2026-11-03', { is_deleted: true }), T('z', 'b', 'a', 1000, '2026-11-02', { ref_ym: '2026-10' })]);
    expect(t).toBe(keepText(EX, [A, B], '2026-11', 'Bruno', INC));
  });
});

describe('regra única: Keep = Fechar o mês', () => {
  it('caso real de forma (valores inventados): fecho de outubro pago em 2 partes em novembro + avulso de novembro', () => {
    const closes = [{ ym: '2026-10', settlement_id: 'oct1', is_deleted: false }];
    const ts = [T('oct1', 'b', 'a', 7000, '2026-11-02'), T('oct2', 'b', 'a', 2000, '2026-11-02', { ref_ym: '2026-10' }), T('nov', 'b', 'a', 3000, '2026-11-23', { ref_ym: '2026-11' })];
    expect(transferYm(ts[0], closes)).toBe('2026-10'); expect(transferYm(ts[1], closes)).toBe('2026-10'); expect(transferYm(T('d', 'b', 'a', 1, '2026-11-09'), closes)).toBe('2026-11');
    const m = monthTransfers(ts, '2026-11', closes); expect(m.done.map((s) => s.id)).toEqual(['nov']);
    const r = remainingOf(monthLists(ids, EX as never, '2026-11', INC), m.done);
    expect(r.gross.diff).toBe(4500); expect(r.acertado).toBe(3000); expect(r.diff).toBe(1500); expect(r.debtor).toBe('b'); expect(r.carry).toBe(0);
    const k = keepAcertos(keepBlocks(EX, [A, B], '2026-11', 'Bruno', INC), '2026-11', ts, closes.map((c) => ({ ...c, creditor: null, carry_cents: 0 })));
    expect(k.falta).toBe(1500);
  });
  it('o pagamento do próprio fecho não é avulso no Fechar o mês, mas no Keep fecha as contas', () => {
    const closes = [{ ym: '2026-11', settlement_id: 'fecho', is_deleted: false }];
    const ts = [T('nov', 'b', 'a', 3000, '2026-11-23', { ref_ym: '2026-11' }), T('fecho', 'b', 'a', 1500, '2026-12-01', { ref_ym: '2026-11' })];
    expect(monthTransfers(ts, '2026-11', closes).done.map((s) => s.id)).toEqual(['nov']);
    const t = keepText(EX, [A, B], '2026-11', 'Bruno', INC, closes.map((c) => ({ ...c, creditor: 'a', carry_cents: 0 })), ts).split('\n');
    expect(t).toContain('15 MB WAY 01/12 Ana→Bruno (fecho)'); expect(t.pop()).toBe('Contas certas: já acertado 45,00 €.');
    // e o topo do Mês (saldo acumulado) também fica a zero
    expect(householdBalance(ids, EX as never, ts, INC).debt).toBeNull();
  });
  it('aleatório: 300 meses inventados — Keep e Fechar o mês dão sempre o mesmo que falta', () => {
    let seed = 49; const r = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let k = 0; k < 300; k++) {
      const exps = Array.from({ length: r(10) }, (_, j) => E(1 + r(40000), 'x' + j, r(2) ? 'a' : 'b', `2026-11-${String(1 + r(28)).padStart(2, '0')}`));
      const incs = Array.from({ length: r(3) }, (_, j) => I(1 + r(20000), r(2) ? 'a' : 'b', `2026-11-${String(1 + r(28)).padStart(2, '0')}`, 'i' + j));
      const ts = Array.from({ length: r(4) }, (_, j) => { const f = r(2) ? 'a' : 'b'; return T('t' + j, f, f === 'a' ? 'b' : 'a', 1 + r(30000), `2026-11-${String(1 + r(28)).padStart(2, '0')}`, { confirmed: r(4) > 0 }); });
      const rem = remainingOf(monthLists(ids, exps as never, '2026-11', incs), monthTransfers(ts, '2026-11').done);
      const kk = keepAcertos(keepBlocks(exps, [A, B], '2026-11', 'Bruno', incs), '2026-11', ts);
      expect(Math.abs(kk.falta)).toBe(rem.diff); expect(kk.falta > 0 ? 'b' : kk.falta < 0 ? 'a' : null).toBe(rem.debtor); expect(rem.carry).toBe(0);
    }
  });
  it('mensagem do fecho: diferença, já acertado e só o que falta', () => {
    const lists = monthLists(ids, EX as never, '2026-11', INC); const r = remainingOf(lists, [T('n', 'b', 'a', 3000, '2026-11-23')]);
    const eur = (c: number) => (c / 100).toFixed(2).replace('.', ',') + ' €';
    expect(closeMessage('2026-11', { a: 'António', b: 'Ana' }, lists, r, eur, r.acertado, r.gross)).toBe('Acerto de novembro: António: 60,00 € · Ana: 15,00 €. Diferença 45,00 € · já acertado 30,00 €. Falta Ana → António: 15,00 € por MB WAY.');
    const r0 = remainingOf(lists, [T('n', 'b', 'a', 4500, '2026-11-23')]); expect(r0.debtor).toBeNull();
    expect(closeMessage('2026-11', { a: 'António', b: 'Ana' }, lists, r0, eur, r0.acertado, r0.gross)).toMatch(/Está tudo acertado/);
  });
  it('o fecho guarda o resto (carry; 0 sem pagamento parcial) e ref_ym; a migração só acrescenta', () => {
    expect(plan).toContain('carry_cents: c.carry'); expect(plan).toContain('ref_ym: ym');
    expect(mig).toMatch(/add column if not exists ref_ym/); expect(mig).not.toMatch(/drop |delete |update /i);
  });
  it('«referente a»: começa no mês em aberto', () => {
    expect(refMonths([{ ym: '2026-10', is_deleted: false }], '2026-11-30')).toEqual(['2026-11']);
    expect(refMonths([{ ym: '2026-10', is_deleted: false }], '2026-12-02')).toEqual(['2026-11', '2026-12']);
    expect(refMonths([], '2026-11-30')).toEqual(['2026-11']);
  });
});

describe('categorias', () => {
  it('Restaurantes e Compras diversas voltam à lista, com ícone próprio', () => {
    expect(CATS).toContain('Restaurantes'); expect(CATS).toContain('Compras diversas');
    expect(icons).toMatch(/Restaurantes: </); expect(icons).toMatch(/'Compras diversas': </);
  });
  it('sem pista a categoria fica por escolher (nunca Supermercado por omissão)', () => {
    expect(app).not.toContain(": 'Supermercado', payer: me.id"); expect(app).toContain('Escolhe a categoria');
  });
  it('voz: restaurante, almoço, jantar, café, sushi, pizza, takeaway → Restaurantes', () => {
    for (const t of ['restaurante 30 euros', 'almoço 12 euros', 'jantar fora 40 euros', 'café 2 euros', 'sushi 47 euros', 'pizza 15 euros', 'takeaway 20 euros']) expect(parseVoice(t).category, t).toBe('Restaurantes');
    expect(parseVoice('cinema 10 euros').category).toBe('Lazer');
  });
  it('sugere a última categoria usada para a mesma descrição; senão pelas palavras; senão nada', () => {
    const ex = [E(100, 'Sushi', 'a', '2026-10-01', { category: 'Outros' }), E(100, 'sushi ', 'a', '2026-11-12', { category: 'Restaurantes' }), E(100, 'Prendas', 'a', '2026-11-20', { category: 'Natal' }), E(100, 'Bomba', 'a', '2026-10-01', { category: 'Combustível' })];
    expect(suggestCategory('SUSHI', ex as never)).toBe('Restaurantes');
    expect(suggestCategory('Prendas', ex as never)).toBeNull();
    expect(suggestCategory('Bomba', ex as never)).toBeNull();
    expect(suggestCategory('Almoço IKEA', [])).toBe('Restaurantes'); expect(suggestCategory('IKEA', [])).toBe('Compras diversas'); expect(suggestCategory('Mercadona', [])).toBe('Supermercado');
    expect(suggestCategory('xyz', [])).toBeNull();
  });
  it('aviso: só linhas do Supermercado que parecem não ser mercearia', () => {
    const c = (d: string, cat = 'Supermercado') => dubiousCategory({ description: d, category: cat });
    expect(c('IKEA restaurante')).toBe('Restaurantes'); expect(c('Almoço IKEA')).toBe('Restaurantes');
    for (const d of ['Action', 'IKEA', 'Tedi', 'Toysrus', 'Zara home']) expect(c(d), d).toBe('Compras diversas');
    expect(c('GPL')).toBe('Transporte'); expect(c('Mercadona')).toBeNull(); expect(c('Talho')).toBeNull(); expect(c('Action', 'Compras diversas')).toBeNull();
    expect(ruleCategory('')).toBeNull();
  });
});

describe('antes de fechar', () => {
  const xs = [E(1000, 'Energia Demo', 'a', '2026-11-05', { category: 'Casa', confirmed_by: 'b' }), E(5000, 'Luz Energia Demo', 'a', '2026-11-20', { category: 'Casa' }),
    E(2000, 'Mercadona', 'b', '2026-11-02'), E(3000, 'Mercadona', 'b', '2026-11-03'), E(500, 'Pão', 'a', '2026-11-04', { category: 'Outros' }), E(500, 'Pão', 'a', '2026-11-04', { category: 'Outros' }),
    E(3000, 'Zara home', 'b', '2026-11-21'), E(999, 'Outubro', 'a', '2026-10-31', { category: 'Casa' })];
  it('repetidas: mesmo fornecedor numa conta, ou mesma linha no mesmo dia; vários Mercadona não', () => {
    const d = possibleDuplicates(xs as never, '2026-11');
    expect(d.map((g) => g.map((r) => r.text))).toEqual([['Energia Demo', 'Luz Energia Demo'], ['Pão', 'Pão']]);
  });
  it('lista completa, com contagens', () => {
    const k = closeChecklist({ ym: '2026-11', expenses: xs as never, incomes: [I(100, 'b', '2026-11-08', 'abono'), I(100, 'b', '2026-10-08', 'abono')] as never,
      settlements: [{ id: 's', from_member: 'b', to_member: 'a', amount_cents: 100, date: '2026-11-20', confirmed: false }],
      fixas: [{ id: 'f', name: 'Luz', date: '2026-11-20', amount: null }], cem: [{ id: 'c', name: 'SAD', date: '2026-11-30', amount: 100, who: 'Ana' }], catOk: new Set() });
    const n = Object.fromEntries(k.map((x) => [x.key, x.n]));
    expect(n).toEqual({ confirmar: 6, fixas: 1, repetidas: 2, abonos: 1, cem: 1, categorias: 1, acertos: 1 });
    expect(k.find((x) => x.key === 'abonos')!.tone).toBe('info');
    const ok = closeChecklist({ ym: '2026-11', expenses: xs as never, incomes: [], settlements: [], fixas: [], cem: [], catOk: new Set([xs[6].id]) });
    expect(ok.find((x) => x.key === 'categorias')!.n).toBe(0);
  });
});
describe('sugestão não repete um erro de Supermercado', () => {
  it('«Almoço IKEA» guardado em Supermercado → sugere Restaurantes', () => {
    expect(suggestCategory('Almoço IKEA', [E(2000, 'Almoço IKEA', 'a', '2026-11-15')] as never)).toBe('Restaurantes');
    expect(suggestCategory('Mercadona', [E(100, 'Mercadona', 'a', '2026-11-25')] as never)).toBe('Supermercado');
  });
});
