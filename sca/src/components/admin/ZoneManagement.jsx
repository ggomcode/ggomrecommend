import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import TimePickerPopover from '../common/TimePickerPopover';
import OperationManager from './OperationManager';
import AttendanceFinalizeCard from './AttendanceFinalizeCard';
import {
  Save, Layout, Box, Plus, Edit, Trash2,
  Clock, PlusCircle, CheckCircle2, ChevronRight,
  AlertCircle, Check, Layers, Zap, CalendarDays, Archive
} from 'lucide-react';

// ── 세션 묶음 규칙 (supabase_sca_kiosk.sql 의 sca.checkin_rules() 와 같은 값) ──
const ENTRY_LEAD_MIN = 130;   // 입실: 묶음 첫 세션 2시간 10분 전부터
const EXIT_GRACE_MIN = 10;    // 퇴실: 묶음 마지막 세션 종료 10분 후까지
const AUTO_BREAK_MAX = 60;    // 자동 묶기: 쉬는 시간 합계 60분 이하

const GROUP_COLORS = ['#5856D6', '#FF9500', '#34C759', '#007AFF', '#FF3B30', '#AF52DE', '#00C7BE', '#A2845E'];

const toMin = (t) => {
    if (!t) return null;
    const [h, m] = String(t).split(':').map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};
