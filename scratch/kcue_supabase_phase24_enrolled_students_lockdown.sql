-- =====================================================================
-- 24단계: 학생 명단(enrolled_students) 보안 잠금 + 학생 로그인 서버 확인
-- ---------------------------------------------------------------------
-- 문제
--   · enrolled_students 가 "누구나 읽기·수정" 으로 열려 있었음 (공개 키만 있으면 전교생 이름·연락처 해시를 읽고 고칠 수 있음)
--   · 학생 로그인은 브라우저가 명단을 통째로 읽어 연락처를 대조 → 서버는 아무것도 확인하지 않았음
-- 바꾸는 것
--   1) 직접 읽기·쓰기는 로그인한 교사·관리자(public.profiles role = admin/teacher)만. (꼼스카 교사 로그인도 같은 계정)
--   2) 학생은 아래 서버 함수로만:
--        app_student_login(학번, 전화번호, 재학생여부) → 서버가 전화번호를 확인하고 세션 토큰 발급 (90일, 쓸 때마다 연장)
--        app_student_me(토큰)       → 내 정보 (연락처 해시 등은 빼고)
--        app_student_logout(토큰)
--        app_student_signup({...})  → 회원가입·정보 수정 (가입코드·이름 확인을 서버에서)
--        app_student_id_by_code(학번) → 학생 id (농어촌·의향조사 화면의 내부 연결용)
--        app_verify_student_phone(학번, 전화번호) → 꼼스카 서약 시 번호 대조 (해시는 밖으로 안 나감)
--   3) 같은 학번으로 15분 안에 10번 틀리면 잠시 잠금
--
-- 실행: ggomrecommend, pogokrecommend 두 곳 모두 (전체 실행, 재실행 안전)
-- ⚠ 앱을 이 단계에 맞춘 버전으로 배포한 뒤(또는 동시에) 실행하세요. 예전 앱은 학생 로그인이 안 됩니다.
-- =====================================================================

begin;

