-- ================================================================
-- 꼼스카(ggomsca) 학교 스터디카페 DB 구축 스크립트
-- ----------------------------------------------------------------
-- · 모든 테이블은 별도 스키마 `sca` 안에 만들어져 기존 public 테이블과 섞이지 않습니다.
-- · 여러 번 실행해도 안전하도록(IF NOT EXISTS / ON CONFLICT) 작성되어 있습니다.
-- · 실행 후 대시보드 > Project Settings > Data API > Exposed schemas 에 `sca` 를 추가해야 합니다.
-- ================================================================


-- ── 1. 스키마 생성 및 접근 권한 ─────────────────────────────────────
CREATE SCHEMA IF NOT EXISTS sca;

GRANT USAGE ON SCHEMA sca TO anon, authenticated, service_role;


-- ── 2. 테이블 생성 (참조 순서대로) ──────────────────────────────────

-- 2-1. 학습 공간(구역)
CREATE TABLE IF NOT EXISTS sca.zones (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    settings JSONB DEFAULT '{"radius": 100, "instant_booking": false, "qr_code_required": false}'::jsonb,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2-2. 운영 교시(세션)
CREATE TABLE IF NOT EXISTS sca.sessions (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    zone_id INTEGER REFERENCES sca.zones(id)
);

-- 2-3. 교시별 운영 요일 (0=일 ~ 6=토)
CREATE TABLE IF NOT EXISTS sca.session_operating_days (
    id SERIAL PRIMARY KEY,
    session_id INTEGER REFERENCES sca.sessions(id),
    day_of_week INTEGER CHECK (day_of_week >= 0 AND day_of_week <= 6),
    is_active BOOLEAN DEFAULT TRUE
);

-- 2-4. 운영 분기
CREATE TABLE IF NOT EXISTS sca.operation_quarters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quarter INTEGER,
    start_date DATE,
    end_date DATE,
    quarter_name TEXT,
    academic_year INTEGER DEFAULT 2026
);

-- 2-5. 휴무일 등 운영 예외
CREATE TABLE IF NOT EXISTS sca.operation_exceptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    exception_date DATE NOT NULL,
    reason TEXT,
    is_closed BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    zone_id BIGINT DEFAULT 1 REFERENCES sca.zones(id)
);

-- 2-6. 교사/관리자 프로필 (Supabase Auth 계정과 1:1)
CREATE TABLE IF NOT EXISTS sca.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'admin', 'parent', 'applicant')),
    grade INTEGER,
    class_number INTEGER,
    student_number INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2-7. 이용 신청자 명단 (학생/학부모 로그인 기준 테이블)
CREATE TABLE IF NOT EXISTS sca.applicant_pool (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    student_id TEXT NOT NULL,                       -- 5자리 학번 (예: 30115)
    phone_number TEXT,
    role TEXT DEFAULT 'student' CHECK (role IN ('student', 'parent', 'teacher', 'admin', 'applicant')),
    status TEXT DEFAULT 'approved' CHECK (status IN ('applied', 'pending', 'approved', 'rejected')),   -- 교사가 등록 = 바로 승인
    pledge_accepted BOOLEAN DEFAULT FALSE,
    privacy_accepted BOOLEAN DEFAULT FALSE,
    pledged_at TIMESTAMPTZ,
    rejection_reason TEXT,
    user_id UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    student_signature TEXT,                         -- 학생 서명 이미지 URL
    parent_signature TEXT,                          -- 학부모 서명 이미지 URL
    CONSTRAINT applicant_pool_name_student_id_key UNIQUE (name, student_id)  -- 엑셀 일괄 등록(upsert) 기준
);

-- 2-8. 승인된 학생 프로필 (id = applicant_pool.id, 아래 트리거가 자동 생성)
CREATE TABLE IF NOT EXISTS sca.profiles_student (
    id UUID PRIMARY KEY,
    username TEXT UNIQUE,                           -- 학번
    full_name TEXT,
    grade INTEGER,
    class_number INTEGER,
    student_number INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    status TEXT DEFAULT 'approved'
);

