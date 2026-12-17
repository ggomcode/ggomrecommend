-- =====================================================================
-- KCUE 11단계 보완 (13단계): 업로드 미리보기의 지원 짝짓기 열쇠에서 앞뒤 공백 무시
-- 실행: SQL Editor 에서 이 파일만 실행 (재실행 안전, 권한은 그대로 유지)
-- =====================================================================

create or replace function public.kcue_staff_sheet_upload_preview(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := kcue_private.require_staff();
  b      record;
  cb     record;
  v_new_hdr text[];
  v_cur_hdr text[];
  v_hard text[] := array['반', '번호', '이름', '대학명', '1단계', '최종단계', '불합격사유', '최초후보순위', '등록여부'];
  v_missing_hard text[];
  v_rows_new int; v_rows_cur int;
  v_added int; v_removed int;
  v_filled int; v_changed int; v_cleared int;
  v_samples jsonb;
begin
  select * into b from kcue_private.sync_batches where id = p_batch_id and source = 'xlsx';
  if b.id is null or b.uploaded_by is distinct from v_uid then
    raise exception 'batch not found';
  end if;

  select coalesce(array_agg(btrim(x)), '{}') into v_new_hdr from jsonb_array_elements_text(b.header) x;
  select bb.* into cb
  from kcue_private.sheet_current sc join kcue_private.sync_batches bb on bb.id = sc.batch_id
  where sc.sheet_name = b.sheet_name;
  if cb.id is not null then
    select coalesce(array_agg(btrim(x)), '{}') into v_cur_hdr from jsonb_array_elements_text(cb.header) x;
  else
    v_cur_hdr := '{}';
  end if;

  select coalesce(array_agg(h), '{}') into v_missing_hard from unnest(v_hard) h where not (h = any (v_new_hdr));

  create temp table _pv_n on commit drop as
  select r.o, concat_ws('|', coalesce(btrim(r.o ->> '반'), ''), coalesce(btrim(r.o ->> '번호'), ''), coalesce(btrim(r.o ->> '이름'), ''),
                coalesce(btrim(r.o ->> '대학명'), ''), coalesce(btrim(r.o ->> '모집단위'), ''), coalesce(btrim(r.o ->> '세부유형'), '')) as k,
         r.row_no
  from kcue_private.sync_rows r
  where r.batch_id = b.id and r.o is not null and btrim(coalesce(r.o ->> '이름', '')) <> '';
  create temp table _pv_c on commit drop as
  select r.o, concat_ws('|', coalesce(btrim(r.o ->> '반'), ''), coalesce(btrim(r.o ->> '번호'), ''), coalesce(btrim(r.o ->> '이름'), ''),
                coalesce(btrim(r.o ->> '대학명'), ''), coalesce(btrim(r.o ->> '모집단위'), ''), coalesce(btrim(r.o ->> '세부유형'), '')) as k,
         r.row_no
  from kcue_private.sync_rows r
  where cb.id is not null and r.batch_id = cb.id and r.o is not null and btrim(coalesce(r.o ->> '이름', '')) <> '';

  -- 같은 키가 여럿이면 순번을 붙여 짝짓기
  create temp table _pv_n2 on commit drop as
  select *, k || '#' || row_number() over (partition by k order by row_no) as kk from _pv_n;
  create temp table _pv_c2 on commit drop as
  select *, k || '#' || row_number() over (partition by k order by row_no) as kk from _pv_c;

  select count(*) into v_rows_new from _pv_n2;
  select count(*) into v_rows_cur from _pv_c2;
  select count(*) into v_added   from _pv_n2 n where not exists (select 1 from _pv_c2 c where c.kk = n.kk);
  select count(*) into v_removed from _pv_c2 c where not exists (select 1 from _pv_n2 n where n.kk = c.kk);

  create temp table _pv_diff on commit drop as
  select n.kk,
         n.o ->> '반' as class_no, n.o ->> '번호' as student_no, n.o ->> '이름' as name,
         n.o ->> '대학명' as univ, n.o ->> '모집단위' as dept,
         jsonb_build_object('1단계', btrim(coalesce(c.o ->> '1단계', '')), '최종', btrim(coalesce(c.o ->> '최종단계', '')),
                            '사유', btrim(coalesce(c.o ->> '불합격사유', '')), '후보', btrim(coalesce(c.o ->> '최초후보순위', '')),
                            '번호', btrim(coalesce(c.o ->> 'col_25', '')), '등록', btrim(coalesce(c.o ->> '등록여부', ''))) as old_v,
         jsonb_build_object('1단계', btrim(coalesce(n.o ->> '1단계', '')), '최종', btrim(coalesce(n.o ->> '최종단계', '')),
                            '사유', btrim(coalesce(n.o ->> '불합격사유', '')), '후보', btrim(coalesce(n.o ->> '최초후보순위', '')),
                            '번호', btrim(coalesce(n.o ->> 'col_25', '')), '등록', btrim(coalesce(n.o ->> '등록여부', ''))) as new_v,
         (c.kk is not null) as existed
  from _pv_n2 n left join _pv_c2 c on c.kk = n.kk;

  -- 합불 변경: 빈칸→값(신규) / 값→다른 값(변경) / 값→빈칸(무시됨: 기존 값 유지)
  select count(*) into v_filled from _pv_diff d where d.existed and d.old_v <> d.new_v
    and not exists (select 1 from jsonb_each_text(d.old_v) e where e.value <> '');
  select count(*) into v_cleared from _pv_diff d where d.existed and d.old_v <> d.new_v
    and exists (select 1 from jsonb_each_text(d.old_v) e where e.value <> '')
    and not exists (select 1 from jsonb_each_text(d.new_v) e where e.value <> '');
  select count(*) into v_changed from _pv_diff d where d.existed and d.old_v <> d.new_v
    and exists (select 1 from jsonb_each_text(d.old_v) e where e.value <> '')
    and exists (select 1 from jsonb_each_text(d.new_v) e where e.value <> '');

  select coalesce(jsonb_agg(s), '[]'::jsonb) into v_samples from (
    select jsonb_build_object('반', d.class_no, '번호', d.student_no, '이름', d.name, '대학', d.univ, '모집단위', d.dept,
                              '이전', d.old_v, '이후', d.new_v) as s
    from _pv_diff d where d.existed and d.old_v <> d.new_v
    order by d.kk limit 40
  ) q;

  return jsonb_build_object(
    'sheet_name', b.sheet_name, 'year', b.year, 'as_of', b.as_of, 'file_name', b.file_name,
    'rows_new', v_rows_new, 'rows_current', v_rows_cur,
    'has_current', cb.id is not null, 'current_source', cb.source, 'current_as_of', cb.as_of,
    'missing_required', to_jsonb(v_missing_hard),
    'columns_missing_vs_current', coalesce((select jsonb_agg(h) from unnest(v_cur_hdr) h where h <> '' and not (h = any (v_new_hdr))), '[]'::jsonb),
    'columns_added_vs_current',   coalesce((select jsonb_agg(h) from unnest(v_new_hdr) h where h <> '' and not (h = any (v_cur_hdr))), '[]'::jsonb),
    'rows_added', v_added, 'rows_removed', v_removed,
    'result_filled', v_filled, 'result_changed', v_changed, 'result_cleared_ignored', v_cleared,
    'samples', v_samples
  );
end;
$$;
