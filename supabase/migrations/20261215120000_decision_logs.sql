-- Anonymous decision notes. Only the server, using the service role, can read or write.
-- Turn on Lovable Cloud, then run this in the database SQL editor if the table is not there yet.

create table if not exists public.decision_logs (
  id uuid primary key,
  created_at timestamptz not null default now(),
  anon_id uuid not null,
  source text not null check (source in ('web', 'extension')),
  from_example_chip boolean not null default false,
  query_text text not null,
  price numeric,
  router_category text,
  interpretation text,
  interpretation_edited boolean not null default false,
  questions_answers jsonb not null default '[]'::jsonb,
  verdict text,
  score numeric,
  reason text,
  feedback_right boolean,
  feedback_text text
);

alter table public.decision_logs enable row level security;

revoke all on table public.decision_logs from anon, authenticated;

create index if not exists decision_logs_created_at_idx
  on public.decision_logs (created_at desc);
