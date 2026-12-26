-- ================================================================
-- 꼼스카(ggomsca) QR 키오스크 입·퇴실 시스템 DB (A단계)
-- ----------------------------------------------------------------
-- · supabase_sca.sql 을 먼저 실행한 프로젝트에서 실행합니다.
-- · 여러 번 실행해도 안전합니다. 기존 테이블/데이터는 지우지 않습니다.
-- · 입·퇴실 기록(visits) 등 출결 관련 테이블은 휴대폰/브라우저에서 직접 쓸 수 없고,
--   아래 서버 함수(SECURITY DEFINER)를 통해서만 기록됩니다. (조작 방지)
--
-- [운영 규칙]  (값을 바꾸려면 6번 sca.checkin_rules() 수정)
--   · 입실 가능: 세션 묶음 첫 세션 시작 2시간 10분 전부터, 묶음 마지막 세션 종료 전까지
--   · 퇴실 가능: 묶음 마지막 세션 종료 10분 후까지
--   · 입실·퇴실이 모두 시간 안에 있어야 유효, 퇴실 누락 시 그 묶음 전체 무효
--   · 이용 시간은 세션 시간 안에서만 계산 (쉬는 시간 제외)
--   · QR 토큰 1회용, 70초 유효 / 스캔 후 3분 안에 입실·퇴실 완료
--   · 휴대폰 변경: 학생·휴대폰 각각 7일에 1번
-- ================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;


-- ── 0. 화면이 쓰는 고유 제약 ────────────────
-- (운영 일정 설정 화면의 저장 기능이 이 제약을 필요로 합니다)
CREATE UNIQUE INDEX IF NOT EXISTS uq_sca_quarters_year_quarter
    ON sca.operation_quarters (academic_year, quarter);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sca_operating_days_session_dow
    ON sca.session_operating_days (session_id, day_of_week);

-- 운영 기간마다 학기 지정: 1 / 2. 처음에는 1·2번째 기간 = 1학기, 3번째부터 = 2학기
ALTER TABLE sca.operation_quarters ADD COLUMN IF NOT EXISTS semester SMALLINT;
UPDATE sca.operation_quarters SET semester = CASE WHEN quarter <= 2 THEN 1 ELSE 2 END WHERE semester IS NULL;


-- ── 1. 세션 묶음 ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sca.session_groups (
    id SERIAL PRIMARY KEY,
    zone_id INTEGER NOT NULL REFERENCES sca.zones(id) ON DELETE CASCADE,
    name TEXT NOT NULL,                     -- 예: 오전반, 점심반, 저녁반
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_sca_session_groups_zone_name UNIQUE (zone_id, name)
);

-- 세션마다 소속 묶음 (없으면 그 세션 하나가 하나의 묶음)
ALTER TABLE sca.sessions
    ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES sca.session_groups(id) ON DELETE SET NULL;

-- 특별 세션: 그 날짜 하루만 운영 (세션 관리·요일 표에는 나오지 않음)
--   '학습 일정 관리 → 날짜별 예외 등록 → 세션 조정'에서 sca.add_one_off_session() 으로만 등록
ALTER TABLE sca.sessions ADD COLUMN IF NOT EXISTS one_off_date DATE;
ALTER TABLE sca.sessions ADD COLUMN IF NOT EXISTS one_off_reason TEXT;
-- 묶음 앞뒤에 이어 붙은 특별 세션의 감독: FALSE = 그 묶음 감독이 이어서 맡음(시간만 연장) / TRUE = 감독을 따로 정함
--  (학생 입·퇴실은 어느 쪽이든 묶음과 한 번에 처리. 단독 특별 세션은 원래 감독 칸이 따로라 이 값과 무관)
ALTER TABLE sca.sessions ADD COLUMN IF NOT EXISTS duty_separate BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_sca_sessions_one_off ON sca.sessions (zone_id, one_off_date) WHERE one_off_date IS NOT NULL;

-- 날짜별 세션 조정 (요일 기본값을 그 날짜에만 덮어씀)
--   is_active = false : 그날 이 세션 운영 안 함   (예: 3/15 야간 2차시 끄기)
--   is_active = true  : 그날 이 세션 추가 운영    (예: 토요일에 '주말 자습' 켜기, 방학 중 특별 운영)
-- 전체 휴무는 기존 sca.operation_exceptions 가 담당 (휴무가 조정보다 우선)
CREATE TABLE IF NOT EXISTS sca.session_date_overrides (
    id SERIAL PRIMARY KEY,
    zone_id INTEGER NOT NULL REFERENCES sca.zones(id) ON DELETE CASCADE,
    override_date DATE NOT NULL,
    session_id INTEGER NOT NULL REFERENCES sca.sessions(id) ON DELETE CASCADE,
    is_active BOOLEAN NOT NULL,
    reason TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT uq_sca_session_date_overrides UNIQUE (session_id, override_date)
);
CREATE INDEX IF NOT EXISTS idx_sca_session_date_overrides_zone_date
    ON sca.session_date_overrides (zone_id, override_date);

-- 좌석 사용 금지 (좌석은 지도에 그대로 두고 선택만 막음)
ALTER TABLE sca.seats ADD COLUMN IF NOT EXISTS is_disabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sca.seats ADD COLUMN IF NOT EXISTS disabled_reason TEXT;


-- ── 2. 키오스크(태블릿) ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sca.kiosks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,                     -- 예: 청람재 입구 태블릿
    zone_id INTEGER REFERENCES sca.zones(id) ON DELETE SET NULL,
    secret_hash TEXT NOT NULL,              -- 기기 전용 열쇠의 해시 (원문은 태블릿에만 저장)
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ
);
-- 키오스크가 1분마다 보내는 기기 상태 (화면 꺼짐 방지·충전·화면 멈춤 기록 등, 관리 화면 표시용)
ALTER TABLE sca.kiosks ADD COLUMN IF NOT EXISTS last_status JSONB;

-- 키오스크 "스캔 발생" 신호 (비밀 정보 없음, 실시간 구독용 → 스캔 즉시 QR 교체)
CREATE TABLE IF NOT EXISTS sca.kiosk_signals (
    kiosk_id UUID PRIMARY KEY REFERENCES sca.kiosks(id) ON DELETE CASCADE,
    last_scan_at TIMESTAMPTZ
);

-- 일회용 QR 토큰 (외부 조회 불가)
CREATE TABLE IF NOT EXISTS sca.qr_tokens (
    token TEXT PRIMARY KEY,
    kiosk_id UUID NOT NULL REFERENCES sca.kiosks(id) ON DELETE CASCADE,
    zone_id INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sca_qr_tokens_kiosk ON sca.qr_tokens (kiosk_id, created_at DESC);

-- 스캔 후 발급되는 3분짜리 진행권 (외부 조회 불가)
CREATE TABLE IF NOT EXISTS sca.scan_passes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kiosk_id UUID REFERENCES sca.kiosks(id) ON DELETE CASCADE,
    zone_id INTEGER,
    device_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ
);


-- ── 3. 학생 휴대폰 묶음 ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sca.student_devices (
    device_id TEXT PRIMARY KEY,             -- 휴대폰 브라우저에 저장되는 무작위 기기 ID
    student_id UUID NOT NULL REFERENCES sca.profiles_student(id) ON DELETE CASCADE,
    bound_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ
);
-- 학생 1명 = 휴대폰 1대
CREATE UNIQUE INDEX IF NOT EXISTS uq_sca_student_devices_student ON sca.student_devices (student_id);

-- 휴대폰 등록/변경 기록 (관리자 확인용)
CREATE TABLE IF NOT EXISTS sca.device_changes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES sca.profiles_student(id) ON DELETE CASCADE,
    old_device_id TEXT,                     -- NULL 이면 최초 등록
    new_device_id TEXT NOT NULL,
    previous_student_id UUID,               -- 이 휴대폰을 쓰던 다른 학생 (있다면)
    kiosk_id UUID,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sca_device_changes_student ON sca.device_changes (student_id, changed_at DESC);
-- 관리자가 등록 휴대폰을 지운 기록 (action = 'admin_delete', new_device_id 없음, actor = 지운 사람)
ALTER TABLE sca.device_changes ALTER COLUMN new_device_id DROP NOT NULL;
ALTER TABLE sca.device_changes ADD COLUMN IF NOT EXISTS action TEXT;
ALTER TABLE sca.device_changes ADD COLUMN IF NOT EXISTS actor TEXT;

-- 학생 명단은 교사·관리자만 등록(엑셀·화면·ggomsuite 가져오기)하므로 등록하는 순간 이용 승인
--  · '등록(신청 전)'·'승인 대기'에 남아 있는 학생도 승인으로 바꿈 (거절은 그대로)
--  · 휴대폰 번호는 학생이 처음 QR 을 찍을 때(또는 서약서를 쓸 때) 입력한 번호로 등록
ALTER TABLE sca.applicant_pool ALTER COLUMN status SET DEFAULT 'approved';
UPDATE sca.applicant_pool SET status = 'approved', updated_at = NOW() WHERE status IN ('applied', 'pending');


-- ── 3-2. 학부모 동의 · 포털 대조 · 키오스크 알림 (2026-12) ──────────────
--  · 새로 등록하는 학생(QR 첫 이용·웹 서약)부터 학부모 동의 필요 (parent_consent_required = TRUE)
--    학생 서명한 날(consent_grace_date)은 학부모 서명 없이 이용, 다음 날부터는 학부모 동의가 있어야 QR 입실
--    학부모 동의 = 전자 서명(링크) · 현장 서명(학생 휴대폰에서 바로) · 서면 동의(관리자가 종이 동의서 확인)
--    관리자가 '임시 이용 허용'(temp_allow_until)을 주면 그 날짜까지는 동의 없이 이용
--  · 기존 이용자는 parent_consent_required = FALSE 로 그대로 (제한 없음)
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN;            -- 학생 번호 포털 대조: TRUE 대조됨 / FALSE 포털 번호 없음(미대조)
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS parent_consent_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS consent_grace_date DATE;           -- 학생 서명한 날 (이날은 학부모 동의 없이 이용)
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS parent_consent_method TEXT;        -- electronic(링크) / onsite(현장) / paper(서면)
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS parent_signed_at TIMESTAMPTZ;
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS parent_phone_verified BOOLEAN;     -- 전자 서명 때 학부모 번호 포털 대조
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS parent_paper_at DATE;              -- 서면 동의서 받은 날
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS parent_paper_by TEXT;              -- 서면 동의 확인한 선생님
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS parent_paper_photo TEXT;           -- 서명된 동의서 사진 (선택)
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS temp_allow_until DATE;             -- 임시 이용 허용 (이 날짜까지)
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS temp_allow_by TEXT;

