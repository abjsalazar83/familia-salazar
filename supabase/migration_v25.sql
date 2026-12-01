-- v25 (fs-v56): rejeitar despesa, editar/anular acertos, fecho em sintonia com o acerto.
-- ORDEM: aplicar ANTES de publicar a app fs-v56 (a app nova usa estas colunas). A app antiga (fs-v49) continua a funcionar depois desta migration.
-- Só acrescenta colunas/funções; nada é apagado. Revert: revert_v25_2026-12-01.sql (em familia-salazar-private, fora do repositório).
-- Testada em transação com rollback no Postgres real (ver relatório); idempotente (create or replace / if not exists).

-- 1) Despesa rejeitada (contestada) pelo outro membro, com motivo ---------------------------------------------------------
alter table public.expenses add column if not exists rejected_by uuid references public.family_members(id);
alter table public.expenses add column if not exists rejected_at timestamptz;
alter table public.expenses add column if not exists reject_reason text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'expenses_reject_reason_chk') then
    alter table public.expenses add constraint expenses_reject_reason_chk check (reject_reason is null or length(btrim(reject_reason)) between 1 and 200);
  end if;
end $$;

-- Regras: só quem NÃO pagou rejeita, em seu nome, com motivo; rejeitar retira a confirmação própria.
-- Confirmar, ou o pagador mudar valor/divisão/pagador/tipo, limpa a rejeição (volta a «por confirmar»). Quem rejeitou pode retirá-la.
-- Retirar a confirmação (já permitido) mantém-se como está.
create or replace function public.guard_expense_confirm()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid; changed boolean; confirming boolean;
begin
  if auth.uid() is null then return new; end if; -- service role / SQL editor
  select id into me from family_members where user_id = auth.uid() and family_id = new.family_id;
  if tg_op = 'INSERT' then
    new.confirmed_by := null; new.confirmed_at := null; new.rejected_by := null; new.rejected_at := null; new.reject_reason := null; return new;
  end if;
  changed := new.amount_cents is distinct from old.amount_cents or new.paid_by is distinct from old.paid_by
          or new.shares is distinct from old.shares or new.type is distinct from old.type;
  -- rejeitar
  if new.rejected_by is distinct from old.rejected_by and new.rejected_by is not null then
    if new.rejected_by is distinct from me then raise exception 'Só podes rejeitar em teu nome'; end if;
    if me = new.paid_by then raise exception 'Quem pagou não rejeita a própria despesa'; end if;
    if new.reject_reason is null or length(btrim(new.reject_reason)) = 0 then raise exception 'Indica o motivo da rejeição'; end if;
    new.rejected_at := now(); new.confirmed_by := null; new.confirmed_at := null;
    return new;
  end if;
  -- retirar a rejeição (só quem rejeitou; o pagador limpa-a ao corrigir a despesa, abaixo)
  if new.rejected_by is null and old.rejected_by is not null and not changed and new.confirmed_by is not distinct from old.confirmed_by then
    if old.rejected_by is distinct from me then raise exception 'Só quem rejeitou pode retirar a rejeição'; end if;
  end if;
  -- confirmar / retirar confirmação (como na v9)
  confirming := false;
  if new.confirmed_by is distinct from old.confirmed_by then
    if new.confirmed_by is null then
      if old.confirmed_by is distinct from me then raise exception 'Só quem confirmou pode retirar a confirmação'; end if;
      new.confirmed_at := null;
    else
      if new.confirmed_by is distinct from me then raise exception 'Só podes confirmar em teu nome'; end if;
      if me = new.paid_by then raise exception 'Quem pagou não confirma a própria despesa'; end if;
      new.confirmed_at := now(); confirming := true;
    end if;
  elsif changed then
    new.confirmed_by := null; new.confirmed_at := null;
  else
    new.confirmed_at := old.confirmed_at;
  end if;
  -- limpa a rejeição ao confirmar ou quando a despesa é corrigida; senão não deixa mexer nos campos por fora
  if confirming or changed or (new.rejected_by is null and old.rejected_by is not null) then
    new.rejected_by := null; new.rejected_at := null; new.reject_reason := null;
  else
    new.rejected_by := old.rejected_by; new.rejected_at := old.rejected_at; new.reject_reason := old.reject_reason;
  end if;
  return new;
end $$;

