create table public.receipts (
id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
merchant text not null, item text not null, amount numeric(12,2) not null check(amount >= 0),
tax_amount numeric(12,2) check(tax_amount >= 0 and tax_amount <= amount),
savings_amount numeric(12,2) check(savings_amount >= 0),
purchased_on date not null, warranty_ends date, file_path text not null,
created_at timestamptz not null default now());
create index receipts_user_id_idx on public.receipts(user_id);
alter table public.receipts enable row level security;
grant select,insert,update,delete on public.receipts to authenticated;
create policy "Owners read receipts" on public.receipts for select to authenticated using ((select auth.uid())=user_id);
create policy "Owners insert receipts" on public.receipts for insert to authenticated with check ((select auth.uid())=user_id and split_part(file_path,'/',1)=user_id::text);
create policy "Owners update receipts" on public.receipts for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id and split_part(file_path,'/',1)=user_id::text);
create policy "Owners delete receipts" on public.receipts for delete to authenticated using ((select auth.uid())=user_id);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('receipts','receipts',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf']);
create policy "Owners upload files" on storage.objects for insert to authenticated with check(bucket_id='receipts' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Owners read files" on storage.objects for select to authenticated using(bucket_id='receipts' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Owners delete files" on storage.objects for delete to authenticated using(bucket_id='receipts' and (storage.foldername(name))[1]=(select auth.uid())::text);
