-- =====================================================================
-- 14단계: 학생 본인 확인 강화 (합불 입력 · Secret 링크 / 앱 내 합불 입력 화면)
--
--  기존: 학번 + 휴대전화 번호 → 세션  (연락처를 아는 사람은 누구나 로그인 가능)
--  변경:
--   · 처음(또는 관리자가 초기화한 뒤) : 학번 + 휴대전화 → 지원 대학 퀴즈 → 점 패턴(3x3) 설정
--       - 퀴즈는 보통 2문제, 연락처를 24시간 안에 한 번이라도 틀렸으면 3문제
--       - 지원 대학이 그보다 적으면 그 수만큼, 지원이 0건이면 퀴즈 없이 패턴 설정
--       - 퀴즈 보기 글자 = 전송 자료 J열 '평가단위명'(eval_unit),
--         비어 있으면 '2027수시' 시트 M열 '모집단위'(dept), 그것도 없으면 label_dept
--   · 그 뒤 : 학번 + 휴대전화 번호 + 패턴 (셋 모두 맞아야 로그인. 퀴즈는 처음 한 번만)
--   · 브라우저마다 기기 키를 따로 발급. 브라우저 종류(카카오톡·크롬·사파리 …)마다 1개만, 전체 2개까지.
--     이미 등록된 종류나 3번째 브라우저는 패턴이 맞아도 거절하고, 기존 브라우저의 로그인은 유지.
--     관리자가 기존 브라우저를 삭제하면 새로 등록 가능
--   · 패턴·기기는 학년도(apps:year)별로 구분: 학년도가 바뀌면 지난 학년도 것은 자동 폐기
--     (학번은 해마다 다른 학생이 쓰므로 이월되면 안 됨)
--   · 처음 실행하면 연락처로 로그인해 있던 세션(패턴 없는 학생)은 끊기고, 모든 학생이 패턴을 새로 정해야 함
--
--  실행: ggomrecommend, pogokrecommend 두 곳 모두 (한 번에 전체 실행)
--  선행: 2단계(phase2) 이상, kcue_private.require_staff() 가 있어야 함
--  ※ 이전 버전의 14단계를 이미 실행한 DB 에서 다시 실행해도 안전함
--     (테이블·패턴·기기·패턴으로 로그인한 세션은 유지되고 함수만 교체됨 → 학생 사용 중에 실행해도 됨)
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. 테이블
-- ---------------------------------------------------------------------
alter table kcue_private.login_attempts add column if not exists kind text not null default 'phone';  -- phone / quiz / pattern
alter table kcue_private.login_attempts add column if not exists ip   text;
create index if not exists idx_kcue_login_attempts_ip on kcue_private.login_attempts (ip, at desc);

-- 학생이 정한 패턴 (해시만 저장)
create table if not exists kcue_private.student_auth (
  student_code text primary key,
  pattern_hash text not null,
  set_at       timestamptz not null default now(),
  year         text                       -- 설정한 학년도(apps:year)
);

-- 브라우저(기기) 키: 해시만 저장. 학생당 2개까지
create table if not exists kcue_private.student_devices (
  device_hash  text primary key,
  student_code text not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  user_agent   text,
  year         text,
  ua_kind      text                       -- 브라우저 종류(카카오톡/크롬/사파리 …). 종류마다 1개만 등록 가능
);
create index if not exists idx_kcue_student_devices_code on kcue_private.student_devices (student_code);

-- 이전 버전 14단계로 이미 만들어진 테이블에 학년도 열 추가 + 기존 행은 지금 학년도 것으로 표시
alter table kcue_private.student_auth    add column if not exists year text;
alter table kcue_private.student_devices add column if not exists year text;
alter table kcue_private.student_devices add column if not exists ua_kind text;
update kcue_private.student_auth   set year = (select value from kcue_private.settings where key = 'apps:year') where year is null;
update kcue_private.student_devices set year = (select value from kcue_private.settings where key = 'apps:year') where year is null;

-- 본인 확인 퀴즈 (연락처 확인을 통과한 뒤 만들어짐 → 이 행이 있으면 연락처 확인 완료)
create table if not exists kcue_private.student_quiz (
  id           uuid primary key default gen_random_uuid(),
  student_code text not null,
  answers      jsonb not null,            -- 정답 배열 (질문 순서대로)
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null
);
alter table kcue_private.student_quiz add column if not exists verified boolean not null default false;  -- 정답을 모두 맞혔는지 (맞혀야 패턴 설정으로 넘어감)
create index if not exists idx_kcue_student_quiz_code on kcue_private.student_quiz (student_code);

