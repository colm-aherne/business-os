-- =============================================================================
-- Business OS: Phase 2 (business modules)
--   * Keyword search over documents and their chunks (works without an AI key;
--     vector search arrives with retrieval in Phase 3).
--   * search_documents(): ranked results with a highlighted snippet.
--   * Pipeline stage positions are unique per business.
--   * Documents remember who uploaded them and the extracted character count.
-- =============================================================================

-- Documents: searchable title/description/note body.
alter table public.documents
  add column if not exists extracted_chars integer,
  add column if not exists search tsvector generated always as (
    setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english'::regconfig, coalesce(description, '')), 'B') ||
    setweight(to_tsvector('english'::regconfig, coalesce(left(body, 100000), '')), 'C')
  ) stored;

create index if not exists documents_search_idx on public.documents using gin (search);

-- Chunks: searchable content.
alter table public.document_chunks
  add column if not exists search tsvector generated always as (
    to_tsvector('english'::regconfig, content)
  ) stored;

create index if not exists document_chunks_search_idx on public.document_chunks using gin (search);

-- Stage order is meaningful; keep it unambiguous. Deferrable so a reorder can
-- swap positions inside one transaction.
alter table public.pipeline_stages
  add constraint pipeline_stages_business_position_key
  unique (business_id, position) deferrable initially deferred;

-- Ranked keyword search across a business's documents. SECURITY INVOKER: RLS on
-- documents and document_chunks still decides what the caller can see.
create or replace function public.search_documents(
  target_business_id uuid,
  query text,
  max_results integer default 20
)
returns table (
  document_id uuid,
  title text,
  category text,
  source public.document_source,
  created_at timestamptz,
  rank real,
  snippet text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select websearch_to_tsquery('english'::regconfig, query) as tsq
  ),
  chunk_hits as (
    select distinct on (c.document_id)
      c.document_id,
      ts_rank(c.search, q.tsq) as rank,
      ts_headline('english'::regconfig, c.content, q.tsq,
        'StartSel=<<, StopSel=>>, MaxWords=28, MinWords=12, MaxFragments=1') as snippet
    from public.document_chunks c, q
    where c.business_id = target_business_id
      and c.search @@ q.tsq
    order by c.document_id, ts_rank(c.search, q.tsq) desc
  ),
  doc_hits as (
    select d.id as document_id, ts_rank(d.search, q.tsq) * 2 as rank
    from public.documents d, q
    where d.business_id = target_business_id
      and d.search @@ q.tsq
  ),
  combined as (
    select document_id, max(rank) as rank
    from (select document_id, rank from chunk_hits union all select document_id, rank from doc_hits) u
    group by document_id
  )
  select
    d.id,
    d.title,
    d.category,
    d.source,
    d.created_at,
    c.rank::real,
    coalesce(ch.snippet, left(coalesce(d.description, d.body, ''), 200))
  from combined c
  join public.documents d on d.id = c.document_id
  left join chunk_hits ch on ch.document_id = c.document_id
  order by c.rank desc, d.created_at desc
  limit greatest(1, least(max_results, 100));
$$;

revoke execute on function public.search_documents(uuid, text, integer) from public, anon;
grant execute on function public.search_documents(uuid, text, integer) to authenticated;

-- Delete a project, optionally with its tasks, in one transaction.
-- SECURITY INVOKER: RLS decides whether the caller may delete these rows.
create or replace function public.delete_project(target_project_id uuid, delete_tasks boolean default false)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  deleted_count integer;
begin
  if delete_tasks then
    delete from public.tasks where project_id = target_project_id;
  end if;
  delete from public.projects where id = target_project_id;
  get diagnostics deleted_count = row_count;
  return deleted_count = 1;
end;
$$;

revoke execute on function public.delete_project(uuid, boolean) from public, anon;
grant execute on function public.delete_project(uuid, boolean) to authenticated;