-- 학부모 서명 링크 (토큰 원문은 링크에만, 여기에는 해시만)
CREATE TABLE IF NOT EXISTS sca.parent_sign_requests (
    token_hash TEXT PRIMARY KEY,
    applicant_id UUID NOT NULL REFERENCES sca.applicant_pool(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    fail_count INTEGER NOT NULL DEFAULT 0          -- 학부모 번호 틀린 횟수 (5번이면 이 링크 잠김)
);
CREATE INDEX IF NOT EXISTS idx_sca_parent_sign_requests_app ON sca.parent_sign_requests (applicant_id);

-- 키오스크 알림 (학부모 동의 없어 막힌 학생을 감독 교사가 태블릿에서 바로 보게 함, 외부 조회 불가)
CREATE TABLE IF NOT EXISTS sca.kiosk_alerts (
    id BIGSERIAL PRIMARY KEY,
    kiosk_id UUID NOT NULL REFERENCES sca.kiosks(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    payload JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sca_kiosk_alerts_kiosk ON sca.kiosk_alerts (kiosk_id, created_at DESC);


-- ── 3-3. 이용 기간별 등록 · 사전 신청 (2026-12) ────────────────────────
--  · 이용 기간 = 운영 기간(operation_quarters: 1~4번 기간 + 추가한 특별 기간). 기간 사이의 빈 날은 이용 불가
--  · 학생 등록(서약·서명·휴대폰 번호·등록 휴대폰)은 그 기간에만 유효
--    새 기간이 시작되면 지난 등록은 pledge_history 에 보관하고 비움 → 처음 QR 처럼 다시 서약·서명 (출석 기록은 그대로)
--  · 사전 신청(관리자가 켜고 끔): 기간마다 신청 기간(apply_start ~ apply_end, 그 기간 시작 전)에 공용 링크로 집에서 신청
--    신청 내용(term_applications)은 그 기간이 시작되면 학생 등록으로 옮겨짐 (휴대폰은 첫 QR 때 번호 확인 후 등록)
ALTER TABLE sca.operation_quarters ADD COLUMN IF NOT EXISTS apply_start DATE;     -- 사전 신청 시작일
ALTER TABLE sca.operation_quarters ADD COLUMN IF NOT EXISTS apply_end DATE;       -- 사전 신청 마감일 (그 기간 시작 전)
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS term_id UUID;             -- 지금 등록이 속한 운영 기간 (operation_quarters.id)
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS registered_via TEXT;      -- qr(현장 QR) / web(웹 서약) / apply(사전 신청)
ALTER TABLE sca.applicant_pool ADD COLUMN IF NOT EXISTS consent_grace_pending BOOLEAN NOT NULL DEFAULT FALSE;  -- 사전 신청 학생: 첫 입실한 날이 '학부모 서명 없이 이용하는 날'

-- 사전 신청 링크 (기간마다 1개, 교사·관리자만 볼 수 있음)
CREATE TABLE IF NOT EXISTS sca.apply_links (
    quarter_id UUID PRIMARY KEY REFERENCES sca.operation_quarters(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 사전 신청 (기간이 시작되면 promoted_at 을 남기고 학생 등록으로 옮김)
CREATE TABLE IF NOT EXISTS sca.term_applications (
    applicant_id UUID NOT NULL REFERENCES sca.applicant_pool(id) ON DELETE CASCADE,
    quarter_id UUID NOT NULL REFERENCES sca.operation_quarters(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    phone_number TEXT NOT NULL,
    phone_verified BOOLEAN,
    student_signature TEXT NOT NULL,
    parent_signature TEXT,
    parent_consent_method TEXT,            -- onsite(집에서 함께 서명) / electronic(링크로 서명)
    parent_signed_at TIMESTAMPTZ,
    parent_phone_verified BOOLEAN,
    promoted_at TIMESTAMPTZ,
    PRIMARY KEY (applicant_id, quarter_id)
);
CREATE INDEX IF NOT EXISTS idx_sca_term_applications_quarter ON sca.term_applications (quarter_id);

-- 지난 기간 등록 보관 (서약·서명·휴대폰 번호·학부모 동의)
CREATE TABLE IF NOT EXISTS sca.pledge_history (
    id BIGSERIAL PRIMARY KEY,
    applicant_id UUID NOT NULL REFERENCES sca.applicant_pool(id) ON DELETE CASCADE,
    term_id UUID,
    term_name TEXT,
    term_start DATE,
    term_end DATE,
    archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    data JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sca_pledge_history_app ON sca.pledge_history (applicant_id, archived_at DESC);

-- 학부모 서명 링크가 어느 등록의 것인지 (pool = 학생 등록, apply = 사전 신청)
ALTER TABLE sca.parent_sign_requests ADD COLUMN IF NOT EXISTS term_id UUID;
ALTER TABLE sca.parent_sign_requests ADD COLUMN IF NOT EXISTS target TEXT NOT NULL DEFAULT 'pool';


-- ── 3-4. 특정일 참가 사전조사 (2026-12, 참고용 · 출석에는 반영하지 않음) ──────────
--  교사가 날짜를 골라 조사를 만들면 전용 링크가 생기고, 학생은 학년·반·번호를 고른 뒤 이름·휴대폰 11자리로 확인하고
--  그날 참가할 세션(여러 개 가능) 또는 '참가 안 함'을 저장 (마감 전까지 고칠 수 있음)
CREATE TABLE IF NOT EXISTS sca.day_surveys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    survey_date DATE NOT NULL,
    title TEXT NOT NULL,
    message TEXT,
    deadline TIMESTAMPTZ,                  -- 응답 마감 (비우면 조사 날짜 전날 밤 12시까지)
    closed BOOLEAN NOT NULL DEFAULT FALSE, -- 교사가 직접 마감
    token TEXT NOT NULL UNIQUE,
    options JSONB NOT NULL DEFAULT '[]'::jsonb,   -- 그날 세션 묶음 [{key, zone, name, start, end}]
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS sca.day_survey_responses (
    survey_id UUID NOT NULL REFERENCES sca.day_surveys(id) ON DELETE CASCADE,
    applicant_id UUID NOT NULL REFERENCES sca.applicant_pool(id) ON DELETE CASCADE,
    attend BOOLEAN NOT NULL,
    choices TEXT[] NOT NULL DEFAULT '{}',  -- 참가할 세션 key
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (survey_id, applicant_id)
);


-- ── 4. 입·퇴실 기록 (방문) ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sca.visits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES sca.profiles_student(id),
    zone_id INTEGER REFERENCES sca.zones(id),
    seat_id UUID REFERENCES sca.seats(id) ON DELETE SET NULL,
    check_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),     -- 서버 시각
    check_out_at TIMESTAMPTZ,                           -- 서버 시각
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'closed', 'no_checkout', 'void')),
        -- open: 재실 중 / closed: 퇴실 완료 / no_checkout: 퇴실 누락(무효) / void: 관리자 취소
    check_in_source TEXT NOT NULL DEFAULT 'qr' CHECK (check_in_source IN ('qr', 'manual')),
    check_out_source TEXT CHECK (check_out_source IN ('qr', 'manual')),
    check_in_device TEXT,
    check_out_device TEXT,
    kiosk_in UUID,
    kiosk_out UUID,
    manual_by UUID,                         -- 수동 처리한 교사
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- 학생은 동시에 한 곳에만, 좌석은 동시에 한 명만 (먼저 확정한 사람만 성공)
CREATE UNIQUE INDEX IF NOT EXISTS uq_sca_visits_open_student ON sca.visits (student_id) WHERE status = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS uq_sca_visits_open_seat ON sca.visits (seat_id) WHERE status = 'open' AND seat_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sca_visits_check_in ON sca.visits (check_in_at);

-- 좌석 사용 현황 (학생 정보 없음, 좌석 지도 실시간 표시용)
CREATE TABLE IF NOT EXISTS sca.seat_occupancy (
    seat_id UUID PRIMARY KEY REFERENCES sca.seats(id) ON DELETE CASCADE,
    zone_id INTEGER,
    visit_id UUID UNIQUE,
    since TIMESTAMPTZ NOT NULL
);

-- visits 변경 시 좌석 사용 현황 자동 반영
CREATE OR REPLACE FUNCTION sca.sync_seat_occupancy()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
BEGIN
    DELETE FROM sca.seat_occupancy WHERE visit_id = NEW.id;
    IF NEW.status = 'open' AND NEW.seat_id IS NOT NULL THEN
        INSERT INTO sca.seat_occupancy (seat_id, zone_id, visit_id, since)
        VALUES (NEW.seat_id, NEW.zone_id, NEW.id, NEW.check_in_at)
        ON CONFLICT (seat_id) DO UPDATE
            SET zone_id = EXCLUDED.zone_id, visit_id = EXCLUDED.visit_id, since = EXCLUDED.since;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_sca_sync_seat_occupancy ON sca.visits;
CREATE TRIGGER trg_sca_sync_seat_occupancy
    AFTER INSERT OR UPDATE OF status, seat_id ON sca.visits
    FOR EACH ROW EXECUTE FUNCTION sca.sync_seat_occupancy();

-- 출결 확정 기록: 하루가 끝나면 그날 판정 결과를 저장 (이후 세션 설정·학년반이 바뀌어도 과거 통계 유지)
--   학생 × 날짜 × 세션 묶음 1줄. 만들기·고치기는 서버 함수(11-2)만 함
CREATE TABLE IF NOT EXISTS sca.attendance_daily (
    id BIGSERIAL PRIMARY KEY,
    report_date DATE NOT NULL,
    zone_id INTEGER NOT NULL,
    group_key TEXT NOT NULL,
    group_name TEXT,
    group_start TIMESTAMPTZ,
    group_end TIMESTAMPTZ,
    core_start TIMESTAMPTZ,
    core_end TIMESTAMPTZ,
    student_id UUID NOT NULL,
    student_name TEXT,
    student_code TEXT,
    grade INTEGER,
    class_number INTEGER,
    student_number INTEGER,
    is_valid BOOLEAN NOT NULL,
    invalid_reason TEXT,
    is_late BOOLEAN,
    is_early_leave BOOLEAN,
    first_check_in TIMESTAMPTZ,
    last_check_out TIMESTAMPTZ,
    study_minutes NUMERIC NOT NULL DEFAULT 0,
    visit_count INTEGER,
    has_manual BOOLEAN,
    academic_year INTEGER,          -- 학년도 (운영 기간 기준, 기간 밖이면 3월 시작 학년도)
    period_no INTEGER,              -- 운영 기간 번호 (방학이면 NULL)
    period_name TEXT,
    semester SMALLINT,              -- 1 / 2 (방학이면 NULL)
    finalized_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_sca_attendance_daily UNIQUE (report_date, zone_id, group_key, student_id)
);
CREATE INDEX IF NOT EXISTS idx_sca_attendance_daily_student ON sca.attendance_daily (student_id, report_date);
CREATE INDEX IF NOT EXISTS idx_sca_attendance_daily_year ON sca.attendance_daily (academic_year, semester, report_date);

-- 퇴실 누락 스트라이크 해제 기록 (관리자). 해제하면 그 운영 기간의 스트라이크를 해제 시각 이후부터 다시 셈
CREATE TABLE IF NOT EXISTS sca.strike_releases (
    id BIGSERIAL PRIMARY KEY,
    student_id UUID NOT NULL REFERENCES sca.profiles_student(id) ON DELETE CASCADE,
    period_start DATE NOT NULL,            -- 해제한 운영 기간 (operation_quarters.start_date)
    reason TEXT NOT NULL,
    released_by UUID,
    released_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sca_strike_releases_student ON sca.strike_releases (student_id, period_start);

-- 감독 교사 명단 (학년도별). 엑셀로 처음 올리고 이후 화면에서 수정 (수정할 때마다 사유 기록)
--   재직 기간: 빈칸 = 계속 근무. 2학기 두 칸이 모두 비면 2학기 재직. 근무하지 않는 학기는 sN_leave = TRUE ('휴직')
CREATE TABLE IF NOT EXISTS sca.duty_teachers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    academic_year INTEGER NOT NULL,
    seq INTEGER,
    name TEXT NOT NULL,
    department TEXT,
    birth_year INTEGER,                         -- 나이순 정렬용 (생년월일 중 태어난 해만 저장)
    s1_start DATE,
    s1_end DATE,
    s1_leave BOOLEAN NOT NULL DEFAULT FALSE,
    s2_start DATE,
    s2_end DATE,
    s2_leave BOOLEAN NOT NULL DEFAULT FALSE,
    preferred_days TEXT[] NOT NULL DEFAULT '{}',    -- 희망 요일 (여러 개 가능)
    unavailable_days TEXT[] NOT NULL DEFAULT '{}',  -- 불가 요일 (절대 배정 안 함)
    opt_out BOOLEAN NOT NULL DEFAULT FALSE,          -- 감독 비희망 (배정 대상 제외)
    memo TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sca_duty_teachers_year ON sca.duty_teachers (academic_year, seq);

-- 감독 명단·감독표 변경 기록 (관리자, 사유 필수)
CREATE TABLE IF NOT EXISTS sca.duty_change_log (
    id BIGSERIAL PRIMARY KEY,
    academic_year INTEGER,
    target TEXT NOT NULL,                       -- teacher / assignment / import
    target_id UUID,
    action TEXT NOT NULL,                       -- add / edit / delete / import / ...
    summary TEXT,                               -- 사람이 읽는 한 줄 요약
    detail JSONB,
    reason TEXT NOT NULL,
    changed_by UUID,
    changed_by_name TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sca_duty_change_log_year ON sca.duty_change_log (academic_year, changed_at DESC);

-- 감독표 (기존 supervision_assignments 를 넓혀 씀): 날짜 × 학습 공간 × 세션 묶음마다 1명
--   duty_teacher_id/supervisor_name: 배정된 교사 / signer_*: 실제 서명한 교사 (교사끼리 바꾼 경우 다름)
--   감독 횟수는 서명했으면 실제 서명자, 아니면 배정된 교사로 셈
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS academic_year INTEGER;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS group_key TEXT;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS group_name TEXT;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS slot_start TIMESTAMPTZ;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS slot_end TIMESTAMPTZ;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS duty_teacher_id UUID REFERENCES sca.duty_teachers(id) ON DELETE SET NULL;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS signer_name TEXT;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS signer_teacher_id UUID REFERENCES sca.duty_teachers(id) ON DELETE SET NULL;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS signed_at TIMESTAMPTZ;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS source TEXT;   -- auto / manual / handover / none
-- 감독 없음: 관리자가 '이 칸은 감독 없이 운영'으로 정함 (배정 없음·미서명으로 세지 않음, 자동 배정이 채우지 않음)
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS no_duty BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE sca.supervision_assignments ADD COLUMN IF NOT EXISTS no_duty_reason TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_sca_supervision_slot
    ON sca.supervision_assignments (date, zone_id, group_key) WHERE group_key IS NOT NULL;

-- 확정을 마친 날짜 (기록이 없는 날도 표시 → 다시 계산하지 않음)
CREATE TABLE IF NOT EXISTS sca.attendance_days (
    report_date DATE NOT NULL,
    zone_id INTEGER NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    finalized_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (report_date, zone_id)
);


-- ── 5. 권한 (RLS) ──────────────────────────────────────────────────
GRANT ALL ON ALL TABLES    IN SCHEMA sca TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA sca TO anon, authenticated, service_role;

-- 교사/관리자 판별 (ggomsuite public.profiles 기준)
CREATE OR REPLACE FUNCTION sca.is_staff()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sca AS $$
    SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role IN ('admin', 'teacher')
    );
$$;
CREATE OR REPLACE FUNCTION sca.is_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, sca AS $$
    SELECT auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin'
    );
$$;

DO $$
DECLARE t TEXT;
BEGIN
    -- 모두 RLS 켜고 기존 정책 정리
    FOREACH t IN ARRAY ARRAY[
        'session_groups', 'kiosks', 'kiosk_signals', 'qr_tokens', 'scan_passes',
        'student_devices', 'device_changes', 'visits', 'seat_occupancy', 'session_date_overrides',
        'attendance_daily', 'attendance_days', 'strike_releases', 'duty_teachers', 'duty_change_log'
    ] LOOP
        EXECUTE format('ALTER TABLE sca.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS "sca public access" ON sca.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "sca public read" ON sca.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "sca staff read" ON sca.%I', t);
        EXECUTE format('DROP POLICY IF EXISTS "sca admin write" ON sca.%I', t);
    END LOOP;
END $$;

-- 세션 묶음: 기존 꼼스카 설정 테이블과 동일 (관리 화면에서 직접 편집)
CREATE POLICY "sca public access" ON sca.session_groups FOR ALL TO public USING (true) WITH CHECK (true);
-- 읽기 전용 공개 (비밀 정보 없음): 좌석 사용 현황, 키오스크 스캔 신호
CREATE POLICY "sca public read" ON sca.seat_occupancy FOR SELECT TO public USING (true);
CREATE POLICY "sca public read" ON sca.kiosk_signals  FOR SELECT TO public USING (true);
-- 날짜별 세션 조정: 누구나 읽기, 관리자만 쓰기
CREATE POLICY "sca public read" ON sca.session_date_overrides FOR SELECT TO public USING (true);
CREATE POLICY "sca admin write" ON sca.session_date_overrides FOR ALL TO authenticated
    USING (sca.is_admin()) WITH CHECK (sca.is_admin());
-- 교사/관리자만 읽기: 방문 기록, 기기 변경 기록, 키오스크 목록, 휴대폰 묶음
CREATE POLICY "sca staff read" ON sca.visits          FOR SELECT TO authenticated USING (sca.is_staff());
CREATE POLICY "sca staff read" ON sca.device_changes  FOR SELECT TO authenticated USING (sca.is_staff());
CREATE POLICY "sca staff read" ON sca.kiosks          FOR SELECT TO authenticated USING (sca.is_staff());
CREATE POLICY "sca staff read" ON sca.student_devices FOR SELECT TO authenticated USING (sca.is_staff());
CREATE POLICY "sca staff read" ON sca.attendance_daily FOR SELECT TO authenticated USING (sca.is_staff());
CREATE POLICY "sca staff read" ON sca.attendance_days  FOR SELECT TO authenticated USING (sca.is_staff());
CREATE POLICY "sca staff read" ON sca.strike_releases  FOR SELECT TO authenticated USING (sca.is_staff());
-- 감독 명단·변경 기록: 교사·관리자만 읽기, 쓰기는 서버 함수(관리자)로만
CREATE POLICY "sca staff read" ON sca.duty_teachers    FOR SELECT TO authenticated USING (sca.is_staff());
CREATE POLICY "sca staff read" ON sca.duty_change_log  FOR SELECT TO authenticated USING (sca.is_staff());
-- qr_tokens, scan_passes: 정책 없음 = 외부 접근 완전 차단 (서버 함수만 사용)
-- parent_sign_requests, kiosk_alerts: 정책 없음 = 외부 접근 완전 차단 (서버 함수만 사용)
DO $$
BEGIN
    ALTER TABLE sca.parent_sign_requests ENABLE ROW LEVEL SECURITY;
    ALTER TABLE sca.kiosk_alerts ENABLE ROW LEVEL SECURITY;
END $$;

-- 학생 명단(applicant_pool): 휴대폰 번호·서명이 있으므로 교사·관리자만 직접 읽고 씀
--   학생·학부모 로그인과 서약은 서버 함수(web_login · web_pledge · identify_student)로만 처리
ALTER TABLE sca.applicant_pool ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sca public access" ON sca.applicant_pool;
DROP POLICY IF EXISTS "sca staff all" ON sca.applicant_pool;
CREATE POLICY "sca staff all" ON sca.applicant_pool FOR ALL TO authenticated
    USING (sca.is_staff()) WITH CHECK (sca.is_staff());

-- 사전 신청 링크 · 사전 신청 · 지난 기간 보관: 교사·관리자만 (학생은 서버 함수로만)
ALTER TABLE sca.apply_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE sca.term_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE sca.pledge_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sca staff read" ON sca.apply_links;
DROP POLICY IF EXISTS "sca staff all" ON sca.term_applications;
DROP POLICY IF EXISTS "sca staff all" ON sca.pledge_history;
CREATE POLICY "sca staff read" ON sca.apply_links FOR SELECT TO authenticated USING (sca.is_staff());
CREATE POLICY "sca staff all" ON sca.term_applications FOR ALL TO authenticated
    USING (sca.is_staff()) WITH CHECK (sca.is_staff());
CREATE POLICY "sca staff all" ON sca.pledge_history FOR ALL TO authenticated
    USING (sca.is_staff()) WITH CHECK (sca.is_staff());

-- 특정일 참가 사전조사: 교사·관리자만 (학생은 서버 함수로만)
ALTER TABLE sca.day_surveys ENABLE ROW LEVEL SECURITY;
ALTER TABLE sca.day_survey_responses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sca staff all" ON sca.day_surveys;
DROP POLICY IF EXISTS "sca staff all" ON sca.day_survey_responses;
CREATE POLICY "sca staff all" ON sca.day_surveys FOR ALL TO authenticated
    USING (sca.is_staff()) WITH CHECK (sca.is_staff());
CREATE POLICY "sca staff all" ON sca.day_survey_responses FOR ALL TO authenticated
    USING (sca.is_staff()) WITH CHECK (sca.is_staff());


-- ── 6. 운영 규칙 값 ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sca.checkin_rules()
RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object(
        'entry_lead_minutes',    130,   -- 입실: 묶음 시작 2시간 10분 전부터
        'exit_grace_minutes',    10,    -- 퇴실: 묶음 종료 10분 후까지
        'token_ttl_seconds',     70,    -- QR 토큰 유효 시간 (1분 갱신 + 여유)
        'token_overlap_seconds', 5,     -- 새 QR 발급 시 이전 QR 유예 시간
        'pass_ttl_seconds',      180,   -- 스캔 후 입·퇴실 완료까지 3분
        'device_cooldown_days',  7,     -- 휴대폰 변경 제한 기간
        'attach_gap_minutes',    10,    -- 특별 세션이 묶음 앞·뒤 10분 이내면 그 묶음에 이어 붙임
        'strike_limit',          3,     -- 운영 기간 안 퇴실 누락(하루 1회로 셈) 3회째 → 다음 날부터 그 기간 이용 제한
        'first_use_pass_ttl_seconds', 300   -- QR 첫 이용(오픈채팅방 안내·서약·서명)은 스캔 후 5분
    );
$$;


-- ── 7. 날짜별 세션 묶음 시간표 ──────────────────────────────────────
-- 7-1. 그날 실제로 운영하는 세션 목록
--   휴무일이면 아무 세션도 없음
--   특별 세션: 그 날짜에만 운영
--   일반 세션: '날짜별 조정'이 있으면 그것을 따르고, 없으면 운영 분기 기간 안에서만 요일 기본값을 따름
--             (방학 등 분기 밖에서는 조정으로 켠 세션·특별 세션만 운영)
CREATE OR REPLACE FUNCTION sca.day_sessions(p_date DATE, p_zone_id INTEGER)
RETURNS TABLE (
    session_id INTEGER,
    session_name TEXT,
    group_id INTEGER,
    group_name TEXT,
    start_time TIME,
    end_time TIME,
    is_one_off BOOLEAN
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    WITH operating AS (
        SELECT NOT EXISTS (
                   SELECT 1 FROM sca.operation_exceptions e
                   WHERE e.exception_date = p_date AND (e.zone_id = p_zone_id OR e.zone_id IS NULL)
               ) AS is_open,
               EXISTS (
                   SELECT 1 FROM sca.operation_quarters q
                   WHERE q.start_date IS NOT NULL AND q.end_date IS NOT NULL
                     AND p_date BETWEEN q.start_date AND q.end_date
               ) AS in_quarter
    )
    SELECT s.id,
           s.name,
           CASE WHEN s.one_off_date IS NULL THEN s.group_id END,
           CASE WHEN s.one_off_date IS NULL THEN g.name END,
           s.start_time,
           s.end_time,
           s.one_off_date IS NOT NULL
    FROM sca.sessions s
    LEFT JOIN sca.session_groups g ON g.id = s.group_id
    CROSS JOIN operating
    WHERE operating.is_open
      AND s.zone_id = p_zone_id
      AND CASE
              WHEN s.one_off_date IS NOT NULL THEN s.one_off_date = p_date
              ELSE COALESCE(
                  (SELECT o.is_active FROM sca.session_date_overrides o
                   WHERE o.session_id = s.id AND o.override_date = p_date),
                  operating.in_quarter AND EXISTS (
                      SELECT 1 FROM sca.session_operating_days d
                      WHERE d.session_id = s.id AND d.is_active
                        AND d.day_of_week = EXTRACT(DOW FROM p_date)::INT
                  )
              )
          END
    ORDER BY s.start_time;
$$;

-- 7-2. 그날의 세션 묶음 (입·퇴실 단위)
--   특별 세션은 일반 묶음의 [중간 쉬는 시간 > 종료 후 10분 이내 > 시작 전 10분 이내] 순으로 이어 붙음 (없으면 단독)
--   core_start/core_end : 원래 묶음 시간 → 지각·조퇴 판단 기준
--   group_start/group_end: 특별 세션까지 포함한 시간 → 입실 가능 시작·퇴실 마감 기준
DROP FUNCTION IF EXISTS sca.session_group_windows(DATE, INTEGER);
CREATE FUNCTION sca.session_group_windows(p_date DATE, p_zone_id INTEGER)
RETURNS TABLE (
    group_key TEXT,
    group_name TEXT,
    session_ids INTEGER[],
    group_start TIMESTAMPTZ,
    group_end TIMESTAMPTZ,
    entry_open TIMESTAMPTZ,
    exit_close TIMESTAMPTZ,
    core_start TIMESTAMPTZ,
    core_end TIMESTAMPTZ,
    has_extension BOOLEAN
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    WITH rules AS (
        SELECT (sca.checkin_rules()->>'entry_lead_minutes')::INT AS lead_min,
               (sca.checkin_rules()->>'exit_grace_minutes')::INT AS grace_min,
               (sca.checkin_rules()->>'attach_gap_minutes')::INT AS gap_min
    ),
    ds AS (
        SELECT d.*,
               (p_date + d.start_time) AT TIME ZONE 'Asia/Seoul' AS s_start,
               (p_date + d.end_time)   AT TIME ZONE 'Asia/Seoul' AS s_end
        FROM sca.day_sessions(p_date, p_zone_id) d
    ),
    base AS (   -- 일반 세션으로 이루어진 원래 묶음
        SELECT COALESCE('g' || ds.group_id::TEXT, 's' || ds.session_id::TEXT) AS gkey,
               COALESCE(MIN(ds.group_name), MIN(ds.session_name)) AS gname,
               MIN(ds.s_start) AS b_start,
               MAX(ds.s_end) AS b_end
        FROM ds WHERE NOT ds.is_one_off
        GROUP BY 1
    ),
    attach AS ( -- 특별 세션 → 붙을 묶음
        SELECT o.session_id AS o_id,
               (SELECT b.gkey FROM base b
                WHERE (o.s_start >= b.b_start AND o.s_end <= b.b_end)
                   OR (o.s_start >= b.b_end AND o.s_start <= b.b_end + make_interval(mins => r.gap_min))
                   OR (o.s_end <= b.b_start AND o.s_end >= b.b_start - make_interval(mins => r.gap_min))
                ORDER BY CASE WHEN o.s_start >= b.b_start AND o.s_end <= b.b_end THEN 0
                              WHEN o.s_start >= b.b_end THEN 1 ELSE 2 END,
                         b.b_start
                LIMIT 1) AS gkey
        FROM ds o CROSS JOIN rules r
        WHERE o.is_one_off
    ),
    alls AS (
        SELECT ds.session_id, ds.s_start, ds.s_end,
               CASE WHEN ds.is_one_off THEN COALESCE(a.gkey, 's' || ds.session_id::TEXT)
                    ELSE COALESCE('g' || ds.group_id::TEXT, 's' || ds.session_id::TEXT) END AS gkey,
               CASE WHEN ds.is_one_off AND a.gkey IS NULL THEN ds.session_name END AS solo_name
        FROM ds LEFT JOIN attach a ON a.o_id = ds.session_id
    ),
    grouped AS (
        SELECT alls.gkey,
               COALESCE(MIN(b.gname), MIN(alls.solo_name)) AS gname,
               ARRAY_AGG(alls.session_id ORDER BY alls.s_start) AS ids,
               MIN(alls.s_start) AS g_start,
               MAX(alls.s_end) AS g_end,
               COALESCE(MIN(b.b_start), MIN(alls.s_start)) AS c_start,
               COALESCE(MAX(b.b_end), MAX(alls.s_end)) AS c_end
        FROM alls LEFT JOIN base b ON b.gkey = alls.gkey
        GROUP BY alls.gkey
    )
    SELECT g.gkey, g.gname, g.ids, g.g_start, g.g_end,
           g.g_start - make_interval(mins => r.lead_min),
           g.g_end   + make_interval(mins => r.grace_min),
           g.c_start, g.c_end,
           (g.g_start < g.c_start OR g.g_end > g.c_end)
    FROM grouped g CROSS JOIN rules r
    ORDER BY g.g_start;
$$;

-- 7-3. 지각·조퇴 판단 (원래 묶음 시간 기준, 특별 세션만 이용한 학생은 표시하지 않음)
CREATE OR REPLACE FUNCTION sca.judge_late(p_in TIMESTAMPTZ, p_core_start TIMESTAMPTZ, p_core_end TIMESTAMPTZ, p_group_end TIMESTAMPTZ)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
    SELECT p_in > p_core_start
       AND NOT (p_group_end > p_core_end
                AND p_in >= p_core_end - make_interval(mins => (sca.checkin_rules()->>'attach_gap_minutes')::INT));
$$;
CREATE OR REPLACE FUNCTION sca.judge_early_leave(p_out TIMESTAMPTZ, p_core_start TIMESTAMPTZ, p_core_end TIMESTAMPTZ, p_group_start TIMESTAMPTZ)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
    SELECT p_out < p_core_end
       AND NOT (p_group_start < p_core_start
                AND p_out <= p_core_start + make_interval(mins => (sca.checkin_rules()->>'attach_gap_minutes')::INT));
$$;

-- 7-4. 특별 세션 등록 (관리자). 그날 운영하는 세션과 1초라도 겹치면 거부 (맞닿는 것은 허용)
--  p_duty_separate: 묶음 앞뒤에 이어 붙을 때 감독을 따로 정할지 (FALSE = 그 묶음 감독이 이어서 맡음)
DROP FUNCTION IF EXISTS sca.add_one_off_session(INTEGER, DATE, TEXT, TIME, TIME, TEXT);
CREATE OR REPLACE FUNCTION sca.add_one_off_session(
    p_zone_id INTEGER, p_date DATE, p_name TEXT, p_start TIME, p_end TIME, p_reason TEXT DEFAULT NULL,
    p_duty_separate BOOLEAN DEFAULT FALSE
)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_conflict TEXT;
    v_id INTEGER;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 등록할 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_name), '') = '' THEN RAISE EXCEPTION '세션 이름을 입력하세요.'; END IF;
    IF p_date IS NULL THEN RAISE EXCEPTION '날짜를 선택하세요.'; END IF;
    IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start THEN
        RAISE EXCEPTION '종료 시각은 시작 시각보다 늦어야 합니다. (자정을 넘길 수 없습니다)';
    END IF;
    IF EXISTS (SELECT 1 FROM sca.operation_exceptions e
               WHERE e.exception_date = p_date AND (e.zone_id = p_zone_id OR e.zone_id IS NULL)) THEN
        RAISE EXCEPTION '%은(는) 전체 휴무일이라 특별 세션을 등록할 수 없습니다.', p_date;
    END IF;

    -- 같은 공간에 동시에 등록하는 경우 차례로 처리
    PERFORM pg_advisory_xact_lock(hashtext('sca_one_off_session'), p_zone_id);

    SELECT string_agg(format('%s(%s~%s)', d.session_name, to_char(d.start_time, 'HH24:MI'), to_char(d.end_time, 'HH24:MI')),
                      ', ' ORDER BY d.start_time)
      INTO v_conflict
    FROM sca.day_sessions(p_date, p_zone_id) d
    WHERE d.start_time < p_end AND d.end_time > p_start;
    IF v_conflict IS NOT NULL THEN
        RAISE EXCEPTION '그날 운영하는 세션과 시간이 겹칩니다: %', v_conflict;
    END IF;

    INSERT INTO sca.sessions (zone_id, name, start_time, end_time, one_off_date, one_off_reason, duty_separate)
    VALUES (p_zone_id, TRIM(p_name), p_start, p_end, p_date, NULLIF(TRIM(COALESCE(p_reason, '')), ''), COALESCE(p_duty_separate, FALSE))
    RETURNING id INTO v_id;
    RETURN v_id;
END;
$$;

-- 7-4b. 이어 붙은 특별 세션의 감독 방식 바꾸기 (시간만 연장 ↔ 감독 따로)
--   '시간만 연장'으로 바꾸면 따로 만든 감독 칸('x' + 세션 id)은 서명 전이면 지움 (서명했으면 기록으로 남김)
CREATE OR REPLACE FUNCTION sca.one_off_set_duty_separate(p_session_id INTEGER, p_separate BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE s sca.sessions%ROWTYPE;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 바꿀 수 있습니다.'; END IF;
    SELECT * INTO s FROM sca.sessions WHERE id = p_session_id AND one_off_date IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION '특별 세션을 찾을 수 없습니다.'; END IF;
    UPDATE sca.sessions SET duty_separate = COALESCE(p_separate, FALSE) WHERE id = p_session_id;
    IF NOT COALESCE(p_separate, FALSE) THEN
        DELETE FROM sca.supervision_assignments a
        WHERE a.date = s.one_off_date AND a.zone_id = s.zone_id AND a.group_key = 'x' || s.id
          AND a.signature_url IS NULL AND a.signed_at IS NULL;
    END IF;
END;
$$;

-- 7-5. 그날 일반 세션을 켤 때 특별 세션과 겹치면 거부
CREATE OR REPLACE FUNCTION sca.check_override_overlap()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_s sca.sessions%ROWTYPE;
    v_conflict TEXT;
BEGIN
    IF NOT NEW.is_active THEN RETURN NEW; END IF;
    SELECT * INTO v_s FROM sca.sessions WHERE id = NEW.session_id;
    SELECT string_agg(format('%s(%s~%s)', o.name, to_char(o.start_time, 'HH24:MI'), to_char(o.end_time, 'HH24:MI')), ', ')
      INTO v_conflict
    FROM sca.sessions o
    WHERE o.zone_id = v_s.zone_id AND o.one_off_date = NEW.override_date AND o.id <> v_s.id
      AND o.start_time < v_s.end_time AND o.end_time > v_s.start_time;
    IF v_conflict IS NOT NULL THEN
        RAISE EXCEPTION '''%'' 세션은 그날 특별 세션 %와(과) 시간이 겹쳐 켤 수 없습니다.', v_s.name, v_conflict;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_sca_override_overlap ON sca.session_date_overrides;
CREATE TRIGGER trg_sca_override_overlap
    BEFORE INSERT OR UPDATE ON sca.session_date_overrides
    FOR EACH ROW EXECUTE FUNCTION sca.check_override_overlap();

-- 방문의 퇴실 마감 시각 (입실 시각이 속한 묶음들 중 가장 늦은 퇴실 마감)
--   어떤 경우에도 입실한 날 24:00(다음 날 00:00, 한국 시각)을 넘지 않음
CREATE OR REPLACE FUNCTION sca.visit_deadline(p_check_in TIMESTAMPTZ, p_zone_id INTEGER)
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT LEAST(
        COALESCE(
            (SELECT MAX(w.exit_close)
             FROM sca.session_group_windows((p_check_in AT TIME ZONE 'Asia/Seoul')::DATE, p_zone_id) w
             WHERE p_check_in BETWEEN w.entry_open AND w.exit_close),
            p_check_in + INTERVAL '12 hours'
        ),
        (((p_check_in AT TIME ZONE 'Asia/Seoul')::DATE + 1)::TIMESTAMP) AT TIME ZONE 'Asia/Seoul'
    );
$$;

-- 퇴실 마감이 지난 '재실 중' 기록을 퇴실 누락(무효)으로 닫기
CREATE OR REPLACE FUNCTION sca.close_stale_visits(p_zone_id INTEGER DEFAULT NULL, p_student_id UUID DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE v_count INTEGER;
BEGIN
    UPDATE sca.visits v
    SET status = 'no_checkout', updated_at = NOW()
    WHERE v.status = 'open'
      AND (p_zone_id IS NULL OR v.zone_id = p_zone_id)
      AND (p_student_id IS NULL OR v.student_id = p_student_id)
      AND NOW() > sca.visit_deadline(v.check_in_at, v.zone_id);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

-- 서버 자동 정리 (키오스크가 꺼져 있어도 동작, 맨 아래 pg_cron 예약으로 10분마다 실행)
--   ① 퇴실 마감이 지난 '재실 중' 기록 → 퇴실 누락(스트라이크) + 좌석 반환 (늦어도 00:00 기준)
--   ② 지난 날짜 출결 확정 (밀린 날만)
CREATE OR REPLACE FUNCTION sca.auto_cleanup()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE v_closed INTEGER; z RECORD;
BEGIN
    v_closed := sca.close_stale_visits(NULL, NULL);
    FOR z IN SELECT id FROM sca.zones WHERE is_active LOOP
        BEGIN
            PERFORM sca._finalize_pending(z.id, 7);
        EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'sca.auto_cleanup: % 공간 출결 확정 실패: %', z.id, SQLERRM;
        END;
    END LOOP;
    RETURN v_closed;
END;
$$;


-- ── 8. 키오스크 함수 ───────────────────────────────────────────────
-- 8-1. 키오스크 등록 (관리자만). 반환된 secret 은 태블릿에만 저장되며 다시 볼 수 없습니다.
CREATE OR REPLACE FUNCTION sca.kiosk_register(p_name TEXT, p_zone_id INTEGER)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public, extensions AS $$
DECLARE
    v_secret TEXT := encode(extensions.gen_random_bytes(32), 'hex');
    v_id UUID;
BEGIN
    IF NOT sca.is_admin() THEN
        RAISE EXCEPTION '관리자만 키오스크를 등록할 수 있습니다.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM sca.zones WHERE id = p_zone_id) THEN
        RAISE EXCEPTION '학습 공간을 찾을 수 없습니다.';
    END IF;

    INSERT INTO sca.kiosks (name, zone_id, secret_hash, created_by)
    VALUES (COALESCE(NULLIF(btrim(p_name), ''), '키오스크'), p_zone_id,
            encode(extensions.digest(v_secret, 'sha256'), 'hex'), auth.uid())
    RETURNING id INTO v_id;

    INSERT INTO sca.kiosk_signals (kiosk_id) VALUES (v_id) ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('kiosk_id', v_id, 'secret', v_secret);
END;
$$;

-- 8-2. 키오스크 사용 중지/재사용 (관리자만)
CREATE OR REPLACE FUNCTION sca.kiosk_set_active(p_kiosk_id UUID, p_active BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
BEGIN
    IF NOT sca.is_admin() THEN
        RAISE EXCEPTION '관리자만 변경할 수 있습니다.';
    END IF;
    UPDATE sca.kiosks SET is_active = p_active WHERE id = p_kiosk_id;
END;
$$;

-- 8-2b. 키오스크 이름 변경 / 삭제 (관리자). 삭제는 사용 중지된 키오스크만
CREATE OR REPLACE FUNCTION sca.kiosk_rename(p_kiosk_id UUID, p_name TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 변경할 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_name), '') = '' THEN RAISE EXCEPTION '이름을 입력하세요.'; END IF;
    UPDATE sca.kiosks SET name = TRIM(p_name) WHERE id = p_kiosk_id;
    IF NOT FOUND THEN RAISE EXCEPTION '키오스크를 찾을 수 없습니다.'; END IF;
END;
$fn$;

CREATE OR REPLACE FUNCTION sca.kiosk_delete(p_kiosk_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 삭제할 수 있습니다.'; END IF;
    IF EXISTS (SELECT 1 FROM sca.kiosks WHERE id = p_kiosk_id AND is_active) THEN
        RAISE EXCEPTION '사용 중인 키오스크는 삭제할 수 없습니다. 먼저 사용 중지하세요.';
    END IF;
    DELETE FROM sca.kiosks WHERE id = p_kiosk_id;   -- QR·진행권·신호는 함께 삭제, 입·퇴실 기록은 유지
END;
$fn$;

-- 등록된 휴대폰 삭제 (관리자만, 한 명씩)
--   휴대폰 분실·고장 등: 지우면 학생이 QR + 본인 확인으로 바로 다시 등록 (7일 제한 없음)
--   서약·서명·출석 기록·등록 번호는 그대로, '휴대폰 변경 기록'에 관리자 삭제로 남김
CREATE OR REPLACE FUNCTION sca.staff_device_delete(p_student_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    v_device TEXT;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 삭제할 수 있습니다.'; END IF;
    DELETE FROM sca.student_devices WHERE student_id = p_student_id RETURNING device_id INTO v_device;
    IF v_device IS NULL THEN RAISE EXCEPTION '등록된 휴대폰이 없습니다. (이미 지워졌을 수 있습니다)'; END IF;
    INSERT INTO sca.device_changes (student_id, old_device_id, new_device_id, action, actor)
    VALUES (p_student_id, v_device, NULL, 'admin_delete', sca._duty_actor_name());
END;
$fn$;

-- 8-3. 새 QR 토큰 발급 (태블릿이 1분마다, 그리고 스캔 신호를 받을 때마다 호출)
--   p_status: 태블릿이 보내는 기기 상태 (선택)
DROP FUNCTION IF EXISTS sca.kiosk_issue_token(UUID, TEXT);
CREATE OR REPLACE FUNCTION sca.kiosk_issue_token(p_kiosk_id UUID, p_secret TEXT, p_status JSONB DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public, extensions AS $$
DECLARE
    k sca.kiosks%ROWTYPE;
    v_token TEXT := encode(extensions.gen_random_bytes(24), 'hex');
    v_expires TIMESTAMPTZ := NOW() + make_interval(secs => (sca.checkin_rules()->>'token_ttl_seconds')::INT);
BEGIN
    SELECT * INTO k FROM sca.kiosks WHERE id = p_kiosk_id;
    IF NOT FOUND OR k.secret_hash <> encode(extensions.digest(COALESCE(p_secret, ''), 'sha256'), 'hex') THEN
        RAISE EXCEPTION '등록되지 않은 키오스크입니다. 관리자에게 다시 등록을 요청하세요.';
    END IF;
    IF NOT k.is_active THEN
        RAISE EXCEPTION '사용이 중지된 키오스크입니다.';
    END IF;

    UPDATE sca.kiosks SET last_seen_at = NOW(), last_status = COALESCE(p_status, last_status) WHERE id = k.id;

    -- 이전 QR 은 짧은 유예 후 만료 (화면 교체 순간 스캔한 학생 보호)
    UPDATE sca.qr_tokens
    SET expires_at = LEAST(expires_at, NOW() + make_interval(secs => (sca.checkin_rules()->>'token_overlap_seconds')::INT))
    WHERE kiosk_id = k.id AND used_at IS NULL;

    -- 오래된 토큰/진행권 정리
    DELETE FROM sca.qr_tokens  WHERE kiosk_id = k.id AND created_at < NOW() - INTERVAL '1 day';
    DELETE FROM sca.scan_passes WHERE kiosk_id = k.id AND created_at < NOW() - INTERVAL '1 day';

    -- 퇴실 마감이 지난 재실 기록 정리 (좌석 반환) - 키오스크가 켜져 있으면 1분마다 실행됨
    PERFORM sca.close_stale_visits(k.zone_id, NULL);

    -- 지난 날짜 출결 확정 (밀린 날이 있을 때만 실제 작업, 한 번에 최대 7일)
    PERFORM sca._finalize_pending(k.zone_id, 7);

    INSERT INTO sca.qr_tokens (token, kiosk_id, zone_id, expires_at)
    VALUES (v_token, k.id, k.zone_id, v_expires);

    RETURN jsonb_build_object(
        'token', v_token,
        'expires_at', v_expires,
        'server_time', NOW(),
        'kiosk_name', k.name,
        'zone_id', k.zone_id,
        'zone_name', (SELECT name FROM sca.zones WHERE id = k.zone_id),
        -- 최근 90초 안의 알림 (학부모 동의가 없어 막힌 학생 등 → 감독 교사가 태블릿에서 확인)
        'alerts', (SELECT COALESCE(jsonb_agg(a.payload || jsonb_build_object('id', a.id, 'at', a.created_at) ORDER BY a.id), '[]'::jsonb)
                   FROM sca.kiosk_alerts a WHERE a.kiosk_id = k.id AND a.created_at > NOW() - INTERVAL '90 seconds')
    );
END;
$$;


-- 8-4. 키오스크 운영 시간표 (태블릿이 1분마다 호출)
--   QR은 '입·퇴실 가능 시간'(그날 각 묶음의 입실 시작 ~ 퇴실 마감)에만 발급하고,
--   그 밖의 시간에는 다음 입실 시작 시각을 보여 줌. 쉬는 동안에도 작동 신호·밀린 정리는 여기서 처리
CREATE OR REPLACE FUNCTION sca.kiosk_schedule(p_kiosk_id UUID, p_secret TEXT, p_status JSONB DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public, extensions AS $fn$
DECLARE
    k sca.kiosks%ROWTYPE;
    v_today DATE := (NOW() AT TIME ZONE 'Asia/Seoul')::DATE;
    v_windows JSONB;
    v_next TIMESTAMPTZ;
    v_next_name TEXT;
    v_term_next JSONB;
    v_closed BOOLEAN;
    i INTEGER;
BEGIN
    SELECT * INTO k FROM sca.kiosks WHERE id = p_kiosk_id;
    IF NOT FOUND OR k.secret_hash <> encode(extensions.digest(COALESCE(p_secret, ''), 'sha256'), 'hex') THEN
        RAISE EXCEPTION '등록되지 않은 키오스크입니다. 관리자에게 다시 등록을 요청하세요.';
    END IF;
    IF NOT k.is_active THEN
        RAISE EXCEPTION '사용이 중지된 키오스크입니다.';
    END IF;

    UPDATE sca.kiosks SET last_seen_at = NOW(), last_status = COALESCE(p_status, last_status) WHERE id = k.id;
    PERFORM sca.close_stale_visits(k.zone_id, NULL);
    PERFORM sca._finalize_pending(k.zone_id, 7);
    PERFORM sca._term_sync();     -- 새 운영 기간이 시작됐으면 지난 등록 보관 (키오스크가 켜져 있으면 1분마다 확인)
    v_closed := sca._term_closed();

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'name', w.group_name, 'entry_open', w.entry_open, 'exit_close', w.exit_close,
               'core_start', w.core_start, 'core_end', w.core_end, 'group_end', w.group_end
           ) ORDER BY w.group_start), '[]'::jsonb)
      INTO v_windows
    FROM sca.session_group_windows(v_today, k.zone_id) w;

    -- 다음 입실 시작 (오늘부터 14일 안)
    FOR i IN 0..14 LOOP
        SELECT w.entry_open, w.group_name INTO v_next, v_next_name
        FROM sca.session_group_windows(v_today + i, k.zone_id) w
        WHERE w.entry_open > NOW()
        ORDER BY w.entry_open
        LIMIT 1;
        EXIT WHEN v_next IS NOT NULL;
    END LOOP;

    -- 운영 기간 사이의 빈 날: QR 을 띄우지 않고 다음 운영 기간의 첫 입실 시작을 안내
    v_term_next := sca._next_term();
    IF v_closed THEN
        v_windows := '[]'::jsonb;
        v_next := NULL;
        v_next_name := NULL;
        IF v_term_next IS NOT NULL THEN
            FOR i IN 0..14 LOOP
                SELECT w.entry_open, w.group_name INTO v_next, v_next_name
                FROM sca.session_group_windows((v_term_next->>'start_date')::DATE + i, k.zone_id) w
                WHERE w.entry_open > NOW()
                ORDER BY w.entry_open
                LIMIT 1;
                EXIT WHEN v_next IS NOT NULL;
            END LOOP;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'server_time', NOW(),
        'kiosk_name', k.name,
        'zone_name', (SELECT name FROM sca.zones WHERE id = k.zone_id),
        'windows', v_windows,
        'next_open', v_next,
        'next_name', v_next_name,
        'term_closed', v_closed,
        'next_term', v_term_next
    );
END;
$fn$;


-- ── 8-9. 학부모 동의 · 포털 대조 도우미 (2026-12) ─────────────────────
-- 휴대폰 번호 → 숫자만 (10으로 시작하는 10자리는 앞에 0을 붙임, 포털과 같은 규칙)
CREATE OR REPLACE FUNCTION sca._clean_phone(p TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN d ~ '^10[0-9]{8}$' THEN '0' || d ELSE d END
    FROM (SELECT regexp_replace(COALESCE(p, ''), '\D', '', 'g') AS d) x;
$$;

-- 포털(통합 시스템 학생 명단) 대조
--   in_portal  : 이 학번의 재학생이 포털에 있음
--   name_match : 그 재학생의 이름(해시)이 같음
--   graduate   : 같은 이름의 졸업생(포털에서 졸업 처리, 학번 9자리 = 대입학년도 + 졸업 당시 학번)
--   student_phone_hash / parent_phone_hash : 포털에 등록된 번호의 해시 (학번 기준)
--   포털 표가 없거나 읽을 수 없으면 available = FALSE (대조 없이 통과)
CREATE OR REPLACE FUNCTION sca._portal_lookup(p_code TEXT, p_name TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public, extensions AS $$
DECLARE
    v_hash TEXT := encode(extensions.digest(btrim(normalize(COALESCE(p_name, ''), NFC)), 'sha256'), 'hex');
    v_found BOOLEAN := FALSE;
    v_name_hash TEXT;
    v_sph TEXT;
    v_pph TEXT;
    v_grad BOOLEAN := FALSE;
BEGIN
    BEGIN
        SELECT e.name_hash, e.student_phone_hash, e.parent_phone_hash
          INTO v_name_hash, v_sph, v_pph
        FROM public.enrolled_students e
        WHERE e.student_code = p_code AND e.is_enrolled = TRUE AND COALESCE(e.status, '') <> 'rejected'
        ORDER BY (e.name_hash = v_hash) DESC NULLS LAST
        LIMIT 1;
        v_found := FOUND;

        SELECT EXISTS (
            SELECT 1 FROM public.enrolled_students e
            WHERE e.is_enrolled = FALSE AND e.name_hash = v_hash
              AND (e.student_code = p_code OR (length(e.student_code) = 9 AND right(e.student_code, 5) = p_code))
        ) INTO v_grad;
    EXCEPTION WHEN undefined_table OR undefined_column OR invalid_schema_name THEN
        RETURN jsonb_build_object('available', FALSE, 'in_portal', NULL, 'name_match', NULL, 'graduate', FALSE);
    END;

    RETURN jsonb_build_object(
        'available', TRUE,
        'in_portal', v_found,
        'name_match', v_found AND COALESCE(v_name_hash, '') = v_hash,
        -- 지금도 같은 이름의 재학생이면 졸업생으로 보지 않음
        'graduate', v_grad AND NOT (v_found AND COALESCE(v_name_hash, '') = v_hash),
        'student_phone_hash', NULLIF(v_sph, ''),
        'parent_phone_hash', NULLIF(v_pph, '')
    );
END;
$$;

-- 포털 번호 해시와 같은 규칙의 해시
CREATE OR REPLACE FUNCTION sca._phone_hash(p TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = sca, public, extensions AS $$
    SELECT CASE WHEN sca._clean_phone(p) = '' THEN '' ELSE encode(extensions.digest(sca._clean_phone(p), 'sha256'), 'hex') END;
$$;

-- ── 교사 이용자 (교사 그룹) ────────────────────────────────────────
--   학번 't' + 내선번호 (예: t731), 전화번호는 휴대폰 또는 내선형(0XX-XXX-XXXX)
--   환경 설정의 '교사 그룹 사용'(configs.teacher_group = {"enabled": true})을 켰을 때만 이용 가능
CREATE OR REPLACE FUNCTION sca._is_teacher_code(p TEXT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
    SELECT regexp_replace(lower(COALESCE(p, '')), '[\s-]', '', 'g') ~ '^t[0-9]{1,6}$';
$$;

-- 입력한 학번 정리: 교사는 't' + 숫자, 학생은 숫자만
CREATE OR REPLACE FUNCTION sca._code_key(p TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN sca._is_teacher_code(p) THEN 't' ELSE '' END || regexp_replace(COALESCE(p, ''), '\D', '', 'g');
$$;

CREATE OR REPLACE FUNCTION sca._teacher_group_enabled()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT COALESCE((SELECT CASE WHEN jsonb_typeof(value) = 'object' THEN (value->>'enabled')::BOOLEAN END
                     FROM sca.configs WHERE key = 'teacher_group'), FALSE);
$$;

-- 교사 학번인데 교사 그룹을 쓰지 않으면 막음
CREATE OR REPLACE FUNCTION sca._teacher_gate(p_code TEXT)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
BEGIN
    IF sca._is_teacher_code(p_code) AND NOT sca._teacher_group_enabled() THEN
        RAISE EXCEPTION '지금은 교사 이용을 받지 않습니다. 관리자에게 문의하세요.';
    END IF;
END;
$$;

-- 전화번호 형식: 휴대폰(01로 시작 10~11자리), 교사는 내선형(0으로 시작 9~11자리)도 허용
CREATE OR REPLACE FUNCTION sca._phone_ok(p_clean TEXT, p_teacher BOOLEAN DEFAULT FALSE)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
    SELECT (COALESCE(p_clean, '') ~ '^01[0-9]{8,9}$')
        OR (COALESCE(p_teacher, FALSE) AND COALESCE(p_clean, '') ~ '^0[0-9]{8,10}$');
$$;

-- 학부모 동의 상태
--   blocked = 학부모 동의가 필요한 학생인데 동의가 없고, 학생 서명한 날·임시 허용 날짜가 모두 지남 → QR 입실 불가
CREATE OR REPLACE FUNCTION sca.parent_consent_state(p_app sca.applicant_pool)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
    v_today DATE := (NOW() AT TIME ZONE 'Asia/Seoul')::DATE;
    v_done BOOLEAN := COALESCE(p_app.parent_signature, '') <> '' OR p_app.parent_consent_method = 'paper';
    v_required BOOLEAN := COALESCE(p_app.parent_consent_required, FALSE) AND NOT sca._is_teacher_code(p_app.student_id);   -- 교사는 학부모 동의 없음
    v_temp BOOLEAN := p_app.temp_allow_until IS NOT NULL AND v_today <= p_app.temp_allow_until;
    -- 학생 서명한 날 (사전 신청 학생은 처음 입실하는 날, 입실 전까지는 grace_pending)
    v_pending BOOLEAN := COALESCE(p_app.consent_grace_pending, FALSE) AND p_app.consent_grace_date IS NULL;
    v_grace BOOLEAN := (p_app.consent_grace_date IS NOT NULL AND v_today <= p_app.consent_grace_date) OR v_pending;
BEGIN
    RETURN jsonb_build_object(
        'required', v_required,
        'done', v_done,
        'method', CASE WHEN v_done THEN COALESCE(p_app.parent_consent_method, 'electronic') END,
        'grace_date', COALESCE(p_app.consent_grace_date, CASE WHEN v_pending THEN v_today END),
        'grace_pending', v_pending,
        'grace_today', v_required AND NOT v_done AND v_grace,
        'temp_until', p_app.temp_allow_until,
        'temp_active', v_required AND NOT v_done AND v_temp,
        'blocked', v_required AND NOT v_done AND NOT v_grace AND NOT v_temp
    );
END;
$$;

CREATE OR REPLACE FUNCTION sca._parent_block(p_student_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT COALESCE((SELECT sca.parent_consent_state(a) FROM sca.applicant_pool a WHERE a.id = p_student_id),
                    jsonb_build_object('required', FALSE, 'done', FALSE, 'blocked', FALSE));
$$;

-- 키오스크 알림 남기기 + 태블릿에 '새로 확인' 신호
CREATE OR REPLACE FUNCTION sca._kiosk_alert(p_kiosk_id UUID, p_payload JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
BEGIN
    IF p_kiosk_id IS NULL THEN RETURN; END IF;
    DELETE FROM sca.kiosk_alerts WHERE created_at < NOW() - INTERVAL '1 day';
    INSERT INTO sca.kiosk_alerts (kiosk_id, payload) VALUES (p_kiosk_id, p_payload);
    INSERT INTO sca.kiosk_signals (kiosk_id, last_scan_at) VALUES (p_kiosk_id, NOW())
    ON CONFLICT (kiosk_id) DO UPDATE SET last_scan_at = EXCLUDED.last_scan_at;
END;
$$;

-- 학부모 서명 링크 만들기 (7일 유효, 여러 번 만들어도 모두 유효)
--   p_quarter_id 가 있으면 사전 신청(term_applications)에 대한 서명, 없으면 지금 학생 등록에 대한 서명
DROP FUNCTION IF EXISTS sca._parent_sign_token(UUID);
CREATE OR REPLACE FUNCTION sca._parent_sign_token(p_app_id UUID, p_quarter_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public, extensions AS $$
DECLARE
    v_token TEXT := encode(extensions.gen_random_bytes(18), 'hex');
    v_exp TIMESTAMPTZ := NOW() + INTERVAL '7 days';
    v_target TEXT := CASE WHEN p_quarter_id IS NULL THEN 'pool' ELSE 'apply' END;
    a sca.applicant_pool%ROWTYPE;
    q sca.operation_quarters%ROWTYPE;
BEGIN
    SELECT * INTO a FROM sca.applicant_pool WHERE id = p_app_id;
    IF NOT FOUND THEN RAISE EXCEPTION '학생을 찾을 수 없습니다.'; END IF;
    IF p_quarter_id IS NOT NULL THEN
        SELECT * INTO q FROM sca.operation_quarters WHERE id = p_quarter_id;
    END IF;
    DELETE FROM sca.parent_sign_requests WHERE expires_at < NOW() - INTERVAL '30 days';
    INSERT INTO sca.parent_sign_requests (token_hash, applicant_id, expires_at, term_id, target)
    VALUES (encode(extensions.digest(v_token, 'sha256'), 'hex'), a.id, v_exp, COALESCE(p_quarter_id, a.term_id), v_target);
    RETURN jsonb_build_object(
        'token', v_token,
        'expires_at', v_exp,
        'kind', v_target,
        'grace_date', CASE WHEN v_target = 'pool'
                           THEN COALESCE(a.consent_grace_date, CASE WHEN a.consent_grace_pending THEN (NOW() AT TIME ZONE 'Asia/Seoul')::DATE END) END,
        'term_name', CASE WHEN q.id IS NOT NULL THEN sca._term_name(q) END,
        'term_start', q.start_date,
        'student_name', a.name,
        'student_code', a.student_id
    );
END;

$$;

-- 학생 명단 행 → 화면용 사용자 정보 (학생·학부모 로그인)
CREATE OR REPLACE FUNCTION sca._web_user(a sca.applicant_pool, p_role TEXT)
RETURNS JSONB LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'id', a.id, 'name', a.name, 'full_name', a.name, 'student_id', a.student_id,
        'phone_number', a.phone_number, 'role', p_role, 'status', a.status,
        'pledge_accepted', a.pledge_accepted, 'parent_consent', sca.parent_consent_state(a)
    );
$$;


-- ── 8-10. 이용 기간 · 사전 신청 도우미 (2026-12) ──────────────────────
CREATE OR REPLACE FUNCTION sca._term_name(q sca.operation_quarters)
RETURNS TEXT LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(TRIM(q.quarter_name), ''), q.quarter || '번 기간');
$$;

-- 오늘이 속한 운영 기간 (없으면 id 가 NULL)
CREATE OR REPLACE FUNCTION sca._current_term()
RETURNS sca.operation_quarters LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT q.* FROM sca.operation_quarters q
    WHERE q.start_date IS NOT NULL AND q.end_date IS NOT NULL
      AND (NOW() AT TIME ZONE 'Asia/Seoul')::DATE BETWEEN q.start_date AND q.end_date
    ORDER BY q.start_date DESC
    LIMIT 1;
$$;

-- 운영 기간을 쓰는지 (날짜가 들어간 기간이 하나라도 있으면, 기간 사이의 빈 날은 이용 불가)
CREATE OR REPLACE FUNCTION sca._terms_in_use()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT EXISTS (SELECT 1 FROM sca.operation_quarters WHERE start_date IS NOT NULL AND end_date IS NOT NULL);
$$;

-- 기간 사이의 빈 날이라 이용할 수 없는지
CREATE OR REPLACE FUNCTION sca._term_closed()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT sca._terms_in_use() AND (sca._current_term()).id IS NULL;
$$;

-- 다음 운영 기간 (안내용)
CREATE OR REPLACE FUNCTION sca._next_term()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT jsonb_build_object('id', q.id, 'name', sca._term_name(q), 'start_date', q.start_date, 'end_date', q.end_date)
    FROM sca.operation_quarters q
    WHERE q.start_date IS NOT NULL AND q.end_date IS NOT NULL
      AND q.start_date > (NOW() AT TIME ZONE 'Asia/Seoul')::DATE
    ORDER BY q.start_date
    LIMIT 1;
$$;

-- 이용 기간 안내: in_use(기간을 쓰는지) / current(오늘이 속한 기간) / next(다음 기간)
CREATE OR REPLACE FUNCTION sca._term_info()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE t sca.operation_quarters%ROWTYPE;
BEGIN
    t := sca._current_term();
    RETURN jsonb_build_object(
        'in_use', sca._terms_in_use(),
        'current', CASE WHEN t.id IS NULL THEN NULL
                        ELSE jsonb_build_object('id', t.id, 'name', sca._term_name(t), 'start_date', t.start_date, 'end_date', t.end_date) END,
        'next', sca._next_term()
    );
END;
$$;

-- 사전 신청을 쓰는지 (운영 기간 설정 화면의 켜고 끄기: configs.pre_apply = {"enabled": true})
CREATE OR REPLACE FUNCTION sca._pre_apply_enabled()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT COALESCE((SELECT CASE WHEN jsonb_typeof(value) = 'object' THEN (value->>'enabled')::BOOLEAN END
                     FROM sca.configs WHERE key = 'pre_apply'), FALSE);
$$;

-- 사전 신청 학생이 처음 입실한 날 = 학부모 서명 없이 이용하는 날
CREATE OR REPLACE FUNCTION sca._start_grace(p_student UUID)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = sca, public AS $$
    UPDATE sca.applicant_pool
    SET consent_grace_date = (NOW() AT TIME ZONE 'Asia/Seoul')::DATE, consent_grace_pending = FALSE
    WHERE id = p_student AND consent_grace_pending AND consent_grace_date IS NULL;
$$;

-- 새 운영 기간이 시작되면 지난 기간 등록을 보관하고 비움
--   QR·웹 로그인·키오스크(1분마다)·학생 관리 화면이 부를 때마다 확인하고, 할 일이 없으면 바로 끝남
--   · 출석 기록·이용 제한(3회 누락)은 그대로
--   · 지난 등록(서약·서명·휴대폰 번호·학부모 동의)은 pledge_history 에 보관, 등록 휴대폰은 해제
--   · 그 기간에 사전 신청한 학생은 신청 내용을 이번 기간 등록으로 옮김
CREATE OR REPLACE FUNCTION sca._term_sync()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    t sca.operation_quarters%ROWTYPE;
    v_start TIMESTAMPTZ;
    n INTEGER := 0;
BEGIN
    t := sca._current_term();
    IF t.id IS NULL THEN RETURN 0; END IF;      -- 기간 사이의 빈 날에는 그대로 둠
    IF NOT EXISTS (SELECT 1 FROM sca.applicant_pool WHERE role = 'student' AND term_id IS DISTINCT FROM t.id)
       AND NOT EXISTS (SELECT 1 FROM sca.term_applications WHERE quarter_id = t.id AND promoted_at IS NULL) THEN
        RETURN 0;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('sca_term_sync'));
    v_start := t.start_date::TIMESTAMP AT TIME ZONE 'Asia/Seoul';

    -- 1) 기간 표시가 없는 학생(이 기능 전부터 쓰던 학생·새로 넣은 학생)
    --    이번 기간 안에 등록했거나 등록한 적이 없으면 → 이번 기간 등록으로 봄 (그 전에 등록했으면 아래에서 보관 후 새로 등록)
    UPDATE sca.applicant_pool a SET term_id = t.id
    WHERE a.role = 'student' AND a.term_id IS NULL
      AND COALESCE(a.pledged_at, (SELECT d.bound_at FROM sca.student_devices d WHERE d.student_id = a.id), NOW()) >= v_start;

    -- 2) 지난 기간 등록 보관
    INSERT INTO sca.pledge_history (applicant_id, term_id, term_name, term_start, term_end, data)
    SELECT a.id, a.term_id, CASE WHEN q.id IS NOT NULL THEN sca._term_name(q) ELSE '이전 기간' END, q.start_date, q.end_date,
           jsonb_build_object(
               'phone_number', a.phone_number, 'phone_verified', a.phone_verified,
               'pledge_accepted', a.pledge_accepted, 'privacy_accepted', a.privacy_accepted, 'pledged_at', a.pledged_at,
               'student_signature', a.student_signature, 'parent_signature', a.parent_signature,
               'parent_consent_required', a.parent_consent_required, 'consent_grace_date', a.consent_grace_date,
               'parent_consent_method', a.parent_consent_method, 'parent_signed_at', a.parent_signed_at,
               'parent_phone_verified', a.parent_phone_verified, 'parent_paper_at', a.parent_paper_at,
               'parent_paper_by', a.parent_paper_by, 'parent_paper_photo', a.parent_paper_photo,
               'temp_allow_until', a.temp_allow_until, 'temp_allow_by', a.temp_allow_by,
               'registered_via', a.registered_via)
    FROM sca.applicant_pool a
    LEFT JOIN sca.operation_quarters q ON q.id = a.term_id
    WHERE a.role = 'student' AND a.term_id IS DISTINCT FROM t.id
      AND (COALESCE(a.pledge_accepted, FALSE) OR COALESCE(a.phone_number, '') <> ''
           OR COALESCE(a.student_signature, '') <> '' OR COALESCE(a.parent_signature, '') <> ''
           OR a.parent_consent_method IS NOT NULL);

    -- 3) 등록 휴대폰 해제 + 지난 등록의 학부모 서명 링크 정리
    DELETE FROM sca.student_devices d USING sca.applicant_pool a
     WHERE d.student_id = a.id AND a.role = 'student' AND a.term_id IS DISTINCT FROM t.id;
    DELETE FROM sca.parent_sign_requests r USING sca.applicant_pool a
     WHERE r.applicant_id = a.id AND r.target = 'pool' AND a.term_id IS DISTINCT FROM t.id;

    -- 4) 등록 정보를 비우고 이번 기간으로
    UPDATE sca.applicant_pool
    SET phone_number = NULL, phone_verified = NULL, pledge_accepted = FALSE, privacy_accepted = FALSE, pledged_at = NULL,
        student_signature = NULL, parent_signature = NULL, parent_consent_required = FALSE, consent_grace_date = NULL,
        consent_grace_pending = FALSE, parent_consent_method = NULL, parent_signed_at = NULL, parent_phone_verified = NULL,
        parent_paper_at = NULL, parent_paper_by = NULL, parent_paper_photo = NULL, temp_allow_until = NULL, temp_allow_by = NULL,
        registered_via = NULL, term_id = t.id, updated_at = NOW()
    WHERE role = 'student' AND term_id IS DISTINCT FROM t.id;
    GET DIAGNOSTICS n = ROW_COUNT;

    -- 5) 사전 신청 → 이번 기간 등록 (휴대폰은 첫 QR 때 번호 확인 후 등록, 학부모 서명이 없으면 처음 입실한 날 하루만 이용)
    UPDATE sca.applicant_pool a
    SET phone_number = ta.phone_number, phone_verified = ta.phone_verified,
        pledge_accepted = TRUE, privacy_accepted = TRUE, pledged_at = ta.created_at,
        student_signature = ta.student_signature, parent_signature = ta.parent_signature,
        parent_consent_method = ta.parent_consent_method, parent_signed_at = ta.parent_signed_at,
        parent_phone_verified = ta.parent_phone_verified,
        parent_consent_required = TRUE, consent_grace_date = NULL,
        consent_grace_pending = COALESCE(ta.parent_signature, '') = '',
        registered_via = 'apply', updated_at = NOW()
    FROM sca.term_applications ta
    WHERE ta.applicant_id = a.id AND ta.quarter_id = t.id AND ta.promoted_at IS NULL
      AND a.term_id = t.id AND NOT COALESCE(a.pledge_accepted, FALSE);
    UPDATE sca.term_applications SET promoted_at = NOW() WHERE quarter_id = t.id AND promoted_at IS NULL;
    UPDATE sca.parent_sign_requests SET target = 'pool' WHERE target = 'apply' AND term_id = t.id;
    RETURN n;
END;
$$;

-- 운영 기간 · 사전 신청 기간 확인 (저장할 때, 한 번에 여러 기간을 바꿔도 다 바뀐 뒤에 확인)
--   · 운영 기간끼리 겹치면 안 됨
--   · 사전 신청 기간은 시작일·마감일을 모두 넣고, 그 운영 기간이 시작하기 전에 끝나야 함
CREATE OR REPLACE FUNCTION sca._check_quarter_dates()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    r sca.operation_quarters%ROWTYPE;
    o sca.operation_quarters%ROWTYPE;
BEGIN
    SELECT * INTO r FROM sca.operation_quarters WHERE id = NEW.id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF r.start_date IS NOT NULL AND r.end_date IS NOT NULL THEN
        IF r.end_date < r.start_date THEN
            RAISE EXCEPTION '''%'' 의 끝나는 날이 시작하는 날보다 앞입니다.', sca._term_name(r);
        END IF;
        SELECT * INTO o FROM sca.operation_quarters x
        WHERE x.id <> r.id AND x.start_date IS NOT NULL AND x.end_date IS NOT NULL
          AND x.start_date <= r.end_date AND x.end_date >= r.start_date
        ORDER BY x.start_date LIMIT 1;
        IF FOUND THEN
            RAISE EXCEPTION '운영 기간이 겹칩니다: ''%''(% ~ %) 와 ''%''(% ~ %)',
                sca._term_name(r), r.start_date, r.end_date, sca._term_name(o), o.start_date, o.end_date;
        END IF;
    END IF;
    IF (r.apply_start IS NULL) <> (r.apply_end IS NULL) THEN
        RAISE EXCEPTION '''%'' 의 사전 신청 시작일과 마감일을 모두 넣으세요.', sca._term_name(r);
    END IF;
    IF r.apply_start IS NOT NULL THEN
        IF r.apply_end < r.apply_start THEN
            RAISE EXCEPTION '''%'' 의 사전 신청 마감일이 시작일보다 앞입니다.', sca._term_name(r);
        END IF;
        IF r.start_date IS NULL THEN
            RAISE EXCEPTION '''%'' 의 운영 기간 날짜를 먼저 넣으세요.', sca._term_name(r);
        END IF;
        IF r.apply_end >= r.start_date THEN
            RAISE EXCEPTION '''%'' 의 사전 신청은 운영 기간이 시작하기 전(% 이전)에 끝나야 합니다.', sca._term_name(r), r.start_date;
        END IF;
    END IF;
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_sca_quarter_dates ON sca.operation_quarters;
CREATE CONSTRAINT TRIGGER trg_sca_quarter_dates
    AFTER INSERT OR UPDATE ON sca.operation_quarters
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION sca._check_quarter_dates();


-- ── 9. 학생 휴대폰 함수 ────────────────────────────────────────────
-- 9-1. (내부) 진행권 확인
CREATE OR REPLACE FUNCTION sca._get_pass(p_pass_id UUID, p_device_id TEXT)
RETURNS sca.scan_passes LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE p sca.scan_passes%ROWTYPE;
BEGIN
    SELECT * INTO p FROM sca.scan_passes WHERE id = p_pass_id FOR UPDATE;
    IF NOT FOUND OR p.device_id <> COALESCE(p_device_id, '') THEN
        RAISE EXCEPTION '유효하지 않은 접근입니다. 태블릿의 QR을 다시 스캔하세요.';
    END IF;
    IF p.used_at IS NOT NULL THEN
        RAISE EXCEPTION '이미 처리되었습니다. 태블릿의 QR을 다시 스캔하세요.';
    END IF;
    IF p.expires_at < NOW() THEN
        RAISE EXCEPTION '시간이 초과되었습니다(3분). 태블릿의 QR을 다시 스캔하세요.';
    END IF;
    RETURN p;
END;
$$;

-- 9-2. (내부) 현재 상태 → 다음 화면 결정
--   mode: identify(본인 확인 필요) / check_in(좌석 선택) / check_out(퇴실 확인) / not_open(입실 시간 아님)
CREATE OR REPLACE FUNCTION sca._scan_state(p_pass sca.scan_passes)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_student UUID;
    v_stale INTEGER := 0;
    v_open RECORD;
    v_today DATE := (NOW() AT TIME ZONE 'Asia/Seoul')::DATE;
    v_windows JSONB;
    v_can_enter BOOLEAN;
    v_base JSONB;
    v_w RECORD;
    v_app sca.applicant_pool%ROWTYPE;
    v_parent JSONB;
    v_closed BOOLEAN := sca._term_closed();
BEGIN
    SELECT student_id INTO v_student FROM sca.student_devices WHERE device_id = p_pass.device_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'name', w.group_name, 'group_start', w.group_start, 'group_end', w.group_end,
               'entry_open', w.entry_open, 'exit_close', w.exit_close,
               'core_start', w.core_start, 'core_end', w.core_end, 'has_extension', w.has_extension) ORDER BY w.group_start), '[]'::jsonb),
           COALESCE(bool_or(NOW() BETWEEN w.entry_open AND w.group_end), FALSE)
      INTO v_windows, v_can_enter
    FROM sca.session_group_windows(v_today, p_pass.zone_id) w;

    v_base := jsonb_build_object(
        'pass_id', p_pass.id,
        'pass_expires_at', p_pass.expires_at,
        'server_time', NOW(),
        'zone', jsonb_build_object('id', p_pass.zone_id, 'name', (SELECT name FROM sca.zones WHERE id = p_pass.zone_id)),
        'windows', v_windows,
        'term', sca._term_info()
    );

    IF v_student IS NULL THEN
        -- 운영 기간 사이의 빈 날에는 새로 등록하지 않음
        IF v_closed THEN
            RETURN v_base || jsonb_build_object('mode', 'no_term', 'student', NULL);
        END IF;
        RETURN v_base || jsonb_build_object('mode', 'identify', 'student', NULL);
    END IF;

    v_stale := sca.close_stale_visits(NULL, v_student);

    v_base := v_base || jsonb_build_object(
        'stale_closed', v_stale,
        'strike', sca.strike_status(v_student),
        'student', (SELECT jsonb_build_object('id', ps.id, 'name', ps.full_name, 'student_code', ps.username, 'grade', ps.grade)
                    FROM sca.profiles_student ps WHERE ps.id = v_student)
    );

    SELECT v.id, v.check_in_at, v.zone_id, COALESCE(st.display_number, st.seat_number) AS seat_label
      INTO v_open
    FROM sca.visits v LEFT JOIN sca.seats st ON st.id = v.seat_id
    WHERE v.student_id = v_student AND v.status = 'open';

    IF FOUND THEN
        -- 입실할 때 들어간 묶음 (원래 묶음 시간으로 '지금 나가면 조퇴인지' 판단)
        SELECT * INTO v_w
        FROM sca.session_group_windows((v_open.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE, v_open.zone_id) gw
        WHERE v_open.check_in_at BETWEEN gw.entry_open AND gw.exit_close
        ORDER BY gw.group_start LIMIT 1;
        RETURN v_base || jsonb_build_object(
            'mode', 'check_out',
            'open_visit', jsonb_build_object('id', v_open.id, 'check_in_at', v_open.check_in_at,
                                             'seat_label', v_open.seat_label,
                                             'deadline', sca.visit_deadline(v_open.check_in_at, v_open.zone_id),
                                             'group_name', v_w.group_name,
                                             'group_start', v_w.group_start,
                                             'core_end', v_w.core_end,
                                             -- 세션 시작 전: 지금 나가고 다시 오지 않으면 출석 인정 안 됨 (세션 참여 없음)
                                             'before_start', v_w.group_key IS NOT NULL AND NOW() < v_w.group_start,
                                             'early_leave', CASE WHEN v_w.group_key IS NULL THEN FALSE
                                                                 ELSE sca.judge_early_leave(NOW(), v_w.core_start, v_w.core_end, v_w.group_start) END));
    END IF;

    -- 운영 기간 사이의 빈 날은 이용 불가 (퇴실은 위에서 이미 허용)
    IF v_closed THEN
        RETURN v_base || jsonb_build_object('mode', 'no_term');
    END IF;

    -- 퇴실 누락 3회 → 이용 제한 (퇴실은 위에서 이미 허용)
    IF COALESCE((v_base->'strike'->>'banned')::BOOLEAN, FALSE) THEN
        RETURN v_base || jsonb_build_object('mode', 'banned');
    END IF;

    SELECT * INTO v_app FROM sca.applicant_pool WHERE id = v_student;

    -- 졸업생은 이용 불가 (포털에서 졸업 처리된 학생, 퇴실은 위에서 이미 허용)
    IF FOUND AND COALESCE((sca._portal_lookup(v_app.student_id, v_app.name)->>'graduate')::BOOLEAN, FALSE) THEN
        RETURN v_base || jsonb_build_object('mode', 'graduate');
    END IF;

    -- 학부모 동의 (새로 등록한 학생만): 학생 서명한 날·임시 허용 기간이 지났는데 동의가 없으면 입실 불가
    v_parent := sca._parent_block(v_student);
    v_base := v_base || jsonb_build_object('parent_consent', v_parent);
    IF COALESCE((v_parent->>'blocked')::BOOLEAN, FALSE) THEN
        PERFORM sca._kiosk_alert(p_pass.kiosk_id, jsonb_build_object(
            'type', 'parent_consent', 'name', v_app.name, 'student_code', v_app.student_id));
        RETURN v_base || jsonb_build_object('mode', 'parent_blocked');
    END IF;

    IF NOT v_can_enter THEN
        RETURN v_base || jsonb_build_object('mode', 'not_open');
    END IF;

    RETURN v_base || jsonb_build_object('mode', 'check_in');
END;
$$;

-- 9-3. QR 스캔 (휴대폰이 QR 주소를 열면 가장 먼저 호출)
CREATE OR REPLACE FUNCTION sca.scan_qr(p_token TEXT, p_device_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    t sca.qr_tokens%ROWTYPE;
    p sca.scan_passes%ROWTYPE;
BEGIN
    IF p_device_id IS NULL OR length(p_device_id) < 16 THEN
        RAISE EXCEPTION '기기 정보를 확인할 수 없습니다. 기본 브라우저로 다시 스캔하세요.';
    END IF;

    SELECT * INTO t FROM sca.qr_tokens WHERE token = p_token FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION '유효하지 않은 QR입니다. 태블릿 화면의 QR을 직접 스캔하세요.';
    END IF;
    IF t.used_at IS NOT NULL THEN
        RAISE EXCEPTION '이미 사용된 QR입니다. 태블릿에 새로 표시된 QR을 스캔하세요.';
    END IF;
    IF t.expires_at < NOW() THEN
        RAISE EXCEPTION 'QR 유효 시간이 지났습니다. 태블릿에 새로 표시된 QR을 스캔하세요.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM sca.kiosks WHERE id = t.kiosk_id AND is_active) THEN
        RAISE EXCEPTION '사용이 중지된 키오스크입니다.';
    END IF;

    -- 1회용: 즉시 사용 처리 + 키오스크에 "새 QR 표시" 신호
    UPDATE sca.qr_tokens SET used_at = NOW() WHERE token = t.token;
    INSERT INTO sca.kiosk_signals (kiosk_id, last_scan_at) VALUES (t.kiosk_id, NOW())
    ON CONFLICT (kiosk_id) DO UPDATE SET last_scan_at = EXCLUDED.last_scan_at;

    INSERT INTO sca.scan_passes (kiosk_id, zone_id, device_id, expires_at)
    VALUES (t.kiosk_id, t.zone_id, p_device_id,
            NOW() + make_interval(secs => (sca.checkin_rules()->>'pass_ttl_seconds')::INT))
    RETURNING * INTO p;

    -- 새 운영 기간이 시작됐으면 지난 등록 보관 (등록 휴대폰도 해제되어 처음 QR 처럼 다시 등록)
    PERFORM sca._term_sync();

    UPDATE sca.student_devices SET last_used_at = NOW() WHERE device_id = p_device_id;

    RETURN sca._scan_state(p);
END;
$$;

-- 9-4. 본인 확인 + 휴대폰 등록/변경 (처음 쓰는 휴대폰일 때)
--  QR 첫 이용(서약한 적 없고 휴대폰을 한 번도 등록한 적 없는 학생)
--   1) p_consent 없이 부르면 아무것도 저장하지 않고 {need_consent: true} 를 돌려주고, 진행 시간을 5분으로 늘림
--      (화면: 오픈채팅방 안내 → 이용 서약·개인정보 동의 → 학생 서명 → 학부모 서명 또는 서명 링크)
--   2) p_consent = TRUE + 학생 서명(p_student_sig) 으로 다시 부르면 서약 저장
--      학부모 서명(p_parent_sig)이 없으면 학부모 서명 링크를 만들어 'parent_link' 로 돌려줌
--      → 오늘은 이용 가능, 내일부터는 학부모 동의가 있어야 입실
--  휴대폰을 바꾼 학생(등록 기록이 있음)이나 이미 서약한 학생은 묻지 않음
--  처음 등록하는 휴대폰 번호는 포털에 등록된 학생 번호와 대조 (포털에 번호가 없으면 통과 + '미대조' 표시)
--  졸업생(9자리 학번, 포털에서 졸업 처리)은 이용 불가
DROP FUNCTION IF EXISTS sca.identify_student(UUID, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS sca.identify_student(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN);
CREATE OR REPLACE FUNCTION sca.identify_student(
    p_pass_id UUID, p_device_id TEXT, p_name TEXT, p_student_code TEXT, p_phone TEXT, p_consent BOOLEAN DEFAULT FALSE,
    p_student_sig TEXT DEFAULT NULL, p_parent_sig TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    p sca.scan_passes%ROWTYPE;
    v_raw TEXT := sca._code_key(p_student_code);
    v_code TEXT := CASE WHEN sca._is_teacher_code(p_student_code) THEN sca._code_key(p_student_code)
                        ELSE lpad(regexp_replace(COALESCE(p_student_code, ''), '\D', '', 'g'), 5, '0') END;
    v_teacher BOOLEAN := sca._is_teacher_code(p_student_code);
    v_name TEXT := regexp_replace(normalize(COALESCE(p_name, ''), NFC), '\s', '', 'g');
    v_phone TEXT := sca._clean_phone(p_phone);
    v_app sca.applicant_pool%ROWTYPE;
    v_dev sca.student_devices%ROWTYPE;          -- 이 휴대폰의 현재 등록
    v_old sca.student_devices%ROWTYPE;          -- 이 학생의 기존 휴대폰
    v_cooldown INTERVAL := make_interval(days => (sca.checkin_rules()->>'device_cooldown_days')::INT);
    v_last_change TIMESTAMPTZ;
    v_new_phone BOOLEAN;
    v_portal JSONB;
    v_verified BOOLEAN;
    v_exp TIMESTAMPTZ;
    v_extra JSONB := '{}'::jsonb;
BEGIN
    p := sca._get_pass(p_pass_id, p_device_id);

    PERFORM sca._term_sync();
    IF sca._term_closed() THEN
        RAISE EXCEPTION '지금은 스터디카페 이용 기간이 아닙니다.';
    END IF;

    IF length(v_raw) = 9 THEN
        RAISE EXCEPTION '졸업생은 스터디카페를 이용할 수 없습니다.';
    END IF;
    PERFORM sca._teacher_gate(v_raw);

    SELECT * INTO v_app FROM sca.applicant_pool a
    WHERE a.student_id = v_code
      AND a.role = 'student'
      AND regexp_replace(normalize(a.name, NFC), '\s', '', 'g') = v_name
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION '이름과 학번을 확인하세요. (스터디카페 학생 명단에 등록되어 있어야 합니다)';
    END IF;
    IF v_app.status <> 'approved' THEN
        RAISE EXCEPTION '아직 이용 승인이 되지 않았습니다. 담당 선생님께 문의하세요.';
    END IF;

    -- 교사 이용자는 포털 대조 없음
    v_portal := CASE WHEN v_teacher THEN '{}'::jsonb ELSE sca._portal_lookup(v_app.student_id, v_app.name) END;
    IF COALESCE((v_portal->>'graduate')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '졸업생은 스터디카페를 이용할 수 없습니다.';
    END IF;

    -- 교사가 등록한 학생은 휴대폰 번호가 없음 → 처음 QR 을 찍을 때 입력한 번호로 등록 (동의 뒤 저장)
    v_new_phone := sca._clean_phone(v_app.phone_number) = '';
    IF v_new_phone THEN
        IF NOT sca._phone_ok(v_phone, v_teacher) THEN
            RAISE EXCEPTION '휴대폰 번호를 확인하세요. (예: 01012345678)';
        END IF;
        -- 포털에 등록된 학생 번호와 대조 (포털에 번호가 없으면 대조 없이 통과)
        IF COALESCE(v_portal->>'student_phone_hash', '') <> '' THEN
            IF sca._phone_hash(v_phone) <> v_portal->>'student_phone_hash' THEN
                RAISE EXCEPTION '학교에 등록된 학생 휴대폰 번호와 다릅니다. 학생 본인 휴대폰 번호를 입력하세요.';
            END IF;
            v_verified := TRUE;
        ELSE
            v_verified := FALSE;
        END IF;
    ELSIF sca._clean_phone(v_app.phone_number) <> v_phone THEN
        RAISE EXCEPTION '등록된 휴대폰 번호와 다릅니다.%',
            CASE WHEN v_app.registered_via = 'apply' THEN ' (사전 신청 때 입력한 번호를 넣으세요)' ELSE '' END;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM sca.profiles_student WHERE id = v_app.id) THEN
        RAISE EXCEPTION '학생 정보가 준비되지 않았습니다. 담당 선생님께 문의하세요.';
    END IF;

    -- QR 첫 이용(이번 운영 기간 처음)이면 이용 서약·개인정보 동의 + 서명
    --   운영 기간을 쓰지 않을 때는 휴대폰을 바꾼 학생은 묻지 않음
    IF NOT COALESCE(v_app.pledge_accepted, FALSE)
       AND ((sca._current_term()).id IS NOT NULL
            OR NOT EXISTS (SELECT 1 FROM sca.device_changes dc WHERE dc.student_id = v_app.id)) THEN
        IF NOT COALESCE(p_consent, FALSE) THEN
            -- 오픈채팅방 가입·서약·서명에 시간이 걸리므로 진행 시간을 늘림 (스캔 시각부터 5분)
            UPDATE sca.scan_passes
               SET expires_at = GREATEST(expires_at, created_at + make_interval(secs => (sca.checkin_rules()->>'first_use_pass_ttl_seconds')::INT))
             WHERE id = p.id
            RETURNING expires_at INTO v_exp;
            RETURN jsonb_build_object('need_consent', TRUE, 'name', v_app.name, 'student_code', v_app.student_id, 'teacher', v_teacher,
                                      'pass_expires_at', v_exp, 'server_time', NOW());
        END IF;
        IF COALESCE(p_student_sig, '') !~ '^https?://' THEN
            RAISE EXCEPTION '학생 서명이 필요합니다.';
        END IF;
        UPDATE sca.applicant_pool
        SET pledge_accepted = TRUE, privacy_accepted = TRUE, pledged_at = NOW(),
            student_signature = p_student_sig,
            parent_consent_required = NOT v_teacher,
            consent_grace_date = (NOW() AT TIME ZONE 'Asia/Seoul')::DATE,
            parent_signature = CASE WHEN COALESCE(p_parent_sig, '') ~ '^https?://' THEN p_parent_sig ELSE parent_signature END,
            parent_signed_at = CASE WHEN COALESCE(p_parent_sig, '') ~ '^https?://' THEN NOW() ELSE parent_signed_at END,
            parent_consent_method = CASE WHEN COALESCE(p_parent_sig, '') ~ '^https?://' THEN 'onsite' ELSE parent_consent_method END,
            registered_via = 'qr',
            updated_at = NOW()
        WHERE id = v_app.id
        RETURNING * INTO v_app;
        -- 학부모 서명을 못 받았으면 학부모 서명 링크
        IF NOT v_teacher AND COALESCE(v_app.parent_signature, '') = '' AND COALESCE(v_app.parent_consent_method, '') <> 'paper' THEN
            v_extra := jsonb_build_object('parent_link', sca._parent_sign_token(v_app.id));
        END IF;
    END IF;
    IF v_new_phone THEN
        UPDATE sca.applicant_pool SET phone_number = v_phone, phone_verified = v_verified, updated_at = NOW() WHERE id = v_app.id;
    END IF;

    SELECT * INTO v_dev FROM sca.student_devices WHERE device_id = p_device_id;
    IF FOUND AND v_dev.student_id = v_app.id THEN
        RETURN sca._scan_state(p) || v_extra;   -- 이미 이 학생의 휴대폰
    END IF;

    -- 이 휴대폰이 최근 다른 학생으로 등록됨 → 7일 제한
    IF v_dev.device_id IS NOT NULL AND v_dev.bound_at > NOW() - v_cooldown THEN
        RAISE EXCEPTION '이 휴대폰은 최근 다른 학생으로 등록되어 % 이후에 변경할 수 있습니다.',
            to_char((v_dev.bound_at + v_cooldown) AT TIME ZONE 'Asia/Seoul', 'MM"월" DD"일" HH24:MI');
    END IF;

    -- 이 학생이 최근 휴대폰을 바꿈 → 7일 제한 (최초 등록은 제한 없음)
    SELECT * INTO v_old FROM sca.student_devices WHERE student_id = v_app.id;
    IF v_old.device_id IS NOT NULL THEN
        SELECT MAX(changed_at) INTO v_last_change FROM sca.device_changes
        WHERE student_id = v_app.id AND old_device_id IS NOT NULL AND COALESCE(action, '') <> 'admin_delete';
        IF v_last_change IS NOT NULL AND v_last_change > NOW() - v_cooldown THEN
            RAISE EXCEPTION '휴대폰 변경은 % 일에 한 번만 가능합니다. % 이후에 다시 시도하거나 감독 선생님께 수동 입실을 요청하세요.',
                (sca.checkin_rules()->>'device_cooldown_days'),
                to_char((v_last_change + v_cooldown) AT TIME ZONE 'Asia/Seoul', 'MM"월" DD"일" HH24:MI');
        END IF;
    END IF;

    -- 등록/변경 실행: 학생의 기존 휴대폰 해제, 이 휴대폰을 학생에게 연결
    DELETE FROM sca.student_devices WHERE student_id = v_app.id OR device_id = p_device_id;
    INSERT INTO sca.student_devices (device_id, student_id, bound_at, last_used_at)
    VALUES (p_device_id, v_app.id, NOW(), NOW());

    INSERT INTO sca.device_changes (student_id, old_device_id, new_device_id, previous_student_id, kiosk_id)
    VALUES (v_app.id, v_old.device_id, p_device_id, v_dev.student_id, p.kiosk_id);

    RETURN sca._scan_state(p) || v_extra;
END;
$$;

-- 9-5. 입실 (좌석 확정)
CREATE OR REPLACE FUNCTION sca.check_in(p_pass_id UUID, p_device_id TEXT, p_seat_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    p sca.scan_passes%ROWTYPE;
    v_student UUID;
    v_grade INTEGER;
    s sca.seats%ROWTYPE;
    w RECORD;
    v_visit UUID;
    v_allowed JSONB;
BEGIN
    p := sca._get_pass(p_pass_id, p_device_id);

    SELECT d.student_id,
           COALESCE(ps.grade, CASE WHEN ps.username ~ '^[1-3][0-9]{4}$' THEN substring(ps.username, 1, 1)::INT END)
      INTO v_student, v_grade
    FROM sca.student_devices d JOIN sca.profiles_student ps ON ps.id = d.student_id
    WHERE d.device_id = p_device_id;
    IF v_student IS NULL THEN
        RAISE EXCEPTION '본인 확인이 필요합니다. QR을 다시 스캔하세요.';
    END IF;

    PERFORM sca.close_stale_visits(NULL, v_student);
    IF EXISTS (SELECT 1 FROM sca.visits WHERE student_id = v_student AND status = 'open') THEN
        RAISE EXCEPTION '이미 입실 중입니다. 퇴실하려면 QR을 다시 스캔하세요.';
    END IF;
    IF COALESCE((sca.strike_status(v_student)->>'banned')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '퇴실 누락 3회로 이번 운영 기간 동안 이용이 제한되었습니다. 담당 선생님께 문의하세요.';
    END IF;
    IF COALESCE((sca._parent_block(v_student)->>'blocked')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '학부모 서명이 아직 도착하지 않아 입실할 수 없습니다. 학부모님께 서명 링크를 보내 서명을 받아 주세요.';
    END IF;
    IF sca._term_closed() THEN
        RAISE EXCEPTION '지금은 스터디카페 이용 기간이 아닙니다.';
    END IF;

    SELECT * INTO s FROM sca.seats WHERE id = p_seat_id;
    IF NOT FOUND OR s.zone_id IS DISTINCT FROM p.zone_id OR COALESCE(s.type, 'seat') <> 'seat' THEN
        RAISE EXCEPTION '선택할 수 없는 좌석입니다.';
    END IF;
    IF s.is_disabled THEN
        RAISE EXCEPTION '사용 금지된 좌석입니다. 다른 좌석을 골라 주세요.';
    END IF;
    IF s.grade_limit IS NOT NULL AND v_grade IS NOT NULL AND s.grade_limit <> v_grade THEN
        RAISE EXCEPTION '%학년 전용 좌석입니다.', s.grade_limit;
    END IF;

    -- 구역별 학년 지정 (관리 화면 '구역별 학년 설정': configs.grade_restriction_enabled / sub_zone_grade_restrictions)
    --   구역 목록이 비어 있으면([]) 아무 학년도 못 쓰는 닫힌 구역, 설정이 없는 구역은 모두 허용
    IF COALESCE((SELECT value FROM sca.configs WHERE key = 'grade_restriction_enabled')::TEXT, 'false') = 'true' THEN
        v_allowed := (SELECT value FROM sca.configs WHERE key = 'sub_zone_grade_restrictions')
                     -> p.zone_id::TEXT -> COALESCE(s.zone_name, '');
        IF v_allowed IS NOT NULL AND jsonb_typeof(v_allowed) = 'array' THEN
            IF jsonb_array_length(v_allowed) = 0 THEN
                RAISE EXCEPTION '''%'' 구역은 지금 이용할 수 없습니다. 다른 구역의 좌석을 골라 주세요.', COALESCE(s.zone_name, '');
            END IF;
            IF v_grade IS NOT NULL AND NOT (v_allowed @> to_jsonb(v_grade) OR v_allowed @> to_jsonb(v_grade::TEXT)) THEN
                RAISE EXCEPTION '''%'' 구역은 다른 학년 전용 공간입니다. 다른 구역의 좌석을 골라 주세요.', COALESCE(s.zone_name, '');
            END IF;
        END IF;
    END IF;

    -- 지금 입실 가능한 묶음 (가장 먼저 시작하는 묶음 기준으로 지각 판단)
    SELECT * INTO w FROM sca.session_group_windows((NOW() AT TIME ZONE 'Asia/Seoul')::DATE, p.zone_id) gw
    WHERE NOW() BETWEEN gw.entry_open AND gw.group_end
    ORDER BY gw.group_start LIMIT 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION '지금은 입실 가능한 시간이 아닙니다.';
    END IF;

    BEGIN
        INSERT INTO sca.visits (student_id, zone_id, seat_id, check_in_at, check_in_source, check_in_device, kiosk_in)
        VALUES (v_student, p.zone_id, p_seat_id, NOW(), 'qr', p_device_id, p.kiosk_id)
        RETURNING id INTO v_visit;
    EXCEPTION WHEN unique_violation THEN
        IF EXISTS (SELECT 1 FROM sca.visits WHERE seat_id = p_seat_id AND status = 'open') THEN
            RAISE EXCEPTION '방금 다른 학생이 이 좌석을 선택했습니다. 다른 좌석을 골라 주세요.';
        END IF;
        RAISE EXCEPTION '이미 입실 중입니다.';
    END;

    UPDATE sca.scan_passes SET used_at = NOW() WHERE id = p.id;
    PERFORM sca._start_grace(v_student);   -- 사전 신청 학생: 오늘이 학부모 서명 없이 이용하는 날

    RETURN jsonb_build_object(
        'visit_id', v_visit,
        'check_in_at', NOW(),
        'seat_label', COALESCE(s.display_number, s.seat_number),
        'group_name', w.group_name,
        'group_start', w.group_start,
        'group_end', w.group_end,
        'exit_close', w.exit_close,
        'core_start', w.core_start,
        'core_end', w.core_end,
        'has_extension', w.has_extension,
        'is_late', sca.judge_late(NOW(), w.core_start, w.core_end, w.group_end)
    );
END;
$$;

-- 9-6. 퇴실
CREATE OR REPLACE FUNCTION sca.check_out(p_pass_id UUID, p_device_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    p sca.scan_passes%ROWTYPE;
    v_student UUID;
    v RECORD;
BEGIN
    p := sca._get_pass(p_pass_id, p_device_id);

    SELECT student_id INTO v_student FROM sca.student_devices WHERE device_id = p_device_id;
    IF v_student IS NULL THEN
        RAISE EXCEPTION '본인 확인이 필요합니다. QR을 다시 스캔하세요.';
    END IF;

    -- 퇴실 마감이 지났으면 무효 처리 결과를 저장하고 안내 (오류로 끝내면 무효 처리까지 취소되므로 정상 응답)
    IF sca.close_stale_visits(NULL, v_student) > 0 THEN
        UPDATE sca.scan_passes SET used_at = NOW() WHERE id = p.id;
        RETURN jsonb_build_object(
            'stale', TRUE,
            'message', '퇴실 가능 시간이 지나 퇴실 누락(무효)으로 처리되었습니다. 다음부터는 꼭 퇴실 QR을 찍어 주세요.'
        );
    END IF;

    UPDATE sca.visits
    SET check_out_at = NOW(), status = 'closed', check_out_source = 'qr',
        check_out_device = p_device_id, kiosk_out = p.kiosk_id, updated_at = NOW()
    WHERE student_id = v_student AND status = 'open'
    RETURNING id, check_in_at, check_out_at INTO v;

    IF NOT FOUND THEN
        RAISE EXCEPTION '입실 기록이 없습니다.';
    END IF;

    UPDATE sca.scan_passes SET used_at = NOW() WHERE id = p.id;

    RETURN jsonb_build_object(
        'stale', FALSE,
        'visit_id', v.id,
        'check_in_at', v.check_in_at,
        'check_out_at', v.check_out_at,
        'stay_minutes', ROUND(EXTRACT(EPOCH FROM (v.check_out_at - v.check_in_at)) / 60.0)
    );
END;
$$;


-- ── 9-7. 학부모 서명 링크 · 학부모 서명 (2026-12) ──────────────────────
-- 9-7a. 학생 휴대폰(등록된 기기)에서 학부모 서명 링크 다시 받기 (학부모 동의가 아직 없을 때만)
CREATE OR REPLACE FUNCTION sca.parent_sign_link(p_device_id TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    a sca.applicant_pool%ROWTYPE;
BEGIN
    IF p_device_id IS NULL OR length(p_device_id) < 16 THEN
        RAISE EXCEPTION '기기 정보를 확인할 수 없습니다. QR을 다시 찍어 주세요.';
    END IF;
    SELECT ap.* INTO a FROM sca.student_devices d JOIN sca.applicant_pool ap ON ap.id = d.student_id
    WHERE d.device_id = p_device_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '등록된 휴대폰이 아닙니다. QR을 다시 찍어 주세요.';
    END IF;
    IF NOT COALESCE((sca.parent_consent_state(a)->>'required')::BOOLEAN, FALSE)
       OR COALESCE((sca.parent_consent_state(a)->>'done')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '학부모 서명이 필요하지 않거나 이미 완료되었습니다.';
    END IF;
    RETURN sca._parent_sign_token(a.id);
END;
$$;

-- 9-7b. 학부모 서명 화면: 링크 정보 (학생 이름·학번, 만료, 이미 서명했는지)
CREATE OR REPLACE FUNCTION sca.parent_sign_info(p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public, extensions AS $$
DECLARE
    r sca.parent_sign_requests%ROWTYPE;
    a sca.applicant_pool%ROWTYPE;
    ta sca.term_applications%ROWTYPE;
    v_signed BOOLEAN;
BEGIN
    SELECT * INTO r FROM sca.parent_sign_requests
    WHERE token_hash = encode(extensions.digest(COALESCE(p_token, ''), 'sha256'), 'hex');
    IF NOT FOUND THEN
        RAISE EXCEPTION '잘못된 링크입니다. 학생에게 서명 링크를 다시 보내 달라고 해 주세요.';
    END IF;
    SELECT * INTO a FROM sca.applicant_pool WHERE id = r.applicant_id;
    IF r.target = 'apply' THEN
        SELECT * INTO ta FROM sca.term_applications WHERE applicant_id = r.applicant_id AND quarter_id = r.term_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION '사전 신청 기록을 찾을 수 없습니다. 담당 선생님께 문의해 주세요.';
        END IF;
        v_signed := COALESCE(ta.parent_signature, '') <> '';
    ELSE
        v_signed := COALESCE(a.parent_signature, '') <> '' OR a.parent_consent_method = 'paper';
    END IF;
    RETURN jsonb_build_object(
        'student_name', a.name,
        'student_code', a.student_id,
        'kind', r.target,
        'term_name', (SELECT sca._term_name(q) FROM sca.operation_quarters q WHERE q.id = r.term_id),
        'term_start', (SELECT q.start_date FROM sca.operation_quarters q WHERE q.id = r.term_id),
        'expires_at', r.expires_at,
        'expired', r.expires_at < NOW(),
        'locked', r.fail_count >= 5,
        'signed', v_signed
    );
END;

$$;

-- 9-7c. 학부모 서명 저장
--   p_signature 가 비어 있으면 번호만 확인 (서명 그림을 올리기 전에 먼저 확인)
--   확인: 학부모 번호 형식 / 학생 번호와 다름 / 학생 본인 휴대폰(등록 기기)이 아님 / 포털 학부모 번호와 같음(포털에 있을 때)
--   번호가 5번 틀리면 이 링크는 잠김 (학생이 새 링크를 보내야 함)
--   사전 신청 링크면 사전 신청(term_applications)에 저장 (기간이 시작되면 학생 등록으로 옮겨짐)
CREATE OR REPLACE FUNCTION sca.parent_sign_submit(p_token TEXT, p_parent_phone TEXT, p_signature TEXT DEFAULT NULL, p_device_id TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public, extensions AS $$
DECLARE
    r sca.parent_sign_requests%ROWTYPE;
    a sca.applicant_pool%ROWTYPE;
    ta sca.term_applications%ROWTYPE;
    v_apply BOOLEAN;
    v_student_phone TEXT;
    v_signed BOOLEAN;
    v_phone TEXT := sca._clean_phone(p_parent_phone);
    v_portal JSONB;
    v_verified BOOLEAN;
BEGIN
    SELECT * INTO r FROM sca.parent_sign_requests
    WHERE token_hash = encode(extensions.digest(COALESCE(p_token, ''), 'sha256'), 'hex')
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('error', 'invalid', 'message', '잘못된 링크입니다. 학생에게 서명 링크를 다시 보내 달라고 해 주세요.');
    END IF;
    IF r.expires_at < NOW() THEN
        RETURN jsonb_build_object('error', 'expired', 'message', '링크 사용 기간이 지났습니다. 학생에게 서명 링크를 다시 보내 달라고 해 주세요.');
    END IF;
    IF r.fail_count >= 5 THEN
        RETURN jsonb_build_object('error', 'locked', 'message', '번호를 여러 번 잘못 입력해 이 링크는 잠겼습니다. 학생에게 새 링크를 보내 달라고 하거나 담당 선생님께 문의해 주세요.');
    END IF;

    v_apply := r.target = 'apply';
    SELECT * INTO a FROM sca.applicant_pool WHERE id = r.applicant_id FOR UPDATE;
    IF v_apply THEN
        SELECT * INTO ta FROM sca.term_applications WHERE applicant_id = a.id AND quarter_id = r.term_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('error', 'invalid', 'message', '사전 신청 기록을 찾을 수 없습니다. 담당 선생님께 문의해 주세요.');
        END IF;
        v_student_phone := ta.phone_number;
        v_signed := COALESCE(ta.parent_signature, '') <> '';
    ELSE
        v_student_phone := a.phone_number;
        v_signed := COALESCE(a.parent_signature, '') <> '' OR a.parent_consent_method = 'paper';
    END IF;
    IF v_signed THEN
        RETURN jsonb_build_object('ok', TRUE, 'already', TRUE, 'student_name', a.name);
    END IF;

    -- 학생 본인 휴대폰(꼼스카에 등록된 같은 브라우저)에서는 서명 불가
    IF COALESCE(p_device_id, '') <> '' AND EXISTS (
        SELECT 1 FROM sca.student_devices d WHERE d.device_id = p_device_id AND d.student_id = a.id) THEN
        RETURN jsonb_build_object('error', 'student_device',
            'message', '학생 본인 휴대폰에서는 서명할 수 없습니다. 학부모님 휴대폰에서 링크를 열어 주세요.');
    END IF;

    IF length(v_phone) < 10 OR length(v_phone) > 11 OR v_phone !~ '^01' THEN
        RETURN jsonb_build_object('error', 'phone', 'message', '학부모님 휴대폰 번호를 확인해 주세요. (예: 01012345678)');
    END IF;
    IF v_phone = sca._clean_phone(v_student_phone) THEN
        UPDATE sca.parent_sign_requests SET fail_count = fail_count + 1 WHERE token_hash = r.token_hash;
        RETURN jsonb_build_object('error', 'phone',
            'message', '학생 본인 번호가 아니라 학부모님 휴대폰 번호를 입력해 주세요.');
    END IF;

    v_portal := sca._portal_lookup(a.student_id, a.name);
    IF COALESCE(v_portal->>'parent_phone_hash', '') <> '' THEN
        IF sca._phone_hash(v_phone) <> v_portal->>'parent_phone_hash' THEN
            UPDATE sca.parent_sign_requests SET fail_count = fail_count + 1 WHERE token_hash = r.token_hash;
            RETURN jsonb_build_object('error', 'phone',
                'message', '학교에 등록된 학부모 휴대폰 번호와 다릅니다. 번호를 확인하시거나 담당 선생님께 문의해 주세요. (남은 기회 '
                           || GREATEST(0, 4 - r.fail_count) || '번)');
        END IF;
        v_verified := TRUE;
    ELSE
        v_verified := FALSE;   -- 포털에 학부모 번호가 없음 → 통과 (관리자 화면에 '미대조' 표시)
    END IF;

    IF COALESCE(p_signature, '') = '' THEN
        RETURN jsonb_build_object('ok', TRUE, 'checked', TRUE);   -- 번호 확인만
    END IF;
    IF p_signature !~ '^https?://' THEN
        RETURN jsonb_build_object('error', 'signature', 'message', '서명을 저장하지 못했습니다. 다시 서명해 주세요.');
    END IF;

    IF v_apply THEN
        UPDATE sca.term_applications
        SET parent_signature = p_signature, parent_signed_at = NOW(), parent_consent_method = 'electronic',
            parent_phone_verified = v_verified
        WHERE applicant_id = a.id AND quarter_id = r.term_id;
    ELSE
        UPDATE sca.applicant_pool
        SET parent_signature = p_signature, parent_signed_at = NOW(), parent_consent_method = 'electronic',
            parent_phone_verified = v_verified, updated_at = NOW()
        WHERE id = a.id;
    END IF;
    UPDATE sca.parent_sign_requests SET used_at = NOW() WHERE token_hash = r.token_hash;
    RETURN jsonb_build_object('ok', TRUE, 'student_name', a.name);
END;

$$;


-- ── 9-8. 웹 로그인·서약 (학생·학부모, 휴대폰 번호 확인은 서버에서) ─────────
--   학생 명단 표는 교사·관리자만 직접 읽을 수 있으므로, 로그인 화면은 이 함수만 씀
--   state: pledge(서약 필요) / pending(승인 대기) / rejected(거절) / challenge(휴대폰 번호 입력) / ok(로그인)
CREATE OR REPLACE FUNCTION sca.web_login(p_role TEXT, p_name TEXT, p_code TEXT, p_phone TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_raw TEXT := sca._code_key(p_code);
    v_name TEXT := regexp_replace(normalize(COALESCE(p_name, ''), NFC), '\s', '', 'g');
    v_role TEXT := CASE WHEN p_role = 'parent' THEN 'parent' ELSE 'student' END;
    a sca.applicant_pool%ROWTYPE;
BEGIN
    IF length(v_raw) = 9 THEN RAISE EXCEPTION '졸업생은 스터디카페를 이용할 수 없습니다.'; END IF;
    IF length(v_raw) <> 5 AND NOT sca._is_teacher_code(v_raw) THEN RAISE EXCEPTION '학번 5자리를 입력해 주세요.'; END IF;
    PERFORM sca._teacher_gate(v_raw);
    IF v_role = 'parent' AND sca._is_teacher_code(v_raw) THEN RAISE EXCEPTION '교사 이용자는 학생 로그인으로 들어오세요.'; END IF;
    PERFORM sca._term_sync();   -- 새 운영 기간이 시작됐으면 지난 등록 보관 → 다시 서약

    SELECT * INTO a FROM sca.applicant_pool
    WHERE student_id = v_raw AND role = 'student'
      AND regexp_replace(normalize(name, NFC), '\s', '', 'g') = v_name
    LIMIT 1;
    IF NOT FOUND THEN
        IF EXISTS (SELECT 1 FROM sca.applicant_pool WHERE student_id = v_raw AND role = 'student') THEN
            RAISE EXCEPTION '학번은 있으나 이름이 일치하지 않습니다. (입력한 이름 확인)';
        END IF;
        RAISE EXCEPTION '등록되지 않은 학번입니다. 담당 선생님께 문의하세요.';
    END IF;
    IF NOT sca._is_teacher_code(a.student_id) AND COALESCE((sca._portal_lookup(a.student_id, a.name)->>'graduate')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '졸업생은 스터디카페를 이용할 수 없습니다.';
    END IF;

    IF v_role = 'parent' AND (sca._clean_phone(a.phone_number) = '' OR NOT COALESCE(a.pledge_accepted, FALSE)) THEN
        RAISE EXCEPTION '학생이 아직 사용 신청(서약)을 하지 않았습니다.';
    END IF;

    -- 서약 전: 번호가 없거나, 엑셀로 번호만 미리 넣고 아직 서약하지 않은 이용자
    IF a.status = 'applied' OR (a.status = 'approved' AND (sca._clean_phone(a.phone_number) = '' OR NOT COALESCE(a.pledge_accepted, FALSE))) THEN
        IF sca._term_closed() THEN
            RAISE EXCEPTION '지금은 스터디카페 이용 기간이 아닙니다. 다음 이용 기간에 신청해 주세요.';
        END IF;
        RETURN jsonb_build_object('state', 'pledge', 'name', a.name, 'student_id', a.student_id);
    END IF;
    IF a.status = 'pending' THEN RETURN jsonb_build_object('state', 'pending'); END IF;
    IF a.status = 'rejected' THEN
        RETURN jsonb_build_object('state', 'rejected', 'reason', COALESCE(a.rejection_reason, '다시 신청하기 전, 담당 선생님을 찾아오세요.'));
    END IF;

    IF sca._clean_phone(p_phone) = '' THEN
        RETURN jsonb_build_object('state', 'challenge');
    END IF;
    IF sca._clean_phone(p_phone) <> sca._clean_phone(a.phone_number) THEN
        RAISE EXCEPTION '입력하신 전화번호가 등록된 정보와 일치하지 않습니다.';
    END IF;
    RETURN jsonb_build_object('state', 'ok', 'user', sca._web_user(a, v_role));
END;
$$;

-- 웹 서약 (학생 서명 필수, 학부모 서명은 지금 받거나 링크로)
--   휴대폰 번호는 포털 학생 번호와 대조 (포털에 번호가 없으면 통과 + '미대조')
CREATE OR REPLACE FUNCTION sca.web_pledge(p_name TEXT, p_code TEXT, p_phone TEXT, p_student_sig TEXT, p_parent_sig TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_raw TEXT := sca._code_key(p_code);
    v_name TEXT := regexp_replace(normalize(COALESCE(p_name, ''), NFC), '\s', '', 'g');
    v_phone TEXT := sca._clean_phone(p_phone);
    a sca.applicant_pool%ROWTYPE;
    v_portal JSONB;
    v_verified BOOLEAN;
    v_teacher BOOLEAN := sca._is_teacher_code(p_code);
    v_has_parent BOOLEAN := NOT sca._is_teacher_code(p_code) AND COALESCE(p_parent_sig, '') ~ '^https?://';
    v_res JSONB;
BEGIN
    PERFORM sca._teacher_gate(v_raw);
    PERFORM sca._term_sync();
    IF sca._term_closed() THEN
        RAISE EXCEPTION '지금은 스터디카페 이용 기간이 아닙니다. 다음 이용 기간에 신청해 주세요.';
    END IF;
    SELECT * INTO a FROM sca.applicant_pool
    WHERE student_id = v_raw AND role = 'student'
      AND regexp_replace(normalize(name, NFC), '\s', '', 'g') = v_name
    LIMIT 1
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '이름과 학번을 확인하세요.'; END IF;
    IF NOT (a.status = 'applied' OR (a.status = 'approved' AND (sca._clean_phone(a.phone_number) = '' OR NOT COALESCE(a.pledge_accepted, FALSE)))) THEN
        RAISE EXCEPTION '이미 신청이 완료되었습니다. 다시 로그인해 주세요.';
    END IF;
    -- 엑셀로 미리 넣은 번호가 있으면 그 번호와 같아야 함
    IF sca._clean_phone(a.phone_number) <> '' AND sca._clean_phone(a.phone_number) <> v_phone THEN
        RAISE EXCEPTION '등록된 전화번호와 다릅니다. 명단에 등록된 번호를 입력하세요.';
    END IF;
    v_portal := CASE WHEN v_teacher THEN '{}'::jsonb ELSE sca._portal_lookup(a.student_id, a.name) END;
    IF COALESCE((v_portal->>'graduate')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '졸업생은 스터디카페를 이용할 수 없습니다.';
    END IF;
    IF NOT sca._phone_ok(v_phone, v_teacher) THEN
        RAISE EXCEPTION '올바른 휴대폰 번호를 입력해 주세요.';
    END IF;
    IF COALESCE(v_portal->>'student_phone_hash', '') <> '' THEN
        IF sca._phone_hash(v_phone) <> v_portal->>'student_phone_hash' THEN
            RAISE EXCEPTION '학교에 등록된 학생 휴대폰 번호와 다릅니다. 번호를 확인하거나 담당 선생님께 문의하세요.';
        END IF;
        v_verified := TRUE;
    ELSE
        v_verified := FALSE;
    END IF;
    IF COALESCE(p_student_sig, '') !~ '^https?://' THEN
        RAISE EXCEPTION '학생 서명이 필요합니다.';
    END IF;

    UPDATE sca.applicant_pool
    SET phone_number = v_phone, phone_verified = v_verified,
        pledge_accepted = TRUE, privacy_accepted = TRUE, pledged_at = NOW(),
        student_signature = p_student_sig,
        parent_consent_required = NOT v_teacher,
        consent_grace_date = (NOW() AT TIME ZONE 'Asia/Seoul')::DATE,
        parent_signature = CASE WHEN v_has_parent THEN p_parent_sig ELSE parent_signature END,
        parent_signed_at = CASE WHEN v_has_parent THEN NOW() ELSE parent_signed_at END,
        parent_consent_method = CASE WHEN v_has_parent THEN 'onsite' ELSE parent_consent_method END,
        registered_via = 'web',
        -- 이미 승인된 학생(교사가 등록)은 승인 유지, 미승인 학생만 승인 대기
        status = CASE WHEN status = 'approved' THEN 'approved' ELSE 'pending' END,
        updated_at = NOW()
    WHERE id = a.id
    RETURNING * INTO a;

    v_res := jsonb_build_object('state', CASE WHEN a.status = 'approved' THEN 'ok' ELSE 'pending' END,
                                'user', sca._web_user(a, 'student'));
    IF NOT v_teacher AND NOT v_has_parent AND COALESCE(a.parent_consent_method, '') <> 'paper' THEN
        v_res := v_res || jsonb_build_object('parent_link', sca._parent_sign_token(a.id));
    END IF;
    RETURN v_res;
END;
$$;

-- 웹에서 학부모 서명 링크 다시 받기 (학생 본인 확인: 이름·학번·휴대폰)
CREATE OR REPLACE FUNCTION sca.web_parent_sign_link(p_name TEXT, p_code TEXT, p_phone TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_name TEXT := regexp_replace(normalize(COALESCE(p_name, ''), NFC), '\s', '', 'g');
    a sca.applicant_pool%ROWTYPE;
BEGIN
    SELECT * INTO a FROM sca.applicant_pool
    WHERE student_id = sca._code_key(p_code) AND role = 'student'
      AND regexp_replace(normalize(name, NFC), '\s', '', 'g') = v_name
    LIMIT 1;
    IF FOUND AND sca._is_teacher_code(a.student_id) THEN RAISE EXCEPTION '교사 이용자는 학부모 동의가 필요 없습니다.'; END IF;
    IF NOT FOUND OR sca._clean_phone(p_phone) = '' OR sca._clean_phone(p_phone) <> sca._clean_phone(a.phone_number) THEN
        RAISE EXCEPTION '학생 정보를 확인할 수 없습니다. 다시 로그인해 주세요.';
    END IF;
    IF COALESCE((sca.parent_consent_state(a)->>'done')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '학부모 동의가 이미 완료되었습니다.';
    END IF;
    RETURN sca._parent_sign_token(a.id);
END;
$$;

-- ── 9-9. 사전 신청 (집에서 공용 링크로: 이름·학번·휴대폰 → 오픈채팅방 → 서약 → 학생 서명 → 학부모 서명) ──
--   링크는 운영 기간마다 1개 (교사·관리자 화면에서 복사), 사전 신청을 켜고 신청 기간 안일 때만 신청 가능
-- 링크 → 운영 기간
CREATE OR REPLACE FUNCTION sca._apply_quarter(p_token TEXT)
RETURNS sca.operation_quarters LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT q.* FROM sca.apply_links l JOIN sca.operation_quarters q ON q.id = l.quarter_id
    WHERE l.token = COALESCE(p_token, '')
    LIMIT 1;
$$;

-- 신청 받을 수 있는지: open / not_yet(아직) / closed(끝남) / disabled(사전 신청 안 씀)
CREATE OR REPLACE FUNCTION sca._apply_state(q sca.operation_quarters)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT CASE
        WHEN NOT sca._pre_apply_enabled() OR q.apply_start IS NULL OR q.apply_end IS NULL THEN 'disabled'
        WHEN (NOW() AT TIME ZONE 'Asia/Seoul')::DATE < q.apply_start THEN 'not_yet'
        WHEN (NOW() AT TIME ZONE 'Asia/Seoul')::DATE > q.apply_end THEN 'closed'
        ELSE 'open' END;
$$;

-- 신청 화면 첫 정보
CREATE OR REPLACE FUNCTION sca.apply_info(p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE q sca.operation_quarters%ROWTYPE;
BEGIN
    q := sca._apply_quarter(p_token);
    IF q.id IS NULL THEN
        RAISE EXCEPTION '잘못된 신청 링크입니다. 담당 선생님께 새 링크를 받아 주세요.';
    END IF;
    RETURN jsonb_build_object(
        'term_name', sca._term_name(q), 'start_date', q.start_date, 'end_date', q.end_date,
        'apply_start', q.apply_start, 'apply_end', q.apply_end, 'state', sca._apply_state(q)
    );
END;
$$;

-- (내부) 본인 확인: 신청 기간 · 이름 · 학번 · 휴대폰(포털 학생 번호와 대조)
--   p_allow_closed: 신청 기간이 끝났어도 그 운영 기간 시작 전이면 허용 (학부모 서명 링크 다시 받기)
CREATE OR REPLACE FUNCTION sca._apply_identify(p_token TEXT, p_name TEXT, p_code TEXT, p_phone TEXT, p_allow_closed BOOLEAN DEFAULT FALSE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    q sca.operation_quarters%ROWTYPE;
    v_state TEXT;
    v_raw TEXT := sca._code_key(p_code);
    v_name TEXT := regexp_replace(normalize(COALESCE(p_name, ''), NFC), '\s', '', 'g');
    v_phone TEXT := sca._clean_phone(p_phone);
    v_teacher BOOLEAN := sca._is_teacher_code(p_code);
    a sca.applicant_pool%ROWTYPE;
    v_portal JSONB;
    v_verified BOOLEAN;
BEGIN
    q := sca._apply_quarter(p_token);
    IF q.id IS NULL THEN
        RAISE EXCEPTION '잘못된 신청 링크입니다. 담당 선생님께 새 링크를 받아 주세요.';
    END IF;
    v_state := sca._apply_state(q);
    IF v_state = 'disabled' THEN
        RAISE EXCEPTION '지금은 사전 신청을 받지 않습니다.';
    END IF;
    IF v_state = 'not_yet' THEN
        RAISE EXCEPTION '사전 신청은 %부터 할 수 있습니다.', to_char(q.apply_start, 'FMMM"월" FMDD"일"');
    END IF;
    IF v_state = 'closed' AND NOT (p_allow_closed AND (NOW() AT TIME ZONE 'Asia/Seoul')::DATE < q.start_date) THEN
        RAISE EXCEPTION '사전 신청 기간이 끝났습니다. 이용 기간에 스터디카페에서 QR을 찍어 등록하세요.';
    END IF;

    IF length(v_raw) = 9 THEN RAISE EXCEPTION '졸업생은 스터디카페를 이용할 수 없습니다.'; END IF;
    IF length(v_raw) <> 5 AND NOT v_teacher THEN RAISE EXCEPTION '학번 5자리를 입력해 주세요. (예: 30101)'; END IF;
    PERFORM sca._teacher_gate(v_raw);
    SELECT * INTO a FROM sca.applicant_pool
    WHERE student_id = v_raw AND role = 'student'
      AND regexp_replace(normalize(name, NFC), '\s', '', 'g') = v_name
    LIMIT 1;
    IF NOT FOUND THEN
        IF EXISTS (SELECT 1 FROM sca.applicant_pool WHERE student_id = v_raw AND role = 'student') THEN
            RAISE EXCEPTION '학번은 있으나 이름이 다릅니다. 이름을 확인하세요.';
        END IF;
        RAISE EXCEPTION '스터디카페 학생 명단에 없는 학번입니다. 담당 선생님께 문의하세요.';
    END IF;
    IF a.status <> 'approved' THEN
        RAISE EXCEPTION '이용 승인이 되지 않은 학생입니다. 담당 선생님께 문의하세요.';
    END IF;
    v_portal := CASE WHEN v_teacher THEN '{}'::jsonb ELSE sca._portal_lookup(a.student_id, a.name) END;
    IF COALESCE((v_portal->>'graduate')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '졸업생은 스터디카페를 이용할 수 없습니다.';
    END IF;
    IF NOT sca._phone_ok(v_phone, v_teacher) THEN
        RAISE EXCEPTION '휴대폰 번호를 확인하세요. (예: 01012345678)';
    END IF;
    IF COALESCE(v_portal->>'student_phone_hash', '') <> '' THEN
        IF sca._phone_hash(v_phone) <> v_portal->>'student_phone_hash' THEN
            RAISE EXCEPTION '학교에 등록된 학생 휴대폰 번호와 다릅니다. 학생 본인 휴대폰 번호를 입력하세요.';
        END IF;
        v_verified := TRUE;
    ELSE
        v_verified := FALSE;
    END IF;
    RETURN jsonb_build_object(
        'applicant_id', a.id, 'quarter_id', q.id, 'state', v_state,
        'phone', v_phone, 'verified', v_verified,
        'name', a.name, 'student_code', a.student_id,
        'term_name', sca._term_name(q), 'start_date', q.start_date, 'end_date', q.end_date,
        'parent_phone_hash', v_portal->>'parent_phone_hash', 'teacher', v_teacher
    );
END;
$$;

-- 본인 확인 (다음 화면으로 넘어가기 전) + 이미 신청했는지
CREATE OR REPLACE FUNCTION sca.apply_check(p_token TEXT, p_name TEXT, p_code TEXT, p_phone TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    c JSONB;
    ta sca.term_applications%ROWTYPE;
    v_found BOOLEAN;
BEGIN
    c := sca._apply_identify(p_token, p_name, p_code, p_phone, TRUE);
    SELECT * INTO ta FROM sca.term_applications
    WHERE applicant_id = (c->>'applicant_id')::UUID AND quarter_id = (c->>'quarter_id')::UUID;
    v_found := FOUND;
    IF v_found AND sca._clean_phone(ta.phone_number) <> c->>'phone' THEN
        RAISE EXCEPTION '다른 휴대폰 번호로 이미 신청되어 있습니다. 담당 선생님께 문의하세요.';
    END IF;
    IF NOT v_found AND c->>'state' <> 'open' THEN
        RAISE EXCEPTION '사전 신청 기간이 끝났습니다. 이용 기간에 스터디카페에서 QR을 찍어 등록하세요.';
    END IF;
    RETURN jsonb_build_object(
        'name', c->>'name', 'student_code', c->>'student_code',
        'term_name', c->>'term_name', 'start_date', c->'start_date', 'end_date', c->'end_date',
        'applied', v_found,
        'applied_at', CASE WHEN v_found THEN ta.created_at END,
        'teacher', COALESCE((c->>'teacher')::BOOLEAN, FALSE),
        'parent_done', COALESCE((c->>'teacher')::BOOLEAN, FALSE) OR (v_found AND COALESCE(ta.parent_signature, '') <> '')
    );
END;
$$;

-- 사전 신청 저장 (학생 서명 필수, 학부모 서명은 함께 하거나 링크로)
--   함께 서명할 때는 학부모 번호를 받아 포털 학부모 번호와 대조 (포털에 없으면 통과 + '미대조')
CREATE OR REPLACE FUNCTION sca.apply_submit(p_token TEXT, p_name TEXT, p_code TEXT, p_phone TEXT, p_student_sig TEXT,
                                            p_parent_sig TEXT DEFAULT NULL, p_parent_phone TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    c JSONB;
    v_app UUID;
    v_q UUID;
    v_has_parent BOOLEAN := NOT sca._is_teacher_code(p_code) AND COALESCE(p_parent_sig, '') ~ '^https?://';
    v_pphone TEXT := sca._clean_phone(p_parent_phone);
    v_pverified BOOLEAN;
    v_res JSONB;
BEGIN
    c := sca._apply_identify(p_token, p_name, p_code, p_phone, FALSE);
    v_app := (c->>'applicant_id')::UUID;
    v_q := (c->>'quarter_id')::UUID;
    IF EXISTS (SELECT 1 FROM sca.term_applications WHERE applicant_id = v_app AND quarter_id = v_q) THEN
        RAISE EXCEPTION '이미 이 기간 사전 신청을 했습니다.';
    END IF;
    IF COALESCE(p_student_sig, '') !~ '^https?://' THEN
        RAISE EXCEPTION '학생 서명이 필요합니다.';
    END IF;
    IF v_has_parent THEN
        IF length(v_pphone) < 10 OR length(v_pphone) > 11 OR v_pphone !~ '^01' THEN
            RAISE EXCEPTION '학부모님 휴대폰 번호를 확인해 주세요. (예: 01012345678)';
        END IF;
        IF v_pphone = c->>'phone' THEN
            RAISE EXCEPTION '학생 번호가 아니라 학부모님 휴대폰 번호를 입력해 주세요.';
        END IF;
        IF COALESCE(c->>'parent_phone_hash', '') <> '' THEN
            IF sca._phone_hash(v_pphone) <> c->>'parent_phone_hash' THEN
                RAISE EXCEPTION '학교에 등록된 학부모 휴대폰 번호와 다릅니다. 번호를 확인하거나, 학부모 서명은 링크로 보내세요.';
            END IF;
            v_pverified := TRUE;
        ELSE
            v_pverified := FALSE;
        END IF;
    END IF;

    INSERT INTO sca.term_applications (applicant_id, quarter_id, phone_number, phone_verified, student_signature,
                                       parent_signature, parent_consent_method, parent_signed_at, parent_phone_verified)
    VALUES (v_app, v_q, c->>'phone', (c->>'verified')::BOOLEAN, p_student_sig,
            CASE WHEN v_has_parent THEN p_parent_sig END,
            CASE WHEN v_has_parent THEN 'onsite' END,
            CASE WHEN v_has_parent THEN NOW() END,
            v_pverified);

    v_res := jsonb_build_object('ok', TRUE, 'name', c->>'name', 'student_code', c->>'student_code',
                                'term_name', c->>'term_name', 'start_date', c->'start_date', 'end_date', c->'end_date');
    IF NOT v_has_parent AND NOT COALESCE((c->>'teacher')::BOOLEAN, FALSE) THEN
        v_res := v_res || jsonb_build_object('parent_link', sca._parent_sign_token(v_app, v_q));
    END IF;
    RETURN v_res;
END;
$$;

-- 사전 신청한 학생이 학부모 서명 링크 다시 받기 (그 운영 기간이 시작하기 전까지)
CREATE OR REPLACE FUNCTION sca.apply_parent_link(p_token TEXT, p_name TEXT, p_code TEXT, p_phone TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    c JSONB;
    ta sca.term_applications%ROWTYPE;
BEGIN
    c := sca._apply_identify(p_token, p_name, p_code, p_phone, TRUE);
    SELECT * INTO ta FROM sca.term_applications
    WHERE applicant_id = (c->>'applicant_id')::UUID AND quarter_id = (c->>'quarter_id')::UUID;
    IF NOT FOUND OR sca._clean_phone(ta.phone_number) <> c->>'phone' THEN
        RAISE EXCEPTION '사전 신청 기록을 찾을 수 없습니다.';
    END IF;
    IF COALESCE((c->>'teacher')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '교사 이용자는 학부모 동의가 필요 없습니다.';
    END IF;
    IF ta.promoted_at IS NOT NULL THEN
        RAISE EXCEPTION '이용 기간이 시작되었습니다. 스터디카페 QR 화면에서 서명 링크를 다시 받으세요.';
    END IF;
    IF COALESCE(ta.parent_signature, '') <> '' THEN
        RAISE EXCEPTION '학부모 서명이 이미 완료되었습니다.';
    END IF;
    RETURN sca._parent_sign_token(ta.applicant_id, ta.quarter_id);
END;
$$;

-- 교사·관리자: 운영 기간의 사전 신청 링크 (없으면 만듦, p_renew 면 새로 만들어 이전 링크는 못 씀)
CREATE OR REPLACE FUNCTION sca.staff_apply_link(p_quarter_id UUID, p_renew BOOLEAN DEFAULT FALSE)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public, extensions AS $$
DECLARE v TEXT;
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 볼 수 있습니다.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM sca.operation_quarters WHERE id = p_quarter_id) THEN
        RAISE EXCEPTION '운영 기간을 먼저 저장하세요.';
    END IF;
    IF p_renew THEN DELETE FROM sca.apply_links WHERE quarter_id = p_quarter_id; END IF;
    SELECT token INTO v FROM sca.apply_links WHERE quarter_id = p_quarter_id;
    IF v IS NULL THEN
        v := encode(extensions.gen_random_bytes(12), 'hex');
        INSERT INTO sca.apply_links (quarter_id, token) VALUES (p_quarter_id, v);
    END IF;
    RETURN v;
END;
$$;

-- 교사·관리자: 학생 명단 확인 표시 (포털 미등록 · 번호 미대조 · 졸업생 · 학부모 동의 · 이번 기간 등록 · 사전 신청)
--   부를 때 새 기간이 시작됐는지도 확인 (지난 등록 보관)
CREATE OR REPLACE FUNCTION sca.staff_student_flags()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE t sca.operation_quarters%ROWTYPE;
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 볼 수 있습니다.'; END IF;
    PERFORM sca._term_sync();
    t := sca._current_term();
    RETURN (
        SELECT COALESCE(jsonb_object_agg(a.id::TEXT, jsonb_build_object(
                   'portal', (SELECT jsonb_build_object('available', x->'available', 'in_portal', x->'in_portal',
                                                        'name_match', x->'name_match', 'graduate', x->'graduate',
                                                        'has_parent_phone', COALESCE(x->>'parent_phone_hash', '') <> '')
                              FROM (SELECT sca._portal_lookup(a.student_id, a.name) AS x) q),
                   'consent', sca.parent_consent_state(a),
                   'term', jsonb_build_object(
                       'in_use', t.id IS NOT NULL,
                       'registered', COALESCE(a.pledge_accepted, FALSE) OR COALESCE(a.phone_number, '') <> '',
                       'via', a.registered_via,
                       'device', EXISTS (SELECT 1 FROM sca.student_devices d WHERE d.student_id = a.id),
                       'applications', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                                                'quarter_id', ta.quarter_id, 'term_name', sca._term_name(oq),
                                                'start_date', oq.start_date, 'created_at', ta.created_at,
                                                'parent_done', COALESCE(ta.parent_signature, '') <> '',
                                                'parent_method', ta.parent_consent_method) ORDER BY oq.start_date), '[]'::jsonb)
                                        FROM sca.term_applications ta JOIN sca.operation_quarters oq ON oq.id = ta.quarter_id
                                        WHERE ta.applicant_id = a.id AND ta.promoted_at IS NULL),
                       'history', (SELECT count(*) FROM sca.pledge_history h WHERE h.applicant_id = a.id)
                   )
               )), '{}'::jsonb)
        FROM sca.applicant_pool a
        WHERE a.role = 'student'
    );
END;

$$;


-- ── 9-10. 특정일 참가 사전조사 (참고용 · 출석에는 반영하지 않음) ─────────────────
-- 그날 운영되는 세션 묶음 (모든 학습 공간)
CREATE OR REPLACE FUNCTION sca._survey_options(p_date DATE)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'key', z.id || ':' || w.group_key,
               'zone', z.name,
               'name', w.group_name,
               'start', to_char(w.core_start AT TIME ZONE 'Asia/Seoul', 'HH24:MI'),
               'end', to_char(w.core_end AT TIME ZONE 'Asia/Seoul', 'HH24:MI')
           ) ORDER BY z.id, w.group_start), '[]'::jsonb)
    FROM sca.zones z CROSS JOIN LATERAL sca.session_group_windows(p_date, z.id) w
    WHERE COALESCE(z.is_active, TRUE);
$$;

-- 응답이 마감됐는지 (교사가 마감했거나, 마감 시각이 지남. 마감 시각이 없으면 조사 날짜 전날 밤 12시)
CREATE OR REPLACE FUNCTION sca._survey_closed(s sca.day_surveys)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
    SELECT s.closed OR NOW() > COALESCE(s.deadline, s.survey_date::TIMESTAMP AT TIME ZONE 'Asia/Seoul');
$$;

-- 조사 대상 학생: 그 운영 기간에 등록(서약·사전 신청)한 학생 + 그 운영 기간에 조사 날짜까지 한 번이라도 참가한 학생
--   운영 기간 = 조사 날짜가 속한 기간 (없으면 지금 기간). 조사 날짜가 다음 기간이면 지금 기간 등록 학생도 포함
CREATE OR REPLACE FUNCTION sca._survey_roster(p_survey UUID)
RETURNS TABLE (applicant_id UUID, student_code TEXT, name TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    s sca.day_surveys%ROWTYPE;
    t sca.operation_quarters%ROWTYPE;
    c sca.operation_quarters%ROWTYPE;
    v_from DATE;
BEGIN
    SELECT * INTO s FROM sca.day_surveys WHERE id = p_survey;
    IF NOT FOUND THEN RETURN; END IF;
    SELECT q.* INTO t FROM sca.operation_quarters q
    WHERE q.start_date IS NOT NULL AND q.end_date IS NOT NULL AND s.survey_date BETWEEN q.start_date AND q.end_date
    ORDER BY q.start_date DESC LIMIT 1;
    c := sca._current_term();
    IF t.id IS NULL THEN t := c; END IF;
    v_from := LEAST(t.start_date, c.start_date);
    RETURN QUERY
    SELECT a.id, a.student_id, a.name
    FROM sca.applicant_pool a
    WHERE a.role = 'student' AND a.status = 'approved'
      AND (a.student_id ~ '^[1-3][0-9]{4}$' OR (sca._teacher_group_enabled() AND sca._is_teacher_code(a.student_id)))
      AND (
          ((COALESCE(a.pledge_accepted, FALSE) OR COALESCE(a.phone_number, '') <> '')
             AND (t.id IS NULL OR a.term_id IS NULL OR a.term_id = t.id OR a.term_id = c.id))
          OR EXISTS (SELECT 1 FROM sca.term_applications ta WHERE ta.applicant_id = a.id AND ta.quarter_id = t.id)
          OR EXISTS (SELECT 1 FROM sca.visits v
                     WHERE v.student_id = a.id
                       AND (v.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE <= s.survey_date
                       AND (v_from IS NULL OR (v.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE >= v_from))
      )
    ORDER BY a.student_id;
END;
$$;

-- (내부) 본인 확인: 조사 대상 + 이름 + 휴대폰 11자리 (등록 번호, 없으면 사전 신청·지난 기간·포털 번호)
CREATE OR REPLACE FUNCTION sca._survey_verify(p_survey UUID, p_code TEXT, p_name TEXT, p_phone TEXT)
RETURNS UUID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_id UUID;
    a sca.applicant_pool%ROWTYPE;
    v_phone TEXT := sca._clean_phone(p_phone);
    v_name TEXT := regexp_replace(normalize(COALESCE(p_name, ''), NFC), '\s', '', 'g');
    v_hash TEXT;
BEGIN
    SELECT r.applicant_id INTO v_id FROM sca._survey_roster(p_survey) r WHERE r.student_code = COALESCE(p_code, '');
    IF v_id IS NULL THEN RAISE EXCEPTION '조사 대상 명단에 없는 학생입니다.'; END IF;
    SELECT * INTO a FROM sca.applicant_pool WHERE id = v_id;
    IF regexp_replace(normalize(a.name, NFC), '\s', '', 'g') <> v_name THEN
        RAISE EXCEPTION '이름이 다릅니다. 고른 학년·반·번호와 이름을 확인하세요.';
    END IF;
    IF NOT sca._phone_ok(v_phone, sca._is_teacher_code(a.student_id))
       OR (NOT sca._is_teacher_code(a.student_id) AND length(v_phone) <> 11) THEN
        RAISE EXCEPTION '휴대폰 번호 11자리를 입력하세요. (예: 01012345678)';
    END IF;
    IF v_phone = sca._clean_phone(a.phone_number)
       OR EXISTS (SELECT 1 FROM sca.term_applications ta WHERE ta.applicant_id = a.id AND sca._clean_phone(ta.phone_number) = v_phone)
       OR EXISTS (SELECT 1 FROM sca.pledge_history h WHERE h.applicant_id = a.id AND sca._clean_phone(h.data->>'phone_number') = v_phone) THEN
        RETURN a.id;
    END IF;
    v_hash := CASE WHEN sca._is_teacher_code(a.student_id) THEN NULL ELSE sca._portal_lookup(a.student_id, a.name)->>'student_phone_hash' END;
    IF COALESCE(v_hash, '') <> '' AND sca._phone_hash(v_phone) = v_hash THEN
        RETURN a.id;
    END IF;
    RAISE EXCEPTION '등록된 휴대폰 번호와 다릅니다. 스터디카페에 등록한 학생 휴대폰 번호를 입력하세요.';
END;
$$;

-- 학생 화면: 조사 정보 + 학년·반·번호 목록 (이름은 가려서)
CREATE OR REPLACE FUNCTION sca.survey_info(p_token TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE s sca.day_surveys%ROWTYPE;
BEGIN
    SELECT * INTO s FROM sca.day_surveys WHERE token = COALESCE(p_token, '');
    IF NOT FOUND THEN RAISE EXCEPTION '잘못된 조사 링크입니다. 선생님께 링크를 다시 받아 주세요.'; END IF;
    RETURN jsonb_build_object(
        'title', s.title, 'message', s.message, 'survey_date', s.survey_date,
        'deadline', COALESCE(s.deadline, s.survey_date::TIMESTAMP AT TIME ZONE 'Asia/Seoul'),
        'closed', sca._survey_closed(s),
        'options', s.options,
        'roster', (SELECT COALESCE(jsonb_agg(jsonb_build_object('code', r.student_code, 'masked', sca.mask_name(r.name)) ORDER BY r.student_code), '[]'::jsonb)
                   FROM sca._survey_roster(s.id) r)
    );
END;
$$;

-- 학생 화면: 본인 확인 + 이미 저장한 응답
CREATE OR REPLACE FUNCTION sca.survey_identify(p_token TEXT, p_code TEXT, p_name TEXT, p_phone TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    s sca.day_surveys%ROWTYPE;
    v_id UUID;
    r sca.day_survey_responses%ROWTYPE;
BEGIN
    SELECT * INTO s FROM sca.day_surveys WHERE token = COALESCE(p_token, '');
    IF NOT FOUND THEN RAISE EXCEPTION '잘못된 조사 링크입니다.'; END IF;
    v_id := sca._survey_verify(s.id, p_code, p_name, p_phone);
    SELECT * INTO r FROM sca.day_survey_responses WHERE survey_id = s.id AND applicant_id = v_id;
    RETURN jsonb_build_object(
        'name', (SELECT name FROM sca.applicant_pool WHERE id = v_id),
        'answered', FOUND,
        'attend', r.attend,
        'choices', to_jsonb(COALESCE(r.choices, '{}'::TEXT[])),
        'updated_at', r.updated_at,
        'closed', sca._survey_closed(s)
    );
END;
$$;

-- 학생 화면: 저장 (참가: 세션 하나 이상 / 참가 안 함)
CREATE OR REPLACE FUNCTION sca.survey_submit(p_token TEXT, p_code TEXT, p_name TEXT, p_phone TEXT, p_attend BOOLEAN, p_choices TEXT[] DEFAULT '{}')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    s sca.day_surveys%ROWTYPE;
    v_id UUID;
    v_choices TEXT[];
BEGIN
    SELECT * INTO s FROM sca.day_surveys WHERE token = COALESCE(p_token, '');
    IF NOT FOUND THEN RAISE EXCEPTION '잘못된 조사 링크입니다.'; END IF;
    IF sca._survey_closed(s) THEN RAISE EXCEPTION '응답이 마감되었습니다.'; END IF;
    v_id := sca._survey_verify(s.id, p_code, p_name, p_phone);
    SELECT COALESCE(array_agg(DISTINCT c), '{}') INTO v_choices
    FROM unnest(COALESCE(p_choices, '{}')) c
    WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(s.options) o WHERE o->>'key' = c);
    IF COALESCE(p_attend, FALSE) AND COALESCE(array_length(v_choices, 1), 0) = 0 THEN
        RAISE EXCEPTION '참가할 세션을 하나 이상 고르세요.';
    END IF;
    INSERT INTO sca.day_survey_responses (survey_id, applicant_id, attend, choices)
    VALUES (s.id, v_id, COALESCE(p_attend, FALSE), CASE WHEN COALESCE(p_attend, FALSE) THEN v_choices ELSE '{}' END)
    ON CONFLICT (survey_id, applicant_id) DO UPDATE
        SET attend = EXCLUDED.attend, choices = EXCLUDED.choices, updated_at = NOW();
    RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- 교사·관리자: 조사 만들기 / 고치기 (그날 세션 목록을 다시 읽음)
CREATE OR REPLACE FUNCTION sca.staff_survey_save(p_id UUID, p_date DATE, p_title TEXT, p_message TEXT, p_deadline TIMESTAMPTZ)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public, extensions AS $$
DECLARE
    v_opts JSONB;
    v_id UUID := p_id;
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 할 수 있습니다.'; END IF;
    IF p_date IS NULL THEN RAISE EXCEPTION '조사할 날짜를 고르세요.'; END IF;
    IF COALESCE(TRIM(p_title), '') = '' THEN RAISE EXCEPTION '제목을 입력하세요.'; END IF;
    v_opts := sca._survey_options(p_date);
    IF jsonb_array_length(v_opts) = 0 THEN
        RAISE EXCEPTION '% 에 운영되는 세션이 없습니다. 학습 일정에서 그날 세션(또는 특별 세션)을 먼저 정하세요.', to_char(p_date, 'FMMM"월" FMDD"일"');
    END IF;
    IF v_id IS NULL THEN
        INSERT INTO sca.day_surveys (survey_date, title, message, deadline, token, options, created_by)
        VALUES (p_date, TRIM(p_title), NULLIF(TRIM(COALESCE(p_message, '')), ''), p_deadline,
                encode(extensions.gen_random_bytes(12), 'hex'), v_opts, auth.uid())
        RETURNING id INTO v_id;
    ELSE
        UPDATE sca.day_surveys
        SET survey_date = p_date, title = TRIM(p_title), message = NULLIF(TRIM(COALESCE(p_message, '')), ''),
            deadline = p_deadline, options = v_opts, updated_at = NOW()
        WHERE id = v_id;
        IF NOT FOUND THEN RAISE EXCEPTION '조사를 찾을 수 없습니다.'; END IF;
    END IF;
    RETURN v_id;
END;
$$;

-- 교사·관리자: 결과 (대상 학생 전체 + 응답, 미응답은 attend = NULL)
CREATE OR REPLACE FUNCTION sca.staff_survey_result(p_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 볼 수 있습니다.'; END IF;
    RETURN (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'applicant_id', a.id, 'student_code', a.student_id, 'name', a.name,
                   'attend', r.attend, 'choices', to_jsonb(COALESCE(r.choices, '{}'::TEXT[])), 'updated_at', r.updated_at
               ) ORDER BY a.student_id), '[]'::jsonb)
        FROM (SELECT x.applicant_id FROM sca._survey_roster(p_id) x
              UNION SELECT y.applicant_id FROM sca.day_survey_responses y WHERE y.survey_id = p_id) ids
        JOIN sca.applicant_pool a ON a.id = ids.applicant_id
        LEFT JOIN sca.day_survey_responses r ON r.survey_id = p_id AND r.applicant_id = a.id
    );
END;
$$;


-- ── 10. 교사/관리자 수동 처리 (태블릿 고장·휴대폰 문제·퇴실 누락 구제, 기록에 '수동' 표시) ──
--   · 사유는 반드시 입력 (note 에 '[처리 교사] 사유' 로 남음)
--   · 시각: 기본은 지금. 수동 입실은 오늘 안, 퇴실은 입실한 날 안에서 바꿀 수 있음
--   · 퇴실 누락(무효)이 된 기록도 실제 나간 시각을 넣어 '퇴실 완료'로 구제할 수 있음
DROP FUNCTION IF EXISTS sca.staff_check_in(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS sca.staff_check_out(UUID, TEXT);

-- 처리한 교사 이름: p_actor(공용 교사 계정이면 화면에서 그날 감독 서명한 교사 이름을 넘김)가 있으면 그 이름, 없으면 로그인 계정 이름
DROP FUNCTION IF EXISTS sca._staff_note(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS sca.staff_check_in(UUID, UUID, TEXT, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS sca.staff_check_out(UUID, TEXT, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS sca.staff_void_visit(UUID, TEXT);
CREATE OR REPLACE FUNCTION sca._staff_note(p_old TEXT, p_action TEXT, p_note TEXT, p_actor TEXT DEFAULT NULL)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE v_who TEXT := NULLIF(LEFT(TRIM(COALESCE(p_actor, '')), 30), '');
BEGIN
    IF v_who IS NULL THEN
        SELECT COALESCE(NULLIF(p.full_name, ''), p.username) INTO v_who FROM sca.profiles p WHERE p.id = auth.uid();
    END IF;
    RETURN CONCAT_WS(' / ', NULLIF(p_old, ''),
        format('%s %s(%s): %s', to_char(NOW() AT TIME ZONE 'Asia/Seoul', 'MM-DD HH24:MI'), p_action, COALESCE(v_who, '교사'), TRIM(p_note)));
END;
$fn$;

CREATE OR REPLACE FUNCTION sca.staff_check_in(p_student_id UUID, p_seat_id UUID, p_note TEXT, p_at TIMESTAMPTZ DEFAULT NULL, p_actor TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    v_zone INTEGER; v_id UUID; v_disabled BOOLEAN;
    v_at TIMESTAMPTZ := COALESCE(p_at, NOW());
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 처리할 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_note), '') = '' THEN RAISE EXCEPTION '사유를 입력하세요.'; END IF;
    IF v_at > NOW() + INTERVAL '1 minute' THEN RAISE EXCEPTION '앞으로의 시각으로는 입실할 수 없습니다.'; END IF;
    PERFORM sca._term_sync();
    IF (v_at AT TIME ZONE 'Asia/Seoul')::DATE <> (NOW() AT TIME ZONE 'Asia/Seoul')::DATE THEN
        RAISE EXCEPTION '수동 입실 시각은 오늘 안에서만 정할 수 있습니다.';
    END IF;
    SELECT zone_id, is_disabled INTO v_zone, v_disabled FROM sca.seats WHERE id = p_seat_id;
    IF v_zone IS NULL THEN RAISE EXCEPTION '좌석을 찾을 수 없습니다.'; END IF;
    IF v_disabled THEN RAISE EXCEPTION '사용 금지된 좌석입니다.'; END IF;
    PERFORM sca.close_stale_visits(NULL, p_student_id);
    IF COALESCE((sca.strike_status(p_student_id)->>'banned')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '퇴실 누락 3회로 이용 제한 중인 학생입니다. 관리자가 해제해야 입실할 수 있습니다.';
    END IF;
    IF COALESCE((sca._parent_block(p_student_id)->>'blocked')::BOOLEAN, FALSE) THEN
        RAISE EXCEPTION '학부모 동의(서명)가 없어 입실할 수 없는 학생입니다. 학생 관리에서 서면 동의 확인 또는 임시 이용 허용을 먼저 등록하세요.';
    END IF;
    IF sca._term_closed() THEN
        RAISE EXCEPTION '지금은 이용 기간(운영 기간)이 아닙니다.';
    END IF;
    IF (sca._current_term()).id IS NOT NULL AND EXISTS (
        SELECT 1 FROM sca.applicant_pool a
        WHERE a.id = p_student_id AND NOT COALESCE(a.pledge_accepted, FALSE) AND sca._clean_phone(a.phone_number) = '') THEN
        RAISE EXCEPTION '이번 이용 기간에 등록(서약)하지 않은 학생입니다. 학생이 QR을 찍어 먼저 등록해야 합니다.';
    END IF;
    BEGIN
        INSERT INTO sca.visits (student_id, zone_id, seat_id, check_in_at, check_in_source, manual_by, note)
        VALUES (p_student_id, v_zone, p_seat_id, v_at, 'manual', auth.uid(), sca._staff_note(NULL, '수동 입실', p_note, p_actor))
        RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
        IF EXISTS (SELECT 1 FROM sca.visits WHERE student_id = p_student_id AND status = 'open') THEN
            RAISE EXCEPTION '이미 입실 중인 학생입니다. 먼저 퇴실 처리하세요.';
        END IF;
        RAISE EXCEPTION '다른 학생이 사용 중인 좌석입니다.';
    END;
    PERFORM sca._start_grace(p_student_id);
    RETURN v_id;
END;
$fn$;

-- 퇴실 처리 (재실 중) 또는 퇴실 누락 구제 (no_checkout → closed)
CREATE OR REPLACE FUNCTION sca.staff_check_out(p_visit_id UUID, p_note TEXT, p_at TIMESTAMPTZ DEFAULT NULL, p_actor TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    v sca.visits%ROWTYPE;
    v_at TIMESTAMPTZ := COALESCE(p_at, NOW());
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 처리할 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_note), '') = '' THEN RAISE EXCEPTION '사유를 입력하세요.'; END IF;
    SELECT * INTO v FROM sca.visits WHERE id = p_visit_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '기록을 찾을 수 없습니다.'; END IF;
    IF v.status NOT IN ('open', 'no_checkout') THEN
        RAISE EXCEPTION '재실 중이거나 퇴실 누락인 기록만 퇴실 처리할 수 있습니다.';
    END IF;
    IF v.status = 'no_checkout' AND p_at IS NULL THEN
        RAISE EXCEPTION '퇴실 누락을 구제하려면 실제로 나간 시각을 입력하세요.';
    END IF;
    IF v_at <= v.check_in_at THEN RAISE EXCEPTION '퇴실 시각은 입실 시각(%)보다 늦어야 합니다.', to_char(v.check_in_at AT TIME ZONE 'Asia/Seoul', 'HH24:MI'); END IF;
    IF v_at > NOW() + INTERVAL '1 minute' THEN RAISE EXCEPTION '앞으로의 시각으로는 퇴실할 수 없습니다.'; END IF;
    IF (v_at AT TIME ZONE 'Asia/Seoul')::DATE <> (v.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE THEN
        RAISE EXCEPTION '퇴실 시각은 입실한 날 안에서만 정할 수 있습니다.';
    END IF;
    UPDATE sca.visits
    SET check_out_at = v_at, status = 'closed', check_out_source = 'manual', manual_by = auth.uid(),
        note = sca._staff_note(note, CASE WHEN v.status = 'no_checkout' THEN '퇴실 누락 구제' ELSE '수동 퇴실' END, p_note, p_actor),
        updated_at = NOW()
    WHERE id = p_visit_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION sca.staff_void_visit(p_visit_id UUID, p_note TEXT, p_actor TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 처리할 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_note), '') = '' THEN RAISE EXCEPTION '사유를 입력하세요.'; END IF;
    UPDATE sca.visits
    SET status = 'void', manual_by = auth.uid(), note = sca._staff_note(note, '무효 처리', p_note, p_actor), updated_at = NOW()
    WHERE id = p_visit_id AND status <> 'void';
    IF NOT FOUND THEN RAISE EXCEPTION '이미 무효이거나 없는 기록입니다.'; END IF;
END;
$fn$;


-- ── 11. 출결 판정·이용 시간 통계 ────────────────────────────────────
-- 학생 × 날짜 × 세션 묶음 단위 결과
--   is_valid      : 묶음 안의 모든 방문이 퇴실까지 시간 안에 기록됨
--   invalid_reason: no_checkout(퇴실 누락) / out_of_window(허용 시간 밖 입·퇴실)
--                   / no_session(세션 참여 없음: 세션 시작 전에 들어왔다가 시작 전에 나가 세션 시간 안 체류 0분)
--   study_minutes : 세션 시간 안에서만, 쉬는 시간 제외 (무효면 0)
--   (내부용) 학생 정보가 들어 있으므로 외부에서는 교사/관리자만 쓸 수 있는 attendance_report() 로 호출
DROP FUNCTION IF EXISTS sca.attendance_report(DATE, DATE, INTEGER);
DROP FUNCTION IF EXISTS sca._attendance_report(DATE, DATE, INTEGER);
CREATE FUNCTION sca._attendance_report(p_from DATE, p_to DATE, p_zone_id INTEGER DEFAULT NULL)
RETURNS TABLE (
    report_date DATE,
    zone_id INTEGER,
    group_key TEXT,
    group_name TEXT,
    student_id UUID,
    student_name TEXT,
    grade INTEGER,
    class_number INTEGER,
    student_number INTEGER,
    is_valid BOOLEAN,
    invalid_reason TEXT,
    is_late BOOLEAN,
    is_early_leave BOOLEAN,
    first_check_in TIMESTAMPTZ,
    last_check_out TIMESTAMPTZ,
    study_minutes NUMERIC,
    visit_count INTEGER,
    has_manual BOOLEAN,
    group_start TIMESTAMPTZ,
    group_end TIMESTAMPTZ,
    core_start TIMESTAMPTZ,
    core_end TIMESTAMPTZ,
    student_code TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    WITH days AS (
        SELECT d::DATE AS w_day FROM generate_series(p_from, p_to, INTERVAL '1 day') d
    ),
    zs AS (
        SELECT z.id AS w_zone FROM sca.zones z WHERE p_zone_id IS NULL OR z.id = p_zone_id
    ),
    win AS (
        SELECT days.w_day, zs.w_zone, w.group_key AS w_key, w.group_name AS w_name, w.session_ids AS w_sessions,
               w.group_start AS w_start, w.group_end AS w_end, w.entry_open AS w_open, w.exit_close AS w_close,
               w.core_start AS w_cstart, w.core_end AS w_cend
        FROM days CROSS JOIN zs
        CROSS JOIN LATERAL sca.session_group_windows(days.w_day, zs.w_zone) w
    ),
    vis AS (
        SELECT v.id AS v_id, v.student_id AS v_student, v.zone_id AS v_zone,
               v.check_in_at AS v_in, v.check_out_at AS v_out,
               (v.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE AS v_day,
               (v.check_in_source = 'manual' OR v.check_out_source = 'manual') AS v_manual
        FROM sca.visits v
        WHERE v.status <> 'void'
          AND (p_zone_id IS NULL OR v.zone_id = p_zone_id)
          AND (v.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE BETWEEN p_from AND p_to
    ),
    -- 방문 × 걸친 묶음
    pairs AS (
        SELECT win.*, vis.*
        FROM win JOIN vis ON vis.v_zone = win.w_zone AND vis.v_day = win.w_day
         AND vis.v_in < win.w_close
         AND COALESCE(vis.v_out, 'infinity'::TIMESTAMPTZ) > win.w_open
    ),
    -- 방문별 허용 범위: 걸친 첫 묶음의 입실 시작 ~ 마지막 묶음의 퇴실 마감
    vspan AS (
        SELECT v_id AS s_id, MIN(w_open) AS s_open, MAX(w_close) AS s_close FROM pairs GROUP BY v_id
    ),
    judged AS (
        SELECT pairs.*,
               CASE WHEN pairs.v_out IS NULL THEN 'no_checkout'
                    WHEN pairs.v_in < vspan.s_open OR pairs.v_out > vspan.s_close THEN 'out_of_window'
               END AS bad
        FROM pairs JOIN vspan ON vspan.s_id = pairs.v_id
    ),
    -- 세션 시간 안의 실제 체류 시간
    mins AS (
        SELECT j.v_id AS m_visit, j.w_key AS m_key, j.w_day AS m_day,
               SUM(GREATEST(0, EXTRACT(EPOCH FROM (
                   LEAST(j.v_out, (j.w_day + s.end_time) AT TIME ZONE 'Asia/Seoul')
                 - GREATEST(j.v_in, (j.w_day + s.start_time) AT TIME ZONE 'Asia/Seoul')
               )) / 60.0)) AS m_minutes
        FROM judged j
        JOIN sca.sessions s ON s.id = ANY (j.w_sessions)
        WHERE j.v_out IS NOT NULL
        GROUP BY j.v_id, j.w_key, j.w_day
    )
    SELECT j.w_day,
           j.w_zone,
           j.w_key,
           MIN(j.w_name),
           j.v_student,
           ps.full_name,
           -- 학년·반·번호가 비어 있으면 학번(5자리: 학년 1 + 반 2 + 번호 2)에서 계산
           COALESCE(ps.grade,          CASE WHEN ps.username ~ '^[1-3][0-9]{4}$' THEN substring(ps.username, 1, 1)::INT END),
           COALESCE(ps.class_number,   CASE WHEN ps.username ~ '^[1-3][0-9]{4}$' THEN substring(ps.username, 2, 2)::INT END),
           COALESCE(ps.student_number, CASE WHEN ps.username ~ '^[1-3][0-9]{4}$' THEN substring(ps.username, 4, 2)::INT END),
           BOOL_AND(j.bad IS NULL) AND COALESCE(SUM(m.m_minutes), 0) > 0,
           CASE WHEN BOOL_OR(j.bad = 'no_checkout') THEN 'no_checkout'
                WHEN BOOL_OR(j.bad = 'out_of_window') THEN 'out_of_window'
                WHEN COALESCE(SUM(m.m_minutes), 0) <= 0 THEN 'no_session' END,
           sca.judge_late(MIN(j.v_in), MIN(j.w_cstart), MIN(j.w_cend), MIN(j.w_end)),
           BOOL_AND(j.bad IS NULL) AND COALESCE(SUM(m.m_minutes), 0) > 0
             AND sca.judge_early_leave(MAX(j.v_out), MIN(j.w_cstart), MIN(j.w_cend), MIN(j.w_start)),
           MIN(j.v_in),
           MAX(j.v_out),
           CASE WHEN BOOL_AND(j.bad IS NULL) THEN ROUND(COALESCE(SUM(m.m_minutes), 0), 1) ELSE 0 END,
           COUNT(DISTINCT j.v_id)::INT,
           BOOL_OR(j.v_manual),
           MIN(j.w_start),
           MIN(j.w_end),
           MIN(j.w_cstart),
           MIN(j.w_cend),
           ps.username
    FROM judged j
    LEFT JOIN mins m ON m.m_visit = j.v_id AND m.m_key = j.w_key AND m.m_day = j.w_day
    LEFT JOIN sca.profiles_student ps ON ps.id = j.v_student
    GROUP BY j.w_day, j.w_zone, j.w_key, j.v_student, ps.full_name, ps.grade, ps.class_number, ps.student_number, ps.username
    ORDER BY j.w_day, j.w_zone, MIN(j.w_start), ps.username;
$$;

-- 교사/관리자용 (오늘처럼 아직 확정 전인 날짜를 실시간으로 볼 때)
CREATE FUNCTION sca.attendance_report(p_from DATE, p_to DATE, p_zone_id INTEGER DEFAULT NULL)
RETURNS TABLE (
    report_date DATE, zone_id INTEGER, group_key TEXT, group_name TEXT,
    student_id UUID, student_name TEXT, grade INTEGER, class_number INTEGER, student_number INTEGER,
    is_valid BOOLEAN, invalid_reason TEXT, is_late BOOLEAN, is_early_leave BOOLEAN,
    first_check_in TIMESTAMPTZ, last_check_out TIMESTAMPTZ, study_minutes NUMERIC, visit_count INTEGER, has_manual BOOLEAN,
    group_start TIMESTAMPTZ, group_end TIMESTAMPTZ, core_start TIMESTAMPTZ, core_end TIMESTAMPTZ, student_code TEXT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 볼 수 있습니다.'; END IF;
    IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 400일까지만 계산할 수 있습니다.'; END IF;
    RETURN QUERY SELECT * FROM sca._attendance_report(p_from, p_to, p_zone_id);
END;
$$;


-- ── 11-2. 출결 확정 ────────────────────────────────────────────────
-- 날짜가 속한 운영 기간·학기 (운영 기간 밖 = 방학 → period/semester 없음, 학년도는 3월 시작 기준)
CREATE OR REPLACE FUNCTION sca.period_of_date(p_date DATE)
RETURNS TABLE (academic_year INTEGER, period_no INTEGER, period_name TEXT, semester SMALLINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $$
    SELECT * FROM (
        SELECT q.academic_year, q.quarter, COALESCE(NULLIF(TRIM(q.quarter_name), ''), q.quarter || '번 기간'),
               COALESCE(q.semester, CASE WHEN q.quarter <= 2 THEN 1 ELSE 2 END)::SMALLINT
        FROM sca.operation_quarters q
        WHERE q.start_date IS NOT NULL AND q.end_date IS NOT NULL AND p_date BETWEEN q.start_date AND q.end_date
        ORDER BY q.start_date DESC
        LIMIT 1
    ) found
    UNION ALL
    SELECT (CASE WHEN EXTRACT(MONTH FROM p_date) >= 3 THEN EXTRACT(YEAR FROM p_date) ELSE EXTRACT(YEAR FROM p_date) - 1 END)::INT,
           NULL::INT, NULL::TEXT, NULL::SMALLINT
    WHERE NOT EXISTS (
        SELECT 1 FROM sca.operation_quarters q
        WHERE q.start_date IS NOT NULL AND q.end_date IS NOT NULL AND p_date BETWEEN q.start_date AND q.end_date
    );
$$;

-- 하루 확정 (이미 확정된 날이면 다시 계산해서 덮어씀)
CREATE OR REPLACE FUNCTION sca.finalize_day(p_date DATE, p_zone_id INTEGER DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_count INTEGER;
    v_year INTEGER; v_pno INTEGER; v_pname TEXT; v_sem SMALLINT;
BEGIN
    SELECT p.academic_year, p.period_no, p.period_name, p.semester
      INTO v_year, v_pno, v_pname, v_sem
    FROM sca.period_of_date(p_date) p;

    DELETE FROM sca.attendance_daily a
    WHERE a.report_date = p_date AND (p_zone_id IS NULL OR a.zone_id = p_zone_id);

    INSERT INTO sca.attendance_daily (
        report_date, zone_id, group_key, group_name, group_start, group_end, core_start, core_end,
        student_id, student_name, student_code, grade, class_number, student_number,
        is_valid, invalid_reason, is_late, is_early_leave, first_check_in, last_check_out,
        study_minutes, visit_count, has_manual, academic_year, period_no, period_name, semester, finalized_at
    )
    SELECT r.report_date, r.zone_id, r.group_key, r.group_name, r.group_start, r.group_end, r.core_start, r.core_end,
           r.student_id, r.student_name, r.student_code, r.grade, r.class_number, r.student_number,
           r.is_valid, r.invalid_reason, r.is_late, r.is_early_leave, r.first_check_in, r.last_check_out,
           COALESCE(r.study_minutes, 0), r.visit_count, r.has_manual, v_year, v_pno, v_pname, v_sem, NOW()
    FROM sca._attendance_report(p_date, p_date, p_zone_id) r
    WHERE r.student_id IS NOT NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;

    INSERT INTO sca.attendance_days (report_date, zone_id, row_count, finalized_at)
    SELECT p_date, z.id,
           (SELECT count(*) FROM sca.attendance_daily a WHERE a.report_date = p_date AND a.zone_id = z.id),
           NOW()
    FROM sca.zones z
    WHERE p_zone_id IS NULL OR z.id = p_zone_id
    ON CONFLICT (report_date, zone_id) DO UPDATE
        SET row_count = EXCLUDED.row_count, finalized_at = EXCLUDED.finalized_at;

    RETURN v_count;
END;
$$;

-- 밀린 날짜 확정 (어제까지, 자정 직후 1시간은 그저께까지). 키오스크가 1분마다 호출
CREATE OR REPLACE FUNCTION sca._finalize_pending(p_zone_id INTEGER DEFAULT NULL, p_max_days INTEGER DEFAULT 62)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_last DATE := ((NOW() - INTERVAL '1 hour') AT TIME ZONE 'Asia/Seoul')::DATE - 1;
    z RECORD;
    d DATE;
    n INTEGER := 0;
BEGIN
    -- 여러 키오스크가 동시에 부르면 하나만 작업
    IF NOT pg_try_advisory_xact_lock(hashtext('sca_finalize_pending')) THEN RETURN 0; END IF;
    FOR z IN SELECT id FROM sca.zones WHERE p_zone_id IS NULL OR id = p_zone_id ORDER BY id LOOP
        d := COALESCE(
            (SELECT MAX(ad.report_date) + 1 FROM sca.attendance_days ad WHERE ad.zone_id = z.id),
            (SELECT MIN((v.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE) FROM sca.visits v WHERE v.zone_id = z.id)
        );
        WHILE d IS NOT NULL AND d <= v_last AND n < p_max_days LOOP
            PERFORM sca.finalize_day(d, z.id);
            n := n + 1;
            d := d + 1;
        END LOOP;
    END LOOP;
    RETURN n;
END;
$$;

-- 교사/관리자: 통계 화면을 열 때 밀린 날짜 확정 (키오스크가 꺼져 있던 날 대비)
CREATE OR REPLACE FUNCTION sca.refresh_attendance()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 할 수 있습니다.'; END IF;
    RETURN sca._finalize_pending(NULL, 400);
END;
$$;

-- 관리자: 기간 다시 확정 (세션 설정을 바꾼 뒤 일부러 과거에도 반영하고 싶을 때)
CREATE OR REPLACE FUNCTION sca.refinalize_range(p_from DATE, p_to DATE, p_zone_id INTEGER DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE
    v_last DATE := ((NOW() - INTERVAL '1 hour') AT TIME ZONE 'Asia/Seoul')::DATE - 1;
    d DATE;
    n INTEGER := 0;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 할 수 있습니다.'; END IF;
    IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인하세요.'; END IF;
    IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 400일까지만 다시 확정할 수 있습니다.'; END IF;
    d := p_from;
    WHILE d <= LEAST(p_to, v_last) LOOP
        PERFORM sca.finalize_day(d, p_zone_id);
        n := n + 1;
        d := d + 1;
    END LOOP;
    RETURN n;
END;
$$;

-- 이미 확정된 지난 날짜의 입·퇴실 기록이 바뀌면 (교사 수동 처리 등) 그날만 자동으로 다시 확정
CREATE OR REPLACE FUNCTION sca._refinalize_if_done(p_date DATE, p_zone_id INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
BEGIN
    IF p_date IS NULL OR p_zone_id IS NULL THEN RETURN; END IF;
    IF p_date >= (NOW() AT TIME ZONE 'Asia/Seoul')::DATE THEN RETURN; END IF;
    IF EXISTS (SELECT 1 FROM sca.attendance_days WHERE report_date = p_date AND zone_id = p_zone_id) THEN
        PERFORM sca.finalize_day(p_date, p_zone_id);
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION sca._visits_changed()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $$
DECLARE r RECORD;
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        FOR r IN SELECT DISTINCT (o.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE AS dd, o.zone_id FROM old_rows o LOOP
            PERFORM sca._refinalize_if_done(r.dd, r.zone_id);
        END LOOP;
    END IF;
    IF TG_OP IN ('UPDATE', 'INSERT') THEN
        FOR r IN SELECT DISTINCT (nw.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE AS dd, nw.zone_id FROM new_rows nw LOOP
            PERFORM sca._refinalize_if_done(r.dd, r.zone_id);
        END LOOP;
    END IF;
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_sca_visits_refinalize_ins ON sca.visits;
DROP TRIGGER IF EXISTS trg_sca_visits_refinalize_upd ON sca.visits;
DROP TRIGGER IF EXISTS trg_sca_visits_refinalize_del ON sca.visits;
CREATE TRIGGER trg_sca_visits_refinalize_ins AFTER INSERT ON sca.visits
    REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION sca._visits_changed();
CREATE TRIGGER trg_sca_visits_refinalize_upd AFTER UPDATE ON sca.visits
    REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION sca._visits_changed();
CREATE TRIGGER trg_sca_visits_refinalize_del AFTER DELETE ON sca.visits
    REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION sca._visits_changed();


-- ── 11-3. 공부 시간 랭킹 (확정 기록 기준) ───────────────────────────
-- 이름 가리기: 김민수 → 김○수, 이현 → 이○
CREATE OR REPLACE FUNCTION sca.mask_name(p TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $fn$
    SELECT CASE
        WHEN p IS NULL OR length(p) < 2 THEN p
        WHEN length(p) = 2 THEN left(p, 1) || '○'
        ELSE left(p, 1) || repeat('○', length(p) - 2) || right(p, 1)
    END;
$fn$;

-- 교사/관리자: 전체 순위와 실명·학번
-- 학생·학부모: 상위 10명(이름 가림) + 본인 순위 (p_student_id + p_student_code 가 맞을 때만 본인 표시)
DROP FUNCTION IF EXISTS sca.study_ranking(DATE, DATE, INTEGER, INTEGER, UUID, TEXT);
CREATE FUNCTION sca.study_ranking(
    p_from DATE, p_to DATE, p_zone_id INTEGER DEFAULT NULL, p_limit INTEGER DEFAULT 10,
    p_student_id UUID DEFAULT NULL, p_student_code TEXT DEFAULT NULL
)
RETURNS TABLE (
    rank INTEGER, is_me BOOLEAN, student_id UUID, display_name TEXT, student_code TEXT,
    grade INTEGER, class_number INTEGER, study_minutes NUMERIC, days INTEGER
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    v_staff BOOLEAN := sca.is_staff();
    v_me UUID;
BEGIN
    IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 400일까지만 계산할 수 있습니다.'; END IF;
    -- 본인 확인: 학번이 맞아야 본인 순위를 보여 줌
    SELECT ps.id INTO v_me FROM sca.profiles_student ps
    WHERE ps.id = p_student_id AND ps.username = TRIM(COALESCE(p_student_code, ''));

    RETURN QUERY
    WITH agg AS (
        SELECT a.student_id AS sid,
               (ARRAY_AGG(a.student_name ORDER BY a.report_date DESC))[1] AS nm,
               (ARRAY_AGG(a.student_code ORDER BY a.report_date DESC))[1] AS code,
               (ARRAY_AGG(a.grade ORDER BY a.report_date DESC))[1] AS gr,
               (ARRAY_AGG(a.class_number ORDER BY a.report_date DESC))[1] AS cls,
               SUM(CASE WHEN a.is_valid THEN a.study_minutes ELSE 0 END) AS mins,
               COUNT(DISTINCT a.report_date) FILTER (WHERE a.is_valid) AS dys
        FROM sca.attendance_daily a
        WHERE a.report_date BETWEEN p_from AND p_to
          AND (p_zone_id IS NULL OR a.zone_id = p_zone_id)
        GROUP BY a.student_id
        HAVING SUM(CASE WHEN a.is_valid THEN a.study_minutes ELSE 0 END) > 0
    ),
    ranked AS (
        SELECT agg.*, (RANK() OVER (ORDER BY agg.mins DESC))::INT AS rk FROM agg
    )
    SELECT r.rk,
           (v_me IS NOT NULL AND r.sid = v_me),
           CASE WHEN v_staff THEN r.sid END,
           CASE WHEN v_staff OR (v_me IS NOT NULL AND r.sid = v_me) THEN r.nm ELSE sca.mask_name(r.nm) END,
           CASE WHEN v_staff THEN r.code END,
           r.gr,
           CASE WHEN v_staff THEN r.cls END,
           ROUND(r.mins, 0),
           r.dys::INT
    FROM ranked r
    WHERE r.rk <= CASE WHEN v_staff THEN GREATEST(COALESCE(p_limit, 10), 1) ELSE LEAST(GREATEST(COALESCE(p_limit, 10), 1), 10) END
       OR (v_me IS NOT NULL AND r.sid = v_me)
    ORDER BY r.rk, r.nm;
END;
$fn$;


-- ── 11-4. 학생·학부모 화면용 내 출결 (본인 확인: 학생 id + 학번 + 휴대폰 번호) ──
CREATE OR REPLACE FUNCTION sca.student_overview(p_student_id UUID, p_student_code TEXT, p_phone TEXT, p_from DATE, p_to DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    ps sca.profiles_student%ROWTYPE;
    v_today DATE := (NOW() AT TIME ZONE 'Asia/Seoul')::DATE;
    v_zone INTEGER;
    v_vid UUID; v_in TIMESTAMPTZ; v_vzone INTEGER; v_seat TEXT;
BEGIN
    SELECT * INTO ps FROM sca.profiles_student WHERE id = p_student_id AND username = TRIM(COALESCE(p_student_code, ''));
    IF NOT FOUND OR NOT EXISTS (
        SELECT 1 FROM sca.applicant_pool a
        WHERE a.id = p_student_id
          AND regexp_replace(COALESCE(a.phone_number, ''), '\D', '', 'g') <> ''
          AND regexp_replace(COALESCE(a.phone_number, ''), '\D', '', 'g') = regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g')
    ) THEN
        RAISE EXCEPTION '학생 정보를 확인할 수 없습니다. 다시 로그인하세요.';
    END IF;
    IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 400일까지만 볼 수 있습니다.'; END IF;

    SELECT v.id, v.check_in_at, v.zone_id, COALESCE(st.display_number, st.seat_number)
      INTO v_vid, v_in, v_vzone, v_seat
    FROM sca.visits v LEFT JOIN sca.seats st ON st.id = v.seat_id
    WHERE v.student_id = ps.id AND v.status = 'open'
    LIMIT 1;

    v_zone := COALESCE(
        v_vzone,
        (SELECT v.zone_id FROM sca.visits v WHERE v.student_id = ps.id ORDER BY v.check_in_at DESC LIMIT 1),
        (SELECT z.id FROM sca.zones z WHERE z.is_active ORDER BY z.created_at LIMIT 1)
    );

    RETURN jsonb_build_object(
        'server_time', NOW(),
        'student', jsonb_build_object(
            'name', ps.full_name, 'code', ps.username,
            'grade', COALESCE(ps.grade, CASE WHEN ps.username ~ '^[1-3][0-9]{4}$' THEN substring(ps.username, 1, 1)::INT END),
            'class', COALESCE(ps.class_number, CASE WHEN ps.username ~ '^[1-3][0-9]{4}$' THEN substring(ps.username, 2, 2)::INT END)
        ),
        'zone', jsonb_build_object('id', v_zone, 'name', (SELECT z.name FROM sca.zones z WHERE z.id = v_zone)),
        'strike', sca.strike_status(ps.id),
        'open_visit', CASE WHEN v_vid IS NULL THEN NULL ELSE jsonb_build_object(
            'check_in_at', v_in, 'seat_label', v_seat,
            'zone_name', (SELECT z.name FROM sca.zones z WHERE z.id = v_vzone),
            'deadline', sca.visit_deadline(v_in, v_vzone)) END,
        'windows', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'name', w.group_name, 'core_start', w.core_start, 'core_end', w.core_end,
                'group_start', w.group_start, 'group_end', w.group_end,
                'entry_open', w.entry_open, 'exit_close', w.exit_close, 'has_extension', w.has_extension
            ) ORDER BY w.group_start), '[]'::jsonb)
            FROM sca.session_group_windows(v_today, v_zone) w),
        'today', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'group_name', t.group_name, 'core_start', t.core_start, 'core_end', t.core_end,
                'is_valid', t.is_valid, 'invalid_reason', t.invalid_reason, 'is_late', t.is_late, 'is_early_leave', t.is_early_leave,
                'first_check_in', t.first_check_in, 'last_check_out', t.last_check_out, 'study_minutes', t.study_minutes,
                'visit_count', t.visit_count
            ) ORDER BY t.first_check_in), '[]'::jsonb)
            FROM sca._attendance_report(v_today, v_today, NULL) t WHERE t.student_id = ps.id),
        'days', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'date', a.report_date, 'group_name', a.group_name,
                'is_valid', a.is_valid, 'invalid_reason', a.invalid_reason, 'is_late', a.is_late, 'is_early_leave', a.is_early_leave,
                'first_check_in', a.first_check_in, 'last_check_out', a.last_check_out, 'study_minutes', a.study_minutes
            ) ORDER BY a.report_date, a.group_start), '[]'::jsonb)
            FROM sca.attendance_daily a
            WHERE a.student_id = ps.id AND a.report_date BETWEEN p_from AND p_to AND a.report_date < v_today)
    );
END;
$fn$;


-- ── 11-5. 퇴실 누락 스트라이크 (3회 아웃) ───────────────────────────
--   지금 운영 기간 안에서 퇴실 누락(no_checkout)이 있었던 날을 하루 1회로 셈 (관리자 해제 이후 것만)
--   스트라이크 한도(3)째 날의 다음 날부터 그 운영 기간이 끝날 때까지 입실 제한. 운영 기간 밖(방학)은 제한 없음
--   교사가 '퇴실 누락 구제'를 하면 그 기록은 no_checkout 이 아니므로 자동으로 빠짐
CREATE OR REPLACE FUNCTION sca._strike_list(p_student_id UUID DEFAULT NULL)
RETURNS TABLE (
    student_id UUID, student_name TEXT, student_code TEXT,
    period_name TEXT, period_start DATE, period_end DATE,
    strikes INTEGER, strike_dates DATE[], banned BOOLEAN, banned_from DATE, released_at TIMESTAMPTZ
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
    WITH t AS (
        SELECT (NOW() AT TIME ZONE 'Asia/Seoul')::DATE AS today,
               GREATEST((sca.checkin_rules()->>'strike_limit')::INT, 1) AS lim
    ),
    per AS (
        SELECT q.start_date AS ps, q.end_date AS pe,
               COALESCE(NULLIF(TRIM(q.quarter_name), ''), q.quarter || '번 기간') AS pn
        FROM sca.operation_quarters q CROSS JOIN t
        WHERE q.start_date IS NOT NULL AND q.end_date IS NOT NULL AND t.today BETWEEN q.start_date AND q.end_date
        ORDER BY q.start_date DESC
        LIMIT 1
    ),
    rel AS (
        SELECT r.student_id AS sid, MAX(r.released_at) AS ra
        FROM sca.strike_releases r JOIN per ON r.period_start = per.ps
        GROUP BY r.student_id
    ),
    sd AS (
        SELECT v.student_id AS sid, (v.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE AS d
        FROM sca.visits v
        CROSS JOIN per
        LEFT JOIN rel ON rel.sid = v.student_id
        WHERE v.status = 'no_checkout'
          AND (p_student_id IS NULL OR v.student_id = p_student_id)
          AND (v.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE BETWEEN per.ps AND per.pe
          AND (rel.ra IS NULL OR v.check_in_at > rel.ra)
        GROUP BY 1, 2
    ),
    agg AS (
        SELECT sd.sid, ARRAY_AGG(sd.d ORDER BY sd.d) AS ds FROM sd GROUP BY sd.sid
    )
    SELECT agg.sid, p.full_name, p.username,
           per.pn, per.ps, per.pe,
           cardinality(agg.ds),
           agg.ds,
           (cardinality(agg.ds) >= t.lim AND agg.ds[t.lim] < t.today),
           CASE WHEN cardinality(agg.ds) >= t.lim THEN agg.ds[t.lim] + 1 END,
           rel.ra
    FROM agg
    CROSS JOIN per
    CROSS JOIN t
    LEFT JOIN sca.profiles_student p ON p.id = agg.sid
    LEFT JOIN rel ON rel.sid = agg.sid
    ORDER BY cardinality(agg.ds) DESC, p.username;
$fn$;

-- 학생 한 명의 스트라이크 상태 (키오스크·학생 화면용)
CREATE OR REPLACE FUNCTION sca.strike_status(p_student_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
    SELECT COALESCE(
        (SELECT jsonb_build_object(
                    'strikes', s.strikes, 'limit', GREATEST((sca.checkin_rules()->>'strike_limit')::INT, 1),
                    'dates', to_jsonb(s.strike_dates), 'banned', s.banned,
                    'banned_from', s.banned_from, 'banned_until', s.period_end, 'period_name', s.period_name)
         FROM sca._strike_list(p_student_id) s),
        jsonb_build_object('strikes', 0, 'limit', GREATEST((sca.checkin_rules()->>'strike_limit')::INT, 1), 'banned', FALSE)
    );
$fn$;

-- 교사·관리자: 지금 운영 기간 스트라이크 목록
DROP FUNCTION IF EXISTS sca.strike_overview();
CREATE FUNCTION sca.strike_overview()
RETURNS TABLE (
    student_id UUID, student_name TEXT, student_code TEXT,
    period_name TEXT, period_start DATE, period_end DATE,
    strikes INTEGER, strike_dates DATE[], banned BOOLEAN, banned_from DATE, released_at TIMESTAMPTZ
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 볼 수 있습니다.'; END IF;
    RETURN QUERY SELECT * FROM sca._strike_list(NULL);
END;
$fn$;

-- 관리자: 이용 제한(스트라이크) 해제. 지금 운영 기간의 스트라이크를 0부터 다시 셈
CREATE OR REPLACE FUNCTION sca.strike_release(p_student_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE v_ps DATE;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 해제할 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION '해제 사유를 입력하세요.'; END IF;
    SELECT q.start_date INTO v_ps FROM sca.operation_quarters q
    WHERE q.start_date IS NOT NULL AND q.end_date IS NOT NULL
      AND (NOW() AT TIME ZONE 'Asia/Seoul')::DATE BETWEEN q.start_date AND q.end_date
    ORDER BY q.start_date DESC LIMIT 1;
    IF v_ps IS NULL THEN RAISE EXCEPTION '지금은 운영 기간이 아니라 해제할 스트라이크가 없습니다.'; END IF;
    INSERT INTO sca.strike_releases (student_id, period_start, reason, released_by)
    VALUES (p_student_id, v_ps, TRIM(p_reason), auth.uid());
END;
$fn$;


-- ── 11-6. 감독 교사 명단 ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION sca._duty_actor_name()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
    SELECT COALESCE((SELECT NULLIF(p.full_name, '') FROM sca.profiles p WHERE p.id = auth.uid()), '관리자');
$fn$;

-- 한 명 추가·수정 (p_row: duty_teachers 열 이름의 JSON, id 가 있으면 수정)
CREATE OR REPLACE FUNCTION sca.duty_teacher_save(p_row JSONB, p_reason TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    r sca.duty_teachers;
    v_before JSONB;
    v_id UUID;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 수정할 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION '변경 사유를 입력하세요.'; END IF;
    r := jsonb_populate_record(NULL::sca.duty_teachers, p_row);
    IF COALESCE(TRIM(r.name), '') = '' THEN RAISE EXCEPTION '성명을 입력하세요.'; END IF;

    IF r.id IS NOT NULL THEN
        SELECT to_jsonb(t) INTO v_before FROM sca.duty_teachers t WHERE t.id = r.id;
        IF v_before IS NULL THEN RAISE EXCEPTION '교사를 찾을 수 없습니다.'; END IF;
        UPDATE sca.duty_teachers SET
            seq = r.seq, name = TRIM(r.name), department = NULLIF(TRIM(COALESCE(r.department, '')), ''),
            birth_year = r.birth_year,
            s1_start = r.s1_start, s1_end = r.s1_end, s1_leave = COALESCE(r.s1_leave, FALSE),
            s2_start = r.s2_start, s2_end = r.s2_end, s2_leave = COALESCE(r.s2_leave, FALSE),
            preferred_days = COALESCE(r.preferred_days, '{}'), unavailable_days = COALESCE(r.unavailable_days, '{}'),
            opt_out = COALESCE(r.opt_out, FALSE), memo = NULLIF(TRIM(COALESCE(r.memo, '')), ''), updated_at = NOW()
        WHERE id = r.id;
        v_id := r.id;
    ELSE
        IF r.academic_year IS NULL THEN RAISE EXCEPTION '학년도가 필요합니다.'; END IF;
        INSERT INTO sca.duty_teachers (academic_year, seq, name, department, birth_year,
            s1_start, s1_end, s1_leave, s2_start, s2_end, s2_leave, preferred_days, unavailable_days, opt_out, memo)
        VALUES (r.academic_year,
            COALESCE(r.seq, (SELECT COALESCE(MAX(seq), 0) + 1 FROM sca.duty_teachers WHERE academic_year = r.academic_year)),
            TRIM(r.name), NULLIF(TRIM(COALESCE(r.department, '')), ''), r.birth_year,
            r.s1_start, r.s1_end, COALESCE(r.s1_leave, FALSE), r.s2_start, r.s2_end, COALESCE(r.s2_leave, FALSE),
            COALESCE(r.preferred_days, '{}'), COALESCE(r.unavailable_days, '{}'), COALESCE(r.opt_out, FALSE),
            NULLIF(TRIM(COALESCE(r.memo, '')), ''))
        RETURNING id INTO v_id;
    END IF;

    INSERT INTO sca.duty_change_log (academic_year, target, target_id, action, summary, detail, reason, changed_by, changed_by_name)
    SELECT t.academic_year, 'teacher', t.id,
           CASE WHEN v_before IS NULL THEN 'add' ELSE 'edit' END,
           CASE WHEN v_before IS NULL THEN t.name || ' 교사 추가' ELSE t.name || ' 교사 정보 수정' END,
           jsonb_build_object('before', v_before, 'after', to_jsonb(t)),
           TRIM(p_reason), auth.uid(), sca._duty_actor_name()
    FROM sca.duty_teachers t WHERE t.id = v_id;
    RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION sca.duty_teacher_delete(p_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE v_before sca.duty_teachers;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 삭제할 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION '삭제 사유를 입력하세요.'; END IF;
    SELECT * INTO v_before FROM sca.duty_teachers WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION '교사를 찾을 수 없습니다.'; END IF;
    DELETE FROM sca.duty_teachers WHERE id = p_id;
    INSERT INTO sca.duty_change_log (academic_year, target, target_id, action, summary, detail, reason, changed_by, changed_by_name)
    VALUES (v_before.academic_year, 'teacher', p_id, 'delete', v_before.name || ' 교사 삭제',
            jsonb_build_object('before', to_jsonb(v_before)), TRIM(p_reason), auth.uid(), sca._duty_actor_name());
END;
$fn$;

-- 엑셀 명단 한꺼번에 등록. p_replace = TRUE 이면 그 학년도 명단을 지우고 새로 등록
CREATE OR REPLACE FUNCTION sca.duty_teachers_import(p_year INTEGER, p_rows JSONB, p_replace BOOLEAN)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE v_count INTEGER; v_removed INTEGER := 0;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 등록할 수 있습니다.'; END IF;
    IF p_year IS NULL THEN RAISE EXCEPTION '학년도가 필요합니다.'; END IF;
    IF p_replace THEN
        DELETE FROM sca.duty_teachers WHERE academic_year = p_year;
        GET DIAGNOSTICS v_removed = ROW_COUNT;
    END IF;
    INSERT INTO sca.duty_teachers (academic_year, seq, name, department, birth_year,
        s1_start, s1_end, s1_leave, s2_start, s2_end, s2_leave, preferred_days, unavailable_days, opt_out, memo)
    SELECT p_year, x.seq, TRIM(x.name), NULLIF(TRIM(COALESCE(x.department, '')), ''), x.birth_year,
           x.s1_start, x.s1_end, COALESCE(x.s1_leave, FALSE), x.s2_start, x.s2_end, COALESCE(x.s2_leave, FALSE),
           COALESCE(x.preferred_days, '{}'), COALESCE(x.unavailable_days, '{}'), COALESCE(x.opt_out, FALSE),
           NULLIF(TRIM(COALESCE(x.memo, '')), '')
    FROM jsonb_populate_recordset(NULL::sca.duty_teachers, p_rows) x
    WHERE COALESCE(TRIM(x.name), '') <> '';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    INSERT INTO sca.duty_change_log (academic_year, target, action, summary, detail, reason, changed_by, changed_by_name)
    VALUES (p_year, 'import', 'import',
            CASE WHEN p_replace THEN format('엑셀로 명단 새로 등록 (%s명, 기존 %s명 교체)', v_count, v_removed)
                 ELSE format('엑셀로 명단 추가 (%s명)', v_count) END,
            jsonb_build_object('count', v_count, 'removed', v_removed, 'replace', p_replace),
            '엑셀 업로드', auth.uid(), sca._duty_actor_name());
    RETURN v_count;
END;
$fn$;


-- ── 11-7. 감독 배정 ────────────────────────────────────────────────
-- 그날 한 학습 공간의 감독 칸 (내부용, 감독표·자동 배정·서명이 모두 이 기준을 씀)
--   · 세션 묶음마다 1칸. 묶음 앞뒤에 이어 붙은 특별 세션은
--       duty_separate = FALSE → 그 묶음 칸의 감독 시간이 늘어남 (is_extended)
--       duty_separate = TRUE  → 감독 칸을 따로 만듦 (group_key 'x' + 세션 id, is_extra)
--   · 단독 특별 세션('s' + 세션 id)은 원래 따로 1칸
--   · duty_start/duty_end: 감독할 시간, base_start/base_end: 원래 묶음 시간(늘어나기 전)
CREATE OR REPLACE FUNCTION sca._duty_day_slots(p_date DATE, p_zone_id INTEGER)
RETURNS TABLE (
    group_key TEXT, group_name TEXT, duty_start TIMESTAMPTZ, duty_end TIMESTAMPTZ,
    base_start TIMESTAMPTZ, base_end TIMESTAMPTZ, is_extended BOOLEAN, is_extra BOOLEAN, session_ids INTEGER[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
    WITH w AS (SELECT * FROM sca.session_group_windows(p_date, p_zone_id)),
    s AS (
        SELECT w.group_key AS gkey, w.group_name AS gname, w.core_start, w.core_end, se.id AS sid, se.name AS sname,
               (se.one_off_date IS NOT NULL AND se.duty_separate AND w.group_key <> 's' || se.id::TEXT) AS sep,
               (p_date + se.start_time) AT TIME ZONE 'Asia/Seoul' AS st,
               (p_date + se.end_time)   AT TIME ZONE 'Asia/Seoul' AS en
        FROM w CROSS JOIN LATERAL unnest(w.session_ids) AS u(sid)
        JOIN sca.sessions se ON se.id = u.sid
    )
    SELECT s.gkey, s.gname,
           MIN(s.st) FILTER (WHERE NOT s.sep), MAX(s.en) FILTER (WHERE NOT s.sep),
           s.core_start, s.core_end,
           (MIN(s.st) FILTER (WHERE NOT s.sep) < s.core_start OR MAX(s.en) FILTER (WHERE NOT s.sep) > s.core_end),
           FALSE,
           ARRAY_AGG(s.sid ORDER BY s.st) FILTER (WHERE NOT s.sep)
    FROM s
    GROUP BY s.gkey, s.gname, s.core_start, s.core_end
    HAVING COUNT(*) FILTER (WHERE NOT s.sep) > 0
    UNION ALL
    SELECT 'x' || s.sid::TEXT, s.sname || ' (' || s.gname || ' 연장)', s.st, s.en, s.st, s.en, FALSE, TRUE, ARRAY[s.sid]
    FROM s WHERE s.sep
    ORDER BY 3;
$fn$;

-- 기간 안의 감독 칸 (운영하는 날 × 학습 공간 × 감독 칸). 학기는 운영 기간 기준(방학이면 NULL)
--   core_start/core_end = 감독할 시간 (이어 붙은 특별 세션으로 늘어났으면 늘어난 시간)
DROP FUNCTION IF EXISTS sca.duty_slots(DATE, DATE);
CREATE FUNCTION sca.duty_slots(p_from DATE, p_to DATE)
RETURNS TABLE (
    slot_date DATE, zone_id INTEGER, zone_name TEXT, group_key TEXT, group_name TEXT,
    core_start TIMESTAMPTZ, core_end TIMESTAMPTZ, session_ids INTEGER[], semester SMALLINT,
    base_start TIMESTAMPTZ, base_end TIMESTAMPTZ, is_extended BOOLEAN, is_extra BOOLEAN
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사/관리자만 볼 수 있습니다.'; END IF;
    IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 400일까지만 계산할 수 있습니다.'; END IF;
    RETURN QUERY
    SELECT d::DATE, z.id, z.name, w.group_key, w.group_name, w.duty_start, w.duty_end, w.session_ids,
           (SELECT p.semester FROM sca.period_of_date(d::DATE) p),
           w.base_start, w.base_end, w.is_extended, w.is_extra
    FROM generate_series(p_from, p_to, INTERVAL '1 day') d
    CROSS JOIN sca.zones z
    CROSS JOIN LATERAL sca._duty_day_slots(d::DATE, z.id) w
    WHERE z.is_active
    ORDER BY 1, w.duty_start, z.id;
END;
$fn$;

-- 자동 배정 확정
--   p_fill_only = FALSE: 기간 안의 '서명 전' 칸을 지우고 새 배정으로 채움 (서명한 칸·지난 날짜·감독 없음 칸은 그대로)
--   p_fill_only = TRUE : 이미 배정된 칸은 그대로 두고 빈 칸만 채움 (분기 중 특별 시간이 생겼을 때)
--   p_rows: [{date, zone_id, group_key, group_name, slot_start, slot_end, duty_teacher_id, supervisor_name}]
DROP FUNCTION IF EXISTS sca.duty_assign_apply(INTEGER, DATE, DATE, JSONB, TEXT);
CREATE OR REPLACE FUNCTION sca.duty_assign_apply(p_year INTEGER, p_from DATE, p_to DATE, p_rows JSONB, p_reason TEXT, p_fill_only BOOLEAN DEFAULT FALSE)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE v_removed INTEGER := 0; v_count INTEGER;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 확정할 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION '사유를 입력하세요.'; END IF;
    IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인하세요.'; END IF;

    IF NOT COALESCE(p_fill_only, FALSE) THEN
        DELETE FROM sca.supervision_assignments a
        WHERE a.group_key IS NOT NULL AND a.date BETWEEN p_from AND p_to
          AND a.signature_url IS NULL AND a.signed_at IS NULL AND NOT a.no_duty
          AND a.date >= (NOW() AT TIME ZONE 'Asia/Seoul')::DATE;
        GET DIAGNOSTICS v_removed = ROW_COUNT;
    END IF;

    INSERT INTO sca.supervision_assignments (date, zone_id, group_key, group_name, slot_start, slot_end,
        duty_teacher_id, supervisor_name, academic_year, source)
    SELECT x.date, x.zone_id, x.group_key, x.group_name, x.slot_start, x.slot_end,
           x.duty_teacher_id, x.supervisor_name, p_year, 'auto'
    FROM jsonb_to_recordset(p_rows) AS x(date DATE, zone_id INTEGER, group_key TEXT, group_name TEXT,
                                         slot_start TIMESTAMPTZ, slot_end TIMESTAMPTZ, duty_teacher_id UUID, supervisor_name TEXT)
    WHERE x.date BETWEEN p_from AND p_to AND x.date >= (NOW() AT TIME ZONE 'Asia/Seoul')::DATE
    ON CONFLICT (date, zone_id, group_key) WHERE group_key IS NOT NULL DO NOTHING;   -- 이미 있는 칸은 건드리지 않음
    GET DIAGNOSTICS v_count = ROW_COUNT;

    INSERT INTO sca.duty_change_log (academic_year, target, action, summary, detail, reason, changed_by, changed_by_name)
    VALUES (p_year, 'assignment', 'auto',
            CASE WHEN COALESCE(p_fill_only, FALSE)
                 THEN format('빈 칸 자동 배정 %s ~ %s (%s칸 배정, 기존 배정 유지)', p_from, p_to, v_count)
                 ELSE format('자동 배정 확정 %s ~ %s (%s칸 배정, 서명 전 %s칸 교체)', p_from, p_to, v_count, v_removed) END,
            jsonb_build_object('from', p_from, 'to', p_to, 'count', v_count, 'removed', v_removed, 'fill_only', COALESCE(p_fill_only, FALSE)),
            TRIM(p_reason), auth.uid(), sca._duty_actor_name());
    RETURN v_count;
END;
$fn$;


-- ── 11-8. 키오스크 감독자 서명 (로그인 없이, 키오스크 기기 열쇠로 확인) ──
CREATE OR REPLACE FUNCTION sca._kiosk_check(p_kiosk_id UUID, p_secret TEXT)
RETURNS sca.kiosks LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public, extensions AS $fn$
DECLARE k sca.kiosks%ROWTYPE;
BEGIN
    SELECT * INTO k FROM sca.kiosks WHERE id = p_kiosk_id;
    IF NOT FOUND OR k.secret_hash <> encode(extensions.digest(COALESCE(p_secret, ''), 'sha256'), 'hex') THEN
        RAISE EXCEPTION '등록되지 않은 키오스크입니다. 관리자에게 다시 등록을 요청하세요.';
    END IF;
    IF NOT k.is_active THEN RAISE EXCEPTION '사용이 중지된 키오스크입니다.'; END IF;
    RETURN k;
END;
$fn$;

-- 오늘 감독 칸 (모든 학습 공간 × 운영 묶음 + 배정·서명 상태) 과 감독 교사 명단(이름 대조용)
--  _duty_today_data / _duty_sign 은 키오스크(기기 열쇠)와 교사 휴대폰(로그인) 이 함께 쓰는 내부 함수
--  키오스크는 오늘만, 휴대폰은 날짜를 골라 지난 날짜도 서명 가능(앞으로 올 날짜는 안 됨)
DROP FUNCTION IF EXISTS sca._duty_today_data();
DROP FUNCTION IF EXISTS sca.duty_today();
DROP FUNCTION IF EXISTS sca._duty_sign(INTEGER, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS sca.duty_sign(INTEGER, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION sca._duty_today_data(p_date DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    v_today DATE := p_date;
    v_year INTEGER := (SELECT p.academic_year FROM sca.period_of_date(v_today) p);
BEGIN
    RETURN jsonb_build_object(
        'today', v_today,
        'is_today', v_today = (NOW() AT TIME ZONE 'Asia/Seoul')::DATE,
        'slots', COALESCE((
            SELECT jsonb_agg(x ORDER BY x->>'core_start', (x->>'zone_id')::INT) FROM (
                SELECT jsonb_build_object(
                    'zone_id', z.id, 'zone_name', z.name, 'group_key', w.group_key, 'group_name', w.group_name,
                    'core_start', w.duty_start, 'core_end', w.duty_end,
                    'base_start', w.base_start, 'base_end', w.base_end, 'is_extended', w.is_extended, 'is_extra', w.is_extra,
                    'no_duty', COALESCE(a.no_duty, FALSE), 'no_duty_reason', a.no_duty_reason,
                    'assignment_id', a.id, 'assigned_name', NULLIF(a.supervisor_name, ''),
                    'signer_name', a.signer_name, 'signed_at', a.signed_at, 'signature_url', a.signature_url) AS x
                FROM sca.zones z
                CROSS JOIN LATERAL sca._duty_day_slots(v_today, z.id) w
                LEFT JOIN sca.supervision_assignments a ON a.date = v_today AND a.zone_id = z.id AND a.group_key = w.group_key
                WHERE z.is_active
            ) t), '[]'::jsonb),
        'roster', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'department', d.department) ORDER BY d.name)
            FROM sca.duty_teachers d WHERE d.academic_year = v_year), '[]'::jsonb)
    );
END;
$fn$;

CREATE OR REPLACE FUNCTION sca.kiosk_duty_today(p_kiosk_id UUID, p_secret TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE k sca.kiosks;
BEGIN
    k := sca._kiosk_check(p_kiosk_id, p_secret);
    RETURN sca._duty_today_data((NOW() AT TIME ZONE 'Asia/Seoul')::DATE) || jsonb_build_object('kiosk_zone_id', k.zone_id);
END;
$fn$;

-- 교사 휴대폰(교사·관리자 로그인)용
CREATE OR REPLACE FUNCTION sca.duty_today(p_date DATE DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE v_date DATE := COALESCE(p_date, (NOW() AT TIME ZONE 'Asia/Seoul')::DATE);
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사 로그인이 필요합니다.'; END IF;
    IF v_date > (NOW() AT TIME ZONE 'Asia/Seoul')::DATE THEN RAISE EXCEPTION '앞으로 올 날짜에는 서명할 수 없습니다.'; END IF;
    RETURN sca._duty_today_data(v_date);
END;
$fn$;

-- 서명 저장 (재서명이면 덮어씀). 배정이 없던 칸이면 새로 만듦. 명단에 같은 이름이 한 명이면 그 교사로 연결
CREATE OR REPLACE FUNCTION sca._duty_sign(
    p_date DATE, p_zone_id INTEGER, p_group_key TEXT, p_signer_name TEXT, p_signature_url TEXT, p_source TEXT
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    v_today DATE := p_date;
    v_year INTEGER := (SELECT p.academic_year FROM sca.period_of_date(v_today) p);
    w RECORD;
    v_name TEXT := TRIM(COALESCE(p_signer_name, ''));
    v_tid UUID;
    v_old TEXT;
    v_id UUID;
BEGIN
    IF v_today IS NULL OR v_today > (NOW() AT TIME ZONE 'Asia/Seoul')::DATE THEN RAISE EXCEPTION '앞으로 올 날짜에는 서명할 수 없습니다.'; END IF;
    IF v_name = '' THEN RAISE EXCEPTION '이름을 입력하세요.'; END IF;
    IF COALESCE(p_signature_url, '') = '' THEN RAISE EXCEPTION '서명이 없습니다.'; END IF;
    SELECT * INTO w FROM sca._duty_day_slots(v_today, p_zone_id) g WHERE g.group_key = p_group_key;
    IF NOT FOUND THEN RAISE EXCEPTION '그날 운영하는 감독 시간이 아닙니다.'; END IF;

    IF (SELECT count(*) FROM sca.duty_teachers d WHERE d.academic_year = v_year AND d.name = v_name) = 1 THEN
        SELECT d.id INTO v_tid FROM sca.duty_teachers d WHERE d.academic_year = v_year AND d.name = v_name;
    END IF;

    SELECT a.id, a.signature_url INTO v_id, v_old FROM sca.supervision_assignments a
    WHERE a.date = v_today AND a.zone_id = p_zone_id AND a.group_key = p_group_key;
    IF v_id IS NULL THEN
        INSERT INTO sca.supervision_assignments (date, zone_id, group_key, group_name, slot_start, slot_end,
            supervisor_name, academic_year, source, signer_name, signer_teacher_id, signed_at, signature_url)
        VALUES (v_today, p_zone_id, p_group_key, w.group_name, w.duty_start, w.duty_end,
            v_name, v_year, p_source, v_name, v_tid, NOW(), p_signature_url)
        RETURNING id INTO v_id;
    ELSE
        UPDATE sca.supervision_assignments
        SET signer_name = v_name, signer_teacher_id = v_tid, signed_at = NOW(), signature_url = p_signature_url,
            -- 감독 없음 칸에 서명 → 배정 없이 그 자리에서 서명한 칸과 같게 (배정·교대 통계에 넣지 않음)
            source = CASE WHEN no_duty THEN p_source ELSE source END,
            no_duty = FALSE, supervisor_name = COALESCE(NULLIF(supervisor_name, ''), v_name), updated_at = NOW()
        WHERE id = v_id;
    END IF;
    RETURN jsonb_build_object('id', v_id, 'old_signature_url', v_old, 'in_roster', v_tid IS NOT NULL);
END;
$fn$;

CREATE OR REPLACE FUNCTION sca.kiosk_duty_sign(
    p_kiosk_id UUID, p_secret TEXT, p_zone_id INTEGER, p_group_key TEXT,
    p_signer_name TEXT, p_signature_url TEXT
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE k sca.kiosks;
BEGIN
    k := sca._kiosk_check(p_kiosk_id, p_secret);
    RETURN sca._duty_sign((NOW() AT TIME ZONE 'Asia/Seoul')::DATE, p_zone_id, p_group_key, p_signer_name, p_signature_url, 'kiosk');
END;
$fn$;

CREATE OR REPLACE FUNCTION sca.duty_sign(
    p_zone_id INTEGER, p_group_key TEXT, p_signer_name TEXT, p_signature_url TEXT, p_date DATE DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
BEGIN
    IF NOT sca.is_staff() THEN RAISE EXCEPTION '교사 로그인이 필요합니다.'; END IF;
    RETURN sca._duty_sign(COALESCE(p_date, (NOW() AT TIME ZONE 'Asia/Seoul')::DATE), p_zone_id, p_group_key, p_signer_name, p_signature_url, 'mobile');
END;
$fn$;


-- ── 11-9. 감독표 관리 (관리자: 칸별 바꾸기, 이어받기, 명단 연결, 서명 지우기 — 모두 사유와 기록) ──
CREATE OR REPLACE FUNCTION sca._duty_slot_label(p_date DATE, p_zone_id INTEGER, p_group_name TEXT)
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = sca, public AS $fn$
    SELECT to_char(p_date, 'FMMM/FMDD') || ' ' || COALESCE((SELECT z.name FROM sca.zones z WHERE z.id = p_zone_id), '') || ' ' || COALESCE(p_group_name, '');
$fn$;

-- 한 칸의 감독 교사 바꾸기 (p_teacher_id 가 NULL 이면 배정 비우기)
CREATE OR REPLACE FUNCTION sca.duty_slot_set(p_date DATE, p_zone_id INTEGER, p_group_key TEXT, p_teacher_id UUID, p_reason TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    a sca.supervision_assignments%ROWTYPE;
    t sca.duty_teachers%ROWTYPE;
    w RECORD;
    v_before JSONB;
    v_id UUID;
    v_label TEXT;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 바꿀 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION '변경 사유를 입력하세요.'; END IF;
    IF p_teacher_id IS NOT NULL THEN
        SELECT * INTO t FROM sca.duty_teachers WHERE id = p_teacher_id;
        IF NOT FOUND THEN RAISE EXCEPTION '교사를 찾을 수 없습니다.'; END IF;
    END IF;
    SELECT * INTO a FROM sca.supervision_assignments x WHERE x.date = p_date AND x.zone_id = p_zone_id AND x.group_key = p_group_key;
    SELECT * INTO w FROM sca._duty_day_slots(p_date, p_zone_id) g WHERE g.group_key = p_group_key;
    IF a.id IS NULL AND w.group_key IS NULL THEN RAISE EXCEPTION '그날 운영하는 감독 시간이 아닙니다.'; END IF;
    v_label := sca._duty_slot_label(p_date, p_zone_id, COALESCE(a.group_name, w.group_name));

    IF a.id IS NULL THEN
        IF p_teacher_id IS NULL THEN RETURN NULL; END IF;
        INSERT INTO sca.supervision_assignments (date, zone_id, group_key, group_name, slot_start, slot_end,
            duty_teacher_id, supervisor_name, academic_year, source)
        VALUES (p_date, p_zone_id, p_group_key, w.group_name, w.duty_start, w.duty_end,
            t.id, t.name, t.academic_year, 'manual')
        RETURNING id INTO v_id;
    ELSE
        v_before := to_jsonb(a);
        v_id := a.id;
        IF p_teacher_id IS NULL THEN
            IF a.no_duty THEN
                NULL;   -- 감독 없음 칸은 그대로 (해제는 duty_slot_none)
            ELSIF a.signature_url IS NOT NULL OR a.signed_at IS NOT NULL THEN
                UPDATE sca.supervision_assignments SET duty_teacher_id = NULL, supervisor_name = COALESCE(a.signer_name, a.supervisor_name),
                    source = 'manual', updated_at = NOW() WHERE id = a.id;
            ELSE
                DELETE FROM sca.supervision_assignments WHERE id = a.id;
            END IF;
        ELSE
            UPDATE sca.supervision_assignments SET duty_teacher_id = t.id, supervisor_name = t.name,
                academic_year = COALESCE(academic_year, t.academic_year), source = 'manual',
                no_duty = FALSE, no_duty_reason = NULL,
                slot_start = COALESCE(w.duty_start, slot_start), slot_end = COALESCE(w.duty_end, slot_end), updated_at = NOW()
            WHERE id = a.id;
        END IF;
    END IF;

    INSERT INTO sca.duty_change_log (academic_year, target, target_id, action, summary, detail, reason, changed_by, changed_by_name)
    VALUES (COALESCE(t.academic_year, a.academic_year, (SELECT p.academic_year FROM sca.period_of_date(p_date) p)),
            'assignment', v_id,
            CASE WHEN p_teacher_id IS NULL THEN 'clear' ELSE 'manual' END,
            v_label || ': ' || COALESCE(a.supervisor_name, '(없음)') || ' → ' || COALESCE(t.name, '(비움)'),
            jsonb_build_object('before', v_before, 'date', p_date, 'zone_id', p_zone_id, 'group_key', p_group_key, 'teacher_id', p_teacher_id),
            TRIM(p_reason), auth.uid(), sca._duty_actor_name());
    RETURN v_id;
END;
$fn$;

-- 감독 없음 표시/해제 (관리자): 이 칸은 감독 없이 운영 → 배정 없음·미서명으로 세지 않고, 자동 배정도 채우지 않음
--   이미 서명한 칸은 감독 없음으로 바꿀 수 없음 (서명을 먼저 지움)
CREATE OR REPLACE FUNCTION sca.duty_slot_none(p_date DATE, p_zone_id INTEGER, p_group_key TEXT, p_on BOOLEAN, p_reason TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    a sca.supervision_assignments%ROWTYPE;
    w RECORD;
    v_id UUID;
    v_year INTEGER := (SELECT p.academic_year FROM sca.period_of_date(p_date) p);
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 바꿀 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION '사유를 입력하세요.'; END IF;
    SELECT * INTO a FROM sca.supervision_assignments x WHERE x.date = p_date AND x.zone_id = p_zone_id AND x.group_key = p_group_key;
    SELECT * INTO w FROM sca._duty_day_slots(p_date, p_zone_id) g WHERE g.group_key = p_group_key;
    IF a.id IS NULL AND w.group_key IS NULL THEN RAISE EXCEPTION '그날 운영하는 감독 시간이 아닙니다.'; END IF;

    IF COALESCE(p_on, FALSE) THEN
        IF a.signature_url IS NOT NULL OR a.signed_at IS NOT NULL THEN
            RAISE EXCEPTION '이미 서명한 칸입니다. 감독 없음으로 바꾸려면 서명을 먼저 지우세요.';
        END IF;
        IF a.id IS NULL THEN
            INSERT INTO sca.supervision_assignments (date, zone_id, group_key, group_name, slot_start, slot_end,
                supervisor_name, academic_year, source, no_duty, no_duty_reason)
            VALUES (p_date, p_zone_id, p_group_key, w.group_name, w.duty_start, w.duty_end,
                '', v_year, 'none', TRUE, TRIM(p_reason))
            RETURNING id INTO v_id;
        ELSE
            UPDATE sca.supervision_assignments SET duty_teacher_id = NULL, supervisor_name = '', source = 'none',
                no_duty = TRUE, no_duty_reason = TRIM(p_reason), updated_at = NOW()
            WHERE id = a.id;
            v_id := a.id;
        END IF;
    ELSE
        IF a.id IS NULL OR NOT a.no_duty THEN RETURN a.id; END IF;
        DELETE FROM sca.supervision_assignments WHERE id = a.id;   -- 다시 '배정 없음' 칸으로
    END IF;

    INSERT INTO sca.duty_change_log (academic_year, target, target_id, action, summary, detail, reason, changed_by, changed_by_name)
    VALUES (COALESCE(a.academic_year, v_year), 'assignment', COALESCE(v_id, a.id),
            CASE WHEN COALESCE(p_on, FALSE) THEN 'none' ELSE 'none_off' END,
            sca._duty_slot_label(p_date, p_zone_id, COALESCE(a.group_name, w.group_name)) || ': '
                || CASE WHEN COALESCE(p_on, FALSE) THEN '감독 없음으로 정함' || COALESCE(' (배정: ' || NULLIF(a.supervisor_name, '') || ' → 해제)', '')
                        ELSE '감독 없음 해제' END,
            jsonb_build_object('before', to_jsonb(a), 'date', p_date, 'zone_id', p_zone_id, 'group_key', p_group_key),
            TRIM(p_reason), auth.uid(), sca._duty_actor_name());
    RETURN COALESCE(v_id, a.id);
END;
$fn$;

-- 이어받기: p_from 교사의 p_start 이후 '서명 전' 감독을 모두 p_to 교사에게 넘김
CREATE OR REPLACE FUNCTION sca.duty_handover(p_from UUID, p_to UUID, p_start DATE, p_reason TEXT)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    f sca.duty_teachers%ROWTYPE;
    t sca.duty_teachers%ROWTYPE;
    v_count INTEGER;
    v_dates JSONB;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 바꿀 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION '변경 사유를 입력하세요.'; END IF;
    SELECT * INTO f FROM sca.duty_teachers WHERE id = p_from;
    SELECT * INTO t FROM sca.duty_teachers WHERE id = p_to;
    IF f.id IS NULL OR t.id IS NULL THEN RAISE EXCEPTION '교사를 찾을 수 없습니다.'; END IF;
    IF f.id = t.id THEN RAISE EXCEPTION '같은 교사입니다.'; END IF;
    IF p_start IS NULL THEN RAISE EXCEPTION '시작 날짜를 고르세요.'; END IF;

    WITH u AS (
        UPDATE sca.supervision_assignments a
        SET duty_teacher_id = t.id, supervisor_name = t.name, source = 'handover', updated_at = NOW()
        WHERE a.duty_teacher_id = f.id AND a.date >= p_start
          AND a.signature_url IS NULL AND a.signed_at IS NULL
        RETURNING a.date
    )
    SELECT count(*), COALESCE(jsonb_agg(u.date ORDER BY u.date), '[]'::jsonb) INTO v_count, v_dates FROM u;

    INSERT INTO sca.duty_change_log (academic_year, target, target_id, action, summary, detail, reason, changed_by, changed_by_name)
    VALUES (t.academic_year, 'assignment', t.id, 'handover',
            format('이어받기: %s → %s (%s 이후 %s칸)', f.name, t.name, p_start, v_count),
            jsonb_build_object('from', f.id, 'from_name', f.name, 'to', t.id, 'to_name', t.name, 'start', p_start, 'dates', v_dates),
            TRIM(p_reason), auth.uid(), sca._duty_actor_name());
    RETURN v_count;
END;
$fn$;

-- 서명한 사람을 명단의 교사와 연결 (명단에 없는 이름·동명이인으로 서명한 경우). p_teacher_id NULL 이면 연결 해제
CREATE OR REPLACE FUNCTION sca.duty_link_signer(p_id UUID, p_teacher_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE a sca.supervision_assignments%ROWTYPE; t sca.duty_teachers%ROWTYPE;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 바꿀 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION '변경 사유를 입력하세요.'; END IF;
    SELECT * INTO a FROM sca.supervision_assignments WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION '감독 칸을 찾을 수 없습니다.'; END IF;
    IF a.signature_url IS NULL AND a.signed_at IS NULL THEN RAISE EXCEPTION '서명하지 않은 칸입니다.'; END IF;
    IF p_teacher_id IS NOT NULL THEN
        SELECT * INTO t FROM sca.duty_teachers WHERE id = p_teacher_id;
        IF NOT FOUND THEN RAISE EXCEPTION '교사를 찾을 수 없습니다.'; END IF;
    END IF;
    UPDATE sca.supervision_assignments SET signer_teacher_id = p_teacher_id, updated_at = NOW() WHERE id = p_id;
    INSERT INTO sca.duty_change_log (academic_year, target, target_id, action, summary, detail, reason, changed_by, changed_by_name)
    VALUES (COALESCE(t.academic_year, a.academic_year), 'assignment', p_id, 'link',
            sca._duty_slot_label(a.date, a.zone_id, a.group_name) || ': 서명자 ''' || COALESCE(a.signer_name, '') || ''' → '
                || COALESCE(t.name || COALESCE(' (' || t.department || ')', '') || ' 교사로 연결', '연결 해제'),
            jsonb_build_object('before_teacher_id', a.signer_teacher_id, 'teacher_id', p_teacher_id),
            TRIM(p_reason), auth.uid(), sca._duty_actor_name());
END;
$fn$;

-- 서명 지우기 (잘못 서명한 경우). 배정 없이 서명만으로 생긴 칸이면 칸째 지움. 예전 서명 그림 주소를 돌려줌
CREATE OR REPLACE FUNCTION sca.duty_sign_clear(p_id UUID, p_reason TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE a sca.supervision_assignments%ROWTYPE;
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 지울 수 있습니다.'; END IF;
    IF COALESCE(TRIM(p_reason), '') = '' THEN RAISE EXCEPTION '사유를 입력하세요.'; END IF;
    SELECT * INTO a FROM sca.supervision_assignments WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION '감독 칸을 찾을 수 없습니다.'; END IF;
    IF a.source IN ('kiosk', 'mobile') THEN
        DELETE FROM sca.supervision_assignments WHERE id = p_id;
    ELSE
        UPDATE sca.supervision_assignments SET signer_name = NULL, signer_teacher_id = NULL, signed_at = NULL,
            signature_url = NULL, updated_at = NOW() WHERE id = p_id;
    END IF;
    INSERT INTO sca.duty_change_log (academic_year, target, target_id, action, summary, detail, reason, changed_by, changed_by_name)
    VALUES (a.academic_year, 'assignment', p_id, 'unsign',
            sca._duty_slot_label(a.date, a.zone_id, a.group_name) || ': ' || COALESCE(a.signer_name, a.supervisor_name, '') || ' 서명 지움',
            jsonb_build_object('before', to_jsonb(a)), TRIM(p_reason), auth.uid(), sca._duty_actor_name());
    RETURN a.signature_url;
END;
$fn$;


-- ── 11-9. 학년도 초기화 (환경 설정 → 학년도 초기화, 관리자) ─────────────
-- 학년도 = p_year-03-01 ~ (p_year+1)-02-말일. 고른 항목만 지웁니다.
--   p_parts: 'attendance' 입·퇴실·출결 확정·3회 누락 해제·예약/학습 계획
--            'duty'       감독표·서명·감독 변경 기록·감독 배정 설정
--            'duty_teachers' 감독 배정 후보 명단
--            'schedule'   운영 기간·학기, 휴무일, 날짜별 세션 조정, 특별 세션
--            'students'   학생 명단 전체 (휴대폰 등록·서약 포함, 학년도와 관계없이 모든 학생과 그 입·퇴실 기록)
--   남기는 것: 학습 공간·좌석 배치·세션 시간표·세션 묶음·요일 설정, 키오스크, 환경 설정
--   p_dry_run = TRUE 면 지울 건수만 계산하고 아무것도 지우지 않음 (미리 보기)
--   실제로 지우면 지운 줄의 서명 그림 주소를 'files' 로 돌려줌 → 화면이 저장소(Storage)에서 그 파일을 지움
--     (SQL 로 storage.objects 를 직접 지우면 파일이 남으므로 Storage API 로 지워야 함)
--   실제로 지울 때는 p_confirm 에 'YYYY학년도 초기화' 를 정확히 입력해야 함
CREATE OR REPLACE FUNCTION sca.reset_academic_year(p_year INTEGER, p_parts TEXT[], p_confirm TEXT DEFAULT NULL, p_dry_run BOOLEAN DEFAULT TRUE)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = sca, public AS $fn$
DECLARE
    v_from DATE := make_date(p_year, 3, 1);
    v_to   DATE := make_date(p_year + 1, 3, 1) - 1;
    v_counts JSONB := '{}'::jsonb;
    n INTEGER;
    has_att BOOLEAN := 'attendance' = ANY(p_parts);
    has_duty BOOLEAN := 'duty' = ANY(p_parts);
    has_dt BOOLEAN := 'duty_teachers' = ANY(p_parts);
    has_sch BOOLEAN := 'schedule' = ANY(p_parts);
    has_stu BOOLEAN := 'students' = ANY(p_parts);
    v_files TEXT[] := '{}';       -- 지운 줄에 붙어 있던 서명 그림 주소 (화면이 저장소에서 지움)
    v_sig TEXT[];
BEGIN
    IF NOT sca.is_admin() THEN RAISE EXCEPTION '관리자만 초기화할 수 있습니다.'; END IF;
    IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN RAISE EXCEPTION '학년도를 확인하세요.'; END IF;
    IF COALESCE(array_length(p_parts, 1), 0) = 0 THEN RAISE EXCEPTION '지울 항목을 하나 이상 고르세요.'; END IF;
    IF NOT p_dry_run AND COALESCE(TRIM(p_confirm), '') <> p_year || '학년도 초기화' THEN
        RAISE EXCEPTION '확인 문구가 다릅니다. ''%학년도 초기화'' 라고 정확히 입력하세요.', p_year;
    END IF;

    BEGIN
        -- 입·퇴실 기록을 지울 때 '지난 날 다시 확정' 트리거가 다른 학년도 확정 기록을 다시 계산하지 않도록 잠시 끔
        ALTER TABLE sca.visits DISABLE TRIGGER trg_sca_visits_refinalize_del;

        IF has_att THEN
            DELETE FROM sca.attendance_days WHERE report_date BETWEEN v_from AND v_to;
            DELETE FROM sca.attendance_daily WHERE report_date BETWEEN v_from AND v_to OR academic_year = p_year;
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('출결 확정 기록', n);
            DELETE FROM sca.strike_releases WHERE period_start BETWEEN v_from AND v_to;
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('3회 누락 해제 기록', n);
            DELETE FROM sca.seat_occupancy o USING sca.visits v
             WHERE o.visit_id = v.id AND (v.check_in_at AT TIME ZONE 'Asia/Seoul')::DATE BETWEEN v_from AND v_to;
            DELETE FROM sca.visits WHERE (check_in_at AT TIME ZONE 'Asia/Seoul')::DATE BETWEEN v_from AND v_to;
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('입·퇴실 기록', n);
            DELETE FROM sca.study_plans WHERE date BETWEEN v_from AND v_to;
            DELETE FROM sca.bookings WHERE date BETWEEN v_from AND v_to;
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('예약 기록', n);
            DELETE FROM sca.scan_passes WHERE expires_at < NOW();
            DELETE FROM sca.qr_tokens WHERE expires_at < NOW();
        END IF;

        IF has_duty THEN
            WITH d AS (
                DELETE FROM sca.supervision_assignments WHERE date BETWEEN v_from AND v_to OR academic_year = p_year
                RETURNING signature_url
            )
            SELECT count(*), COALESCE(array_agg(signature_url) FILTER (WHERE COALESCE(signature_url, '') <> ''), '{}')
              INTO n, v_sig FROM d;
            v_files := v_files || v_sig;
            v_counts := v_counts || jsonb_build_object('감독표·서명', n);
            DELETE FROM sca.duty_change_log WHERE academic_year = p_year;
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('감독 변경 기록', n);
            DELETE FROM sca.configs WHERE key = 'duty_settings_' || p_year;
        END IF;

        IF has_dt THEN
            DELETE FROM sca.duty_teachers WHERE academic_year = p_year;
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('감독 배정 후보', n);
        END IF;

        IF has_sch THEN
            -- 아직 옮기지 않은 사전 신청의 서명 그림 (운영 기간과 함께 지워짐)
            SELECT COALESCE(array_agg(f) FILTER (WHERE COALESCE(f, '') <> ''), '{}') INTO v_sig FROM (
                SELECT ta.student_signature AS f FROM sca.term_applications ta JOIN sca.operation_quarters q ON q.id = ta.quarter_id
                 WHERE q.academic_year = p_year AND ta.promoted_at IS NULL
                UNION ALL
                SELECT ta.parent_signature FROM sca.term_applications ta JOIN sca.operation_quarters q ON q.id = ta.quarter_id
                 WHERE q.academic_year = p_year AND ta.promoted_at IS NULL
            ) x;
            v_files := v_files || v_sig;
            DELETE FROM sca.operation_quarters WHERE academic_year = p_year;
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('운영 기간', n);
            DELETE FROM sca.operation_exceptions WHERE exception_date BETWEEN v_from AND v_to;
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('휴무일', n);
            DELETE FROM sca.session_date_overrides WHERE override_date BETWEEN v_from AND v_to;
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('날짜별 세션 조정', n);
            -- 특별 세션 (예약·학습 계획·감독 칸이 가리키는 것은 남김)
            DELETE FROM sca.session_operating_days d USING sca.sessions s
             WHERE d.session_id = s.id AND s.one_off_date BETWEEN v_from AND v_to;
            DELETE FROM sca.sessions s
             WHERE s.one_off_date BETWEEN v_from AND v_to
               AND NOT EXISTS (SELECT 1 FROM sca.bookings b WHERE b.session_id = s.id)
               AND NOT EXISTS (SELECT 1 FROM sca.study_plans p WHERE p.session_id = s.id)
               AND NOT EXISTS (SELECT 1 FROM sca.supervision_assignments a WHERE a.session_id = s.id);
            GET DIAGNOSTICS n = ROW_COUNT; v_counts := v_counts || jsonb_build_object('특별 세션', n);
        END IF;

        IF has_stu THEN
            DELETE FROM sca.seat_occupancy;
            DELETE FROM sca.visits;
            GET DIAGNOSTICS n = ROW_COUNT;
            IF n > 0 THEN v_counts := v_counts || jsonb_build_object('입·퇴실 기록 (학생 명단과 함께)', n); END IF;
            DELETE FROM sca.study_plans WHERE student_id IS NOT NULL;
            DELETE FROM sca.bookings WHERE student_id IS NOT NULL;
            DELETE FROM sca.profiles_student;   -- 휴대폰 등록·변경 기록·3회 누락 해제 기록도 함께 지워짐
            -- 지난 기간 보관·사전 신청의 서명 그림 (학생 명단과 함께 지워짐)
            SELECT COALESCE(array_agg(DISTINCT f) FILTER (WHERE COALESCE(f, '') <> ''), '{}') INTO v_sig FROM (
                SELECT data->>'student_signature' AS f FROM sca.pledge_history
                UNION ALL SELECT data->>'parent_signature' FROM sca.pledge_history
                UNION ALL SELECT data->>'parent_paper_photo' FROM sca.pledge_history
                UNION ALL SELECT student_signature FROM sca.term_applications WHERE promoted_at IS NULL
                UNION ALL SELECT parent_signature FROM sca.term_applications WHERE promoted_at IS NULL
            ) x;
            v_files := v_files || v_sig;
            WITH d AS (
                DELETE FROM sca.applicant_pool WHERE role IN ('student', 'parent', 'applicant')
                RETURNING student_signature, parent_signature, parent_paper_photo
            )
            SELECT count(*),
                   COALESCE(array_agg(student_signature) FILTER (WHERE COALESCE(student_signature, '') <> ''), '{}')
                || COALESCE(array_agg(parent_signature) FILTER (WHERE COALESCE(parent_signature, '') <> ''), '{}')
                || COALESCE(array_agg(parent_paper_photo) FILTER (WHERE COALESCE(parent_paper_photo, '') <> ''), '{}')
              INTO n, v_sig FROM d;
            v_files := v_files || v_sig;
            v_counts := v_counts || jsonb_build_object('학생 명단', n);
        END IF;

        IF COALESCE(array_length(v_files, 1), 0) > 0 THEN
            v_counts := v_counts || jsonb_build_object('서명 그림 파일', array_length(v_files, 1));
        END IF;

        ALTER TABLE sca.visits ENABLE TRIGGER trg_sca_visits_refinalize_del;

        IF p_dry_run THEN
            RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'sca_dry_run';   -- 지운 것을 모두 되돌리고 건수만 돌려줌
        END IF;
    EXCEPTION WHEN raise_exception THEN
        IF SQLERRM <> 'sca_dry_run' THEN RAISE; END IF;
    END;

    IF NOT p_dry_run THEN
        INSERT INTO sca.configs (key, value, updated_at)
        VALUES ('year_reset_' || p_year,
                jsonb_build_object('at', NOW(), 'by', auth.uid(), 'parts', to_jsonb(p_parts), 'counts', v_counts), NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
    END IF;
    RETURN jsonb_build_object('year', p_year, 'from', v_from, 'to', v_to, 'dry_run', p_dry_run, 'counts', v_counts,
                              'files', CASE WHEN p_dry_run THEN '[]'::jsonb ELSE to_jsonb(v_files) END);
END;
$fn$;


-- ── 12. 함수 실행 권한 ─────────────────────────────────────────────
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA sca TO anon, authenticated, service_role;
-- 내부용 함수는 외부 직접 호출 차단
REVOKE EXECUTE ON FUNCTION sca._get_pass(UUID, TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._scan_state(sca.scan_passes) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca.close_stale_visits(INTEGER, UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._attendance_report(DATE, DATE, INTEGER) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca.finalize_day(DATE, INTEGER) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._finalize_pending(INTEGER, INTEGER) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca.auto_cleanup() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._refinalize_if_done(DATE, INTEGER) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._staff_note(TEXT, TEXT, TEXT, TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._strike_list(UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca.strike_status(UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._duty_actor_name() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._kiosk_check(UUID, TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._duty_slot_label(DATE, INTEGER, TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._duty_today_data(DATE) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._duty_day_slots(DATE, INTEGER) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._duty_sign(DATE, INTEGER, TEXT, TEXT, TEXT, TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._portal_lookup(TEXT, TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._parent_block(UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._kiosk_alert(UUID, JSONB) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._parent_sign_token(UUID, UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._term_name(sca.operation_quarters) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._current_term() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._terms_in_use() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._term_closed() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._next_term() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._term_info() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._pre_apply_enabled() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._teacher_group_enabled() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._teacher_gate(TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._start_grace(UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._term_sync() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._survey_options(DATE) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._survey_closed(sca.day_surveys) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._survey_roster(UUID) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._survey_verify(UUID, TEXT, TEXT, TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._check_quarter_dates() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._apply_quarter(TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._apply_state(sca.operation_quarters) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._apply_identify(TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca._web_user(sca.applicant_pool, TEXT) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION sca.parent_consent_state(sca.applicant_pool) FROM anon, authenticated, public;


-- ── 12-1. 서명 그림 저장소 권한 (보기·올리기는 누구나, 덮어쓰기·지우기는 교사·관리자만) ──
--  키오스크(로그인 없음)와 이용 신청(학생)도 서명을 올릴 수 있어야 해서 올리기는 열어 둠
DO $$
BEGIN
    DROP POLICY IF EXISTS "sca signatures access" ON storage.objects;
    DROP POLICY IF EXISTS "sca signatures read" ON storage.objects;
    DROP POLICY IF EXISTS "sca signatures upload" ON storage.objects;
    DROP POLICY IF EXISTS "sca signatures staff update" ON storage.objects;
    DROP POLICY IF EXISTS "sca signatures staff delete" ON storage.objects;
    CREATE POLICY "sca signatures read" ON storage.objects FOR SELECT TO public
        USING (bucket_id IN ('sca-student-signatures', 'sca-parent-signatures', 'sca-signatures'));
    CREATE POLICY "sca signatures upload" ON storage.objects FOR INSERT TO public
        WITH CHECK (bucket_id IN ('sca-student-signatures', 'sca-parent-signatures', 'sca-signatures'));
    CREATE POLICY "sca signatures staff update" ON storage.objects FOR UPDATE TO authenticated
        USING (bucket_id IN ('sca-student-signatures', 'sca-parent-signatures', 'sca-signatures') AND sca.is_staff())
        WITH CHECK (bucket_id IN ('sca-student-signatures', 'sca-parent-signatures', 'sca-signatures') AND sca.is_staff());
    CREATE POLICY "sca signatures staff delete" ON storage.objects FOR DELETE TO authenticated
        USING (bucket_id IN ('sca-student-signatures', 'sca-parent-signatures', 'sca-signatures') AND sca.is_staff());
EXCEPTION WHEN undefined_table OR invalid_schema_name THEN
    RAISE NOTICE 'storage 스키마가 없어 건너뜁니다.';
END $$;


-- ── 12-2. 공개 파일 저장소 (오픈채팅방 QR 그림 등): 보기는 누구나, 올리기·바꾸기·지우기는 교사·관리자만 ──
--   경로: sca-public/openchat/qr-<올린 시각>.png  (환경 설정 → 오픈채팅방 안내)
DO $$
BEGIN
    INSERT INTO storage.buckets (id, name, public) VALUES ('sca-public', 'sca-public', true) ON CONFLICT (id) DO NOTHING;
    DROP POLICY IF EXISTS "sca public files read" ON storage.objects;
    DROP POLICY IF EXISTS "sca public files staff insert" ON storage.objects;
    DROP POLICY IF EXISTS "sca public files staff update" ON storage.objects;
    DROP POLICY IF EXISTS "sca public files staff delete" ON storage.objects;
    CREATE POLICY "sca public files read" ON storage.objects FOR SELECT TO public USING (bucket_id = 'sca-public');
    CREATE POLICY "sca public files staff insert" ON storage.objects FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'sca-public' AND sca.is_staff());
    CREATE POLICY "sca public files staff update" ON storage.objects FOR UPDATE TO authenticated
        USING (bucket_id = 'sca-public' AND sca.is_staff()) WITH CHECK (bucket_id = 'sca-public' AND sca.is_staff());
    CREATE POLICY "sca public files staff delete" ON storage.objects FOR DELETE TO authenticated
        USING (bucket_id = 'sca-public' AND sca.is_staff());
EXCEPTION WHEN undefined_table OR invalid_schema_name THEN
    RAISE NOTICE 'storage 스키마가 없어 건너뜁니다.';
END $$;


-- ── 13. 실시간 반영 등록 (좌석 사용 현황, 키오스크 스캔 신호) ────────
DO $$
BEGIN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE sca.seat_occupancy; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE sca.kiosk_signals;  EXCEPTION WHEN duplicate_object THEN NULL; END;
EXCEPTION WHEN undefined_object THEN
    RAISE NOTICE 'supabase_realtime publication 이 없어 건너뜁니다.';
END $$;


-- ── 13-2. 서버 자동 정리 예약 (pg_cron, 10분마다 sca.auto_cleanup) ──────
--  키오스크가 꺼져 있어도 퇴실 누락 처리(스트라이크)·좌석 반환·출결 확정이 늦어도 00:10 안에 끝남
--  pg_cron 을 쓸 수 없으면 건너뜀 (Supabase → Database → Extensions 에서 pg_cron 을 켠 뒤 이 파일을 다시 실행)
DO $$
BEGIN
    BEGIN
        CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;   -- Supabase 권장 방식
    EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'pg_cron 을 켤 수 없어 자동 정리 예약을 건너뜁니다: %', SQLERRM;
        RETURN;
    END;
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'sca-auto-cleanup';
    PERFORM cron.schedule('sca-auto-cleanup', '*/10 * * * *', 'SELECT sca.auto_cleanup()');
    RAISE NOTICE '자동 정리 예약 완료: 10분마다 sca.auto_cleanup()';
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE '자동 정리 예약을 건너뜁니다: %', SQLERRM;
END $$;


-- ── 14. 확인용 (결과: 테이블 22개 + 최근 추가한 함수 42개 = 64줄이 보이면 성공) ──
SELECT '테이블' AS 종류, table_name AS 이름
FROM information_schema.tables
WHERE table_schema = 'sca'
  AND table_name IN ('session_groups', 'kiosks', 'kiosk_signals', 'qr_tokens', 'scan_passes',
                     'student_devices', 'device_changes', 'visits', 'seat_occupancy', 'session_date_overrides',
                     'attendance_daily', 'attendance_days', 'strike_releases',
                     'duty_teachers', 'duty_change_log', 'parent_sign_requests', 'kiosk_alerts',
                     'apply_links', 'term_applications', 'pledge_history', 'day_surveys', 'day_survey_responses')
UNION ALL
SELECT DISTINCT '함수', routine_name
FROM information_schema.routines
WHERE routine_schema = 'sca'
  AND routine_name IN ('kiosk_rename', 'kiosk_delete', 'staff_device_delete', 'mask_name', 'study_ranking', 'student_overview',
                       'strike_status', 'strike_overview', 'strike_release', 'kiosk_schedule',
                       'duty_teacher_save', 'duty_teacher_delete', 'duty_teachers_import',
                       'duty_slots', 'duty_assign_apply', 'kiosk_duty_today', 'kiosk_duty_sign',
                       'duty_today', 'duty_sign',
                       'duty_slot_set', 'duty_handover', 'duty_link_signer', 'duty_sign_clear',
                       'identify_student', 'parent_consent_state', 'parent_sign_link', 'parent_sign_info', 'parent_sign_submit',
                       'web_login', 'web_pledge',
                       'apply_info', 'apply_check', 'apply_submit', 'apply_parent_link', 'staff_apply_link', '_term_sync',
                       'survey_info', 'survey_identify', 'survey_submit', 'staff_survey_save', 'staff_survey_result',
                       '_teacher_gate')
ORDER BY 1, 2;