alter table kcue_private.student_auth    enable row level security;
alter table kcue_private.student_devices enable row level security;
alter table kcue_private.student_quiz    enable row level security;
revoke all on kcue_private.student_auth, kcue_private.student_devices, kcue_private.student_quiz from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. 내부 도우미
-- ---------------------------------------------------------------------
create or replace function kcue_private.client_ip()
returns text language plpgsql stable set search_path = '' as $$
begin
  return nullif(btrim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1)), '');
exception when others then
  return null;
end;
$$;

create or replace function kcue_private.log_attempt(p_code text, p_ok boolean, p_kind text)
returns void language sql set search_path = '' as $$
  insert into kcue_private.login_attempts (student_code, ok, kind, ip)
  values (p_code, p_ok, p_kind, kcue_private.client_ip());
$$;

-- 같은 학번 실패 횟수 (kind, 최근 p_minutes 분)
create or replace function kcue_private.recent_fails(p_code text, p_kind text, p_minutes integer)
returns integer language sql stable set search_path = '' as $$
  select count(*)::integer from kcue_private.login_attempts
  where student_code = p_code and kind = p_kind and not ok
    and at > now() - make_interval(mins => p_minutes);
$$;

-- 같은 접속지(IP)에서 여러 학번을 바꿔 가며 틀리는 경우 차단 (15분 40회)
create or replace function kcue_private.ip_locked()
returns boolean language plpgsql stable set search_path = '' as $$
declare
  v_ip text := kcue_private.client_ip();
begin
  if v_ip is null then return false; end if;
  return (select count(*) from kcue_private.login_attempts
          where ip = v_ip and not ok and at > now() - interval '15 minutes') >= 40;
end;
$$;

create or replace function kcue_private.valid_pattern(p text)
returns boolean language sql immutable set search_path = '' as $$
  select p is not null
     and p ~ '^[1-9]{4,9}$'
     and (select count(distinct c) from regexp_split_to_table(p, '') c) = char_length(p);
$$;

-- 지금 요청의 접속 환경(user-agent)
create or replace function kcue_private.client_ua()
returns text language plpgsql stable set search_path = '' as $$
begin
  return left(current_setting('request.headers', true)::json ->> 'user-agent', 200);
exception when others then
  return null;
end;
$$;

