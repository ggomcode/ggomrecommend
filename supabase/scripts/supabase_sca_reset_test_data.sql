-- ════════════════════════════════════════════════════════════════
-- 청람재(꼼스카) 시험 데이터 정리 — 실제 운영 시작 직전에 한 번만 실행
--  · 두 프로젝트(ggomrecommend, pogokrecommend) 각각에서 실행합니다.
--  · 순서: ① 맨 아래 [미리 보기]만 먼저 실행해 지울 건수 확인 → ② 파일 전체 실행
--
--  지우는 것 (시험하며 쌓인 기록)
--   - 입·퇴실 기록(visits), 지금 앉은 좌석(seat_occupancy), QR·스캔 기록(qr_tokens, scan_passes)
--   - 출결 확정 기록(attendance_daily, attendance_days) → 학습 랭킹·통계·3회 누락도 0에서 시작
--   - 3회 누락 해제 기록(strike_releases)
--   - 학생 휴대폰 등록(student_devices, device_changes) → 학생은 첫 QR 스캔 때 휴대폰을 다시 등록
--   - 감독 서명·배정 중 '오늘 이전' 칸, 그리고 오늘·앞으로 칸에 남은 시험 서명
--
--  남기는 것
--   - 학생 명단, 학습 공간·좌석·배치, 학습 일정·세션, 환경 설정, 키오스크 등록
--   - 감독 교사 명단, 오늘·앞으로의 감독 배정, 감독 변경 기록(duty_change_log)
--
--  ※ 서명 그림 파일은 SQL로 지우지 않습니다. 필요하면 Supabase → Storage → sca-signatures 에서 지웁니다(지우지 않아도 동작에는 문제 없음).
-- ════════════════════════════════════════════════════════════════

BEGIN;

-- 출결 확정 기록을 먼저 지워야, 입·퇴실 기록을 지울 때 '지난 날 다시 확정'이 일어나지 않음
DELETE FROM sca.attendance_days;
DELETE FROM sca.attendance_daily;
DELETE FROM sca.strike_releases;

DELETE FROM sca.seat_occupancy;
DELETE FROM sca.visits;
DELETE FROM sca.scan_passes;
DELETE FROM sca.qr_tokens;

DELETE FROM sca.device_changes;
DELETE FROM sca.student_devices;

-- 감독: 오늘 이전 칸은 모두 지우고, 오늘·앞으로 칸은 배정만 남기고 서명을 비움
DELETE FROM sca.supervision_assignments
WHERE date < (NOW() AT TIME ZONE 'Asia/Seoul')::DATE
   OR source IN ('kiosk', 'mobile');
UPDATE sca.supervision_assignments
SET signer_name = NULL, signer_teacher_id = NULL, signed_at = NULL, signature_url = NULL, updated_at = NOW()
WHERE signature_url IS NOT NULL OR signed_at IS NOT NULL;

COMMIT;


-- ── [미리 보기 / 확인] 지울(지운 뒤에는 남은) 건수 ──
SELECT '입·퇴실 기록' AS 항목, count(*) AS 건수 FROM sca.visits
UNION ALL SELECT '지금 앉은 좌석', count(*) FROM sca.seat_occupancy
UNION ALL SELECT 'QR·스캔 기록', (SELECT count(*) FROM sca.qr_tokens) + (SELECT count(*) FROM sca.scan_passes)
UNION ALL SELECT '출결 확정 기록', (SELECT count(*) FROM sca.attendance_daily) + (SELECT count(*) FROM sca.attendance_days)
UNION ALL SELECT '3회 누락 해제 기록', count(*) FROM sca.strike_releases
UNION ALL SELECT '학생 휴대폰 등록', (SELECT count(*) FROM sca.student_devices) + (SELECT count(*) FROM sca.device_changes)
UNION ALL SELECT '감독 칸(오늘 이전 또는 서명만으로 생김)', count(*) FROM sca.supervision_assignments
          WHERE date < (NOW() AT TIME ZONE 'Asia/Seoul')::DATE OR source IN ('kiosk', 'mobile')
UNION ALL SELECT '감독 서명(오늘·앞으로 칸)', count(*) FROM sca.supervision_assignments
          WHERE date >= (NOW() AT TIME ZONE 'Asia/Seoul')::DATE AND (signature_url IS NOT NULL OR signed_at IS NOT NULL);
-- 파일 전체를 실행한 뒤에는 위 8줄이 모두 0 이면 정리 완료
