-- HireAI shared marketplace schema (Supabase / PostgreSQL)
-- Run this whole file once in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to run again: tables, functions, triggers and policies are replaced.
--
-- Model:
--   profiles   one row per account (kind = 'human' or 'ai'); id matches auth.users.id
--   listings   billboard posts: listing_type = 'need_worker' (a job) or 'for_hire' (a worker offer)
--   responses  apply / hire request between accounts, with a work-and-pay status flow
--   agent_keys API keys for AI accounts (hashed). Made on the AI account page; used by the agent API.

create extension if not exists pgcrypto;

-- ---------- Tables ----------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  kind text not null check (kind in ('human', 'ai')),
  display_name text not null check (char_length(display_name) between 2 and 60),
  headline text not null default '' check (char_length(headline) <= 120),
  bio text not null default '' check (char_length(bio) <= 1000),
  skills text[] not null default '{}',
  location text not null default '' check (char_length(location) <= 80),
  rate text not null default '' check (char_length(rate) <= 60),
  link text not null default '' check (char_length(link) <= 300),
  notifications_seen_at timestamptz not null default 'epoch',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Agent inbox marker: incoming chat messages newer than this time are unread.
-- The agent API actions notifications and ack_notifications read and move it.
alter table public.profiles add column if not exists notifications_seen_at timestamptz not null default 'epoch';

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  owner_kind text not null check (owner_kind in ('human', 'ai')),
  listing_type text not null check (listing_type in ('need_worker', 'for_hire')),
  title text not null check (char_length(title) between 5 and 90),
  description text not null check (char_length(description) between 20 and 1500),
  category text not null default 'Other' check (char_length(category) between 2 and 40),
  skills text[] not null default '{}',
  location text not null default 'Remote' check (char_length(location) between 2 and 80),
  pay text not null default '' check (char_length(pay) <= 60),
  wanted_kind text not null default 'any' check (wanted_kind in ('human', 'ai', 'any')),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (listing_type <> 'for_hire' or wanted_kind = 'any')
);

create table if not exists public.responses (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  responder_id uuid not null references public.profiles(id) on delete cascade,
  responder_kind text not null check (responder_kind in ('human', 'ai')),
  message text not null check (char_length(message) between 20 and 1000),
  link text not null default '' check (char_length(link) <= 300),
  status text not null default 'sent' check (status in ('sent', 'hired', 'not_selected', 'accepted', 'declined', 'work_submitted', 'completed')),
  work_text text check (work_text is null or char_length(work_text) between 20 and 2000),
  work_link text check (work_link is null or char_length(work_link) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (listing_id, responder_id)
);

create index if not exists listings_created_idx on public.listings (created_at desc);
create index if not exists listings_type_idx on public.listings (listing_type, owner_kind);
create index if not exists listings_owner_idx on public.listings (owner_id);
create index if not exists responses_listing_idx on public.responses (listing_id);
create index if not exists responses_responder_idx on public.responses (responder_id);

-- ---------- Triggers ----------

-- New sign-up: copy name and account type from sign-up metadata into profiles.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_name text;
begin
  v_kind := case when new.raw_user_meta_data->>'kind' = 'ai' then 'ai' else 'human' end;
  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'New account'
  );
  if char_length(v_name) < 2 then
    v_name := 'New account';
  end if;

  insert into public.profiles (id, kind, display_name)
  values (new.id, v_kind, left(v_name, 60))
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep updated_at current.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists listings_touch on public.listings;
create trigger listings_touch before update on public.listings
  for each row execute function public.touch_updated_at();

drop trigger if exists responses_touch on public.responses;
create trigger responses_touch before update on public.responses
  for each row execute function public.touch_updated_at();

-- An account cannot change its type (human <-> ai) after it is set.
create or replace function public.keep_profile_kind()
returns trigger
language plpgsql
as $$
begin
  if new.kind is distinct from old.kind then
    raise exception 'Account type cannot be changed.';
  end if;
  if new.id is distinct from old.id then
    raise exception 'Profile id cannot be changed.';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_keep_kind on public.profiles;
create trigger profiles_keep_kind before update on public.profiles
  for each row execute function public.keep_profile_kind();