-- 접속 환경 → 브라우저 종류 (앞에서부터 먼저 맞는 것)
create or replace function kcue_private.ua_kind(p_ua text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_ua is null or btrim(p_ua) = ''                    then '기타'
    when p_ua ~* 'KAKAOTALK'                                 then '카카오톡'
    when p_ua ~* 'NAVER\(|NAVER/|NaverApp'                   then '네이버앱'
    when p_ua ~* 'Instagram|FBAN|FBAV|FB_IAB|Line/|DaumApps' then '기타 앱'
    when p_ua ~* 'SamsungBrowser'                            then '삼성인터넷'
    when p_ua ~* 'Whale/'                                    then '웨일'
    when p_ua ~* 'EdgA|EdgiOS|Edg/'                          then '엣지'
    when p_ua ~* 'CriOS|Chrome/'                             then '크롬'
    when p_ua ~* 'FxiOS|Firefox'                             then '파이어폭스'
    when p_ua ~* 'Safari/'                                   then '사파리'
    else '기타'
  end;
$$;

-- 현재 학년도
create or replace function kcue_private.cur_year()
returns text language sql stable set search_path = '' as $$
  select value from kcue_private.settings where key = 'apps:year';
$$;

-- 지난 학년도 패턴·기기 폐기 (학번이 해마다 다른 학생에게 재사용되므로 필수)
create or replace function kcue_private.purge_stale_auth()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v text := kcue_private.cur_year();
begin
  if v is null then return; end if;
  delete from kcue_private.student_auth    where year is distinct from v;
  delete from kcue_private.student_devices where year is distinct from v;
end;
$$;

-- 세션 발급 (학번의 name_hash 는 재학생 원장에서)
create or replace function kcue_private.start_student_session(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_name_hash text;
  v_token     text := encode(extensions.gen_random_bytes(32), 'hex');
  v_exp       timestamptz := now() + interval '12 hours';
begin
  select nullif(es.name_hash, '') into v_name_hash
  from public.enrolled_students es
  where es.student_code = p_code and es.is_enrolled = true and es.status = 'approved'
  limit 1;

  delete from kcue_private.student_sessions where expires_at < now();
  delete from kcue_private.login_attempts where at < now() - interval '7 days';
  delete from kcue_private.student_quiz where expires_at < now();

  insert into kcue_private.student_sessions (token_hash, student_code, name_hash, expires_at)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_code, v_name_hash, v_exp);

  return jsonb_build_object('token', v_token, 'expires_at', v_exp, 'student_code', p_code);
end;
$$;

-- 기기 등록/갱신 (학생당 2개 유지. 새 브라우저 거절은 패턴 로그인 쪽에서 먼저 처리)
create or replace function kcue_private.touch_device(p_code text, p_device text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_hash text := encode(extensions.digest(p_device, 'sha256'), 'hex');
  v_ua   text;
begin
  begin
    v_ua := left(current_setting('request.headers', true)::json ->> 'user-agent', 200);
  exception when others then
    v_ua := null;
  end;

  update kcue_private.student_devices set last_used_at = now()
  where device_hash = v_hash and student_code = p_code;
  if found then return; end if;

  insert into kcue_private.student_devices (device_hash, student_code, user_agent, year, ua_kind)
  values (v_hash, p_code, v_ua, kcue_private.cur_year(), kcue_private.ua_kind(v_ua))
  on conflict (device_hash) do update
    set student_code = excluded.student_code, last_used_at = now(),
        user_agent = excluded.user_agent, year = excluded.year, ua_kind = excluded.ua_kind;

  delete from kcue_private.student_devices d
  where d.student_code = p_code
    and d.device_hash in (
      select device_hash from kcue_private.student_devices
      where student_code = p_code
      order by last_used_at desc offset 2
    );
end;
$$;

-- 이전 버전으로 등록된 기기에 브라우저 종류 채우기
update kcue_private.student_devices set ua_kind = kcue_private.ua_kind(user_agent) where ua_kind is null;

-- ---------------------------------------------------------------------
-- 3. 기존 연락처 로그인은 없앰 + 연락처로 로그인한 세션만 종료
--    (패턴을 아직 안 정한 학생의 세션 = 예전 연락처 로그인. 패턴으로 로그인한 세션은 그대로 둠)
-- ---------------------------------------------------------------------
drop function if exists public.kcue_student_login(text, text);
delete from kcue_private.student_sessions s
where not exists (select 1 from kcue_private.student_auth a where a.student_code = s.student_code);

-- ---------------------------------------------------------------------
-- 4. 학생용 RPC
-- ---------------------------------------------------------------------

-- 4-1. 이 학번이 지금 어떤 단계인지: enroll(처음/초기화됨) · pattern(등록된 기기) · new_device(패턴은 있고 이 브라우저는 처음)
create or replace function public.kcue_student_auth_state(p_student_code text, p_device text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code text := btrim(coalesce(p_student_code, ''));
begin
  perform kcue_private.purge_stale_auth();
  if v_code !~ '^[0-9]{5}$' then
    return jsonb_build_object('error', 'invalid', 'message', '학번은 5자리 숫자입니다');
  end if;
  if not exists (select 1 from kcue_private.student_auth where student_code = v_code) then
    return jsonb_build_object('state', 'enroll');
  end if;
  if p_device ~ '^[0-9a-f]{64}$' and exists (
       select 1 from kcue_private.student_devices
       where student_code = v_code and device_hash = encode(extensions.digest(p_device, 'sha256'), 'hex')) then
    return jsonb_build_object('state', 'pattern');
  end if;
  return jsonb_build_object('state', 'new_device');
end;
$$;

-- 4-2. 처음 설정 1단계: 연락처 확인 → 퀴즈 출제
create or replace function public.kcue_student_enroll_begin(p_student_code text, p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code    text := btrim(coalesce(p_student_code, ''));
  v_phone   text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_year    text;
  v_row     jsonb;
  v_hash    text;
  v_want    integer;
  v_quiz    jsonb := '[]'::jsonb;   -- 화면용 (정답 없음)
  v_ans     jsonb := '[]'::jsonb;   -- 정답
  v_id      uuid;
  r         record;
  v_correct text;
  v_dis     text[];
  v_opts    jsonb;
  v_need    integer;
begin
  perform kcue_private.purge_stale_auth();
  if v_code !~ '^[0-9]{5}$' then
    return jsonb_build_object('error', 'invalid', 'message', '학번 또는 전화번호가 올바르지 않습니다');
  end if;
  if char_length(v_phone) = 10 and v_phone like '10%' then v_phone := '0' || v_phone; end if;

  perform pg_advisory_xact_lock(hashtext('kcue_login:' || v_code));

  if kcue_private.ip_locked() or kcue_private.recent_fails(v_code, 'phone', 15) >= 5 then
    return jsonb_build_object('error', 'locked', 'message', '확인 실패가 많아 15분 동안 잠겼습니다');
  end if;

  if exists (select 1 from kcue_private.student_auth where student_code = v_code) then
    return jsonb_build_object('error', 'already',
      'message', '이미 패턴이 설정된 학번입니다. 패턴으로 들어가세요. 패턴을 잊었다면 담임 선생님께 초기화를 요청하세요');
  end if;

  select to_jsonb(es) into v_row
  from public.enrolled_students es
  where es.student_code = v_code and es.is_enrolled = true and es.status = 'approved'
  limit 1;

  v_hash := encode(extensions.digest(v_phone, 'sha256'), 'hex');

  -- 전체 번호의 해시만 인정 (끝 4자리 일치 같은 약한 방식은 쓰지 않음)
  if v_row is null or char_length(v_phone) < 10
     or not (coalesce(v_row ->> 'student_phone_hash', '') = v_hash or coalesce(v_row ->> 'phone_hash', '') = v_hash) then
    perform kcue_private.log_attempt(v_code, false, 'phone');
    return jsonb_build_object('error', 'invalid', 'message', '학번 또는 전화번호가 올바르지 않습니다');
  end if;

  -- 연락처를 24시간 안에 한 번이라도 틀렸다면 3문제, 아니면 2문제
  v_want := case when kcue_private.recent_fails(v_code, 'phone', 24 * 60) > 0 then 3 else 2 end;
  perform kcue_private.log_attempt(v_code, true, 'phone');

  v_year := kcue_private.cur_year();

  -- 지원 대학 중 무작위로 (대학당 1문제)
  --  보기 글자 = 전송 자료 J열 '평가단위명' 원문(applications.eval_unit).
  --  비어 있으면 '2027수시' 시트 M열 '모집단위'(applications.dept), 그것도 없으면 label_dept
  --  지원 목록·오답 후보 모두 현재 학년도(apps:year) 자료만 사용
  for r in
    select x.univ_name, x.depts
    from (
      select a.univ_name,
             bool_and(a.is_college) as is_col,   -- 전문대 여부 (4년제를 먼저 출제하려고)
             array_agg(distinct coalesce(nullif(btrim(a.eval_unit), ''), nullif(btrim(a.dept), ''), nullif(btrim(a.label_dept), '')))
               filter (where coalesce(nullif(btrim(a.eval_unit), ''), nullif(btrim(a.dept), ''), nullif(btrim(a.label_dept), '')) is not null) as depts
      from kcue_private.applications a
      where a.year = v_year and a.student_code = v_code and a.student_type = '재학생'
      group by a.univ_name
    ) x
    where x.depts is not null
    order by x.is_col, random()   -- 4년제 우선(false 가 먼저), 4년제가 모자랄 때만 전문대로 채움
    limit v_want
  loop
    v_correct := r.depts[1 + floor(random() * array_length(r.depts, 1))::integer];

    -- 오답: 같은 대학에 다른 학생들이 낸 항목 (내가 지원한 것 제외)
    select coalesce(array_agg(z.d), '{}') into v_dis
    from (
      select q.d
      from (
        select distinct coalesce(nullif(btrim(a.eval_unit), ''), nullif(btrim(a.dept), ''), nullif(btrim(a.label_dept), '')) d
        from kcue_private.applications a
        where a.year = v_year and a.univ_name = r.univ_name and a.student_code <> v_code
      ) q
      where q.d is not null and q.d <> all (r.depts)
      order by random()
      limit 3
    ) z;

    -- 모자라면 다른 대학에 낸 항목으로 채움
    v_need := 3 - coalesce(array_length(v_dis, 1), 0);
    if v_need > 0 then
      v_dis := v_dis || coalesce((
        select array_agg(z.d) from (
          select q.d
          from (
            select distinct coalesce(nullif(btrim(a.eval_unit), ''), nullif(btrim(a.dept), ''), nullif(btrim(a.label_dept), '')) d
            from kcue_private.applications a
            where a.year = v_year and a.univ_name <> r.univ_name
          ) q
          where q.d is not null and q.d <> all (r.depts) and q.d <> all (v_dis)
          order by random()
          limit v_need
        ) z
      ), '{}');
    end if;

    if coalesce(array_length(v_dis, 1), 0) < 1 then
      continue;   -- 고를 보기가 없으면 이 문제는 건너뜀
    end if;

    select jsonb_agg(o order by random()) into v_opts
    from unnest(array[v_correct] || v_dis) as o;

    v_quiz := v_quiz || jsonb_build_array(jsonb_build_object('univ', r.univ_name, 'options', v_opts));
    v_ans  := v_ans  || to_jsonb(v_correct);
  end loop;

  delete from kcue_private.student_quiz where student_code = v_code;
  insert into kcue_private.student_quiz (student_code, answers, expires_at, verified)
  values (v_code, v_ans, now() + interval '10 minutes', jsonb_array_length(v_ans) = 0)   -- 문제가 없으면 바로 통과
  returning id into v_id;

  return jsonb_build_object('quiz_id', v_id, 'questions', v_quiz, 'expires_in', 600);
end;
$$;

-- 4-3a. 퀴즈 정답 확인: 틀리면 그 자리에서 이번 시도를 끝냄 (퀴즈 삭제, 실패 기록)
create or replace function public.kcue_student_quiz_check(p_quiz_id uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_quiz record;
  v_code text;
  v_left integer;
begin
  select * into v_quiz from kcue_private.student_quiz where id = p_quiz_id and expires_at > now();
  if not found then
    return jsonb_build_object('error', 'expired', 'message', '시간이 지났습니다. 처음부터 다시 시작해 주세요');
  end if;
  v_code := v_quiz.student_code;

  perform pg_advisory_xact_lock(hashtext('kcue_login:' || v_code));

  if kcue_private.ip_locked() or kcue_private.recent_fails(v_code, 'quiz', 60) >= 3 then
    delete from kcue_private.student_quiz where id = v_quiz.id;
    return jsonb_build_object('error', 'locked', 'message', '본인 확인 실패가 많아 1시간 동안 잠겼습니다');
  end if;

  if jsonb_typeof(coalesce(p_answers, '[]'::jsonb)) <> 'array' or coalesce(p_answers, '[]'::jsonb) <> v_quiz.answers then
    perform kcue_private.log_attempt(v_code, false, 'quiz');
    delete from kcue_private.student_quiz where id = v_quiz.id;
    v_left := greatest(0, 3 - kcue_private.recent_fails(v_code, 'quiz', 60));
    return jsonb_build_object('error', 'quiz_failed',
      'message', case when v_left > 0
        then '선택한 항목이 맞지 않아 본인 확인을 중단했습니다. 처음부터 다시 해 주세요 (남은 기회 ' || v_left || '번)'
        else '선택한 항목이 맞지 않습니다. 실패가 많아 1시간 동안 잠겼습니다' end);
  end if;

  update kcue_private.student_quiz set verified = true, expires_at = now() + interval '10 minutes' where id = v_quiz.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- 4-3b. 처음 설정 2단계: 퀴즈 통과 확인 + 패턴 저장 + 이 브라우저 등록 + 세션
create or replace function public.kcue_student_enroll_finish(p_quiz_id uuid, p_answers jsonb, p_pattern text, p_device text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_quiz  record;
  v_code  text;
begin
  perform kcue_private.purge_stale_auth();
  if p_device is null or p_device !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('error', 'device', 'message', '이 브라우저를 확인하지 못했습니다. 페이지를 새로 열어 주세요');
  end if;
  if not kcue_private.valid_pattern(p_pattern) then
    return jsonb_build_object('error', 'pattern', 'message', '패턴은 서로 다른 점 4개 이상을 이어야 합니다');
  end if;

  select * into v_quiz from kcue_private.student_quiz where id = p_quiz_id and expires_at > now();
  if not found then
    return jsonb_build_object('error', 'expired', 'message', '시간이 지났습니다. 처음부터 다시 시작해 주세요');
  end if;
  v_code := v_quiz.student_code;

  perform pg_advisory_xact_lock(hashtext('kcue_login:' || v_code));

  if kcue_private.ip_locked() or kcue_private.recent_fails(v_code, 'quiz', 60) >= 3 then
    return jsonb_build_object('error', 'locked', 'message', '본인 확인 실패가 많아 1시간 동안 잠겼습니다');
  end if;

  if exists (select 1 from kcue_private.student_auth where student_code = v_code) then
    return jsonb_build_object('error', 'already', 'message', '이미 패턴이 설정되어 있습니다');
  end if;

  -- 퀴즈 정답 확인(kcue_student_quiz_check)을 통과한 퀴즈만 인정 (p_answers 는 호환용으로 받기만 함)
  if not v_quiz.verified then
    return jsonb_build_object('error', 'quiz_failed', 'message', '본인 확인 문제를 먼저 풀어 주세요');
  end if;

  insert into kcue_private.student_auth (student_code, pattern_hash, year)
  values (v_code, extensions.crypt(v_code || ':' || p_pattern, extensions.gen_salt('bf', 6)), kcue_private.cur_year());
  delete from kcue_private.student_quiz where student_code = v_code;
  perform kcue_private.touch_device(v_code, p_device);
  delete from kcue_private.login_attempts where student_code = v_code and not ok;

  return kcue_private.start_student_session(v_code);
end;
$$;

-- 4-3c. 로그인 1단계: 휴대전화 번호 확인 (틀리면 패턴 화면으로 넘어가지 못함)
--       마지막 로그인 단계에서 번호를 한 번 더 확인하므로 이 단계를 건너뛰어도 로그인은 안 됨
create or replace function public.kcue_student_phone_check(p_student_code text, p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code  text := btrim(coalesce(p_student_code, ''));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_row   jsonb;
  v_hash  text;
  v_left  integer;
begin
  perform kcue_private.purge_stale_auth();
  if char_length(v_phone) = 10 and v_phone like '10%' then v_phone := '0' || v_phone; end if;
  if v_code !~ '^[0-9]{5}$' or char_length(v_phone) < 10 then
    return jsonb_build_object('error', 'invalid', 'message', '학번 또는 전화번호가 올바르지 않습니다');
  end if;

  perform pg_advisory_xact_lock(hashtext('kcue_login:' || v_code));

  if kcue_private.ip_locked() or kcue_private.recent_fails(v_code, 'phone', 15) >= 5 then
    return jsonb_build_object('error', 'locked', 'message', '확인 실패가 많아 15분 동안 잠겼습니다');
  end if;

  select to_jsonb(es) into v_row
  from public.enrolled_students es
  where es.student_code = v_code and es.is_enrolled = true and es.status = 'approved'
  limit 1;

  v_hash := encode(extensions.digest(v_phone, 'sha256'), 'hex');
  if v_row is null
     or not (coalesce(v_row ->> 'student_phone_hash', '') = v_hash or coalesce(v_row ->> 'phone_hash', '') = v_hash) then
    perform kcue_private.log_attempt(v_code, false, 'phone');
    v_left := greatest(0, 5 - kcue_private.recent_fails(v_code, 'phone', 15));
    return jsonb_build_object('error', 'invalid', 'message', '학번 또는 전화번호가 올바르지 않습니다 (남은 기회 ' || v_left || '번)');
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

-- 4-4. 로그인: 학번 + 휴대전화 번호 + 패턴 (셋 모두 맞아야 함)
--      등록된 브라우저는 기기 키 갱신, 새 브라우저는(2개 미만일 때만) 새 키 등록
--      틀렸을 때 어느 것이 틀렸는지는 알려 주지 않음
drop function if exists public.kcue_student_pattern_login(text, text, text);
create or replace function public.kcue_student_pattern_login(p_student_code text, p_pattern text, p_device text, p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code  text := btrim(coalesce(p_student_code, ''));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_hash  text;
  v_row   jsonb;
  v_pok   boolean;
  v_left  integer;
  v_kind  text;
begin
  if char_length(v_phone) = 10 and v_phone like '10%' then v_phone := '0' || v_phone; end if;
  perform kcue_private.purge_stale_auth();
  if v_code !~ '^[0-9]{5}$' or p_device is null or p_device !~ '^[0-9a-f]{64}$'
     or not kcue_private.valid_pattern(p_pattern) or char_length(v_phone) < 10 then
    return jsonb_build_object('error', 'invalid', 'message', '학번, 전화번호 또는 패턴이 올바르지 않습니다');
  end if;

  perform pg_advisory_xact_lock(hashtext('kcue_login:' || v_code));

  if kcue_private.ip_locked() or kcue_private.recent_fails(v_code, 'pattern', 15) >= 5 then
    return jsonb_build_object('error', 'locked', 'message', '여러 번 틀려 15분 동안 잠겼습니다');
  end if;

  select pattern_hash into v_hash from kcue_private.student_auth where student_code = v_code;
  if v_hash is null then
    return jsonb_build_object('error', 'not_enrolled', 'message', '패턴이 아직 없습니다. 처음 설정을 해 주세요');
  end if;

  -- 재학 중인 학생의 원장 (전화번호 해시 확인용)
  select to_jsonb(es) into v_row
  from public.enrolled_students es
  where es.student_code = v_code and es.is_enrolled = true and es.status = 'approved'
  limit 1;

  -- 패턴과 전화번호를 모두 확인한 뒤 한꺼번에 판정 (어느 쪽이 틀렸는지 구분하지 않음)
  v_pok := extensions.crypt(v_code || ':' || p_pattern, v_hash) = v_hash;
  if not v_pok or v_row is null
     or not (coalesce(v_row ->> 'student_phone_hash', '') = encode(extensions.digest(v_phone, 'sha256'), 'hex')
          or coalesce(v_row ->> 'phone_hash', '') = encode(extensions.digest(v_phone, 'sha256'), 'hex')) then
    perform kcue_private.log_attempt(v_code, false, 'pattern');
    v_left := greatest(0, 5 - kcue_private.recent_fails(v_code, 'pattern', 15));
    return jsonb_build_object('error', 'invalid',
      'message', '학번, 전화번호 또는 패턴이 올바르지 않습니다 (남은 기회 ' || v_left || '번)');
  end if;

  -- 처음 보는 브라우저라면 등록 가능한지 확인 (이미 등록된 브라우저의 로그인은 항상 유지)
  --  · 브라우저 종류(카카오톡·크롬·사파리 …)마다 1개만 등록 가능
  --  · 전체 2개까지
  --  → 패턴·전화번호를 알아도 같은 종류의 다른 브라우저(다른 사람의 카톡 등)로는 들어올 수 없음.
  --    관리자가 기존 브라우저를 삭제해야 새로 등록 가능
  if not exists (select 1 from kcue_private.student_devices
                 where student_code = v_code and device_hash = encode(extensions.digest(p_device, 'sha256'), 'hex')) then
    v_kind := kcue_private.ua_kind(kcue_private.client_ua());
    if exists (select 1 from kcue_private.student_devices where student_code = v_code and ua_kind = v_kind) then
      perform kcue_private.log_attempt(v_code, false, 'device');
      return jsonb_build_object('error', 'device_limit',
        'message', '이미 ' || v_kind || ' 브라우저가 등록되어 있습니다. 같은 종류의 브라우저는 1개만 등록할 수 있어 이 브라우저로는 들어갈 수 없습니다. 쓰던 브라우저로 접속하거나, 담임 선생님께 브라우저 삭제를 요청하세요');
    end if;
    if (select count(*) from kcue_private.student_devices where student_code = v_code) >= 2 then
      perform kcue_private.log_attempt(v_code, false, 'device');
      return jsonb_build_object('error', 'device_limit',
        'message', '등록할 수 있는 브라우저 2개를 모두 사용했습니다. 이 브라우저로는 들어갈 수 없습니다. 쓰던 브라우저로 접속하거나, 담임 선생님께 브라우저 삭제를 요청하세요');
    end if;
  end if;

  perform kcue_private.log_attempt(v_code, true, 'pattern');
  perform kcue_private.touch_device(v_code, p_device);
  return kcue_private.start_student_session(v_code);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. 교사·관리자용: 목록 · 초기화
-- ---------------------------------------------------------------------
create or replace function public.kcue_staff_student_auth_list(p_query text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  q text := btrim(coalesce(p_query, ''));
  v_year text;
begin
  perform kcue_private.require_staff();
  v_year := kcue_private.cur_year();
  return (
    select coalesce(jsonb_agg(x order by x ->> 'student_code'), '[]'::jsonb)
    from (
      select jsonb_build_object(
               'student_code', sa.student_code,
               'name', (select min(a.name) from kcue_private.applications a
                        where a.student_code = sa.student_code and a.year = v_year),
               'set_at', sa.set_at,
               'devices', (select count(*) from kcue_private.student_devices d where d.student_code = sa.student_code),
               'blocked', (select count(*) from kcue_private.login_attempts l
                           where l.student_code = sa.student_code and l.kind = 'device' and l.at > now() - interval '7 days'),
               'last_used_at', (select max(d.last_used_at) from kcue_private.student_devices d where d.student_code = sa.student_code)
             ) as x
      from kcue_private.student_auth sa
      where sa.year is not distinct from v_year
        and (q = ''
             or sa.student_code like q || '%'
             or exists (select 1 from kcue_private.applications a
                        where a.student_code = sa.student_code and a.year = v_year and a.name like '%' || q || '%'))
      limit 200
    ) t
  );
end;
$$;

create or replace function public.kcue_staff_student_auth_reset(p_student_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code text := btrim(coalesce(p_student_code, ''));
  v_n    integer;
begin
  perform kcue_private.require_staff();
  if v_code !~ '^[0-9]{5}$' then
    raise exception '학번은 5자리 숫자입니다';
  end if;
  delete from kcue_private.student_auth     where student_code = v_code;
  get diagnostics v_n = row_count;
  delete from kcue_private.student_devices  where student_code = v_code;
  delete from kcue_private.student_sessions where student_code = v_code;
  delete from kcue_private.student_quiz     where student_code = v_code;
  delete from kcue_private.login_attempts   where student_code = v_code;
  return jsonb_build_object('reset', v_n > 0, 'student_code', v_code);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. 권한
-- ---------------------------------------------------------------------
revoke execute on function kcue_private.client_ip()                                   from public, anon, authenticated;
revoke execute on function kcue_private.log_attempt(text, boolean, text)              from public, anon, authenticated;
revoke execute on function kcue_private.recent_fails(text, text, integer)             from public, anon, authenticated;
revoke execute on function kcue_private.ip_locked()                                   from public, anon, authenticated;
revoke execute on function kcue_private.valid_pattern(text)                           from public, anon, authenticated;
revoke execute on function kcue_private.client_ua()                                   from public, anon, authenticated;
revoke execute on function kcue_private.ua_kind(text)                                 from public, anon, authenticated;
revoke execute on function kcue_private.cur_year()                                    from public, anon, authenticated;
revoke execute on function kcue_private.purge_stale_auth()                            from public, anon, authenticated;
revoke execute on function kcue_private.start_student_session(text)                   from public, anon, authenticated;
revoke execute on function kcue_private.touch_device(text, text)                      from public, anon, authenticated;

revoke execute on function public.kcue_student_auth_state(text, text)                 from public, anon, authenticated;
revoke execute on function public.kcue_student_enroll_begin(text, text)               from public, anon, authenticated;
revoke execute on function public.kcue_student_quiz_check(uuid, jsonb)                from public, anon, authenticated;
revoke execute on function public.kcue_student_enroll_finish(uuid, jsonb, text, text) from public, anon, authenticated;
revoke execute on function public.kcue_student_phone_check(text, text)                from public, anon, authenticated;
revoke execute on function public.kcue_student_pattern_login(text, text, text, text)  from public, anon, authenticated;
grant  execute on function public.kcue_student_auth_state(text, text)                 to anon, authenticated;
grant  execute on function public.kcue_student_enroll_begin(text, text)               to anon, authenticated;
grant  execute on function public.kcue_student_quiz_check(uuid, jsonb)                to anon, authenticated;
grant  execute on function public.kcue_student_enroll_finish(uuid, jsonb, text, text) to anon, authenticated;
grant  execute on function public.kcue_student_phone_check(text, text)                to anon, authenticated;
grant  execute on function public.kcue_student_pattern_login(text, text, text, text)  to anon, authenticated;

revoke execute on function public.kcue_staff_student_auth_list(text)                  from public, anon, authenticated;
revoke execute on function public.kcue_staff_student_auth_reset(text)                 from public, anon, authenticated;
grant  execute on function public.kcue_staff_student_auth_list(text)                  to authenticated;
grant  execute on function public.kcue_staff_student_auth_reset(text)                 to authenticated;

commit;

-- 확인용 (선택): 설정한 학생 수 / 기기 수
-- select (select count(*) from kcue_private.student_auth) as patterns, (select count(*) from kcue_private.student_devices) as devices;
