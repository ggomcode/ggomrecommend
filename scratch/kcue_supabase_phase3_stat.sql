-- =====================================================================
-- KCUE 대입통계 Supabase · 3단계: 꼼스탯이 Supabase 를 읽도록 (통계 행 + Secret 링크)
-- ---------------------------------------------------------------------
-- 전제   : phase1, phase2_results, phase2b_ui 실행 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
-- 기존 영향: 없음 (앱에서 '데이터 출처: Supabase' 를 켜기 전까지 아무도 사용하지 않음)
--
-- [통계 행]
--  - 'YYYY수시' 시트 행을 기존 암호화 시트와 같은 행 객체(o)로 돌려준다.
--  - 올해(apps:year) 시트는 합불 6개 칸을 '가장 나중에 입력된 값'(시트·학생·교사)으로 바꾸고,
--    '2027수시'에 없는 지원(전송 기록만 있는 4년제, 전문대, 졸업생)을 행으로 덧붙인다.
--    졸업생 행은 반 = '2025졸업' 처럼 표시(꼼스탯이 졸업생으로 인식).
--  - 행마다 _student_type(재학생/졸업생), _entered(Y = 합불 입력 있음), _origin 을 붙인다.
--  - 결과는 미리 계산해 캐시(stat_cache)에 저장 → 조회는 즉시. 입력·동기화가 생기면 1분 안에 재계산.
--
-- [Secret 링크]
--  - 앱이 발급한 기존 링크 토큰을 관리자 화면에서 서버에 등록(해시만 저장)한다. 링크 주소는 그대로.
--  - 게스트에게는 서버에서 가린 캐시만 보낸다.
--      stat        : 이름 '**동' 형태 (반·번호 유지)
--      stat_simple : 이름 '***', 반 '*'(졸업 표기는 유지), 번호는 학생별 가명(화면에서는 '*' 로 가려 표시)
--    수험번호·지원키 등은 보내지 않는다.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 캐시 테이블
-- ---------------------------------------------------------------------
create table if not exists kcue_private.stat_cache (
  year      text not null,
  audience  text not null check (audience in ('staff', 'stat', 'stat_simple')),
  rows      jsonb not null,
  row_count integer not null,
  built_at  timestamptz not null default now(),
  primary key (year, audience)
);
revoke all on kcue_private.stat_cache from public, anon, authenticated;
alter table kcue_private.stat_cache enable row level security;

-- ---------------------------------------------------------------------
-- 2. 재계산 필요 표시
-- ---------------------------------------------------------------------
create or replace function kcue_private.mark_stat_dirty()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- clock_timestamp: 재계산 도중에 들어온 입력도 놓치지 않도록 실제 시각으로 표시
  insert into kcue_private.settings (key, value, updated_at) values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  return null;
end;
$$;

drop trigger if exists trg_kcue_stat_dirty_entries on kcue_private.result_entries;
create trigger trg_kcue_stat_dirty_entries
  after insert or update or delete on kcue_private.result_entries
  for each statement execute function kcue_private.mark_stat_dirty();

drop trigger if exists trg_kcue_stat_dirty_sheets on kcue_private.sheet_current;
create trigger trg_kcue_stat_dirty_sheets
  after insert or update or delete on kcue_private.sheet_current
  for each statement execute function kcue_private.mark_stat_dirty();

drop trigger if exists trg_kcue_stat_dirty_apps on kcue_private.applications;
create trigger trg_kcue_stat_dirty_apps
  after insert or update or delete on kcue_private.applications
  for each statement execute function kcue_private.mark_stat_dirty();

