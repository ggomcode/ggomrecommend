-- =====================================================================
-- KCUE 대입통계 Supabase · 12단계: xlsx 업로드 — 학생·교사 입력과 충돌하는 건 건별 제외
-- ---------------------------------------------------------------------
-- 전제   : phase1 ~ phase11 실행 완료
-- 실행   : Supabase SQL Editor 에서 전체 실행 (재실행 안전) — 두 프로젝트 모두
--
-- 충돌 = 이번 파일에서 바뀐(또는 처음 읽히는) 합불 칸이
--        · 비어 있지 않고,
--        · 지금 적용된 값(앱에서 학생·교사가 입력한 값)과 다르며,
--        · 그 입력 시각이 파일 기준 시각(as_of) 이전이라 파일 값이 이기게 되는 경우
--   (파일 기준 시각 이후의 학생·교사 입력은 어차피 파일이 이기지 못하므로 충돌로 보지 않음)
--
-- 제외 방식: 확정할 때 제외한 칸은 '이미 읽은 값'(sheet_observed)으로 먼저 기록해 두어
--           지원 건 재계산이 그 칸을 '바뀐 값'으로 보지 않게 함 → 입력 이력이 생기지 않고 기존 값 유지.
--           (제외는 그 지원의 '충돌한 칸'만. 같은 지원의 다른 칸 변경은 그대로 반영)
--           다음 업로드에서 파일 값이 또 달라지면 다시 충돌로 나타남.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 충돌 계산 (내부용)
-- ---------------------------------------------------------------------
create or replace function kcue_private.upload_conflicts(p_batch_id uuid)
returns table (
  app_key text, class_no text, student_no text, name text, univ text, dept text,
  fields jsonb, new_vals jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  b        record;
  v_wi     integer;
  v_rank   text;
  r        record;
  v_eff    jsonb;
  v_old    jsonb;
  v_arr    jsonb;
  f        text;
  nv       text;
  ov       text;
  ev       text;
  v_labels jsonb := jsonb_build_object('stage1', '1단계', 'final', '최종', 'fail_reason', '불합격 사유',
                                       'wait_type', '최초 후보순위', 'wait_rank', '후보 번호', 'register', '등록');
begin
  select * into b from kcue_private.sync_batches x where x.id = p_batch_id and x.source = 'xlsx';
  if b.id is null then raise exception 'batch not found'; end if;

  -- '최초후보순위' 바로 오른쪽 칸 = 후보 번호 (제목이 비어 있으면 col_N)
  v_wi   := kcue_private.col_idx(b.header, array['최초후보순위']);
  v_rank := case when v_wi is null then null
                 else coalesce(nullif(btrim(b.header ->> (v_wi + 1)), ''), 'col_' || (v_wi + 1)) end;

  drop table if exists _uc_n;
  create temp table _uc_n on commit drop as
  select r0.row_no, r0.o,
         '재학생|3' || lpad(coalesce(kcue_private.to_int(r0.o ->> '반'), 0)::text, 2, '0')
                    || lpad(coalesce(kcue_private.to_int(r0.o ->> '번호'), 0)::text, 2, '0')
                    || '|' || regexp_replace(btrim(coalesce(r0.o ->> '이름', '')), '\s+', '', 'g') as gkey,
         btrim(coalesce(r0.o ->> '대학명', ''))   as univ,
         btrim(coalesce(r0.o ->> '전형명(대)', '')) as tbig,
         btrim(coalesce(r0.o ->> '세부유형', ''))   as tdet,
         btrim(coalesce(r0.o ->> '모집단위', ''))   as dept
  from kcue_private.sync_rows r0
  where r0.batch_id = b.id and r0.o is not null
    and btrim(coalesce(r0.o ->> '이름', '')) <> '' and btrim(coalesce(r0.o ->> '대학명', '')) <> '';

  drop table if exists _uc_s;
  create temp table _uc_s on commit drop as
  select n.*,
         md5(concat_ws('|', n.gkey, n.univ, n.tbig, n.tdet, n.dept)) || ':' ||
         row_number() over (partition by n.gkey, n.univ, n.tbig, n.tdet, n.dept order by n.row_no) as sig
  from _uc_n n;

  for r in
    select a.app_key as ak, s.o
    from _uc_s s
    join kcue_private.applications a on a.year = b.year and a.susi_sig = s.sig
    order by s.row_no
  loop
    v_eff := kcue_private.effective_values(r.ak);
    select so.vals into v_old from kcue_private.sheet_observed so where so.app_key = r.ak and so.source = 'sheet_susi';

    class_no := r.o ->> '반'; student_no := r.o ->> '번호'; name := r.o ->> '이름';
    univ := r.o ->> '대학명'; dept := r.o ->> '모집단위';
    app_key := r.ak;
    new_vals := jsonb_strip_nulls(jsonb_build_object(
      'stage1',      nullif(btrim(coalesce(r.o ->> '1단계', '')), ''),
      'final',       nullif(btrim(coalesce(r.o ->> '최종단계', '')), ''),
      'fail_reason', nullif(btrim(coalesce(r.o ->> '불합격사유', '')), ''),
      'wait_type',   nullif(btrim(coalesce(r.o ->> '최초후보순위', '')), ''),
      'wait_rank',   nullif(btrim(coalesce(r.o ->> v_rank, '')), ''),
      'register',    nullif(btrim(coalesce(r.o ->> '등록여부', '')), '')
    ));

    v_arr := '[]'::jsonb;
    foreach f in array array['stage1', 'final', 'fail_reason', 'wait_type', 'wait_rank', 'register'] loop
      nv := new_vals ->> f;
      ov := v_old ->> f;
      ev := btrim(coalesce(v_eff #>> array[f, 'v'], ''));
      if nv is not null
         and nv is distinct from ov
         and ev <> '' and ev <> nv
         and (v_eff #>> array[f, 'src']) in ('student', 'staff')
         and ((v_eff #>> array[f, 'at'])::timestamptz) <= b.as_of then
        v_arr := v_arr || jsonb_build_array(jsonb_build_object(
          'field', f, 'label', v_labels ->> f, 'mine', ev, 'sheet', nv,
          'by', v_eff #>> array[f, 'by'], 'at', v_eff #>> array[f, 'at']));
      end if;
    end loop;

    if jsonb_array_length(v_arr) > 0 then
      fields := v_arr;
      return next;
    end if;
  end loop;
end;
$$;
revoke execute on function kcue_private.upload_conflicts(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. 충돌 목록 (미리보기 화면용)
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_sheet_upload_conflicts(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := kcue_private.require_staff();
  v_ok  boolean;
begin
  select true into v_ok from kcue_private.sync_batches b
  where b.id = p_batch_id and b.source = 'xlsx' and b.uploaded_by = v_uid;
  if v_ok is null then raise exception 'batch not found'; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'app_key', c.app_key, '반', c.class_no, '번호', c.student_no, '이름', c.name,
             '대학', c.univ, '모집단위', c.dept, 'fields', c.fields)
           order by nullif(regexp_replace(c.class_no, '\D', '', 'g'), '')::int nulls last,
                    nullif(regexp_replace(c.student_no, '\D', '', 'g'), '')::int nulls last, c.univ)
    from kcue_private.upload_conflicts(p_batch_id) c
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. 확정 (제외 목록 포함) — 이전 1인자 버전은 지우고 교체
-- ---------------------------------------------------------------------
drop function if exists public.kcue_staff_sheet_upload_commit(uuid);

create or replace function public.kcue_staff_sheet_upload_commit(p_batch_id uuid, p_exclude text[] default '{}')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := kcue_private.require_staff();
  b          record;
  v_prev     uuid;
  v_received integer;
  v_cur_asof timestamptz;
  v_hdr      text[];
  v_excl     integer := 0;
  c          record;
  v_keep     jsonb;
  fld        jsonb;
begin
  select * into b from kcue_private.sync_batches where id = p_batch_id and source = 'xlsx';
  if b.id is null or b.uploaded_by is distinct from v_uid then
    raise exception 'batch not found';
  end if;

  perform pg_advisory_xact_lock(hashtext('kcue_sync:' || b.sheet_name));

  select * into b from kcue_private.sync_batches where id = p_batch_id for update;
  if b.status <> 'staging' then raise exception 'batch is not open'; end if;

  select count(*) into v_received from kcue_private.sync_rows r where r.batch_id = b.id;
  if v_received <> b.expected_rows then
    raise exception 'row count mismatch: expected %, received %', b.expected_rows, v_received;
  end if;

  select coalesce(array_agg(btrim(x)), '{}') into v_hdr from jsonb_array_elements_text(b.header) x;
  if not (v_hdr @> array['반', '번호', '이름', '대학명', '1단계', '최종단계', '불합격사유', '최초후보순위', '등록여부']) then
    raise exception '필수 열(반/번호/이름/대학명/1단계/최종단계/불합격사유/최초후보순위/등록여부)이 없습니다';
  end if;

  select bb.as_of into v_cur_asof
  from kcue_private.sheet_current sc join kcue_private.sync_batches bb on bb.id = sc.batch_id
  where sc.sheet_name = b.sheet_name and bb.source = 'xlsx';
  if v_cur_asof is not null and b.as_of < v_cur_asof then
    raise exception '이미 반영된 파일보다 오래된 파일입니다';
  end if;

  -- 제외한 충돌 칸: 이미 읽은 값으로 먼저 기록 → 재계산이 '바뀐 값'으로 보지 않음
  if p_exclude is not null and coalesce(array_length(p_exclude, 1), 0) > 0 then
    for c in select * from kcue_private.upload_conflicts(b.id) u where u.app_key = any (p_exclude) loop
      v_keep := '{}'::jsonb;
      for fld in select * from jsonb_array_elements(c.fields) loop
        v_keep := v_keep || jsonb_build_object(fld ->> 'field', fld ->> 'sheet');
      end loop;
      insert into kcue_private.sheet_observed (app_key, source, vals, observed_at)
      values (c.app_key, 'sheet_susi', v_keep, now())
      on conflict (app_key, source) do update
        set vals = kcue_private.sheet_observed.vals || excluded.vals, observed_at = now();
      v_excl := v_excl + 1;
    end loop;
  end if;

  select sc.batch_id into v_prev from kcue_private.sheet_current sc where sc.sheet_name = b.sheet_name for update;
  if v_prev is not null then
    update kcue_private.sync_batches set status = 'superseded' where id = v_prev;
  end if;
  update kcue_private.sync_batches set status = 'committed', committed_at = now() where id = b.id;

  insert into kcue_private.sheet_current (sheet_name, batch_id, committed_at)
  values (b.sheet_name, b.id, now())
  on conflict (sheet_name) do update set batch_id = excluded.batch_id, committed_at = excluded.committed_at;

  delete from kcue_private.sync_batches x
  where x.sheet_name = b.sheet_name and x.id <> b.id and (v_prev is null or x.id <> v_prev)
    and (x.status <> 'staging' or x.created_at < now() - interval '1 hour');

  insert into kcue_private.audit_log (actor, action, sheet_name, detail)
  values (v_uid, 'xlsx_upload_commit', b.sheet_name,
          jsonb_build_object('batch', b.id, 'rows', v_received, 'file', b.file_name, 'as_of', b.as_of,
                             'excluded_apps', v_excl));

  return jsonb_build_object('sheet', b.sheet_name, 'rows', v_received, 'year', b.year, 'excluded', v_excl);
end;
$$;

revoke execute on function public.kcue_staff_sheet_upload_conflicts(uuid)       from public, anon, authenticated;
revoke execute on function public.kcue_staff_sheet_upload_commit(uuid, text[])  from public, anon, authenticated;
grant  execute on function public.kcue_staff_sheet_upload_conflicts(uuid)       to authenticated;
grant  execute on function public.kcue_staff_sheet_upload_commit(uuid, text[])  to authenticated;

commit;