-- 2-9. 좌석 및 배치도 요소
CREATE TABLE IF NOT EXISTS sca.seats (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quarter_id UUID,
    seat_number TEXT NOT NULL,
    zone_name TEXT DEFAULT 'A',
    pos_x DOUBLE PRECISION DEFAULT 0,
    pos_y DOUBLE PRECISION DEFAULT 0,
    rotation DOUBLE PRECISION DEFAULT 0,
    seat_type TEXT DEFAULT 'closed' CHECK (seat_type IN ('closed', 'open', 'sofa')),
    grade_limit INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    display_number TEXT,
    global_number INTEGER,
    zone_color TEXT DEFAULT '#5E5CE6',
    type TEXT DEFAULT 'seat',
    width INTEGER DEFAULT 72,
    height INTEGER DEFAULT 72,
    label TEXT,
    zone_id INTEGER REFERENCES sca.zones(id),
    bg_color TEXT DEFAULT '#E5E5EA',
    stroke_color TEXT DEFAULT '#D1D1D6',
    text_color TEXT DEFAULT '#8E8E93',
    font_size INTEGER DEFAULT 12
);

-- 2-10. 좌석 예약
CREATE TABLE IF NOT EXISTS sca.bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES sca.profiles(id),             -- 예약을 처리한 교사/관리자
    seat_id UUID REFERENCES sca.seats(id),
    date DATE NOT NULL,
    session_id INTEGER REFERENCES sca.sessions(id),
    booking_type TEXT CHECK (booking_type IN ('regular', 'irregular')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    student_id UUID REFERENCES sca.profiles_student(id)  -- 실제 이용 학생
);

-- 같은 날 같은 교시에 같은 좌석은 한 번만 예약 가능
CREATE UNIQUE INDEX IF NOT EXISTS uq_sca_bookings_seat_slot
    ON sca.bookings (seat_id, date, session_id);
-- 같은 학생은 같은 날 같은 교시에 한 좌석만 예약 가능
CREATE UNIQUE INDEX IF NOT EXISTS uq_sca_bookings_student_slot
    ON sca.bookings (student_id, date, session_id) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sca_bookings_date ON sca.bookings (date);

-- 2-11. 출석 기록 (예약 1건당 1행)
CREATE TABLE IF NOT EXISTS sca.attendance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID UNIQUE REFERENCES sca.bookings(id) ON DELETE CASCADE,
    status TEXT DEFAULT 'absent' CHECK (status IN ('present', 'late', 'absent', 'early_leave')),
    timestamp_in TIMESTAMPTZ,
    timestamp_out TIMESTAMPTZ,
    late_reason TEXT,
    early_leave_reason TEXT,
    is_excused BOOLEAN DEFAULT FALSE,
    excused_reason TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2-12. 교시별 학습 계획
CREATE TABLE IF NOT EXISTS sca.study_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES sca.profiles(id),
    date DATE NOT NULL,
    session_id INTEGER REFERENCES sca.sessions(id),
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    student_id UUID REFERENCES sca.profiles_student(id)
);

-- 2-13. 안전 감독 배정 및 서명
CREATE TABLE IF NOT EXISTS sca.supervision_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    date DATE NOT NULL,
    supervisor_name TEXT NOT NULL,
    teacher_id UUID REFERENCES sca.profiles(id),
    signature_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    zone_id INTEGER REFERENCES sca.zones(id),
    session_id INTEGER REFERENCES sca.sessions(id)
);

-- 2-14. 꼼스카 내부 설정값 (gps_settings, 학년 제한 등)
CREATE TABLE IF NOT EXISTS sca.configs (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);


