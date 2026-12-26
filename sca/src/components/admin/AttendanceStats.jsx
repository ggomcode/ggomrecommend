import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { RefreshCw, Download, Users, Clock, CheckCircle2, AlertTriangle, ChevronUp, ChevronDown } from 'lucide-react';
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, eachDayOfInterval, parseISO, isAfter } from 'date-fns';
import { ko } from 'date-fns/locale';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';
import { useTeacherGroup, isTeacherCode } from '../../lib/teacherGroup';

// ────────────────────────────────────────────────────────────────
// 출결 통계 (관리자)
//  · 지난 날짜: 확정 기록(attendance_daily) / 오늘: 실시간 계산(attendance_report)
//  · 화면을 열면 밀린 날짜를 자동 확정 (refresh_attendance)
//  · 요약, 일별 추이, 요일×시간대 혼잡도, 학년·반 비교, 학생별 누적(랭킹), 엑셀 내보내기
// ────────────────────────────────────────────────────────────────
const INK = '#1C1C1E';
const MUTED = '#8E8E93';
const GRID = '#F2F2F7';
const BAR = '#F57C00';          // 단일 계열: 앱 기본 강조색 (범례 없이 제목으로 설명)
const WEEK = ['월', '화', '수', '목', '금', '토', '일'];
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6);   // 06시 ~ 23시

