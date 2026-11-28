-- Atheryon v2 Supabase migration. Execute in Supabase SQL Editor.
-- Registration code table is not exposed to the client; code check happens in auth.users trigger.
create table if not exists public.atheryon_registration_codes (
  code text primary key,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.atheryon_registration_codes enable row level security;
revoke all on public.atheryon_registration_codes from anon, authenticated;

-- INSERT ONE CODE: replace the example with your own long, private team code.
-- This code is validated on the server-side Auth trigger, never queried from the browser.
insert into public.atheryon_registration_codes(code, enabled)
values ('CAMBIA-QUESTO-CODICE-ATHERYON', true)
on conflict (code) do update set enabled = excluded.enabled;

create or replace function public.atheryon_validate_signup_code()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (
    select 1 from public.atheryon_registration_codes c
    where c.code = coalesce(new.raw_user_meta_data->>'atheryon_invite_code','') and c.enabled = true
  ) then
    raise exception 'Codice di registrazione Atheryon non valido';
  end if;
  return new;
end;
$$;
revoke all on function public.atheryon_validate_signup_code() from public, anon, authenticated;

drop trigger if exists atheryon_signup_code_guard on auth.users;
create trigger atheryon_signup_code_guard
before insert on auth.users
for each row execute function public.atheryon_validate_signup_code();

create table if not exists public.nurse_updates (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients(id) on delete cascade,
  note_text text not null,
  shift_date date not null,
  shift text not null check (shift in ('Mattina','Pomeriggio','Notte')),
  author_id uuid references auth.users(id) on delete set null,
  author_label text,
  created_at timestamptz not null default now()
);
alter table public.nurse_updates enable row level security;
revoke all on public.nurse_updates from anon;
grant select, insert on public.nurse_updates to authenticated;
drop policy if exists "Atheryon authenticated read nurse updates" on public.nurse_updates;
drop policy if exists "Atheryon authenticated insert nurse updates" on public.nurse_updates;
create policy "Atheryon authenticated read nurse updates" on public.nurse_updates for select to authenticated using (true);
create policy "Atheryon authenticated insert nurse updates" on public.nurse_updates for insert to authenticated with check (auth.uid() = author_id);

-- Safe delete RPC removes both note tables and the patient atomically. Execute grant only to signed-in staff.
create or replace function public.atheryon_delete_patient(patient_uuid uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  delete from public.nurse_updates where patient_id = patient_uuid;
  delete from public.patient_updates where patient_id = patient_uuid;
  delete from public.patients where id = patient_uuid;
  if not found then raise exception 'Patient not found'; end if;
end;
$$;
revoke all on function public.atheryon_delete_patient(uuid) from public, anon;
grant execute on function public.atheryon_delete_patient(uuid) to authenticated;

-- Enable realtime for the newly added notes table if publication exists.
do $$ begin
  alter publication supabase_realtime add table public.nurse_updates;
exception when duplicate_object then null;
when undefined_object then null;
end $$;
