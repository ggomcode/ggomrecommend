-- =====================================================================
-- KCUE 대입통계 Supabase · 8단계: 합불 입력 화면에 '수능최저 충족 여부(참고)' 보여 주기
-- ---------------------------------------------------------------------
-- 전제   : phase1 ~ phase7 실행 완료 (sheet_current/sync_rows 에 'YYYY모의결과'·'YYYY모의가채점' 미러가 있어야 판정됨)
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전)
-- 기존 영향: 없음 (함수 3개만 추가)
--
-- [내용]
--  학생 한 명에 대해 아래 두 가지만 돌려준다. 판정은 화면(꼼스탯 6장 카드와 같은 코드)이 한다.
--   1) apps  : 그 학생 지원 건별 최저학력기준 문구·계열 (통계 행 캐시 'staff' 에서 _app_key 로 찾음)
--   2) tabs  : 그 학년도 모의결과·모의가채점 탭의 머리글 + 그 학생 행만 (이름과 반이 같은 행)
--  · 학생: kcue_student_min_check(token)  — 자기 것만
--  · 교사: kcue_staff_min_check(student_type, student_code, name_hash) — 허용 목록(staff) 확인
-- =====================================================================

begin;

create or replace function kcue_private.min_check_payload(p_student_code text, p_name_hash text, p_student_type text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_year  text := (select value from kcue_private.settings where key = 'apps:year');
  v_name  text;
  v_class integer;
  v_no    integer;
  v_apps  jsonb;
  v_tabs  jsonb;
begin
  select a.name, a.class_no, a.student_no into v_name, v_class, v_no
  from kcue_private.applications a
  where a.student_code = p_student_code and a.name_hash = p_name_hash and a.student_type = p_student_type
  limit 1;
  if v_name is null then
    return jsonb_build_object('apps', '{}'::jsonb, 'tabs', '[]'::jsonb);
  end if;

  -- 1) 지원 건별 최저 기준 (통계 행 캐시)
  select coalesce(jsonb_object_agg(e ->> '_app_key',
           jsonb_build_object('req', coalesce(e ->> '최저학력기준', ''), 'field', coalesce(e ->> '계열', ''))), '{}'::jsonb)
    into v_apps
  from kcue_private.stat_cache c
  cross join lateral jsonb_array_elements(c.rows) e
  where c.year = v_year and c.audience = 'staff'
    and coalesce(e ->> '_app_key', '') <> ''
    and (e ->> '_app_key') in (select a.app_key from kcue_private.applications a
                               where a.student_code = p_student_code and a.name_hash = p_name_hash);

  -- 2) 모의결과·가채점 탭: 머리글 + 두 번째 머리글(과목명/등급 줄) + 이 학생 행
  select coalesce(jsonb_agg(jsonb_build_object('name', t.sheet_name, 'header', t.header, 'rows', t.rows) order by t.sheet_name), '[]'::jsonb)
    into v_tabs
  from (
    select sc.sheet_name, b.header,
           (select coalesce(jsonb_agg(r.c order by r.row_no), '[]'::jsonb)
            from kcue_private.sync_rows r
            where r.batch_id = sc.batch_id
              and (
                -- 두 줄 머리글의 둘째 줄 (학생 자료가 아닌 줄)
                (r.row_no <= 2 and exists (select 1 from jsonb_array_elements_text(r.c) x
                                           where x ~ '등급|표준점수|백분위|원점수|과목명'))
                -- 이 학생: 이름이 같고, 반 번호가 들어 있는 행
                or (r.c @> jsonb_build_array(v_name)
                    and (v_class is null
                         or r.c @> jsonb_build_array(v_class)
                         or r.c @> jsonb_build_array(v_class::text)
                         or exists (select 1 from jsonb_array_elements_text(r.c) x
                                    where x ~ ('^0?' || v_class::text || '(반)?$'))))
              )) as rows
    from kcue_private.sheet_current sc
    join kcue_private.sync_batches b on b.id = sc.batch_id
    where sc.sheet_name like v_year || '%'
      and (sc.sheet_name like '%모의결과%' or sc.sheet_name like '%가채점%')
  ) t;

  return jsonb_build_object('year', v_year, 'class_no', v_class, 'student_no', v_no, 'apps', v_apps, 'tabs', v_tabs);
