-- IGREJAQUA — contribuições aprovadas entram sozinhas no livro-caixa (Financeiro).
-- Antes, uma contribuição confirmada (pela chave Pix ou pelo Mercado Pago) ficava só em /contribuir e o Financeiro
-- continuava zerado. Agora:
--   * status → approved  : cria UM lançamento de entrada (idempotente: índice único por cobrança);
--   * status → refunded  : estorna esse lançamento (se a tesouraria ainda não o estornou à mão).
-- Privacidade (R-27): o lançamento NÃO identifica quem contribuiu — só finalidade, valor e a referência do Pix.

-- Lançamento gerado por contribuição: aponta para a cobrança de origem; quem lançou pode ser o sistema (Mercado Pago).
alter table public.finance_entries
  add column source_charge_id uuid,
  add constraint finance_entries_source_charge_fk foreign key (church_id, source_charge_id) references public.pix_charges (church_id, id),
  alter column created_by_membership_id drop not null,
  add constraint finance_entries_author_check check (created_by_membership_id is not null or source_charge_id is not null),
  drop constraint finance_entries_check,
  -- Estorno automático (reembolso no provedor) não tem pessoa responsável.
  add constraint finance_entries_void_check check ((voided_at is null) = (voided_reason is null) and (voided_at is not null or voided_by_membership_id is null));
create unique index finance_entries_source_charge_idx on public.finance_entries (church_id, source_charge_id) where source_charge_id is not null;
comment on column public.finance_entries.source_charge_id is 'Contribuição (pix_charges) que gerou este lançamento automaticamente; nulo para lançamentos manuais.';

-- O cliente nunca informa a origem: só o banco liga cobrança e lançamento.
revoke insert on public.finance_entries from authenticated;
grant insert (church_id, kind, category_id, occurred_on, amount_cents, description, reference, created_by_membership_id) on public.finance_entries to authenticated;

/** Categoria de entrada da finalidade (reaproveita a que a igreja já tiver com o mesmo nome). */
create or replace function private.contribution_category(p_church uuid, p_purpose text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := case p_purpose when 'dizimo' then 'Dízimos' when 'oferta' then 'Ofertas' when 'missoes' then 'Missões' else 'Outras contribuições' end;
  v_id uuid;
begin
  select c.id into v_id from public.finance_categories c where c.church_id = p_church and c.kind = 'entrada' and lower(c.name) = lower(v_name);
  if v_id is not null then return v_id; end if;
  insert into public.finance_categories (church_id, name, kind) values (p_church, v_name, 'entrada')
    on conflict (church_id, kind, lower(name)) do nothing
    returning id into v_id;
  if v_id is null then -- criada em paralelo por outra transação
    select c.id into v_id from public.finance_categories c where c.church_id = p_church and c.kind = 'entrada' and lower(c.name) = lower(v_name);
  end if;
  return v_id;
end $$;
revoke all on function private.contribution_category(uuid, text) from public, anon, authenticated;

/** Registra no livro-caixa uma contribuição aprovada. Idempotente. */
create or replace function private.record_contribution_entry(p_charge public.pix_charges) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tz text;
  v_day date;
  v_author uuid;
begin
  select coalesce(ch.timezone, 'America/Sao_Paulo') into v_tz from public.churches ch where ch.id = p_charge.church_id;
  -- Data local da igreja; nunca no futuro (a restrição do livro-caixa compara com current_date).
  v_day := least((coalesce(p_charge.paid_at, now()) at time zone v_tz)::date, current_date);
  -- Confirmação manual: quem conferiu é o autor. Confirmação automática (Mercado Pago): sistema (nulo).
  if p_charge.confirmed_by is not null then
    select cm.id into v_author from public.church_memberships cm where cm.church_id = p_charge.church_id and cm.user_id = p_charge.confirmed_by;
  end if;
  insert into public.finance_entries (church_id, kind, category_id, occurred_on, amount_cents, description, reference, created_by_membership_id, source_charge_id)
  values (
    p_charge.church_id, 'entrada', private.contribution_category(p_charge.church_id, p_charge.purpose), v_day, p_charge.amount_cents,
    case p_charge.purpose when 'dizimo' then 'Dízimo' when 'oferta' then 'Oferta' when 'missoes' then 'Missões' else 'Contribuição' end
      || case p_charge.provider when 'mercadopago' then ' via Pix (Mercado Pago)' else ' via Pix (chave da igreja)' end,
    left(case when p_charge.pix_txid is not null then 'Pix ' || p_charge.pix_txid
              when p_charge.provider_payment_id is not null then 'Mercado Pago ' || p_charge.provider_payment_id end, 60),
    v_author, p_charge.id)
  on conflict (church_id, source_charge_id) where source_charge_id is not null do nothing;
end $$;
revoke all on function private.record_contribution_entry(public.pix_charges) from public, anon, authenticated;

create or replace function private.sync_contribution_finance() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    perform private.record_contribution_entry(new);
  elsif tg_op = 'UPDATE' and new.status = 'refunded' and old.status is distinct from 'refunded' then
    update public.finance_entries e
       set voided_at = now(), voided_reason = 'Contribuição devolvida ao contribuinte (reembolso)'
     where e.church_id = new.church_id and e.source_charge_id = new.id and e.voided_at is null;
  end if;
  return new;
end $$;
revoke all on function private.sync_contribution_finance() from public, anon, authenticated;
create trigger trg_pix_charges_finance after insert or update of status on public.pix_charges
  for each row execute function private.sync_contribution_finance();

-- Contribuições já aprovadas antes desta migration também entram no livro-caixa.
do $$
declare r public.pix_charges;
begin
  for r in select * from public.pix_charges where status = 'approved' loop
    perform private.record_contribution_entry(r);
  end loop;
end $$;