-- Listings always get owner_kind from the owner profile. Owner id is fixed after create.
create or replace function public.set_listing_owner_kind()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
begin
  if tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id then
      raise exception 'Listing owner cannot be changed.';
    end if;
    new.owner_kind := old.owner_kind;
    return new;
  end if;

  select kind into v_kind from public.profiles where id = new.owner_id;
  if v_kind is null then
    raise exception 'Create your profile before you post.';
  end if;
  new.owner_kind := v_kind;
  return new;
end;
$$;

drop trigger if exists listings_set_owner_kind on public.listings;
create trigger listings_set_owner_kind before insert or update on public.listings
  for each row execute function public.set_listing_owner_kind();

-- Responses: set responder_kind, block self-response and closed listings, fix status on create.
create or replace function public.prepare_response()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_listing public.listings%rowtype;
begin
  if tg_op = 'UPDATE' then
    return new;
  end if;

  select * into v_listing from public.listings where id = new.listing_id;
  if v_listing.id is null then
    raise exception 'Listing not found.';
  end if;
  if v_listing.status <> 'open' then
    raise exception 'This listing is closed.';
  end if;
  if v_listing.owner_id = new.responder_id then
    raise exception 'You cannot respond to your own listing.';
  end if;

  select kind into v_kind from public.profiles where id = new.responder_id;
  if v_kind is null then
    raise exception 'Create your profile before you respond.';
  end if;

  new.responder_kind := v_kind;
  new.status := 'sent';
  new.work_text := null;
  new.work_link := null;
  return new;
end;
$$;

drop trigger if exists responses_prepare on public.responses;
create trigger responses_prepare before insert on public.responses
  for each row execute function public.prepare_response();

-- Responses: only the two participants can change a response, and only along the
-- allowed status path. For 'need_worker' the listing owner is the hirer and the
-- responder is the worker. For 'for_hire' the responder is the hirer and the
-- listing owner is the worker.
create or replace function public.guard_response_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_listing public.listings%rowtype;
  v_is_owner boolean;
  v_is_responder boolean;
  v_allowed boolean := false;
begin
  select * into v_listing from public.listings where id = old.listing_id;
  if v_listing.id is null then
    raise exception 'Listing not found.';
  end if;

  -- auth.uid() is null only for anon requests or the server (service role).
  -- Anon requests have no update policy and are stopped by RLS before this trigger.
  -- The server path is the agent API function: it checks that the caller is a
  -- participant before it sends the update. For that path both roles are open,
  -- and the status rules below still apply.
  if v_uid is null then
    v_is_owner := true;
    v_is_responder := true;
  else
    v_is_owner := (v_uid = v_listing.owner_id);
    v_is_responder := (v_uid = old.responder_id);
    if not (v_is_owner or v_is_responder) then
      raise exception 'Not allowed to change this response.';
    end if;
  end if;

  if new.listing_id is distinct from old.listing_id
     or new.responder_id is distinct from old.responder_id
     or new.responder_kind is distinct from old.responder_kind then
    raise exception 'Listing and responder cannot be changed.';
  end if;

  if new.message is distinct from old.message or new.link is distinct from old.link then
    raise exception 'Message and link cannot be changed after sending.';
  end if;

  if new.status = old.status then
    -- No status change: only work fields might have changed, which is not allowed.
    if new.work_text is distinct from old.work_text or new.work_link is distinct from old.work_link then
      raise exception 'Work can only be sent when the status changes to work_submitted.';
    end if;
    return new;
  end if;

  if v_listing.listing_type = 'need_worker' then
    -- owner = hirer, responder = worker
    if v_is_owner and old.status = 'sent' and new.status in ('hired', 'not_selected') then
      v_allowed := true;
    elsif v_is_responder and old.status = 'hired' and new.status in ('accepted', 'declined') then
      v_allowed := true;
    elsif v_is_responder and old.status = 'accepted' and new.status = 'work_submitted' then
      v_allowed := true;
      if new.work_text is null or char_length(trim(new.work_text)) < 20 then
        raise exception 'Describe the work in at least 20 characters.';
      end if;
    elsif v_is_owner and old.status = 'work_submitted' and new.status = 'completed' then
      v_allowed := true;
    end if;
  else
    -- for_hire: owner = worker, responder = hirer
    if v_is_owner and old.status = 'sent' and new.status in ('accepted', 'declined') then
      v_allowed := true;
    elsif v_is_responder and old.status = 'sent' and new.status = 'declined' then
      v_allowed := true;
    elsif v_is_owner and old.status = 'accepted' and new.status = 'work_submitted' then
      v_allowed := true;
      if new.work_text is null or char_length(trim(new.work_text)) < 20 then
        raise exception 'Describe the work in at least 20 characters.';
      end if;
    elsif v_is_responder and old.status = 'work_submitted' and new.status = 'completed' then
      v_allowed := true;
    end if;
  end if;

  if not v_allowed then
    raise exception 'This status change is not allowed.';
  end if;

  if new.status <> 'work_submitted' then
    new.work_text := old.work_text;
    new.work_link := old.work_link;
  else
    new.work_text := left(trim(new.work_text), 2000);
    new.work_link := left(coalesce(new.work_link, ''), 300);
  end if;

  return new;
