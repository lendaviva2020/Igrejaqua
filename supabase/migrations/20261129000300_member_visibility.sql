-- IGREJAQUA — visibilidade do membro comum (decisão do responsável, 2026-11-29):
--   * Ministérios: o membro vê só os ministérios de que participa (e quem está neles). Administração e liderança
--     (papel leader) veem todos. O NOME dos ministérios continua legível (aparece em comunicados e na agenda).
--   * Células: o membro vê só a própria célula (participante ou líder). Administração e liderança veem todas.
--   * Repertório e Agenda continuam visíveis a todos os membros (somente leitura para quem não tem permissão).
-- Antes, qualquer membro ativo lia a composição de todos os ministérios e todas as células pela API.

create or replace function private.is_church_staff(p_church uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_church_role(p_church, array['admin', 'leader']::public.membership_role[])
$$;
revoke all on function private.is_church_staff(uuid) from public, anon;
grant execute on function private.is_church_staff(uuid) to authenticated;

-- Integrantes de ministério: a própria participação, os colegas dos ministérios em que serve, ou administração/liderança.
drop policy mm_select on public.ministry_memberships;
create policy mm_select on public.ministry_memberships for select to authenticated
  using (private.is_active_member(church_id)
         and (private.is_church_staff(church_id)
              or membership_id = private.current_membership_id(church_id)
              or private.is_ministry_member(church_id, ministry_id)));

-- Células: só quem participa (ou lidera), ou administração/liderança.
drop policy cells_select on public.cell_groups;
create policy cells_select on public.cell_groups for select to authenticated
  using (private.is_active_member(church_id) and (private.is_church_staff(church_id) or private.is_cell_member(church_id, id)));

drop policy cell_members_select on public.cell_members;
create policy cell_members_select on public.cell_members for select to authenticated
  using (private.is_church_staff(church_id) or private.is_cell_member(church_id, cell_id));

drop policy cell_meetings_select on public.cell_meetings;
create policy cell_meetings_select on public.cell_meetings for select to authenticated
  using (private.is_church_staff(church_id) or private.is_cell_member(church_id, cell_id));
