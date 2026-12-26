import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Eye } from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '../../lib/supabase';

// ────────────────────────────────────────────────────────────────
// 오늘 출결 미리 보기 (확정 전, 실시간 계산)
//  · 오늘은 아직 끝나지 않아 확정하지 않음 → 서버가 지금 시각 기준으로 계산한 결과만 보여 줌
//  · 학생 × 세션 묶음 1줄. 재실 중인 학생은 퇴실 마감 전까지 '재실 중(판정 전)'
//  · 나중에 통계 화면(E4)의 '오늘' 부분으로도 사용
// ────────────────────────────────────────────────────────────────
const EXIT_GRACE_MS = 10 * 60 * 1000;   // 서버 checkin_rules.exit_grace_minutes 와 같은 값

const hm = (iso) => (iso ? format(new Date(iso), 'HH:mm') : '');
const minutesText = (m) => {
    const v = Math.round(Number(m) || 0);
    if (v <= 0) return '0분';
    return v >= 60 ? `${Math.floor(v / 60)}시간${v % 60 ? ` ${v % 60}분` : ''}` : `${v}분`;
};

function statusOf(r, now) {
    if (!r.last_check_out) {
        const deadline = r.group_end ? Date.parse(r.group_end) + EXIT_GRACE_MS : 0;
        return now <= deadline
            ? { label: '재실 중', cls: 'bg-ios-indigo/10 text-ios-indigo', pending: true }
            : { label: '퇴실 누락(무효)', cls: 'bg-red-100 text-red-700' };
    }
    if (r.is_valid) return { label: '유효', cls: 'bg-ios-emerald/10 text-ios-emerald' };
    if (r.invalid_reason === 'out_of_window') return { label: '시간 밖 입·퇴실(무효)', cls: 'bg-red-100 text-red-700' };
    if (r.invalid_reason === 'no_session') return { label: '세션 참여 없음(무효)', cls: 'bg-red-100 text-red-700' };
    return { label: '퇴실 누락(무효)', cls: 'bg-red-100 text-red-700' };
}

