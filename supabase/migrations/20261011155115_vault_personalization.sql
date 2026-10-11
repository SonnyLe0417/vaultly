-- Additive, account-owned preferences and categories. Existing receipts/files stay private.
create function public.valid_vault_dashboard(value jsonb) returns boolean
language plpgsql immutable security invoker set search_path='' as $$
begin
 if jsonb_typeof(value) <> 'array' then return false; end if;
 return jsonb_array_length(value)=9
   and (select count(distinct b->>'id')=9 from jsonb_array_elements(value) b)
   and not exists(select 1 from jsonb_array_elements(value) b where
     jsonb_typeof(b)<>'object' or not(b ? 'id' and b ? 'visible') or
     b->>'id' not in ('receipts','spent','deadlines','tax','savings','month','monthly','reminders','latest') or
     jsonb_typeof(b->'visible')<>'boolean');
end $$;
create table public.vault_preferences (
 user_id uuid primary key references auth.users(id) on delete cascade,
 vault_name text not null default 'My personal vault' check(length(vault_name) between 1 and 40 and vault_name=btrim(vault_name)),
 avatar_kind text not null default 'initials' check(avatar_kind in ('initials','icon','photo')),
 initials text not null default 'V' check(length(initials) between 1 and 3 and initials=btrim(initials)),
 avatar_icon text not null default 'spark' check(avatar_icon in ('spark','leaf','heart','star','home','bag','book','coffee','gift','music','health','travel')),
 avatar_path text check(avatar_path is null or (split_part(avatar_path,'/',1)=user_id::text and avatar_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$')),
 accent text not null default 'violet' check(accent in ('violet','forest','navy','neutral')),
 theme_mode text not null default 'system' check(theme_mode in ('system','light','dark')),
 dashboard jsonb not null default '[{"id":"receipts","visible":true},{"id":"spent","visible":true},{"id":"deadlines","visible":true},{"id":"tax","visible":true},{"id":"savings","visible":true},{"id":"month","visible":true},{"id":"monthly","visible":true},{"id":"reminders","visible":true},{"id":"latest","visible":true}]'::jsonb check(public.valid_vault_dashboard(dashboard)),
 return_days integer not null default 30 check(return_days in (3,7,14,30)),
 warranty_days integer not null default 30 check(warranty_days in (3,7,14,30)),
 revision integer not null default 0 check(revision>=0),
 updated_at timestamptz not null default now(),
 check(avatar_kind<>'photo' or avatar_path is not null)
);
alter table public.vault_preferences enable row level security;
grant select,insert,update on public.vault_preferences to authenticated;
revoke all on public.vault_preferences from anon;
create policy "Owners read preferences" on public.vault_preferences for select to authenticated using ((select auth.uid())=user_id);
create policy "Owners create preferences" on public.vault_preferences for insert to authenticated with check ((select auth.uid())=user_id);
create policy "Owners update preferences" on public.vault_preferences for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create function public.bump_vault_revision() returns trigger language plpgsql security invoker set search_path='' as $$
begin new.revision=old.revision+1; new.updated_at=now(); return new; end $$;
create trigger vault_revision before update on public.vault_preferences for each row execute function public.bump_vault_revision();

create table public.user_categories (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.vault_preferences(user_id) on delete cascade,
 name text not null check(length(name) between 1 and 40 and name=btrim(name)),
 color text not null default 'violet' check(color in ('violet','forest','navy','neutral','rose','amber')),
 icon text not null default 'spark' check(icon in ('spark','leaf','heart','star','home','bag','book','coffee','gift','music','health','travel')),
 builtin_key text check(builtin_key in ('Groceries','Electronics','Clothing','Dining','Home','Health','Transport','Entertainment','Other')),
 archived boolean not null default false,
 unique(user_id,id), unique(user_id,builtin_key)
);
create unique index category_unique_name on public.user_categories(user_id,lower(name));
alter table public.user_categories enable row level security;
grant select,insert,update on public.user_categories to authenticated;
revoke all on public.user_categories from anon;
create policy "Owners read categories" on public.user_categories for select to authenticated using ((select auth.uid())=user_id);
create policy "Owners create categories" on public.user_categories for insert to authenticated with check ((select auth.uid())=user_id);
create policy "Owners edit categories" on public.user_categories for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create function public.guard_vault_category() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.user_id<>old.user_id or new.id<>old.id or new.builtin_key is distinct from old.builtin_key) then
   raise exception 'Category identity cannot change'; end if;
 -- Serialize per-account category creation/restoration, including parallel sessions.
 perform 1 from public.vault_preferences where user_id=new.user_id for update;
 if not new.archived and (tg_op='INSERT' or old.archived) and
   (select count(*) from public.user_categories where user_id=new.user_id and not archived)>=50 then
   raise exception 'Use at most 50 active categories'; end if;
 return new;
end $$;
create trigger category_guard before insert or update on public.user_categories for each row execute function public.guard_vault_category();

insert into public.vault_preferences(user_id,initials)
 select id,coalesce(nullif(upper(left(email,2)),''),'V') from auth.users on conflict(user_id) do nothing;
insert into public.user_categories(user_id,name,builtin_key,color,icon)
 select p.user_id,c.name,c.name,c.color,c.icon from public.vault_preferences p cross join
 (values ('Groceries','forest','leaf'),('Electronics','navy','spark'),('Clothing','rose','bag'),('Dining','amber','coffee'),('Home','neutral','home'),('Health','forest','health'),('Transport','navy','travel'),('Entertainment','violet','music'),('Other','violet','star')) c(name,color,icon);

-- Invoker initialization for future accounts, independent of scan beta eligibility.
create function public.initialize_vault() returns void language plpgsql security invoker set search_path='' as $$
declare created uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 insert into public.vault_preferences(user_id,initials) values(auth.uid(),coalesce(nullif(upper(left(auth.jwt()->>'email',2)),''),'V'))
 on conflict(user_id) do nothing returning user_id into created;
 if created is not null then
  insert into public.user_categories(user_id,name,builtin_key,color,icon)
  select created,c.name,c.name,c.color,c.icon from
  (values ('Groceries','forest','leaf'),('Electronics','navy','spark'),('Clothing','rose','bag'),('Dining','amber','coffee'),('Home','neutral','home'),('Health','forest','health'),('Transport','navy','travel'),('Entertainment','violet','music'),('Other','violet','star')) c(name,color,icon);
 end if;
end $$;
revoke all on function public.initialize_vault() from public,anon;
grant execute on function public.initialize_vault() to authenticated;

alter table public.receipts add column category_id uuid;
alter table public.receipts add constraint receipt_owned_category foreign key(user_id,category_id) references public.user_categories(user_id,id);
create index receipts_category_id on public.receipts(user_id,category_id);
update public.receipts r set category_id=c.id from public.user_categories c where c.user_id=r.user_id and c.builtin_key=r.category;
create function public.sync_receipt_category() returns trigger language plpgsql security invoker set search_path='' as $$
declare picked public.user_categories;
begin
 if (tg_op='INSERT' and new.category_id is null and new.category is not null) or
    (tg_op='UPDATE' and new.category_id is not distinct from old.category_id and new.category is distinct from old.category) then
   select * into picked from public.user_categories where user_id=new.user_id and builtin_key=new.category;
   new.category_id=picked.id;
 end if;
 if new.category_id is not null then
   select * into picked from public.user_categories where user_id=new.user_id and id=new.category_id;
   if picked.id is null then raise exception 'Category must belong to receipt owner'; end if;
   if picked.archived and (tg_op='INSERT' or new.category_id is distinct from old.category_id) then raise exception 'Choose an active category'; end if;
   new.category=picked.builtin_key;
 else new.category=null; end if;
 return new;
end $$;
create trigger receipt_category_sync before insert or update on public.receipts for each row execute function public.sync_receipt_category();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('avatars','avatars',false,524288,array['image/webp']) on conflict(id) do nothing;
create policy "Owners read avatars" on storage.objects for select to authenticated using (bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Owners upload avatars" on storage.objects for insert to authenticated with check (bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Owners remove avatars" on storage.objects for delete to authenticated using (bucket_id='avatars' and (storage.foldername(name))[1]=(select auth.uid())::text);
revoke all on function public.bump_vault_revision(), public.guard_vault_category(), public.sync_receipt_category() from public,anon,authenticated;
revoke all on function public.valid_vault_dashboard(jsonb) from public,anon;
grant execute on function public.valid_vault_dashboard(jsonb) to authenticated;
