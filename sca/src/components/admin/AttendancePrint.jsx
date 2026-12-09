import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, RefreshCw, FileText, ListChecks } from 'lucide-react';
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth } from 'date-fns';
import { ko } from 'date-fns/locale';
import { supabase } from '../../lib/supabase';
import { fetchSchoolInfoRow, getCachedBranding } from '../../lib/branding';
import { signedAtLabel } from '../../lib/dutySignTime';

// ────────────────────────────────────────────────────────────────
// 출석부 출력 (QR 입·퇴실 기록 기준)
//  ① 날짜별 출석부: 그날 세션 묶음마다 학생·좌석·입실·퇴실·판정·공부 시간 + 감독 교사 서명
//  ② 기간 요약표: 학생별 이용일·공부 시간·지각·조퇴·무효 (학년별 쪽 나눔)
//  · 지난 날짜는 확정 기록, 오늘은 실시간 계산
//  · 화면에서 미리 보고 [인쇄] → 인쇄용 내용만 따로 출력 (A4 세로)
// ────────────────────────────────────────────────────────────────
const todayStr = () => format(new Date(), 'yyyy-MM-dd');
const hm = (iso) => (iso ? format(new Date(iso), 'HH:mm') : '');
const minText = (m) => {
    const v = Math.round(Number(m) || 0);
    if (v <= 0) return '-';
    const h = Math.floor(v / 60);
    return h ? `${h}시간${v % 60 ? ` ${v % 60}분` : ''}` : `${v}분`;
};
const judge = (r) => {
    if (!r.last_check_out && !r.invalid_reason) return '재실 중';
    if (!r.is_valid) return r.invalid_reason === 'out_of_window' ? '무효(시간 밖)' : '무효(퇴실 누락)';
    const marks = [r.is_late && '지각', r.is_early_leave && '조퇴'].filter(Boolean);
    return marks.length ? `출석·${marks.join('·')}` : '출석';
};
const sortByCode = (a, b) => String(a.student_code || '').localeCompare(String(b.student_code || ''), 'ko', { numeric: true });
const schoolYearOf = (d = new Date()) => (d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1);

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

// 인쇄용 스타일: 인쇄할 때는 앱 화면(#root)을 숨기고 인쇄 영역만 보여 줌
const PRINT_CSS = `
.sca-print-portal { display: none; }
@media print {
  @page { size: A4 portrait; margin: 12mm 10mm; }
  body > #root { display: none !important; }
  .sca-print-portal { display: block !important; font-family: 'Pretendard', -apple-system, sans-serif; color: #000; }
  .sca-print-page { page-break-after: always; break-after: page; }
  .sca-print-page:last-child { page-break-after: auto; break-after: auto; }
  .sca-print-portal table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  .sca-print-portal th, .sca-print-portal td { border: 1px solid #000; padding: 3px 4px; text-align: center; }
  .sca-print-portal th { background: #eee !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sca-print-portal tr { page-break-inside: avoid; }
}
`;

function SheetHeader({ title, right, sub }) {
    return (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderBottom: '2px solid #000', paddingBottom: 4, marginBottom: 8 }}>
            <div>
                <div style={{ fontSize: '18pt', fontWeight: 900, letterSpacing: '0.2em' }}>{title}</div>
                {sub && <div style={{ fontSize: '9pt', marginTop: 2 }}>{sub}</div>}
            </div>
            <div style={{ fontSize: '9pt', textAlign: 'right' }}>{right}</div>
        </div>
    );
}

