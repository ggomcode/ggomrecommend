-- =====================================================================
-- 26단계: xlsx '확정하고 반영' 시 statement timeout 해결
-- ---------------------------------------------------------------------
-- [원인(추정)]
--  · 확정 함수가 sheet_current 를 바꾸면 트리거가 settings 의 'stat:dirty' 행을 갱신합니다.
--  · 1분마다 도는 재계산(rebuild_if_dirty)이 applications/result_entries 를 다시 쓰는 동안
--    같은 트리거로 'stat:dirty' 행을 먼저 잡고, 재계산이 끝날 때까지(수 초~수십 초) 놓지 않습니다.
--  · 그 사이 확정 함수는 그 행을 기다리다 8초 제한에 걸려 취소됩니다.
--    (2026 학년도는 '현재 학년도 - 1' 이라 재계산 대상이라 특히 잘 겹침)
-- [고친 내용]
--  · 재계산 중에는 행마다/문장마다 'stat:dirty' 를 잡지 않고, 재계산 맨 끝에 한 번만 표시합니다.
--    → 잠금 시간이 '재계산 전체'에서 '마지막 한 문장'으로 줄어듭니다. 통계 재계산 누락은 없습니다.
-- =====================================================================


-- ---------------------------------------------------------------------
-- [0] 진단 (먼저 실행해 보고 결과를 확인) — 고치기 전/후 모두 실행 가능, 아무것도 바꾸지 않음
-- ---------------------------------------------------------------------
-- 재계산 표시/완료 시각: apps:dirty 가 apps:last_built 보다 계속 뒤면 재계산이 매번 실패 중
select key, value, updated_at from kcue_private.settings
 where key in ('apps:dirty', 'apps:last_built', 'stat:dirty', 'stat:last_built', 'apps:year')
 order by key;

-- 최근 자동 재계산 실행 기록 (오래 걸리거나 failed 가 반복되는지)
select j.jobname, d.status, d.start_time, d.end_time - d.start_time as took, left(d.return_message, 200) as msg
  from cron.job_run_details d join cron.job j on j.jobid = d.jobid
 where j.jobname in ('kcue_apps_rebuild', 'kcue_stat_rebuild')
 order by d.start_time desc
 limit 20;

-- (확정 버튼을 누른 직후 바로 실행) 무엇이 무엇을 기다리는지
-- select pid, state, wait_event_type, wait_event, now() - xact_start as xact_age,
--        pg_blocking_pids(pid) as blocked_by, left(query, 120) as query
--   from pg_stat_activity
--  where datname = current_database() and state <> 'idle'
--  order by xact_start;


-- ---------------------------------------------------------------------
-- [1] 고치기
-- ---------------------------------------------------------------------
begin;

-- 재계산 중(트랜잭션 변수 kcue.defer_stat_dirty = '1')에는 표시를 미룸
create or replace function kcue_private.mark_stat_dirty()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('kcue.defer_stat_dirty', true), '') = '1' then
    return null;
  end if;
  insert into kcue_private.settings (key, value, updated_at) values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  return null;
end;
$$;

-- 미뤘던 표시를 한 번에 (재계산 마지막에 호출)
create or replace function kcue_private.flush_stat_dirty()
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('kcue.defer_stat_dirty', '', true);
  insert into kcue_private.settings (key, value, updated_at) values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
end;
$$;

-- 10단계 정의 + 표시 미루기
create or replace function kcue_private.rebuild_applications()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_year text;
  v_res  jsonb;
begin
  perform set_config('kcue.defer_stat_dirty', '1', true);
  perform kcue_private.roll_apps_year();
  select value into v_year from kcue_private.settings where key = 'apps:year';
  v_res := kcue_private.rebuild_applications_for(v_year);
  perform kcue_private.restore_manual_apps(v_year);
  perform kcue_private.flush_stat_dirty();
  return v_res;
end;
$$;

create or replace function kcue_private.rebuild_if_dirty()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_dirty timestamptz; v_built timestamptz;
  v_year text; y text;
begin
  perform kcue_private.roll_apps_year();

  select updated_at into v_dirty from kcue_private.settings where key = 'apps:dirty';
  select updated_at into v_built from kcue_private.settings where key = 'apps:last_built';
  if v_dirty is null or (v_built is not null and v_dirty <= v_built) then
    return;
  end if;

  perform set_config('kcue.defer_stat_dirty', '1', true);

  select value into v_year from kcue_private.settings where key = 'apps:year';
  for y in
    select x.yr from (
      select v_year as yr
      union
      select distinct a.year from kcue_private.applications a
      where a.year ~ '^[0-9]{4}$' and v_year ~ '^[0-9]{4}$' and a.year::int = v_year::int - 1
    ) x
    order by x.yr
  loop
    if exists (select 1 from kcue_private.sheet_current sc
               where sc.sheet_name = kcue_private.apps_sheet_name(y, 'transfer')) then
      perform kcue_private.rebuild_applications_for(y);
      perform kcue_private.restore_manual_apps(y);
    end if;
  end loop;

  insert into kcue_private.settings (key, value, updated_at) values ('apps:last_built', now()::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();

  perform kcue_private.refresh_stage1_tracks();
  perform kcue_private.flush_stat_dirty();
end;
$$;

revoke execute on function kcue_private.mark_stat_dirty()      from public, anon, authenticated;
revoke execute on function kcue_private.flush_stat_dirty()     from public, anon, authenticated;
revoke execute on function kcue_private.rebuild_applications() from public, anon, authenticated;
revoke execute on function kcue_private.rebuild_if_dirty()     from public, anon, authenticated;

commit;
