-- 0047_sop_embeddings.sql
--
-- Add vector embedding columns to the SOP-searchable surfaces so we can
-- do semantic search via pgvector cosine similarity. Powers the AI
-- search bar on /sops (\"how do I onboard a new client?\" → matches
-- across SOP names, position, software, AND bootcamp module names).
--
-- Embedding model: text-embedding-3-small (1536 dims, OpenAI). Cheap
-- (~$0.02 per 1M tokens), fast, plenty for SOP-name matching.
--
-- Embeddings are populated lazily by /api/sops/embed which iterates
-- over rows where embedding IS NULL and fills them in. Safe to re-run.

create extension if not exists vector;

alter table t56_sop_ongoing
  add column if not exists embedding vector(1536);

alter table t54_sop_bootcamp_modules
  add column if not exists embedding vector(1536);

alter table t57_sop_ceo_vault
  add column if not exists embedding vector(1536);

-- IVFFLAT indexes for fast cosine-distance search. Lists value scales
-- with rowcount; for the SOP corpus (~50-200 rows per table) lists=10
-- is plenty. Re-run REINDEX manually if the table grows past ~1k rows.
create index if not exists t56_sop_ongoing_embedding_idx
  on t56_sop_ongoing using ivfflat (embedding vector_cosine_ops) with (lists = 10);

create index if not exists t54_sop_bootcamp_modules_embedding_idx
  on t54_sop_bootcamp_modules using ivfflat (embedding vector_cosine_ops) with (lists = 10);

create index if not exists t57_sop_ceo_vault_embedding_idx
  on t57_sop_ceo_vault using ivfflat (embedding vector_cosine_ops) with (lists = 10);