export default function AttendancePrint() {
    const [mode, setMode] = useState('daily');          // daily / summary
    const [zones, setZones] = useState([]);
    const [zoneId, setZoneId] = useState(null);
    const [schoolName, setSchoolName] = useState('');
    const [date, setDate] = useState(todayStr());
    const [grade, setGrade] = useState('all');
    const [showSeat, setShowSeat] = useState(true);
    const [preset, setPreset] = useState('month');
    const [custom, setCustom] = useState({ from: format(startOfMonth(new Date()), 'yyyy-MM-dd'), to: todayStr() });
    const [periods, setPeriods] = useState([]);
    const [rows, setRows] = useState([]);
    const [seats, setSeats] = useState({});             // student_id → 좌석
    const [supervisors, setSupervisors] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const cafeName = getCachedBranding().cafeName;

    useEffect(() => {
        supabase.from('zones').select('id, name').eq('is_active', true).order('created_at', { ascending: true })
            .then(({ data }) => {
                setZones(data || []);
                const saved = Number(sessionStorage.getItem('scaSelectedZoneId'));
                setZoneId((data || []).some((z) => z.id === saved) ? saved : data?.[0]?.id ?? null);
            });
        fetchSchoolInfoRow().then(({ data }) => setSchoolName(data?.value?.name || data?.value?.name_en || '')).catch(() => {});
        supabase.from('operation_quarters').select('quarter, start_date, end_date, semester').eq('academic_year', schoolYearOf())
            .then(({ data }) => setPeriods(data || []));
        supabase.rpc('refresh_attendance');   // 밀린 날짜 자동 확정
    }, []);

    // 요약표 기간
    const range = useMemo(() => {
        const now = new Date();
        if (preset === 'week') return { from: format(startOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'), to: format(endOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd') };
        if (preset === 'month') return { from: format(startOfMonth(now), 'yyyy-MM-dd'), to: format(endOfMonth(now), 'yyyy-MM-dd') };
        if (preset === 'semester') {
            const semOf = (p) => p.semester ?? (p.quarter <= 2 ? 1 : 2);
            const t = todayStr();
            const cur = periods.find((p) => p.start_date && p.end_date && p.start_date <= t && p.end_date >= t)
                || [...periods].filter((p) => p.start_date && p.start_date <= t).sort((a, b) => b.start_date.localeCompare(a.start_date))[0];
            if (cur) {
                const ps = periods.filter((p) => p.start_date && semOf(p) === semOf(cur));
                return { from: ps.map((p) => p.start_date).sort()[0], to: ps.map((p) => p.end_date).sort().slice(-1)[0], label: `${semOf(cur)}학기` };
            }
        }
        return { from: custom.from, to: custom.to };
    }, [preset, periods, custom]);

    const load = useCallback(async () => {
        if (!zoneId) return;
        setLoading(true);
        setError('');
        try {
            const t = todayStr();
            const from = mode === 'daily' ? date : range.from;
            const to = mode === 'daily' ? date : range.to;
            if (!from || !to || from > to) { setRows([]); return; }
            const past = from < t ? await fetchAll(() => supabase.from('attendance_daily').select('*')
                .eq('zone_id', zoneId).gte('report_date', from).lte('report_date', to < t ? to : t).lt('report_date', t)) : [];
            let live = [];
            if (t >= from && t <= to) {
                const { data, error: e } = await supabase.rpc('attendance_report', { p_from: t, p_to: t, p_zone_id: zoneId });
                if (e) throw e;
                live = mode === 'daily' ? (data || []) : (data || []).filter((r) => r.last_check_out);   // 요약표: 퇴실한 학생만
            }
            setRows([...past, ...live]);

            if (mode === 'daily') {
                // 좌석 (그날 처음 앉은 좌석)
                const vis = await fetchAll(() => supabase.from('visits')
                    .select('student_id, check_in_at, seat:seats(display_number, seat_number)')
                    .eq('zone_id', zoneId).neq('status', 'void')
                    .gte('check_in_at', `${date}T00:00:00+09:00`).lte('check_in_at', `${date}T23:59:59+09:00`)
                    .order('check_in_at', { ascending: true }));
                const m = {};
                vis.forEach((v) => {
                    const label = v.seat?.display_number || v.seat?.seat_number || '';
                    if (!label) return;
                    m[v.student_id] = m[v.student_id] ? (m[v.student_id].includes(label) ? m[v.student_id] : `${m[v.student_id]}→${label}`) : label;
                });
                setSeats(m);
                const { data: sup } = await supabase.from('supervision_assignments').select('*').eq('date', date).eq('zone_id', zoneId).order('slot_start', { nullsFirst: true });
                setSupervisors(sup || []);
            }
        } catch (e) {
            setError(e.message || String(e));
        } finally {
            setLoading(false);
        }
    }, [zoneId, mode, date, range]);

    useEffect(() => { load(); }, [load]);

    const filtered = useMemo(() => (grade === 'all' ? rows : rows.filter((r) => String(r.grade) === grade)), [rows, grade]);

    // ① 날짜별: 묶음별로 나눔
    const groups = useMemo(() => {
        const by = {};
        filtered.forEach((r) => {
            const k = r.group_key || r.group_name;
            (by[k] = by[k] || { key: k, name: r.group_name, start: r.core_start || r.group_start, end: r.core_end || r.group_end, rows: [] }).rows.push(r);
        });
        return Object.values(by).sort((a, b) => String(a.start).localeCompare(String(b.start)))
            .map((g) => ({ ...g, rows: [...g.rows].sort(sortByCode) }));
    }, [filtered]);

    // ② 요약: 학생별 → 학년별
    const summary = useMemo(() => {
        const by = {};
        filtered.forEach((r) => {
            const s = (by[r.student_id] = by[r.student_id] || {
                id: r.student_id, name: r.student_name, code: r.student_code, grade: r.grade, cls: r.class_number, no: r.student_number,
                days: new Set(), minutes: 0, late: 0, early: 0, invalid: 0, valid: 0,
            });
            if (r.is_valid) { s.valid += 1; s.days.add(r.report_date); s.minutes += Number(r.study_minutes || 0); } else s.invalid += 1;
            if (r.is_late) s.late += 1;
            if (r.is_early_leave) s.early += 1;
        });
        const list = Object.values(by).map((s) => ({ ...s, student_code: s.code, dayCount: s.days.size })).sort(sortByCode);
        const grades = [...new Set(list.map((s) => s.grade || 0))].sort();
        return grades.map((g) => ({ grade: g, students: list.filter((s) => (s.grade || 0) === g) }));
    }, [filtered]);

    const zoneName = zones.find((z) => z.id === zoneId)?.name || '';
    const dateLabel = date ? format(new Date(`${date}T00:00:00`), 'yyyy년 M월 d일 (EEE)', { locale: ko }) : '';
    const gradeLabel = grade === 'all' ? '전체 학년' : `${grade}학년`;

    // ── 출석부 본문 (화면 미리 보기와 인쇄에서 같이 사용) ──
    const DailySheet = () => (
        <div className="sca-print-page">
            <SheetHeader title="출 석 부" sub={`${schoolName} ${cafeName} · ${zoneName} · ${gradeLabel}`} right={<><b>{dateLabel}</b><br />출력 {format(new Date(), 'yyyy-MM-dd HH:mm')}</>} />
            {groups.length === 0 ? (
                <p style={{ fontSize: '10pt', padding: '20px 0' }}>이 날 출결 기록이 없습니다.</p>
            ) : groups.map((g) => (
                <div key={g.key} style={{ marginBottom: 12 }}>
                    <div style={{ fontSize: '10.5pt', fontWeight: 800, margin: '6px 0 4px' }}>
                        ■ {g.name} ({hm(g.start)}~{hm(g.end)}) · {g.rows.length}명
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th style={{ width: '6%' }}>번호</th>
                                <th style={{ width: '10%' }}>학번</th>
                                <th style={{ width: '13%' }}>이름</th>
                                {showSeat && <th style={{ width: '9%' }}>좌석</th>}
                                <th style={{ width: '9%' }}>입실</th>
                                <th style={{ width: '9%' }}>퇴실</th>
                                <th>판정</th>
                                <th style={{ width: '13%' }}>공부 시간</th>
                                <th style={{ width: '7%' }}>비고</th>
                            </tr>
                        </thead>
                        <tbody>
                            {g.rows.map((r, i) => (
                                <tr key={r.student_id}>
                                    <td>{i + 1}</td>
                                    <td>{r.student_code}</td>
                                    <td style={{ fontWeight: 700 }}>{r.student_name}</td>
                                    {showSeat && <td>{seats[r.student_id] || ''}</td>}
                                    <td>{hm(r.first_check_in)}</td>
                                    <td>{r.last_check_out ? hm(r.last_check_out) : ''}</td>
                                    <td style={{ fontWeight: r.is_valid ? 400 : 800 }}>{judge(r)}{r.visit_count > 1 ? ` (외출 ${r.visit_count - 1})` : ''}</td>
                                    <td>{r.last_check_out && r.is_valid ? minText(r.study_minutes) : ''}</td>
                                    <td>{r.has_manual ? '수동' : ''}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ))}
            {/* 감독 교사 확인 */}
            <table style={{ marginTop: 14 }}>
                <tbody>
                    <tr>
                        <th style={{ width: '16%' }}>감독 교사</th>
                        {(supervisors.length ? supervisors : [{}, {}]).map((s, i) => (
                            <td key={i} style={{ height: 46 }}>
                                {s.group_name && <div style={{ fontSize: '8pt' }}>{s.group_name}{s.slot_start ? ` ${hm(s.slot_start)}~${hm(s.slot_end)}` : ''}</div>}
                                <div style={{ fontSize: '9.5pt', fontWeight: 700 }}>
                                    {(s.signature_url && s.signer_name) || s.supervisor_name ? `${(s.signature_url && s.signer_name) || s.supervisor_name} 선생님` : ''}
                                    {s.signature_url && s.signer_name && s.supervisor_name && s.signer_name !== s.supervisor_name && <span style={{ fontSize: '7.5pt', fontWeight: 400 }}> (배정: {s.supervisor_name})</span>}
                                </div>
                                {s.signature_url && <img src={s.signature_url} alt="서명" style={{ maxHeight: 30, margin: '2px auto 0' }} />}
                                {s.signature_url && signedAtLabel(s.date, s.signed_at) && <div style={{ fontSize: '7.5pt' }}>{signedAtLabel(s.date, s.signed_at).text}</div>}
                                {!s.signature_url && <div style={{ fontSize: '8pt', color: '#666' }}>(서명)</div>}
                            </td>
                        ))}
                    </tr>
                </tbody>
            </table>
            <p style={{ fontSize: '8pt', marginTop: 6 }}>
                ※ 출석: 입·퇴실 QR을 모두 시간 안에 찍음 / 지각·조퇴: 세션 묶음 시작 뒤 입실·끝나기 전 퇴실 / 무효: 퇴실 누락 또는 허용 시간 밖 입·퇴실 / 수동: 교사가 처리한 기록
                {date >= todayStr() ? ' / 오늘 기록은 출력 시각 기준이며 확정 전입니다.' : ''}
            </p>
        </div>
    );

    const SummarySheet = () => (
        <>
            {summary.length === 0 && (
                <div className="sca-print-page">
                    <SheetHeader title="출결 요약표" sub={`${schoolName} ${cafeName} · ${zoneName}`} right={`${range.from} ~ ${range.to}`} />
                    <p style={{ fontSize: '10pt', padding: '20px 0' }}>이 기간에 출결 기록이 없습니다.</p>
                </div>
            )}
            {summary.map((sec) => (
                <div key={sec.grade} className="sca-print-page">
                    <SheetHeader title="출결 요약표"
                        sub={`${schoolName} ${cafeName} · ${zoneName} · ${sec.grade ? `${sec.grade}학년` : '학년 미상'} ${sec.students.length}명`}
                        right={<><b>{range.from} ~ {range.to}</b>{range.label ? ` (${range.label})` : ''}<br />출력 {format(new Date(), 'yyyy-MM-dd HH:mm')}</>} />
                    <table>
                        <thead>
                            <tr>
                                <th style={{ width: '6%' }}>번호</th>
                                <th style={{ width: '10%' }}>학번</th>
                                <th style={{ width: '13%' }}>이름</th>
                                <th>이용일</th>
                                <th>공부 시간</th>
                                <th>하루 평균</th>
                                <th>지각</th>
                                <th>조퇴</th>
                                <th>무효</th>
                                <th style={{ width: '14%' }}>확인</th>
                            </tr>
                        </thead>
                        <tbody>
                            {sec.students.map((s, i) => (
                                <tr key={s.id}>
                                    <td>{i + 1}</td>
                                    <td>{s.code}</td>
                                    <td style={{ fontWeight: 700 }}>{s.name}</td>
                                    <td>{s.dayCount}일</td>
                                    <td>{minText(s.minutes)}</td>
                                    <td>{s.dayCount ? minText(s.minutes / s.dayCount) : '-'}</td>
                                    <td>{s.late || ''}</td>
                                    <td>{s.early || ''}</td>
                                    <td>{s.invalid || ''}</td>
                                    <td />
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <p style={{ fontSize: '8pt', marginTop: 6 }}>
                        ※ 이용일·공부 시간은 유효한 출결만 셉니다. 공부 시간은 세션 시간 안에서만, 쉬는 시간을 빼고 계산합니다. 지난 날짜는 확정 기록, 오늘은 퇴실한 학생만 포함합니다.
                    </p>
                </div>
            ))}
        </>
    );

    const presets = [{ id: 'week', label: '이번 주' }, { id: 'month', label: '이번 달' }, { id: 'semester', label: '이번 학기' }, { id: 'custom', label: '기간 직접' }];
    const nothing = mode === 'daily' ? groups.length === 0 : summary.length === 0;

    return (
        <div className="bg-white rounded-t-[6px] h-full overflow-y-auto animate-spring-up">
            <style>{PRINT_CSS}</style>
            <div className="p-6 md:p-8 space-y-5 max-w-5xl mx-auto">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-black text-[#1C1C1E] tracking-tight">출석부 출력</h2>
                        <p className="text-sm font-bold text-ios-gray">QR 입·퇴실 기록으로 출석부와 요약표를 출력합니다. 아래 미리 보기를 확인한 뒤 인쇄하세요.</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button onClick={load} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" title="새로고침">
                            <RefreshCw className={`w-4 h-4 text-ios-gray ${loading ? 'animate-spin' : ''}`} />
                        </button>
                        <button onClick={() => window.print()} disabled={loading || nothing}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-black text-white bg-[#1C1C1E] disabled:opacity-40">
                            <Printer className="w-4 h-4" /> 인쇄
                        </button>
                    </div>
                </div>

                {/* 종류 */}
                <div className="grid grid-cols-2 gap-2">
                    {[
                        { id: 'daily', icon: ListChecks, t: '날짜별 출석부', d: '그날 세션 묶음별 학생·좌석·입퇴실·판정 + 감독 서명' },
                        { id: 'summary', icon: FileText, t: '기간 요약표', d: '학생별 이용일·공부 시간·지각·조퇴·무효 (학년별 쪽)' },
                    ].map((m) => (
                        <button key={m.id} onClick={() => setMode(m.id)}
                            className={`text-left rounded-2xl border-2 p-4 ${mode === m.id ? 'border-ios-indigo bg-ios-indigo/5' : 'border-gray-100 hover:border-gray-200'}`}>
                            <p className="flex items-center gap-1.5 text-sm font-black text-[#1C1C1E]"><m.icon className="w-4 h-4 text-ios-indigo" /> {m.t}</p>
                            <p className="text-xs font-bold text-ios-gray mt-1">{m.d}</p>
                        </button>
                    ))}
                </div>

                {/* 조건 */}
                <div className="flex flex-wrap items-center gap-2 bg-gray-50 rounded-2xl p-3">
                    {zones.length > 1 && (
                        <select value={zoneId ?? ''} onChange={(e) => setZoneId(Number(e.target.value))} className="text-xs font-black border border-gray-200 rounded-lg px-2.5 py-2 bg-white">
                            {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                        </select>
                    )}
                    {mode === 'daily' ? (
                        <>
                            <input type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} className="text-xs font-bold border border-gray-200 rounded-lg px-2.5 py-1.5 bg-white" />
                            <label className="flex items-center gap-1.5 text-xs font-bold text-ios-gray">
                                <input type="checkbox" checked={showSeat} onChange={(e) => setShowSeat(e.target.checked)} /> 좌석 번호 표시
                            </label>
                        </>
                    ) : (
                        <>
                            <div className="flex gap-1 bg-white border border-gray-200 rounded-lg p-0.5">
                                {presets.map((p) => (
                                    <button key={p.id} onClick={() => setPreset(p.id)}
                                        className={`px-2.5 py-1.5 rounded-md text-xs font-black ${preset === p.id ? 'bg-[#1C1C1E] text-white' : 'text-ios-gray'}`}>{p.label}</button>
                                ))}
                            </div>
                            {preset === 'custom' && (
                                <span className="flex items-center gap-1">
                                    <input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="text-xs font-bold border border-gray-200 rounded-lg px-2 py-1.5" />
                                    <span className="text-xs text-ios-gray">~</span>
                                    <input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="text-xs font-bold border border-gray-200 rounded-lg px-2 py-1.5" />
                                </span>
                            )}
                            <span className="text-xs font-bold text-ios-gray">{range.from} ~ {range.to}</span>
                        </>
                    )}
                    <select value={grade} onChange={(e) => setGrade(e.target.value)} className="text-xs font-black border border-gray-200 rounded-lg px-2.5 py-2 bg-white ml-auto">
                        <option value="all">전체 학년</option>
                        <option value="1">1학년</option><option value="2">2학년</option><option value="3">3학년</option>
                    </select>
                </div>

                {error && <p className="text-sm font-bold text-red-600 bg-red-50 rounded-xl p-3">불러오지 못했습니다: {error}</p>}

                {/* 미리 보기 (A4 비슷한 종이 모양) */}
                <div className="bg-gray-100 rounded-2xl p-4 overflow-x-auto">
                    <div className="sca-preview bg-white shadow-md mx-auto p-8 text-black" style={{ width: 794, minHeight: 400 }}>
                        <style>{`.sca-preview table{width:100%;border-collapse:collapse;font-size:12px}.sca-preview th,.sca-preview td{border:1px solid #000;padding:3px 4px;text-align:center}.sca-preview th{background:#eee}.sca-preview .sca-print-page{margin-bottom:28px;padding-bottom:28px;border-bottom:2px dashed #ccc}.sca-preview .sca-print-page:last-child{border-bottom:none;margin-bottom:0;padding-bottom:0}`}</style>
                        {loading ? <p className="text-sm text-gray-400">불러오는 중...</p> : mode === 'daily' ? <DailySheet /> : <SummarySheet />}
                    </div>
                    <p className="text-[11px] font-bold text-ios-gray text-center mt-2">점선은 인쇄할 때 쪽이 나뉘는 곳입니다. 인쇄 창에서 '배경 그래픽'을 켜면 표 머리글 음영이 나옵니다.</p>
                </div>
            </div>

            {/* 인쇄 전용 (화면에는 안 보임) */}
            {createPortal(
                <div className="sca-print-portal">{mode === 'daily' ? <DailySheet /> : <SummarySheet />}</div>,
                document.body
            )}
        </div>
    );
}
