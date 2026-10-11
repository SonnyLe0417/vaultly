alter table public.receipts
  add column tax_amount numeric(12,2),
  add column savings_amount numeric(12,2),
  add constraint receipts_tax_amount_check check (tax_amount >= 0 and tax_amount <= amount),
  add constraint receipts_savings_amount_check check (savings_amount >= 0);
comment on column public.receipts.tax_amount is 'Reviewed USD sales tax included in amount; null is unknown, zero is explicitly confirmed.';
comment on column public.receipts.savings_amount is 'Reviewed USD receipt discounts/coupons; null is unknown. Already reflected in final amount.';
