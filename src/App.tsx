import { IcX, IcPen, IcCheck, IcDots, IcSwap, IcList, IcCalendar, IcCart, IcRepeat, IcChart, IcBook, IcCat } from './Icons';
const APP_V = 'fs-v56';
import { settlementEffect, payerTone, nameOf } from './lib/view';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { useFamily, useOnline, type FamilyData } from './lib/useFamily';
import { calculateHouseholdBalance, splitEqual } from './lib/balance';
import { eur, parseCents, centsToInput, ptDate, todayIso } from './lib/money';
import { CATS, type Budget, type Expense, type Member, type Settlement } from './lib/types';
import { useExtra, Money, type Extra } from './Plan';
import { openFrom, refMonths } from './lib/monthclose';
import type { VoiceGuess } from './lib/voice';
import { uploadReceipt, openReceipt, type ReceiptResult } from './Receipt';
import { THEMES, type ThemeId } from './themes';
import { crossings, usage } from './lib/budget';
import { actionTab } from './lib/actions';
import { isKids, SUBCATS } from './lib/kids';
import { NATAL } from './lib/natal';
import { activeChips, allEvents } from './lib/events';
import { suggestCategory } from './lib/categories';
import { disableLock, lockEnabled, shouldLock, unlock } from './lib/lock';
import { uuid, type Mutate, type Op, type Table } from './lib/outbox';
import { closeOfSettlement, editClearsReject, planSettlementEdit } from './lib/acertos';
import { readStoredSession } from './lib/session';
import { Month } from './Month';
import { Bills, type FixView } from './Fixas';
import { Fab, MenuSheet, type MenuGo } from './Menu';
import { monthTotals } from './lib/anomaly';
import { inNormalMonth } from './lib/trips';
import { paidBy } from './lib/view';
import { incomeMonth } from './lib/income';
import type { Pendente } from './lib/payments';

const History = lazy(() => import('./Resumo'));
import InstallSheet, { markSaved } from './Install';
const Settings = lazy(() => import('./Defs'));
// Compras em chunk próprio (com a comparação Mercadona × Lidl); pré-carregado quando o browser está livre → mudar de separador continua instantâneo.
const loadShopping = () => import('./Shopping');
const Shopping = lazy(loadShopping);
const Receitas = lazy(() => import('./Receitas'));
if (typeof window !== 'undefined') { const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1500)); idle(() => { loadShopping().catch(() => {}); }); }

export type Tab = 'mes' | 'compras' | 'receitas' | 'fixas' | 'resumo' | 'defs';
type Toast = { kind: 'ok' | 'bad' | 'busy'; text: string } | null;
export const msg = (e: unknown) => {
  const m = (e as { message?: string })?.message || String(e);
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem ligação ao servidor. Nada foi guardado.';
  if (/Invalid login credentials/i.test(m)) return 'Email ou palavra-passe errados.';
  if (/Email not confirmed/i.test(m)) return 'Confirma primeiro o email (vê a caixa de correio).';
  if (/relation .* does not exist|schema cache/i.test(m)) return 'A base de dados ainda não foi configurada (falta correr o schema.sql).';
  return m;
};

function useTheme() {
  const [theme, setTheme] = useState<ThemeId>(() => { const t = localStorage.getItem('fs-theme2') as ThemeId; return THEMES.some((x) => x.id === t) ? t : 'auto'; });
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { const t = THEMES.find((x) => x.id === theme)!; const bg = theme === 'auto' ? (mq.matches ? '#000000' : '#f2f2f7') : t.bg;
      document.documentElement.dataset.theme = theme; document.querySelector('meta[name=color-scheme]')?.setAttribute('content', theme === 'auto' ? 'light dark' : theme === 'light' || theme === 'catppuccin-latte' ? 'light' : 'dark'); document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => m.setAttribute('content', theme === 'auto' ? (i ? '#000000' : '#f2f2f7') : bg)); };
    localStorage.setItem('fs-theme2', theme); apply(); mq.addEventListener('change', apply); return () => mq.removeEventListener('change', apply);
  }, [theme]);
  return [theme, setTheme] as const;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [theme, setTheme] = useTheme();
  const online = useOnline();
  useEffect(() => {
    // Sem rede, a renovação do token falha mas a sessão guardada continua válida para ver e pôr alterações em fila.
    supabase.auth.getSession().then(({ data }) => { setSession(data.session ?? (navigator.onLine ? null : readStoredSession())); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => (e === 'SIGNED_OUT' && navigator.serviceWorker?.controller?.postMessage('logout'), setSession(s ?? (e !== 'SIGNED_OUT' && !navigator.onLine ? readStoredSession() : null))));
    return () => sub.subscription.unsubscribe();
  }, []);
  return (
    <div className="wrap">
      <header className="top">
        <h1>Família</h1>
        <span className={'dot ' + (online ? 'ok' : 'bad')} role="status">{online ? '● online' : '○ offline'}</span>
      </header>
      {!online && <div className="banner bad" role="alert">offline · a ver dados guardados; o que registares fica por sincronizar</div>}
      {!ready ? <p className="dim">A carregar…</p> : !session ? <Auth online={online} /> : <Main session={session} online={online} theme={theme} setTheme={setTheme} />}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small className="dim">{hint}</small>}</label>;
}

function Auth({ online }: { online: boolean }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [info, setInfo] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setInfo('');
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr('Email inválido.');
    if (pw.length < 8) return setErr('A palavra-passe tem de ter pelo menos 8 caracteres.');
    setBusy(true);
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password: pw }); if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: location.origin + import.meta.env.BASE_URL } });
        if (error) throw error;
        if (!data.session) setInfo('Conta criada. Abre o email de confirmação e depois volta aqui para entrar.');
      }
    } catch (x) { setErr(msg(x)); } finally { setBusy(false); }
  };
  return (
    <form className="card" onSubmit={submit} aria-label={mode === 'in' ? 'Entrar' : 'Criar conta'}>
      <div className="seg" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'pri' : ''} onClick={() => setMode('in')}>Entrar</button>
        <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'pri' : ''} onClick={() => setMode('up')}>Criar conta</button>
      </div>
      <Field label="Email"><input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} required /></Field>
      <Field label="Palavra-passe"><input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} /></Field>
      {err && <p className="err" role="alert">{err}</p>}
      {info && <p className="okt" role="status">{info}</p>}
      <button className="pri wide" disabled={busy || !online}>{busy ? 'A enviar…' : mode === 'in' ? 'Entrar' : 'Criar conta'}</button>
    </form>
  );
}

