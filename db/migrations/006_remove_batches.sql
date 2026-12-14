-- Batches are removed from the app. Every student now belongs to one hidden group, "All students",
-- so attendance is marked for everyone at once. Nothing is deleted: the old batches stay (inactive) with their
-- past attendance sessions, and each student's earlier batch history is kept.
insert into batches(name, timing) values ('All students', 'Morning & Evening') on conflict (name) do update set active = true;

-- The group membership starts on each student's first batch date, so past dates still show them for corrections.
create temp table _move on commit drop as
  select h.student_id, (select min(x.from_date) from student_batch_history x where x.student_id = h.student_id) since
  from student_batch_history h
  where h.to_date is null and h.batch_id <> (select id from batches where name = 'All students');
update student_batch_history set to_date = greatest(ist_today(), from_date)
  where to_date is null and batch_id <> (select id from batches where name = 'All students');
insert into student_batch_history(student_id, batch_id, from_date)
  select student_id, (select id from batches where name = 'All students'), since from _move;

update batches set active = (name = 'All students');