-- ── 3. 테이블 권한 및 RLS (기존 ggomsuite 테이블과 동일한 공개 정책) ──
GRANT ALL ON ALL TABLES    IN SCHEMA sca TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA sca TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA sca GRANT ALL ON TABLES    TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA sca GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA sca GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'zones', 'sessions', 'session_operating_days', 'operation_quarters', 'operation_exceptions',
        'profiles', 'profiles_student', 'seats', 'bookings', 'attendance',
        'study_plans', 'supervision_assignments', 'configs'
    ] LOOP
        EXECUTE format('ALTER TABLE sca.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS "sca public access" ON sca.%I', t);
        EXECUTE format('CREATE POLICY "sca public access" ON sca.%I FOR ALL TO public USING (true) WITH CHECK (true)', t);
    END LOOP;
END $$;
-- 학생 명단(applicant_pool)은 휴대폰 번호·서명이 있으므로 공개하지 않음: 권한은 supabase_sca_kiosk.sql 5번(교사·관리자만)
ALTER TABLE sca.applicant_pool ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sca public access" ON sca.applicant_pool;


-- ── 4. 학생 승인 시 profiles_student 자동 생성 트리거 ───────────────
-- 학생 로그인 id(applicant_pool.id)가 예약의 student_id로 쓰이므로 같은 id로 만들어 둡니다.
CREATE OR REPLACE FUNCTION sca.sync_profiles_student()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = sca, public
AS $$
DECLARE
    v_code TEXT := regexp_replace(COALESCE(NEW.student_id, ''), '[^0-9]', '', 'g');
BEGIN
    IF NEW.role = 'student' AND NEW.status = 'approved' THEN
        INSERT INTO sca.profiles_student (id, username, full_name, grade, class_number, student_number, status, updated_at)
        VALUES (
            NEW.id,
            NEW.student_id,
            NEW.name,
            CASE WHEN length(v_code) = 5 THEN substr(v_code, 1, 1)::INT END,
            CASE WHEN length(v_code) = 5 THEN substr(v_code, 2, 2)::INT END,
            CASE WHEN length(v_code) = 5 THEN substr(v_code, 4, 2)::INT END,
            'approved',
            NOW()
        )
        ON CONFLICT (id) DO UPDATE SET
            username       = EXCLUDED.username,
            full_name      = EXCLUDED.full_name,
            grade          = EXCLUDED.grade,
            class_number   = EXCLUDED.class_number,
            student_number = EXCLUDED.student_number,
            status         = 'approved',
            updated_at     = NOW();
    ELSE
        -- 승인 취소/반려 시 기록은 남기고 상태만 변경 (기존 예약 기록 보존)
        UPDATE sca.profiles_student SET status = NEW.status, updated_at = NOW() WHERE id = NEW.id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sca_sync_profiles_student ON sca.applicant_pool;
CREATE TRIGGER trg_sca_sync_profiles_student
    AFTER INSERT OR UPDATE OF status, role, name, student_id ON sca.applicant_pool
    FOR EACH ROW EXECUTE FUNCTION sca.sync_profiles_student();


