import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import TimePickerPopover from '../common/TimePickerPopover';
import ApplyLinkModal from './ApplyLinkModal';

// 운영 기간의 학기 (지정 안 됐으면 1·2번째 기간 = 1학기, 그 뒤 = 2학기)
const semesterOf = (q) => q.semester ?? (q.quarter <= 2 ? 1 : 2);
const quarterLabel = (q) => (q.quarter_name || '').trim() || `${q.quarter}번 기간`;

// 운영 기간 · 사전 신청 기간 확인 (서버도 같은 규칙으로 한 번 더 확인)
//   · 운영 기간끼리 겹치면 안 됨  · 사전 신청 기간은 시작·마감을 모두 넣고 그 운영 기간이 시작하기 전에 끝나야 함
function checkQuarterDates(list) {
    const errs = [];
    const dated = list.filter(q => q.start_date && q.end_date);
    list.forEach(q => {
        if ((q.start_date && !q.end_date) || (!q.start_date && q.end_date)) errs.push(`${quarterLabel(q)}: 시작일과 끝나는 날을 모두 넣으세요.`);
        if (q.start_date && q.end_date && q.end_date < q.start_date) errs.push(`${quarterLabel(q)}: 끝나는 날이 시작일보다 앞입니다.`);
        const as = q.apply_start || '', ae = q.apply_end || '';
        if (!!as !== !!ae) errs.push(`${quarterLabel(q)}: 사전 신청 시작일과 마감일을 모두 넣으세요.`);
        if (as && ae) {
            if (ae < as) errs.push(`${quarterLabel(q)}: 사전 신청 마감일이 시작일보다 앞입니다.`);
            if (!q.start_date) errs.push(`${quarterLabel(q)}: 사전 신청을 받으려면 운영 기간 날짜를 먼저 넣으세요.`);
            else if (ae >= q.start_date) errs.push(`${quarterLabel(q)}: 사전 신청은 운영 기간이 시작하기 전(${q.start_date} 이전)에 끝나야 합니다.`);
        }
    });
    for (let i = 0; i < dated.length; i++) for (let j = i + 1; j < dated.length; j++) {
        const a = dated[i], b = dated[j];
        if (a.start_date <= b.end_date && b.start_date <= a.end_date) errs.push(`운영 기간이 겹칩니다: ${quarterLabel(a)}(${a.start_date}~${a.end_date}) · ${quarterLabel(b)}(${b.start_date}~${b.end_date})`);
    }
    return errs;
}
import { 
    Calendar as CalendarIcon, 
    ChevronLeft, 
    ChevronRight, 
    Plus, 
    Trash2, 
    Save, 
    AlertCircle, 
    Clock, 
    Sun, 
    Moon, 
    Coffee, 
    BookOpen,
    SlidersHorizontal
} from 'lucide-react';
import { 
    format, 
    addMonths, 
    subMonths, 
    startOfMonth, 
    endOfMonth, 
    startOfWeek, 
    endOfWeek, 
    isSameMonth, 
    isSameDay, 
    addDays, 
    eachDayOfInterval, 
    isWithinInterval,
    parseISO
} from 'date-fns';
import { ko } from 'date-fns/locale';

