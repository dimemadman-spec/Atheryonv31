create or replace function public.set_venous_access_server_timestamp()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.venous_access_inserted_at is distinct from old.venous_access_inserted_at
     and new.venous_access_inserted_at is not null then
    new.venous_access_inserted_at := now();
  end if;
  return new;
end;
$$;

create trigger trg_patients_venous_access_timestamp
before update of venous_access_inserted_at on public.patients
for each row
execute function public.set_venous_access_server_timestamp();