-- ---------------------------------------------------------------------
-- 3. 합불 유효값 → 시트 칸 이름
--    1단계 / 최종단계 / 불합격사유 / 최초후보순위 / col_25(후보 번호) / 등록여부
--    후보 번호가 있으면 최초후보순위 칸에도 번호를 넣는다(꼼스탯이 '예비 N번'으로 표시).
-- ---------------------------------------------------------------------
create or replace function kcue_private.result_to_sheet(p_eff jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  with v as (
    select coalesce(p_eff #>> '{stage1,v}', '')      as stage1,
           coalesce(p_eff #>> '{final,v}', '')       as final,
           coalesce(p_eff #>> '{fail_reason,v}', '') as fail_reason,
           coalesce(p_eff #>> '{wait_type,v}', '')   as wait_type,
           coalesce(p_eff #>> '{wait_rank,v}', '')   as wait_rank,
           coalesce(p_eff #>> '{register,v}', '')    as register
  )
  select jsonb_build_object(
           '1단계',       stage1,
           '최종단계',    final,
           '불합격사유',  fail_reason,
           '최초후보순위', case when wait_type = '직접입력' and wait_rank <> '' then wait_rank else wait_type end,
           'col_25',      wait_rank,
           '등록여부',    register,
           '_entered',    case when (stage1 || final || fail_reason || wait_type || wait_rank || register) <> '' then 'Y' else '' end)
  from v;
$$;

-- 시트 값만 있는 행의 입력 여부 표시 (합불 칸은 건드리지 않음)
create or replace function kcue_private.sheet_entered(p_o jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('_entered',
    case when concat(p_o ->> '1단계', p_o ->> '최종단계', p_o ->> '불합격사유', p_o ->> '최초후보순위', p_o ->> '등록여부') <> ''
         then 'Y' else '' end);
$$;

-- ---------------------------------------------------------------------
-- 4. 한 학년도 통계 행 만들기 (교사·관리자용, 가림 없음)
-- ---------------------------------------------------------------------
create or replace function kcue_private.build_stat_rows(p_year text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_apps_year text;
  v_batch     uuid;
  v_rows      jsonb;
  v_extra     jsonb;
begin
  select value into v_apps_year from kcue_private.settings where key = 'apps:year';

  select sc.batch_id into v_batch
  from kcue_private.sheet_current sc
  where sc.sheet_name = p_year || '수시';

  if v_batch is null then
    return '[]'::jsonb;
  end if;

  if p_year is distinct from v_apps_year then
    -- 지난 학년도: 시트 그대로
    select coalesce(jsonb_agg(r.o || kcue_private.sheet_entered(r.o)
                              || jsonb_build_object('_student_type', '재학생', '_origin', 'susi') order by r.row_no), '[]'::jsonb)
      into v_rows
    from kcue_private.sync_rows r
    where r.batch_id = v_batch and r.o is not null;
    return v_rows;
  end if;

  -- 올해: '2027수시' 행 + 합불 유효값
  select coalesce(jsonb_agg(
           r.o
           || case when a.app_key is null then kcue_private.sheet_entered(r.o)
                   else kcue_private.result_to_sheet(kcue_private.effective_values(a.app_key)) end
           || jsonb_build_object('_student_type', '재학생', '_origin', 'susi', '_app_key', coalesce(a.app_key, ''))
           order by r.row_no), '[]'::jsonb)
    into v_rows
  from kcue_private.sync_rows r
  left join lateral (
    select ap.app_key
    from kcue_private.applications ap
    where ap.year = p_year and ap.susi_row = r.row_no and ap.susi_sig is not null
    order by case when ap.origin = 'transfer' then 0 else 1 end
    limit 1
  ) a on true
  where r.batch_id = v_batch and r.o is not null;

  -- '2027수시'에 없는 지원 (전송 기록만 있는 4년제, 전문대, 졸업생)
  select coalesce(jsonb_agg(
           jsonb_build_object(
             '학년',       '3',
             '반',         case when a.student_type = '졸업생'
                                then coalesce(a.grad_year::text, '') || '졸업'
                                else coalesce(a.class_no::text, '') end,
             '번호',       coalesce(a.student_no::text, ''),
             '이름',       a.name,
             '학교유형',   case when a.is_college then '전문대' else '일반대' end,
             '대학명',     a.univ_name,
             '모집시기',   coalesce(nullif(a.period, ''), '수시'),
             '전형명(대)', coalesce(a.label_track, ''),
             '세부유형',   coalesce(a.label_track, ''),
             '모집단위',   coalesce(a.label_dept, ''),
             '평가단위명', coalesce(a.eval_unit, '')
           )
           || kcue_private.result_to_sheet(kcue_private.effective_values(a.app_key))
           || jsonb_build_object('_student_type', a.student_type, '_origin', 'transfer', '_app_key', a.app_key)
           order by a.student_type desc, a.grad_year, a.class_no, a.student_no, a.univ_name), '[]'::jsonb)
    into v_extra
  from kcue_private.applications a
  where a.year = p_year
    and a.origin = 'transfer'
    and a.susi_sig is null;

  return v_rows || v_extra;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. 게스트용 가림
-- ---------------------------------------------------------------------
create or replace function kcue_private.mask_stat_rows(p_rows jsonb, p_level text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_salt      text;
  v_keys      text[];
  v_kinds     text[];
  v_out       jsonb;
begin
  select value into v_salt from kcue_private.settings where key = 'guest_pseudonym_salt';

  select coalesce(array_agg(k order by k), '{}'), coalesce(array_agg(kcue_private.field_kind(k) order by k), '{}')
    into v_keys, v_kinds
  from (
    select distinct k
    from jsonb_array_elements(p_rows) e(x)
    cross join lateral jsonb_object_keys(e.x) k
  ) t
  where kcue_private.field_kind(k) is not null;

  select coalesce(jsonb_agg(
           (kcue_private.guest_mask_row(e.x - '_app_key' - '평가단위명', null, v_keys, v_kinds, '{}', '{}', p_level, v_salt)).o
           order by e.ord), '[]'::jsonb)
    into v_out
  from jsonb_array_elements(p_rows) with ordinality e(x, ord);

  return v_out;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. 캐시 재계산
-- ---------------------------------------------------------------------
create or replace function kcue_private.rebuild_stat_cache()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  y       text;
  v_staff jsonb;
  v_done  jsonb := '{}'::jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('kcue_stat_rebuild'));

  for y in
    select substring(sheet_name from '^([0-9]{4})수시$')
    from kcue_private.sheet_current
    where sheet_name ~ '^[0-9]{4}수시$'
  loop
    v_staff := kcue_private.build_stat_rows(y);

    insert into kcue_private.stat_cache (year, audience, rows, row_count, built_at)
    values (y, 'staff', v_staff, jsonb_array_length(v_staff), now())
    on conflict (year, audience) do update set rows = excluded.rows, row_count = excluded.row_count, built_at = excluded.built_at;

    insert into kcue_private.stat_cache (year, audience, rows, row_count, built_at)
    values (y, 'stat', kcue_private.mask_stat_rows(v_staff, 'partial'), jsonb_array_length(v_staff), now())
    on conflict (year, audience) do update set rows = excluded.rows, row_count = excluded.row_count, built_at = excluded.built_at;

    insert into kcue_private.stat_cache (year, audience, rows, row_count, built_at)
    values (y, 'stat_simple', kcue_private.mask_stat_rows(v_staff, 'full'), jsonb_array_length(v_staff), now())
    on conflict (year, audience) do update set rows = excluded.rows, row_count = excluded.row_count, built_at = excluded.built_at;

    v_done := v_done || jsonb_build_object(y, jsonb_array_length(v_staff));
  end loop;

  -- 시트에서 사라진 학년도 캐시 정리
  delete from kcue_private.stat_cache c
  where not exists (select 1 from kcue_private.sheet_current s where s.sheet_name = c.year || '수시');

  insert into kcue_private.settings (key, value, updated_at) values ('stat:last_built', now()::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  return v_done;
end;
$$;

-- 1분마다: 지원 건 재계산이 필요하면 먼저 하고, 통계 캐시가 낡았으면 다시 만든다
create or replace function kcue_private.stat_rebuild_if_dirty()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dirty timestamptz;
  v_built timestamptz;
begin
  perform kcue_private.rebuild_if_dirty();

  select updated_at into v_dirty from kcue_private.settings where key = 'stat:dirty';
  select updated_at into v_built from kcue_private.settings where key = 'stat:last_built';
  if v_built is null or (v_dirty is not null and v_dirty > v_built) then
    perform kcue_private.rebuild_stat_cache();
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. 교사·관리자 조회
-- ---------------------------------------------------------------------
create or replace function public.kcue_stat_rows(p_year text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  perform kcue_private.require_staff();
  if p_year is null or p_year !~ '^[0-9]{4}$' then
    raise exception 'invalid year';
  end if;

  select * into c from kcue_private.stat_cache where year = p_year and audience = 'staff';
  if c.year is null then
    return jsonb_build_object('year', p_year, 'ready', false, 'rows', '[]'::jsonb);
  end if;
  return jsonb_build_object('year', p_year, 'ready', true, 'built_at', c.built_at, 'row_count', c.row_count, 'rows', c.rows);
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Secret 링크 (앱이 발급한 기존 토큰을 그대로 등록)
-- ---------------------------------------------------------------------

-- 앱 토큰 확인 (형식 무관, 해시로만 대조)
create or replace function kcue_private.guest_link_for_app(
  p_token text,
  out link_id uuid, out link_module text, out link_expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or char_length(p_token) < 16 or char_length(p_token) > 4096 then
    raise exception 'invalid guest link' using errcode = '42501';
  end if;

  update kcue_private.guest_links g
     set last_used_at = now(), use_count = g.use_count + 1
   where g.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and g.revoked_at is null
     and g.expires_at > now()
  returning g.id, g.module, g.expires_at into link_id, link_module, link_expires_at;

  if link_id is null then
    raise exception 'invalid guest link' using errcode = '42501';
  end if;
end;
$$;

-- [staff] 앱 토큰 등록 (같은 모듈의 다른 토큰은 회수, 같은 토큰이면 기간 갱신·복구)
create or replace function public.kcue_guest_link_register(p_module text, p_token text, p_expires_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid;
  v_hash text;
  v_exp  timestamptz;
  v_id   uuid;
begin
  v_uid := kcue_private.require_staff();

  if p_module is null or p_module not in ('stat', 'stat_simple') then
    raise exception 'invalid module';
  end if;
  if p_token is null or char_length(p_token) < 16 or char_length(p_token) > 4096 then
    raise exception 'invalid token';
  end if;

  v_exp := least(coalesce(p_expires_at, now() + interval '1 day'), now() + interval '366 days');
  if v_exp <= now() then
    raise exception 'expires_at must be in the future';
  end if;
  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');

  update kcue_private.guest_links
     set revoked_at = now(), revoked_by = v_uid
   where module = p_module and revoked_at is null and token_hash <> v_hash;

  -- 토큰 원문은 저장하지 않는다 (token 칸에는 표시용 앞 6자만)
  insert into kcue_private.guest_links (token, token_hash, module, expires_at, note, created_by)
  values (left(p_token, 6) || '…', v_hash, p_module, v_exp, 'app secret link', v_uid)
  on conflict (token_hash) do update
    set module = excluded.module, expires_at = excluded.expires_at, revoked_at = null, revoked_by = null
  returning id into v_id;

  insert into kcue_private.audit_log (actor, action, detail)
  values (v_uid, 'guest_link_register', jsonb_build_object('link', v_id, 'module', p_module, 'expires_at', v_exp));

  return jsonb_build_object('id', v_id, 'module', p_module, 'expires_at', v_exp);
end;
$$;

-- [게스트] 통계 행 (서버에서 가린 캐시)
create or replace function public.kcue_guest_stat_rows(p_token text, p_year text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link record;
  c      record;
begin
  select * into v_link from kcue_private.guest_link_for_app(p_token);
  if p_year is null or p_year !~ '^[0-9]{4}$' then
    raise exception 'invalid year';
  end if;

  select * into c from kcue_private.stat_cache where year = p_year and audience = v_link.link_module;
  if c.year is null then
    return jsonb_build_object('year', p_year, 'ready', false, 'module', v_link.link_module, 'rows', '[]'::jsonb);
  end if;
  return jsonb_build_object('year', p_year, 'ready', true, 'module', v_link.link_module,
                            'built_at', c.built_at, 'row_count', c.row_count, 'rows', c.rows);
end;
$$;

-- [게스트] 링크 확인
create or replace function public.kcue_guest_verify_app(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_module  text;
  v_expires timestamptz;
  v_revoked timestamptz;
begin
  if p_token is null or char_length(p_token) < 16 or char_length(p_token) > 4096 then
    return jsonb_build_object('valid', false, 'reason', 'invalid');
  end if;
  select g.module, g.expires_at, g.revoked_at into v_module, v_expires, v_revoked
  from kcue_private.guest_links g
  where g.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');

  if v_module is null then return jsonb_build_object('valid', false, 'reason', 'unregistered'); end if;
  if v_revoked is not null then return jsonb_build_object('valid', false, 'reason', 'revoked'); end if;
  if v_expires <= now() then return jsonb_build_object('valid', false, 'reason', 'expired'); end if;
  return jsonb_build_object('valid', true, 'module', v_module, 'expires_at', v_expires);
end;
$$;

-- ---------------------------------------------------------------------
-- 9. 권한
-- ---------------------------------------------------------------------
revoke execute on function kcue_private.mark_stat_dirty()                 from public, anon, authenticated;
revoke execute on function kcue_private.result_to_sheet(jsonb)            from public, anon, authenticated;
revoke execute on function kcue_private.sheet_entered(jsonb)              from public, anon, authenticated;
revoke execute on function kcue_private.build_stat_rows(text)             from public, anon, authenticated;
revoke execute on function kcue_private.mask_stat_rows(jsonb, text)       from public, anon, authenticated;
revoke execute on function kcue_private.rebuild_stat_cache()              from public, anon, authenticated;
revoke execute on function kcue_private.stat_rebuild_if_dirty()           from public, anon, authenticated;
revoke execute on function kcue_private.guest_link_for_app(text)          from public, anon, authenticated;

revoke execute on function public.kcue_stat_rows(text)                                   from public, anon, authenticated;
revoke execute on function public.kcue_guest_link_register(text, text, timestamptz)      from public, anon, authenticated;
revoke execute on function public.kcue_guest_stat_rows(text, text)                       from public, anon, authenticated;
revoke execute on function public.kcue_guest_verify_app(text)                            from public, anon, authenticated;
grant  execute on function public.kcue_stat_rows(text)                                   to authenticated;
grant  execute on function public.kcue_guest_link_register(text, text, timestamptz)      to authenticated;
grant  execute on function public.kcue_guest_stat_rows(text, text)                       to anon, authenticated;
grant  execute on function public.kcue_guest_verify_app(text)                            to anon, authenticated;

commit;

-- ---------------------------------------------------------------------
-- 10. 예약 작업: 기존 '지원 건 재계산'을 '지원 건 + 통계 캐시' 재계산으로 교체
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'pg_cron 이 없어 예약을 건너뜁니다. 관리자 화면의 재계산 버튼을 사용하세요.';
    return;
  end if;
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname in ('kcue_apps_rebuild', 'kcue_stat_rebuild');
  perform cron.schedule('kcue_stat_rebuild', '* * * * *', 'select kcue_private.stat_rebuild_if_dirty()');
end;
$$;

notify pgrst, 'reload schema';

-- =====================================================================
-- [실행 후 확인]
-- (1) 처음 한 번 캐시 만들기 (30초~1분 걸릴 수 있음)
--     select kcue_private.rebuild_stat_cache();
--     → {"2025": 1102, "2026": 1489, "2027": 2120} 처럼 학년도별 행 수
--
-- (2) 올해 행 구성 확인
--     select x->>'_origin' as origin, x->>'_student_type' as type, x->>'학교유형' as school,
--            count(*) as rows, count(*) filter (where x->>'_entered' = 'Y') as entered
--     from kcue_private.stat_cache c, jsonb_array_elements(c.rows) x
--     where c.year = '2027' and c.audience = 'staff'
--     group by 1,2,3 order by 1,2,3;
--
-- (3) 예약 작업 확인
--     select jobname, schedule from cron.job;
-- =====================================================================
