create table if not exists public.my_tasks_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.my_tasks_data enable row level security;

create policy "Users can read their own tasks"
  on public.my_tasks_data for select
  using (auth.uid() = user_id);

create policy "Users can create their own tasks"
  on public.my_tasks_data for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own tasks"
  on public.my_tasks_data for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update on public.my_tasks_data to authenticated;


-- Read-only MCP access does not require new tables or service-role credentials.
-- Existing my_tasks_data RLS policies already restrict rows to auth.uid() = user_id.
