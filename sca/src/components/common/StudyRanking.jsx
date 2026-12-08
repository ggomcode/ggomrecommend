import React, { useEffect, useMemo, useState } from 'react';
import { Trophy, RefreshCw } from 'lucide-react';
import { format, startOfWeek, startOfMonth, subDays } from 'date-fns';
import { supabase } from '../../lib/supabase';

// ────────────────────────────────────────────────────────────────
// 공부 시간 랭킹 (확정 기록 기준 = 어제까지)
//  · 교사·관리자(staff): 전체 순위, 실명·학번
//  · 학생·학부모(student): 상위 10명(이름 일부 가림) + 본인 순위 (서버가 결정)
// ────────────────────────────────────────────────────────────────
const schoolYearOf = (d = new Date()) => (d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const hoursText = (min) => {
    const m = Math.round(Number(min) || 0);
    const h = Math.floor(m / 60);
    return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
};
const medal = (rank) => (rank === 1 ? 'bg-amber-100 text-amber-700 ring-2 ring-amber-50' : rank === 2 ? 'bg-slate-100 text-slate-600' : rank === 3 ? 'bg-orange-100 text-orange-700' : 'bg-gray-50 text-gray-400');

export default function StudyRanking({ mode = 'student', studentId = null, studentCode = null, title = '공부 시간 랭킹' }) {
    const [periods, setPeriods] = useState([]);
    const [preset, setPreset] = useState('month');
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const year = schoolYearOf();
    const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');

    useEffect(() => {
        supabase.from('operation_quarters').select('quarter, start_date, end_date, semester').eq('academic_year', year)
            .then(({ data }) => setPeriods(data || []));
    }, [year]);

    // 기간: 이번 주 / 이번 달 / 이번 학기 / 학년도 (모두 어제까지)
    const range = useMemo(() => {
        const now = new Date();
        if (preset === 'week') return { from: format(startOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'), to: yesterday };
        if (preset === 'month') return { from: format(startOfMonth(now), 'yyyy-MM-dd'), to: yesterday };
        if (preset === 'semester') {
            const semOf = (p) => p.semester ?? (p.quarter <= 2 ? 1 : 2);
            const t = format(now, 'yyyy-MM-dd');
            const cur = periods.find((p) => p.start_date && p.end_date && p.start_date <= t && p.end_date >= t)
                || [...periods].filter((p) => p.start_date && p.start_date <= t).sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
            if (cur) {
                const ps = periods.filter((p) => p.start_date && semOf(p) === semOf(cur));
                return { from: ps.map((p) => p.start_date).sort()[0], to: yesterday, label: `${semOf(cur)}학기` };
            }
        }
        return { from: `${year}-03-01`, to: yesterday };
    }, [preset, periods, year, yesterday]);

    useEffect(() => {
        let alive = true;
        if (!range.from || range.from > range.to) { setRows([]); setLoading(false); return undefined; }
        setLoading(true);
        supabase.rpc('study_ranking', {
            p_from: range.from, p_to: range.to, p_zone_id: null,
            p_limit: mode === 'staff' ? 1000 : 10,
            p_student_id: studentId, p_student_code: studentCode,
        }).then(({ data, error: e }) => {
            if (!alive) return;
            setLoading(false);
            if (e) { setError(e.message); return; }
            setError('');
            setRows(data || []);
        });
        return () => { alive = false; };
    }, [range, mode, studentId, studentCode]);

    const me = rows.find((r) => r.is_me);
    const top = mode === 'staff' ? rows : rows.filter((r) => r.rank <= 10);
    const presets = [
        { id: 'week', label: '이번 주' }, { id: 'month', label: '이번 달' },
        { id: 'semester', label: '이번 학기' }, { id: 'year', label: '학년도' },
    ];

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-base font-black text-[#1C1C1E]"><Trophy className="w-4 h-4 text-amber-500" /> {title}</h3>
                {loading && <RefreshCw className="w-4 h-4 text-ios-gray animate-spin" />}
            </div>
            <div className="flex gap-1 p-1 bg-gray-100 rounded-xl">
                {presets.map((p) => (
                    <button key={p.id} onClick={() => setPreset(p.id)}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-black ${preset === p.id ? 'bg-white text-[#1C1C1E] shadow-xs' : 'text-ios-gray'}`}>{p.label}</button>
                ))}
            </div>
            <p className="text-[11px] font-bold text-ios-gray">
                {range.from && range.from <= range.to ? `${range.from} ~ ${range.to} (어제까지 확정된 기록)` : '아직 집계할 날이 없습니다.'}
                {mode !== 'staff' && ' · 다른 학생 이름은 일부 가려집니다.'}
            </p>

            {mode !== 'staff' && studentId && (
                <div className="rounded-2xl bg-ios-indigo/5 border border-ios-indigo/10 px-4 py-3 flex items-center justify-between">
                    <span className="text-sm font-black text-ios-indigo">{me ? `내 순위 ${me.rank}위` : '아직 이 기간 기록이 없습니다'}</span>
                    {me && <span className="text-sm font-black text-[#1C1C1E]">{hoursText(me.study_minutes)} · {me.days}일</span>}
                </div>
            )}

            {error && <p className="text-xs font-bold text-red-600">불러오지 못했습니다: {error}</p>}
            {!loading && !error && top.length === 0 && (
                <div className="py-12 text-center bg-white rounded-2xl border border-dashed border-gray-200">
                    <Trophy className="w-10 h-10 text-gray-200 mx-auto mb-2" />
                    <p className="text-sm font-bold text-gray-400">이 기간에 공부한 기록이 아직 없습니다.</p>
                </div>
            )}
            <div className="space-y-2">
                {top.map((r) => (
                    <div key={`${r.rank}-${r.display_name}-${r.student_code || ''}`}
                        className={`flex items-center justify-between bg-white px-4 py-3 rounded-2xl border ${r.is_me ? 'border-ios-indigo/40 ring-2 ring-ios-indigo/10' : 'border-gray-100'}`}>
                        <div className="flex items-center gap-3 min-w-0">
                            <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center font-black text-sm ${medal(r.rank)}`}>{r.rank}</span>
                            <div className="min-w-0">
                                <p className="text-sm font-black text-[#1C1C1E] truncate">{r.display_name}{r.is_me ? ' (나)' : ''}</p>
                                <p className="text-[11px] font-bold text-ios-gray">
                                    {r.grade ? `${r.grade}학년` : ''}{r.class_number ? ` ${r.class_number}반` : ''}{r.student_code ? ` · ${r.student_code}` : ''}
                                </p>
                            </div>
                        </div>
                        <div className="text-right shrink-0">
                            <p className="text-sm font-black text-amber-600">{hoursText(r.study_minutes)}</p>
                            <p className="text-[10px] font-bold text-ios-gray">{r.days}일</p>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
