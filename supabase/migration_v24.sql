-- v24 (fs-v49): acertos avulsos «referente a» um mês. Só acrescenta uma coluna opcional; nada é apagado.
-- ref_ym = mês a que o acerto diz respeito (AAAA-MM). Vazio → conta no mês do fecho a que está ligado (month_closes.settlement_id),
-- senão no mês da data. Usado pelo Keep («Já acertado») e pelo «Fechar o mês» (só propõe o que falta).
-- Os dados (que acerto é de que mês) vivem só na base de dados, nunca neste repositório.
alter table public.settlements add column if not exists ref_ym text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'settlements_ref_ym_chk') then
    alter table public.settlements add constraint settlements_ref_ym_chk check (ref_ym is null or ref_ym ~ '^\d{4}-(0[1-9]|1[0-2])$');
  end if;
end $$;
