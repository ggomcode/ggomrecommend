-- =====================================================================
-- KCUE 대입통계 Supabase · 17단계: 합불 '수정'이 예전 값을 남기지 않게
-- ---------------------------------------------------------------------
-- 문제: 10단계 규칙("빈 값은 기존 값을 지우지 않음")이 학생·교사 화면 입력에도 적용되어,
--       결과를 고쳐도 1단계 결과·예비번호가 예전 값으로 남았음
--       예) 실수로 '예비 12번' → '최초 합격'으로 고치면 예비번호 12번이 남아 '예비 후 합격'으로 집계
--           실수로 '1단계 불합격' → '최종 합격'으로 고치면 1단계 '불합격'이 남음
-- 해결: 학생·교사 '화면'에서 저장한 입력은 항상 전체 결과를 담고 있으므로(다시 입력 시 기존 값이 채워진 채로 시작)
--       그 입력을 '전체 교체'(_full 표시)로 기록 → 그보다 앞선 입력은 모두 무시
--       · 시트(대교협 입력·전송 시트·엑셀 업로드)에서 읽힌 입력은 지금처럼 '빈 값은 무시'
--       · 화면 입력 뒤에 시트에서 새 값이 들어오면 그 값은 지금처럼 반영됨
--       · '결과 지우기'(_clear) 는 그대로
-- 기존 기록: 이미 저장된 학생·교사 화면 입력에도 _full 표시를 붙여, 이미 잘못 남은 값도 바로잡음
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (전체 실행, 재실행 안전)
-- 선행: 10단계(phase10)
-- 반영: 실행 후 1분 안에 통계가 다시 계산됨
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 현재 합불 값: 마지막 '결과 지우기' 또는 '화면 입력(전체 교체)' 부터만 봄
-- ---------------------------------------------------------------------
create or replace function kcue_private.effective_values(p_app_key text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_base_at timestamptz;
  v_base_id bigint;
  g text[];
  f text;
  grp record;
  one record;
  groups text[] := array['stage1', 'final,fail_reason,register', 'wait_type,wait_rank'];
  gs text;
begin
  -- 기준점: 가장 나중의 '결과 지우기' 또는 '화면 입력'. 기준점 자신은 포함, 그 이전 입력은 무시
  select e.at, e.id into v_base_at, v_base_id
  from kcue_private.result_entries e
  where e.app_key = p_app_key and (e.vals ? '_clear' or e.vals ? '_full')
  order by e.at desc, e.id desc limit 1;

  foreach gs in array groups loop
    g := string_to_array(gs, ',');
    -- 이 묶음에 값이 하나라도 있는 가장 나중 입력
    select e.* into grp
    from kcue_private.result_entries e
    where e.app_key = p_app_key
      and (v_base_at is null or (e.at, e.id) >= (v_base_at, v_base_id))
      and exists (select 1 from unnest(g) k where btrim(coalesce(e.vals ->> k, '')) <> '')
    order by e.at desc, e.id desc limit 1;

    foreach f in array g loop
      if grp.id is not null and grp.vals ? f then
        v_out := v_out || jsonb_build_object(f, jsonb_build_object(
          'v', coalesce(grp.vals ->> f, ''), 'src', grp.source, 'by', grp.actor_label, 'at', grp.at));
      else
        select e.* into one
        from kcue_private.result_entries e
        where e.app_key = p_app_key
          and (v_base_at is null or (e.at, e.id) >= (v_base_at, v_base_id))
          and btrim(coalesce(e.vals ->> f, '')) <> ''
        order by e.at desc, e.id desc limit 1;
        if one.id is not null then
          v_out := v_out || jsonb_build_object(f, jsonb_build_object(
            'v', one.vals ->> f, 'src', one.source, 'by', one.actor_label, 'at', one.at));
        end if;
      end if;
    end loop;
  end loop;
  return v_out;
end;
$$;
revoke execute on function kcue_private.effective_values(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. 화면 저장(학생·교사 공통): '_full' 표시를 붙여 기록
-- ---------------------------------------------------------------------
create or replace function kcue_private.save_result(
  p_app_key text, p_vals jsonb, p_confirm boolean,
  p_source text, p_actor_label text, p_actor_id text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_clean jsonb;
  v_eff   jsonb;
  v_has   boolean;
begin
  v_clean := kcue_private.validate_result(p_vals);
  v_eff   := kcue_private.effective_values(p_app_key);
  v_has   := exists (select 1 from jsonb_each(v_eff) e where coalesce(e.value ->> 'v', '') <> '');

  if v_has and not coalesce(p_confirm, false) then
    return jsonb_build_object(
      'status', 'confirm_required',
      'existing', v_eff,
      'last_app_entry', kcue_private.last_app_entry(p_app_key)
    );
  end if;

  insert into kcue_private.result_entries (app_key, source, actor_label, actor_id, vals)
  values (p_app_key, p_source, p_actor_label, p_actor_id, v_clean || jsonb_build_object('_full', true));

  return jsonb_build_object('status', 'saved', 'effective', kcue_private.effective_values(p_app_key));
end;
$$;
revoke execute on function kcue_private.save_result(text, jsonb, boolean, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. 이미 저장된 화면 입력(학생·교사)에도 표시 붙이기 (시트에서 읽힌 입력은 그대로)
-- ---------------------------------------------------------------------
update kcue_private.result_entries
set vals = vals || jsonb_build_object('_full', true)
where source in ('student', 'staff')
  and not (vals ? '_clear')
  and not (vals ? '_full');

-- 통계 다시 계산 요청
insert into kcue_private.settings (key, value, updated_at)
values ('stat:dirty', clock_timestamp()::text, clock_timestamp())
on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;

commit;
