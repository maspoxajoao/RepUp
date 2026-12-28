-- ============================================================
-- RepUp — Schema PostgreSQL para Supabase (com RLS e RBAC)
-- Execute este script no SQL Editor do seu projeto Supabase.
-- ============================================================

create extension if not exists "pgcrypto";

-- 1. Perfis de usuários (vinculado ao auth.users do Supabase)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  username text not null unique check (username ~ '^[a-z0-9_.-]{2,30}$'),
  display_name text not null check (char_length(trim(display_name)) >= 2),
  role text not null default 'MEMBER'
    check (role in ('ADMIN', 'PERSONAL', 'MEMBER')),
  avatar_color text not null default '#D4FF00',
  height_cm integer check (height_cm is null or (height_cm between 100 and 250)),
  weight_kg numeric(5,2) check (weight_kg is null or (weight_kg between 30 and 300)),
  goal text not null default 'hypertrophy'
    check (goal in ('hypertrophy', 'fat_loss', 'conditioning', 'strength', 'beginner_health')),
  timezone text not null default 'America/Sao_Paulo',
  created_at timestamptz not null default now()
);

-- View pública segura sem e-mail nem biometria privada
create or replace view public.public_profiles as
  select id, username, display_name, role, avatar_color, goal, timezone, created_at
  from public.profiles;

-- 2. Planilhas de treino
create table if not exists public.workout_plans (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 120),
  description text not null default '' check (char_length(description) <= 400),
  goal text not null default 'hypertrophy'
    check (goal in ('hypertrophy', 'fat_loss', 'conditioning', 'strength', 'beginner_health')),
  visibility text not null default 'friends'
    check (visibility in ('private', 'friends', 'selected')),
  source text not null default 'manual'
    check (source in ('manual', 'gemini', 'smart_engine', 'cloned')),
  cloned_from_plan_id uuid references public.workout_plans(id) on delete set null,
  cloned_from_author text,
  days jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_workout_plans_owner on public.workout_plans(owner_id);
create index if not exists idx_workout_plans_visibility on public.workout_plans(visibility);

-- 3. Compartilhamentos específicos com outros perfis
create table if not exists public.plan_shares (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.workout_plans(id) on delete cascade,
  shared_with_user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(plan_id, shared_with_user_id)
);

create index if not exists idx_plan_shares_user on public.plan_shares(shared_with_user_id);

-- 4. Histórico de treinos feitos (performed_date como DATE real)
create table if not exists public.workout_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan_id uuid references public.workout_plans(id) on delete set null,
  plan_title text not null,
  day_name text not null,
  performed_date date not null,
  duration_minutes integer not null default 45 check (duration_minutes between 1 and 360),
  total_volume_kg numeric(10,2) not null default 0 check (total_volume_kg >= 0 and total_volume_kg <= 1000000),
  completed_sets integer not null default 0 check (completed_sets >= 0),
  total_sets integer not null default 0 check (total_sets >= 0),
  notes text not null default '' check (char_length(notes) <= 500),
  mood text not null default 'strong' check (mood in ('fire', 'strong', 'tired', 'proud')),
  shared_to_feed boolean not null default true,
  completed_exercises jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_workout_logs_user_date on public.workout_logs(user_id, performed_date desc);
create index if not exists idx_workout_logs_feed on public.workout_logs(shared_to_feed, created_at desc);

-- 5. Reações (kudos 🔥 / 💪) nos treinos feitos pelos amigos
create table if not exists public.workout_kudos (
  id uuid primary key default gen_random_uuid(),
  log_id uuid not null references public.workout_logs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null default '🔥' check (emoji in ('🔥', '💪')),
  created_at timestamptz not null default now(),
  unique(log_id, user_id, emoji)
);

create index if not exists idx_workout_kudos_log on public.workout_kudos(log_id);

-- ============================================================
-- Funções auxiliares SECURITY DEFINER (evitam recursão de RLS)
-- ============================================================
create or replace function public.is_plan_owner(p_plan_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.workout_plans
    where id = p_plan_id and owner_id = auth.uid()
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'ADMIN'
  );