// embedded: '학습 공간/일정' 화면 안에 들어갈 때 (공간 선택은 바깥 화면이 담당, zoneId 로 전달)
// sessionsVersion: 바깥 화면에서 세션이 추가·삭제·저장되면 증가 → 운영 요일 표 갱신
// view: 'all'(캘린더+설정) | 'calendar'(운영 캘린더 메뉴) | 'settings'(학습 일정·세션 관리 메뉴)
// onPickDate: 캘린더에서 날짜를 누르면 호출 (운영 캘린더 → 예외 등록 화면으로 이동)
// pickedDate: { date } 가 바뀌면 그 날짜를 예외 등록에 넣고 그 영역으로 스크롤
// sessionsSlot: 'settings' 에서 운영 기간과 요일 설정 사이에 넣을 세션 편집 영역
const OperationManager = ({
    embedded = false, zoneId: zoneIdProp = null, sessionsVersion = 0,
    view = 'all', onPickDate = null, pickedDate = null, sessionsSlot = null,
}) => {
    const showCalendar = view !== 'settings';
    const showSettings = view !== 'calendar';
    const exceptionRef = useRef(null);
    const handledPickRef = useRef(null);
    const [currentMonth, setCurrentMonth] = useState(new Date());
    const [zones, setZones] = useState([]);
    const [selectedZoneId, setSelectedZoneId] = useState(null);
    const [quarters, setQuarters] = useState([]);
    const [defaults, setDefaults] = useState([]);
    const [exceptions, setExceptions] = useState([]);
    const [overrides, setOverrides] = useState([]);          // 날짜별 세션 조정 (session_date_overrides)
    const [overridesMissing, setOverridesMissing] = useState(false);
    const [adjustChecks, setAdjustChecks] = useState({});    // 세션 조정 폼: 세션 id → 운영 여부
    const [savingAdjust, setSavingAdjust] = useState(false);
    const [oneOffs, setOneOffs] = useState([]);              // 특별 세션 (그 날짜 하루만, sessions.one_off_date)
    const [groupNames, setGroupNames] = useState({});        // 세션 묶음 id → 이름
    const [newOneOff, setNewOneOff] = useState({ name: '', start: '21:00:00', end: '22:00:00', dutySeparate: false });
    const [savingOneOff, setSavingOneOff] = useState(false);
    const [sessions, setSessions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [savingQuarters, setSavingQuarters] = useState(false);
    const [savingDefaults, setSavingDefaults] = useState(false);
    const [showWeekends, setShowWeekends] = useState(false); 
    const [preApply, setPreApply] = useState(false);          // 사전 신청 사용 (configs.pre_apply)
    const [linkQuarter, setLinkQuarter] = useState(null);     // 사전 신청 링크 창

    const [newException, setNewException] = useState({
        date: format(new Date(), 'yyyy-MM-dd'),
        reason: '',
        is_closed: true,
        kind: 'closed'          // 'closed' 전체 휴무 | 'adjust' 세션 조정
    });

    const [academicYear, setAcademicYear] = useState(new Date().getFullYear());
    const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());

    useEffect(() => {
        if (embedded) return;
        fetchInitialData();
    }, [embedded]);

    useEffect(() => {
        if (embedded && zoneIdProp) setSelectedZoneId(zoneIdProp);
    }, [embedded, zoneIdProp]);

    const fetchInitialData = async () => {
        const { data } = await supabase.from('zones').select('*').eq('is_active', true).order('created_at', { ascending: true });
        if (data && data.length > 0) {
            setZones(data);
            setSelectedZoneId(data[0].id);
        }
    };

    useEffect(() => {
        if (selectedZoneId) {
            fetchData(academicYear, selectedZoneId);
        }
    }, [academicYear, selectedZoneId]);

    // 세션이 추가·삭제·저장되면 세션 목록만 다시 읽음 (다른 영역의 저장 전 수정 내용은 유지)
    useEffect(() => {
        if (sessionsVersion && selectedZoneId) refreshSessions(selectedZoneId);
    }, [sessionsVersion]); // eslint-disable-line react-hooks/exhaustive-deps

    const refreshSessions = async (zoneId) => {
        const { data } = await supabase.from('sessions').select('*').eq('zone_id', zoneId).order('start_time', { ascending: true });
        const all = data || [];
        const regular = all.filter(s => !s.one_off_date);
        const ids = new Set(regular.map(s => s.id));
        setOneOffs(all.filter(s => s.one_off_date));
        setSessions(regular);
        setDefaults(prev => prev.map(d => ({ ...d, active_session_ids: (d.active_session_ids || []).filter(id => ids.has(id)) })));
        const { data: gData } = await supabase.from('session_groups').select('id, name').eq('zone_id', zoneId);
        setGroupNames(Object.fromEntries((gData || []).map(g => [g.id, g.name])));
    };

    const fetchData = async (year, zoneId) => {
        setLoading(true);
        const [qData, eData, sData, oData] = await Promise.all([
            supabase.from('operation_quarters')
                .select('*')
                .eq('academic_year', year)
                .order('quarter', { ascending: true }),
            supabase.from('operation_exceptions')
                .select('*')
                .eq('zone_id', zoneId)
                .order('exception_date', { ascending: true }),
            supabase.from('sessions')
                .select('*')
                .eq('zone_id', zoneId)
                .order('start_time', { ascending: true }),
            supabase.from('session_date_overrides')
                .select('*')
                .eq('zone_id', zoneId)
                .order('override_date', { ascending: true })
        ]);
        setOverridesMissing(!!oData.error);
        setOverrides(oData.error ? [] : (oData.data || []));

        const allSessions = sData.data || [];
        const loadedSessions = allSessions.filter(s => !s.one_off_date);   // 일반 세션만 (요일 표·세션 조정 대상)
        setOneOffs(allSessions.filter(s => s.one_off_date));
        const { data: gData } = await supabase.from('session_groups').select('id, name').eq('zone_id', zoneId);
        setGroupNames(Object.fromEntries((gData || []).map(g => [g.id, g.name])));
        setSessions(loadedSessions);

        const existingQuarters = qData.data || [];
        const minQuarters = [1, 2, 3, 4];
        const merged = minQuarters.map(qNum => {
            const found = existingQuarters.find(q => q.quarter === qNum);
            return found || { quarter: qNum, start_date: null, end_date: null, academic_year: year };
        });
        const extraQuarters = existingQuarters.filter(q => q.quarter > 4);
        setQuarters([...merged, ...extraQuarters].sort((a, b) => a.quarter - b.quarter));
        const { data: pa } = await supabase.from('configs').select('value').eq('key', 'pre_apply').maybeSingle();
        setPreApply(!!pa?.value?.enabled);

        // Fetch operating rules from session_operating_days
        const { data: rulesData } = await supabase
            .from('session_operating_days')
            .select('session_id, day_of_week')
            .in('session_id', loadedSessions.map(s => s.id))
            .eq('is_active', true);

        const currentRules = rulesData || [];
        const freshDefaults = [0, 1, 2, 3, 4, 5, 6].map(d => {
            const activeSessionIds = currentRules
                .filter(r => r.day_of_week === d)
                .map(r => r.session_id);
            return { day_of_week: d, active_session_ids: activeSessionIds };
        });
        setDefaults(freshDefaults);

        if (eData.data) setExceptions(eData.data);
        setLoading(false);
    };

    const handleYearChange = () => {
        setAcademicYear(selectedYear);
    };

    const handleQuarterUpdateLocal = (quarterNum, field, value) => {
        const updated = quarters.map(q => 
            q.quarter === quarterNum ? { ...q, [field]: value } : q
        );
        setQuarters(updated);
    };

    const togglePreApply = async () => {
        const next = !preApply;
        if (!next && !window.confirm('사전 신청을 끌까요?\n끄면 사전 신청 링크로 신청할 수 없습니다. (이미 받은 신청은 그대로 이용 기간에 반영됩니다)')) return;
        const { error } = await supabase.from('configs').upsert({ key: 'pre_apply', value: { enabled: next }, updated_at: new Date().toISOString() });
        if (error) { alert('저장하지 못했습니다: ' + error.message); return; }
        setPreApply(next);
    };

    const saveQuarters = async () => {
        const errs = checkQuarterDates(quarters);
        if (errs.length) { alert('저장할 수 없습니다.\n\n' + errs.join('\n')); return; }
        setSavingQuarters(true);
        // Map empty strings to null to avoid Postgres DATE format error
        const quartersToSave = quarters
            .filter(q => q.start_date || q.end_date) // Only save if at least one date is set
            .map((q) => ({
                quarter: q.quarter,
                start_date: q.start_date || null,
                end_date: q.end_date || null,
                apply_start: q.apply_start || null,
                apply_end: q.apply_end || null,
                quarter_name: (q.quarter_name || '').trim() || `${q.quarter}번 기간`,
                semester: semesterOf(q),
                academic_year: academicYear
            }));

        // We need to handle potential conflicts carefully. 
        // Upsert needs to match the UNIQUE constraint (academic_year, quarter)
        const { error } = await supabase
            .from('operation_quarters')
            .upsert(quartersToSave, { onConflict: 'academic_year, quarter' });
        
        if (error) {
            alert('운영 기간 저장 중 오류가 발생했습니다: ' + error.message);
        } else {
            alert('운영 기간이 저장되었습니다.');
            fetchData(academicYear, selectedZoneId);
        }
        setSavingQuarters(false);
    };

    const handleDeleteQuarter = async (qNum) => {
        const quarter = quarters.find(q => q.quarter === qNum);
        if (!quarter) return;

        // Check for existing bookings if dates were set
        if (quarter.start_date && quarter.end_date) {
            const { count, error: countError } = await supabase
                .from('bookings')
                .select('*', { count: 'exact', head: true })
                .gte('date', quarter.start_date)
                .lte('date', quarter.end_date);
            
            if (countError) {
                console.error('Error checking bookings:', countError);
            } else if (count > 0) {
                if (!window.confirm(`해당 기간(${quarter.start_date} ~ ${quarter.end_date})에 이미 ${count}건의 예약이 존재합니다. 그래도 이 운영 기간을 삭제하시겠습니까?\n(예약 데이터 자체는 삭제되지 않으나, 학생들의 신규 예약이 불가능해집니다.)`)) {
                    return;
                }
            } else {
                if (!window.confirm(`${qNum}번 운영 기간을 삭제하시겠습니까?`)) return;
            }
        } else {
            if (!window.confirm(`${qNum}번 운영 기간 항목을 삭제하시겠습니까?`)) return;
        }

        try {
            // Delete from database
            const { error } = await supabase
                .from('operation_quarters')
                .delete()
                .eq('academic_year', academicYear)
                .eq('quarter', qNum);

            if (error) throw error;

            // Update local state
            if (qNum <= 4) {
                // For standard quarters, just clear the dates
                setQuarters(prev => prev.map(q => 
                    q.quarter === qNum ? { ...q, start_date: null, end_date: null, quarter_name: null } : q
                ));
            } else {
                // For extra quarters, remove from state
                setQuarters(prev => prev.filter(q => q.quarter !== qNum));
            }
            
            alert(`${qNum}번 운영 기간이 삭제되었습니다.`);
        } catch (err) {
            console.error('Error deleting quarter:', err);
            alert('삭제 중 오류가 발생했습니다.');
        }
    };

    const handleAddQuarter = () => {
        const maxQuarter = quarters.length > 0 ? Math.max(...quarters.map(q => q.quarter)) : 0;
        // 새 기간의 학기는 바로 앞 기간과 같게 (없으면 1학기)
        const prev = quarters.filter(q => q.start_date || q.end_date).slice(-1)[0];
        setQuarters([...quarters, { quarter: maxQuarter + 1, start_date: null, end_date: null, academic_year: academicYear, semester: prev ? semesterOf(prev) : 1 }]);
    };

    const handleDefaultToggleLocal = (dayNum, sessionId) => {
        setDefaults(prev => prev.map(d => {
            if (d.day_of_week !== dayNum) return d;
            const newActiveIds = d.active_session_ids.includes(sessionId)
                ? d.active_session_ids.filter(id => id !== sessionId)
                : [...d.active_session_ids, sessionId];
            return { ...d, active_session_ids: newActiveIds };
        }));
    };

    const saveDefaults = async () => {
        setSavingDefaults(true);
        try {
            // Prepare all rows to upsert
            const rowsToSave = [];
            defaults.forEach(d => {
                // For each day, we ensure entries for all possible sessions in this zone
                sessions.forEach(s => {
                    rowsToSave.push({
                        session_id: s.id,
                        day_of_week: d.day_of_week,
                        is_active: d.active_session_ids.includes(s.id)
                    });
                });
            });

            const { error } = await supabase
                .from('session_operating_days')
                .upsert(rowsToSave, { onConflict: 'session_id, day_of_week' });
            
            if (error) throw error;

            alert('기본 운영 요일 설정이 저장되었습니다.');
            fetchData(academicYear, selectedZoneId);
        } catch (error) {
            alert('기본 운영 요일 저장 중 오류가 발생했습니다: ' + error.message);
        } finally {
            setSavingDefaults(false);
        }
    };


    const handleAddException = async (e) => {
        e.preventDefault();
        if (!selectedZoneId) return;
        if (newException.kind === 'adjust') return saveAdjust();
        if (exceptions.some(ex => ex.exception_date === newException.date)) {
            alert('이미 휴무일로 등록된 날짜입니다.');
            return;
        }
        
        const { error } = await supabase
            .from('operation_exceptions')
            .insert([{ 
                exception_date: newException.date, 
                reason: newException.reason, 
                is_closed: true,
                zone_id: selectedZoneId
            }]);

        if (!error) {
            setNewException({ ...newException, reason: '' });
            fetchData(academicYear, selectedZoneId);
        }
    };

    const handleDeleteException = async (id) => {
        await supabase.from('operation_exceptions').delete().eq('id', id);
        fetchData(academicYear, selectedZoneId);
    };

    // --- 날짜별 세션 조정 ---
    const defaultActiveFor = (dateStr) => {
        const dow = parseISO(dateStr).getDay();
        return defaults.find(d => d.day_of_week === dow)?.active_session_ids || [];
    };
    // 운영 분기 기간 밖(방학 등)에서는 요일 기본값이 적용되지 않음 (서버 sca.day_sessions 와 같은 규칙)
    const inQuarter = (dateStr) => quarters.some(q => q.start_date && q.end_date && dateStr >= q.start_date && dateStr <= q.end_date);
    const baseActiveFor = (dateStr) => (inQuarter(dateStr) ? defaultActiveFor(dateStr) : []);
    const overridesOn = (dateStr) => overrides.filter(o => o.override_date === dateStr);
    const effectiveActiveFor = (dateStr) => {
        const set = new Set(baseActiveFor(dateStr));
        overridesOn(dateStr).forEach(o => (o.is_active ? set.add(o.session_id) : set.delete(o.session_id)));
        return set;
    };
    const sessionName = (id) => sessions.find(s => s.id === id)?.name || '(삭제된 세션)';
    const fmtTime = (t) => (t ? t.slice(0, 5) : '');

    // --- 특별 세션 (그 날짜 하루만) ---
    const ATTACH_GAP_MIN = 10;   // 서버 checkin_rules.attach_gap_minutes 와 같은 값
    const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + m; };
    const oneOffsOn = (dateStr) => oneOffs.filter(o => o.one_off_date === dateStr);
    const isOverlap = (a, b) => toMin(a.start_time) < toMin(b.end_time) && toMin(a.end_time) > toMin(b.start_time);
    const daySessionsFor = (dateStr) => {
        const eff = effectiveActiveFor(dateStr);
        return [...sessions.filter(s => eff.has(s.id)), ...oneOffsOn(dateStr)];
    };
    const sessionLabel = (s) => `${s.one_off_date ? '★' : ''}${s.name}(${fmtTime(s.start_time)}~${fmtTime(s.end_time)})`;

    // 특별 세션이 그날 어느 묶음에 붙는지 (서버 sca.session_group_windows 와 같은 규칙)
    const attachInfo = (dateStr, start, end) => {
        const eff = effectiveActiveFor(dateStr);
        const groups = new Map();
        sessions.filter(s => eff.has(s.id)).forEach(s => {
            const key = s.group_id ? `g${s.group_id}` : `s${s.id}`;
            const cur = groups.get(key) || { name: s.group_id ? (groupNames[s.group_id] || s.name) : s.name, start: Infinity, end: -Infinity };
            cur.start = Math.min(cur.start, toMin(s.start_time));
            cur.end = Math.max(cur.end, toMin(s.end_time));
            groups.set(key, cur);
        });
        const st = toMin(start), en = toMin(end);
        const found = [...groups.values()].map(g => {
            if (st >= g.start && en <= g.end) return { ...g, kind: 0, gap: 0 };
            if (st >= g.end && st - g.end <= ATTACH_GAP_MIN) return { ...g, kind: 1, gap: st - g.end };
            if (en <= g.start && g.start - en <= ATTACH_GAP_MIN) return { ...g, kind: 2, gap: g.start - en };
            return null;
        }).filter(Boolean).sort((a, b) => a.kind - b.kind || a.start - b.start);
        return found[0] || null;
    };
    const attachLabel = (info) => !info
        ? '단독 세션 · 이 세션만 따로 QR 입·퇴실'
        : info.kind === 0 ? `'${info.name}' 묶음의 쉬는 시간에 포함`
        : info.kind === 1 ? `'${info.name}' 묶음 뒤에 이어 붙음 (공백 ${info.gap}분) · QR 한 번으로 이용`
        : `'${info.name}' 묶음 앞에 이어 붙음 (공백 ${info.gap}분) · QR 한 번으로 이용`;

    const newOneOffProblem = (() => {
        const d = newException.date;
        if (!d) return '';
        if (toMin(newOneOff.end) <= toMin(newOneOff.start)) return '종료 시각은 시작 시각보다 늦어야 합니다. (자정을 넘길 수 없습니다)';
        if (exceptions.some(e => e.exception_date === d)) return '전체 휴무일에는 특별 세션을 등록할 수 없습니다.';
        const clash = daySessionsFor(d).filter(s => isOverlap(s, { start_time: newOneOff.start, end_time: newOneOff.end }));
        if (clash.length) return `그날 운영하는 세션과 시간이 겹칩니다: ${clash.map(sessionLabel).join(', ')}`;
        return '';
    })();

    const countVisitsOn = async (dateStr) => {
        const next = format(addDays(parseISO(dateStr), 1), 'yyyy-MM-dd');
        const { count } = await supabase.from('visits')
            .select('id', { count: 'exact', head: true })
            .eq('zone_id', selectedZoneId)
            .gte('check_in_at', `${dateStr}T00:00:00+09:00`)
            .lt('check_in_at', `${next}T00:00:00+09:00`);
        return count || 0;
    };

    const addOneOff = async () => {
        const d = newException.date;
        if (!d || !selectedZoneId) return;
        if (!newOneOff.name.trim()) return alert('특별 세션 이름을 입력하세요.');
        if (newOneOffProblem) return alert('등록할 수 없습니다.\n' + newOneOffProblem);
        setSavingOneOff(true);
        const { error } = await supabase.rpc('add_one_off_session', {
            p_zone_id: selectedZoneId,
            p_date: d,
            p_name: newOneOff.name.trim(),
            p_start: newOneOff.start,
            p_end: newOneOff.end,
            p_reason: newException.reason || null,
            p_duty_separate: !!newOneOff.dutySeparate && !!attachInfo(d, newOneOff.start, newOneOff.end)
        });
        setSavingOneOff(false);
        if (error) return alert('특별 세션 등록 실패: ' + error.message);
        setNewOneOff(prev => ({ ...prev, name: '', dutySeparate: false }));
        fetchData(academicYear, selectedZoneId);
    };

    // 이어 붙은 특별 세션의 감독 방식 바꾸기 (시간만 연장 ↔ 감독 따로)
    const setOneOffDuty = async (o, separate) => {
        const msg = separate
            ? `'${o.name}' 시간의 감독을 따로 정할까요?\n감독표에 이 시간 칸이 따로 생깁니다. ('빈 칸만 채우기'나 [바꾸기]로 배정)`
            : `'${o.name}' 시간을 기존 묶음 감독이 이어서 맡게 할까요?\n따로 배정해 둔 감독(서명 전)은 지워집니다.`;
        if (!window.confirm(msg)) return;
        const { error } = await supabase.rpc('one_off_set_duty_separate', { p_session_id: o.id, p_separate: separate });
        if (error) return alert(error.message);
        fetchData(academicYear, selectedZoneId);
    };

    const deleteOneOff = async (o) => {
        const n = await countVisitsOn(o.one_off_date);
        const msg = n > 0
            ? `${o.one_off_date}에 이미 입·퇴실 기록이 ${n}건 있습니다.\n특별 세션 '${o.name}'을(를) 지우면 그날 출석 계산에서 이 세션 시간이 빠집니다.\n그래도 삭제할까요?`
            : `특별 세션 '${o.name}' (${o.one_off_date} ${fmtTime(o.start_time)}~${fmtTime(o.end_time)})을(를) 삭제할까요?`;
        if (!window.confirm(msg)) return;
        const { error } = await supabase.from('sessions').delete().eq('id', o.id);
        if (error) alert('삭제 중 오류가 발생했습니다: ' + error.message);
        fetchData(academicYear, selectedZoneId);
    };

    // 날짜·종류가 바뀌면 그 날짜의 현재 상태로 체크박스를 채움
    useEffect(() => {
        if (newException.kind !== 'adjust' || !newException.date) return;
        const eff = effectiveActiveFor(newException.date);
        setAdjustChecks(Object.fromEntries(sessions.map(s => [s.id, eff.has(s.id)])));
        const existingReason = overridesOn(newException.date).find(o => o.reason)?.reason;
        if (existingReason) setNewException(prev => ({ ...prev, reason: existingReason }));
    }, [newException.date, newException.kind, overrides, defaults, sessions]); // eslint-disable-line react-hooks/exhaustive-deps

    const pickDate = (dateStr, kind) => {
        setNewException(prev => ({
            ...prev,
            date: dateStr,
            kind: kind || prev.kind,
            reason: (kind || prev.kind) === 'adjust' ? '' : prev.reason
        }));
    };

    // 운영 캘린더에서 고른 날짜 → 예외 등록에 넣고 그 영역으로 스크롤
    useEffect(() => {
        if (!pickedDate?.date || loading || handledPickRef.current === pickedDate) return;
        handledPickRef.current = pickedDate;
        pickDate(pickedDate.date);
        exceptionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, [pickedDate, loading]); // eslint-disable-line react-hooks/exhaustive-deps

    const saveAdjust = async () => {
        const date = newException.date;
        if (!date || !selectedZoneId) return;
        if (exceptions.some(e => e.exception_date === date)) {
            if (!window.confirm(`${date}은(는) 전체 휴무일로 등록되어 있어 세션 조정이 적용되지 않습니다. 그래도 저장할까요?`)) return;
        }
        // 켜 둔 세션이 그날 특별 세션과 겹치면 저장하지 않음 (서버에서도 한 번 더 막음)
        const clash = [];
        sessions.filter(s => adjustChecks[s.id]).forEach(s => oneOffsOn(date).forEach(o => {
            if (isOverlap(s, o)) clash.push(`${sessionLabel(s)} ↔ ${sessionLabel(o)}`);
        }));
        if (clash.length) {
            alert('그날 특별 세션과 시간이 겹쳐 저장할 수 없습니다.\n겹치는 세션의 체크를 끄거나 특별 세션을 지우세요.\n\n' + clash.join('\n'));
            return;
        }
        const base = new Set(baseActiveFor(date));
        const upserts = [];
        const same = [];
        sessions.forEach(s => {
            const want = !!adjustChecks[s.id];
            if (want !== base.has(s.id)) {
                upserts.push({ zone_id: selectedZoneId, override_date: date, session_id: s.id, is_active: want, reason: newException.reason || null });
            } else {
                same.push(s.id);
            }
        });
        if (upserts.length === 0 && overridesOn(date).length === 0) {
            alert('요일 기본 설정과 같아서 저장할 조정이 없습니다.\n운영하지 않을 세션은 체크를 끄고, 추가할 세션은 체크를 켜세요.');
            return;
        }
        setSavingAdjust(true);
        try {
            if (same.length) {
                const { error } = await supabase.from('session_date_overrides')
                    .delete().eq('override_date', date).in('session_id', same);
                if (error) throw error;
            }
            if (upserts.length) {
                const { error } = await supabase.from('session_date_overrides')
                    .upsert(upserts, { onConflict: 'session_id,override_date' });
                if (error) throw error;
            }
            alert(upserts.length ? `${date} 세션 조정이 저장되었습니다.` : `${date}은(는) 요일 기본 설정으로 되돌렸습니다.`);
            fetchData(academicYear, selectedZoneId);
        } catch (err) {
            alert('세션 조정 저장 중 오류가 발생했습니다: ' + err.message);
        } finally {
            setSavingAdjust(false);
        }
    };

    const deleteAdjust = async (dateStr) => {
        const specials = oneOffsOn(dateStr);
        let msg = `${dateStr}의 세션 조정${specials.length ? `과 특별 세션 ${specials.length}개` : ''}를 모두 지우고 요일 기본 설정으로 되돌릴까요?`;
        if (specials.length) {
            const n = await countVisitsOn(dateStr);
            if (n > 0) msg += `\n\n※ 그날 입·퇴실 기록이 ${n}건 있습니다. 특별 세션을 지우면 그날 출석 계산에서 그 시간이 빠집니다.`;
        }
        if (!window.confirm(msg)) return;
        const { error } = await supabase.from('session_date_overrides')
            .delete().eq('zone_id', selectedZoneId).eq('override_date', dateStr);
        if (error) alert('삭제 중 오류가 발생했습니다: ' + error.message);
        if (specials.length) {
            const { error: e2 } = await supabase.from('sessions').delete().in('id', specials.map(o => o.id));
            if (e2) alert('특별 세션 삭제 중 오류가 발생했습니다: ' + e2.message);
        }
        fetchData(academicYear, selectedZoneId);
    };

    // Calendar Rendering
    const renderHeader = () => (
        <div className="flex flex-col gap-6 mb-4 px-2">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-8 flex-wrap">
                    <div className="flex items-center gap-3">
                        <button onClick={() => setCurrentMonth(subMonths(currentMonth, 1))} className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors ios-tap">
                            <ChevronLeft className="w-5 h-5 text-ios-gray" />
                        </button>
                        <div className="text-center">
                            <h3 className="text-xl font-black text-ios-ink tracking-tight">
                                {format(currentMonth, 'yyyy년 MMMM', { locale: ko })}
                            </h3>
                            <p className="text-10 font-black text-ios-indigo uppercase tracking-widest mt-0.5">Operating Calendar</p>
                        </div>
                        <button onClick={() => setCurrentMonth(addMonths(currentMonth, 1))} className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors ios-tap">
                            <ChevronRight className="w-5 h-5 text-ios-gray" />
                        </button>
                    </div>

                    {/* Zone Selection (단독 화면에서만) */}
                    {!embedded && <div className="flex gap-1.5 flex-wrap">
                        {zones.map(z => (
                            <button
                                key={z.id}
                                onClick={() => setSelectedZoneId(z.id)}
                                className={`px-5 py-2 rounded-apple-md text-11 font-black transition-all border ios-tap ${
                                    selectedZoneId === z.id 
                                        ? 'bg-ios-ink text-white border-ios-ink shadow-xs' 
                                        : 'bg-white text-ios-gray border-gray-100 hover:text-ios-ink hover:border-gray-200'
                                }`}
                            >
                                {z.name}
                            </button>
                        ))}
                    </div>}
                </div>
            </div>
        </div>
    );

    const renderDays = () => {
        const days = ['일', '월', '화', '수', '목', '금', '토'];
        const displayDays = showWeekends ? days : days.slice(1, 6);
        
        return (
            <div className={`grid ${showWeekends ? 'grid-cols-7' : 'grid-cols-5'} mb-2 border-b border-gray-100 sticky top-0 z-10 bg-white`}>
                {displayDays.map((day, i) => {
                    const actualIndex = showWeekends ? i : i + 1;
                    return (
                        <div key={actualIndex} className={`py-3 text-10 font-black uppercase text-center tracking-widest ${actualIndex === 0 ? 'text-ios-rose' : actualIndex === 6 ? 'text-ios-indigo' : 'text-ios-gray'}`}>
                            {day}
                        </div>
                    );
                })}
            </div>
        );
    };

    const renderCells = () => {
        const monthStart = startOfMonth(currentMonth);
        const monthEnd = endOfMonth(monthStart);
        const startDate = startOfWeek(monthStart, { weekStartsOn: showWeekends ? 0 : 1 });
        const endDate = endOfWeek(monthEnd, { weekStartsOn: showWeekends ? 0 : 1 });

        let calendarDays = eachDayOfInterval({ start: startDate, end: endDate });
        
        // If not showing weekends, filter them out
        if (!showWeekends) {
            calendarDays = calendarDays.filter(day => day.getDay() !== 0 && day.getDay() !== 6);
        }

        return (
            <div className={`grid ${showWeekends ? 'grid-cols-7' : 'grid-cols-5'} gap-px bg-gray-100 border border-gray-100 rounded-md overflow-hidden shadow-xs`}>
                {calendarDays.map((date, i) => {
                    const isToday = isSameDay(date, new Date());
                    const isSameMonthDate = isSameMonth(date, monthStart);
                    const dayOfWeek = date.getDay();
                    const dateStr = format(date, 'yyyy-MM-dd');
                    
                    const exception = exceptions.find(e => e.exception_date === dateStr);
                    // Filter quarters by CURRENT selected academic year for display logic? 
                    // Actually, the calendar should ideally reflect the academic year of the date being viewed.
                    // But for now, we assume standard quarters. 
                    // To simplify, we check within the currently loaded quarters (which are for the selected academic year).
                    // User might want to see calendar for 2027 while 2026 is selected. 
                    // Ideally, we should fetch All quarters or fetch based on calendar view.
                    // However, for this specific request "Operating Management Page", let's use the loaded quarters.
                    const quarter = quarters.find(q => 
                        q.start_date && q.end_date && 
                        isWithinInterval(date, { 
                            start: parseISO(q.start_date), 
                            end: parseISO(q.end_date) 
                        })
                    );
                    
                    const baseActive = baseActiveFor(dateStr);
                    const dayOverrides = overrides.filter(o => o.override_date === dateStr);
                    const dayOneOffs = oneOffsOn(dateStr);
                    const activeSet = effectiveActiveFor(dateStr);
                    const isAdjusted = dayOverrides.length > 0 || dayOneOffs.length > 0;
                    const isOperatingDay = !exception && (activeSet.size > 0 || dayOneOffs.length > 0);
                    // 특별 세션을 만든 뒤 요일 기본·세션 시간을 바꿔 겹치게 된 경우 표시
                    const hasClash = !exception && dayOneOffs.some(o => sessions.some(s => activeSet.has(s.id) && isOverlap(s, o)));
                    const isPicked = !onPickDate && showSettings && newException.date === dateStr;

                    return (
                        <div
                            key={i}
                            onClick={() => (onPickDate ? onPickDate(dateStr) : pickDate(dateStr))}
                            title={onPickDate ? "클릭하면 '학습 일정·세션 관리'의 날짜별 예외 등록으로 이동합니다" : "클릭하면 아래 '날짜별 예외 등록'에 이 날짜가 선택됩니다"}
                            className={`min-h-25 p-2 flex flex-col gap-1 transition-colors border-b border-r border-gray-100 cursor-pointer hover:ring-2 hover:ring-inset hover:ring-ios-indigo/30 ${
                            isPicked ? 'ring-2 ring-inset ring-ios-indigo ' : ''
                        }${
                            !isSameMonthDate ? 'opacity-30 bg-gray-50' : 
                            exception ? 'bg-red-50/30' :
                            hasClash ? 'bg-red-50' :
                            isAdjusted ? 'bg-amber-50' :
                            (isOperatingDay) ? 'bg-info-soft' : 'bg-white'
                        }`}>
                            <div className="flex justify-between items-start">
                                <span className={`text-11 font-black ${isToday ? 'w-6 h-6 text-ios-indigo border-2 border-ios-indigo rounded-full flex items-center justify-center -mt-1 -ml-1 bg-white' : dayOfWeek === 0 ? 'text-ios-rose' : dayOfWeek === 6 ? 'text-ios-indigo' : 'text-ios-ink'}`}>
                                    {format(date, 'd')}
                                </span>
                                <div className="flex items-center gap-1">
                                    {hasClash && (
                                        <span className="text-8 font-black bg-red-500 text-white px-1.5 py-0.5 rounded-full tracking-tighter" title="특별 세션과 일반 세션 시간이 겹칩니다. 이 날짜를 눌러 확인하세요.">겹침</span>
                                    )}
                                    {isAdjusted && !exception && !hasClash && (
                                        <span className="text-8 font-black bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full tracking-tighter">조정</span>
                                    )}
                                    {quarter && (
                                        <span className="text-8 font-black bg-white/50 text-ios-indigo px-1.5 py-0.5 rounded-full tracking-tighter border border-ios-indigo/10" title={quarter.quarter_name || `${quarter.quarter}번 기간`}>
                                            {semesterOf(quarter)}학기
                                        </span>
                                    )}
                                </div>
                            </div>
                            
                            {exception ? (
                                <div className="mt-1 flex flex-col gap-1">
                                    <span className="text-10 font-black text-red-600 uppercase tracking-widest">CLOSED</span>
                                    <span className="text-9 font-bold text-ios-gray leading-tight">{exception.reason}</span>
                                </div>
                            ) : isOperatingDay ? (
                                <div className="mt-1 flex flex-col gap-0.5">
                                    {sessions.map(s => {
                                        const isActive = activeSet.has(s.id);
                                        const changed = isActive !== baseActive.includes(s.id);
                                        return (
                                            <div key={s.id} className={`flex justify-between items-center rounded-xs px-1 py-0.5 ${changed ? 'bg-amber-100' : 'bg-white/40'}`}>
                                                <span className={`text-8 font-bold truncate max-w-10 ${changed ? 'text-amber-800' : 'text-ios-gray'}`}>{s.name}</span>
                                                <span className={`text-8 font-black uppercase tracking-wider ${changed ? 'text-amber-700' : isActive ? 'text-ios-indigo' : 'text-red-400 opacity-30'}`}>
                                                    {changed ? (isActive ? '+ON' : 'OFF') : (isActive ? 'ON' : 'OFF')}
                                                </span>
                                            </div>
                                        );
                                    })}
                                    {dayOneOffs.map(o => (
                                        <div key={o.id} className="flex justify-between items-center rounded-xs px-1 py-0.5 bg-amber-200/70" title={`특별 세션 ${fmtTime(o.start_time)}~${fmtTime(o.end_time)}`}>
                                            <span className="text-8 font-black text-amber-900 truncate max-w-12">★{o.name}</span>
                                            <span className="text-8 font-black text-amber-800">{fmtTime(o.start_time)}</span>
                                        </div>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    );
                })}
            </div>
        );
    };

    if (loading && (!embedded || quarters.length === 0)) return (
        <div className={`${embedded ? 'py-16' : 'h-full'} flex items-center justify-center`}>
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-ios-indigo"></div>
        </div>
    );

    return (
        <div className={embedded ? 'flex flex-col gap-6' : 'flex flex-col lg:flex-row gap-6 h-full overflow-hidden p-1'}>
            {/* Left: Calendar View */}
            {showCalendar && <div className={embedded ? 'bg-white rounded-sm border border-gray-100 flex flex-col p-6 shadow-xs' : 'flex-1 min-h-0 bg-white rounded-sm border border-gray-100 flex flex-col p-6 shadow-xs overflow-hidden'}>
                {renderHeader()}
                
                {/* Body Row - Single scrollable area for both header and cells */}
                <div className={embedded ? '' : 'flex-1 overflow-y-auto min-h-0 pr-1'}>
                    {renderDays()}
                    {renderCells()}
                    
                    {/* Weekend Toggle - Closely below cells */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 pb-2">
                        <label className="flex items-center gap-2 cursor-pointer group">
                            <div className="relative">
                                <input 
                                    type="checkbox" 
                                    className="sr-only peer"
                                    checked={showWeekends}
                                    onChange={(e) => setShowWeekends(e.target.checked)}
                                />
                                <div className="w-10 h-6 bg-gray-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-ios-indigo"></div>
                            </div>
                            <span className="text-11 font-black text-ios-gray uppercase tracking-widest peer-checked:text-ios-ink transition-colors">토/일 표시</span>
                        </label>
                        <div className="flex items-center gap-3 text-10 font-bold text-ios-gray">
                            <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm bg-info-soft border border-sky-100 inline-block" />운영</span>
                            <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm bg-amber-50 border border-amber-200 inline-block" />세션 조정</span>
                            <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm bg-red-50 border border-red-100 inline-block" />휴무</span>
                            <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm bg-amber-200 inline-block" />★ 특별 세션</span>
                            <span className="flex items-center gap-1"><i className="px-1 rounded-full bg-red-500 text-white not-italic text-8">겹침</i>시간 겹침 확인 필요</span>
                            <span>· 날짜를 누르면 {onPickDate ? '예외 등록 화면으로 이동합니다' : '예외 등록에 선택됩니다'}</span>
                        </div>
                    </div>
                </div>
            </div>}

            {/* Right: Settings Control (embedded: 운영 기간 → 세션 → 요일 → 날짜별 예외 순서로 한 줄씩) */}
            {showSettings && <div className={embedded ? 'flex flex-col gap-6' : 'lg:w-96 shrink-0 flex flex-col gap-6 overflow-y-auto pb-6 pr-2'}>

                {/* 1. Academic Year & Quarter Dates */}
                <div className="bg-white rounded-sm border border-gray-100 p-6 shadow-xs">
                    <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center gap-2">
                            <Clock className="w-4 h-4 text-ios-indigo" />
                            <h4 className="text-sm font-black text-ios-ink uppercase tracking-wider">운영 기간 · 학기</h4>
                        </div>
                        <div className="flex gap-2">
                            <button 
                                onClick={saveQuarters}
                                disabled={savingQuarters}
                                className="bg-ios-ink text-white px-5 py-2.5 rounded-sm text-11 font-black uppercase tracking-widest flex items-center gap-2 hover:bg-gray-800 shadow-md transition-all active:scale-95"
                            >
                                <Save className="w-3.5 h-3.5" /> 저장하기
                            </button>
                        </div>
                    </div>

                    {/* Academic Year Selection */}
                    <div className="mb-6 p-4 bg-gray-50 rounded-sm border border-gray-100">
                        <label className="block text-10 font-black text-ios-gray uppercase tracking-widest mb-2">학년도 설정</label>
                        <div className="flex gap-2">
                            <select 
                                value={selectedYear} 
                                onChange={(e) => setSelectedYear(Number(e.target.value))}
                                className="flex-1 bg-white border border-gray-200 rounded-sm px-3 py-2 text-xs font-bold text-ios-ink focus:outline-hidden focus:ring-1 focus:ring-ios-indigo"
                            >
                                {[academicYear - 2, academicYear - 1, academicYear, academicYear + 1, academicYear + 2].sort().map(year => (
                                    <option key={year} value={year}>{year}학년도</option>
                                ))}
                            </select>
                            <button 
                                onClick={handleYearChange}
                                className="bg-ios-ink text-white px-3 py-2 rounded-sm text-10 font-black uppercase whitespace-nowrap hover:bg-gray-800 transition-colors"
                            >
                                전환
                            </button>
                        </div>
                    </div>

                    {/* 사전 신청 켜고 끄기 */}
                    <div className="mb-6 p-4 bg-ios-amber/5 rounded-sm border border-ios-amber/20 space-y-2">
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-11 font-black text-ios-ink">사전 신청 (집에서 링크로 신청)</span>
                            <button onClick={togglePreApply}
                                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${preApply ? 'bg-ios-amber' : 'bg-gray-300'}`}
                                title={preApply ? '사전 신청 끄기' : '사전 신청 켜기'}>
                                <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${preApply ? 'translate-x-5' : ''}`} />
                            </button>
                        </div>
                        <p className="text-10 font-bold text-ios-gray leading-relaxed">
                            켜면 기간마다 사전 신청 기간을 정하고, 신청 링크를 오픈채팅방·담임 공지로 보냅니다. 학생은 집에서 학부모님과 함께 서약·서명을 합니다.
                            사전 신청은 그 운영 기간이 시작하기 전에 끝나야 합니다. (다른 운영 기간 중에 받아도 됩니다)
                        </p>
                        <p className="text-10 font-bold text-ios-gray leading-relaxed">
                            운영 기간이 바뀌면 학생 등록(서약·서명·휴대폰)은 새로 받습니다. 지난 서약서는 학생 관리에서 볼 수 있고, 출석 기록은 그대로입니다. 운영 기간 사이의 빈 날은 이용할 수 없습니다.
                        </p>
                    </div>

                    <div className="space-y-6">
                        {quarters.map(q => (
                            <div key={q.quarter} className="space-y-2">
                                <div className="flex justify-between items-center">
                                    <div className="flex items-center gap-2">
                                        <p className="text-11 font-black text-ios-indigo">{q.quarter}번 기간</p>
                                        {(q.start_date || q.end_date || q.quarter > 4) && (
                                            <button 
                                                onClick={() => handleDeleteQuarter(q.quarter)}
                                                className="p-1 text-ios-gray hover:text-ios-rose transition-colors"
                                                title="기간 삭제"
                                            >
                                                <Trash2 className="w-3 h-3" />
                                            </button>
                                        )}
                                    </div>
                                    <select
                                        value={semesterOf(q)}
                                        onChange={(e) => handleQuarterUpdateLocal(q.quarter, 'semester', Number(e.target.value))}
                                        className="bg-ios-indigo/5 border border-ios-indigo/20 rounded-full px-2.5 py-0.5 text-10 font-black text-ios-indigo focus:ring-1 focus:ring-ios-indigo"
                                        title="이 운영 기간이 속한 학기 (통계에서 학기별로 묶을 때 사용)"
                                    >
                                        <option value={1}>1학기</option>
                                        <option value={2}>2학기</option>
                                    </select>
                                </div>
                                <input
                                    type="text"
                                    value={q.quarter_name || ''}
                                    onChange={(e) => handleQuarterUpdateLocal(q.quarter, 'quarter_name', e.target.value)}
                                    placeholder={`기간 이름 (예: ${semesterOf(q)}학기 1차) · 비우면 "${q.quarter}번 기간"`}
                                    className="w-full bg-gray-50 border-none rounded-sm px-3 py-2 text-11 font-bold focus:ring-1 focus:ring-ios-indigo transition-all"
                                />
                                <div className="grid grid-cols-2 gap-2">
                                    <input 
                                        type="date" 
                                        value={q.start_date || ''} 
                                        onChange={(e) => handleQuarterUpdateLocal(q.quarter, 'start_date', e.target.value)}
                                        className="bg-gray-50 border-none rounded-sm px-3 py-2 text-11 font-bold focus:ring-1 focus:ring-ios-indigo transition-all"
                                    />
                                    <input 
                                        type="date" 
                                        value={q.end_date || ''} 
                                        onChange={(e) => handleQuarterUpdateLocal(q.quarter, 'end_date', e.target.value)}
                                        className="bg-gray-50 border-none rounded-sm px-3 py-2 text-11 font-bold focus:ring-1 focus:ring-ios-indigo transition-all"
                                    />
                                </div>
                                {preApply && (
                                    <div className="pl-2 border-l-2 border-ios-amber/40 space-y-1.5">
                                        <div className="flex items-center justify-between">
                                            <span className="text-10 font-black text-ios-amber">사전 신청 기간</span>
                                            {q.id && q.apply_start && q.apply_end && (
                                                <button onClick={() => setLinkQuarter(q)} className="text-10 font-black text-ios-indigo hover:underline">신청 링크 · QR</button>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            <input type="date" value={q.apply_start || ''} max={q.start_date || undefined}
                                                onChange={(e) => handleQuarterUpdateLocal(q.quarter, 'apply_start', e.target.value)}
                                                className="bg-ios-amber/5 border-none rounded-sm px-3 py-2 text-11 font-bold focus:ring-1 focus:ring-ios-amber transition-all" />
                                            <input type="date" value={q.apply_end || ''} max={q.start_date || undefined}
                                                onChange={(e) => handleQuarterUpdateLocal(q.quarter, 'apply_end', e.target.value)}
                                                className="bg-ios-amber/5 border-none rounded-sm px-3 py-2 text-11 font-bold focus:ring-1 focus:ring-ios-amber transition-all" />
                                        </div>
                                        {q.apply_start && q.apply_end && !q.id && <p className="text-9 font-bold text-ios-gray">저장하면 신청 링크를 만들 수 있습니다.</p>}
                                    </div>
                                )}
                            </div>
                        ))}
                        <button 
                            onClick={handleAddQuarter}
                            className="w-full py-3 bg-gray-50 text-ios-gray border border-dashed border-gray-200 rounded-sm text-10 font-black uppercase tracking-wider flex items-center justify-center gap-1.5 hover:bg-gray-100 hover:text-ios-ink hover:border-gray-300 transition-all active:scale-95"
                        >
                            <Plus className="w-3.5 h-3.5" /> 운영 기간 추가
                        </button>
                        {linkQuarter && <ApplyLinkModal quarter={linkQuarter} onClose={() => setLinkQuarter(null)} />}
                        <p className="text-10 font-bold text-ios-gray leading-relaxed">
                            운영 기간은 원하는 만큼 나눌 수 있습니다. (예: 1학기 2번 + 2학기 1번) 각 기간의 학기를 고르면 통계를 학기별로 묶습니다. 운영 기간 밖의 날(방학)은 통계에서 '방학'으로 따로 묶입니다.
                        </p>
                    </div>
                </div>

                {/* 2. 세션·세션 묶음 (바깥 화면이 넘겨준 편집 영역) */}
                {sessionsSlot}

                {/* 3. Default Operating Periods */}
                <div className="bg-white rounded-sm border border-gray-100 p-6 shadow-xs">
                    <div className="flex items-center justify-between mb-6">
                        <div className="flex items-center gap-2">
                            <Clock className="w-4 h-4 text-ios-indigo" />
                            <h4 className="text-sm font-black text-ios-ink uppercase tracking-wider">기본 운영 요일 설정</h4>
                        </div>
                        <button 
                            onClick={saveDefaults}
                            disabled={savingDefaults}
                            className="bg-ios-ink text-white px-5 py-2.5 rounded-sm text-11 font-black uppercase tracking-widest flex items-center gap-2 hover:bg-gray-800 shadow-md transition-all active:scale-95"
                        >
                            <Save className="w-3.5 h-3.5" /> 저장하기
                        </button>
                    </div>
                    <div className="space-y-1 overflow-x-auto min-w-0">
                        <div className={`grid gap-2 pb-2 border-b border-gray-100 mb-2`} style={{ gridTemplateColumns: `40px repeat(${sessions.length}, minmax(40px, 1fr))` }}>
                            <div className="text-8 font-black text-ios-gray uppercase tracking-widest">요일</div>
                            {sessions.map(s => (
                                <div key={s.id} className="text-8 font-black text-ios-gray uppercase tracking-widest text-center truncate px-1" title={s.name}>
                                    {s.name}
                                </div>
                            ))}
                        </div>
                        {[1, 2, 3, 4, 5, 6, 0].map((dayNum) => {
                            const day = defaults.find(d => d.day_of_week === dayNum) || {
                                day_of_week: dayNum, active_session_ids: []
                            };
                            return (
                                <div key={dayNum} className="grid gap-2 items-center py-2 hover:bg-gray-50 rounded-xs transition-colors" style={{ gridTemplateColumns: `40px repeat(${sessions.length}, minmax(40px, 1fr))` }}>
                                    <span className={`text-10 font-black ${dayNum === 0 ? 'text-ios-rose' : dayNum === 6 ? 'text-ios-indigo' : 'text-ios-ink'}`}>
                                        {['일', '월', '화', '수', '목', '금', '토'][dayNum]}
                                    </span>
                                    {sessions.map(s => (
                                        <div key={s.id} className="flex justify-center">
                                            <input 
                                                type="checkbox" 
                                                checked={day.active_session_ids?.includes(s.id)} 
                                                onChange={() => handleDefaultToggleLocal(dayNum, s.id)}
                                                className="w-4 h-4 rounded-full border-gray-200 text-ios-indigo focus:ring-ios-indigo/20 transition-all cursor-pointer"
                                            />
                                        </div>
                                    ))}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* 4. 날짜별 예외: 전체 휴무 / 세션 조정 */}
                <div ref={exceptionRef} className="bg-white rounded-sm border border-gray-100 p-6 shadow-xs flex-1 scroll-mt-6">
                    <div className="flex items-center gap-2 mb-2">
                        <AlertCircle className="w-4 h-4 text-ios-indigo" />
                        <h4 className="text-sm font-black text-ios-ink uppercase tracking-wider">날짜별 예외 등록</h4>
                    </div>
                    <p className="text-11 font-bold text-ios-gray leading-relaxed mb-5">
                        특정 날짜만 쉬거나(전체 휴무), 그날만 일부 세션을 빼거나 없던 세션을 더할 수 있습니다(세션 조정).
                    </p>

                    {overridesMissing && (
                        <div className="mb-4 p-3 rounded-sm bg-amber-50 border border-amber-200 text-11 font-bold text-amber-800 leading-relaxed">
                            '세션 조정'을 쓰려면 supabase_sca_kiosk.sql 을 다시 실행해야 합니다. (전체 휴무는 지금도 사용 가능)
                        </div>
                    )}

                    <form onSubmit={handleAddException} className="space-y-4 mb-8">
                        <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-sm">
                            {[
                                { k: 'closed', label: '전체 휴무' },
                                { k: 'adjust', label: '세션 조정' }
                            ].map(opt => (
                                <button
                                    key={opt.k}
                                    type="button"
                                    disabled={opt.k === 'adjust' && overridesMissing}
                                    onClick={() => pickDate(newException.date, opt.k)}
                                    className={`py-2 rounded-sm text-11 font-black transition-all disabled:opacity-30 ${
                                        newException.kind === opt.k ? 'bg-white text-ios-ink shadow-xs' : 'text-ios-gray hover:text-ios-ink'
                                    }`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>

                        <div className="space-y-1">
                            <p className="text-10 font-black text-ios-gray uppercase tracking-widest px-1">날짜 선택 {showCalendar ? '(위 달력에서 눌러도 됩니다)' : "('운영 캘린더'에서 날짜를 눌러도 됩니다)"}</p>
                            <input 
                                type="date" 
                                value={newException.date}
                                onChange={(e) => pickDate(e.target.value)}
                                className="w-full bg-gray-50 border-none rounded-sm px-3 py-3 text-xs font-bold focus:ring-1 focus:ring-ios-indigo transition-all outline-hidden"
                            />
                        </div>

                        {newException.kind === 'adjust' && newException.date && (
                            <div className="space-y-1">
                                <p className="text-10 font-black text-ios-gray uppercase tracking-widest px-1">
                                    그날 운영할 세션 ({['일', '월', '화', '수', '목', '금', '토'][parseISO(newException.date).getDay()]}요일 기본값에서 바꿀 것만 체크를 바꾸세요)
                                </p>
                                {sessions.length === 0 && (
                                    <p className="text-11 font-bold text-ios-gray px-1 py-2">등록된 세션이 없습니다. 위 '세션' 영역에서 먼저 세션을 만드세요.</p>
                                )}
                                <div className="space-y-1.5">
                                    {sessions.map(s => {
                                        const base = baseActiveFor(newException.date).includes(s.id);
                                        const on = !!adjustChecks[s.id];
                                        const changed = on !== base;
                                        return (
                                            <label key={s.id} className={`flex items-center gap-3 px-3 py-2.5 rounded-sm border cursor-pointer transition-all ${
                                                changed ? 'bg-amber-50 border-amber-200' : 'bg-gray-50 border-transparent'
                                            }`}>
                                                <input
                                                    type="checkbox"
                                                    checked={on}
                                                    onChange={() => setAdjustChecks(prev => ({ ...prev, [s.id]: !prev[s.id] }))}
                                                    className="w-4 h-4 rounded border-gray-300 text-ios-indigo focus:ring-ios-indigo/20"
                                                />
                                                <span className="flex-1 min-w-0">
                                                    <span className="block text-xs font-black text-ios-ink truncate">{s.name}</span>
                                                    <span className="block text-10 font-bold text-ios-gray">{fmtTime(s.start_time)} ~ {fmtTime(s.end_time)}</span>
                                                </span>
                                                <span className={`text-10 font-black whitespace-nowrap ${changed ? 'text-amber-700' : 'text-ios-gray'}`}>
                                                    {changed ? (on ? '그날만 추가' : '그날만 빼기') : (base ? '기본 운영' : (inQuarter(newException.date) ? '기본 미운영' : '운영 기간 밖'))}
                                                </span>
                                            </label>
                                        );
                                    })}
                                </div>
                                <p className="text-10 font-bold text-ios-gray px-1 pt-1 leading-relaxed">
                                    체크를 바꾼 뒤 아래 '이 날짜 세션 조정 저장'을 눌러야 반영됩니다.
                                </p>

                                {/* 그날 하루만 운영하는 특별 세션 */}
                                <div className="mt-4 rounded-sm border border-amber-200 bg-amber-50/50 p-3 space-y-3">
                                    <p className="text-11 font-black text-amber-900">★ 이 날짜에만 특별 세션</p>
                                    {oneOffsOn(newException.date).length === 0 && (
                                        <p className="text-10 font-bold text-ios-gray">등록된 특별 세션이 없습니다.</p>
                                    )}
                                    {oneOffsOn(newException.date).map(o => (
                                        <div key={o.id} className="flex items-center gap-2 bg-white rounded-sm border border-amber-100 px-3 py-2">
                                            <span className="flex-1 min-w-0">
                                                <span className="block text-xs font-black text-ios-ink truncate">★{o.name} <span className="text-ios-gray font-bold">{fmtTime(o.start_time)} ~ {fmtTime(o.end_time)}</span></span>
                                                <span className="block text-10 font-bold text-amber-800">{attachLabel(attachInfo(o.one_off_date, o.start_time, o.end_time))}</span>
                                                {attachInfo(o.one_off_date, o.start_time, o.end_time) && (
                                                    <span className="flex items-center gap-1.5 mt-1 text-10 font-black">
                                                        <span className={o.duty_separate ? 'text-ios-indigo' : 'text-ios-gray'}>
                                                            감독: {o.duty_separate ? '따로 정함 (감독표에 칸이 따로 생김)' : '기존 묶음 감독이 이어서 맡음'}
                                                        </span>
                                                        <button type="button" onClick={() => setOneOffDuty(o, !o.duty_separate)}
                                                            className="px-1.5 py-0.5 rounded border border-gray-200 text-ios-gray hover:text-ios-ink">바꾸기</button>
                                                    </span>
                                                )}
                                                {sessions.some(s => effectiveActiveFor(o.one_off_date).has(s.id) && isOverlap(s, o)) && (
                                                    <span className="block text-10 font-black text-red-600">⚠ 일반 세션과 시간이 겹칩니다. 겹치는 세션을 끄거나 이 특별 세션을 지우세요.</span>
                                                )}
                                            </span>
                                            <button type="button" onClick={() => deleteOneOff(o)} className="p-1.5 text-ios-gray hover:text-ios-rose" title="특별 세션 삭제">
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    ))}

                                    <div className="space-y-2 pt-1">
                                        <input
                                            type="text"
                                            value={newOneOff.name}
                                            onChange={(e) => setNewOneOff(prev => ({ ...prev, name: e.target.value }))}
                                            placeholder="특별 세션 이름 (예: 시험 대비 야간)"
                                            className="w-full bg-white border border-amber-100 rounded-sm px-3 py-2.5 text-xs font-bold focus:ring-1 focus:ring-amber-400 outline-hidden"
                                        />
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <TimePickerPopover label="특별 세션 시작 시간" value={newOneOff.start} onChange={(v) => setNewOneOff(prev => ({ ...prev, start: v }))} />
                                            <span className="text-xs font-black text-ios-gray">~</span>
                                            <TimePickerPopover label="특별 세션 종료 시간" value={newOneOff.end} onChange={(v) => setNewOneOff(prev => ({ ...prev, end: v }))} />
                                        </div>
                                        {newOneOffProblem ? (
                                            <p className="text-10 font-black text-red-600 leading-relaxed">⚠ {newOneOffProblem}</p>
                                        ) : (
                                            <p className="text-10 font-bold text-amber-800 leading-relaxed">
                                                {attachLabel(attachInfo(newException.date, newOneOff.start, newOneOff.end))}
                                            </p>
                                        )}
                                        {/* 묶음에 이어 붙을 때: 감독을 어떻게 할지 (단독 세션은 원래 감독 칸이 따로 생김) */}
                                        {!newOneOffProblem && attachInfo(newException.date, newOneOff.start, newOneOff.end) && (
                                            <div className="space-y-1">
                                                <p className="text-10 font-black text-amber-900">이 시간의 감독</p>
                                                {[
                                                    [false, '기존 감독이 이어서 맡음', '시간만 늘어남 · 그 묶음에 배정된 선생님이 끝까지 감독'],
                                                    [true, '감독을 따로 정함', "감독표에 칸이 따로 생김 · '빈 칸만 채우기'나 [바꾸기]로 배정, 또는 '감독 없음'"],
                                                ].map(([v, t, d]) => (
                                                    <label key={t} className={`flex items-start gap-2 px-2 py-1.5 rounded-sm border cursor-pointer ${!!newOneOff.dutySeparate === v ? 'border-amber-400 bg-white' : 'border-transparent'}`}>
                                                        <input type="radio" checked={!!newOneOff.dutySeparate === v} onChange={() => setNewOneOff(prev => ({ ...prev, dutySeparate: v }))} className="mt-0.5" />
                                                        <span>
                                                            <span className="block text-11 font-black text-ios-ink">{t}</span>
                                                            <span className="block text-10 font-bold text-ios-gray">{d}</span>
                                                        </span>
                                                    </label>
                                                ))}
                                            </div>
                                        )}
                                        <button
                                            type="button"
                                            onClick={addOneOff}
                                            disabled={savingOneOff || !!newOneOffProblem || !newOneOff.name.trim()}
                                            className="w-full py-2.5 bg-amber-500 text-white rounded-sm font-black text-11 flex items-center justify-center gap-1.5 hover:bg-amber-600 transition-all disabled:opacity-40"
                                        >
                                            <Plus className="w-3 h-3" /> 특별 세션 추가 (바로 저장)
                                        </button>
                                        <p className="text-10 font-bold text-ios-gray leading-relaxed">
                                            그날 운영하는 세션과 1초라도 겹치면 등록되지 않습니다. 묶음 시작 전·종료 후 {ATTACH_GAP_MIN}분 이내면 그 묶음에 이어 붙어 QR 한 번으로 이용합니다. 이어 붙여도 지각·조퇴는 원래 묶음 시간으로 판단합니다.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="space-y-1">
                            <p className="text-10 font-black text-ios-gray uppercase tracking-widest px-1">
                                사유 입력{newException.kind === 'adjust' ? ' (선택)' : ''}
                            </p>
                            <input 
                                type="text" 
                                placeholder={newException.kind === 'adjust' ? '예: 시험 기간, 학교 행사' : '예: 재량휴업일, 시설 점검 등'}
                                value={newException.reason}
                                onChange={(e) => setNewException({...newException, reason: e.target.value})}
                                className="w-full bg-gray-50 border-none rounded-sm px-3 py-3 text-xs font-bold focus:ring-1 focus:ring-ios-indigo transition-all outline-hidden"
                            />
                        </div>
                        <button 
                            type="submit"
                            disabled={newException.kind === 'closed' ? !newException.reason : (savingAdjust || sessions.length === 0)}
                            className="w-full py-3 bg-ios-ink text-white rounded-sm font-black text-11 uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-gray-800 transition-all disabled:opacity-30 disabled:hover:bg-ios-ink"
                        >
                            {newException.kind === 'closed'
                                ? <><Plus className="w-3 h-3" /> 휴무일 등록하기</>
                                : <><SlidersHorizontal className="w-3 h-3" /> 이 날짜 세션 조정 저장</>}
                        </button>
                    </form>

                    <div className="space-y-2">
                        <p className="text-10 font-black text-ios-gray uppercase tracking-widest px-1 border-b border-gray-50 pb-2 mb-4">등록된 예외 목록</p>
                        <div className="space-y-3 max-h-72 overflow-y-auto pr-2">
                            {exceptions.length === 0 && overrides.length === 0 && (
                                <p className="text-10 text-ios-gray italic text-center py-4">등록된 휴무일·세션 조정이 없습니다.</p>
                            )}
                            {[
                                ...exceptions.map(ex => ({ type: 'closed', date: ex.exception_date, ex })),
                                ...[...new Set([...overrides.map(o => o.override_date), ...oneOffs.map(o => o.one_off_date)])].map(d => ({ type: 'adjust', date: d, list: overridesOn(d) }))
                            ].sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type)).map(item => item.type === 'closed' ? (
                                <div key={`c-${item.ex.id}`} className="flex items-center gap-3 p-3 bg-gray-50 rounded-sm hover:bg-ios-rose/5 transition-all group border border-transparent hover:border-ios-rose/10">
                                    <div className="flex-1 min-w-0">
                                        <p className="text-11 font-black text-ios-ink flex items-center gap-1.5">
                                            {item.date}
                                            <span className="text-9 font-black bg-red-100 text-red-600 px-1.5 py-0.5 rounded-full">휴무</span>
                                        </p>
                                        <p className="text-10 font-bold text-ios-gray truncate">{item.ex.reason}</p>
                                    </div>
                                    <button 
                                        onClick={() => handleDeleteException(item.ex.id)}
                                        className="p-1.5 text-ios-gray hover:text-ios-rose transition-colors opacity-0 group-hover:opacity-100"
                                        title="휴무 삭제"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            ) : (
                                <div key={`a-${item.date}`} className="flex items-center gap-3 p-3 bg-amber-50/60 rounded-sm hover:bg-amber-50 transition-all group border border-transparent hover:border-amber-200">
                                    <button type="button" onClick={() => pickDate(item.date, 'adjust')} className="flex-1 min-w-0 text-left" title="눌러서 수정">
                                        <p className="text-11 font-black text-ios-ink flex items-center gap-1.5">
                                            {item.date}
                                            <span className="text-9 font-black bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full">세션 조정</span>
                                        </p>
                                        <p className="text-10 font-bold text-amber-800 truncate">
                                            {[
                                                ...item.list.map(o => `${o.is_active ? '+' : '−'}${sessionName(o.session_id)}`),
                                                ...oneOffsOn(item.date).map(sessionLabel)
                                            ].join(', ')}
                                        </p>
                                        {(item.list.find(o => o.reason)?.reason || oneOffsOn(item.date).find(o => o.one_off_reason)?.one_off_reason) && (
                                            <p className="text-10 font-bold text-ios-gray truncate">
                                                {item.list.find(o => o.reason)?.reason || oneOffsOn(item.date).find(o => o.one_off_reason)?.one_off_reason}
                                            </p>
                                        )}
                                    </button>
                                    <button 
                                        onClick={() => deleteAdjust(item.date)}
                                        className="p-1.5 text-ios-gray hover:text-ios-rose transition-colors opacity-0 group-hover:opacity-100"
                                        title="조정 삭제 (요일 기본으로 되돌림)"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>}
        </div>
    );
};

export default OperationManager;
