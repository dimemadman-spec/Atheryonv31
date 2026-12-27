alter table public.patients
  add column if not exists venous_access_limb text null
  check (venous_access_limb is null or venous_access_limb in ('Anteriore sinistro','Anteriore destro','Posteriore sinistro','Posteriore destro'));

drop trigger if exists trg_patients_venous_access_timestamp on public.patients;
drop function if exists public.set_venous_access_server_timestamp();
