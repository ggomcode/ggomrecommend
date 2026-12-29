-- =====================================================================
-- KCUE 대입통계 · 후보 번호 이력 합치기 (xlsx 업로드)
-- ---------------------------------------------------------------------
-- 문제: 학생이 앱에 후보 번호 422 를 넣었는데, 그전에 담임이 대교협에 468 을 넣어 둔 파일을 올리면
--       파일 값 468 이 앱 값 422 를 그대로 덮었음
-- 해결: 업로드에서 후보 번호가 바뀌면 덮지 않고, 앱의 지금 값과 파일 값의 숫자를 모두 모아
--       큰 수부터 '→' 로 이어 저장  예) 앱 422 + 파일 468 → '468→422'
--       그 상태에서 443 이 들어오면 → '468→443→422'
--       · 파일 값이 이미 이력에 있으면(예: 파일도 422) 바꾸지 않음
--       · 앱 값이나 파일 값에 숫자가 없으면 지금처럼 파일 값 그대로
--       · 20자를 넘으면 가장 큰 수(처음 번호)와 최근 번호를 남기고 중간 번호부터 뺌
--       · 미리보기에서 체크를 풀면('앱 값 유지') 합치지 않고 앱 값 그대로
--       · [직전 업로드로 되돌리기] 하면 합친 기록도 함께 취소됨
--       · 학생·교사가 화면에서 직접 고친 번호는 지금처럼 그대로 저장 (합치지 않음)
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (전체 실행, 재실행 안전)
-- 선행: 17·19단계
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. 번호 합치기: 두 값의 숫자를 모두 모아 큰 수부터 '→' 로 (20자 이내)
-- ---------------------------------------------------------------------
create or replace function kcue_private.rank_merge(p_cur text, p_new text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v_nums int[];
  v_out  text;
begin
  if p_new is null or btrim(p_new) = '' then return p_new; end if;
  if coalesce(p_cur, '') !~ '[0-9]' or p_new !~ '[0-9]' then return p_new; end if;
  select array_agg(n order by n desc) into v_nums
  from (select distinct m[1]::int as n
        from regexp_matches(coalesce(p_cur, '') || ' ' || p_new, '[0-9]{1,6}', 'g') m) x;
  v_out := array_to_string(v_nums, '→');
  while char_length(v_out) > 20 and array_length(v_nums, 1) > 2 loop
    v_nums := v_nums[1:1] || v_nums[3:];          -- 처음 번호는 남기고 그다음(오래된) 번호부터 뺌
    v_out  := array_to_string(v_nums, '→');
  end loop;
  return v_out;
end;
$$;
revoke execute on function kcue_private.rank_merge(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. 이번 업로드에서 합칠 후보 번호 (앱 입력이 없는 지원 포함)
--    file_rank : 파일 값 / cur_rank : 지금 값 / merged : 저장할 값 / cur_at : 지금 값의 입력 시각
--    (merged = file_rank 인 것, 즉 보통 규칙대로 파일 값을 쓰는 것은 빠짐)
-- ---------------------------------------------------------------------
create or replace function kcue_private.upload_rank_merges(p_batch_id uuid)
returns table (
  app_key text, class_no text, student_no text, name text, univ text, dept text,
  file_rank text, cur_rank text, merged text, cur_at timestamptz, cur_src text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  b      record;
  v_wi   integer;
  v_rank text;
  r      record;
  v_eff  jsonb;
  v_old  jsonb;
  nv     text;
  cv     text;
  mv     text;
begin
  select * into b from kcue_private.sync_batches x where x.id = p_batch_id and x.source = 'xlsx';
  if b.id is null then raise exception 'batch not found'; end if;

  v_wi   := kcue_private.col_idx(b.header, array['최초후보순위']);
  if v_wi is null then return; end if;
  v_rank := coalesce(nullif(btrim(b.header ->> (v_wi + 1)), ''), 'col_' || (v_wi + 1));

  drop table if exists _rm_n;
  create temp table _rm_n on commit drop as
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
    and btrim(coalesce(r0.o ->> '이름', '')) <> '' and btrim(coalesce(r0.o ->> '대학명', '')) <> ''
    and btrim(coalesce(r0.o ->> v_rank, '')) ~ '[0-9]';

  drop table if exists _rm_s;
  create temp table _rm_s on commit drop as
  select n.*,
         md5(concat_ws('|', n.gkey, n.univ, n.tbig, n.tdet, n.dept)) || ':' ||
         row_number() over (partition by n.gkey, n.univ, n.tbig, n.tdet, n.dept order by n.row_no) as sig
  from _rm_n n;

  for r in
    select a.app_key as ak, s.o
    from _rm_s s
    join kcue_private.applications a on a.year = b.year and a.susi_sig = s.sig
    order by s.row_no
  loop
    nv := btrim(r.o ->> v_rank);
    select so.vals into v_old from kcue_private.sheet_observed so where so.app_key = r.ak and so.source = 'sheet_susi';
    if nv is not distinct from (v_old ->> 'wait_rank') then continue; end if;   -- 파일에서 안 바뀜

    v_eff := kcue_private.effective_values(r.ak);
    cv := coalesce(v_eff #>> '{wait_rank,v}', '');
    mv := kcue_private.rank_merge(cv, nv);
    if mv is not distinct from nv then continue; end if;                       -- 보통 규칙(파일 값 그대로)

    app_key := r.ak; class_no := r.o ->> '반'; student_no := r.o ->> '번호'; name := r.o ->> '이름';
    univ := r.o ->> '대학명'; dept := r.o ->> '모집단위';
    file_rank := nv; cur_rank := cv; merged := mv;
    cur_at := (v_eff #>> '{wait_rank,at}')::timestamptz;
    cur_src := v_eff #>> '{wait_rank,src}';
    return next;
  end loop;
end;
$$;
revoke execute on function kcue_private.upload_rank_merges(uuid) from public, anon, authenticated;

-- 미리보기 화면용 목록
create or replace function public.kcue_staff_sheet_upload_rank_merges(p_batch_id uuid)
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
             'app_key', m.app_key, '반', m.class_no, '번호', m.student_no, '이름', m.name,
             '대학', m.univ, '모집단위', m.dept, 'file', m.file_rank, 'cur', m.cur_rank, 'merged', m.merged)
           order by nullif(regexp_replace(m.class_no, '\D', '', 'g'), '')::int nulls last,
                    nullif(regexp_replace(m.student_no, '\D', '', 'g'), '')::int nulls last, m.univ)
    from kcue_private.upload_rank_merges(p_batch_id) m
    where m.merged is distinct from m.cur_rank
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.kcue_staff_sheet_upload_rank_merges(uuid) from public, anon, authenticated;
grant  execute on function public.kcue_staff_sheet_upload_rank_merges(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. 시트 기록 시각: 합친 번호 기록('_rank_merge')은 파일 기준 시각으로 당기지 않음
--    (파일 기준 시각 뒤에 앱에서 넣은 번호보다 나중으로 기록해야 합친 값이 보임)
-- ---------------------------------------------------------------------
create or replace function kcue_private.sheet_entry_asof()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_asof  timestamptz;
  v_batch uuid;
begin
  if new.source = 'sheet_susi' then
    select b.as_of, b.id into v_asof, v_batch
    from kcue_private.applications a
    join kcue_private.sheet_current sc on sc.sheet_name = kcue_private.apps_sheet_name(a.year, 'susi')
    join kcue_private.sync_batches b on b.id = sc.batch_id
    where a.app_key = new.app_key;
    new.batch_id := coalesce(new.batch_id, v_batch);
    if v_asof is not null and v_asof < new.at and not (new.vals ? '_rank_merge') then
      new.at := v_asof;
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. 미리보기 충돌 목록: 후보 번호는 파일 값 대신 합친 값으로 보여 줌
--    (19단계 함수와 같고, 후보 번호 부분만 다름. 필드에 'merged' 를 더함)
-- ---------------------------------------------------------------------
create or replace function kcue_private.upload_conflicts(p_batch_id uuid)
returns table (
  app_key text, class_no text, student_no text, name text, univ text, dept text,
  fields jsonb, new_vals jsonb, kind text, mine text, sheet text, by_label text, at timestamptz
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
  v_base   record;
  v_eff    jsonb;
  v_cur    jsonb;
  v_after  jsonb;
  v_file   jsonb;
  v_chg    jsonb;
  v_old    jsonb;
  v_arr    jsonb;
  v_owned  boolean;
  v_screen boolean;
  v_rmerge text;
  f        text;
  nv       text;
  ov       text;
  cv       text;
  s_cur    text;
  s_after  text;
  s_file   text;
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
    -- 앱(학생·교사 화면) 입력이 없는 지원은 대상 아님
    select e.at, e.actor_label into v_base
    from kcue_private.result_entries e
    where e.app_key = r.ak and e.source in ('student', 'staff')
    order by e.at desc, e.id desc limit 1;
    if v_base.at is null then continue; end if;

    v_eff := kcue_private.effective_values(r.ak);
    v_cur := kcue_private.eff_plain(v_eff);
    select so.vals into v_old from kcue_private.sheet_observed so where so.app_key = r.ak and so.source = 'sheet_susi';

    v_file := jsonb_strip_nulls(jsonb_build_object(
      'stage1',      nullif(btrim(coalesce(r.o ->> '1단계', '')), ''),
      'final',       nullif(btrim(coalesce(r.o ->> '최종단계', '')), ''),
      'fail_reason', nullif(btrim(coalesce(r.o ->> '불합격사유', '')), ''),
      'wait_type',   nullif(btrim(coalesce(r.o ->> '최초후보순위', '')), ''),
      'wait_rank',   nullif(btrim(coalesce(r.o ->> v_rank, '')), ''),
      'register',    nullif(btrim(coalesce(r.o ->> '등록여부', '')), '')
    ));

    -- 후보 번호 합치기 대상인지 (upload_rank_merges 와 같은 규칙)
    v_rmerge := null;
    nv := v_file ->> 'wait_rank';
    if nv is not null and nv is distinct from (v_old ->> 'wait_rank') then
      v_rmerge := kcue_private.rank_merge(v_cur ->> 'wait_rank', nv);
      if v_rmerge is not distinct from nv then v_rmerge := null; end if;
    end if;

    -- 이번 파일에서 바뀐(비어 있지 않은) 칸 → 앱 입력이 파일 기준 시각 이전이면 파일 값이 이김
    v_after := v_cur;
    v_chg   := '{}'::jsonb;
    v_arr   := '[]'::jsonb;
    v_owned := false;
    if v_base.at <= b.as_of then
      foreach f in array array['stage1', 'final', 'fail_reason', 'wait_type', 'wait_rank', 'register'] loop
        if f = 'wait_rank' and v_rmerge is not null then continue; end if;   -- 아래에서 따로
        nv := v_file ->> f;
        ov := v_old ->> f;
        cv := v_cur ->> f;
        if nv is not null and nv is distinct from ov then
          v_chg   := v_chg || jsonb_build_object(f, nv);
          v_after := v_after || jsonb_build_object(f, nv);
          if coalesce(v_eff #>> array[f, 'src'], 'student') in ('student', 'staff') then v_owned := true; end if;
          if nv <> cv then
            v_arr := v_arr || jsonb_build_array(jsonb_build_object(
              'field', f, 'label', v_labels ->> f, 'mine', cv, 'sheet', nv,
              'by', coalesce(v_eff #>> array[f, 'by'], v_base.actor_label),
              'at', coalesce(v_eff #>> array[f, 'at'], v_base.at::text)));
          end if;
        end if;
      end loop;
    end if;

    -- 후보 번호 합치기: 파일 기준 시각과 관계없이 합친 값이 남음
    if v_rmerge is not null and v_rmerge <> (v_cur ->> 'wait_rank') then
      v_after := v_after || jsonb_build_object('wait_rank', v_rmerge);
      if coalesce(v_eff #>> '{wait_rank,src}', 'student') in ('student', 'staff') then v_owned := true; end if;
      v_arr := v_arr || jsonb_build_array(jsonb_build_object(
        'field', 'wait_rank', 'label', v_labels ->> 'wait_rank', 'mine', v_cur ->> 'wait_rank',
        'sheet', v_file ->> 'wait_rank', 'merged', v_rmerge,
        'by', coalesce(v_eff #>> '{wait_rank,by}', v_base.actor_label),
        'at', coalesce(v_eff #>> '{wait_rank,at}', v_base.at::text)));
    end if;

    s_cur   := kcue_private.result_shown(v_cur);
    s_after := kcue_private.result_shown(v_after);
    s_file  := kcue_private.result_shown(v_file);

    class_no := r.o ->> '반'; student_no := r.o ->> '번호'; name := r.o ->> '이름';
    univ := r.o ->> '대학명'; dept := r.o ->> '모집단위';
    app_key := r.ak; by_label := v_base.actor_label; at := v_base.at;
    mine  := kcue_private.result_shown_label(s_cur);
    sheet := kcue_private.result_shown_label(s_file);

    if s_after <> s_cur or (v_rmerge is not null and v_owned and jsonb_array_length(v_arr) > 0) then
      if v_owned and jsonb_array_length(v_arr) > 0 then
        kind := 'overwrite'; fields := v_arr; new_vals := v_chg;
        return next;
      end if;
      -- (앱 값이 아니라 이전 파일 값을 이번 파일이 고치는 경우는 충돌이 아님)
    elsif s_cur <> s_file then
      -- 지금 결과가 앱 입력에서 온 것일 때만 (앱에서 지운 경우 포함)
      select exists (select 1 from jsonb_each(v_eff) e where e.value ->> 'src' in ('student', 'staff'))
             or s_cur like 'pending|%'
        into v_screen;
      if v_screen then
        kind := 'kept'; fields := '[]'::jsonb; new_vals := '{}'::jsonb;
        return next;
      end if;
    end if;
  end loop;
end;
$$;
revoke execute on function kcue_private.upload_conflicts(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. 확정: 19단계 확정 함수 + 후보 번호 합치기
-- ---------------------------------------------------------------------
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
  v_merged   integer := 0;
  c          record;
  m          record;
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

  -- 후보 번호 합치기 대상 (시트를 바꾸기 전에 지금 값 기준으로 계산)
  drop table if exists _cm_rank;
  create temp table _cm_rank on commit drop as
  select * from kcue_private.upload_rank_merges(b.id);

  -- '기존 값 유지' 지원: 이번 파일이 바꾸는 칸을 '이미 읽은 값'으로 먼저 기록 → 재계산이 바뀐 값으로 보지 않음
  if p_exclude is not null and coalesce(array_length(p_exclude, 1), 0) > 0 then
    for c in select * from kcue_private.upload_conflicts(b.id) u
             where u.kind = 'overwrite' and u.app_key = any (p_exclude) loop
      insert into kcue_private.sheet_observed (app_key, source, vals, observed_at)
      values (c.app_key, 'sheet_susi', c.new_vals, now())
      on conflict (app_key, source) do update
        set vals = kcue_private.sheet_observed.vals || excluded.vals, observed_at = now();
      v_excl := v_excl + 1;
    end loop;
  end if;

  -- 합칠 후보 번호: 파일 값은 '이미 읽은 값'으로 (재계산이 파일 값으로 덮지 않게)
  for m in select * from _cm_rank loop
    insert into kcue_private.sheet_observed (app_key, source, vals, observed_at)
    values (m.app_key, 'sheet_susi', jsonb_build_object('wait_rank', m.file_rank), now())
    on conflict (app_key, source) do update
      set vals = kcue_private.sheet_observed.vals || excluded.vals, observed_at = now();
  end loop;

  select sc.batch_id into v_prev from kcue_private.sheet_current sc where sc.sheet_name = b.sheet_name for update;
  if v_prev is not null then
    update kcue_private.sync_batches set status = 'superseded' where id = v_prev;
  end if;
  update kcue_private.sync_batches set status = 'committed', committed_at = now() where id = b.id;

  insert into kcue_private.sheet_current (sheet_name, batch_id, committed_at)
  values (b.sheet_name, b.id, now())
  on conflict (sheet_name) do update set batch_id = excluded.batch_id, committed_at = excluded.committed_at;

  -- 합친 후보 번호 기록 ('앱 값 유지'를 고른 지원은 빼고). 되돌리기로 함께 취소되도록 이번 배치로 표시
  for m in select * from _cm_rank x
           where x.merged is distinct from x.cur_rank
             and not (x.app_key = any (coalesce(p_exclude, '{}'::text[]))) loop
    insert into kcue_private.result_entries (app_key, source, actor_label, vals, at, batch_id)
    values (m.app_key, 'sheet_susi', '담임(대교협 입력)',
            jsonb_build_object('wait_rank', m.merged, '_rank_merge', true),
            -- 파일 기준 시각·지금 값 시각보다 조금 뒤 → 재계산이 남기는 파일 기록(파일 기준 시각)보다 나중
            greatest(coalesce(b.as_of, now()), coalesce(m.cur_at, b.as_of, now())) + interval '1 millisecond',
            b.id);
    v_merged := v_merged + 1;
  end loop;

  delete from kcue_private.sync_batches x
  where x.sheet_name = b.sheet_name and x.id <> b.id and (v_prev is null or x.id <> v_prev)
    and (x.status <> 'staging' or x.created_at < now() - interval '1 hour');

  insert into kcue_private.audit_log (actor, action, sheet_name, detail)
  values (v_uid, 'xlsx_upload_commit', b.sheet_name,
          jsonb_build_object('batch', b.id, 'rows', v_received, 'file', b.file_name, 'as_of', b.as_of,
                             'excluded_apps', v_excl, 'rank_merged', v_merged));

  return jsonb_build_object('sheet', b.sheet_name, 'rows', v_received, 'year', b.year,
                            'excluded', v_excl, 'rank_merged', v_merged);
end;
$$;

revoke execute on function public.kcue_staff_sheet_upload_commit(uuid, text[])  from public, anon, authenticated;
grant  execute on function public.kcue_staff_sheet_upload_commit(uuid, text[])  to authenticated;

commit;