-- ── 5. RPC: 예약 생성/수정 (모바일 예약 위저드에서 호출) ─────────────
-- 기존 예약(p_old_booking_ids)을 지우고 새 예약 + 학습계획을 한 번에(전부 성공 또는 전부 취소) 저장합니다.
CREATE OR REPLACE FUNCTION sca.manage_booking_v2(
    p_user_id UUID,
    p_student_id UUID,
    p_date DATE,
    p_session_ids INTEGER[],
    p_seat_id UUID,
    p_study_contents JSONB DEFAULT '{}'::jsonb,
    p_old_booking_ids UUID[] DEFAULT '{}'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = sca, public
AS $$
DECLARE
    v_session_id INTEGER;
    v_old_sessions INTEGER[];
    v_content TEXT;
BEGIN
    IF p_session_ids IS NULL OR array_length(p_session_ids, 1) IS NULL THEN
        RAISE EXCEPTION '선택된 교시가 없습니다.';
    END IF;

    -- 1) 수정 모드: 기존 예약 삭제 (출석 기록은 FK CASCADE로 함께 삭제)
    IF p_old_booking_ids IS NOT NULL AND array_length(p_old_booking_ids, 1) IS NOT NULL THEN
        SELECT array_agg(session_id) INTO v_old_sessions
        FROM sca.bookings WHERE id = ANY(p_old_booking_ids);

        DELETE FROM sca.bookings WHERE id = ANY(p_old_booking_ids);
    END IF;

    -- 2) 해당 날짜의 기존/새 교시 학습계획 정리
    DELETE FROM sca.study_plans
    WHERE date = p_date
      AND session_id = ANY(p_session_ids || COALESCE(v_old_sessions, '{}'))
      AND (
            (p_student_id IS NOT NULL AND student_id = p_student_id)
         OR (p_student_id IS NULL AND p_user_id IS NOT NULL AND user_id = p_user_id AND student_id IS NULL)
      );

    -- 3) 교시별 예약 및 학습계획 저장
    FOREACH v_session_id IN ARRAY p_session_ids LOOP
        IF EXISTS (
            SELECT 1 FROM sca.bookings
            WHERE date = p_date AND session_id = v_session_id AND seat_id = p_seat_id
        ) THEN
            RAISE EXCEPTION '이미 다른 학생이 예약한 좌석입니다. (교시 ID: %)', v_session_id;
        END IF;

        INSERT INTO sca.bookings (user_id, student_id, seat_id, date, session_id)
        VALUES (p_user_id, p_student_id, p_seat_id, p_date, v_session_id);

        v_content := NULLIF(btrim(COALESCE(p_study_contents ->> v_session_id::TEXT, '')), '');
        IF v_content IS NOT NULL THEN
            INSERT INTO sca.study_plans (user_id, student_id, date, session_id, content)
            VALUES (p_user_id, p_student_id, p_date, v_session_id, v_content);
        END IF;
    END LOOP;
END;
$$;