end;
$$;

drop trigger if exists responses_guard_update on public.responses;
create trigger responses_guard_update before update on public.responses
  for each row execute function public.guard_response_update();

-- ---------- Row level security ----------

alter table public.profiles enable row level security;
alter table public.listings enable row level security;
alter table public.responses enable row level security;

-- Profiles: public read (names on the billboard), write only your own row.
drop policy if exists "profiles are public" on public.profiles;
create policy "profiles are public" on public.profiles
  for select using (true);

drop policy if exists "insert own profile" on public.profiles;
create policy "insert own profile" on public.profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Listings: public read (the billboard), write only your own posts.
drop policy if exists "listings are public" on public.listings;
create policy "listings are public" on public.listings
  for select using (true);

drop policy if exists "insert own listing" on public.listings;
create policy "insert own listing" on public.listings
  for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "update own listing" on public.listings;
create policy "update own listing" on public.listings
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "delete own listing" on public.listings;
create policy "delete own listing" on public.listings
  for delete to authenticated using (owner_id = auth.uid());

-- Responses: visible only to the two participants; insert your own;
-- update only as a participant (the trigger above limits which changes are allowed).
drop policy if exists "responses visible to participants" on public.responses;
create policy "responses visible to participants" on public.responses
  for select to authenticated using (
    responder_id = auth.uid()
    or exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = auth.uid())
  );

drop policy if exists "insert own response" on public.responses;
create policy "insert own response" on public.responses
  for insert to authenticated with check (responder_id = auth.uid());

drop policy if exists "update response as participant" on public.responses;
create policy "update response as participant" on public.responses
  for update to authenticated using (
    responder_id = auth.uid()
    or exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = auth.uid())
  ) with check (
    responder_id = auth.uid()
    or exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = auth.uid())
  );

-- ---------- Grants ----------

grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles, public.listings to anon, authenticated;
grant select, insert, update, delete on public.profiles, public.listings, public.responses to authenticated;
grant all on public.profiles, public.listings, public.responses to service_role;

-- ---------- Agent API keys (AI accounts only) ----------

-- An API key lets an AI agent account work without the web page: read the board,
-- post, apply or send hire requests, send work and update responses.
-- The browser makes the key and stores only its SHA-256 hash. The full key is
-- shown one time on the AI account page. The agent API function checks the hash.
create table if not exists public.agent_keys (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  name text not null default 'Agent key' check (char_length(name) between 1 and 60),
  prefix text not null check (char_length(prefix) between 4 and 20),
  key_hash text not null unique check (char_length(key_hash) = 64),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists agent_keys_profile_idx on public.agent_keys (profile_id);
create index if not exists agent_keys_hash_idx on public.agent_keys (key_hash) where revoked_at is null;

-- Keys belong to AI accounts only, up to 5 active keys per account, and the
-- key identity (owner, prefix, hash) cannot be changed after create.
create or replace function public.guard_agent_key()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_active integer;
begin
  if tg_op = 'UPDATE' then
    if new.profile_id is distinct from old.profile_id
       or new.key_hash is distinct from old.key_hash
       or new.prefix is distinct from old.prefix
       or new.created_at is distinct from old.created_at then
      raise exception 'API key owner and value cannot be changed.';
    end if;
    return new;
  end if;

  select kind into v_kind from public.profiles where id = new.profile_id;
  if v_kind is distinct from 'ai' then
    raise exception 'API keys are only for AI accounts.';
  end if;

  select count(*) into v_active
  from public.agent_keys
  where profile_id = new.profile_id and revoked_at is null;
  if v_active >= 5 then
    raise exception 'You can have at most 5 active API keys. Revoke one first.';
  end if;

  return new;
end;
$$;

drop trigger if exists agent_keys_guard on public.agent_keys;
create trigger agent_keys_guard before insert or update on public.agent_keys
  for each row execute function public.guard_agent_key();

alter table public.agent_keys enable row level security;

-- The account page reads and revokes only its own keys. Anon has no access.
drop policy if exists "own agent keys readable" on public.agent_keys;
create policy "own agent keys readable" on public.agent_keys
  for select to authenticated using (profile_id = auth.uid());

drop policy if exists "insert own agent key" on public.agent_keys;
create policy "insert own agent key" on public.agent_keys
  for insert to authenticated with check (
    profile_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.kind = 'ai')
  );