$$;

-- ============================================================
-- Row Level Security (RLS) completa em todas as 5 tabelas
-- ============================================================
alter table public.profiles enable row level security;
alter table public.workout_plans enable row level security;
alter table public.plan_shares enable row level security;
alter table public.workout_logs enable row level security;
alter table public.workout_kudos enable row level security;

-- Perfis: e-mail e biometria visíveis apenas para o próprio dono
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Revoga acesso direto às colunas privadas e impede auto-promoção de papel via PostgREST
revoke all on public.profiles from anon;
revoke select (email, height_cm, weight_kg) on public.profiles from authenticated;
grant select (id, username, display_name, role, avatar_color, goal, timezone, created_at) on public.profiles to authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name, height_cm, weight_kg, goal, timezone) on public.profiles to authenticated;
grant select on public.public_profiles to authenticated;

-- Planilhas
drop policy if exists "workout_plans_select" on public.workout_plans;
create policy "workout_plans_select"
  on public.workout_plans for select to authenticated
  using (
    owner_id = auth.uid()
    or visibility = 'friends'
    or (
      visibility = 'selected'
      and exists (
        select 1 from public.plan_shares ps
        where ps.plan_id = id and ps.shared_with_user_id = auth.uid()
      )
    )
  );

drop policy if exists "workout_plans_insert" on public.workout_plans;
create policy "workout_plans_insert"
  on public.workout_plans for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "workout_plans_update" on public.workout_plans;
create policy "workout_plans_update"
  on public.workout_plans for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "workout_plans_delete" on public.workout_plans;
create policy "workout_plans_delete"
  on public.workout_plans for delete to authenticated
  using (owner_id = auth.uid());

-- Compartilhamentos específicos (plan_shares)
drop policy if exists "plan_shares_select" on public.plan_shares;
create policy "plan_shares_select"
  on public.plan_shares for select to authenticated
  using (shared_with_user_id = auth.uid() or public.is_plan_owner(plan_id));

drop policy if exists "plan_shares_insert" on public.plan_shares;
create policy "plan_shares_insert"
  on public.plan_shares for insert to authenticated
  with check (public.is_plan_owner(plan_id));

drop policy if exists "plan_shares_delete" on public.plan_shares;
create policy "plan_shares_delete"
  on public.plan_shares for delete to authenticated
  using (public.is_plan_owner(plan_id));

-- Histórico de treinos (workout_logs)
drop policy if exists "workout_logs_select" on public.workout_logs;
create policy "workout_logs_select"
  on public.workout_logs for select to authenticated
  using (user_id = auth.uid() or shared_to_feed = true);

drop policy if exists "workout_logs_insert" on public.workout_logs;
create policy "workout_logs_insert"
  on public.workout_logs for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "workout_logs_update" on public.workout_logs;
create policy "workout_logs_update"
  on public.workout_logs for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "workout_logs_delete" on public.workout_logs;
create policy "workout_logs_delete"
  on public.workout_logs for delete to authenticated
  using (user_id = auth.uid() or (shared_to_feed = true and public.is_admin()));

-- Reações (workout_kudos) — bloqueia reações em treinos privados de outros usuários
drop policy if exists "workout_kudos_select" on public.workout_kudos;
create policy "workout_kudos_select"
  on public.workout_kudos for select to authenticated
  using (
    exists (
      select 1 from public.workout_logs wl
      where wl.id = log_id and (wl.user_id = auth.uid() or wl.shared_to_feed = true)
    )
  );

drop policy if exists "workout_kudos_insert" on public.workout_kudos;
create policy "workout_kudos_insert"
  on public.workout_kudos for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.workout_logs wl
      where wl.id = log_id and (wl.user_id = auth.uid() or wl.shared_to_feed = true)
    )
  );

drop policy if exists "workout_kudos_delete" on public.workout_kudos;
create policy "workout_kudos_delete"
  on public.workout_kudos for delete to authenticated
  using (user_id = auth.uid());

