-- RankVerify update 3: upload cap. Each submission can hold at most 20 files
-- (screenshots and videos). Run once in Supabase → SQL Editor, after update-2.sql.

begin;

create or replace function public.evidence_quota_ok(p_name text) returns boolean
language sql stable security definer set search_path = public, storage as $$
  select count(*) < 20 from storage.objects o
  where o.bucket_id = 'evidence'
    and left(o.name, length(split_part(p_name, '/', 1) || '/' || split_part(p_name, '/', 2) || '/'))
        = split_part(p_name, '/', 1) || '/' || split_part(p_name, '/', 2) || '/'
$$;
revoke all on function public.evidence_quota_ok(text) from public, anon;
grant execute on function public.evidence_quota_ok(text) to authenticated, service_role;

drop policy if exists evidence_upload on storage.objects;
create policy evidence_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence' and public.evidence_ok(name, true) and public.evidence_quota_ok(name));

commit;
