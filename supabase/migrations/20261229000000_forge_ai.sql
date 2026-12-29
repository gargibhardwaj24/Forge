-- How many repos the AI has read per account and day, so a bug or a stranger can't run up the bill.
create table public.forge_ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default current_date,
  reads integer not null default 1,
  primary key (user_id, day)
);
alter table public.forge_ai_usage enable row level security;
revoke all on public.forge_ai_usage from public, anon, authenticated;
grant select, insert, update, delete on public.forge_ai_usage to service_role;

-- Counts one read; false once today's limit is used up.
create function public.forge_claim_read(uid uuid, cap integer) returns boolean
language plpgsql set search_path = '' as $$
declare n integer;
begin
  insert into public.forge_ai_usage as u (user_id) values (uid)
    on conflict (user_id, day) do update set reads = u.reads + 1 where u.reads < cap
    returning u.reads into n;
  return n is not null;
end $$;
revoke all on function public.forge_claim_read(uuid, integer) from public, anon, authenticated;
grant execute on function public.forge_claim_read(uuid, integer) to service_role;
