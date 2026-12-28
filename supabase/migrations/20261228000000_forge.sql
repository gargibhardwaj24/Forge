-- Forge: projects, settings and an optional GitHub token, each private to its owner.

create table public.forge_projects (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  data jsonb not null,
  rev integer not null default 1,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.forge_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email_enabled boolean not null default true,
  github_username text,
  github_token_saved boolean not null default false,
  timezone text not null default 'UTC',
  last_github_sync_at timestamptz,
  last_digest_at timestamptz,
  created_at timestamptz not null default now()
);

-- Readable only by the daily job. The browser can replace or remove a token, never read it back.
create table public.forge_github_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token text not null
);

-- Every write bumps rev, so two writers can tell when they would overwrite each other.
create function public.forge_bump_rev() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.rev := old.rev + 1;
  new.updated_at := now();
  return new;
end $$;

create trigger forge_projects_rev before update on public.forge_projects
  for each row execute function public.forge_bump_rev();

alter table public.forge_projects enable row level security;
alter table public.forge_settings enable row level security;
alter table public.forge_github_tokens enable row level security;

create policy "own projects" on public.forge_projects for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own settings" on public.forge_settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.forge_projects, public.forge_settings, public.forge_github_tokens from public, anon, authenticated;
grant select on public.forge_projects, public.forge_settings to authenticated;
grant insert (user_id, id, data), update (data, deleted) on public.forge_projects to authenticated;
grant insert (user_id, email_enabled, github_username, timezone),
      update (user_id, email_enabled, github_username, timezone) on public.forge_settings to authenticated;
grant select, insert, update, delete
  on public.forge_projects, public.forge_settings, public.forge_github_tokens to service_role;

create function public.forge_set_github_token(new_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  if new_token is null or new_token = '' then
    delete from public.forge_github_tokens where user_id = uid;
  else
    insert into public.forge_github_tokens (user_id, token) values (uid, new_token)
      on conflict (user_id) do update set token = excluded.token;
  end if;
  insert into public.forge_settings (user_id, github_token_saved) values (uid, coalesce(new_token, '') <> '')
    on conflict (user_id) do update set github_token_saved = excluded.github_token_saved;
end $$;
revoke all on function public.forge_set_github_token(text) from public, anon;
grant execute on function public.forge_set_github_token(text) to authenticated;