const fmtMin = (min) => {
    const prefix = min < 0 ? '전날 ' : '';
    const m = ((min % 1440) + 1440) % 1440;
    return `${prefix}${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const hasBadTime = (s) =>
    toMin(s.start_time) === null || toMin(s.end_time) === null || toMin(s.end_time) <= toMin(s.start_time);

// 세션들의 쉬는 시간 합계 (시작 시각 순, 겹치는 세션은 0분)
const sumBreaks = (list) => {
    const sorted = [...list].sort((a, b) => a.start - b.start);
    let total = 0;
    let curEnd = null;
    sorted.forEach(s => {
        if (curEnd !== null) total += Math.max(0, s.start - curEnd);
        curEnd = curEnd === null ? s.end : Math.max(curEnd, s.end);
    });
    return total;
};

// 묶음 미리보기: 묶음별 시간표 + 경고
const buildGroupPreview = (sessions, groups) => {
    const units = new Map();
    groups.forEach((g, idx) => units.set(`g${g.id}`, {
        key: `g${g.id}`, group: g, name: g.name, color: GROUP_COLORS[idx % GROUP_COLORS.length], sessions: []
    }));
    sessions.forEach(s => {
        const key = s.group_id && units.has(`g${s.group_id}`) ? `g${s.group_id}` : `s${s.id}`;
        if (!units.has(key)) units.set(key, { key, group: null, name: s.name || '세션', color: '#C7C7CC', sessions: [] });
        units.get(key).sessions.push({ ...s, start: toMin(s.start_time), end: toMin(s.end_time) });
    });

    const result = [...units.values()].map(u => {
        const warnings = [];
        u.sessions.forEach(s => {
            if (s.start === null || s.end === null) warnings.push(`'${s.name}' 세션의 시간이 비어 있습니다.`);
            else if (s.end <= s.start) warnings.push(`'${s.name}' 세션의 종료 시각이 시작보다 빠릅니다.`);
        });
        const valid = u.sessions.filter(s => s.start !== null && s.end !== null && s.end > s.start);
        if (valid.length === 0) return { ...u, empty: u.sessions.length === 0, invalid: u.sessions.length > 0, warnings };
        const start = Math.min(...valid.map(s => s.start));
        const end = Math.max(...valid.map(s => s.end));
        const breakTotal = sumBreaks(valid);
        if (u.group && breakTotal > AUTO_BREAK_MAX) {
            warnings.push(`쉬는 시간 합계가 ${breakTotal}분입니다. (권장 ${AUTO_BREAK_MAX}분 이하)`);
        }
        return {
            ...u, empty: false, invalid: false, start, end, breakTotal, warnings,
            entryOpen: start - ENTRY_LEAD_MIN,
            exitClose: end + EXIT_GRACE_MIN,
            sessions: [...u.sessions].sort((a, b) => (a.start ?? 0) - (b.start ?? 0)),
        };
    });

    // 다른 묶음의 세션이 이 묶음 시간 사이에 끼어 있거나 겹치는지
    result.forEach(u => {
        if (u.start === undefined) return;
        result.forEach(o => {
            if (o === u || o.start === undefined) return;
            const inside = o.sessions.some(s => s.start !== null && s.end !== null && s.start < u.end && s.end > u.start);
            if (inside) u.warnings.push(`'${o.name}'의 세션이 이 묶음 시간(${fmtMin(u.start)}~${fmtMin(u.end)}) 사이에 있습니다.`);
        });
    });

    return result.sort((a, b) => {
        const ka = a.start ?? Infinity;
        const kb = b.start ?? Infinity;
        return ka - kb;
    });
};

// 자동 묶기: 시작 순으로 이어 붙이되, 쉬는 시간 합계가 60분을 넘으면 새 묶음
const autoCluster = (sessions) => {
    const sorted = sessions
        .map(s => ({ ...s, start: toMin(s.start_time), end: toMin(s.end_time) }))
        .sort((a, b) => a.start - b.start);
    const clusters = [];
    let cur = null;
    sorted.forEach(s => {
        if (cur) {
            const gap = Math.max(0, s.start - cur.end);
            if (cur.breaks + gap <= AUTO_BREAK_MAX) {
                cur.items.push(s);
                cur.breaks += gap;
                cur.end = Math.max(cur.end, s.end);
                return;
            }
        }
        cur = { items: [s], breaks: 0, start: s.start, end: s.end };
        clusters.push(cur);
    });
    return clusters;
};

const autoGroupName = (startMin, used) => {
    const base = startMin < 12 * 60 ? '오전반' : startMin < 17 * 60 ? '오후반' : '저녁반';
    let name = base;
    let n = 2;
    while (used.has(name)) name = `${base} ${n++}`;
    used.add(name);
    return name;
};

const ZONE_KEY = 'scaSelectedZoneId';   // 메뉴를 옮겨도 고른 학습 공간 유지

const PAGE_META = {
    zones:    { title: '학습 공간 리스트', desc: '학습 공간(Zone)을 추가·이름 변경·삭제합니다.' },
    calendar: { title: '운영 캘린더', desc: '학습 공간별로 날짜마다 운영하는 세션과 휴무일을 달력으로 봅니다.' },
    schedule: { title: '학습 일정·세션 관리', desc: '운영 기간, 세션 시간과 묶음, 요일별 운영 세션, 날짜별 예외를 정합니다.' },
    finalize: { title: '출결 확정 기록', desc: '하루가 끝나면 그날 출결을 확정해 통계가 흔들리지 않게 합니다.' },
};

// onPickDate: 운영 캘린더에서 날짜를 누르면 호출 / pickedDate: 그 날짜 (학습 일정·세션 관리 화면에서 예외 등록에 넣음)
const ZoneManagement = ({ mode = 'zones', onPickDate = null, pickedDate = null }) => {
    const meta = PAGE_META[mode] || PAGE_META.zones;
    const HeaderIcon = mode === 'calendar' ? CalendarDays : mode === 'schedule' ? Clock : mode === 'finalize' ? Archive : Box;
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(null);
    const [success, setSuccess] = useState(false);
    
    // Zone & Session States
    const [zones, setZones] = useState([]);
    const [selectedZoneId, setSelectedZoneId] = useState(null);
    const [sessions, setSessions] = useState([]);
    const [groups, setGroups] = useState([]);
    const [dirty, setDirty] = useState(false);
    // 세션·묶음이 바뀌면 증가 → 아래 요일 설정·예외 등록이 새 세션 목록을 다시 읽음
    const [sessionsVersion, setSessionsVersion] = useState(0);
    const bumpSessions = () => setSessionsVersion(v => v + 1);

    useEffect(() => {
        fetchZones();
    }, []);

    useEffect(() => {
        if (selectedZoneId) {
            sessionStorage.setItem(ZONE_KEY, String(selectedZoneId));
            if (mode === 'schedule') fetchZoneSessions(selectedZoneId);
        }
    }, [selectedZoneId]);

    const fetchZones = async () => {
        setLoading(true);
        try {
            const { data, error } = await supabase
                .from('zones')
                .select('*')
                .eq('is_active', true)
                .order('created_at', { ascending: true });
            
            if (error) throw error;
            
            setZones(data || []);
            if (data && data.length > 0) {
                const saved = Number(sessionStorage.getItem(ZONE_KEY));
                setSelectedZoneId(data.some(z => z.id === saved) ? saved : data[0].id);
            }
        } catch (err) {
            console.error('Error fetching zones:', err);
            setError('공간 정보를 불러오는 중 오류가 발생했습니다.');
        } finally {
            setLoading(false);
        }
    };

    const fetchZoneSessions = async (zoneId) => {
        try {
            const { data, error } = await supabase
                .from('sessions')
                .select('*')
                .is('one_off_date', null)
                .eq('zone_id', zoneId)
                .order('start_time', { ascending: true });
            
            if (error) throw error;
            setSessions(data || []);
            setDirty(false);
            await fetchGroups(zoneId);
        } catch (err) {
            console.error('Error fetching sessions:', err);
            setError('세션 정보를 불러오는 중 오류가 발생했습니다.');
        }
    };

    const fetchGroups = async (zoneId) => {
        const { data, error } = await supabase
            .from('session_groups')
            .select('*')
            .eq('zone_id', zoneId)
            .order('sort_order', { ascending: true })
            .order('id', { ascending: true });
        if (error) {
            console.error('Error fetching session groups:', error);
            setError('세션 묶음 정보를 불러오지 못했습니다.');
            return;
        }
        setGroups(data || []);
    };

    // --- Zone Actions ---
    const addZone = async () => {
        const name = prompt('새 학습 공간의 이름을 입력하세요 (예: 제2학습실):');
        if (!name) return;

        setSaving(true);
        try {
            const { data, error } = await supabase
                .from('zones')
                .insert([{ 
                    name, 
                    settings: { points: [{ lat: 37.5665, lng: 126.9780, name: '기본 지점' }], radius: 100 } 
                }])
                .select()
                .single();
            
            if (error) throw error;
            setZones([...zones, data]);
            setSelectedZoneId(data.id);
        } catch (err) {
            alert('공간 추가 실패: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const renameZone = async (id, currentName) => {
        const name = prompt('학습 공간의 이름을 수정하세요:', currentName);
        if (!name || name === currentName) return;

        setSaving(true);
        try {
            const { error } = await supabase
                .from('zones')
                .update({ name })
                .eq('id', id);
            
            if (error) throw error;
            setZones(zones.map(z => z.id === id ? { ...z, name } : z));
        } catch (err) {
            alert('이름 수정 실패: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    const deleteZone = async (id) => {
        if (!confirm('정말 이 공간을 삭제하시겠습니까? 관련 세션 및 좌석 데이터가 모두 삭제됩니다!')) return;

        setSaving(true);
        try {
            const { error } = await supabase
                .from('zones')
                .delete()
                .eq('id', id);
            
            if (error) throw error;
            const updated = zones.filter(z => z.id !== id);
            setZones(updated);
            if (updated.length > 0) setSelectedZoneId(updated[0].id);
            else setSelectedZoneId(null);
        } catch (err) {
            alert('공간 삭제 실패: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    // --- Session Actions ---
    const addSession = async () => {
        if (!selectedZoneId) return;
        const name = prompt('세션 이름을 입력하세요 (예: 3차시):');
        if (!name) return;

        try {
            const { data, error } = await supabase
                .from('sessions')
                .insert([{ 
                    zone_id: selectedZoneId, 
                    name, 
                    start_time: '09:00:00', 
                    end_time: '12:00:00' 
                }])
                .select()
                .single();
            
            if (error) throw error;
            setSessions([...sessions, data]);
            bumpSessions();
        } catch (err) {
            alert('세션 추가 실패');
        }
    };

    const deleteSession = async (id) => {
        if (!confirm('정말 삭제하시겠습니까?')) return;
        const { error } = await supabase.from('sessions').delete().eq('id', id);
        if (error) alert('삭제 실패');
        else { setSessions(sessions.filter(s => s.id !== id)); bumpSessions(); }
    };

    const updateSessionField = (id, field, value) => {
        setSessions(sessions.map(s => s.id === id ? { ...s, [field]: value } : s));
        setDirty(true);
    };

    // --- Session Group Actions ---
    const groupErrorMessage = (err) =>
        err?.code === '23505' ? '같은 이름의 묶음이 이미 있습니다.' : (err?.message || '알 수 없는 오류');

    const addGroup = async () => {
        if (!selectedZoneId) return;
        const name = prompt('새 세션 묶음 이름을 입력하세요 (예: 오전반, 점심반, 저녁반):');
        if (!name || !name.trim()) return;
        const { data, error } = await supabase
            .from('session_groups')
            .insert([{ zone_id: selectedZoneId, name: name.trim(), sort_order: groups.length }])
            .select()
            .single();
        if (error) return alert('묶음 추가 실패: ' + groupErrorMessage(error));
        setGroups([...groups, data]);
        bumpSessions();
    };

    const renameGroup = async (group) => {
        const name = prompt('묶음 이름을 수정하세요:', group.name);
        if (!name || !name.trim() || name.trim() === group.name) return;
        const { error } = await supabase.from('session_groups').update({ name: name.trim() }).eq('id', group.id);
        if (error) return alert('이름 수정 실패: ' + groupErrorMessage(error));
        setGroups(groups.map(g => g.id === group.id ? { ...g, name: name.trim() } : g));
        bumpSessions();
    };

    const deleteGroup = async (group) => {
        if (!confirm(`'${group.name}' 묶음을 삭제할까요?\n세션은 삭제되지 않고 '묶음 없음(단독)'으로 바뀝니다.`)) return;
        const { error } = await supabase.from('session_groups').delete().eq('id', group.id);
        if (error) return alert('묶음 삭제 실패: ' + groupErrorMessage(error));
        setGroups(groups.filter(g => g.id !== group.id));
        setSessions(sessions.map(s => s.group_id === group.id ? { ...s, group_id: null } : s));
        bumpSessions();
    };

    const autoGroup = async () => {
        if (!selectedZoneId || sessions.length === 0) return;
        const bad = sessions.find(hasBadTime);
        if (bad) return alert(`'${bad.name}' 세션의 시작/종료 시각을 먼저 확인하세요.`);
        if (!confirm(
            `세션 시간을 기준으로 묶음을 새로 만듭니다.\n` +
            `· 쉬는 시간 합계가 ${AUTO_BREAK_MAX}분 이하인 연속 세션을 하나로 묶습니다.\n` +
            `· 기존 묶음은 지워지고, 화면의 세션 변경 사항도 함께 저장됩니다.\n\n계속할까요?`
        )) return;

        setSaving(true);
        try {
            const { error: delError } = await supabase.from('session_groups').delete().eq('zone_id', selectedZoneId);
            if (delError) throw delError;

            const clusters = autoCluster(sessions);
            const used = new Set();
            const groupOf = new Map();       // 세션 id → 묶음 id
            const created = [];
            for (const [idx, c] of clusters.entries()) {
                if (c.items.length < 2) continue;   // 혼자인 세션은 단독
                const { data, error } = await supabase
                    .from('session_groups')
                    .insert([{ zone_id: selectedZoneId, name: autoGroupName(c.start, used), sort_order: idx }])
                    .select()
                    .single();
                if (error) throw error;
                created.push(data);
                c.items.forEach(s => groupOf.set(s.id, data.id));
            }

            const updated = sessions.map(s => ({ ...s, group_id: groupOf.get(s.id) ?? null }));
            await persistSessions(updated);
            setGroups(created);
            setSessions(updated);
            setDirty(false);
            bumpSessions();
            setSuccess(true);
            setTimeout(() => setSuccess(false), 2000);
        } catch (err) {
            console.error('Auto group error:', err);
            alert('자동 묶기 실패: ' + groupErrorMessage(err));
            await fetchZoneSessions(selectedZoneId);
        } finally {
            setSaving(false);
        }
    };

    const persistSessions = async (list) => {
        if (list.length === 0) return;
        const { error } = await supabase.from('sessions').upsert(
            list.map(s => ({
                id: s.id,
                zone_id: selectedZoneId,
                name: s.name,
                start_time: s.start_time,
                end_time: s.end_time,
                group_id: s.group_id ?? null
            }))
        );
        if (error) throw error;
    };

    const handleSave = async () => {
        if (!selectedZoneId) return;
        setSaving(true);
        setSuccess(false);

        try {
            const bad = sessions.find(hasBadTime);
            if (bad) throw new Error(`'${bad.name}' 세션의 종료 시각이 시작보다 빠르거나 비어 있습니다.`);
            await persistSessions(sessions);
            setDirty(false);
            bumpSessions();
            setSuccess(true);
            setTimeout(() => setSuccess(false), 2000);
        } catch (err) {
            console.error('Save error:', err);
            setError('저장 중 오류가 발생했습니다: ' + err.message);
            setTimeout(() => setError(null), 3000);
        } finally {
            setSaving(false);
        }
    };

    const groupPreview = buildGroupPreview(sessions, groups);
    const groupColor = (groupId) => {
        const idx = groups.findIndex(g => g.id === groupId);
        return idx >= 0 ? GROUP_COLORS[idx % GROUP_COLORS.length] : '#C7C7CC';
    };

    // 세션·세션 묶음 편집 영역 (학습 일정·세션 관리 화면에서 운영 기간 아래에 들어감)
    const sessionEditor = selectedZoneId && mode === 'schedule' && (
        <div className="bg-white rounded-[6px] border border-gray-100 p-6 shadow-xs space-y-8">
                            {/* Session Management Section */}
                            <section className="space-y-6 animate-fade-in">
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-3">
                                        <Clock className="w-5 h-5 text-ios-emerald" />
                                        <h3 className="text-lg font-black text-[#1C1C1E]">[{zones.find(z => z.id === selectedZoneId)?.name}] 세션 및 시간표</h3>
                                    </div>
                                    <button 
                                        onClick={addSession}
                                        className="flex items-center gap-2 px-4 py-2 bg-[#1C1C1E] text-white rounded-lg text-xs font-bold shadow-lg hover:shadow-xl transition-all ios-tap"
                                    >
                                        <PlusCircle className="w-4 h-4" /> 세션 추가
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 gap-3">
                                    {sessions.length === 0 ? (
                                        <div className="p-12 text-center bg-gray-50 border border-dashed border-gray-200 rounded-2xl">
                                            <p className="text-sm font-bold text-ios-gray">등록된 세션이 없습니다. '세션 추가'를 클릭하세요.</p>
                                        </div>
                                    ) : (
                                        sessions.map((session, sIdx) => (
                                            <div key={session.id} className="group flex items-center justify-between bg-white border border-gray-100 p-5 rounded-2xl hover:shadow-md transition-all">
                                                <div className="flex items-center gap-6 flex-1">
                                                    <div className="w-8 h-8 rounded-full bg-gray-50 flex items-center justify-center text-[11px] font-black text-ios-gray border border-gray-100">
                                                        {sIdx + 1}
                                                    </div>
                                                    <div className="w-40">
                                                        <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest mb-1 block">세션 이름</label>
                                                        <input 
                                                            type="text" 
                                                            value={session.name || ''}
                                                            onChange={(e) => updateSessionField(session.id, 'name', e.target.value)}
                                                            className="text-sm font-black text-[#1C1C1E] bg-transparent border-none p-0 focus:ring-0 w-full"
                                                        />
                                                    </div>
                                                    <div className="flex items-center gap-4">
                                                        <div>
                                                            <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest mb-1 block">시작</label>
                                                            <TimePickerPopover
                                                                label={`${session.name || '세션'} 시작 시간`}
                                                                value={session.start_time}
                                                                onChange={(v) => updateSessionField(session.id, 'start_time', v)}
                                                            />
                                                        </div>
                                                        <ChevronRight className="w-4 h-4 text-gray-300 mt-4" />
                                                        <div>
                                                            <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest mb-1 block">종료</label>
                                                            <TimePickerPopover
                                                                label={`${session.name || '세션'} 종료 시간`}
                                                                value={session.end_time}
                                                                onChange={(v) => updateSessionField(session.id, 'end_time', v)}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div className="ml-auto">
                                                        <label className="text-[9px] font-black text-ios-gray uppercase tracking-widest mb-1 block">세션 묶음</label>
                                                        <div className="flex items-center gap-2">
                                                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: groupColor(session.group_id) }} />
                                                            <select
                                                                value={session.group_id ?? ''}
                                                                onChange={(e) => updateSessionField(session.id, 'group_id', e.target.value ? Number(e.target.value) : null)}
                                                                className="text-sm font-black text-[#1C1C1E] bg-gray-50 border border-gray-100 rounded-lg px-2 py-1 focus:ring-0 focus:border-ios-indigo"
                                                            >
                                                                <option value="">묶음 없음 (단독)</option>
                                                                {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                                                            </select>
                                                        </div>
                                                    </div>
                                                </div>
                                                <button onClick={() => deleteSession(session.id)} className="p-2.5 text-ios-gray hover:text-ios-rose hover:bg-ios-rose/5 rounded-xl transition-all opacity-0 group-hover:opacity-100">
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </section>

                            <hr className="border-gray-100" />
                            {/* Session Group Section */}
                            <section className="space-y-6 animate-fade-in">
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-3">
                                        <Layers className="w-5 h-5 text-ios-indigo" />
                                        <h3 className="text-lg font-black text-[#1C1C1E]">세션 묶음 (입·퇴실 단위)</h3>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={autoGroup}
                                            disabled={saving || sessions.length === 0}
                                            className="flex items-center gap-2 px-4 py-2 bg-ios-amber text-white rounded-lg text-xs font-bold shadow-lg hover:shadow-xl transition-all ios-tap disabled:opacity-40"
                                        >
                                            <Zap className="w-4 h-4" /> 자동 묶기
                                        </button>
                                        <button
                                            onClick={addGroup}
                                            className="flex items-center gap-2 px-4 py-2 bg-[#1C1C1E] text-white rounded-lg text-xs font-bold shadow-lg hover:shadow-xl transition-all ios-tap"
                                        >
                                            <PlusCircle className="w-4 h-4" /> 묶음 추가
                                        </button>
                                    </div>
                                </div>

                                <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4 text-xs font-bold text-ios-gray leading-relaxed space-y-1">
                                    <p>· 같은 묶음의 세션은 <b className="text-[#1C1C1E]">한 번 입실해서 마지막 세션까지 이용</b>하는 단위입니다. 묶음이 없는 세션은 그 세션 하나가 한 묶음입니다.</p>
                                    <p>· 입실: 첫 세션 시작 <b className="text-[#1C1C1E]">2시간 10분 전</b>부터 마지막 세션 종료 전까지 / 퇴실: 마지막 세션 종료 <b className="text-[#1C1C1E]">10분 후</b>까지</p>
                                    <p>· 입실·퇴실 중 하나라도 빠지면 그 묶음 전체가 무효입니다. 이용 시간은 세션 시간 안에서만 세고, 쉬는 시간은 뺍니다.</p>
                                    <p>· 자동 묶기: 쉬는 시간 합계가 {AUTO_BREAK_MAX}분 이하인 연속 세션을 하나로 묶습니다. 그날 운영하지 않는 세션(아래 요일 설정·날짜별 예외)은 그날 묶음에서 빠집니다.</p>
                                </div>

                                {dirty && (
                                    <div className="flex items-center gap-2 bg-ios-amber/10 px-4 py-3 rounded-xl border border-ios-amber/20 text-ios-amber font-bold text-xs">
                                        <AlertCircle className="w-4 h-4" /> 저장하지 않은 변경 사항이 있습니다. 미리보기는 화면 기준이며, 아래 저장 버튼을 눌러야 실제로 반영됩니다.
                                    </div>
                                )}

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {groupPreview.length === 0 && (
                                        <div className="md:col-span-2 p-12 text-center bg-gray-50 border border-dashed border-gray-200 rounded-2xl">
                                            <p className="text-sm font-bold text-ios-gray">세션을 먼저 추가하세요.</p>
                                        </div>
                                    )}
                                    {groupPreview.map(u => (
                                        <div key={u.key} className="bg-white border border-gray-100 rounded-2xl p-5 shadow-xs" style={{ borderLeft: `4px solid ${u.color}` }}>
                                            <div className="flex items-start justify-between mb-3">
                                                <div>
                                                    <span className="text-[10px] font-black uppercase tracking-widest text-ios-gray">
                                                        {u.group ? '세션 묶음' : '단독 세션'}
                                                    </span>
                                                    <h4 className="text-base font-black text-[#1C1C1E]">{u.name}</h4>
                                                </div>
                                                {u.group && (
                                                    <div className="flex items-center gap-1">
                                                        <button onClick={() => renameGroup(u.group)} className="p-1.5 hover:bg-gray-50 rounded-md text-ios-gray hover:text-[#1C1C1E]" title="이름 수정"><Edit className="w-3.5 h-3.5" /></button>
                                                        <button onClick={() => deleteGroup(u.group)} className="p-1.5 hover:bg-gray-50 rounded-md text-ios-gray hover:text-ios-rose" title="묶음 삭제"><Trash2 className="w-3.5 h-3.5" /></button>
                                                    </div>
                                                )}
                                            </div>

                                            {u.empty && (
                                                <p className="text-xs font-bold text-ios-gray">아직 이 묶음에 속한 세션이 없습니다. 위 세션 목록의 '세션 묶음'에서 선택하세요.</p>
                                            )}
                                            {u.start !== undefined && (
                                                <>
                                                    <div className="flex flex-wrap gap-1.5 mb-3">
                                                        {u.sessions.map(s => (
                                                            <span key={s.id} className="text-[11px] font-bold bg-gray-50 border border-gray-100 rounded-md px-2 py-0.5 text-[#1C1C1E]">
                                                                {s.name} {s.start !== null && s.end !== null ? `${fmtMin(s.start)}~${fmtMin(s.end)}` : ''}
                                                            </span>
                                                        ))}
                                                    </div>
                                                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                                                        <dt className="font-bold text-ios-gray">입실 가능</dt>
                                                        <dd className="font-black text-[#1C1C1E]">{fmtMin(u.entryOpen)} ~ {fmtMin(u.end)}</dd>
                                                        <dt className="font-bold text-ios-gray">세션 시간</dt>
                                                        <dd className="font-black text-[#1C1C1E]">{fmtMin(u.start)} ~ {fmtMin(u.end)}</dd>
                                                        <dt className="font-bold text-ios-gray">퇴실 마감</dt>
                                                        <dd className="font-black text-[#1C1C1E]">{fmtMin(u.exitClose)}</dd>
                                                        <dt className="font-bold text-ios-gray">쉬는 시간 합계</dt>
                                                        <dd className="font-black text-[#1C1C1E]">{u.breakTotal}분</dd>
                                                    </dl>
                                                </>
                                            )}

                                            {u.warnings.length > 0 && (
                                                <div className="mt-3 space-y-1">
                                                    {u.warnings.map((w, i) => (
                                                        <p key={i} className="flex items-start gap-1.5 text-[11px] font-bold text-ios-amber">
                                                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" /> {w}
                                                        </p>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </section>
            {/* 세션 저장 (다른 영역처럼 이 영역만 따로 저장) */}
            <div className="flex items-center justify-end gap-3 pt-2 border-t border-gray-100">
                {success && (
                    <span className="flex items-center gap-1.5 text-ios-emerald font-black text-xs animate-fade-in">
                        <Check className="w-4 h-4" /> 저장되었습니다
                    </span>
                )}
                <button
                    onClick={handleSave}
                    disabled={saving}
                    className={`px-5 py-2.5 rounded-[8px] text-[11px] font-black uppercase tracking-widest flex items-center gap-2 shadow-md transition-all active:scale-95 disabled:opacity-50 ${
                        success ? 'bg-ios-emerald text-white' : dirty ? 'bg-ios-amber text-white' : 'bg-[#1C1C1E] text-white hover:bg-gray-800'
                    }`}
                >
                    {saving ? <div className="w-3.5 h-3.5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                        : success ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                    세션 저장하기
                </button>
            </div>
        </div>
    );

    if (loading) {
        return (
            <div className="h-full flex flex-col items-center justify-center bg-white rounded-t-[6px]">
                <div className="w-10 h-10 border-4 border-ios-indigo/20 border-t-ios-indigo rounded-full animate-spin mb-4" />
                <p className="text-sm font-bold text-ios-gray">공간 정보를 불러오는 중...</p>
            </div>
        );
    }

    return (
        <div className="bg-white rounded-t-[6px] h-full flex flex-col overflow-hidden animate-spring-up">
            <div className="flex-1 overflow-y-auto p-8 pb-32">
                <div className="max-w-4xl mx-auto space-y-12">
                    
                    {/* Header Summary */}
                    <div className="flex items-center justify-between bg-gray-50/50 p-6 rounded-2xl border border-gray-100">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-xl bg-[#1C1C1E] flex items-center justify-center shadow-lg">
                                <HeaderIcon className="w-6 h-6 text-white" />
                            </div>
                            <div>
                                <h2 className="text-2xl font-black text-[#1C1C1E] tracking-tight">{meta.title}</h2>
                                <p className="text-sm text-ios-gray font-bold">{meta.desc}</p>
                            </div>
                        </div>
                        {error && (
                            <div className="flex items-center gap-2 bg-ios-rose/10 px-4 py-2 rounded-lg border border-ios-rose/20 text-ios-rose font-bold text-xs animate-shake">
                                <AlertCircle className="w-4 h-4" /> {error}
                            </div>
                        )}
                    </div>

                    {/* Zone picker (일정·세션 화면: 공간이 2개 이상일 때만) */}
                    {mode !== 'zones' && zones.length > 1 && (
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-black text-ios-gray mr-1">학습 공간</span>
                            {zones.map(zone => (
                                <button
                                    key={zone.id}
                                    onClick={() => setSelectedZoneId(zone.id)}
                                    className={`px-4 py-2 rounded-lg text-xs font-black border transition-all ios-tap ${
                                        selectedZoneId === zone.id
                                        ? 'bg-ios-indigo text-white border-ios-indigo shadow-md'
                                        : 'bg-white text-[#1C1C1E] border-gray-200 hover:border-gray-300'
                                    }`}
                                >
                                    {zone.name}
                                </button>
                            ))}
                        </div>
                    )}
                    {mode !== 'zones' && zones.length === 0 && (
                        <div className="p-12 text-center bg-gray-50 border border-dashed border-gray-200 rounded-2xl">
                            <p className="text-sm font-bold text-ios-gray">먼저 '학습 공간 리스트'에서 학습 공간을 추가하세요.</p>
                        </div>
                    )}

                    {/* Zone Management Section */}
                    {mode === 'zones' && (
                    <section className="space-y-6">
                        <div className="flex items-center justify-between mb-2">
                            <div className="flex items-center gap-3">
                                <Layout className="w-5 h-5 text-ios-amber" />
                                <h3 className="text-lg font-black text-[#1C1C1E]">학습 공간 리스트</h3>
                            </div>
                            <button 
                                onClick={addZone}
                                className="flex items-center gap-2 px-4 py-2 bg-[#1C1C1E] text-white rounded-lg text-xs font-bold shadow-lg hover:shadow-xl transition-all ios-tap"
                            >
                                <Plus className="w-4 h-4" /> 공간 추가
                            </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {zones.map(zone => (
                                <div 
                                    key={zone.id}
                                    onClick={() => setSelectedZoneId(zone.id)}
                                    className={`relative p-5 rounded-2xl border-2 transition-all cursor-pointer group ${
                                        selectedZoneId === zone.id 
                                        ? 'bg-ios-indigo/5 border-ios-indigo shadow-md' 
                                        : 'bg-white border-gray-100 hover:border-gray-200'
                                    }`}
                                >
                                    <div className="flex flex-col gap-1">
                                        <div className="flex items-start justify-between">
                                            <span className={`text-[10px] font-black uppercase tracking-widest ${selectedZoneId === zone.id ? 'text-ios-indigo' : 'text-ios-gray'}`}>
                                                ZONE #{zone.id}
                                            </span>
                                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                <button onClick={(e) => { e.stopPropagation(); renameZone(zone.id, zone.name); }} className="p-1.5 hover:bg-white rounded-md text-ios-gray hover:text-[#1C1C1E] shadow-xs"><Edit className="w-3 h-3" /></button>
                                                <button onClick={(e) => { e.stopPropagation(); deleteZone(zone.id); }} className="p-1.5 hover:bg-white rounded-md text-ios-gray hover:text-ios-rose shadow-xs"><Trash2 className="w-3 h-3" /></button>
                                            </div>
                                        </div>
                                        <h4 className="text-lg font-black text-[#1C1C1E]">{zone.name}</h4>
                                        <div className="flex items-center gap-2 mt-2">
                                            <div className={`w-1.5 h-1.5 rounded-full ${selectedZoneId === zone.id ? 'bg-ios-indigo animate-pulse' : 'bg-gray-300'}`} />
                                            <span className="text-[11px] font-bold text-ios-gray">
                                                {selectedZoneId === zone.id ? '현재 선택됨' : '선택하려면 클릭'}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <p className="text-xs font-bold text-ios-gray">· 각 공간의 운영 기간·세션·요일·예외는 왼쪽 메뉴 '학습 일정 → 학습 일정·세션 관리'에서 정하고, '운영 캘린더'에서 한눈에 봅니다.</p>
                    </section>
                    )}

                    {selectedZoneId && mode === 'calendar' && (
                        <section className="space-y-6 animate-fade-in">
                            <div className="space-y-2">
                                <div className="flex items-center gap-3">
                                    <CalendarDays className="w-5 h-5 text-ios-indigo shrink-0" />
                                    <h3 className="text-lg font-black text-[#1C1C1E] leading-tight">[{zones.find(z => z.id === selectedZoneId)?.name}] 운영 일정</h3>
                                </div>
                                <p className="text-xs font-bold text-ios-gray leading-relaxed pl-8">
                                    날짜별 운영 세션, 휴무일, 세션 조정을 한눈에 봅니다. 날짜를 누르면 '학습 일정·세션 관리'의 날짜별 예외 등록으로 이동합니다.
                                </p>
                            </div>
                            <OperationManager embedded view="calendar" zoneId={selectedZoneId} onPickDate={onPickDate} />
                        </section>
                    )}

                    {selectedZoneId && mode === 'schedule' && (
                        <section className="space-y-6 animate-fade-in">
                            <div className="space-y-2">
                                <div className="flex items-center gap-3">
                                    <CalendarDays className="w-5 h-5 text-ios-indigo shrink-0" />
                                    <h3 className="text-lg font-black text-[#1C1C1E] leading-tight">[{zones.find(z => z.id === selectedZoneId)?.name}] 학습 일정·세션</h3>
                                </div>
                                <p className="text-xs font-bold text-ios-gray leading-relaxed pl-8">
                                    위에서부터 운영 기간 → 세션 시간과 묶음 → 요일별 운영 세션 → 날짜별 예외 순서로 정합니다. 각 영역의 저장 버튼으로 따로 저장됩니다.
                                </p>
                            </div>
                            <OperationManager
                                embedded
                                view="settings"
                                zoneId={selectedZoneId}
                                sessionsVersion={sessionsVersion}
                                pickedDate={pickedDate}
                                sessionsSlot={sessionEditor}
                            />
                        </section>
                    )}

                    {selectedZoneId && mode === 'finalize' && (
                        <section className="space-y-6 animate-fade-in">
                            <AttendanceFinalizeCard key={selectedZoneId} zoneId={selectedZoneId} />
                        </section>
                    )}
                </div>
            </div>

        </div>
    );
};

export default ZoneManagement;
