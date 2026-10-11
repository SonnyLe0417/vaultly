-- Optional details preserve all existing receipts and ownership policies.
create function public.valid_receipt_items(items jsonb) returns boolean
language plpgsql immutable strict security invoker set search_path='' as $$
declare entry jsonb;
begin
  if jsonb_typeof(items) <> 'array' then return false; end if;
  if jsonb_array_length(items)>30 then return false; end if;
  for entry in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(entry)<>'object' or not (entry ?& array['name','quantity','unit_price','line_total']) or (entry - array['name','quantity','unit_price','line_total'])<>'{}'::jsonb then return false; end if;
    if jsonb_typeof(entry->'name')<>'string' or length(btrim(entry->>'name')) not between 1 and 200 then return false; end if;
    if entry->'quantity'<>'null'::jsonb then
      if jsonb_typeof(entry->'quantity')<>'string' or (entry->>'quantity')!~'^[0-9]{1,5}(\.[0-9]{1,3})?$' then return false; end if;
      if (entry->>'quantity')::numeric<=0 then return false; end if;
    end if;
    if entry->'unit_price'<>'null'::jsonb then
      if jsonb_typeof(entry->'unit_price')<>'string' or (entry->>'unit_price')!~'^[0-9]{1,10}(\.[0-9]{1,2})?$' then return false; end if;
    end if;
    if entry->'line_total'<>'null'::jsonb then
      if jsonb_typeof(entry->'line_total')<>'string' or (entry->>'line_total')!~'^[0-9]{1,10}(\.[0-9]{1,2})?$' then return false; end if;
    end if;
  end loop;
  return true;
end $$;
revoke all on function public.valid_receipt_items(jsonb) from public;
grant execute on function public.valid_receipt_items(jsonb) to authenticated,service_role;
alter table public.receipts
  add column line_items jsonb not null default '[]'::jsonb,
  add column category text,
  add column return_by date,
  add constraint receipts_line_items_check check(public.valid_receipt_items(line_items)),
  add constraint receipts_category_check check(category in ('Groceries','Electronics','Clothing','Dining','Home','Health','Transport','Entertainment','Other'));
comment on column public.receipts.return_by is 'User-confirmed return deadline. Never inferred from store policy.';