-- ── 6. RPC: 학습 시간 랭킹 (나의 학습 현황 화면) ─────────────────────
-- 출석한 교시의 실제 학습 시간(입실~퇴실, 교시 시간 범위로 제한)을 합산해 상위 10명을 반환합니다.
CREATE OR REPLACE FUNCTION sca.get_elite_leaderboard(start_date DATE, end_date DATE)
RETURNS TABLE (
    rank BIGINT,
    student_id UUID,
    student_name TEXT,
    grade INTEGER,
    total_time_minutes NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = sca, public
AS $$
    WITH per_session AS (
        SELECT
            b.student_id,
            GREATEST(0, EXTRACT(EPOCH FROM (
                LEAST(COALESCE(a.timestamp_out, (b.date + s.end_time) AT TIME ZONE 'Asia/Seoul'),
                      (b.date + s.end_time) AT TIME ZONE 'Asia/Seoul')
              - GREATEST(COALESCE(a.timestamp_in, (b.date + s.start_time) AT TIME ZONE 'Asia/Seoul'),
                         (b.date + s.start_time) AT TIME ZONE 'Asia/Seoul')
            )) / 60.0) AS minutes
        FROM sca.bookings b
        JOIN sca.attendance a ON a.booking_id = b.id
        JOIN sca.sessions s   ON s.id = b.session_id
        WHERE b.student_id IS NOT NULL
          AND b.date BETWEEN start_date AND end_date
          AND a.status IN ('present', 'late', 'early_leave')
    ),
    totals AS (
        SELECT student_id, SUM(minutes) AS total_minutes
        FROM per_session
        GROUP BY student_id
    )
    SELECT
        RANK() OVER (ORDER BY t.total_minutes DESC) AS rank,
        t.student_id,
        p.full_name AS student_name,
        p.grade,
        ROUND(t.total_minutes, 1) AS total_time_minutes
    FROM totals t
    JOIN sca.profiles_student p ON p.id = t.student_id
    ORDER BY t.total_minutes DESC
    LIMIT 10;
$$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA sca TO anon, authenticated, service_role;


-- ── 7. 실시간 출석 현황용 Realtime 등록 ─────────────────────────────
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE sca.attendance;
EXCEPTION
    WHEN duplicate_object THEN NULL;  -- 이미 등록된 경우 무시
    WHEN undefined_object THEN RAISE NOTICE 'supabase_realtime publication 이 없어 건너뜁니다.';
END $$;


-- ── 8. 서명 이미지 저장용 Storage 버킷 (꼼스카 전용 3개) ─────────────
INSERT INTO storage.buckets (id, name, public)
VALUES
    ('sca-student-signatures', 'sca-student-signatures', true),  -- 이용 신청 시 학생 서명
    ('sca-parent-signatures',  'sca-parent-signatures',  true),  -- 이용 신청 시 학부모 서명
    ('sca-signatures',         'sca-signatures',         true)   -- 안전 감독 교사 서명
ON CONFLICT (id) DO NOTHING;

-- 접근 권한(보기·올리기는 누구나, 덮어쓰기·지우기는 교사·관리자만)은 supabase_sca_kiosk.sql 12-1 에서 설정합니다.
DROP POLICY IF EXISTS "sca signatures access" ON storage.objects;


-- ── 9. 초기 데이터 ─────────────────────────────────────────────────
-- 9-1. 기본 학습 공간 1개 (이름은 관리자 화면 '학습 공간 관리'에서 변경 가능)
INSERT INTO sca.zones (name, description)
VALUES ('청람재', '기본 학습 공간')
ON CONFLICT (name) DO NOTHING;

-- 9-2. GPS 출석 인증 기본값 (꺼짐 상태, 관리자 화면에서 위치 지정 후 켜기)
INSERT INTO sca.configs (key, value)
VALUES ('gps_settings', '{"enabled": false, "radius": 100, "points": []}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 9-3. 기존 청람재 좌석 배치 106석 (좌석이 하나도 없을 때만 1회 생성)
DO $$
DECLARE v_zone_id INTEGER;
BEGIN
    IF EXISTS (SELECT 1 FROM sca.seats) THEN
        RETURN;
    END IF;

    -- Cheongramjae Full Seat Layout Seeding (106 Seats)
    -- Button Size: 72x72, Gap: 6px => Interval: 78px
    -- Canvas Size: 1000 x 1500


    -- ZONE A (38 Seats: 1-38)
    -- Row 1: A-01 to A-07 (All Shifted +224)
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('1', 'A-01', 1, 'A', '#5E5CE6', 444, 80), ('2', 'A-02', 2, 'A', '#5E5CE6', 522, 80), ('3', 'A-03', 3, 'A', '#5E5CE6', 600, 80), ('4', 'A-04', 4, 'A', '#5E5CE6', 678, 80), ('5', 'A-05', 5, 'A', '#5E5CE6', 756, 80), ('6', 'A-06', 6, 'A', '#5E5CE6', 834, 80), ('7', 'A-07', 7, 'A', '#5E5CE6', 912, 80);
    -- Row 2: A-08 to A-14
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('8', 'A-08', 8, 'A', '#5E5CE6', 912, 158), ('9', 'A-09', 9, 'A', '#5E5CE6', 834, 158), ('10', 'A-10', 10, 'A', '#5E5CE6', 756, 158), ('11', 'A-11', 11, 'A', '#5E5CE6', 678, 158), ('12', 'A-12', 12, 'A', '#5E5CE6', 600, 158), ('13', 'A-13', 13, 'A', '#5E5CE6', 522, 158), ('14', 'A-14', 14, 'A', '#5E5CE6', 444, 158);
    -- Row 3: A-15 to A-22
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('15', 'A-15', 15, 'A', '#5E5CE6', 366, 270), ('16', 'A-16', 16, 'A', '#5E5CE6', 444, 270), ('17', 'A-17', 17, 'A', '#5E5CE6', 522, 270), ('18', 'A-18', 18, 'A', '#5E5CE6', 600, 270), ('19', 'A-19', 19, 'A', '#5E5CE6', 678, 270), ('20', 'A-20', 20, 'A', '#5E5CE6', 756, 270), ('21', 'A-21', 21, 'A', '#5E5CE6', 834, 270), ('22', 'A-22', 22, 'A', '#5E5CE6', 912, 270);
    -- Row 4: A-23 to A-30
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('23', 'A-23', 23, 'A', '#5E5CE6', 912, 348), ('24', 'A-24', 24, 'A', '#5E5CE6', 834, 348), ('25', 'A-25', 25, 'A', '#5E5CE6', 756, 348), ('26', 'A-26', 26, 'A', '#5E5CE6', 678, 348), ('27', 'A-27', 27, 'A', '#5E5CE6', 600, 348), ('28', 'A-28', 28, 'A', '#5E5CE6', 522, 348), ('29', 'A-29', 29, 'A', '#5E5CE6', 444, 348), ('30', 'A-30', 30, 'A', '#5E5CE6', 366, 348);
    -- Row 5: A-31 to A-38
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('31', 'A-31', 31, 'A', '#5E5CE6', 366, 460), ('32', 'A-32', 32, 'A', '#5E5CE6', 444, 460), ('33', 'A-33', 33, 'A', '#5E5CE6', 522, 460), ('34', 'A-34', 34, 'A', '#5E5CE6', 600, 460), ('35', 'A-35', 35, 'A', '#5E5CE6', 678, 460), ('36', 'A-36', 36, 'A', '#5E5CE6', 756, 460), ('37', 'A-37', 37, 'A', '#5E5CE6', 834, 460), ('38', 'A-38', 38, 'A', '#5E5CE6', 912, 460);

    -- ZONE B (34 Seats: B-01 to B-34)
    -- Row 1: B-01, B-02
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('1', 'B-01', 39, 'B', '#30D158', 10, 600), ('2', 'B-02', 40, 'B', '#30D158', 88, 600);
    -- Row 2: B-03 to B-06 (B5, B6 Align with C10, C09. B3, B4 Gap 6px)
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('3', 'B-03', 41, 'B', '#30D158', 366, 600), ('4', 'B-04', 42, 'B', '#30D158', 444, 600), ('5', 'B-05', 43, 'B', '#30D158', 522, 600), ('6', 'B-06', 44, 'B', '#30D158', 600, 600);
    -- Row 3: B-07 to B-12
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('7', 'B-07', 45, 'B', '#30D158', 400, 710), ('8', 'B-08', 46, 'B', '#30D158', 322, 710), ('9', 'B-09', 47, 'B', '#30D158', 244, 710), ('10', 'B-10', 48, 'B', '#30D158', 166, 710), ('11', 'B-11', 49, 'B', '#30D158', 88, 710), ('12', 'B-12', 50, 'B', '#30D158', 10, 710);
    -- Row 4: B-13 to B-16 (B15, B16 Align with B8, B7)
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('13', 'B-13', 51, 'B', '#30D158', 10, 788), ('14', 'B-14', 52, 'B', '#30D158', 88, 788), ('15', 'B-15', 53, 'B', '#30D158', 322, 788), ('16', 'B-16', 54, 'B', '#30D158', 400, 788);
    -- Row 5: B-17 to B-22
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('17', 'B-17', 55, 'B', '#30D158', 400, 898), ('18', 'B-18', 56, 'B', '#30D158', 322, 898), ('19', 'B-19', 57, 'B', '#30D158', 244, 898), ('20', 'B-20', 58, 'B', '#30D158', 166, 898), ('21', 'B-21', 59, 'B', '#30D158', 88, 898), ('22', 'B-22', 60, 'B', '#30D158', 10, 898);
    -- Row 6: B-23 to B-28
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('23', 'B-23', 61, 'B', '#30D158', 10, 976), ('24', 'B-24', 62, 'B', '#30D158', 88, 976), ('25', 'B-25', 63, 'B', '#30D158', 166, 976), ('26', 'B-26', 64, 'B', '#30D158', 244, 976), ('27', 'B-27', 65, 'B', '#30D158', 322, 976), ('28', 'B-28', 66, 'B', '#30D158', 400, 976);
    -- Row 7: B-29 to B-34
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('29', 'B-29', 67, 'B', '#30D158', 400, 1086), ('30', 'B-30', 68, 'B', '#30D158', 322, 1086), ('31', 'B-31', 69, 'B', '#30D158', 244, 1086), ('32', 'B-32', 70, 'B', '#30D158', 166, 1086), ('33', 'B-33', 71, 'B', '#30D158', 88, 1086), ('34', 'B-34', 72, 'B', '#30D158', 10, 1086);

    -- ZONE C (34 Seats: C-01 to C-34)
    -- Row 1: C-01 to C-04 (Align with C08 to C05 -> 678, 756, 834, 912)
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('1', 'C-01', 73, 'C', '#0A84FF', 678, 600), ('2', 'C-02', 74, 'C', '#0A84FF', 756, 600), ('3', 'C-03', 75, 'C', '#0A84FF', 834, 600), ('4', 'C-04', 76, 'C', '#0A84FF', 912, 600);
    -- Row 2: C-05 to C-10 (C10 Start @ 522 to create 30px gap from B7@420)
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('5', 'C-05', 77, 'C', '#0A84FF', 912, 710), ('6', 'C-06', 78, 'C', '#0A84FF', 834, 710), ('7', 'C-07', 79, 'C', '#0A84FF', 756, 710), ('8', 'C-08', 80, 'C', '#0A84FF', 678, 710), ('9', 'C-09', 81, 'C', '#0A84FF', 600, 710), ('10', 'C-10', 82, 'C', '#0A84FF', 522, 710);
    -- Row 3: C-11 to C-16
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('11', 'C-11', 83, 'C', '#0A84FF', 522, 788), ('12', 'C-12', 84, 'C', '#0A84FF', 600, 788), ('13', 'C-13', 85, 'C', '#0A84FF', 678, 788), ('14', 'C-14', 86, 'C', '#0A84FF', 756, 788), ('15', 'C-15', 87, 'C', '#0A84FF', 834, 788), ('16', 'C-16', 88, 'C', '#0A84FF', 912, 788);
    -- Row 4: C-17 to C-22
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('17', 'C-17', 89, 'C', '#0A84FF', 912, 898), ('18', 'C-18', 90, 'C', '#0A84FF', 834, 898), ('19', 'C-19', 91, 'C', '#0A84FF', 756, 898), ('20', 'C-20', 92, 'C', '#0A84FF', 678, 898), ('21', 'C-21', 93, 'C', '#0A84FF', 600, 898), ('22', 'C-22', 94, 'C', '#0A84FF', 522, 898);
    -- Row 5: C-23 to C-28
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('23', 'C-23', 95, 'C', '#0A84FF', 522, 976), ('24', 'C-24', 96, 'C', '#0A84FF', 600, 976), ('25', 'C-25', 97, 'C', '#0A84FF', 678, 976), ('26', 'C-26', 98, 'C', '#0A84FF', 756, 976), ('27', 'C-27', 99, 'C', '#0A84FF', 834, 976), ('28', 'C-28', 100, 'C', '#0A84FF', 912, 976);
    -- Row 6: C-29 to C-34
    INSERT INTO sca.seats (seat_number, display_number, global_number, zone_name, zone_color, pos_x, pos_y) VALUES
    ('29', 'C-29', 101, 'C', '#0A84FF', 912, 1086), ('30', 'C-30', 102, 'C', '#0A84FF', 834, 1086), ('31', 'C-31', 103, 'C', '#0A84FF', 756, 1086), ('32', 'C-32', 104, 'C', '#0A84FF', 678, 1086), ('33', 'C-33', 105, 'C', '#0A84FF', 600, 1086), ('34', 'C-34', 106, 'C', '#0A84FF', 522, 1086);

    SELECT id INTO v_zone_id FROM sca.zones WHERE name = '청람재';
    UPDATE sca.seats SET zone_id = v_zone_id WHERE zone_id IS NULL;
END $$;


-- ── 10. 확인용 (실행 결과 하단에 테이블 목록이 보이면 성공) ──────────
SELECT table_name FROM information_schema.tables WHERE table_schema = 'sca' ORDER BY table_name;