end;
$$;

create or replace function public.kcue_student_min_check(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  select * into s from kcue_private.student_from_session(p_token);
  return kcue_private.min_check_payload(s.student_code, s.name_hash, '재학생');
end;
$$;

create or replace function public.kcue_staff_min_check(p_student_type text, p_student_code text, p_name_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform kcue_private.require_staff();
  return kcue_private.min_check_payload(p_student_code, p_name_hash, p_student_type);
end;
$$;

-- 입력값 검증 다시 정의: 예비번호(wait_rank)에 숫자뿐 아니라 글자·기호도 허용 (예: A-12, 12(2차))
--   · 앞뒤 공백 제거, 20자 이내, 줄바꿈·제어문자만 막음. 나머지 규칙은 2단계와 같음
create or replace function kcue_private.validate_result(p_vals jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_opts jsonb;
  v_out  jsonb := '{}'::jsonb;
  f text;
  v text;
begin
  if p_vals is null or jsonb_typeof(p_vals) <> 'object' then
    raise exception 'invalid values';
  end if;
  select value::jsonb into v_opts from kcue_private.settings where key = 'apps:result_options';

  foreach f in array kcue_private.result_fields() loop
    v := btrim(coalesce(p_vals ->> f, ''));
    if f = 'wait_rank' then
      if char_length(v) > 20 then raise exception '예비번호는 20자 이내로 입력하세요'; end if;
      if v ~ '[[:cntrl:]]' then raise exception '예비번호에 줄바꿈 등은 넣을 수 없습니다'; end if;
    else
      if not (v_opts -> f) ? v then raise exception '허용되지 않는 값입니다: % = %', f, v; end if;
    end if;
    v_out := v_out || jsonb_build_object(f, v);
  end loop;

  if (v_out ->> 'wait_type') = '직접입력' and (v_out ->> 'wait_rank') = '' then
    raise exception '후보순위를 직접 입력하세요';
  end if;
  if (v_out ->> 'wait_type') <> '직접입력' and (v_out ->> 'wait_rank') <> '' then
    v_out := jsonb_set(v_out, '{wait_rank}', '""');
  end if;
  if not exists (select 1 from jsonb_each_text(v_out) e where e.value <> '') then
    raise exception '입력할 내용이 없습니다';
  end if;
  return v_out;
end;
$$;
revoke execute on function kcue_private.validate_result(jsonb)                       from public, anon, authenticated;

-- 교사·관리자: 합불 결과 지우기 (대입 통계(학급별) 표의 [삭제])
--   현재 값은 항목별 '가장 나중 입력'이므로, 6개 항목을 모두 빈 값으로 한 번 기록하면 '발표 전'이 됨 (기록은 남음)
create or replace function public.kcue_staff_clear_result(p_app_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid;
begin
  v_uid := kcue_private.require_staff();
  if not exists (select 1 from kcue_private.applications where app_key = p_app_key) then
    raise exception 'application not found';
  end if;
  insert into kcue_private.result_entries (app_key, source, actor_label, actor_id, vals)
  values (p_app_key, 'staff',
          coalesce((select st.label from kcue_private.staff st where st.user_id = v_uid), '교사'), v_uid::text,
          jsonb_build_object('stage1', '', 'final', '', 'fail_reason', '', 'wait_type', '', 'wait_rank', '', 'register', ''));
  return jsonb_build_object('status', 'saved', 'effective', kcue_private.effective_values(p_app_key));
end;
$$;
revoke execute on function public.kcue_staff_clear_result(text)                      from public, anon, authenticated;
grant  execute on function public.kcue_staff_clear_result(text)                      to authenticated;

revoke execute on function kcue_private.min_check_payload(text, text, text)          from public, anon, authenticated;
revoke execute on function public.kcue_student_min_check(text)                       from public, anon, authenticated;
revoke execute on function public.kcue_staff_min_check(text, text, text)             from public, anon, authenticated;
grant  execute on function public.kcue_student_min_check(text)                       to anon, authenticated;
grant  execute on function public.kcue_staff_min_check(text, text, text)             to authenticated;

commit;
