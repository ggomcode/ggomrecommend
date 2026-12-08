import React, { useCallback, useEffect, useState } from 'react';
import { Archive, RefreshCw, History } from 'lucide-react';
import { format, subDays } from 'date-fns';
import { supabase } from '../../lib/supabase';

// ────────────────────────────────────────────────────────────────
// 출결 확정 기록 관리 (학습 일정 관리 화면 맨 아래)
//  · 하루가 끝나면 그날 출결 판정·공부 시간을 '확정 기록'으로 저장 (키오스크가 자동으로 처리)
//  · 확정된 날은 나중에 세션 시간·운영 일정을 바꿔도 그대로 → 통계가 흔들리지 않음
//  · 바꾼 설정을 과거에도 일부러 반영하려면 '기간 다시 확정'
// ────────────────────────────────────────────────────────────────
export default function AttendanceFinalizeCard({ zoneId }) {
    const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');
    const [info, setInfo] = useState(null);          // { lastDate, days, rows }
    const [missing, setMissing] = useState(false);   // SQL 미실행
    const [busy, setBusy] = useState(false);
    const [range, setRange] = useState({ from: yesterday, to: yesterday });

    const load = useCallback(async () => {
        if (!zoneId) return;
        const { data, error } = await supabase
            .from('attendance_days')
            .select('report_date, row_count')
            .eq('zone_id', zoneId)
            .order('report_date', { ascending: false })
            .limit(1000);
        if (error) { setMissing(true); return; }
        setMissing(false);
        setInfo({
            lastDate: data?.[0]?.report_date || null,
            days: data?.length || 0,
            rows: (data || []).reduce((sum, d) => sum + (d.row_count || 0), 0),
        });
    }, [zoneId]);

    useEffect(() => { load(); }, [load]);

    const finalizeNow = async () => {
        setBusy(true);
        const { data, error } = await supabase.rpc('refresh_attendance');
        setBusy(false);
        if (error) return alert('확정 중 오류가 발생했습니다: ' + error.message);
        alert(data > 0 ? `밀린 ${data}일을 확정했습니다.` : '밀린 날짜가 없습니다. (어제까지 모두 확정됨)');
        load();
    };

    const refinalize = async () => {
        const { from, to } = range;
        if (!from || !to || to < from) return alert('기간을 확인하세요.');
        if (to > yesterday) return alert('오늘 이후는 아직 확정하지 않습니다. 어제까지만 고를 수 있습니다.');
        if (!window.confirm(
            `${from} ~ ${to} 출결을 지금 설정(세션 시간·운영 일정·학년반)으로 다시 계산해 덮어씁니다.\n` +
            '이 기간의 지각·공부 시간·통계가 바뀔 수 있습니다. 계속할까요?'
        )) return;
        setBusy(true);
        const { data, error } = await supabase.rpc('refinalize_range', { p_from: from, p_to: to, p_zone_id: zoneId });
        setBusy(false);
        if (error) return alert('다시 확정 중 오류가 발생했습니다: ' + error.message);
        alert(`${data}일을 다시 확정했습니다.`);
        load();
    };

    return (
        <div className="bg-white rounded-[6px] border border-gray-100 p-6 shadow-xs md:col-span-2 space-y-5">
            <div className="flex items-center gap-2">
                <Archive className="w-4 h-4 text-ios-indigo" />
                <h4 className="text-sm font-black text-[#1C1C1E] uppercase tracking-wider">출결 확정 기록</h4>
            </div>
            <p className="text-[11px] font-bold text-ios-gray leading-relaxed">
                하루가 끝나면 그날의 출결(유효·지각·조퇴·공부 시간)과 학년·반을 <b className="text-[#1C1C1E]">확정 기록</b>으로 저장합니다.
                키오스크가 켜져 있으면 다음 날 자동으로 처리됩니다. 확정된 날은 나중에 세션 시간이나 운영 일정을 바꿔도 <b className="text-[#1C1C1E]">통계가 바뀌지 않습니다.</b>
                지난 날짜의 입·퇴실을 교사가 고치면 그날은 자동으로 다시 확정됩니다.
            </p>

            {missing ? (
                <div className="p-3 rounded-[6px] bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">
                    출결 확정 기록을 쓰려면 supabase_sca_kiosk.sql 을 다시 실행해야 합니다.
                </div>
            ) : (
                <>
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="flex-1 min-w-[200px] bg-gray-50 rounded-[8px] px-4 py-3">
                            <p className="text-[10px] font-black text-ios-gray">마지막 확정 날짜</p>
                            <p className="text-base font-black text-[#1C1C1E]">
                                {info?.lastDate || '아직 없음'}
                                {info?.lastDate && info.lastDate < yesterday && (
                                    <span className="ml-2 text-[11px] font-black text-amber-700">어제까지 밀려 있음</span>
                                )}
                            </p>
                            <p className="text-[10px] font-bold text-ios-gray mt-0.5">확정된 날 {info?.days ?? 0}일 · 기록 {info?.rows ?? 0}건</p>
                        </div>
                        <button
                            onClick={finalizeNow}
                            disabled={busy}
                            className="bg-[#1C1C1E] text-white px-5 py-3 rounded-[8px] text-[11px] font-black flex items-center gap-2 hover:bg-gray-800 disabled:opacity-40"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> 밀린 날짜 지금 확정
                        </button>
                    </div>

                    <div className="rounded-[8px] border border-gray-100 p-4 space-y-3">
                        <p className="flex items-center gap-1.5 text-[11px] font-black text-[#1C1C1E]">
                            <History className="w-3.5 h-3.5 text-ios-indigo" /> 기간 다시 확정 (관리자)
                        </p>
                        <p className="text-[10px] font-bold text-ios-gray leading-relaxed">
                            세션 시간 등을 바꾼 뒤 그 설정을 <b>과거에도 일부러 반영</b>하고 싶을 때만 쓰세요. 평소에는 쓸 필요가 없습니다.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                            <input type="date" value={range.from} max={yesterday}
                                onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
                                className="bg-gray-50 border-none rounded-[6px] px-3 py-2 text-[11px] font-bold focus:ring-1 focus:ring-ios-indigo" />
                            <span className="text-xs font-black text-ios-gray">~</span>
                            <input type="date" value={range.to} max={yesterday}
                                onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
                                className="bg-gray-50 border-none rounded-[6px] px-3 py-2 text-[11px] font-bold focus:ring-1 focus:ring-ios-indigo" />
                            <button
                                onClick={refinalize}
                                disabled={busy}
                                className="px-4 py-2 rounded-[6px] text-[11px] font-black text-ios-rose border border-ios-rose/30 hover:bg-ios-rose/5 disabled:opacity-40"
                            >
                                이 기간 다시 확정
                            </button>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