create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. 세션 · 로그인 실패 기록
-- ---------------------------------------------------------------------
create table if not exists app_private.student_sessions (
  token_hash   text primary key,
  student_id   uuid not null references public.enrolled_students(id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at   timestamptz not null
);
create index if not exists idx_app_student_sessions_student on app_private.student_sessions (student_id);

create table if not exists app_private.login_fails (
  id           bigint generated always as identity primary key,
  student_code text not null,
  at           timestamptz not null default now()
);
create index if not exists idx_app_login_fails on app_private.login_fails (student_code, at desc);

-- ---------------------------------------------------------------------
-- 2. 도우미
-- ---------------------------------------------------------------------
-- 전화번호 정리 (화면 phoneUtils.cleanFullPhone 과 같은 규칙: 숫자만, 10자리 '10…' 이면 앞에 0)
create or replace function app_private.clean_phone(p text)
returns text language sql immutable set search_path = '' as $$
  select case when d ~ '^10[0-9]{8}$' then '0' || d else d end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x;
$$;

create or replace function app_private.phone_hash(p text)
returns text language sql immutable set search_path = '' as $$
  select case when app_private.clean_phone(p) = '' then ''
              else encode(extensions.digest(app_private.clean_phone(p), 'sha256'), 'hex') end;
$$;

-- 학생에게 돌려줄 정보 (연락처 해시·학부모 정보 등은 뺌)
create or replace function app_private.student_json(s public.enrolled_students)
returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(s) - 'student_phone_hash' - 'parent_phone_hash' - 'parent_name_hash'
                     - 'phone_hash' - 'student_phone_last4' - 'user_id';
$$;

-- 교사·관리자인가 (Supabase 로그인 + profiles.role)
create or replace function public.app_is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin', 'teacher'));
$$;

-- 토큰 → 학생 id (만료 확인 + 연장)
create or replace function app_private.student_of(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_hash text;
  v_id   uuid;
begin
  if p_token is null or char_length(p_token) < 32 or char_length(p_token) > 200 then return null; end if;
  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
  update app_private.student_sessions
     set last_used_at = now(), expires_at = greatest(expires_at, now() + interval '90 days')
   where token_hash = v_hash and expires_at > now()
  returning student_id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. 학생 로그인 · 내 정보 · 로그아웃
-- ---------------------------------------------------------------------
create or replace function public.app_student_login(p_code text, p_phone text, p_is_enrolled boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code  text := btrim(coalesce(p_code, ''));
  v_digit text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  s       public.enrolled_students;
  v_last4 text;
  v_token text;
begin
  if v_code = '' then raise exception 'NEED_CODE'; end if;
  if v_digit = '' then raise exception 'NEED_PHONE'; end if;
  if (select count(*) from app_private.login_fails f where f.student_code = v_code and f.at > now() - interval '15 minutes') >= 10 then
    raise exception 'LOCKED';
  end if;

  select * into s from public.enrolled_students e
   where e.student_code = v_code
   order by (e.is_enrolled = coalesce(p_is_enrolled, e.is_enrolled)) desc, e.created_at
   limit 1;
  if s.id is null then raise exception 'NOT_FOUND'; end if;
  if s.status = 'pending' then raise exception 'PENDING'; end if;
  if s.status = 'rejected' then raise exception 'REJECTED:%', coalesce(s.rejection_reason, ''); end if;

  v_last4 := nullif(to_jsonb(s) ->> 'student_phone_last4', '');
  if not (
       (coalesce(s.student_phone_hash, '') <> '' and s.student_phone_hash = app_private.phone_hash(v_digit))
    or (coalesce(to_jsonb(s) ->> 'phone_hash', '') <> '' and to_jsonb(s) ->> 'phone_hash' = app_private.phone_hash(v_digit))
    or (v_last4 is not null and right(v_digit, char_length(v_last4)) = v_last4)
  ) then
    insert into app_private.login_fails (student_code) values (v_code);
    delete from app_private.login_fails where at < now() - interval '1 day';
    raise exception 'BAD_CREDENTIALS';
  end if;

  delete from app_private.student_sessions where expires_at < now();
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into app_private.student_sessions (token_hash, student_id, expires_at)
  values (encode(extensions.digest(v_token, 'sha256'), 'hex'), s.id, now() + interval '90 days');
  delete from app_private.login_fails where student_code = v_code;

  return jsonb_build_object('token', v_token, 'student', app_private.student_json(s));
end;
$$;

create or replace function public.app_student_me(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := app_private.student_of(p_token);
  s    public.enrolled_students;
begin
  if v_id is null then return null; end if;
  select * into s from public.enrolled_students e where e.id = v_id;
  if s.id is null then return null; end if;
  return app_private.student_json(s);
end;
$$;

create or replace function public.app_student_logout(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from app_private.student_sessions
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;

-- 학번 → 학생 id (재학생 우선). 이름·연락처는 돌려주지 않음
create or replace function public.app_student_id_by_code(p_code text)
returns uuid language sql stable security definer set search_path = '' as $$
  select e.id from public.enrolled_students e
   where e.student_code = btrim(coalesce(p_code, ''))
   order by e.is_enrolled desc, e.created_at
   limit 1;
$$;

-- 꼼스카 서약: 학번의 등록 전화번호와 같은지 (등록 번호가 없으면 대조 없이 통과 = checked false)
create or replace function public.app_verify_student_phone(p_code text, p_phone text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_hash text;
begin
  select e.student_phone_hash into v_hash from public.enrolled_students e
   where e.student_code = btrim(coalesce(p_code, '')) and e.is_enrolled = true
   limit 1;
  if coalesce(v_hash, '') = '' then return jsonb_build_object('checked', false, 'ok', true); end if;
  return jsonb_build_object('checked', true, 'ok', v_hash = app_private.phone_hash(p_phone));
end;
$$;

-- ---------------------------------------------------------------------
-- 4. 학생 회원가입 · 정보 수정 (예전 화면 signUpStudent 와 같은 규칙, 판단은 서버에서)
--   p = { student_code, is_enrolled, grad_year, registration_code, name_enc, name_hash,
--         phone, parent_phone, apply_rural, rural_type, rural_self_check }
-- ---------------------------------------------------------------------
create or replace function public.app_student_signup(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_enrolled boolean := coalesce((p ->> 'is_enrolled')::boolean, true);
  v_code     text := btrim(coalesce(p ->> 'student_code', ''));
  v_grad     integer := nullif(p ->> 'grad_year', '')::integer;
  v_phone    text := app_private.clean_phone(p ->> 'phone');
  v_pphone   text := app_private.clean_phone(p ->> 'parent_phone');
  v_target   text;
  v_max      integer;
  v_grade    integer; v_class integer; v_seq integer;
  s          public.enrolled_students;
  v_id       uuid;
  v_auto     boolean := false;
begin
  if char_length(v_phone) < 10 then raise exception 'BAD_PHONE'; end if;
  select c.value into v_target from public.config c where c.key = 'registration_code';
  if btrim(coalesce(p ->> 'registration_code', '')) <> btrim(coalesce(v_target, '17835')) then
    raise exception 'BAD_REG_CODE';
  end if;
  if coalesce(p ->> 'name_enc', '') = '' or coalesce(p ->> 'name_hash', '') = '' then raise exception 'NEED_NAME'; end if;

  if v_enrolled then
    if v_code !~ '^3[0-9]{4}$' then raise exception 'BAD_CODE'; end if;
    v_grade := 3; v_class := substring(v_code from 2 for 2)::int; v_seq := substring(v_code from 4 for 2)::int;
    select coalesce(nullif(c.value, '')::int, 11) into v_max from public.config c where c.key = 'class_count';
    v_max := coalesce(v_max, 11);
    if v_class <> 99 and (v_class < 1 or v_class > v_max) then raise exception 'BAD_CLASS:%', v_max; end if;
    if v_seq < 1 or v_seq > 50 then raise exception 'BAD_SEQ'; end if;
  elsif v_grad is not null then
    v_code := case when v_code = '' then 'grad_' || v_grad || '_' || right(v_phone, 4)
                   when v_code like v_grad::text || '%' then v_code
                   else v_grad::text || v_code end;
  end if;
  if v_code = '' then raise exception 'BAD_CODE'; end if;

  select * into s from public.enrolled_students e where e.student_code = v_code limit 1;

  if s.id is not null then
    -- 이미 있는 학생: 이름이 같아야만 고칠 수 있음 (이름 확인값이 없는 옛 자료는 선생님께)
    if coalesce(s.name_hash, '') = '' then raise exception 'NAME_UNVERIFIABLE'; end if;
    if s.name_hash <> p ->> 'name_hash' then raise exception 'NAME_MISMATCH'; end if;
    v_auto := s.status = 'approved';
    update public.enrolled_students e set
      name = p ->> 'name_enc', name_hash = p ->> 'name_hash',
      student_phone_hash = app_private.phone_hash(v_phone),
      parent_phone_hash = nullif(app_private.phone_hash(v_pphone), ''),
      status = case when s.status = 'approved' then 'approved' else 'pending' end,
      rejection_reason = null,
      is_enrolled = v_enrolled,
      grade = case when v_enrolled then v_grade else s.grade end,
      class_no = case when v_enrolled then v_class else s.class_no end,
      student_no = case when v_enrolled then v_seq else s.student_no end,
      seq_no = case when v_enrolled then v_seq else s.seq_no end,
      grad_year = case when not v_enrolled and v_grad is not null then v_grad else s.grad_year end,
      updated_at = now()
    where e.id = s.id;
    v_id := s.id;
  else
    if v_enrolled and v_class <> 99 then raise exception 'NOT_IN_ROSTER'; end if;
    insert into public.enrolled_students (student_code, name, name_hash, student_phone_hash, parent_phone_hash,
                                          is_enrolled, grade, class_no, student_no, seq_no, grad_year, status)
    values (v_code, p ->> 'name_enc', p ->> 'name_hash', app_private.phone_hash(v_phone), nullif(app_private.phone_hash(v_pphone), ''),
            v_enrolled, case when v_enrolled then v_grade end, case when v_enrolled then v_class end,
            case when v_enrolled then v_seq end, case when v_enrolled then v_seq end,
            case when not v_enrolled then v_grad end, 'pending')
    returning id into v_id;
  end if;

  -- 농어촌 지원 + 본인 확인 → 자격 기록
  if coalesce((p ->> 'apply_rural')::boolean, false) and coalesce((p ->> 'rural_self_check')::boolean, false) and v_id is not null then
    begin
      insert into public.student_rural_eligibility (student_id, is_eligible, is_manual_approved, rural_type, manual_reason, updated_at)
      values (v_id, true, true,
              case when p ->> 'rural_type' in ('유형II', 'TYPE_2') then 'TYPE_2' else 'TYPE_1' end,
              '본인 자격 요건 직접 확인 및 신청', now())
      on conflict (student_id) do update set is_eligible = excluded.is_eligible, is_manual_approved = excluded.is_manual_approved,
        rural_type = excluded.rural_type, manual_reason = excluded.manual_reason, updated_at = excluded.updated_at;
    exception when others then
      raise warning 'rural eligibility: %', sqlerrm;
    end;
  end if;

  return jsonb_build_object('isAutoApproved', v_auto, 'student_code', v_code);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. enrolled_students 잠금: 기존 정책을 모두 지우고 교사·관리자만
-- ---------------------------------------------------------------------
do $$
declare pol record;
begin
  for pol in select policyname from pg_policies where schemaname = 'public' and tablename = 'enrolled_students' loop
    execute format('drop policy if exists %I on public.enrolled_students', pol.policyname);
  end loop;
end $$;

alter table public.enrolled_students enable row level security;
revoke all on public.enrolled_students from anon;
create policy "Staff full access enrolled_students" on public.enrolled_students
  for all to authenticated
  using (public.app_is_staff())
  with check (public.app_is_staff());

-- ---------------------------------------------------------------------
-- 5-2. profiles (교사·관리자 역할이 들어 있는 표): 로그인 안 한 사람은 고칠 수 없게
--   · 지금은 "누구나 수정" 이라, 아무나 자기를 관리자로 바꿀 수 있었음 → 위 잠금이 무의미해짐
--   · 읽기는 지금처럼 열어 둠 (화면 여러 곳이 교사 이름 등을 읽음)
--   · 로그인한 계정은 자기 줄만, 교사·관리자는 모든 줄을 고칠 수 있음
--   · 그리고 학생·일반 계정이 자기 역할을 admin/teacher 로 올리는 것은 막음 (교사·관리자만 역할 변경 가능)
-- ---------------------------------------------------------------------
do $$
declare pol record;
begin
  for pol in select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd <> 'SELECT' loop
    execute format('drop policy if exists %I on public.profiles', pol.policyname);
  end loop;
  -- "FOR ALL" 정책은 읽기도 포함하므로 위에서 지워짐 → 읽기 정책이 없으면 다시 만듦
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd = 'SELECT') then
    create policy "Anyone can select profiles" on public.profiles for select using (true);
  end if;
end $$;

revoke insert, update, delete on public.profiles from anon;
create policy "Own or staff can insert profiles" on public.profiles
  for insert to authenticated with check (id = auth.uid() or public.app_is_staff());
create policy "Own or staff can update profiles" on public.profiles
  for update to authenticated using (id = auth.uid() or public.app_is_staff()) with check (id = auth.uid() or public.app_is_staff());
create policy "Staff can delete profiles" on public.profiles
  for delete to authenticated using (public.app_is_staff());

-- 역할 올리기 막기: 교사·관리자가 아닌 계정은 admin/teacher 역할을 만들거나 그 역할로 바꿀 수 없음
--   (예외: 이메일이 학교 교사·관리자 형식인 본인 계정의 처음 프로필 자동 생성 — 화면의 프로필 자동 복구와 같은 규칙)
create or replace function app_private.guard_profile_role()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if new.role not in ('admin', 'teacher') then return new; end if;
  if tg_op = 'UPDATE' and old.role is not distinct from new.role then return new; end if;
  if auth.uid() is null then return new; end if;                    -- 서버 내부(관리 함수·트리거) 작업
  if public.app_is_staff() then return new; end if;                 -- 이미 교사·관리자
  select u.email into v_email from auth.users u where u.id = auth.uid();
  if tg_op = 'INSERT' and new.id = auth.uid()
     and coalesce(v_email, '') ~* '^(admin|teacher)[^@]*@ggomrecommend\.ggomcode$' then
    return new;
  end if;
  raise exception '교사·관리자 역할은 관리자만 줄 수 있습니다';
end;
$$;
drop trigger if exists trg_guard_profile_role on public.profiles;
create trigger trg_guard_profile_role
  before insert or update on public.profiles
  for each row execute function app_private.guard_profile_role();

-- ---------------------------------------------------------------------
-- 6. 권한
-- ---------------------------------------------------------------------
revoke all on all tables in schema app_private from public, anon, authenticated;
revoke execute on all functions in schema app_private from public, anon, authenticated;

revoke execute on function public.app_is_staff()                                  from public;
revoke execute on function public.app_student_login(text, text, boolean)          from public;
revoke execute on function public.app_student_me(text)                            from public;
revoke execute on function public.app_student_logout(text)                        from public;
revoke execute on function public.app_student_id_by_code(text)                    from public;
revoke execute on function public.app_verify_student_phone(text, text)            from public;
revoke execute on function public.app_student_signup(jsonb)                       from public;
grant  execute on function public.app_is_staff()                                  to anon, authenticated;
grant  execute on function public.app_student_login(text, text, boolean)          to anon, authenticated;
grant  execute on function public.app_student_me(text)                            to anon, authenticated;
grant  execute on function public.app_student_logout(text)                        to anon, authenticated;
grant  execute on function public.app_student_id_by_code(text)                    to anon, authenticated;
grant  execute on function public.app_verify_student_phone(text, text)            to anon, authenticated;
grant  execute on function public.app_student_signup(jsonb)                       to anon, authenticated;

commit;

notify pgrst, 'reload schema';

-- =====================================================================
-- [실행 전 확인] 교사·관리자 계정이 profiles 에 role 로 들어 있는지 (없으면 그 계정은 학생 명단을 못 봄)
--   select role, count(*) from public.profiles group by role;
-- [꼭 확인] Supabase 대시보드 → Authentication → Sign In / Providers → "Allow new users to sign up" 이 꺼져 있어야 함
--   (켜져 있으면 아무나 계정을 만들 수 있어, 교사 이메일 형식 계정을 만들면 교사 권한을 얻을 수 있음)
-- [실행 전 확인] 이름 확인값(name_hash)이 없는 학생 (이 학생들은 회원가입 화면에서 정보 수정이 막힘 → 선생님이 명단에서 수정)
--   select count(*) from public.enrolled_students where coalesce(name_hash, '') = '';
-- [되돌리기가 급할 때] 예전처럼 모두 열기 (보안 위험!)
--   create policy "Anyone can select enrolled_students" on public.enrolled_students for select using (true);
--   create policy "Anyone can modify enrolled_students" on public.enrolled_students for all using (true) with check (true);
--   grant all on public.enrolled_students to anon;
-- =====================================================================