function Onboarding({ online, done }: { online: boolean; done: () => void }) {
  const [name, setName] = useState(''); const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const go = async (kind: 'create' | 'join') => {
    setErr('');
    if (!name.trim()) return setErr('Escreve o teu nome (ex.: António ou Ana).');
    if (kind === 'join' && code.trim().length < 6) return setErr('Escreve o código de convite.');
    setBusy(true);
    const { error } = kind === 'create'
      ? await supabase.rpc('create_family', { p_name: 'Família Salazar', p_display_name: name.trim() })
      : await supabase.rpc('join_family', { code: code.trim(), p_display_name: name.trim() });
    setBusy(false);
    if (error) setErr(msg(error)); else done();
  };
  return (
    <div className="card">
      <h2>Bem-vindo</h2>
      <Field label="Como te chamas?"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="António ou Ana" maxLength={40} /></Field>
      <h3>Primeira pessoa</h3>
      <p className="dim">Cria a «Família Salazar». Depois vês um código para a outra pessoa entrar.</p>
      <button className="pri wide" disabled={busy || !online} onClick={() => go('create')}>Criar a Família Salazar</button>
      <h3>Já tens um código?</h3>
      <Field label="Código de convite"><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" maxLength={12} className="num" /></Field>
      <button className="wide" disabled={busy || !online} onClick={() => go('join')}>Entrar na família</button>
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}

function Main({ session, online, theme, setTheme }: { session: Session; online: boolean; theme: ThemeId; setTheme: (t: ThemeId) => void }) {
  const { data, state, queue, status, error, syncedAt, live, syncing, refetch, mutate: qMutate, retry, discard } = useFamily(session);
  const [tab, setTab] = useState<Tab>('mes');
  const [fixView, setFixView] = useState<FixView>('fixas');
  const extra = useExtra(data.family?.id);
  // Só depois de uma leitura real do servidor (não da cópia local) e no máximo uma vez por segundo.
  const lastX = useRef(0);
  useEffect(() => { if (!syncedAt || status !== 'ready' || !navigator.onLine || Date.now() - syncedAt.getTime() > 5000) return; const now = Date.now(); if (now - lastX.current < 1000) return; lastX.current = now; extra.reload(); }, [syncedAt, status, extra.reload]); // eslint-disable-line
  const mainRef = useRef<HTMLElement>(null);
  const [swipeDir, setSwipeDir] = useState('');
  const tabRef = useRef(tab); tabRef.current = tab;
  useEffect(() => {
    const ORDER: Tab[] = ['mes', 'compras', 'receitas', 'fixas', 'resumo'];
    let x0 = 0, y0 = 0, t0 = 0, ok = false;
    const skip = (el: EventTarget | null) => { for (let n = el as HTMLElement | null; n && n !== document.body; n = n.parentElement) {
      if (n.matches?.('input,textarea,select,[contenteditable],.no-swipe')) return true;
      if (n.scrollWidth > n.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true; } return false; };
    const start = (e: TouchEvent) => { const p = e.touches[0]; ok = e.touches.length === 1 && p.clientX > 30 && p.clientX < innerWidth - 30 && p.clientY < innerHeight - 40 && !skip(e.target); if (!ok) return; x0 = p.clientX; y0 = p.clientY; t0 = Date.now(); };
    const end = (e: TouchEvent) => {
      if (!ok) return; ok = false; const t = e.changedTouches[0]; const dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8 || Date.now() - t0 > 700) return;
      const i = ORDER.indexOf(tabRef.current); if (i < 0) return;
      const j = dx < 0 ? i + 1 : i - 1; if (j < 0 || j >= ORDER.length) return;
      setSwipeDir(dx < 0 ? 'from-right' : 'from-left'); setTab(ORDER[j]); setPanel('');
    };
    const el = mainRef.current?.parentElement ?? document.body;
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchend', end, { passive: true });
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchend', end); };
  }, []);
  const [panel, setPanel] = useState<Panel>(''); const [menu, setMenu] = useState(false); const [scrollTo, setScrollTo] = useState(''); const [checkout, setCheckout] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [locked, unlocked] = useLock();
  // Atalhos do ícone (toque longo): ./?acao=despesa|compras|saldar|historico
  const ready = !!data.me && !locked;
  useEffect(() => {
    if (!ready) return;
    const u = new URL(location.href); const a = actionTab(u.searchParams.get('acao'));
    if (!a) return;
    setTab(a.tab); setPanel(a.panel); setEditing(null); if (a.view) setFixView(a.view);
    u.searchParams.delete('acao'); history.replaceState(null, '', u.pathname + u.search + u.hash);
  }, [ready]);

  const run = async (label: string, fn: () => PromiseLike<{ error: unknown }>) => {
    if (!navigator.onLine) { setToast({ kind: 'bad', text: 'Sem ligação: nada foi guardado.' }); return false; }
    setToast({ kind: 'busy', text: 'A guardar…' });
    try {
      const { error } = await fn(); if (error) throw error;
      await refetch();
      setToast({ kind: 'ok', text: label }); setTimeout(() => setToast((t) => (t?.kind === 'ok' ? null : t)), 2500);
      return true;
    } catch (e) { setToast({ kind: 'bad', text: 'Não foi guardado: ' + msg(e) }); return false; }
  };

  const mutate = async (label: string, table: Table, kind: Op['kind'], id: string, row?: Record<string, unknown>) => {
    try { await qMutate(table, kind, id, row); }
    catch (e) { setToast({ kind: 'bad', text: 'Não foi possível guardar neste aparelho: ' + msg(e) }); return false; }
    setToast({ kind: 'ok', text: navigator.onLine ? label + ' A enviar para o servidor…' : label + ' Guardado neste aparelho · por sincronizar.' });
    setTimeout(() => setToast((t) => (t?.kind === 'ok' ? null : t)), 3000);
    return true;
  };
  // depois de mudar de ecrã pelo menu: rolar até à secção (Definições/Resumo carregam em diferido)
  useEffect(() => { if (!scrollTo) return; let k = 0; const t = setInterval(() => { const el = document.getElementById(scrollTo); if (el || ++k > 20) { clearInterval(t); el?.scrollIntoView({ block: 'start', behavior: 'smooth' }); setScrollTo(''); } }, 80); return () => clearInterval(t); }, [scrollTo, tab]);
  const pendingN = queue.filter((o) => o.status === 'pending').length;
  const failed = queue.filter((o) => o.status === 'failed');
  const nFailed = useRef(0);
  useEffect(() => { if (failed.length > nFailed.current) setToast({ kind: 'bad', text: 'O servidor recusou uma alteração: ' + msg(failed[failed.length - 1].error) + ' · nada foi apagado; vê «por enviar».' }); nFailed.current = failed.length; }, [failed.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (locked) return <LockScreen done={unlocked} />;
  if (status === 'loading') return <p className="dim">A carregar dados…</p>;
  if (status === 'error' && !data.me) return (
    <div className="card"><p className="err" role="alert">{msg(error)}</p>
      <button onClick={refetch}>Tentar de novo</button> <button onClick={() => supabase.auth.signOut()}>Sair</button></div>);
  if (!data.me || !data.family) return <><Onboarding online={online} done={refetch} /><button onClick={() => supabase.auth.signOut()}>Sair</button></>;

  const ctx = { data, run, mutate, state, online, setToast, extra };
  const openExpense = (e: Expense | null) => { setEditing(e); setPanel('despesa'); };
  // fs-v47: menu «⋯» → cada opção rara abre o sítio onde sempre esteve (nada foi retirado)
  const goMenu = (g: MenuGo) => {
    setSwipeDir(''); setEditing(null); setCheckout(false);
    if (g === 'saldar' || g === 'fechar' || g === 'lista' || g === 'receita') { setTab('mes'); setPanel(g); return; }
    setPanel('');
    if (g === 'eventos') { sessionStorage.setItem('fs-open', 'eventos'); setTab('resumo'); setScrollTo('eventos'); return; }
    setTab('defs'); setScrollTo(g === 'defs' ? '' : g);
  };
  const fabOn = tab !== 'compras' && !menu && !['despesa', 'receita', 'saldar', 'fechar', 'mais', 'talao', 'voz', 'lista'].includes(panel);
  return (
    <>
      <div className="sync dim" aria-live="polite">
        {status === 'error' ? <span className="err">Falha a sincronizar: {msg(error)}</span>
          : <>{online ? 'Sincronizado' : 'Última sincronização'} {syncedAt?.toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}{live && online ? ' · tempo real' : ''}</>}
        {pendingN > 0 && <span className="warn"> · {pendingN} por sincronizar{syncing && online ? ' (a enviar…)' : ''}</span>}
        <button className={'gear' + (tab === 'defs' || menu ? ' on' : '')} aria-label="Menu" aria-haspopup="dialog" onClick={() => setMenu(true)}><IcDots /></button>
      </div>
      <InstallSheet editing={!!panel} />
      {toast && <div className={'banner ' + toast.kind} role={toast.kind === 'bad' ? 'alert' : 'status'}>{toast.text}{toast.kind === 'bad' && <button className="x" aria-label="Fechar" onClick={() => setToast(null)}>×</button>}</div>}
      {failed.length > 0 && <div className="card" role="alert"><h2 className="err">Falhou ({failed.length})</h2>
        <p className="dim small">O servidor não aceitou estas alterações. Continuam guardadas neste aparelho até decidires.</p>
        <ul className="list">{failed.map((o) => <li key={o.opId} className="li"><div className="grow"><div>{describeOp(o)}</div><div className="err small">{msg(o.error)}</div></div>
          <button onClick={() => retry(o.opId)} disabled={!online}>Tentar de novo</button>
          <button className="danger" onClick={() => { if (confirm('Descartar esta alteração local? Não foi guardada no servidor.')) discard(o.opId); }}>Descartar</button></li>)}</ul></div>}
      <main ref={mainRef} key={tab} className={'screen ' + swipeDir}>
        {tab === 'mes' && <Month {...ctx} panel={panel} setPanel={setPanel} editing={editing} openExpense={openExpense} goList={() => { setCheckout(true); setSwipeDir(''); setTab('compras'); setPanel(''); }} goFix={(v) => { setSwipeDir(''); setFixView(v); setTab('fixas'); setPanel(''); }} goResumo={() => { setSwipeDir(''); setTab('resumo'); setPanel(''); }} />}
        {tab === 'compras' && <Suspense fallback={<p className="dim">A carregar…</p>}><Shopping {...ctx} checkout={checkout} /></Suspense>}
        {tab === 'receitas' && <Suspense fallback={<p className="dim">A carregar…</p>}><Receitas {...ctx} /></Suspense>}
        {tab === 'fixas' && <Bills {...ctx} view={fixView} setView={setFixView} />}
        <Suspense fallback={<p className="dim">A carregar…</p>}>{tab === 'resumo' && <History data={data} refetch={refetch} online={online} extra={extra} mutate={mutate} />}
        {tab === 'defs' && <><Settings {...ctx} theme={theme} setTheme={setTheme} /><p className="small dim" style={{ textAlign: 'center' }}>versão {APP_V}</p></>}</Suspense>
      </main>
      {fabOn && <Fab onClick={() => { setSwipeDir(''); setEditing(null); setTab('mes'); setPanel('mais'); }} />}
      {menu && <MenuSheet close={() => setMenu(false)} go={goMenu} />}
      <nav className="tabs" aria-label="Navegação">
        {([['mes', 'mês', <IcCalendar />], ['compras', 'compras', <IcCart />], ['receitas', 'receitas', <IcBook />], ['fixas', 'fixas', <IcRepeat />], ['resumo', 'resumo', <IcChart />]] as [Tab, string, ReactNode][]).map(([k, l, ic]) => (
          <button key={k} aria-current={tab === k ? 'page' : undefined} className={tab === k ? 'pri' : ''} onClick={() => { setSwipeDir(''); if (k === 'fixas' && tab === 'fixas') setFixView('fixas'); setTab(k); setPanel(''); setCheckout(false); }}><span className="tab-i" aria-hidden="true">{ic}</span>{l}</button>))}
      </nav>
    </>
  );
}

export type Ctx = { data: FamilyData; run: (l: string, f: () => PromiseLike<{ error: unknown }>) => Promise<boolean>; mutate: Mutate; state: Record<string, 'pending' | 'failed'>; online: boolean; setToast: (t: Toast) => void; extra: Extra };
const OPN: Record<Table, string> = { expenses: 'Despesa', settlements: 'Liquidação', shopping_items: 'Compras', recurring_bills: 'Conta', budgets: 'Limite', shared_incomes: 'Receita', income_rules: 'Receita fixa', month_closes: 'Fecho de mês', payments: 'Pagamento fixo', trips: 'Viagem', trip_items: 'Reserva', events: 'Evento' };
const describeOp = (o: Op) => `${OPN[o.table]}: ${o.kind === 'create' ? 'novo' : o.kind === 'delete' ? 'apagar' : 'alterar'}${o.row.description ? ' «' + o.row.description + '»' : o.row.name ? ' «' + o.row.name + '»' : ''}`;
export function Mark({ s }: { s?: 'pending' | 'failed' }) {
  return s ? <span className={'tag ' + (s === 'failed' ? 'err' : 'warn')}>{s === 'failed' ? 'Falhou' : 'Por sincronizar'}</span> : null;
}
export type Panel = '' | 'despesa' | 'saldar' | 'fechar' | 'talao' | 'voz' | 'mais' | 'receita' | 'rever' | 'lista';
export type PanelProps = { panel: Panel; setPanel: (p: Panel) => void; goResumo?: () => void; goList: () => void; goFix?: (v: FixView) => void; editing: Expense | null; openExpense: (e: Expense | null) => void };

export function useBalance(d: FamilyData) {
  return useMemo(() => calculateHouseholdBalance(d.members.map((m) => m.id), d.expenses, d.settlements, d.incomes ?? []), [d]);
}

/** fs-v47 — topo do Mês: o essencial primeiro (quem deve a quem, total do mês, quem pagou) + Saldar mês e Keep.
 *  O «Acerto avulso» passou para o menu «⋯»; «acertos por confirmar» passou para os Avisos. */
const MESN = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export function BalanceCard({ data, state, panel, setPanel, closes = data.closes ?? [] }: { data: FamilyData; state: Ctx['state']; panel: PanelProps['panel']; setPanel: PanelProps['setPanel']; closes?: { ym: string; is_deleted?: boolean }[] }) {
  const b = useBalance(data); const me = data.me?.id;
  const tone = b.debt ? payerTone(data.members, b.debt.to) : '';
  const ym = todayIso().slice(0, 7);
  const spent = useMemo(() => monthTotals(data.expenses.filter(inNormalMonth), ym).total, [data.expenses, ym]);
  const from = openFrom(closes as never);
  const paid = paidBy(data.expenses.filter((e) => !from || e.date >= from));
  const other = data.members.find((m) => m.id !== me);
  const im = incomeMonth(data.incomes ?? [], ym);
  return (
    <section className={'hero47' + (tone ? ' pay-' + tone : '')} aria-live="polite" aria-label="Saldo">
      <div className="dim small">{MESN[Number(ym.slice(5, 7)) - 1]} · gastámos {eur(spent)} (partilhadas)</div>
      <div className="h-who">{b.debt ? (b.debt.to === me ? <>{nameOf(data.members, b.debt.from)} deve-te <Money c={b.debt.cents} /></> : <>Deves <Money c={b.debt.cents} /> a {nameOf(data.members, b.debt.to)}</>) : 'Contas certas'}</div>
      <div className="h-sub"><span className="pay-blue">pagaste {eur(me ? paid[me] ?? 0 : 0)}</span> · <span className="pay-pink">{other?.display_name ?? 'Outro'} pagou {eur(other ? paid[other.id] ?? 0 : 0)}</span></div>
      {im.total > 0 && <div className="h-sub">receitas partilhadas {eur(im.total)} · passa para o outro {eur(im.owed)}</div>}
      {[...data.expenses, ...data.settlements, ...(data.incomes ?? [])].some((r) => state[r.id]) && <div className="warn small">inclui alterações por sincronizar</div>}
      {data.members.length < 2 && <div className="warn small">falta a segunda pessoa · código nas definições</div>}
      {(!panel || panel === 'rever') && <div className="h-acts"><button className="pri" onClick={() => setPanel('fechar')}><span className="ic"><IcCheck /></span>Saldar mês</button>
        <button onClick={() => setPanel('lista')}><span className="ic"><IcList /></span>Keep</button></div>}
    </section>
  );
}

/** Depois de gravar, mostra a linha (scroll + realce) para não parecer que desapareceu. */
export function showRow(id: string) {
  setTimeout(() => { const el = document.getElementById('e-' + id); if (!el) return; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2200); }, 120);
}

export function ExpenseForm({ data, mutate, extra, editing, close, receipt, voice, fixa, onSaved }: Ctx & { editing: Expense | null; close: () => void; receipt?: ReceiptResult | null; voice?: VoiceGuess | null; fixa?: Pendente | null; onSaved?: (id: string) => void }) {
  const ms = data.members; const me = data.me!;
  const other = ms.find((m) => m.id !== me.id);
  const [f, setF] = useState(() => editing ? {
    amount: centsToInput(editing.amount_cents), desc: editing.description, cat: editing.category, payer: editing.paid_by,
    type: editing.type, split: editing.split_mode, mine: centsToInput(editing.shares[me.id] ?? 0), date: editing.date, extra: !!editing.extraordinary, reason: editing.reason ?? '', subcat: editing.subcat ?? '',
  } : fixa ? fixaInit(fixa, ms, me.id) : voice ? { amount: voice.total ? centsToInput(voice.total) : '', desc: voice.store ?? '', cat: voice.category, payer: voice.payer === 'other' && other ? other.id : me.id, type: (other && !voice.personal ? 'partilhada' : 'pessoal') as Expense['type'], split: '50/50' as Expense['split_mode'], mine: '', date: todayIso(), extra: false, reason: '', subcat: '' }
  : { amount: receipt?.guess.total ? centsToInput(receipt.guess.total) : '', desc: receipt?.guess.store ?? '', cat: receipt ? receipt.guess.category ?? '' : '', payer: me.id, type: (other ? 'partilhada' : 'pessoal') as Expense['type'], split: '50/50' as Expense['split_mode'], mine: '', date: receipt?.guess.date ?? todayIso(), extra: false, reason: '', subcat: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  // fixa «o outro paga 100%»: quem paga adianta, o outro deve tudo (como antes em postExpense)
  const [ev, setEv] = useState<string | null>(editing?.event_id ?? null);
  const chips = useMemo(() => activeChips(allEvents(data.events, todayIso(), extra?.settings), todayIso()), [data.events, extra?.settings]);
  const [full, setFull] = useState(() => !!fixa && fixa.p.kind !== 'pessoal' && fixa.p.split === 'outro100' && !!other);
  const prevCat = useRef(f.cat === NATAL ? 'Outros' : f.cat);
  // fs-v49: sem pista, a categoria fica «por escolher» (nunca Supermercado por omissão); a descrição sugere a última categoria usada.
  const autoCat = useRef(!editing && !fixa); const initCat = useRef(f.cat); const moreRef = useRef<HTMLDetailsElement>(null);
  const [sugg, setSugg] = useState(false);
  const setDesc = (desc: string) => {
    if (!autoCat.current || f.cat === NATAL) return setF({ ...f, desc });
    const sg = suggestCategory(desc, data.expenses); setSugg(!!sg);
    setF({ ...f, desc, cat: sg ?? initCat.current });
  };
  const pickCat = (cat: string) => { autoCat.current = false; setSugg(false); setF({ ...f, cat }); };
  const cents = parseCents(f.amount);
  const mine = parseCents(f.mine || '0');
  const preview = useMemo(() => {
    if (!cents || f.type !== 'partilhada' || !other) return null;
    if (full) { const o = ms.find((m) => m.id !== f.payer); if (o) return { [f.payer]: 0, [o.id]: cents }; }
    const shares = f.split === '50/50' ? splitEqual(cents, ms.map((m) => m.id), f.payer)
      : mine !== null && mine <= cents ? { [me.id]: mine, [other.id]: cents - mine } : null;
    return shares;
  }, [cents, f, mine, ms, me.id, other, full]);
  const save = async () => {
    setErr('');
    if (!cents || cents <= 0) return setErr('Indica um valor maior que zero (ex.: 12,50).');
    if (!f.desc.trim()) return setErr('Escreve o que foi.');
    if (!f.cat) { if (moreRef.current) moreRef.current.open = true; return setErr('Escolhe a categoria (em «Mais opções»).'); }
    if (f.type === 'partilhada' && !preview) return setErr(`A tua parte tem de estar entre 0 e ${eur(cents)}.`);
    const row = { amount_cents: cents, description: f.desc.trim(), category: f.cat, paid_by: f.payer, type: f.type, split_mode: f.split, shares: f.type === 'partilhada' ? preview! : {}, date: f.date || todayIso(), extraordinary: f.extra, reason: f.reason.trim() || null, subcat: isKids(f.cat) && f.subcat ? f.subcat : null, ...(ev || editing?.event_id ? { event_id: ev } : {}) };
    const cr = crossings(data.budgets, data.expenses, { ...row, id: editing?.id, is_deleted: false }, editing?.id);
    if (cr.length && !confirm(cr.map((u) => `${u.level === 'over' ? 'Passa o' : 'Chega a 80% do'} limite ${budgetName(u.budget, ms)}: ${eur(u.spent)} / ${eur(u.budget.limit_cents)}`).join('\n') + '\n\nGravar mesmo assim?')) return;
    setBusy(true);
    const id = editing?.id ?? uuid();
    if (!editing && receipt) { const path = await uploadReceipt(me.family_id, id, receipt.photo); if (path) Object.assign(row, { receipt_path: path }); }
    if (editing && (Object.keys(row) as (keyof typeof row)[]).every((k) => JSON.stringify(row[k] ?? null) === JSON.stringify((editing as Record<string, unknown>)[k] ?? null))) {
      setBusy(false); setErr('Não alteraste nada. Muda um campo ou carrega em Cancelar.'); return;
    }
    const ok = editing ? await mutate(`«${row.description}» atualizada.`, 'expenses', 'patch', id, { ...row, ...editClearsReject(editing, row) })
      : await mutate(fixa ? `${fixa.p.name} lançado.` : 'Despesa registada.', 'expenses', 'create', id, { id, family_id: me.family_id, ...row, ...(fixa ? { payment_id: fixa.p.id, payment_due: fixa.date } : {}), is_deleted: false, created_at: new Date().toISOString() });
    if (ok && !editing && fixa) await mutate('Fixa marcada como lançada.', 'payments', 'patch', fixa.p.id, { last_posted: fixa.date, expense_id: id });
    setBusy(false);
    if (!ok) return setErr('Não foi guardada. Os dados ficam no formulário; tenta de novo.');
    if (!editing) markSaved(); onSaved?.(id); close(); showRow(id);
  };
  const remove = async () => {
    if (!editing || !confirm('Retirar esta despesa do saldo? Fica no histórico como apagada.')) return;
    setBusy(true); const ok = await mutate('Despesa retirada do saldo.', 'expenses', 'patch', editing.id, { is_deleted: true }); setBusy(false); if (ok) close();
  };
  return (
    <div className="form">
      <h2>{editing ? 'Editar despesa' : receipt ? 'Confirmar talão' : fixa ? 'Lançar fixa' : 'Nova despesa'}</h2>
      {fixa && <p className="dim small">«{fixa.p.name}»: confirma o valor real que saiu da conta antes de guardar.</p>}
      {voice && <p className="dim small">Ouvi «{voice.text}». Confirma valor, descrição, quem pagou e divisão antes de guardar.</p>}
      {receipt && <p className="dim small">Lido do talão: confirma valor, loja e data antes de guardar. A foto fica privada da família.</p>}
      <Field label="Quanto? (€)"><input className="num" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder={fixa && fixa.amount == null && fixa.hint != null ? `≈ ${centsToInput(fixa.hint)} (último)` : '0,00'} autoFocus={!editing} /></Field>
      <Field label="O quê?"><input value={f.desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} /></Field>
      {!editing && <p className="dim small cat-line"><IcCat cat={f.cat || 'Outros'} /> categoria: {f.cat ? <b>{f.cat}</b> : <span className="warn">por escolher</span>}{f.cat && sugg ? ' · sugerida pela descrição' : ''} · <button type="button" className="link" onClick={() => { if (moreRef.current) moreRef.current.open = true; }}>mudar</button></p>}
      {(() => { // eventos a decorrer: o Natal mexe na categoria (como na v43); os outros ligam a despesa ao evento
        const natal = chips.some((c) => c.kind === 'natal') || f.cat === NATAL; const others = chips.filter((c) => c.kind !== 'natal');
        const cur = ev && !others.some((c) => c.id === ev) ? (data.events ?? []).find((x) => x.id === ev) : undefined;
        if (!natal && !others.length && !cur) return null;
        return <div className="chips" role="group" aria-label="Evento">
          {natal && <button type="button" className={'chip natal-c' + (f.cat === NATAL ? ' on' : '')} aria-pressed={f.cat === NATAL} onClick={() => { if (f.cat !== NATAL) prevCat.current = f.cat; autoCat.current = false; setF({ ...f, cat: f.cat === NATAL ? (prevCat.current !== NATAL ? prevCat.current : 'Outros') : NATAL }); }}>🎄 Natal{f.cat === NATAL ? ' ✓' : ''}</button>}
          {[...others, ...(cur ? [cur] : [])].map((c) => <button key={c.id} type="button" className={'chip ev-c' + (ev === c.id ? ' on' : '')} aria-pressed={ev === c.id} onClick={() => setEv(ev === c.id ? null : c.id)}>{c.emoji || '🎉'} {c.name}{ev === c.id ? ' ✓' : ''}</button>)}
        </div>; })()}
      <span className="lab">Quem pagou?</span>
      <div className="seg" role="radiogroup" aria-label="Quem pagou?">{ms.map((m) => <button key={m.id} role="radio" aria-checked={f.payer === m.id} className={f.payer === m.id ? 'pri' : ''} onClick={() => setF({ ...f, payer: m.id })}>{m.display_name}</button>)}</div>
      <span className="lab">Tipo</span>
      <div className="seg" role="radiogroup" aria-label="Tipo">
        <button role="radio" aria-checked={f.type === 'partilhada'} disabled={!other} className={f.type === 'partilhada' ? 'pri' : ''} onClick={() => setF({ ...f, type: 'partilhada' })}>Partilhada</button>
        <button role="radio" aria-checked={f.type === 'pessoal'} className={f.type === 'pessoal' ? 'pri' : ''} onClick={() => setF({ ...f, type: 'pessoal' })}>Pessoal</button>
      </div>
      <details ref={moreRef}>
        <summary>Mais opções (categoria, data, divisão)</summary>
        <Field label="Categoria"><select value={f.cat} onChange={(e) => pickCat(e.target.value)}>{!f.cat && <option value="" disabled>— escolhe —</option>}{f.cat && !CATS.includes(f.cat) && <option value={f.cat}>{f.cat} (antiga)</option>}{CATS.map((c) => <option key={c} value={c}>{c === NATAL ? 'Natal 🎄' : c}</option>)}</select></Field>
        {isKids(f.cat) && <><span className="lab">Subcategoria</span>
          <div className="chips t44" role="radiogroup" aria-label="Subcategoria">{SUBCATS.map((k) => <button key={k} role="radio" aria-checked={f.subcat === k} className={'chip' + (f.subcat === k ? ' on' : '')} onClick={() => setF({ ...f, subcat: f.subcat === k ? '' : k })}>{k}</button>)}</div></>}
        <Field label="Data"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <label className="check small"><input type="checkbox" checked={f.extra} onChange={(e) => setF({ ...f, extra: e.target.checked })} /> extraordinária (fora do normal)</label>
        {f.extra && <Field label="Razão"><input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="ex.: reparação do carro" /></Field>}
        {f.type === 'partilhada' && other && <>
          <span className="lab">Divisão</span>
          <div className="seg" role="radiogroup" aria-label="Divisão">
            <button role="radio" aria-checked={f.split === '50/50'} className={f.split === '50/50' ? 'pri' : ''} onClick={() => { setFull(false); setF({ ...f, split: '50/50' }); }}>50/50</button>
            <button role="radio" aria-checked={f.split === 'personalizada'} className={f.split === 'personalizada' ? 'pri' : ''} onClick={() => { setFull(false); setF({ ...f, split: 'personalizada' }); }}>Valores personalizados</button>
          </div>
          {full ? <p className="dim small">O outro paga 100% (fixa «o outro paga tudo»).</p> : f.split === 'personalizada' && <Field label={`A parte de ${me.display_name} (€)`}><input className="num" inputMode="decimal" value={f.mine} onChange={(e) => setF({ ...f, mine: e.target.value })} /></Field>}
        </>}
      </details>
      {preview && other && <p className="dim small">{me.display_name} {eur(preview[me.id])} · {other.display_name} {eur(preview[other.id])}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row">
        <button className="pri" disabled={busy} onClick={save}>{busy ? 'A guardar…' : 'Guardar despesa'}</button>
        <button onClick={close} disabled={busy}>Cancelar</button>
        {editing && <button className="danger" disabled={busy} onClick={remove}>Retirar</button>}
      </div>
    </div>
  );
}

/** Formulário preenchido a partir de uma fixa por lançar (nada é gravado sem confirmares). */
function fixaInit(x: Pendente, ms: Member[], me: string) {
  const p = x.p; const other = ms.find((m) => m.id !== me);
  const payer = p.owner_member && ms.some((m) => m.id === p.owner_member) ? p.owner_member : me;
  const pessoal = p.kind === 'pessoal' || !other;
  return { amount: x.amount != null ? centsToInput(x.amount) : '', desc: p.name, cat: p.category || 'Casa', payer, type: (pessoal ? 'pessoal' : 'partilhada') as Expense['type'],
    split: (!pessoal && p.split === 'outro100' ? 'personalizada' : '50/50') as Expense['split_mode'], mine: '', date: x.date, extra: false, reason: '', subcat: '' };
}

const MESL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export function SettleForm({ data, mutate, close, extra }: Ctx & { close: () => void }) {
  const b = useBalance(data); const ms = data.members;
  const refs = refMonths([...(data.closes ?? []), ...(extra?.closes ?? [])], todayIso()); const [refYm, setRefYm] = useState(refs[0]);
  const [from, setFrom] = useState(b.debt?.from ?? data.me!.id);
  const to = ms.find((m) => m.id !== from)?.id;
  const [amount, setAmount] = useState(b.debt ? centsToInput(b.debt.cents) : '');
  const [date, setDate] = useState(todayIso()); const [method, setMethod] = useState('MB WAY');
  const [confirmed, setConfirmed] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  if (!to) return <div className="card"><p>Falta a segunda pessoa na família.</p><button onClick={close}>Fechar</button></div>;
  const save = async () => {
    const c = parseCents(amount); setErr('');
    if (!c || c <= 0) return setErr('Indica um valor maior que zero.');
    setBusy(true);
    const id = uuid();
    const ok = await mutate(confirmed ? 'Liquidação confirmada.' : 'Liquidação registada como «por confirmar» (não conta no saldo).', 'settlements', 'create', id,
      { id, family_id: data.me!.family_id, from_member: from, to_member: to, amount_cents: c, date, method: method.trim() || null, confirmed, confirmed_at: null, is_deleted: false, created_at: new Date().toISOString(), ref_ym: refYm });
    setBusy(false); if (ok) close();
  };
  return (
    <div className="form">
      <h2>acerto já feito</h2>
      <span className="lab">Quem pagou?</span>
      <div className="seg" role="radiogroup" aria-label="Quem pagou?">{ms.map((m) => <button key={m.id} role="radio" aria-checked={from === m.id} className={from === m.id ? 'pri' : ''} onClick={() => setFrom(m.id)}>{m.display_name}</button>)}</div>
      <p className="dim small">Recebe: {nameOf(ms, to)}</p>
      <Field label="Quanto? (€)"><input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <span className="lab">Referente a</span>
      <div className="seg" role="radiogroup" aria-label="Referente a">{refs.map((y) => <button key={y} role="radio" aria-checked={refYm === y} className={refYm === y ? 'pri' : ''} onClick={() => setRefYm(y)}>{MESL[Number(y.slice(5, 7)) - 1]}</button>)}</div>
      <p className="dim small">Desconta no Keep e no «Fechar o mês» de {MESL[Number(refYm.slice(5, 7)) - 1]}.</p>
      <details><summary>Data e método</summary>
        <Field label="Data"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Método (opcional)"><input value={method} maxLength={40} onChange={(e) => setMethod(e.target.value)} placeholder="MB WAY, transferência, numerário…" /></Field>
      </details>
      <label className="check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Confirmo que o dinheiro já foi recebido</label>
      <p className="dim small">A app não faz pagamentos. Regista uma transferência já feita; desconta no saldo depois de confirmada e fica no histórico (conta uma só vez).</p>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row"><button className="pri" disabled={busy} onClick={save}>{busy ? 'A guardar…' : 'Registar acerto'}</button><button onClick={close} disabled={busy}>Cancelar</button></div>
    </div>
  );
}

/** fs-v56 — editar um acerto (valor, data, método, «referente a»). Ligado a um fecho: o fecho acompanha (o resto transita). Confirmado por outro: volta a «por confirmar». */
export function SettleEdit({ data, extra, s, mutate, close }: { data: FamilyData; extra: Extra; s: Settlement; mutate: Mutate; close: () => void }) {
  const closes = [...(data.closes ?? []), ...(extra?.closes ?? []).filter((c) => !(data.closes ?? []).some((d) => d.id === c.id))].filter((c) => !c.is_deleted);
  const link = closeOfSettlement(s, closes); const me = data.me!;
  const [amount, setAmount] = useState(centsToInput(s.amount_cents)); const [date, setDate] = useState(String(s.date).slice(0, 10)); const [method, setMethod] = useState(s.method ?? '');
  const base = s.ref_ym ?? String(s.date).slice(0, 7); const refs = [...new Set([...refMonths(closes, todayIso()), base])].sort();
  const [refYm, setRefYm] = useState(base); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const plan = planSettlementEdit(s, { amount_cents: parseCents(amount) ?? 0, date, method, ref_ym: refYm }, me.user_id, closes);
  const save = async () => {
    setErr('');
    if (plan.error) return setErr(plan.error);
    if (plan.none) return setErr('Não alteraste nada.');
    setBusy(true);
    const ok = await mutate(plan.resets ? 'Acerto atualizado: o outro tem de confirmar outra vez.' : 'Acerto atualizado.', 'settlements', 'patch', s.id, plan.patch);
    if (ok && link && plan.closePatch) await mutate(`Fecho de ${MESL[Number(link.ym.slice(5, 7)) - 1]} atualizado.`, 'month_closes', 'patch', link.id, plan.closePatch);
    setBusy(false); if (ok) close();
  };
  return (
    <div className="form">
      <h2>editar acerto</h2>
      <p className="dim small">{nameOf(data.members, s.from_member)} → {nameOf(data.members, s.to_member)}. Para mudar quem paga a quem, anula e cria outro.</p>
      <Field label="Quanto? (€)"><input className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      {link ? <p className="dim small">Ligado ao fecho de {MESL[Number(link.ym.slice(5, 7)) - 1]}: o fecho acompanha o valor e o que sobra transita para o mês seguinte.</p>
        : <><span className="lab">Referente a</span><div className="seg" role="radiogroup" aria-label="Referente a">{refs.map((y) => <button key={y} role="radio" aria-checked={refYm === y} className={refYm === y ? 'pri' : ''} onClick={() => setRefYm(y)}>{MESL[Number(y.slice(5, 7)) - 1]}</button>)}</div></>}
      <Field label="Data"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Nota / método (opcional)"><input value={method} maxLength={40} onChange={(e) => setMethod(e.target.value)} placeholder="MB WAY, transferência, numerário…" /></Field>
      {plan.resets && <p className="warn small">Este acerto já estava confirmado: ao mudar o valor, o outro tem de confirmar outra vez.</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row"><button className="pri" disabled={busy} onClick={save}>{busy ? 'A guardar…' : 'Guardar'}</button><button onClick={close} disabled={busy}>Cancelar</button></div>
    </div>
  );
}

export function Confirm({ e, ms, me, onToggle }: { e: Expense; ms: Member[]; me: string; onToggle?: (e: Expense) => void }) {
  if (e.type !== 'partilhada' || e.is_deleted) return null;
  const ok = !!e.confirmed_by; const rej = !ok && !!e.rejected_by;
  if (rej) { const mine = e.rejected_by === me; const label = `Rejeitada por ${nameOf(ms, e.rejected_by!)}: ${e.reject_reason ?? ''}${mine ? ' · tocar para retirar a rejeição' : ''}`;
    return <button className="cf bad" aria-label={label} title={label} disabled={!mine || !onToggle} onClick={() => onToggle?.(e)}>✗</button>; }
  const can = me !== e.paid_by && (!ok || e.confirmed_by === me);
  const label = ok ? `Confirmada por ${nameOf(ms, e.confirmed_by!)}${can ? ' · tocar para retirar' : ''}` : can ? 'Confirmar este valor' : `Por confirmar pelo outro membro`;
  return <button className={'cf' + (ok ? ' on' : '')} aria-label={label} title={label} disabled={!can || !onToggle} onClick={() => onToggle?.(e)}>{ok ? '✓' : '○'}</button>;
}

export function ExpenseRow({ e, ms, onEdit, s, me, onConfirm, onReject }: { e: Expense; ms: Member[]; onEdit?: () => void; s?: 'pending' | 'failed'; me?: string; onConfirm?: (e: Expense) => void; onReject?: (e: Expense) => void }) {
  // ✗ «rejeitar valor»: quem não pagou, numa despesa partilhada por confirmar ou confirmada por si (não rejeitada)
  const canReject = !!me && !!onReject && e.type === 'partilhada' && !e.is_deleted && me !== e.paid_by && !e.rejected_by && (!e.confirmed_by || e.confirmed_by === me);
  return (
    <li id={'e-' + e.id} className={'li pay-' + payerTone(ms, e.paid_by) + (e.is_deleted ? ' gone' : '')}>
      {me && <Confirm e={e} ms={ms} me={me} onToggle={onConfirm} />}
      <div className="grow"><div>{e.description}{e.is_deleted && ' (retirada)'}{e.extraordinary && <span className="warn small"> · extraordinária</span>} <Mark s={s} /></div>
        <div className="dim small">{ptDate(e.date)} · {e.category} · pagou {nameOf(ms, e.paid_by)} · {e.type === 'pessoal' ? 'pessoal' : e.split_mode === '50/50' ? 'partilhada 50/50' : 'partilhada (personalizada)'}</div>
        {e.reason && <div className="small warn">razão: {e.reason}</div>}
        {e.rejected_by && !e.confirmed_by && <div className="small warn">rejeitada por {nameOf(ms, e.rejected_by)}: {e.reject_reason}</div>}</div>
      {me ? <Effect c={settlementEffect(e, me)} total={e.amount_cents} /> : <span className="num">{eur(e.amount_cents)}</span>}
      {e.receipt_path && <button className="link" aria-label="Ver talão" onClick={() => openReceipt(e.receipt_path!)}>🧾</button>}
      {canReject && <button className="rej" aria-label={`Rejeitar valor de ${e.description}`} title="Rejeitar valor" onClick={() => onReject!(e)}><IcX /></button>}
      {onEdit && !e.is_deleted && <button onClick={onEdit} aria-label={`Editar ${e.description}`}>Editar</button>}
    </li>
  );
}

export const budgetName = (b: Budget, ms: Member[]) => (b.category === '*' ? 'tudo' : b.category) + ' · ' + (b.member_id ? nameOf(ms, b.member_id) : 'casa');
export function Limits({ data }: { data: FamilyData }) {
  const u = usage(data.budgets, data.expenses, todayIso().slice(0, 7));
  if (!u.length) return null;
  return (<ul className="list limits" aria-label="Limites do mês">{u.map((x) => (
    <li key={x.budget.id} className={'lim ' + x.level}>
      <div className="kv small"><span>{budgetName(x.budget, data.members)}</span><span className="num">{eur(x.spent)} / {eur(x.budget.limit_cents)}{x.level === 'over' ? ' · passou' : ''}</span></div>
      <div className="bar"><i style={{ width: Math.min(100, x.ratio * 100) + '%' }} /></div></li>))}</ul>);
}
export function LimitsEdit({ data, mutate }: Ctx) {
  const ms = data.members, me = data.me!;
  const [f, setF] = useState({ cat: 'Supermercado', who: '', v: '' }); const [err, setErr] = useState('');
  const add = async () => {
    const c = parseCents(f.v); if (!c || c <= 0) return setErr('Indica um limite maior que zero.');
    const member_id = f.who || null;
    if (data.budgets.some((b) => b.category === f.cat && b.member_id === member_id)) return setErr('Já existe esse limite: altera-o na lista.');
    const id = uuid(); setErr('');
    if (await mutate('Limite guardado.', 'budgets', 'create', id, { id, family_id: me.family_id, category: f.cat, member_id, limit_cents: c, is_deleted: false, created_at: new Date().toISOString() })) setF({ ...f, v: '' });
  };
  const edit = (b: Budget) => { const v = prompt(`Novo limite mensal para ${budgetName(b, ms)} (€):`, centsToInput(b.limit_cents)); if (v == null) return; const c = parseCents(v); if (c && c > 0) mutate('Limite atualizado.', 'budgets', 'patch', b.id, { limit_cents: c }); };
  const del = (b: Budget) => { if (confirm(`Apagar o limite ${budgetName(b, ms)}?`)) mutate('Limite apagado.', 'budgets', 'patch', b.id, { is_deleted: true }); };
  return (<><h3>limites mensais</h3>
    <p className="dim small">casa = despesas partilhadas · pessoa = despesas pessoais dessa pessoa · aviso a 80%, alerta a 100%</p>
    <ul className="list">{data.budgets.map((b) => <li key={b.id} className="li"><span className="grow">{budgetName(b, ms)}</span><span className="num">{eur(b.limit_cents)}</span><button className="link" onClick={() => edit(b)}>alterar</button><button className="link" onClick={() => del(b)}>apagar</button></li>)}
      {!data.budgets.length && <li className="li dim small">sem limites ainda</li>}</ul>
    <div className="row">
      <select aria-label="Categoria" value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}><option value="*">tudo</option>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
      <select aria-label="De quem" value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })}><option value="">casa</option>{ms.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</select>
      <input aria-label="Limite €/mês" inputMode="decimal" placeholder="€/mês" value={f.v} onChange={(e) => setF({ ...f, v: e.target.value })} style={{ width: '6em' }} />
      <button className="pri" onClick={add}>+</button></div>
    {err && <p className="err small" role="alert">{err}</p>}</>);
}

export function Effect({ c, total }: { c: number; total?: number }) {
  const cls = c > 0 ? 'pos' : c < 0 ? 'neg' : 'neu';
  return <span className={'num eff ' + cls}><b>{c > 0 ? '+' : c < 0 ? '−' : ''}{eur(Math.abs(c))}</b>{total != null && <small className="dim">pago {eur(total)}</small>}</span>;
}

export function Notes({ notes }: { notes: FamilyData['notes'] }) {
  return <ul className="list">{notes.map((n) => <li key={n.id} className="li"><span className="grow">{n.title}</span><span className="num">{n.value_text}</span></li>)}</ul>;
}

function useLock() {
  const [locked, setLocked] = useState(() => shouldLock(lockEnabled(), null, Date.now()));
  useEffect(() => {
    let hiddenAt: number | null = Date.now();
    const f = () => { if (document.hidden) hiddenAt = Date.now(); else if (shouldLock(lockEnabled(), hiddenAt, Date.now())) setLocked(true); };
    document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f);
  }, []);
  return [locked, () => setLocked(false)] as const;
}
function LockScreen({ done }: { done: () => void }) {
  const [err, setErr] = useState('');
  const go = async () => { setErr(''); try { await unlock(); done(); } catch (e) { setErr(msg(e)); } };
  useEffect(() => { go(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (<div className="lockscreen" role="dialog" aria-label="App bloqueada">
    <picture><source srcSet="./icon-192.avif" type="image/avif" /><source srcSet="./icon-192.webp" type="image/webp" /><img src="./icon-192.png" alt="" width="96" height="96" loading="lazy" decoding="async" /></picture>
    <button className="pri wide" onClick={go}>desbloquear com impressão digital</button>
    {err && <p className="err small" role="alert">{err}</p>}
    <button className="link" onClick={async () => { disableLock(); await supabase.auth.signOut(); done(); }}>entrar com email e palavra-passe</button>
  </div>);
}
export function displayMode(): 'fullscreen' | 'standalone' | 'browser' {
  const q = (m: string) => window.matchMedia?.(`(display-mode: ${m})`).matches;
  if (q('fullscreen') || document.fullscreenElement) return 'fullscreen';
  if (q('standalone') || (navigator as Navigator & { standalone?: boolean }).standalone) return 'standalone';
  return 'browser';
}