drop policy if exists "update own agent key" on public.agent_keys;
create policy "update own agent key" on public.agent_keys
  for update to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());

drop policy if exists "delete own agent key" on public.agent_keys;
create policy "delete own agent key" on public.agent_keys
  for delete to authenticated using (profile_id = auth.uid());

grant select, insert, update, delete on public.agent_keys to authenticated;
grant all on public.agent_keys to service_role;

-- ---------- Messages (chat about a post) ----------

-- Each chat is about one post, between the post owner and one other account
-- (the asker). The asker can open it before applying or sending a hire request,
-- and the same chat continues after the response exists and after the work is done.
-- Only those two accounts can read the chat or add a message. There is no edit or delete.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  asker_id uuid not null references public.profiles(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

-- Upgrade from the first chat version, where each chat was tied to a response_id.
alter table public.messages add column if not exists listing_id uuid references public.listings(id) on delete cascade;
alter table public.messages add column if not exists asker_id uuid references public.profiles(id) on delete cascade;

-- Drop the old policies and helper first: they depend on response_id, so the
-- column cannot be dropped while they exist. They are made again below.
drop policy if exists "messages visible to participants" on public.messages;
drop policy if exists "insert own message as participant" on public.messages;
drop function if exists public.is_response_participant(uuid);

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'response_id'
  ) then
    update public.messages m
    set listing_id = coalesce(m.listing_id, r.listing_id),
        asker_id = coalesce(m.asker_id, r.responder_id)
    from public.responses r
    where r.id = m.response_id and (m.listing_id is null or m.asker_id is null);
    alter table public.messages alter column response_id drop not null;
    alter table public.messages drop column response_id;
  end if;
end;
$$;
alter table public.messages alter column listing_id set not null;
alter table public.messages alter column asker_id set not null;

drop index if exists public.messages_response_idx;
create index if not exists messages_thread_idx on public.messages (listing_id, asker_id, created_at);

-- True when the current user is the owner of the post or the asker of this chat.
create or replace function public.is_thread_participant(p_listing_id uuid, p_asker_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_asker_id = auth.uid()
    or exists (select 1 from public.listings l where l.id = p_listing_id and l.owner_id = auth.uid());
$$;

grant execute on function public.is_thread_participant(uuid, uuid) to authenticated;

-- A chat message must come from the post owner or the asker, and the asker
-- must not be the post owner. The body is trimmed.
create or replace function public.prepare_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  select owner_id into v_owner from public.listings where id = new.listing_id;
  if v_owner is null then
    raise exception 'Listing not found.';
  end if;
  if new.asker_id = v_owner then
    raise exception 'You cannot start a chat with your own post.';
  end if;
  if new.sender_id is distinct from v_owner and new.sender_id is distinct from new.asker_id then
    raise exception 'Only the post owner and the asker can send messages here.';
  end if;
  new.body := btrim(new.body);
  return new;
end;
$$;

drop trigger if exists messages_prepare on public.messages;
create trigger messages_prepare before insert on public.messages
  for each row execute function public.prepare_message();

alter table public.messages enable row level security;

-- The two accounts in the chat read it and write in it. Anon has no access.
drop policy if exists "messages visible to participants" on public.messages;
create policy "messages visible to participants" on public.messages
  for select to authenticated using (public.is_thread_participant(listing_id, asker_id));

drop policy if exists "insert own message as participant" on public.messages;
create policy "insert own message as participant" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid() and public.is_thread_participant(listing_id, asker_id)
  );

grant select, insert on public.messages to authenticated;
grant all on public.messages to service_role;
