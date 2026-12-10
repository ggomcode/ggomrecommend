import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, UserCog, ArrowRightLeft, PenLine, Link2, Eraser, AlertTriangle, History, X, CheckCircle2, Ban } from 'lucide-react';
import { format, startOfMonth, endOfMonth, addMonths, subMonths } from 'date-fns';
import { ko } from 'date-fns/locale';
import { supabase } from '../../lib/supabase';
import { teacherActiveOn, weekdayOf, DEFAULT_DUTY_SETTINGS } from '../../lib/dutyEngine';
import { signedAtLabel } from '../../lib/dutySignTime';
import KioskDutySign from '../../kiosk/KioskDutySign';

// ────────────────────────────────────────────────────────────────
// 감독표 (예전 '안전 관리/감독'을 새 감독 칸 구조로 바꿈)
//  · 달별로 감독 칸(날짜 × 장소 × 세션 묶음)마다 배정 교사·서명 상태
//  · 관리자: 칸별 바꾸기(경고 표시), 이어받기(남은 감독 한꺼번에 넘기기), 명단 외 서명자 연결, 서명 지우기 — 모두 사유 필수·기록
//  · 교사·관리자: [서명]으로 그 칸 서명 (휴대폰 서명과 같은 흐름, 지난 날짜 가능)
//  · 인쇄는 '감독 서명부' 메뉴에서
// ────────────────────────────────────────────────────────────────
const todayStr = () => format(new Date(), 'yyyy-MM-dd');
const schoolYearOf = (d) => (d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const hm = (iso) => (iso ? format(new Date(iso), 'HH:mm') : '');
const dayNum = (s) => Math.round(Date.parse(`${s}T00:00:00Z`) / 86400000);
const dateLabel = (s) => format(new Date(`${s}T00:00:00`), 'M/d (EEE)', { locale: ko });
const isSigned = (r) => !!(r?.signature_url || r?.signed_at);
const isNoDuty = (r) => !!r?.no_duty && !isSigned(r);   // 감독 없이 운영하기로 한 칸

async function fetchAll(build) {
    const out = [];
    for (let from = 0; from < 20000; from += 1000) {
        const { data, error } = await build().range(from, from + 999);
        if (error) throw error;
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
    }
    return out;
}

function Modal({ title, onClose, children, wide }) {
    return (
        <div className="fixed inset-0 z-[90] bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
            <div className={`bg-white rounded-3xl shadow-2xl w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[90vh] flex flex-col`} onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                    <h3 className="text-lg font-black text-[#1C1C1E]">{title}</h3>
                    <button onClick={onClose} className="p-1.5 rounded-full hover:bg-gray-100"><X className="w-5 h-5 text-ios-gray" /></button>
                </div>
                <div className="p-6 overflow-y-auto space-y-4">{children}</div>
            </div>
        </div>
    );
}

export default function DutyBoard() {
    const [month, setMonth] = useState(startOfMonth(new Date()));
    const [zones, setZones] = useState([]);
    const [zoneId, setZoneId] = useState('all');
    const [filter, setFilter] = useState('all');          // all / missing / empty / outsider
    const [slots, setSlots] = useState([]);
    const [yearRows, setYearRows] = useState([]);
    const [roster, setRoster] = useState([]);
    const [logs, setLogs] = useState([]);
    const [minInterval, setMinInterval] = useState(DEFAULT_DUTY_SETTINGS.minInterval);
    const [isAdmin, setIsAdmin] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [showLog, setShowLog] = useState(false);
    const [editing, setEditing] = useState(null);         // 바꿀 칸
    const [handover, setHandover] = useState(false);
    const [linking, setLinking] = useState(null);         // 명단 연결할 칸
    const [signing, setSigning] = useState(null);         // 서명할 날짜
    const today = todayStr();
    const year = schoolYearOf(month);
    const from = format(month, 'yyyy-MM-dd');
    const to = format(endOfMonth(month), 'yyyy-MM-dd');

    useEffect(() => {
        supabase.from('zones').select('id, name').eq('is_active', true).order('created_at').then(({ data }) => setZones(data || []));
        supabase.rpc('is_admin').then(({ data }) => setIsAdmin(!!data));
    }, []);

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const yStart = `${year}-03-01`;
            const yEnd = `${year + 1}-02-${new Date(year + 1, 2, 0).getDate()}`;
            const [s, rows, t, l, c] = await Promise.all([
                supabase.rpc('duty_slots', { p_from: from, p_to: to }),
                fetchAll(() => supabase.from('supervision_assignments')
                    .select('id, date, zone_id, group_key, group_name, slot_start, slot_end, duty_teacher_id, supervisor_name, signer_name, signer_teacher_id, signed_at, signature_url, source, no_duty, no_duty_reason')
                    .gte('date', yStart).lte('date', yEnd).order('date')),
                supabase.from('duty_teachers').select('*').eq('academic_year', year).order('seq'),
                supabase.from('duty_change_log').select('*').eq('target', 'assignment').order('changed_at', { ascending: false }).limit(60),
                supabase.from('configs').select('value').eq('key', `duty_settings_${year}`).maybeSingle(),
            ]);
            if (s.error) throw s.error;
            setSlots(s.data || []);
            setYearRows(rows);
            setRoster(t.data || []);
            setLogs(l.data || []);
            setMinInterval(Number(c.data?.value?.minInterval ?? DEFAULT_DUTY_SETTINGS.minInterval));
        } catch (e) {
            setError(e.message || String(e));
        } finally {
            setLoading(false);
        }
    }, [from, to, year]);
    useEffect(() => { load(); }, [load]);

    const zoneName = (id) => zones.find((z) => z.id === id)?.name || '';
    const teacherById = useMemo(() => new Map(roster.map((t) => [t.id, t])), [roster]);

    // 이 달 감독 칸 + 저장된 배정·서명 (운영이 바뀌어 칸이 없어진 기록도 함께)
    const items = useMemo(() => {
        const byKey = new Map(yearRows.filter((r) => r.date >= from && r.date <= to).map((r) => [`${r.date}|${r.zone_id}|${r.group_key}`, r]));
        const used = new Set();
        const list = slots.map((s) => {
            const k = `${s.slot_date}|${s.zone_id}|${s.group_key}`;
            used.add(k);
            return { key: k, date: s.slot_date, zone_id: s.zone_id, group_key: s.group_key, group_name: s.group_name, start: s.core_start, end: s.core_end, semester: s.semester,
                baseStart: s.base_start, baseEnd: s.base_end, extended: !!s.is_extended, extra: !!s.is_extra, row: byKey.get(k) || null };
        });
        byKey.forEach((r, k) => {
            if (!used.has(k)) list.push({ key: k, date: r.date, zone_id: r.zone_id, group_key: r.group_key, group_name: r.group_name || '(예전 기록)', start: r.slot_start, end: r.slot_end, row: r, orphan: true });
        });
        return list.sort((a, b) => a.date.localeCompare(b.date) || String(a.start).localeCompare(String(b.start)) || a.zone_id - b.zone_id);
    }, [slots, yearRows, from, to]);

    const outsiders = useMemo(() => yearRows.filter((r) => isSigned(r) && !r.signer_teacher_id), [yearRows]);

    // 미서명·배정 없음은 '감독 없음' 칸을 빼고 셈
    const isMissing = (x) => x.date < today && !isSigned(x.row) && !isNoDuty(x.row) && !x.orphan;
    const isEmpty = (x) => !x.row?.supervisor_name && !isNoDuty(x.row) && !isSigned(x.row);

    const shown = useMemo(() => {
        if (filter === 'outsider') {
            return outsiders.map((r) => ({ key: r.id, date: r.date, zone_id: r.zone_id, group_key: r.group_key, group_name: r.group_name, start: r.slot_start, end: r.slot_end, row: r }))
                .filter((x) => zoneId === 'all' || x.zone_id === Number(zoneId));
        }
        return items.filter((x) => (zoneId === 'all' || x.zone_id === Number(zoneId))
            && (filter === 'all'
                || (filter === 'missing' && isMissing(x))
                || (filter === 'empty' && isEmpty(x))
                || (filter === 'noduty' && isNoDuty(x.row))));
    }, [items, outsiders, filter, zoneId, today]); // eslint-disable-line react-hooks/exhaustive-deps

    const counts = useMemo(() => ({
        all: items.length,
        missing: items.filter(isMissing).length,
        empty: items.filter(isEmpty).length,
        noduty: items.filter((x) => isNoDuty(x.row)).length,
        outsider: outsiders.length,
    }), [items, outsiders, today]); // eslint-disable-line react-hooks/exhaustive-deps

    // 감독 없음 정하기/풀기 (관리자, 사유 필수)
    const toggleNoDuty = async (x) => {
        const on = !isNoDuty(x.row);
        const reason = window.prompt(on
            ? `${dateLabel(x.date)} ${zoneName(x.zone_id)} · ${x.group_name}\n이 시간을 감독 없이 운영할까요?${x.row?.supervisor_name ? `\n(배정된 ${x.row.supervisor_name} 선생님은 빠집니다)` : ''}\n\n사유:`
            : `${dateLabel(x.date)} ${x.group_name}\n'감독 없음'을 풀고 다시 '배정 없음' 칸으로 돌릴까요?\n\n사유:`);
        if (!reason?.trim()) return;
        const { error: e } = await supabase.rpc('duty_slot_none', { p_date: x.date, p_zone_id: x.zone_id, p_group_key: x.group_key, p_on: on, p_reason: reason.trim() });
        if (e) return alert(e.message);
        load();
    };

    // 교사 t 를 date 칸에 넣을 때 경고
    const warningsFor = useCallback((t, date, semester, exceptRowId) => {
        const w = [];
        if (t.opt_out) w.push('감독 비희망');
        else if (!teacherActiveOn({ ...t, opt_out: false }, date, semester)) w.push('그날 재직 아님·휴직');
        const wd = weekdayOf(date);
        if ((t.unavailable_days || []).includes(wd)) w.push(`${wd}요일 불가`);
        const mine = yearRows.filter((r) => r.id !== exceptRowId && (r.duty_teacher_id === t.id || r.signer_teacher_id === t.id));
        if (mine.some((r) => r.date === date)) w.push('같은 날 다른 감독 있음');
        else if (minInterval > 1) {
            const near = mine.filter((r) => Math.abs(dayNum(r.date) - dayNum(date)) < minInterval);
            if (near.length) w.push(`${minInterval}일 안에 다른 감독(${near.map((r) => dateLabel(r.date)).join(', ')})`);
        }
        return w;
    }, [yearRows, minInterval]);

    const yearCount = useCallback((id) => yearRows.filter((r) => (isSigned(r) ? r.signer_teacher_id === id : r.duty_teacher_id === id)).length, [yearRows]);

    const clearSign = async (row) => {
        const reason = window.prompt(`${dateLabel(row.date)} ${row.signer_name || row.supervisor_name || ''} 선생님의 서명을 지웁니다.\n사유를 입력하세요.`);
        if (!reason?.trim()) return;
        const { data: oldUrl, error: e } = await supabase.rpc('duty_sign_clear', { p_id: row.id, p_reason: reason.trim() });
        if (e) return alert(e.message);
        if (oldUrl && oldUrl.includes('/sca-signatures/')) supabase.storage.from('sca-signatures').remove([decodeURIComponent(oldUrl.split('/sca-signatures/')[1])]).catch(() => {});
        load();
    };

    // 날짜별로 묶어 보여 주기
    const byDate = useMemo(() => {
        const m = new Map();
        shown.forEach((x) => { if (!m.has(x.date)) m.set(x.date, []); m.get(x.date).push(x); });
        return [...m.entries()];
    }, [shown]);

    const filters = [
        { id: 'all', t: '전체', n: counts.all },
        { id: 'missing', t: '미서명', n: counts.missing },
        { id: 'empty', t: '배정 없음', n: counts.empty },
        { id: 'noduty', t: '감독 없음', n: counts.noduty, quiet: true },
        { id: 'outsider', t: '명단 외 서명(올해)', n: counts.outsider },
    ];

    return (
        <div className="bg-white rounded-t-[6px] h-full overflow-y-auto animate-spring-up">
            <div className="p-6 md:p-8 space-y-5 max-w-5xl mx-auto">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-black text-[#1C1C1E] tracking-tight">감독표</h2>
                        <p className="text-sm font-bold text-ios-gray">감독 칸마다 배정 교사와 서명을 봅니다.{isAdmin ? ' 바꾸기·이어받기·서명 정리는 사유를 적고 기록에 남습니다.' : ''} 인쇄는 '감독 서명부'에서 합니다.</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button onClick={load} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" title="새로고침"><RefreshCw className={`w-4 h-4 text-ios-gray ${loading ? 'animate-spin' : ''}`} /></button>
                        <button onClick={() => setShowLog((v) => !v)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-black border border-gray-200"><History className="w-4 h-4" /> 변경 기록</button>
                        {isAdmin && <button onClick={() => setHandover(true)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-black text-white bg-[#1C1C1E]"><ArrowRightLeft className="w-4 h-4" /> 이어받기</button>}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 bg-gray-50 rounded-2xl p-3">
                    <div className="flex items-center gap-1">
                        <button onClick={() => setMonth((m) => subMonths(m, 1))} className="p-1.5 rounded-lg bg-white border border-gray-200"><ChevronLeft className="w-4 h-4" /></button>
                        <span className="text-base font-black w-28 text-center">{format(month, 'yyyy년 M월')}</span>
                        <button onClick={() => setMonth((m) => addMonths(m, 1))} className="p-1.5 rounded-lg bg-white border border-gray-200"><ChevronRight className="w-4 h-4" /></button>
                        <button onClick={() => setMonth(startOfMonth(new Date()))} className="ml-1 px-2.5 py-1.5 rounded-lg text-xs font-black bg-white border border-gray-200">이번 달</button>
                    </div>
                    <select value={zoneId} onChange={(e) => setZoneId(e.target.value)} className="text-xs font-black border border-gray-200 rounded-lg px-2.5 py-2 bg-white">
                        <option value="all">전체 장소</option>
                        {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                    </select>
                    <div className="flex flex-wrap gap-1 bg-white border border-gray-200 rounded-lg p-0.5 ml-auto">
                        {filters.map((f) => (
                            <button key={f.id} onClick={() => setFilter(f.id)} className={`px-2.5 py-1.5 rounded-md text-xs font-black ${filter === f.id ? 'bg-[#1C1C1E] text-white' : 'text-ios-gray'}`}>
                                {f.t} <span className={f.id !== 'all' && !f.quiet && f.n ? 'text-red-500' : ''}>{f.n}</span>
                            </button>
                        ))}
                    </div>
                </div>

                {isAdmin && counts.outsider > 0 && filter !== 'outsider' && (
                    <button onClick={() => setFilter('outsider')} className="w-full flex items-center gap-2 text-left text-sm font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-2xl p-3">
                        <AlertTriangle className="w-4 h-4 shrink-0" /> 올해 명단에 없는 이름으로 서명한 칸이 {counts.outsider}개 있습니다. 눌러서 확인하고, 명단의 교사라면 [명단 연결]을 하세요. (연결해야 감독 횟수에 들어갑니다)
                    </button>
                )}
                {!roster.length && !loading && <p className="text-sm font-bold text-amber-800 bg-amber-50 rounded-xl p-3">{year}학년도 감독 배정 후보가 없습니다. '감독 배정 후보'에서 먼저 등록하세요.</p>}
                {error && <p className="text-sm font-bold text-red-600 bg-red-50 rounded-xl p-3">불러오지 못했습니다: {error}</p>}

                {showLog && (
                    <div className="rounded-2xl border border-gray-100 p-4 space-y-2 max-h-80 overflow-y-auto">
                        <p className="text-sm font-black text-[#1C1C1E]">감독표 변경 기록 (최근 60건)</p>
                        {logs.length === 0 && <p className="text-xs font-bold text-ios-gray">기록이 없습니다.</p>}
                        {logs.map((l) => (
                            <div key={l.id} className="text-xs border-b border-gray-50 pb-1.5">
                                <span className="font-bold text-ios-gray">{format(new Date(l.changed_at), 'M/d HH:mm')} · {l.changed_by_name}</span>
                                <p className="font-black text-[#1C1C1E]">{l.summary}</p>
                                <p className="font-bold text-ios-gray">사유: {l.reason}</p>
                            </div>
                        ))}
                    </div>
                )}

                <div className="space-y-3">
                    {loading && <p className="text-sm font-bold text-ios-gray">불러오는 중...</p>}
                    {!loading && byDate.length === 0 && <p className="text-sm font-bold text-ios-gray py-8 text-center">{filter === 'all' ? '이 달에는 운영하는 감독 칸이 없습니다.' : '해당하는 칸이 없습니다.'}</p>}
                    {byDate.map(([date, list]) => (
                        <div key={date} className={`rounded-2xl border ${date === today ? 'border-ios-amber' : 'border-gray-100'} overflow-hidden`}>
                            <div className={`px-4 py-2 text-sm font-black ${date === today ? 'bg-ios-amber/10' : 'bg-gray-50'} text-[#1C1C1E]`}>{dateLabel(date)}{date === today && ' · 오늘'}</div>
                            <div className="divide-y divide-gray-50">
                                {list.map((x) => {
                                    const r = x.row;
                                    const signed = isSigned(r);
                                    const label = signed ? signedAtLabel(x.date, r.signed_at) : null;
                                    const assigned = r?.supervisor_name && r?.source !== 'kiosk' && r?.source !== 'mobile' ? r.supervisor_name : (r?.duty_teacher_id ? r.supervisor_name : '');
                                    const dept = r?.duty_teacher_id ? teacherById.get(r.duty_teacher_id)?.department : '';
                                    const swapped = signed && assigned && r.signer_name && r.signer_name !== assigned;
                                    return (
                                        <div key={x.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                            <div className="w-40 shrink-0">
                                                <p className="text-sm font-black text-[#1C1C1E]">{zoneName(x.zone_id)} · {x.group_name}</p>
                                                <p className="text-xs font-bold text-ios-gray">{x.start ? `${hm(x.start)}~${hm(x.end)}` : ''}{x.orphan ? ' · 지금은 운영 안 함' : ''}</p>
                                                {x.extended && <p className="text-[11px] font-black text-amber-700" title="이어 붙은 특별 세션까지 기존 감독이 맡습니다">★ 시간 연장 (원래 {hm(x.baseStart)}~{hm(x.baseEnd)})</p>}
                                                {x.extra && <p className="text-[11px] font-black text-ios-indigo">★ 추가 시간 · 감독 따로</p>}
                                            </div>
                                            <div className="w-36 shrink-0">
                                                {isNoDuty(r) ? <p className="text-sm font-bold text-ios-gray" title={r.no_duty_reason || ''}>감독 없음{r.no_duty_reason ? <span className="block text-[11px]">({r.no_duty_reason})</span> : null}</p>
                                                    : assigned ? <p className="text-sm font-black text-[#1C1C1E]">{assigned}{dept && <span className="text-xs font-bold text-ios-gray ml-1">{dept}</span>}</p>
                                                    : <p className="text-sm font-bold text-ios-gray">배정 없음</p>}
                                                {r?.source === 'handover' && <p className="text-[11px] font-bold text-ios-indigo">이어받음</p>}
                                                {r?.source === 'manual' && <p className="text-[11px] font-bold text-ios-gray">수동 배정</p>}
                                            </div>
                                            <div className="flex-1 min-w-[180px] flex items-center gap-2">
                                                {signed ? (
                                                    <>
                                                        <CheckCircle2 className="w-4 h-4 text-ios-emerald shrink-0" />
                                                        <span className="text-sm font-black text-[#1C1C1E]">{r.signer_name || r.supervisor_name}</span>
                                                        {r.signature_url && <img src={r.signature_url} alt="서명" className="h-8 bg-white border border-gray-100 rounded" />}
                                                        <span className="text-xs font-bold text-ios-gray">{label?.text || ''}</span>
                                                        {swapped && <span className="text-[11px] font-black px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">교대</span>}
                                                        {label?.late && <span className="text-[11px] font-black px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">사후 서명</span>}
                                                        {!r.signer_teacher_id && <span className="text-[11px] font-black px-1.5 py-0.5 rounded bg-red-50 text-red-600">명단 외</span>}
                                                    </>
                                                ) : isNoDuty(r) ? <span className="text-sm font-bold text-ios-gray">-</span>
                                                : x.date < today ? <span className="text-sm font-black text-red-600">미서명</span>
                                                    : x.date === today ? <span className="text-sm font-bold text-ios-amber">서명 전</span>
                                                        : <span className="text-sm font-bold text-ios-gray">예정</span>}
                                            </div>
                                            <div className="flex flex-wrap gap-1.5">
                                                {isAdmin && !x.orphan && <button onClick={() => setEditing(x)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-black border border-gray-200"><UserCog className="w-3.5 h-3.5" /> {isNoDuty(r) ? '감독 세우기' : '바꾸기'}</button>}
                                                {isAdmin && !x.orphan && !signed && (
                                                    <button onClick={() => toggleNoDuty(x)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-black border border-gray-200 text-ios-gray">
                                                        <Ban className="w-3.5 h-3.5" /> {isNoDuty(r) ? '감독 없음 풀기' : '감독 없음'}
                                                    </button>
                                                )}
                                                {!x.orphan && x.date <= today && <button onClick={() => setSigning(x.date)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-black border border-ios-amber text-ios-amber"><PenLine className="w-3.5 h-3.5" /> 서명</button>}
                                                {isAdmin && signed && !r.signer_teacher_id && <button onClick={() => setLinking(r)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-black border border-red-200 text-red-600"><Link2 className="w-3.5 h-3.5" /> 명단 연결</button>}
                                                {isAdmin && signed && <button onClick={() => clearSign(r)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-black border border-gray-200 text-ios-gray"><Eraser className="w-3.5 h-3.5" /> 서명 지우기</button>}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {editing && <ChangeModal item={editing} roster={roster} warningsFor={warningsFor} yearCount={yearCount} zoneName={zoneName} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
            {handover && <HandoverModal roster={roster} yearRows={yearRows} warningsFor={warningsFor} zoneName={zoneName} onClose={() => setHandover(false)} onDone={() => { setHandover(false); load(); }} />}
            {linking && <LinkModal row={linking} roster={roster} zoneName={zoneName} onClose={() => setLinking(null)} onDone={() => { setLinking(null); load(); }} />}
            {signing && <KioskDutySign initialDate={signing} onClose={() => { setSigning(null); load(); }} />}
        </div>
    );
}

// ── 칸 하나 바꾸기 ──
function ChangeModal({ item, roster, warningsFor, yearCount, zoneName, onClose, onDone }) {
    const r = item.row;
    const [pick, setPick] = useState(r?.duty_teacher_id || '');
    const [reason, setReason] = useState('');
    const [query, setQuery] = useState('');
    const [busy, setBusy] = useState(false);
    const list = useMemo(() => roster
        .map((t) => ({ t, w: warningsFor(t, item.date, item.semester, r?.id), n: yearCount(t.id) }))
        .filter(({ t }) => !query.trim() || t.name.includes(query.trim()) || (t.department || '').includes(query.trim()))
        .sort((a, b) => (a.w.length ? 1 : 0) - (b.w.length ? 1 : 0) || a.n - b.n || a.t.name.localeCompare(b.t.name, 'ko')),
    [roster, warningsFor, yearCount, item, r, query]);

    const save = async (teacherId) => {
        if (!reason.trim()) return alert('변경 사유를 입력하세요.');
        const chosen = list.find((x) => x.t.id === teacherId);
        if (chosen?.w.length && !window.confirm(`${chosen.t.name} 선생님: ${chosen.w.join(', ')}\n그래도 배정할까요?`)) return;
        setBusy(true);
        const { error } = await supabase.rpc('duty_slot_set', { p_date: item.date, p_zone_id: item.zone_id, p_group_key: item.group_key, p_teacher_id: teacherId || null, p_reason: reason.trim() });
        setBusy(false);
        if (error) return alert(error.message);
        onDone();
    };

    return (
        <Modal title={`${dateLabel(item.date)} ${zoneName(item.zone_id)} · ${item.group_name} 감독 바꾸기`} onClose={onClose} wide>
            <p className="text-sm font-bold text-ios-gray">지금 배정: <b className="text-[#1C1C1E]">{r?.supervisor_name || '없음'}</b>{isSigned(r) && ` · 이미 ${r.signer_name || r.supervisor_name} 선생님이 서명함 (배정만 바뀌고 서명은 그대로)`}</p>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="이름·부서 검색" className="w-full text-sm font-bold border border-gray-200 rounded-lg px-3 py-2" />
            <div className="max-h-72 overflow-y-auto rounded-xl border border-gray-100 divide-y divide-gray-50">
                {list.map(({ t, w, n }) => (
                    <label key={t.id} className={`flex items-center gap-3 px-3 py-2 cursor-pointer ${pick === t.id ? 'bg-ios-amber/10' : ''}`}>
                        <input type="radio" checked={pick === t.id} onChange={() => setPick(t.id)} />
                        <span className="text-sm font-black text-[#1C1C1E] w-20">{t.name}</span>
                        <span className="text-xs font-bold text-ios-gray w-16">{t.department || ''}</span>
                        <span className="text-xs font-bold text-ios-gray w-14">올해 {n}회</span>
                        {w.length ? <span className="text-xs font-bold text-amber-700 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> {w.join(' · ')}</span>
                            : <span className="text-xs font-bold text-ios-emerald">가능</span>}
                    </label>
                ))}
            </div>
            <label className="block text-xs font-black text-red-600">변경 사유 (필수)
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 출장으로 교체 요청" className="mt-1 w-full text-sm font-bold border border-red-200 rounded-lg px-3 py-2 text-[#1C1C1E]" />
            </label>
            <div className="flex gap-2">
                {r?.supervisor_name && <button onClick={() => save(null)} disabled={busy} className="px-4 py-2.5 rounded-xl text-sm font-black border border-gray-200 text-ios-gray">배정 비우기</button>}
                <button onClick={() => save(pick)} disabled={busy || !pick || pick === r?.duty_teacher_id} className="flex-1 py-2.5 rounded-xl text-sm font-black text-white bg-[#1C1C1E] disabled:opacity-40">{busy ? '저장 중...' : '이 교사로 바꾸기'}</button>
            </div>
        </Modal>
    );
}

// ── 이어받기: 한 교사의 남은(서명 전) 감독을 다른 교사에게 한꺼번에 ──
function HandoverModal({ roster, yearRows, warningsFor, zoneName, onClose, onDone }) {
    const [fromId, setFromId] = useState('');
    const [toId, setToId] = useState('');
    const [start, setStart] = useState(todayStr());
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const toT = roster.find((t) => t.id === toId);
    const targets = useMemo(() => yearRows.filter((r) => r.duty_teacher_id === fromId && r.date >= start && !isSigned(r)), [yearRows, fromId, start]);
    const sorted = [...roster].sort((a, b) => a.name.localeCompare(b.name, 'ko'));

    const apply = async () => {
        if (!reason.trim()) return alert('변경 사유를 입력하세요.');
        setBusy(true);
        const { data, error } = await supabase.rpc('duty_handover', { p_from: fromId, p_to: toId, p_start: start, p_reason: reason.trim() });
        setBusy(false);
        if (error) return alert(error.message);
        alert(`${data}칸을 넘겼습니다.`);
        onDone();
    };

    const sel = 'w-full text-sm font-bold border border-gray-200 rounded-lg px-3 py-2';
    return (
        <Modal title="이어받기 (남은 감독 넘기기)" onClose={onClose} wide>
            <p className="text-xs font-bold text-ios-gray leading-relaxed">학기 중 발령·휴직 등으로 교사가 바뀔 때, 떠나는 교사의 <b>시작 날짜 이후 서명 전 감독</b>을 새 교사에게 한꺼번에 넘깁니다. 이미 서명한 칸은 그대로 둡니다. 새 교사가 명단에 없으면 먼저 '감독 배정 후보'에 추가하세요.</p>
            <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-black text-ios-gray">넘기는 교사
                    <select value={fromId} onChange={(e) => setFromId(e.target.value)} className={sel}><option value="">고르세요</option>{sorted.map((t) => <option key={t.id} value={t.id}>{t.name}{t.department ? ` (${t.department})` : ''}</option>)}</select>
                </label>
                <label className="text-xs font-black text-ios-gray">받는 교사
                    <select value={toId} onChange={(e) => setToId(e.target.value)} className={sel}><option value="">고르세요</option>{sorted.filter((t) => t.id !== fromId).map((t) => <option key={t.id} value={t.id}>{t.name}{t.department ? ` (${t.department})` : ''}</option>)}</select>
                </label>
                <label className="text-xs font-black text-ios-gray">이 날짜부터
                    <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={sel} />
                </label>
            </div>
            {fromId && (
                <div className="rounded-xl border border-gray-100 p-3 space-y-1 max-h-60 overflow-y-auto">
                    <p className="text-sm font-black text-[#1C1C1E]">넘길 감독 {targets.length}칸</p>
                    {targets.map((r) => {
                        const w = toT ? warningsFor(toT, r.date, null, r.id) : [];
                        return (
                            <p key={r.id} className="text-xs font-bold text-[#1C1C1E]">
                                {dateLabel(r.date)} {zoneName(r.zone_id)} · {r.group_name}
                                {w.length > 0 && <span className="text-amber-700"> — {w.join(' · ')}</span>}
                            </p>
                        );
                    })}
                </div>
            )}
            <label className="block text-xs font-black text-red-600">변경 사유 (필수)
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 5월 1일 육아휴직, 후임 이어받음" className="mt-1 w-full text-sm font-bold border border-red-200 rounded-lg px-3 py-2 text-[#1C1C1E]" />
            </label>
            <button onClick={apply} disabled={busy || !fromId || !toId || !targets.length} className="w-full py-2.5 rounded-xl text-sm font-black text-white bg-[#1C1C1E] disabled:opacity-40">{busy ? '넘기는 중...' : `${targets.length}칸 넘기기`}</button>
        </Modal>
    );
}

// ── 명단 외 서명자를 명단의 교사와 연결 ──
function LinkModal({ row, roster, zoneName, onClose, onDone }) {
    const similar = roster.filter((t) => row.signer_name && (t.name.includes(row.signer_name) || row.signer_name.includes(t.name)));
    const [pick, setPick] = useState(similar[0]?.id || '');
    const [reason, setReason] = useState('');
    const save = async () => {
        if (!reason.trim()) return alert('사유를 입력하세요.');
        const { error } = await supabase.rpc('duty_link_signer', { p_id: row.id, p_teacher_id: pick, p_reason: reason.trim() });
        if (error) return alert(error.message);
        onDone();
    };
    return (
        <Modal title="서명자를 명단의 교사와 연결" onClose={onClose}>
            <p className="text-sm font-bold text-ios-gray">{dateLabel(row.date)} {zoneName(row.zone_id)} · {row.group_name} — 서명한 이름 <b className="text-[#1C1C1E]">'{row.signer_name}'</b></p>
            <p className="text-xs font-bold text-ios-gray">명단의 어느 교사인지 고르세요. 연결하면 그 교사의 감독 횟수에 들어갑니다. (동명이인이 있거나 이름을 잘못 쓴 경우)</p>
            <select value={pick} onChange={(e) => setPick(e.target.value)} className="w-full text-sm font-bold border border-gray-200 rounded-lg px-3 py-2">
                <option value="">고르세요</option>
                {[...roster].sort((a, b) => a.name.localeCompare(b.name, 'ko')).map((t) => <option key={t.id} value={t.id}>{t.name}{t.department ? ` (${t.department})` : ''}{similar.includes(t) ? ' ← 비슷한 이름' : ''}</option>)}
            </select>
            <label className="block text-xs font-black text-red-600">사유 (필수)
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 이름 오타 확인" className="mt-1 w-full text-sm font-bold border border-red-200 rounded-lg px-3 py-2 text-[#1C1C1E]" />
            </label>
            <button onClick={save} disabled={!pick} className="w-full py-2.5 rounded-xl text-sm font-black text-white bg-[#1C1C1E] disabled:opacity-40">연결</button>
        </Modal>
    );
}
