-- Existing untagged payloads remain yen. Keep native cents out of legacy FX fields.
alter table expenses add constraint expense_currency_shape check (
  case when payload->>'schema' = 'nippon-hq.expense.v2' then
    coalesce(payload->>'currency' = 'USD'
      and jsonb_typeof(payload->'totalCents') = 'number'
      and payload->>'totalCents' ~ '^[0-9]+$'
      and not (payload ?| array['totalJpy','taxJpy','totalUsd','fx']), false)
  else
    coalesce(payload->>'currency', 'JPY') = 'JPY'
      and not (payload ?| array['totalCents','taxCents'])
  end
) not valid;
