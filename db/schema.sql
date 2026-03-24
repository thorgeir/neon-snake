create extension if not exists pgcrypto;

create table if not exists groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  invite_secret_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists runs (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  run_token_hash text not null,
  issued_at timestamptz not null default now(),
  consumed_at timestamptz,
  expires_at timestamptz not null,
  client_ip text
);

create unique index if not exists runs_run_token_hash_idx on runs(run_token_hash);
create index if not exists runs_group_id_idx on runs(group_id);

create table if not exists scores (
  id bigserial primary key,
  group_id uuid not null references groups(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 1 and 24),
  score integer not null check (score >= 0 and score <= 1000000),
  duration_ms integer not null check (duration_ms >= 0 and duration_ms <= 36000000),
  created_at timestamptz not null default now()
);

create index if not exists scores_group_id_score_idx on scores(group_id, score desc, created_at asc);
