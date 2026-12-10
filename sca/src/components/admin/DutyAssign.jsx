import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Wand2, Save, AlertTriangle, CheckCircle2, Settings2, CalendarRange, Info } from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '../../lib/supabase';
import { PRIORITY_OPTIONS, DEFAULT_DUTY_SETTINGS, runDutyAssignment, buildDutyUnits, weekdayOf } from '../../lib/dutyEngine';

// ────────────────────────────────────────────────────────────────
// 감독 배정 (관리자)
//  · 배정 설정: 감독을 넣을 세션 묶음, 우선순위(1·2순위), 부서 묶음, 최소 간격, 요일 다변화, 연간 누적 공평
//  · 기간을 골라 [미리 배정해 보기] → 교사별 횟수·희망 요일 반영·빈칸 확인 → [이대로 확정](사유 필수)
//  · 지난 날짜와 이미 서명한 칸은 바뀌지 않음. 감독 횟수는 서명했으면 실제 서명자로 셈
// ────────────────────────────────────────────────────────────────
const schoolYearOf = (d = new Date()) => (d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const todayStr = () => format(new Date(), 'yyyy-MM-dd');
const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const hm = (iso) => (iso ? format(new Date(iso), 'HH:mm') : '');
const semOf = (p) => p.semester ?? (p.quarter <= 2 ? 1 : 2);

function Toggle({ checked, onChange, label, hint }) {
    return (
        <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 w-4 h-4" />
            <span>
                <span className="block text-sm font-black text-[#1C1C1E]">{label}</span>
                {hint && <span className="block text-[11px] font-bold text-ios-gray leading-relaxed">{hint}</span>}
            </span>
        </label>
    );
}

export default function DutyAssign() {
    const [year, setYear] = useState(schoolYearOf());
    const [periods, setPeriods] = useState([]);
    const [zones, setZones] = useState([]);
    const [groupsByZone, setGroupsByZone] = useState({});   // zoneId → [{key, name}]
    const [oneOffIds, setOneOffIds] = useState(new Set());
    const [teachers, setTeachers] = useState([]);
    const [rows, setRows] = useState([]);                   // 이번 학년도 감독표
    const [settings, setSettings] = useState(DEFAULT_DUTY_SETTINGS);
    const [savedSettings, setSavedSettings] = useState(null);
    const [preset, setPreset] = useState('sem');
    const [fillOnly, setFillOnly] = useState(false);       // 빈 칸만 채우기 (기존 배정 유지)
    const [range, setRange] = useState({ from: todayStr(), to: todayStr() });
    const [preview, setPreview] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const yearStart = `${year}-03-01`;
    const yearEnd = `${year + 1}-02-${new Date(year + 1, 2, 0).getDate()}`;

    const load = useCallback(async () => {
        setError('');
        const [p, z, g, se, t, a, c] = await Promise.all([
            supabase.from('operation_quarters').select('*').eq('academic_year', year),
            supabase.from('zones').select('id, name').eq('is_active', true).order('created_at'),
            supabase.from('session_groups').select('id, name, zone_id, sort_order').order('sort_order'),
            supabase.from('sessions').select('id, name, zone_id, group_id, start_time, one_off_date').order('start_time'),
            supabase.from('duty_teachers').select('*').eq('academic_year', year),
            supabase.from('supervision_assignments').select('id, date, zone_id, group_key, duty_teacher_id, signer_teacher_id, signature_url, signed_at, no_duty')
                .not('group_key', 'is', null).gte('date', yearStart).lte('date', yearEnd),
            supabase.from('configs').select('value').eq('key', `duty_settings_${year}`).maybeSingle(),
        ]);
        const err = t.error || a.error;
        if (err) { setError(err.message); return; }
        setPeriods(p.data || []);
        setZones(z.data || []);
        const byZone = {};
        (z.data || []).forEach((zone) => {
            const list = [];
            (g.data || []).filter((x) => x.zone_id === zone.id).forEach((x) => list.push({ key: `g${x.id}`, name: x.name }));
            (se.data || []).filter((x) => x.zone_id === zone.id && !x.group_id && !x.one_off_date)
                .forEach((x) => list.push({ key: `s${x.id}`, name: x.name, time: x.start_time?.slice(0, 5) }));
            byZone[zone.id] = list;
        });
        setGroupsByZone(byZone);
        setOneOffIds(new Set((se.data || []).filter((x) => x.one_off_date).map((x) => `s${x.id}`)));
        setTeachers(t.data || []);
        setRows(a.data || []);
        const st = { ...DEFAULT_DUTY_SETTINGS, ...(c.data?.value || {}) };
        setSettings(st);
        setSavedSettings(JSON.stringify(st));
    }, [year, yearStart, yearEnd]);
    useEffect(() => { load(); setPreview(null); }, [load]);

    // 기간 프리셋 (오늘 이전은 바꾸지 않음)
    useEffect(() => {
        const t = todayStr();
        const clamp = (from, to) => ({ from: from < t ? t : from, to });
        const semRange = (n) => {
            const ps = periods.filter((p) => p.start_date && p.end_date && semOf(p) === n);
            return ps.length ? { from: ps.map((p) => p.start_date).sort()[0], to: ps.map((p) => p.end_date).sort().slice(-1)[0] } : null;
        };
        if (preset === 'sem1' || preset === 'sem2') {
            const r = semRange(preset === 'sem1' ? 1 : 2);
            if (r) setRange(clamp(r.from, r.to));
        } else if (preset === 'sem') {
            const cur = periods.find((p) => p.start_date <= t && p.end_date >= t) || [...periods].filter((p) => p.start_date > t).sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
            const r = cur ? semRange(semOf(cur)) : null;
            if (r) setRange(clamp(r.from, r.to));
        } else if (preset === 'year') {
            setRange(clamp(yearStart, yearEnd));
        }
        setPreview(null);
    }, [preset, periods, yearStart, yearEnd]);

    const setS = (k, v) => { setSettings((p) => ({ ...p, [k]: v })); setPreview(null); };
    const toggleGroup = (zoneId, key, on) => {
        const id = `${zoneId}:${key}`;
        setS('excludeGroups', on ? settings.excludeGroups.filter((x) => x !== id) : [...settings.excludeGroups, id]);
    };
    const dirty = savedSettings !== JSON.stringify(settings);
    const saveSettings = async () => {
        const { error: e } = await supabase.from('configs').upsert({ key: `duty_settings_${year}`, value: settings, updated_at: new Date().toISOString() });
        if (e) return alert('설정을 저장하지 못했습니다: ' + e.message);
        setSavedSettings(JSON.stringify(settings));
    };

    const run = async () => {
        if (!teachers.length) return alert("먼저 '감독 배정 후보'에서 명단을 등록하세요.");
        if (!range.from || !range.to || range.to < range.from) return alert('기간을 확인하세요.');
        setBusy(true);
        const { data, error: e } = await supabase.rpc('duty_slots', { p_from: range.from, p_to: range.to });
        setBusy(false);
        if (e) return alert(e.message);
        const slotKey = (date, zone, group) => `${date}|${zone}|${group}`;
        // '감독 없음'으로 정한 칸은 배정하지 않음
        const noDuty = new Set(rows.filter((r) => r.no_duty && !(r.signature_url || r.signed_at)).map((r) => slotKey(r.date, r.zone_id, r.group_key)));
        // 감독을 넣을 칸만 (묶음에 이어 붙었지만 '감독 따로'로 정한 특별 시간 'x…' 칸은 항상 포함)
        const wanted = (data || []).filter((sl) => !noDuty.has(slotKey(sl.slot_date, sl.zone_id, sl.group_key))
            && !settings.excludeGroups.includes(`${sl.zone_id}:${sl.group_key}`)
            && (settings.includeSpecial || !oneOffIds.has(sl.group_key)));
        // 이미 한(또는 할) 감독 = 기간 밖 칸 전부 + 기간 안에서 서명한 칸 (서명했으면 실제 서명자)
        //  '빈 칸만 채우기'면 기간 안의 서명 전 배정도 그대로 둠
        //  횟수는 '감독한 날 수'로 셈 (하루 여러 칸을 맡아도 1회)
        const existing = {};
        const busyDays = {};
        const lockedWho = new Map();   // 그대로 둘 칸 → 맡은 교사
        const dutyDays = new Set();
        rows.forEach((r) => {
            const signed = !!(r.signature_url || r.signed_at);
            const inRange = r.date >= range.from && r.date <= range.to;
            if (r.no_duty && !signed) return;
            if (inRange && !signed && !(fillOnly && r.duty_teacher_id)) return;   // 다시 배정될 칸
            const who = signed ? (r.signer_teacher_id || r.duty_teacher_id) : r.duty_teacher_id;
            if (who && !dutyDays.has(`${who}|${r.date}`)) {
                dutyDays.add(`${who}|${r.date}`);
                existing[who] = (existing[who] || 0) + 1;
            }
            if (inRange) {
                lockedWho.set(slotKey(r.date, r.zone_id, r.group_key), who || null);
                if (who) (busyDays[r.date] = busyDays[r.date] || new Set()).add(who);
            }
        });
        // 하루 인원 설정대로 칸을 덩이로 묶음. 덩이 안에 이미 서명한 칸이 있으면 남은 칸도 그 교사에게 이어 줌
        const units = buildDutyUnits(wanted, settings, multiZone);
        const tById = new Map(teachers.map((t) => [t.id, t]));
        const open = [];
        const fixed = [];
        let lockedCount = 0;
        units.forEach((u) => {
            const isLocked = (sl) => lockedWho.has(slotKey(sl.slot_date, sl.zone_id, sl.group_key));
            const lockedIn = u.slots.filter(isLocked);
            lockedCount += lockedIn.length;
            if (!lockedIn.length) { open.push(u); return; }
            const rest = u.slots.filter((sl) => !isLocked(sl));
            if (!rest.length) return;
            const who = lockedIn.map((sl) => lockedWho.get(slotKey(sl.slot_date, sl.zone_id, sl.group_key))).find(Boolean);
            const t = who && tById.get(who);
            const part = { ...u, slots: rest, core_start: rest[0].core_start, group_name: rest.map((x) => x.group_name).join('·') };
            if (t) fixed.push({ ...part, teacher_id: t.id, teacher_name: t.name, department: t.department, fixed: true });
            else open.push(part);
        });
        const result = open.length
            ? runDutyAssignment({ slots: open, teachers, settings, existing, busyDays })
            : { assignments: [], unfilled: [], stats: [], warnings: [], eligibleCount: 0 };
        setPreview({
            ...result,
            assignments: [...result.assignments, ...fixed],
            slotCount: open.length + fixed.length, fixedCount: fixed.length, lockedCount, range: { ...range }, fillOnly,
        });
    };

    const apply = async () => {
        const reason = window.prompt(
            preview.fillOnly
                ? `${preview.range.from} ~ ${preview.range.to} 빈 감독 칸 ${preview.assignments.length}자리를 이대로 채울까요?\n이미 배정된 칸은 그대로 둡니다.\n\n사유:`
                : `${preview.range.from} ~ ${preview.range.to} 감독을 이대로 확정할까요?\n이 기간의 '서명 전' 감독 칸은 새 배정으로 바뀝니다. (지난 날짜·서명한 칸·감독 없음 칸은 그대로)\n\n사유:`,
            preview.fillOnly ? '특별 시간 감독 추가' : '자동 배정',
        );
        if (!reason || !reason.trim()) return;
        setBusy(true);
        // 덩이 → 칸마다 한 줄 (같은 덩이의 칸은 같은 교사)
        const payload = preview.assignments.flatMap((a) => a.slots.map((sl) => ({
            date: sl.slot_date, zone_id: sl.zone_id, group_key: sl.group_key, group_name: sl.group_name,
            slot_start: sl.core_start, slot_end: sl.core_end, duty_teacher_id: a.teacher_id, supervisor_name: a.teacher_name,
        })));
        const { data, error: e } = await supabase.rpc('duty_assign_apply', { p_year: year, p_from: preview.range.from, p_to: preview.range.to, p_rows: payload, p_reason: reason.trim(), p_fill_only: !!preview.fillOnly });
        setBusy(false);
        if (e) return alert(e.message);
        if (dirty) await saveSettings();
        alert(`${data}칸을 확정했습니다. '감독 관리 → 감독표'에서 볼 수 있습니다.`);
        setPreview(null);
        load();
    };

    const zoneName = useMemo(() => Object.fromEntries(zones.map((z) => [z.id, z.name])), [zones]);
    const multiZone = zones.length > 1;
    const totalGroups = zones.reduce((n, z) => n + (groupsByZone[z.id] || []).length, 0);
    // 미리 보기에서 덩이 이름: 공간(여러 곳이면 '모든 공간') · 묶음 이름들
    const unitLabel = (a) => {
        const zs = [...new Set((a.slots || []).map((s) => s.zone_id))];
        const names = [...new Set((a.slots || []).map((s) => s.group_name))].join('·') || a.group_name;
        const prefix = !multiZone ? '' : zs.length > 1 ? '모든 공간·' : `${zoneName[a.zone_id]}·`;
        return `${prefix}${names}`;
    };
    const byDate = useMemo(() => {
        if (!preview) return [];
        const m = {};
        [...preview.assignments, ...preview.unfilled.map((u) => ({ ...u, unfilled: true }))].forEach((a) => (m[a.slot_date] = m[a.slot_date] || []).push(a));
        return Object.entries(m).sort(([a], [b]) => a.localeCompare(b))
            .map(([d, list]) => [d, list.sort((x, y) => String(x.core_start).localeCompare(String(y.core_start)) || x.zone_id - y.zone_id)]);
    }, [preview]);

    return (
        <div className="bg-white rounded-t-[6px] h-full overflow-y-auto animate-spring-up">
            <div className="p-6 md:p-8 space-y-5 max-w-6xl mx-auto">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-black text-[#1C1C1E] tracking-tight">감독 배정</h2>
                        <p className="text-sm font-bold text-ios-gray">감독 배정 후보로 기간 안의 감독 자리를 자동으로 채웁니다. 하루 몇 명이 맡을지는 아래 '하루 감독 인원'에서 정합니다.</p>
                    </div>
                    <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="text-sm font-black border border-gray-200 rounded-lg px-3 py-2">
                        {[schoolYearOf() - 1, schoolYearOf(), schoolYearOf() + 1].map((y) => <option key={y} value={y}>{y}학년도</option>)}
                    </select>
                </div>
                {error && <p className="text-sm font-bold text-red-600 bg-red-50 rounded-xl p-3">불러오지 못했습니다: {error} (SQL을 다시 실행했는지 확인하세요)</p>}

                {/* 배정 설정 */}
                <section className="border border-gray-100 rounded-2xl p-5 space-y-5">
                    <div className="flex items-center justify-between">
                        <h3 className="flex items-center gap-1.5 text-base font-black text-[#1C1C1E]"><Settings2 className="w-4 h-4 text-ios-indigo" /> 배정 설정 ({year}학년도)</h3>
                        <button onClick={saveSettings} disabled={!dirty} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-black text-white bg-[#1C1C1E] disabled:opacity-30"><Save className="w-3.5 h-3.5" /> {dirty ? '설정 저장' : '저장됨'}</button>
                    </div>

                    <div className="space-y-2">
                        <p className="text-sm font-black text-[#1C1C1E]">감독을 넣을 세션 묶음</p>
                        {zones.map((z) => (
                            <div key={z.id} className="flex flex-wrap items-center gap-2">
                                {multiZone && <span className="text-xs font-black text-ios-gray w-20">{z.name}</span>}
                                {(groupsByZone[z.id] || []).map((g) => {
                                    const on = !settings.excludeGroups.includes(`${z.id}:${g.key}`);
                                    return (
                                        <button key={g.key} onClick={() => toggleGroup(z.id, g.key, !on)}
                                            className={`px-3 py-1.5 rounded-full text-xs font-black border ${on ? 'bg-ios-indigo text-white border-ios-indigo' : 'bg-white text-ios-gray border-gray-200 line-through'}`}>
                                            {g.name}{g.time ? ` ${g.time}` : ''}
                                        </button>
                                    );
                                })}
                                {!(groupsByZone[z.id] || []).length && <span className="text-xs font-bold text-ios-gray">세션이 없습니다.</span>}
                            </div>
                        ))}
                        <Toggle checked={settings.includeSpecial} onChange={(v) => setS('includeSpecial', v)} label="단독 특별 세션에도 감독 배정" hint="묶음에 이어 붙지 않은 특별 세션(날짜별 예외 등록)에도 감독을 넣습니다." />
                    </div>

                    {/* 하루 감독 인원 */}
                    <div className="space-y-2">
                        <p className="text-sm font-black text-[#1C1C1E]">하루 감독 인원</p>
                        {multiZone && (
                            <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5 w-fit">
                                {[['zone', '학습 공간별로 따로'], ['all', '모든 공간을 함께 (총괄)']].map(([id, t]) => (
                                    <button key={id} onClick={() => setS('dutyScope', id)}
                                        className={`px-3 py-1.5 rounded-md text-xs font-black ${settings.dutyScope === id ? 'bg-white text-[#1C1C1E] shadow-xs' : 'text-ios-gray'}`}>{t}</button>
                                ))}
                            </div>
                        )}
                        {multiZone && settings.dutyScope === 'all' ? (
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-black text-ios-gray w-20">모든 공간</span>
                                <select value={settings.allCount || 1} onChange={(e) => setS('allCount', Number(e.target.value))} className="text-sm font-bold border border-gray-200 rounded-lg px-2 py-1">
                                    {Array.from({ length: Math.max(1, totalGroups) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>하루 {n}명{n === 1 ? ' (1명이 모두 총괄)' : ''}</option>)}
                                </select>
                            </div>
                        ) : zones.map((z) => {
                            const max = Math.max(1, (groupsByZone[z.id] || []).length);
                            return (
                                <div key={z.id} className="flex items-center gap-2">
                                    <span className="text-xs font-black text-ios-gray w-20 truncate">{multiZone ? z.name : '하루'}</span>
                                    <select value={settings.perZone?.[z.id] || 0}
                                        onChange={(e) => setS('perZone', { ...(settings.perZone || {}), [z.id]: Number(e.target.value) })}
                                        className="text-sm font-bold border border-gray-200 rounded-lg px-2 py-1">
                                        <option value={0}>세션 묶음마다 1명</option>
                                        {Array.from({ length: max }, (_, i) => i + 1).map((n) => <option key={n} value={n}>하루 {n}명</option>)}
                                    </select>
                                </div>
                            );
                        })}
                        <p className="text-[11px] font-bold text-ios-gray leading-relaxed">
                            하루 n명이면 그날 감독할 세션 묶음을 시간 순서대로 n덩이로 나눠 한 사람이 한 덩이를 맡습니다. (예: 묶음 3개 · 하루 2명 → 앞의 2개 / 마지막 1개)
                            그날 묶음이 n개보다 적으면 묶음마다 1명입니다. 감독 횟수는 <b>감독한 날 수</b>로 셉니다.
                        </p>
                    </div>

                    <div className="grid md:grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <p className="text-sm font-black text-[#1C1C1E]">우선순위</p>
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-black text-ios-gray w-12">1순위</span>
                                <select value={settings.priority1} onChange={(e) => setS('priority1', e.target.value)} className="flex-1 text-sm font-bold border border-gray-200 rounded-lg px-2 py-1.5">
                                    {PRIORITY_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                                </select>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-black text-ios-gray w-12">2순위</span>
                                <select value={settings.priority2} onChange={(e) => setS('priority2', e.target.value)} className="flex-1 text-sm font-bold border border-gray-200 rounded-lg px-2 py-1.5">
                                    {PRIORITY_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                                </select>
                            </div>
                            <p className="text-[11px] font-bold text-ios-gray leading-relaxed">모두 같은 횟수(차이 1회 이내)로 나눕니다. 나누어떨어지지 않을 때 <b>1회 더 할 사람</b>과, 같은 조건일 때 먼저 넣을 사람을 이 순서로 정합니다. 생년월일이 빈칸이면 중간 나이로 봅니다.</p>
                        </div>
                        <div className="space-y-3">
                            <Toggle checked={settings.deptGrouping} onChange={(v) => setS('deptGrouping', v)} label="부서별 묶음"
                                hint="같은 날 여러 명이면 되도록 같은 부서끼리, 같은 부서를 이어서 배정합니다. 켜면 희망 요일 반영률이 조금 낮아집니다." />
                            <Toggle checked={settings.diversify} onChange={(v) => setS('diversify', v)} label="요일 다변화" hint="한 교사가 같은 요일에만 몰리지 않게 합니다." />
                            <Toggle checked={settings.carryOver} onChange={(v) => setS('carryOver', v)} label="연간 누적 공평"
                                hint="이미 한 감독(서명했으면 실제 서명자)까지 합쳐 1년 횟수를 맞춥니다. 2학기 배정 때 1학기에 적게 한 교사가 더 하게 됩니다." />
                            <label className="flex items-center gap-2 text-sm font-black text-[#1C1C1E]">최소 간격
                                <select value={settings.minInterval} onChange={(e) => setS('minInterval', Number(e.target.value))} className="text-sm font-bold border border-gray-200 rounded-lg px-2 py-1">
                                    {[[1, '제한 없음'], [3, '3일 (추천)'], [5, '5일'], [7, '7일']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                                </select>
                            </label>
                        </div>
                    </div>
                    <p className="flex items-start gap-1.5 text-[11px] font-bold text-ios-gray"><Info className="w-3.5 h-3.5 shrink-0 mt-px" /> 항상 지키는 것: 불가 요일·휴직·감독 비희망·재직 기간 밖에는 배정하지 않고, 한 사람은 하루 한 자리까지만 맡습니다. 희망 요일은 되도록 맞춥니다.</p>
                </section>

                {/* 기간 */}
                <section className="border border-gray-100 rounded-2xl p-5 space-y-3">
                    <h3 className="flex items-center gap-1.5 text-base font-black text-[#1C1C1E]"><CalendarRange className="w-4 h-4 text-ios-indigo" /> 배정 기간</h3>
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5">
                            {[['sem', '이번 학기'], ['sem1', '1학기'], ['sem2', '2학기'], ['year', '학년도 전체'], ['custom', '직접']].map(([id, t]) => (
                                <button key={id} onClick={() => setPreset(id)} className={`px-3 py-1.5 rounded-md text-xs font-black ${preset === id ? 'bg-white text-[#1C1C1E] shadow-xs' : 'text-ios-gray'}`}>{t}</button>
                            ))}
                        </div>
                        <input type="date" value={range.from} min={todayStr()} onChange={(e) => { setPreset('custom'); setRange((r) => ({ ...r, from: e.target.value })); setPreview(null); }} className="text-sm font-bold border border-gray-200 rounded-lg px-2 py-1.5" />
                        <span className="text-ios-gray">~</span>
                        <input type="date" value={range.to} min={range.from} onChange={(e) => { setPreset('custom'); setRange((r) => ({ ...r, to: e.target.value })); setPreview(null); }} className="text-sm font-bold border border-gray-200 rounded-lg px-2 py-1.5" />
                        <button onClick={run} disabled={busy} className="ml-auto flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-black text-white bg-ios-indigo disabled:opacity-40"><Wand2 className="w-4 h-4" /> {busy ? '계산 중...' : '미리 배정해 보기'}</button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {[
                            [false, '처음부터 다시 배정', "기간 안의 '서명 전' 칸을 모두 새로 배정합니다. (분기·학기 초)"],
                            [true, '빈 칸만 채우기', '이미 배정된 칸은 그대로 두고, 배정 없는 칸만 채웁니다. (중간에 특별 시간이 생겼을 때)'],
                        ].map(([v, t, d]) => (
                            <button key={t} onClick={() => { setFillOnly(v); setPreview(null); }}
                                className={`flex-1 min-w-55 text-left px-3 py-2 rounded-xl border ${fillOnly === v ? 'border-ios-indigo bg-ios-indigo/5' : 'border-gray-200'}`}>
                                <span className="block text-sm font-black text-[#1C1C1E]">{fillOnly === v ? '● ' : '○ '}{t}</span>
                                <span className="block text-[11px] font-bold text-ios-gray">{d}</span>
                            </button>
                        ))}
                    </div>
                    <p className="text-[11px] font-bold text-ios-gray">오늘 이전 날짜, 이미 서명한 칸, '감독 없음'으로 정한 칸은 바뀌지 않습니다. 명단 {teachers.length}명 · 이 학년도 감독표 {rows.length}칸.</p>
                </section>

                {/* 미리 보기 */}
                {preview && (
                    <section className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="flex items-center gap-1.5 text-base font-black text-[#1C1C1E]">
                                <CheckCircle2 className="w-5 h-5 text-ios-emerald" /> {preview.range.from} ~ {preview.range.to} · 감독 자리 {preview.slotCount}개 중 {preview.assignments.length}개 배정, 교사 {preview.eligibleCount ?? 0}명
                                {preview.fillOnly && <span className="text-xs text-ios-indigo">· 빈 칸만 채우기</span>}
                                {preview.lockedCount > 0 && <span className="text-xs text-ios-gray">({preview.fillOnly ? '이미 정해진' : '서명한'} {preview.lockedCount}칸은 그대로)</span>}
                            </p>
                            <button onClick={apply} disabled={busy || !preview.assignments.length} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-black text-white bg-[#1C1C1E] disabled:opacity-40"><Save className="w-4 h-4" /> 이대로 확정</button>
                        </div>
                        {preview.warnings.length > 0 && (
                            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1">
                                {preview.warnings.map((w) => <p key={w} className="flex items-start gap-1.5 text-xs font-bold text-amber-800"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> {w}</p>)}
                            </div>
                        )}

                        <div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4">
                            <div className="border border-gray-100 rounded-2xl overflow-hidden">
                                <p className="px-4 py-2.5 bg-gray-50 text-xs font-black text-ios-gray">교사별 횟수 (기존 = 이미 했거나 정해진 감독)</p>
                                <div className="max-h-[520px] overflow-y-auto">
                                    <table className="w-full text-xs font-bold">
                                        <thead className="text-ios-gray sticky top-0 bg-white"><tr>{['교사', '부서', '기존', '이번', '합계', '희망 요일'].map((h) => <th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr></thead>
                                        <tbody>
                                            {preview.stats.map((s) => (
                                                <tr key={s.id} className="border-t border-gray-50">
                                                    <td className="px-3 py-1.5 font-black text-[#1C1C1E]">{s.name}</td>
                                                    <td className="px-3 py-1.5 text-ios-gray">{s.department || '-'}</td>
                                                    <td className="px-3 py-1.5 tabular-nums text-ios-gray">{s.existing}</td>
                                                    <td className="px-3 py-1.5 tabular-nums">{s.assigned}</td>
                                                    <td className="px-3 py-1.5 tabular-nums font-black">{s.total}</td>
                                                    <td className="px-3 py-1.5 tabular-nums text-ios-gray">{s.hasPreference ? `${s.preferredHit}/${s.assigned}` : '-'}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                            <div className="border border-gray-100 rounded-2xl overflow-hidden">
                                <p className="px-4 py-2.5 bg-gray-50 text-xs font-black text-ios-gray">날짜별 감독 (확정 전 미리 보기)</p>
                                <div className="max-h-[520px] overflow-y-auto divide-y divide-gray-50">
                                    {byDate.map(([d, list]) => (
                                        <div key={d} className="flex gap-3 px-4 py-2 text-xs font-bold">
                                            <span className={`w-16 shrink-0 font-black ${['토', '일'].includes(weekdayOf(d)) ? 'text-ios-indigo' : 'text-[#1C1C1E]'}`}>{md(d)}({weekdayOf(d)})</span>
                                            <span className="flex flex-wrap gap-x-3 gap-y-1">
                                                {list.map((a) => (
                                                    <span key={a.unit_key} className={a.unfilled ? 'text-red-600' : ''}>
                                                        <span className="text-ios-gray">{unitLabel(a)} {hm(a.core_start)}{a.slots?.length > 1 ? `~${hm(a.core_end)}` : ''}</span>{' '}
                                                        {a.unfilled ? '배정 불가' : <><b className="text-[#1C1C1E]">{a.teacher_name}</b>{a.department ? <span className="text-ios-gray">({a.department})</span> : ''}{a.over_target ? <span className="text-amber-700">*</span> : ''}{a.fixed ? <span className="text-ios-gray">(그날 맡은 교사)</span> : ''}</>}
                                                    </span>
                                                ))}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                                <p className="px-4 py-2 text-[10px] font-bold text-ios-gray border-t border-gray-50">* 사람이 모자라 목표 횟수를 넘겨 채운 칸</p>
                            </div>
                        </div>
                    </section>
                )}
            </div>
        </div>
    );
}
