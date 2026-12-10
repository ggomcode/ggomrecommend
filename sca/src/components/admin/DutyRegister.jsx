import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, RefreshCw, FileSignature, BarChart3 } from 'lucide-react';
import { format, startOfMonth, endOfMonth, subMonths } from 'date-fns';
import { ko } from 'date-fns/locale';
import { supabase } from '../../lib/supabase';
import { fetchSchoolInfoRow, getCachedBranding } from '../../lib/branding';
import { signedAtLabel } from '../../lib/dutySignTime';
import { waitForPrintImages } from '../../lib/printUtils';
import { A4_PRINT_CSS, A4_PREVIEW_CSS } from '../../lib/printStyles';

// ────────────────────────────────────────────────────────────────
// 감독 서명부 (기간별 인쇄 + 교사별 통계)
//  · 감독 칸마다 배정 교사 / 실제 서명 교사 / 서명 / 서명 일시
//  · 서명 일시: 감독한 날 서명하면 날짜만, 그 뒤에 서명하면(사후 서명) 날짜와 시각까지
//  · 통계: 배정, 실제 감독(서명), 대신 감독, 넘김, 미서명, 사후 서명 (감독 횟수는 실제 서명자 기준)
// ────────────────────────────────────────────────────────────────
const todayStr = () => format(new Date(), 'yyyy-MM-dd');
const schoolYearOf = (d = new Date()) => (d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const hm = (iso) => (iso ? format(new Date(iso), 'HH:mm') : '');
const semOf = (p) => p.semester ?? (p.quarter <= 2 ? 1 : 2);
const dayLabel = (ymd) => format(new Date(`${ymd}T00:00:00`), 'M/d (EEE)', { locale: ko });

// 인쇄: A4 세로, 여백 상하좌우 20mm, 표 칸 폭 고정 (lib/printStyles.js)
const PRINT_CSS = A4_PRINT_CSS;

function SheetHeader({ title, sub, right }) {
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

export default function DutyRegister() {
    const [zones, setZones] = useState([]);
    const [zoneId, setZoneId] = useState('all');
    const [periods, setPeriods] = useState([]);
    const [preset, setPreset] = useState('month');
    const [custom, setCustom] = useState({ from: format(startOfMonth(new Date()), 'yyyy-MM-dd'), to: todayStr() });
    const [rows, setRows] = useState([]);
    const [roster, setRoster] = useState([]);
    const [schoolName, setSchoolName] = useState('');
    const [view, setView] = useState('register');            // 화면 미리 보기: register / stats
    const [printWhat, setPrintWhat] = useState({ register: true, stats: true });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const cafeName = getCachedBranding().cafeName;

    useEffect(() => {
        supabase.from('zones').select('id, name').eq('is_active', true).order('created_at').then(({ data }) => setZones(data || []));
        supabase.from('operation_quarters').select('quarter, start_date, end_date, semester').eq('academic_year', schoolYearOf()).then(({ data }) => setPeriods(data || []));
        fetchSchoolInfoRow().then(({ data }) => setSchoolName(data?.value?.name || data?.value?.name_en || '')).catch(() => {});
    }, []);

    const range = useMemo(() => {
        const now = new Date();
        if (preset === 'month') return { from: format(startOfMonth(now), 'yyyy-MM-dd'), to: format(endOfMonth(now), 'yyyy-MM-dd'), label: format(now, 'yyyy년 M월') };
        if (preset === 'prev') { const p = subMonths(now, 1); return { from: format(startOfMonth(p), 'yyyy-MM-dd'), to: format(endOfMonth(p), 'yyyy-MM-dd'), label: format(p, 'yyyy년 M월') }; }
        if (preset === 'sem1' || preset === 'sem2') {
            const ps = periods.filter((p) => p.start_date && p.end_date && semOf(p) === (preset === 'sem1' ? 1 : 2));
            if (ps.length) return { from: ps.map((p) => p.start_date).sort()[0], to: ps.map((p) => p.end_date).sort().slice(-1)[0], label: `${schoolYearOf()}학년도 ${preset === 'sem1' ? 1 : 2}학기` };
        }
        if (preset === 'year') {
            const y = schoolYearOf();
            return { from: `${y}-03-01`, to: `${y + 1}-02-${new Date(y + 1, 2, 0).getDate()}`, label: `${y}학년도` };
        }
        return { from: custom.from, to: custom.to, label: '' };
    }, [preset, periods, custom]);

    const load = useCallback(async () => {
        if (!range.from || !range.to || range.from > range.to) { setRows([]); return; }
        setLoading(true);
        setError('');
        try {
            let q = supabase.from('supervision_assignments')
                .select('id, date, zone_id, group_key, group_name, slot_start, slot_end, supervisor_name, duty_teacher_id, signer_name, signer_teacher_id, signed_at, signature_url, source, no_duty, no_duty_reason')
                .gte('date', range.from).lte('date', range.to)
                .order('date').order('slot_start', { nullsFirst: true });
            if (zoneId !== 'all') q = q.eq('zone_id', Number(zoneId));
            const [a, t, sl] = await Promise.all([
                q,
                supabase.from('duty_teachers').select('id, name, department, seq, opt_out').eq('academic_year', schoolYearOf(new Date(`${range.from}T00:00:00`))),
                supabase.rpc('duty_slots', { p_from: range.from, p_to: range.to }),
            ]);
            if (a.error) throw a.error;
            // 배정한 뒤 특별 세션이 이어 붙어 감독 시간이 늘었으면 지금 감독 칸 시간으로 표시 (★)
            const slotBy = new Map((sl.data || []).map((x) => [`${x.slot_date}|${x.zone_id}|${x.group_key}`, x]));
            setRows((a.data || []).map((r) => {
                const x = slotBy.get(`${r.date}|${r.zone_id}|${r.group_key}`);
                return x ? { ...r, slot_start: x.core_start, slot_end: x.core_end, is_extended: x.is_extended } : r;
            }));
            setRoster(t.data || []);
        } catch (e) {
            setError(e.message || String(e));
        } finally {
            setLoading(false);
        }
    }, [range, zoneId]);
    useEffect(() => { load(); }, [load]);

    const zoneName = (id) => zones.find((z) => z.id === id)?.name || '';
    const today = todayStr();

    // 칸 하나하나 정리
    const items = useMemo(() => rows.map((r) => {
        const signed = !!r.signature_url;
        const signer = signed ? (r.signer_name || r.supervisor_name || '') : '';
        const label = signed ? signedAtLabel(r.date, r.signed_at) : null;
        const swapped = signed && r.supervisor_name && signer && signer !== r.supervisor_name;
        const noDuty = !!r.no_duty && !signed;   // 감독 없이 운영하기로 한 칸
        const notes = [];
        if (noDuty) notes.push(`감독 없음${r.no_duty_reason ? `(${r.no_duty_reason})` : ''}`);
        if (swapped) notes.push('교대');
        if (label?.late) notes.push('사후 서명');
        if (!signed && !noDuty && r.date < today) notes.push('미서명');
        return { ...r, signed, signer, label, swapped, notes, noDuty };
    }), [rows, today]);

    // 교사별 통계 (감독 횟수 = 실제 서명자 기준)
    const stats = useMemo(() => {
        const byName = new Map();
        roster.forEach((t) => { if (!byName.has(t.name)) byName.set(t.name, []); byName.get(t.name).push(t); });
        const m = new Map();
        const keyOf = (id, name) => {
            if (id && roster.some((t) => t.id === id)) return id;
            const same = byName.get(name);
            if (same?.length === 1) return same[0].id;
            return name ? `n:${name}` : null;
        };
        const get = (k, name) => {
            if (!m.has(k)) {
                const t = roster.find((x) => x.id === k);
                m.set(k, { key: k, name: t?.name || name, department: t?.department || '', inRoster: !!t, seq: t?.seq ?? 9999,
                    assigned: 0, done: 0, cover: 0, handed: 0, missing: 0, late: 0 });
            }
            return m.get(k);
        };
        roster.filter((t) => !t.opt_out).forEach((t) => get(t.id, t.name));
        items.forEach((r) => {
            const A = r.supervisor_name ? keyOf(r.duty_teacher_id, r.supervisor_name) : null;
            if (A && r.source !== 'kiosk' && r.source !== 'mobile') get(A, r.supervisor_name).assigned += 1;
            if (r.signed) {
                const S = keyOf(r.signer_teacher_id, r.signer);
                if (!S) return;
                const s = get(S, r.signer);
                s.done += 1;
                if (r.label?.late) s.late += 1;
                if (A && S !== A && r.source !== 'kiosk' && r.source !== 'mobile') { s.cover += 1; get(A, r.supervisor_name).handed += 1; }
            } else if (A && !r.noDuty && r.date < today) {
                get(A, r.supervisor_name).missing += 1;
            }
        });
        return [...m.values()].sort((a, b) => (a.inRoster === b.inRoster ? 0 : a.inRoster ? -1 : 1)
            || a.department.localeCompare(b.department, 'ko') || a.name.localeCompare(b.name, 'ko'));
    }, [items, roster, today]);

    const totals = useMemo(() => ({
        slots: items.filter((r) => !r.noDuty).length,
        signed: items.filter((r) => r.signed).length,
        late: items.filter((r) => r.label?.late).length,
        missing: items.filter((r) => !r.signed && !r.noDuty && r.date < today).length,
        swapped: items.filter((r) => r.swapped).length,
    }), [items, today]);

    const zoneLabel = zoneId === 'all' ? '전체 장소' : zoneName(Number(zoneId));
    const rangeText = <><b>{range.from} ~ {range.to}</b>{range.label ? ` (${range.label})` : ''}<br />출력 {format(new Date(), 'yyyy-MM-dd HH:mm')}</>;

    const RegisterSheet = () => (
        <div className="sca-print-page">
            <SheetHeader title="감 독 서 명 부" sub={`${schoolName} ${cafeName} · ${zoneLabel} · 감독 ${totals.slots}칸 / 서명 ${totals.signed}칸`} right={rangeText} />
            {items.length === 0 ? <p style={{ fontSize: '10pt', padding: '20px 0' }}>이 기간에 감독 기록이 없습니다.</p> : (
                <table>
                    <thead>
                        <tr>
                            {/* 칸 폭 합 100% (장소 칸이 없으면 감독 시간·서명 칸이 넓어짐) */}
                            <th style={{ width: '6%' }}>번호</th>
                            <th style={{ width: '12%' }}>날짜</th>
                            {zoneId === 'all' && <th style={{ width: '9%' }}>장소</th>}
                            <th style={{ width: zoneId === 'all' ? '17%' : '21%' }}>감독 시간</th>
                            <th style={{ width: '10%' }}>배정 교사</th>
                            <th style={{ width: '10%' }}>감독 교사</th>
                            <th style={{ width: zoneId === 'all' ? '15%' : '20%' }}>서명</th>
                            <th style={{ width: '13%' }}>서명 일시</th>
                            <th style={{ width: '8%' }}>비고</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((r, i) => (
                            <tr key={r.id}>
                                <td>{i + 1}</td>
                                <td>{dayLabel(r.date)}</td>
                                {zoneId === 'all' && <td>{zoneName(r.zone_id)}</td>}
                                <td>{r.group_name || ''}{r.slot_start ? ` ${hm(r.slot_start)}~${hm(r.slot_end)}` : ''}{r.is_extended ? ' ★연장' : ''}</td>
                                <td>{r.supervisor_name || ''}</td>
                                <td style={{ fontWeight: 700 }}>{r.signer}</td>
                                <td style={{ height: 30 }}>{r.signature_url && <img src={r.signature_url} alt="서명" style={{ height: 26, maxWidth: '100%', margin: '0 auto' }} />}</td>
                                <td style={{ fontSize: '8.5pt' }}>{r.label?.text || (r.signed ? '(기록 없음)' : '')}</td>
                                <td style={{ fontSize: '8.5pt', fontWeight: r.notes.includes('미서명') ? 800 : 400 }}>{r.notes.join('·')}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <p style={{ fontSize: '8pt', marginTop: 6 }}>
                ※ 서명 일시: 감독한 날 서명하면 날짜만, 다음 날 이후에 서명(사후 서명)하면 날짜와 시각을 적습니다. / 교대: 배정 교사와 실제 서명한 교사가 다름 / 미서명: 지난 날짜인데 서명이 없음 / 감독 없음: 감독 없이 운영하기로 한 시간 (감독 칸 수에서 뺌)
            </p>
        </div>
    );

    const StatsSheet = () => (
        <div className="sca-print-page">
            <SheetHeader title="감독 통계" sub={`${schoolName} ${cafeName} · ${zoneLabel} · 서명 ${totals.signed}/${totals.slots}칸 · 사후 서명 ${totals.late} · 미서명 ${totals.missing} · 교대 ${totals.swapped}`} right={rangeText} />
            {stats.length === 0 ? <p style={{ fontSize: '10pt', padding: '20px 0' }}>통계를 낼 기록이 없습니다.</p> : (
                <table>
                    <thead>
                        <tr>
                            <th style={{ width: '6%' }}>번호</th>
                            <th style={{ width: '16%' }}>부서</th>
                            <th style={{ width: '18%' }}>이름</th>
                            <th style={{ width: '10%' }}>배정</th>
                            <th style={{ width: '10%' }}>실제 감독<br />(서명)</th>
                            <th style={{ width: '10%' }}>대신 감독</th>
                            <th style={{ width: '10%' }}>넘김</th>
                            <th style={{ width: '10%' }}>미서명</th>
                            <th style={{ width: '10%' }}>사후 서명</th>
                        </tr>
                    </thead>
                    <tbody>
                        {stats.map((s, i) => (
                            <tr key={s.key}>
                                <td>{i + 1}</td>
                                <td>{s.department}</td>
                                <td style={{ fontWeight: 700 }}>{s.name}{!s.inRoster && <span style={{ fontSize: '7.5pt', fontWeight: 400 }}> (명단 외)</span>}</td>
                                <td>{s.assigned || ''}</td>
                                <td style={{ fontWeight: 800 }}>{s.done || ''}</td>
                                <td>{s.cover || ''}</td>
                                <td>{s.handed || ''}</td>
                                <td style={{ fontWeight: s.missing ? 800 : 400 }}>{s.missing || ''}</td>
                                <td>{s.late || ''}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <p style={{ fontSize: '8pt', marginTop: 6 }}>
                ※ 실제 감독은 실제로 서명한 교사 기준입니다. 대신 감독: 다른 교사에게 배정된 칸에 서명 / 넘김: 내 배정 칸을 다른 교사가 서명 / 사후 서명: 감독한 다음 날 이후에 서명 / 배정 없이 태블릿·휴대폰에서 바로 서명한 칸은 배정·교대에 넣지 않습니다.
            </p>
        </div>
    );

    const printNow = async () => {
        if (!printWhat.register && !printWhat.stats) return alert('인쇄할 것을 하나 이상 고르세요.');
        await waitForPrintImages('sca-duty-print', 15000);
        window.print();
    };

    const presets = [
        { id: 'month', label: '이번 달' }, { id: 'prev', label: '지난 달' },
        { id: 'sem1', label: '1학기' }, { id: 'sem2', label: '2학기' }, { id: 'year', label: '학년도' }, { id: 'custom', label: '기간 직접' },
    ];

    return (
        <div className="bg-white rounded-t-[6px] h-full overflow-y-auto animate-spring-up">
            <style>{PRINT_CSS}</style>
            <div className="p-6 md:p-8 space-y-5 max-w-5xl mx-auto">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-black text-[#1C1C1E] tracking-tight">감독 서명부</h2>
                        <p className="text-sm font-bold text-ios-gray">기간을 골라 감독 서명부와 교사별 감독 통계를 보고 인쇄합니다. 서명 일시는 당일 서명이면 날짜만, 사후 서명이면 날짜와 시각까지 나옵니다.</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button onClick={load} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" title="새로고침">
                            <RefreshCw className={`w-4 h-4 text-ios-gray ${loading ? 'animate-spin' : ''}`} />
                        </button>
                        <label className="flex items-center gap-1 text-xs font-bold text-ios-gray"><input type="checkbox" checked={printWhat.register} onChange={(e) => setPrintWhat((p) => ({ ...p, register: e.target.checked }))} /> 서명부</label>
                        <label className="flex items-center gap-1 text-xs font-bold text-ios-gray"><input type="checkbox" checked={printWhat.stats} onChange={(e) => setPrintWhat((p) => ({ ...p, stats: e.target.checked }))} /> 통계</label>
                        <button onClick={printNow} disabled={loading} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-black text-white bg-[#1C1C1E] disabled:opacity-40">
                            <Printer className="w-4 h-4" /> 인쇄
                        </button>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 bg-gray-50 rounded-2xl p-3">
                    <select value={zoneId} onChange={(e) => setZoneId(e.target.value)} className="text-xs font-black border border-gray-200 rounded-lg px-2.5 py-2 bg-white">
                        <option value="all">전체 장소</option>
                        {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                    </select>
                    <div className="flex flex-wrap gap-1 bg-white border border-gray-200 rounded-lg p-0.5">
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
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {[['감독 칸', totals.slots], ['서명', totals.signed], ['사후 서명', totals.late], ['미서명', totals.missing], ['교대', totals.swapped]].map(([k, v]) => (
                        <div key={k} className="rounded-2xl border border-gray-100 p-3">
                            <p className="text-[11px] font-black text-ios-gray">{k}</p>
                            <p className={`text-xl font-black ${k === '미서명' && v ? 'text-red-600' : 'text-[#1C1C1E]'}`}>{v}</p>
                        </div>
                    ))}
                </div>

                {error && <p className="text-sm font-bold text-red-600 bg-red-50 rounded-xl p-3">불러오지 못했습니다: {error}</p>}

                <div className="flex gap-1 bg-gray-100 rounded-xl p-1 w-fit">
                    {[{ id: 'register', icon: FileSignature, t: '서명부' }, { id: 'stats', icon: BarChart3, t: '교사별 통계' }].map((v) => (
                        <button key={v.id} onClick={() => setView(v.id)} className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-black ${view === v.id ? 'bg-white text-[#1C1C1E] shadow-sm' : 'text-ios-gray'}`}>
                            <v.icon className="w-4 h-4" /> {v.t}
                        </button>
                    ))}
                </div>

                <div className="bg-gray-100 rounded-2xl p-4 overflow-x-auto">
                    {/* 미리 보기: A4 폭(210mm)에 여백 20mm → 인쇄와 같은 본문 폭 170mm */}
                    <div className="sca-preview bg-white shadow-md mx-auto text-black" style={{ width: '210mm', padding: '20mm', boxSizing: 'border-box', minHeight: 400 }}>
                        <style>{A4_PREVIEW_CSS}</style>
                        {loading ? <p className="text-sm text-gray-400">불러오는 중...</p> : view === 'register' ? <RegisterSheet /> : <StatsSheet />}
                    </div>
                </div>
            </div>

            {createPortal(
                <div id="sca-duty-print" className="sca-print-portal">
                    {printWhat.register && <RegisterSheet />}
                    {printWhat.stats && <StatsSheet />}
                </div>,
                document.body
            )}
        </div>
    );
}
