-- Each batch is a Morning, Evening or common Morning & Evening batch.
-- Existing batches take the timing their name suggests; any other batch becomes Morning & Evening. Nothing else changes.
alter table batches add column timing text not null default 'Morning & Evening'
  check (timing in ('Morning', 'Evening', 'Morning & Evening'));
update batches set timing = case
  when name ilike '%morning%' and name ilike '%evening%' then 'Morning & Evening'
  when name ilike '%morning%' then 'Morning'
  when name ilike '%evening%' then 'Evening'
  else 'Morning & Evening' end;
