-- Roometry database: one Supabase project shared by the React and Flutter apps.
-- Built from the team's ERD. MySQL types are written as their Postgres equivalents:
--   VARCHAR(n) -> varchar(n), DOUBLE -> double precision, DECIMAL(12,2) -> numeric(12,2),
--   TINYINT(1) -> boolean, JSON -> jsonb, DATETIME -> timestamptz.
-- Changes from the ERD are marked "ERD change".

-- ---------------------------------------------------------------------------
-- Accounts

-- ERD change: Supabase Auth keeps the email and password (hashed) in auth.users,
-- so this table holds the profile only and has no password_hash column. Its id is
-- the Supabase account id (a uuid), so user ids elsewhere are uuids too.
create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  username varchar(100) not null,
  email varchar(254) not null
);

create table public.user_preferences (
  user_id uuid primary key references public.users (id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb -- unit, snap_on, show_grid, switch_rule
);

-- A profile row is made for every new account, named from its sign-up details.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users (id, username, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)), new.email);
  return new;
end;
$$;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Catalog (read-only for the apps; filled by seed.sql)

create table public.studios (
  id varchar(100) primary key,
  name varchar(100) not null,
  kind varchar(20) not null,
  wall_hex char(7) not null,
  floor_hex char(7) not null,
  def_w double precision not null,
  def_d double precision not null,
  def_h double precision not null
);

create table public.catalog_items (
  id varchar(100) primary key,
  name varchar(150) not null,
  cat varchar(50) not null,
  rooms jsonb not null default '[]'::jsonb,
  styles jsonb not null default '[]'::jsonb,
  zone varchar(20) not null,
  shape_key varchar(100) not null,
  views jsonb not null default '[]'::jsonb,
  w_cm double precision not null,
  d_cm double precision not null,
  h_cm double precision not null,
  def_elev double precision not null default 0,
  can_flip boolean not null default false
);

create table public.store_listings (
  id varchar(100) primary key,
  store varchar(100) not null,
  reg_price numeric(12, 2) not null,
  sale_price numeric(12, 2),
  promo_tag varchar(100),
  url varchar(2048) not null,
  item_id varchar(100) not null references public.catalog_items (id) on delete cascade
);
create index store_listings_item_idx on public.store_listings (item_id);

-- ---------------------------------------------------------------------------
-- Saved rooms

create table public.saved_rooms (
  id varchar(100) primary key,
  user_id uuid not null default auth.uid() references public.users (id) on delete cascade,
  studio_id varchar(100) not null references public.studios (id),
  title varchar(150) not null,
  room_w_cm double precision not null,
  room_d_cm double precision not null,
  ceil_h_cm double precision not null,
  budget_limit numeric(12, 2),
  is_public boolean not null default false,
  cloned_from_room_id varchar(100) references public.saved_rooms (id) on delete set null,
  updated_at timestamptz not null default now(),
  -- ERD change: the Floor Plan Maker's extra spaces, doors and windows, and the
  -- original room rectangle (used by Reset Floor Plan). Empty for a plain room.
  spaces jsonb,
  openings jsonb,
  base jsonb
);
create index saved_rooms_user_idx on public.saved_rooms (user_id, updated_at desc);
create index saved_rooms_public_idx on public.saved_rooms (updated_at desc) where is_public;

create table public.placed_stickers (
  -- ERD change: piece ids are only unique inside one room (a copied room keeps
  -- them), so the key is the room plus the piece id.
  id varchar(100) not null,
  room_id varchar(100) not null references public.saved_rooms (id) on delete cascade,
  item_id varchar(100) not null references public.catalog_items (id),
  x_cm double precision not null,
  y_cm double precision not null,
  rot_deg double precision not null default 0,
  elev_cm double precision not null default 0,
  flip_x boolean not null default false,
  is_locked boolean not null default false,
  z_index integer not null default 10,
  on_id varchar(100), -- ERD change: the piece this one is stacked on (a lamp on a table)
  primary key (room_id, id)
);

-- ---------------------------------------------------------------------------
-- Security: everyone reads the catalog; people see and change only their own
-- account and rooms; rooms marked public can be read by anyone (Discover).

alter table public.users enable row level security;
alter table public.user_preferences enable row level security;
alter table public.studios enable row level security;
alter table public.catalog_items enable row level security;
alter table public.store_listings enable row level security;
alter table public.saved_rooms enable row level security;
alter table public.placed_stickers enable row level security;

create policy "read own profile" on public.users
  for select to authenticated using ((select auth.uid()) = id);
create policy "update own profile" on public.users
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "own preferences" on public.user_preferences
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "read studios" on public.studios for select to anon, authenticated using (true);
create policy "read catalog" on public.catalog_items for select to anon, authenticated using (true);
create policy "read listings" on public.store_listings for select to anon, authenticated using (true);

create policy "read own or public rooms" on public.saved_rooms
  for select to anon, authenticated using (is_public or (select auth.uid()) = user_id);
create policy "add own rooms" on public.saved_rooms
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change own rooms" on public.saved_rooms
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own rooms" on public.saved_rooms
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "read pieces of readable rooms" on public.placed_stickers
  for select to anon, authenticated using (
    exists (select 1 from public.saved_rooms r
            where r.id = room_id and (r.is_public or r.user_id = (select auth.uid()))));
create policy "change pieces of own rooms" on public.placed_stickers
  for all to authenticated
  using (exists (select 1 from public.saved_rooms r where r.id = room_id and r.user_id = (select auth.uid())))
  with check (exists (select 1 from public.saved_rooms r where r.id = room_id and r.user_id = (select auth.uid())));