const today = () => format(new Date(), 'yyyy-MM-dd');
const schoolYearOf = (d = new Date()) => (d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const hoursText = (min) => {
    const m = Math.round(Number(min) || 0);
    if (m <= 0) return '0분';
    const h = Math.floor(m / 60);
    return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
};
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

async function fetchAll(build) {
    const out = [];
    for (let from = 0; from < 100000; from += 1000) {
        const { data, error } = await build().range(from, from + 999);
        if (error) throw error;
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
    }
    return out;
}

function Tile({ icon: Icon, label, value, sub, tone = 'indigo' }) {
    const tones = { indigo: 'text-ios-indigo bg-ios-indigo/5', emerald: 'text-ios-emerald bg-ios-emerald/5', amber: 'text-amber-700 bg-amber-50', red: 'text-red-600 bg-red-50' };
    return (
        <div className={`rounded-2xl p-4 ${tones[tone].split(' ')[1]}`}>
            <p className={`flex items-center gap-1 text-11 font-black ${tones[tone].split(' ')[0]}`}><Icon className="w-3.5 h-3.5" /> {label}</p>
            <p className="text-2xl font-black text-ios-ink mt-1 tabular-nums">{value}</p>
            {sub && <p className="text-11 font-bold text-ios-gray mt-0.5">{sub}</p>}
        </div>
    );
}

function ChartTip({ active, payload, label, unit }) {
    if (!active || !payload?.length) return null;
    return (
        <div className="bg-white border border-gray-100 shadow-lg rounded-xl px-3 py-2 text-xs font-bold">
            <p className="text-ios-gray">{label}</p>
            <p className="text-ios-ink font-black">{unit === 'min' ? hoursText(payload[0].value * 60) : `${payload[0].value}명`}</p>
        </div>
    );
}

export default function AttendanceStats() {
    const [zones, setZones] = useState([]);
    const [zoneId, setZoneId] = useState(null);
    const [periods, setPeriods] = useState([]);           // operation_quarters (학기 범위 계산)
    const [year, setYear] = useState(schoolYearOf());
    const [preset, setPreset] = useState('month');        // week / month / sem1 / sem2 / year / custom
    const [custom, setCustom] = useState({ from: format(startOfMonth(new Date()), 'yyyy-MM-dd'), to: today() });
    const [grade, setGrade] = useState('all');
    const [rows, setRows] = useState([]);
    const [visits, setVisits] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [caughtUp, setCaughtUp] = useState(0);
    const [sort, setSort] = useState({ key: 'minutes', dir: 'desc' });

    // 처음: 공간 목록 + 밀린 날짜 자동 확정
    useEffect(() => {
        supabase.from('zones').select('id, name').eq('is_active', true).order('created_at', { ascending: true })
            .then(({ data }) => {
                setZones(data || []);
                const saved = Number(sessionStorage.getItem('scaSelectedZoneId'));
                setZoneId((data || []).some((z) => z.id === saved) ? saved : data?.[0]?.id ?? null);
            });
        supabase.rpc('refresh_attendance').then(({ data }) => { if (data > 0) setCaughtUp(data); });
    }, []);

    useEffect(() => {
        supabase.from('operation_quarters').select('*').eq('academic_year', year).then(({ data }) => setPeriods(data || []));
    }, [year]);

    // 선택한 기간 → { from, to, semester }
    const range = useMemo(() => {
        const now = new Date();
        if (preset === 'week') return { from: format(startOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'), to: format(endOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd') };
        if (preset === 'month') return { from: format(startOfMonth(now), 'yyyy-MM-dd'), to: format(endOfMonth(now), 'yyyy-MM-dd') };
        if (preset === 'sem1' || preset === 'sem2') {
            const sem = preset === 'sem1' ? 1 : 2;
            const ps = periods.filter((p) => p.start_date && p.end_date && (p.semester ?? (p.quarter <= 2 ? 1 : 2)) === sem);
            if (!ps.length) return { from: null, to: null, semester: sem, empty: true };
            return { from: ps.map((p) => p.start_date).sort()[0], to: ps.map((p) => p.end_date).sort().slice(-1)[0], semester: sem };
        }
        if (preset === 'year') return { from: `${year}-03-01`, to: `${year + 1}-02-${new Date(year + 1, 2, 0).getDate()}` };
        return { from: custom.from, to: custom.to };
    }, [preset, periods, year, custom]);

    const load = useCallback(async () => {
        if (!zoneId || !range.from || !range.to) { setRows([]); setVisits([]); setLoading(false); return; }
        setLoading(true);
        setError('');
        try {
            const t = today();
            // 지난 날짜: 확정 기록 (학기 선택 시 학기로 묶인 날만)
            const past = await fetchAll(() => {
                let q = supabase.from('attendance_daily').select('*').eq('zone_id', zoneId)
                    .gte('report_date', range.from).lte('report_date', range.to < t ? range.to : t)
                    .lt('report_date', t).order('report_date', { ascending: true });
                if (range.semester) q = q.eq('academic_year', year).eq('semester', range.semester);
                return q;
            });
            // 오늘: 아직 확정 전 → 실시간 계산
            let live = [];
            const todayInSemester = !range.semester || periods.some((p) => p.start_date <= t && p.end_date >= t && (p.semester ?? (p.quarter <= 2 ? 1 : 2)) === range.semester);
            if (t >= range.from && t <= range.to && todayInSemester) {
                const { data, error: e } = await supabase.rpc('attendance_report', { p_from: t, p_to: t, p_zone_id: zoneId });
                if (e) throw e;
                // 재실 중(퇴실 전)인 학생은 판정 전이므로 통계에서 제외
                live = (data || []).filter((r) => r.last_check_out);
            }
            setRows([...past, ...live]);

            // 혼잡도용 입·퇴실 원본
            const vis = await fetchAll(() => supabase.from('visits')
                .select('check_in_at, check_out_at, status')
                .eq('zone_id', zoneId).neq('status', 'void')
                .gte('check_in_at', `${range.from}T00:00:00+09:00`).lte('check_in_at', `${range.to}T23:59:59+09:00`));
            setVisits(vis);
        } catch (e) {
            setError(e.message || String(e));
        } finally {
            setLoading(false);
        }
    }, [zoneId, range, year, periods]);

    useEffect(() => { load(); }, [load]);

    const filtered = useMemo(() => (grade === 'all' ? rows : rows.filter((r) => String(r.grade) === grade)), [rows, grade]);
    const teacherOn = useTeacherGroup();   // 교사 그룹을 쓰면 교사(t…)는 '교사' 묶음으로

    // ── 요약 ──
    const summary = useMemo(() => {
        const valid = filtered.filter((r) => r.is_valid);
        const students = new Set(filtered.map((r) => r.student_id));
        const minutes = valid.reduce((s, r) => s + Number(r.study_minutes || 0), 0);
        return {
            students: students.size,
            minutes,
            avg: students.size ? minutes / students.size : 0,
            validRate: pct(valid.length, filtered.length),
            late: filtered.filter((r) => r.is_late).length,
            early: filtered.filter((r) => r.is_early_leave).length,
            missed: filtered.filter((r) => r.invalid_reason === 'no_checkout').length,
            total: filtered.length,
        };
    }, [filtered]);

    // ── 일별 추이 ──
    const daily = useMemo(() => {
        if (!range.from || !range.to) return [];
        const end = isAfter(parseISO(range.to), new Date()) ? new Date() : parseISO(range.to);
        if (isAfter(parseISO(range.from), end)) return [];
        const days = eachDayOfInterval({ start: parseISO(range.from), end });
        const by = {};
        filtered.forEach((r) => {
            const d = r.report_date;
            by[d] = by[d] || { students: new Set(), minutes: 0 };
            by[d].students.add(r.student_id);
            if (r.is_valid) by[d].minutes += Number(r.study_minutes || 0);
        });
        return days.map((d) => {
            const k = format(d, 'yyyy-MM-dd');
            return { date: k, label: format(d, days.length > 40 ? 'M/d' : 'M/d(EEE)', { locale: ko }), students: by[k]?.students.size || 0, hours: Math.round(((by[k]?.minutes || 0) / 60) * 10) / 10 };
        });
    }, [filtered, range]);

    // ── 요일 × 시간대 평균 재실 인원 ──
    const heat = useMemo(() => {
        const sum = Array.from({ length: 7 }, () => Array(24).fill(0));   // 사람·분
        const dates = Array.from({ length: 7 }, () => new Set());
        const now = Date.now();
        visits.forEach((v) => {
            const start = Date.parse(v.check_in_at);
            const end = v.check_out_at ? Date.parse(v.check_out_at) : (v.status === 'open' ? now : null);
            if (!end || end <= start) return;
            const kst = new Date(start + 9 * 3600 * 1000);
            const dow = (kst.getUTCDay() + 6) % 7;   // 월=0
            dates[dow].add(kst.toISOString().slice(0, 10));
            for (let t = start; t < end;) {
                const k = new Date(t + 9 * 3600 * 1000);
                const hourEnd = t + (60 - k.getUTCMinutes()) * 60000 - k.getUTCSeconds() * 1000;
                const until = Math.min(end, hourEnd);
                sum[(k.getUTCDay() + 6) % 7][k.getUTCHours()] += (until - t) / 60000;
                t = until;
            }
        });
        let max = 0;
        const grid = sum.map((row, d) => row.map((m) => {
            const v = dates[d].size ? m / 60 / dates[d].size : 0;
            max = Math.max(max, v);
            return Math.round(v * 10) / 10;
        }));
        const days = WEEK.map((_, d) => d).filter((d) => dates[d].size > 0);
        return { grid, max, days };
    }, [visits]);

    // ── 학년·반 ──
    const classes = useMemo(() => {
        const by = {};
        filtered.forEach((r) => {
            const teacher = teacherOn && isTeacherCode(r.student_code);
            const k = teacher ? '교사' : r.grade && r.class_number ? `${r.grade}-${r.class_number}` : '기타';
            by[k] = by[k] || { key: k, grade: teacher ? 8 : r.grade || 9, cls: r.class_number || 99, students: new Set(), minutes: 0 };
            by[k].students.add(r.student_id);
            if (r.is_valid) by[k].minutes += Number(r.study_minutes || 0);
        });
        return Object.values(by).map((c) => ({
            name: c.key === '기타' || c.key === '교사' ? c.key : `${c.grade}학년 ${c.cls}반`,
            grade: c.grade, cls: c.cls, students: c.students.size,
            hours: Math.round((c.minutes / 60) * 10) / 10,
            avgHours: c.students.size ? Math.round((c.minutes / 60 / c.students.size) * 10) / 10 : 0,
        })).sort((a, b) => a.grade - b.grade || a.cls - b.cls);
    }, [filtered, teacherOn]);

    // ── 학생별 누적 ──
    const students = useMemo(() => {
        const by = {};
        filtered.forEach((r) => {
            const s = (by[r.student_id] = by[r.student_id] || {
                id: r.student_id, name: r.student_name, code: r.student_code, grade: r.grade, cls: r.class_number, no: r.student_number,
                days: new Set(), valid: 0, invalid: 0, late: 0, early: 0, minutes: 0,
            });
            if (r.is_valid) { s.valid += 1; s.days.add(r.report_date); s.minutes += Number(r.study_minutes || 0); } else s.invalid += 1;
            if (r.is_late) s.late += 1;
            if (r.is_early_leave) s.early += 1;
        });
        const list = Object.values(by).map((s) => ({ ...s, dayCount: s.days.size, avgPerDay: s.days.size ? s.minutes / s.days.size : 0 }));
        // 순위: 공부 시간 기준
        [...list].sort((a, b) => b.minutes - a.minutes).forEach((s, i) => { s.rank = i + 1; });
        const dir = sort.dir === 'asc' ? 1 : -1;
        const val = (s) => ({ minutes: s.minutes, days: s.dayCount, late: s.late, early: s.early, invalid: s.invalid, code: s.code || '', avg: s.avgPerDay })[sort.key];
        return list.sort((a, b) => (val(a) > val(b) ? dir : val(a) < val(b) ? -dir : 0));
    }, [filtered, sort]);

    const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));
    const SortTh = ({ k, children, right }) => (
        <th className={`px-3 py-2.5 ${right ? 'text-right' : 'text-left'}`}>
            <button onClick={() => sortBy(k)} className="inline-flex items-center gap-0.5 hover:text-ios-ink">
                {children}{sort.key === k && (sort.dir === 'desc' ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />)}
            </button>
        </th>
    );

    const periodLabel = range.from && range.to ? `${range.from} ~ ${range.to}` : '';
    const zoneName = zones.find((z) => z.id === zoneId)?.name || '';

    const exportExcel = () => {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...students].sort((a, b) => a.rank - b.rank).map((s) => ({
            순위: s.rank, 학번: s.code, 이름: s.name, 학년: s.grade, 반: s.cls, 번호: s.no,
            '이용일(유효)': s.dayCount, '공부 시간(분)': Math.round(s.minutes), '하루 평균(분)': Math.round(s.avgPerDay),
            유효: s.valid, 무효: s.invalid, 지각: s.late, 조퇴: s.early,
        }))), '학생별');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(classes.map((c) => ({
            반: c.name, '이용 학생': c.students, '공부 시간(시간)': c.hours, '1인 평균(시간)': c.avgHours,
        }))), '반별');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(daily.map((d) => ({ 날짜: d.date, '이용 학생': d.students, '공부 시간(시간)': d.hours }))), '일별');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filtered.map((r) => ({
            날짜: r.report_date, 묶음: r.group_name, 학번: r.student_code, 이름: r.student_name, 학년: r.grade, 반: r.class_number, 번호: r.student_number,
            유효: r.is_valid ? 'O' : 'X', 무효사유: r.invalid_reason === 'no_checkout' ? '퇴실 누락' : r.invalid_reason === 'out_of_window' ? '시간 밖' : r.invalid_reason === 'no_session' ? '세션 참여 없음' : '',
            지각: r.is_late ? 'O' : '', 조퇴: r.is_early_leave ? 'O' : '',
            입실: r.first_check_in ? format(new Date(r.first_check_in), 'HH:mm') : '', 퇴실: r.last_check_out ? format(new Date(r.last_check_out), 'HH:mm') : '',
            '공부 시간(분)': Math.round(Number(r.study_minutes || 0)), 수동: r.has_manual ? 'O' : '', 학기: r.semester ? `${r.semester}학기` : '',
        }))), '기록');
        XLSX.writeFile(wb, `출결통계_${zoneName}_${range.from}_${range.to}.xlsx`);
    };

    const presets = [
        { id: 'week', label: '이번 주' }, { id: 'month', label: '이번 달' },
        { id: 'sem1', label: '1학기' }, { id: 'sem2', label: '2학기' }, { id: 'year', label: '학년도 전체' }, { id: 'custom', label: '기간 직접' },
    ];

    return (
        <div className="bg-white rounded-t-sm h-full overflow-y-auto animate-spring-up">
            <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
                {/* 머리 */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-black text-ios-ink tracking-tight">출결 통계</h2>
                        <p className="text-sm font-bold text-ios-gray">
                            지난 날짜는 확정 기록, 오늘은 실시간 계산(퇴실한 학생만)입니다.
                            {caughtUp > 0 && <span className="text-ios-indigo"> 방금 밀린 {caughtUp}일을 자동으로 확정했습니다.</span>}
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button onClick={load} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" title="새로고침">
                            <RefreshCw className={`w-4 h-4 text-ios-gray ${loading ? 'animate-spin' : ''}`} />
                        </button>
                        <button onClick={exportExcel} disabled={!filtered.length} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black text-white bg-ios-emerald disabled:opacity-40">
                            <Download className="w-3.5 h-3.5" /> 엑셀 내보내기
                        </button>
                    </div>
                </div>

                {/* 필터 (한 줄) */}
                <div className="flex flex-wrap items-center gap-2 bg-gray-50 rounded-2xl p-3">
                    {zones.length > 1 && (
                        <select value={zoneId ?? ''} onChange={(e) => setZoneId(Number(e.target.value))} className="text-xs font-black border border-gray-200 rounded-lg px-2.5 py-2 bg-white">
                            {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                        </select>
                    )}
                    <div className="flex gap-1 bg-white border border-gray-200 rounded-lg p-0.5">
                        {presets.map((p) => (
                            <button key={p.id} onClick={() => setPreset(p.id)}
                                className={`px-2.5 py-1.5 rounded-md text-xs font-black ${preset === p.id ? 'bg-ios-ink text-white' : 'text-ios-gray hover:text-ios-ink'}`}>{p.label}</button>
                        ))}
                    </div>
                    {['sem1', 'sem2', 'year'].includes(preset) && (
                        <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="text-xs font-black border border-gray-200 rounded-lg px-2.5 py-2 bg-white">
                            {[schoolYearOf() - 2, schoolYearOf() - 1, schoolYearOf()].map((y) => <option key={y} value={y}>{y}학년도</option>)}
                        </select>
                    )}
                    {preset === 'custom' && (
                        <span className="flex items-center gap-1">
                            <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="text-xs font-bold border border-gray-200 rounded-lg px-2 py-1.5" />
                            <span className="text-xs text-ios-gray">~</span>
                            <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="text-xs font-bold border border-gray-200 rounded-lg px-2 py-1.5" />
                        </span>
                    )}
                    <select value={grade} onChange={(e) => setGrade(e.target.value)} className="text-xs font-black border border-gray-200 rounded-lg px-2.5 py-2 bg-white">
                        <option value="all">전체 학년</option>
                        <option value="1">1학년</option><option value="2">2학년</option><option value="3">3학년</option>
                    </select>
                    <span className="text-xs font-bold text-ios-gray ml-auto">{periodLabel}</span>
                </div>

                {range.empty && <p className="text-sm font-bold text-amber-700 bg-amber-50 rounded-xl p-3">{year}학년도에 이 학기로 지정된 운영 기간이 없습니다. '학습 일정 → 학습 일정·세션 관리'에서 운영 기간의 학기를 확인하세요.</p>}
                {error && <p className="text-sm font-bold text-red-600 bg-red-50 rounded-xl p-3">불러오지 못했습니다: {error}</p>}

                {/* 요약 */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Tile icon={Users} label="이용 학생" value={`${summary.students}명`} sub={`출결 ${summary.total}건`} />
                    <Tile icon={Clock} label="총 공부 시간" value={hoursText(summary.minutes)} sub={`1인 평균 ${hoursText(summary.avg)}`} tone="emerald" />
                    <Tile icon={CheckCircle2} label="유효율" value={`${summary.validRate}%`} sub="입·퇴실 모두 시간 안" tone="emerald" />
                    <Tile icon={AlertTriangle} label="지각 · 조퇴 · 퇴실 누락" value={`${summary.late} · ${summary.early} · ${summary.missed}`} sub="건수" tone={summary.missed ? 'red' : 'amber'} />
                </div>

                {loading && !rows.length ? (
                    <p className="text-sm font-bold text-ios-gray text-center py-12">계산하는 중...</p>
                ) : !filtered.length ? (
                    <p className="text-sm font-bold text-ios-gray text-center py-12">이 기간에 출결 기록이 없습니다.</p>
                ) : (
                    <>
                        {/* 일별 추이: 두 지표는 단위가 달라 차트를 나눔 */}
                        <div className="grid md:grid-cols-2 gap-4">
                            <section className="border border-gray-100 rounded-2xl p-4">
                                <h3 className="text-sm font-black text-ios-ink mb-3">일별 공부 시간 (시간)</h3>
                                <ResponsiveContainer width="100%" height={200}>
                                    <BarChart data={daily} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                                        <CartesianGrid vertical={false} stroke={GRID} />
                                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: MUTED }} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" minTickGap={12} />
                                        <YAxis tick={{ fontSize: 10, fill: MUTED }} tickLine={false} axisLine={false} allowDecimals={false} />
                                        <Tooltip content={<ChartTip unit="min" />} cursor={{ fill: '#F57C0014' }} />
                                        <Bar dataKey="hours" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={28} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </section>
                            <section className="border border-gray-100 rounded-2xl p-4">
                                <h3 className="text-sm font-black text-ios-ink mb-3">일별 이용 학생 (명)</h3>
                                <ResponsiveContainer width="100%" height={200}>
                                    <BarChart data={daily} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                                        <CartesianGrid vertical={false} stroke={GRID} />
                                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: MUTED }} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" minTickGap={12} />
                                        <YAxis tick={{ fontSize: 10, fill: MUTED }} tickLine={false} axisLine={false} allowDecimals={false} />
                                        <Tooltip content={<ChartTip unit="people" />} cursor={{ fill: '#F57C0014' }} />
                                        <Bar dataKey="students" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={28} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </section>
                        </div>

                        {/* 혼잡도 */}
                        <section className="border border-gray-100 rounded-2xl p-4 space-y-3">
                            <div className="flex flex-wrap items-end justify-between gap-2">
                                <div>
                                    <h3 className="text-sm font-black text-ios-ink">요일 × 시간대 혼잡도</h3>
                                    <p className="text-11 font-bold text-ios-gray">칸 색이 진할수록 그 시간에 평균적으로 많은 학생이 있었습니다. (그 요일에 운영한 날의 평균)</p>
                                </div>
                                <div className="flex items-center gap-1 text-10 font-bold text-ios-gray">
                                    0명
                                    {[0.1, 0.3, 0.5, 0.75, 1].map((a) => <span key={a} className="w-5 h-3 rounded-sm inline-block" style={{ background: `rgba(245,124,0,${a})` }} />)}
                                    {Math.ceil(heat.max)}명
                                </div>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="text-10 font-bold">
                                    <thead>
                                        <tr>
                                            <th />
                                            {HOURS.map((h) => <th key={h} className="px-0.5 pb-1 text-ios-gray font-bold">{h}</th>)}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {heat.days.map((d) => (
                                            <tr key={d}>
                                                <td className="pr-2 text-ios-gray font-black">{WEEK[d]}</td>
                                                {HOURS.map((h) => {
                                                    const v = heat.grid[d][h];
                                                    const a = heat.max ? v / heat.max : 0;
                                                    return (
                                                        <td key={h} className="p-px">
                                                            <div title={`${WEEK[d]}요일 ${h}시대 평균 ${v}명`}
                                                                className="w-7 h-6 rounded-xs flex items-center justify-center hover:ring-2 hover:ring-ios-ink/30"
                                                                style={{ background: v ? `rgba(245,124,0,${0.08 + a * 0.92})` : '#F7F7F9', color: a > 0.55 ? '#fff' : INK }}>
                                                                {v >= 1 ? Math.round(v) : ''}
                                                            </div>
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>

                        {/* 반별 */}
                        <section className="border border-gray-100 rounded-2xl p-4 space-y-3">
                            <h3 className="text-sm font-black text-ios-ink">반별 1인 평균 공부 시간 (시간)</h3>
                            <ResponsiveContainer width="100%" height={Math.max(160, classes.length * 26)}>
                                <BarChart data={classes} layout="vertical" margin={{ top: 0, right: 16, left: 10, bottom: 0 }}>
                                    <CartesianGrid horizontal={false} stroke={GRID} />
                                    <XAxis type="number" tick={{ fontSize: 10, fill: MUTED }} tickLine={false} axisLine={false} />
                                    <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: INK, fontWeight: 700 }} tickLine={false} axisLine={false} width={72} />
                                    <Tooltip cursor={{ fill: '#F57C0014' }} content={({ active, payload }) => active && payload?.length ? (
                                        <div className="bg-white border border-gray-100 shadow-lg rounded-xl px-3 py-2 text-xs font-bold">
                                            <p className="font-black text-ios-ink">{payload[0].payload.name}</p>
                                            <p className="text-ios-gray">1인 평균 {hoursText(payload[0].payload.avgHours * 60)} · 이용 {payload[0].payload.students}명 · 합계 {hoursText(payload[0].payload.hours * 60)}</p>
                                        </div>
                                    ) : null} />
                                    <Bar dataKey="avgHours" fill={BAR} radius={[0, 4, 4, 0]} maxBarSize={16} />
                                </BarChart>
                            </ResponsiveContainer>
                        </section>

                        {/* 학생별 누적 (랭킹) */}
                        <section className="space-y-2">
                            <h3 className="text-sm font-black text-ios-ink">학생별 누적 · 순위는 공부 시간 기준</h3>
                            <div className="overflow-x-auto border border-gray-100 rounded-2xl">
                                <table className="w-full text-sm font-bold">
                                    <thead className="bg-gray-50 text-11 font-black text-ios-gray">
                                        <tr>
                                            <th className="px-3 py-2.5 text-left">순위</th>
                                            <SortTh k="code">학번</SortTh>
                                            <th className="px-3 py-2.5 text-left">이름</th>
                                            <SortTh k="minutes" right>공부 시간</SortTh>
                                            <SortTh k="days" right>이용일</SortTh>
                                            <SortTh k="avg" right>하루 평균</SortTh>
                                            <SortTh k="late" right>지각</SortTh>
                                            <SortTh k="early" right>조퇴</SortTh>
                                            <SortTh k="invalid" right>무효</SortTh>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {students.map((s) => (
                                            <tr key={s.id} className="border-t border-gray-50 hover:bg-gray-50/60">
                                                <td className="px-3 py-2 font-black text-ios-indigo tabular-nums">{s.rank}</td>
                                                <td className="px-3 py-2 text-ios-gray tabular-nums">{s.code}</td>
                                                <td className="px-3 py-2 font-black text-ios-ink">{s.name}</td>
                                                <td className="px-3 py-2 text-right tabular-nums">{hoursText(s.minutes)}</td>
                                                <td className="px-3 py-2 text-right tabular-nums">{s.dayCount}일</td>
                                                <td className="px-3 py-2 text-right tabular-nums text-ios-gray">{hoursText(s.avgPerDay)}</td>
                                                <td className="px-3 py-2 text-right tabular-nums">{s.late || ''}</td>
                                                <td className="px-3 py-2 text-right tabular-nums">{s.early || ''}</td>
                                                <td className={`px-3 py-2 text-right tabular-nums ${s.invalid ? 'text-red-600' : ''}`}>{s.invalid || ''}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <p className="text-11 font-bold text-ios-gray">공부 시간은 유효한 출결만, 세션 시간 안에서 쉬는 시간을 빼고 계산합니다. 제목을 누르면 정렬됩니다.</p>
                        </section>
                    </>
                )}
            </div>
        </div>
    );
}
