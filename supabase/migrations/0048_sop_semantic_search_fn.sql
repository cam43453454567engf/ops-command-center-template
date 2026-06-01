-- 0048_sop_semantic_search_fn.sql
--
-- Postgres function called from /api/sops/search. Returns top-k cosine
-- matches across t56_sop_ongoing, t54_sop_bootcamp_modules, and
-- (optionally) t57_sop_ceo_vault, ordered by similarity desc.
--
-- Why a function instead of inline SELECT: the dashboard's
-- admin_exec_sql RPC returns {ok: true} for SELECT statements without
-- the actual rows. Wrapping the search in a `returns table` function
-- and calling it via /rest/v1/rpc/sop_semantic_search gives us proper
-- JSON rows back.

create or replace function sop_semantic_search(
  query_vec vector(1536),
  include_vault boolean default false,
  k int default 8
)
returns table (
  source     text,
  id         text,
  name       text,
  context    text,
  link       text,
  similarity float8
)
language sql stable as $$
  with sop_hits as (
    select 'sop' as source, id::text, name,
           coalesce(position, department) as context,
           link,
           1 - (embedding <=> query_vec) as similarity
    from t56_sop_ongoing
    where embedding is not null
    order by embedding <=> query_vec
    limit k
  ),
  module_hits as (
    select 'bootcamp_module' as source, m.id::text, m.name,
           (b.name || ' · ' || f.name) as context,
           coalesce(m.video_url, m.sop_link) as link,
           1 - (m.embedding <=> query_vec) as similarity
    from t54_sop_bootcamp_modules m
    join t53_sop_bootcamp_folders f on f.id = m.folder_id
    join t52_sop_bootcamps b on b.id = f.bootcamp_id
    where m.embedding is not null
    order by m.embedding <=> query_vec
    limit k
  ),
  vault_hits as (
    select 'vault' as source, id::text, name, coalesce(category, '') as context, link,
           1 - (embedding <=> query_vec) as similarity
    from t57_sop_ceo_vault
    where embedding is not null and include_vault
    order by embedding <=> query_vec
    limit k
  )
  select * from (
    select * from sop_hits
    union all select * from module_hits
    union all select * from vault_hits
  ) all_hits
  order by similarity desc
  limit k * 2;
$$;