export default function TodayAttendancePreview({ zoneId }) {
    const today = format(new Date(), 'yyyy-MM-dd');
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [updatedAt, setUpdatedAt] = useState(null);

    const load = useCallback(async () => {
        if (!zoneId) return;
        setLoading(true);
        const { data, error: e } = await supabase.rpc('attendance_report', { p_from: today, p_to: today, p_zone_id: zoneId });
        setLoading(false);
        if (e) { setError(e.message); return; }
        setError('');
        setRows((data || []).slice().sort((a, b) => String(a.first_check_in).localeCompare(String(b.first_check_in))));
        setUpdatedAt(new Date());
    }, [zoneId, today]);

    useEffect(() => {
        load();
        const id = setInterval(load, 60 * 1000);   // 1분마다 새로 계산
        return () => clearInterval(id);
    }, [load]);

    const now = Date.now();
    const students = new Set(rows.map((r) => r.student_id)).size;
    const inRoom = rows.filter((r) => statusOf(r, now).pending).length;
    const valid = rows.filter((r) => r.is_valid && r.last_check_out).length;
    const totalMin = rows.reduce((s, r) => s + (r.last_check_out ? Number(r.study_minutes) || 0 : 0), 0);

    return (
        <div className="rounded-sm border border-gray-100 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-11 font-black text-ios-ink">
                    <Eye className="w-3.5 h-3.5 text-ios-indigo" /> 오늘({today}) 출결 미리 보기 · 확정 전 실시간 계산
                </p>
                <button onClick={load} disabled={loading} className="flex items-center gap-1 text-10 font-black text-ios-indigo hover:underline disabled:opacity-40">
                    <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> 새로 계산
                </button>
            </div>

            {error ? (
                <p className="text-11 font-bold text-red-600">불러오지 못했습니다: {error}</p>
            ) : rows.length === 0 ? (
                <p className="text-11 font-bold text-ios-gray py-2">{loading ? '계산하는 중...' : '오늘 입·퇴실 기록이 없습니다.'}</p>
            ) : (
                <>
                    <p className="text-11 font-bold text-ios-gray">
                        학생 <b className="text-ios-ink">{students}명</b> · 재실 중 <b className="text-ios-indigo">{inRoom}</b> · 유효 <b className="text-ios-emerald">{valid}</b> · 공부 시간 합계 <b className="text-ios-ink">{minutesText(totalMin)}</b>
                        {updatedAt && <span> · {format(updatedAt, 'HH:mm')} 기준</span>}
                    </p>
                    <div className="overflow-x-auto">
                        <table className="w-full text-11 font-bold">
                            <thead>
                                <tr className="text-10 font-black text-ios-gray border-b border-gray-100">
                                    <th className="text-left py-2 pr-3">학생</th>
                                    <th className="text-left py-2 pr-3">세션 묶음</th>
                                    <th className="text-left py-2 pr-3">입실 ~ 퇴실</th>
                                    <th className="text-left py-2 pr-3">판정</th>
                                    <th className="text-right py-2">공부 시간</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r) => {
                                    const st = statusOf(r, now);
                                    const extended = r.group_start && r.core_start && (r.group_start !== r.core_start || r.group_end !== r.core_end);
                                    return (
                                        <tr key={`${r.student_id}-${r.group_key}`} className="border-b border-gray-50 last:border-0">
                                            <td className="py-2 pr-3 whitespace-nowrap">
                                                <span className="text-ios-ink font-black">{r.student_name || '(이름 없음)'}</span>
                                                <span className="text-ios-gray ml-1">{r.student_code}</span>
                                            </td>
                                            <td className="py-2 pr-3 whitespace-nowrap">
                                                <span className="text-ios-ink">{r.group_name}</span>
                                                <span className="text-ios-gray ml-1">{hm(r.core_start)}~{hm(r.core_end)}</span>
                                                {extended && <span className="text-amber-700 ml-1" title={`특별 세션 포함 ${hm(r.group_start)}~${hm(r.group_end)}`}>★</span>}
                                            </td>
                                            <td className="py-2 pr-3 whitespace-nowrap text-ios-ink">
                                                {hm(r.first_check_in)} ~ {r.last_check_out ? hm(r.last_check_out) : <span className="text-ios-indigo">재실 중</span>}
                                                {r.visit_count > 1 && <span className="text-ios-gray ml-1">(외출 {r.visit_count - 1}번)</span>}
                                            </td>
                                            <td className="py-2 pr-3 whitespace-nowrap">
                                                <span className={`px-1.5 py-0.5 rounded-full text-10 font-black ${st.cls}`}>{st.label}</span>
                                                {r.is_late && <span className="ml-1 px-1.5 py-0.5 rounded-full text-10 font-black bg-amber-100 text-amber-800">지각</span>}
                                                {r.last_check_out && r.is_early_leave && <span className="ml-1 px-1.5 py-0.5 rounded-full text-10 font-black bg-amber-100 text-amber-800">조퇴</span>}
                                                {r.has_manual && <span className="ml-1 px-1.5 py-0.5 rounded-full text-10 font-black bg-gray-100 text-ios-gray">수동</span>}
                                            </td>
                                            <td className="py-2 text-right whitespace-nowrap text-ios-ink">
                                                {st.pending ? <span className="text-ios-gray">퇴실 후 계산</span> : minutesText(r.study_minutes)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    <p className="text-10 font-bold text-ios-gray">
                        공부 시간은 세션 시간 안에서만 세고 쉬는 시간은 뺍니다. ★는 특별 세션이 이어 붙은 묶음입니다. 내일 새벽 자동으로 확정 기록에 저장됩니다.
                    </p>
                </>
            )}
        </div>
    );
}