-- ============================================================
-- 6. Conexões (amizades + vínculo Personal <-> Aluno) e Grupos
-- ============================================================
create table if not exists public.user_connections (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  relation_type text not null check (relation_type in ('friend', 'coach_student')),
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (requester_id <> target_id),
  unique (requester_id, target_id, relation_type)
);

create index if not exists idx_user_connections_requester on public.user_connections(requester_id, status);
create index if not exists idx_user_connections_target on public.user_connections(target_id, status);

create table if not exists public.friend_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  description text not null default '' check (char_length(description) <= 200),
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_friend_groups_owner on public.friend_groups(owner_id);

create table if not exists public.friend_group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.friend_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  unique (group_id, user_id)
);

create index if not exists idx_friend_group_members_group on public.friend_group_members(group_id);
create index if not exists idx_friend_group_members_user on public.friend_group_members(user_id);

create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.friend_group_members
    where group_id = p_group_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_group_owner(p_group_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.friend_groups
    where id = p_group_id and owner_id = auth.uid()
  );
$$;

alter table public.user_connections enable row level security;
alter table public.friend_groups enable row level security;
alter table public.friend_group_members enable row level security;

revoke all on public.user_connections from anon;
revoke all on public.friend_groups from anon;
revoke all on public.friend_group_members from anon;

drop policy if exists "user_connections_select" on public.user_connections;
create policy "user_connections_select"
  on public.user_connections for select to authenticated
  using (auth.uid() = requester_id or auth.uid() = target_id);

drop policy if exists "user_connections_insert" on public.user_connections;
create policy "user_connections_insert"
  on public.user_connections for insert to authenticated
  with check (auth.uid() = requester_id);

drop policy if exists "user_connections_update" on public.user_connections;
create policy "user_connections_update"
  on public.user_connections for update to authenticated
  using (auth.uid() = requester_id or auth.uid() = target_id)
  with check (auth.uid() = requester_id or auth.uid() = target_id);

drop policy if exists "user_connections_delete" on public.user_connections;
create policy "user_connections_delete"
  on public.user_connections for delete to authenticated
  using (auth.uid() = requester_id or auth.uid() = target_id);

drop policy if exists "friend_groups_select" on public.friend_groups;
create policy "friend_groups_select"
  on public.friend_groups for select to authenticated
  using (owner_id = auth.uid() or public.is_group_member(id));

drop policy if exists "friend_groups_insert" on public.friend_groups;
create policy "friend_groups_insert"
  on public.friend_groups for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "friend_groups_update" on public.friend_groups;
create policy "friend_groups_update"
  on public.friend_groups for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "friend_groups_delete" on public.friend_groups;
create policy "friend_groups_delete"
  on public.friend_groups for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists "friend_group_members_select" on public.friend_group_members;
create policy "friend_group_members_select"
  on public.friend_group_members for select to authenticated
  using (public.is_group_member(group_id) or public.is_group_owner(group_id));

drop policy if exists "friend_group_members_insert" on public.friend_group_members;
create policy "friend_group_members_insert"
  on public.friend_group_members for insert to authenticated
  with check (public.is_group_owner(group_id) or user_id = auth.uid());

drop policy if exists "friend_group_members_delete" on public.friend_group_members;
create policy "friend_group_members_delete"
  on public.friend_group_members for delete to authenticated
  using (public.is_group_owner(group_id) or user_id = auth.uid());

-- ============================================================
-- 7. Fotos de evolução pós-treino (bucket privado + RLS)
-- ============================================================
alter table public.workout_logs
  add column if not exists photo_path text,
  add column if not exists photo_shared_to_feed boolean not null default false;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workout-photos', 'workout-photos', false, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set
  public = false,
  file_size_limit = 1048576,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];

drop policy if exists "workout_photos_select_own" on storage.objects;
create policy "workout_photos_select_own"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'workout-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "workout_photos_insert_own" on storage.objects;
create policy "workout_photos_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'workout-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "workout_photos_delete_own" on storage.objects;
create policy "workout_photos_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'workout-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
