import React, { useCallback, useEffect, useState } from 'react';
import { Archive, RefreshCw, History, CheckCircle2 } from 'lucide-react';
import { format, subDays } from 'date-fns';
import { supabase } from '../../lib/supabase';
import TodayAttendancePreview from './TodayAttendancePreview';

// ────────────────────────────────────────────────────────────────
// 출결 확정 기록 관리 (왼쪽 메뉴 '통계 → 출결 확정 기록')
//  · 하루가 끝나면 그날 출결 판정·공부 시간을 '확정 기록'으로 저장 (키오스크가 자동으로 처리)
//  · 키오스크가 꺼져 있던 날은 이 화면(또는 통계 화면)을 열 때 자동으로 채움
//    → 세션 설정을 바꾸러 들어오면 바꾸기 전에 밀린 날이 먼저 확정됨
//  · 확정된 날은 나중에 세션 시간·운영 일정을 바꿔도 그대로 → 통계가 흔들리지 않음
//  · 바꾼 설정을 과거에도 일부러 반영하려면 '기간 다시 확정'
// ────────────────────────────────────────────────────────────────
export default function AttendanceFinalizeCard({ zoneId }) {
    const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');
    const [info, setInfo] = useState(null);          // { lastDate, days, rows }
    const [missing, setMissing] = useState(false);   // SQL 미실행
    const [busy, setBusy] = useState(false);
    const [catchingUp, setCatchingUp] = useState(true);   // 화면을 열 때 밀린 날짜 자동 확정 중
    const [caughtUp, setCaughtUp] = useState(0);          // 방금 자동으로 확정한 날 수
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

    // 화면을 열 때 한 번: 밀린 날짜 자동 확정 → 상태 표시
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const { data, error } = await supabase.rpc('refresh_attendance');
            if (cancelled) return;
            if (!error && data > 0) setCaughtUp(data);
            setCatchingUp(false);
            load();
        })();
        return () => { cancelled = true; };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => { if (!catchingUp) load(); }, [load, catchingUp]);

    const upToDate = info && (!info.lastDate || info.lastDate >= yesterday);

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
                키오스크가 켜져 있으면 다음 날 자동으로 처리되고, 키오스크가 꺼져 있던 날은 이 화면을 열 때 자동으로 채웁니다. <b className="text-[#1C1C1E]">따로 할 일은 없습니다.</b> 확정된 날은 나중에 세션 시간이나 운영 일정을 바꿔도 <b className="text-[#1C1C1E]">통계가 바뀌지 않습니다.</b>
                지난 날짜의 입·퇴실을 교사가 고치면 그날은 자동으로 다시 확정됩니다.
            </p>

            {missing ? (
                <div className="p-3 rounded-[6px] bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">
                    출결 확정 기록을 쓰려면 supabase_sca_kiosk.sql 을 다시 실행해야 합니다.
                </div>
            ) : (
                <>
                    <div className="bg-gray-50 rounded-[8px] px-4 py-3 flex items-center gap-3">
                        {catchingUp ? (
                            <RefreshCw className="w-5 h-5 text-ios-indigo animate-spin shrink-0" />
                        ) : (
                            <CheckCircle2 className={`w-5 h-5 shrink-0 ${upToDate ? 'text-ios-emerald' : 'text-amber-600'}`} />
                        )}
                        <div className="min-w-0">
                            <p className="text-sm font-black text-[#1C1C1E]">
                                {catchingUp
                                    ? '밀린 날짜를 확인하는 중...'
                                    : !info?.lastDate
                                        ? '아직 확정할 기록이 없습니다'
                                        : upToDate
                                            ? `어제(${info.lastDate})까지 확정됨`
                                            : `${info.lastDate}까지 확정됨 (나머지는 잠시 후 자동으로 확정)`}
                            </p>
                            <p className="text-[10px] font-bold text-ios-gray mt-0.5">
                                확정된 날 {info?.days ?? 0}일 · 기록 {info?.rows ?? 0}건
                                {caughtUp > 0 && <span className="text-ios-indigo"> · 방금 밀린 {caughtUp}일을 자동으로 확정했습니다</span>}
                            </p>
                        </div>
                    </div>

                    {/* 오늘은 아직 확정 전 → 실시간 계산으로 미리 보기 */}
                    <TodayAttendancePreview zoneId={zoneId} />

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