-- 2) Acertos: editar valor/data/nota/método, anular (soft delete), com registo das alterações -----------------------------
alter table public.settlements add column if not exists edited_at timestamptz;
alter table public.settlements add column if not exists edited_by uuid references auth.users(id);
alter table public.settlements add column if not exists edit_log jsonb not null default '[]'::jsonb;   -- valores anteriores, por ordem

create or replace function public.validate_settlement()
returns trigger language plpgsql set search_path = public as $$
declare vals boolean;
begin
  if not exists (select 1 from family_members where id = new.from_member and family_id = new.family_id)
     or not exists (select 1 from family_members where id = new.to_member and family_id = new.family_id) then
    raise exception 'Liquidação entre pessoas fora da família';
  end if;
  if tg_op = 'UPDATE' then
    new.family_id := old.family_id; new.created_by := old.created_by; new.created_at := old.created_at;
    new.edit_log := old.edit_log; new.edited_at := old.edited_at; new.edited_by := old.edited_by;
    vals := new.amount_cents is distinct from old.amount_cents or new.from_member is distinct from old.from_member or new.to_member is distinct from old.to_member;
    if old.confirmed and not new.confirmed and not vals and not new.is_deleted then
      raise exception 'Uma liquidação confirmada não pode voltar atrás';
    end if;
    -- mudar valor/pessoas de um acerto confirmado: só quem o confirmou (o recetor) mantém a confirmação; outra pessoa → volta a «por confirmar»
    if old.confirmed and vals and not new.is_deleted and auth.uid() is not null and old.confirmed_by is distinct from auth.uid() then
      new.confirmed := false; new.confirmed_at := null; new.confirmed_by := null;
    end if;
    if vals or new.date is distinct from old.date or new.method is distinct from old.method or new.ref_ym is distinct from old.ref_ym or new.is_deleted is distinct from old.is_deleted then
      new.edited_at := now(); new.edited_by := auth.uid();
      new.edit_log := old.edit_log || jsonb_build_array(jsonb_build_object('at', now(), 'by', auth.uid(), 'amount_cents', old.amount_cents, 'date', old.date,
        'method', old.method, 'ref_ym', old.ref_ym, 'from', old.from_member, 'to', old.to_member, 'confirmed', old.confirmed, 'is_deleted', old.is_deleted));
    end if;
  end if;
  if new.confirmed and (tg_op = 'INSERT' or not old.confirmed) then
    new.confirmed_at := now(); new.confirmed_by := auth.uid();
  end if;
  return new;
end $$;

-- 3) Fecho do mês acompanha o acerto a que está ligado (month_closes.settlement_id), de forma atómica ---------------------
--    · acerto anulado → o fecho é anulado (soft delete) = mês reaberto;
--    · valor alterado → paid_cents = novo valor; carry_cents = (paid + carry) − novo valor (o que faltava no fecho não muda); nunca negativo.
create or replace function public.sync_close_with_settlement()
returns trigger language plpgsql security definer set search_path = public as $$
declare c record;
begin
  for c in select id, ym, family_id, paid_cents, carry_cents from month_closes where settlement_id = new.id and not is_deleted loop
    -- a ordem dos meses não se parte: com um fecho posterior ativo, reabre-se primeiro esse (SQL de manutenção, sem sessão, não é travado)
    if auth.uid() is not null and (new.is_deleted and not old.is_deleted or new.amount_cents is distinct from old.amount_cents)
       and exists (select 1 from month_closes m where m.family_id = c.family_id and not m.is_deleted and m.ym > c.ym) then
      raise exception 'Há meses seguintes já fechados: reabre-os primeiro';
    end if;
    if new.is_deleted and not old.is_deleted then
      update month_closes set is_deleted = true where id = c.id;
    elsif new.amount_cents is distinct from old.amount_cents then
      if new.amount_cents > c.paid_cents + c.carry_cents then raise exception 'O acerto não pode passar o que faltava no fecho do mês'; end if;
      update month_closes set paid_cents = new.amount_cents, carry_cents = c.paid_cents + c.carry_cents - new.amount_cents where id = c.id;
    end if;
    if new.from_member is distinct from old.from_member or new.to_member is distinct from old.to_member then
      raise exception 'Não se muda quem paga a quem num acerto ligado a um fecho; anula e cria outro';
    end if;
  end loop;
  return null;
end $$;
drop trigger if exists settlements_sync_close on public.settlements;
create trigger settlements_sync_close after update on public.settlements
  for each row execute function public.sync_close_with_settlement();

-- RLS: já permite select/insert/update a membros da família em expenses, settlements e month_closes; não há policy de delete (soft delete apenas). Nada a mudar.
