-- =============================================================================
-- Business OS: Phase 4 (AI execution)
-- The approval lifecycle of public.ai_actions, enforced in the database so no code path (or direct API call) can skip it:
--
--   proposed ─┬─> pending_approval ─┬─> approved ──> executing ─┬─> succeeded
--             │                     ├─> rejected                └─> failed
--             │                     ├─> expired
--             └─> cancelled <───────┴── (approved can also be cancelled before it runs)
--
--   * A "prepare" action (a draft with no effect outside Business OS) may be inserted straight as succeeded.
--   * Terminal states (succeeded, failed, rejected, cancelled, expired) never change again.
--   * What the owner approves is what runs: tool_name, permission_level and input_data can't change after insert.
--   * An execute-level action can only be inserted as proposed or pending_approval.
-- =============================================================================

create or replace function public.ai_actions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  allowed boolean;
begin
  if tg_op = 'INSERT' then
    if new.permission_level = 'execute' and new.status not in ('proposed', 'pending_approval') then
      raise exception 'An AI action that changes data must start as a proposal awaiting approval'
        using errcode = 'check_violation';
    end if;
    if new.permission_level = 'execute' and not new.approval_required then
      raise exception 'Changes proposed by the AI always need approval'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.tool_name is distinct from old.tool_name
     or new.permission_level is distinct from old.permission_level
     or new.input_data is distinct from old.input_data
     or new.business_id is distinct from old.business_id
     or new.approval_required is distinct from old.approval_required then
    raise exception 'An AI action''s content can''t change after it is proposed'
      using errcode = 'check_violation';
  end if;

  if new.status is distinct from old.status then
    allowed := case old.status
      when 'proposed'         then new.status in ('pending_approval', 'cancelled')
      when 'pending_approval' then new.status in ('approved', 'rejected', 'expired', 'cancelled')
      when 'approved'         then new.status in ('executing', 'cancelled')
      when 'executing'        then new.status in ('succeeded', 'failed')
      else false
    end;
    if not allowed then
      raise exception 'AI action can''t go from % to %', old.status, new.status
        using errcode = 'check_violation';
    end if;
  elsif old.status in ('succeeded', 'failed', 'rejected', 'cancelled', 'expired')
        and (new.result is distinct from old.result or new.error is distinct from old.error) then
    raise exception 'A finished AI action can''t be changed'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger ai_actions_guard
  before insert or update on public.ai_actions
  for each row execute function public.ai_actions_guard();

create index if not exists ai_actions_message_idx on public.ai_actions (message_id);
