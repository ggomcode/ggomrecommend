import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Users, Armchair, Map as MapIcon, List, AlertTriangle, ClipboardList, X, Search, LogOut, Ban, LogIn, Clock, ShieldAlert } from 'lucide-react';
import { format, subDays } from 'date-fns';
import { ko } from 'date-fns/locale';
import { supabase } from '../../lib/supabase';
import { seatLabel } from '../../student/SeatPickerMobile';
import TodayAttendancePreview from './TodayAttendancePreview';
import KioskDutySign from '../../kiosk/KioskDutySign';

// ────────────────────────────────────────────────────────────────
// 실시간 출석 현황 (관리자 메뉴 + 교사 휴대폰 '실시간 출석 현황')
//  · 좌석 지도/목록에 지금 앉아 있는 학생 표시 (학생이 QR 로 입·퇴실하면 바로 반영)
//  · 수동 입실·퇴실·무효 처리, 퇴실 누락 구제 (모두 사유 필수, 기록에 '수동' 표시)
//  · 오늘 기록: 확정 전 실시간 출결 판정
// ────────────────────────────────────────────────────────────────

const DEFAULT_SIZE = 72;
// 공간 배치 편집(FloorPlanEditor)의 좌석 번호 글꼴과 같게
const SEAT_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter';
const isSeat = (s) => !s.type || s.type === 'seat';
const hm = (iso) => (iso ? format(new Date(iso), 'HH:mm') : '');
const nowHM = () => format(new Date(), 'HH:mm');
const todayStr = () => format(new Date(), 'yyyy-MM-dd');
const elapsedText = (iso) => {
    const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분째` : `${m}분째`;
};
const toKstIso = (date, time) => `${date}T${time}:00+09:00`;
const QUICK_REASONS = ['태블릿 고장', '휴대폰 문제', 'QR 깜빡함', '인터넷 장애'];

function groupStatus(w, now) {
    const t = now;
    if (t < Date.parse(w.entry_open)) return { label: '예정', cls: 'bg-gray-100 text-ios-gray' };
    if (t < Date.parse(w.core_start || w.group_start)) return { label: '입실 가능', cls: 'bg-ios-indigo/10 text-ios-indigo' };
    if (t <= Date.parse(w.group_end)) return { label: '진행 중', cls: 'bg-ios-emerald/10 text-ios-emerald' };
    if (t <= Date.parse(w.exit_close)) return { label: '퇴실 마감 중', cls: 'bg-amber-100 text-amber-800' };
    return { label: '종료', cls: 'bg-gray-100 text-ios-gray' };
}

// ── 사유 + 시각 입력 ─────────────────────────────────────────────
function ReasonTimeForm({ timeLabel, date, defaultTime, requireTime, submitLabel, danger, onSubmit, onCancel, busy, hint }) {
    const [note, setNote] = useState('');
    const [time, setTime] = useState(defaultTime || nowHM());
    const [edited, setEdited] = useState(!!requireTime);
    return (
        <div className="space-y-3">
            {timeLabel && (
                <label className="block space-y-1">
                    <span className="text-xs font-black text-ios-gray">{timeLabel} {date && <span className="font-bold">({date})</span>}</span>
                    <input type="time" value={time} onChange={(e) => { setTime(e.target.value); setEdited(true); }}
                        className="w-full text-lg font-black border border-gray-200 rounded-xl px-4 py-3" />
                    {!requireTime && <span className="text-[11px] font-bold text-ios-gray">그대로 두면 지금 시각으로 기록됩니다.</span>}
                </label>
            )}
            <label className="block space-y-1">
                <span className="text-xs font-black text-ios-gray">사유 (필수)</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 태블릿 고장"
                    className="w-full text-base font-bold border border-gray-200 rounded-xl px-4 py-3" />
            </label>
            <div className="flex flex-wrap gap-1.5">
                {QUICK_REASONS.map((r) => (
                    <button key={r} type="button" onClick={() => setNote(r)} className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-gray-100 text-ios-gray hover:bg-gray-200">{r}</button>
                ))}
            </div>
            {hint && <p className="text-[11px] font-bold text-ios-gray leading-relaxed">{hint}</p>}
            <div className="flex gap-2 pt-1">
                <button type="button" onClick={onCancel} className="flex-1 py-3 rounded-xl font-black text-[#1C1C1E] bg-gray-100">취소</button>
                <button type="button" disabled={busy || !note.trim()}
                    onClick={() => onSubmit({ note: note.trim(), time: edited ? time : null })}
                    className={`flex-2 py-3 rounded-xl font-black text-white disabled:opacity-40 ${danger ? 'bg-red-600' : 'bg-[#1C1C1E]'}`}>
                    {busy ? '처리 중...' : submitLabel}
                </button>
            </div>
        </div>
    );
}

// ── 화면 가운데(휴대폰은 아래) 창 ─────────────────────────────────
function Sheet({ title, onClose, children }) {
    return (
        <div className="fixed inset-0 z-80 bg-black/40 flex items-end md:items-center justify-center" onClick={onClose}>
            <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-3xl shadow-2xl p-6 max-h-[90dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-black text-[#1C1C1E]">{title}</h3>
                    <button onClick={onClose} className="p-2 rounded-full hover:bg-gray-100"><X className="w-5 h-5 text-ios-gray" /></button>
                </div>
                {children}
            </div>
        </div>
    );
}

// 좌석 구역 색을 흰색(또는 검정)과 섞기 → 빈자리는 옅은 파스텔, 글씨는 같은 색 계열로 진하게
function mixColor(hex, target, amount) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    const base = m ? m[1] : 'F57C00';
    const c = [0, 2, 4].map((i) => parseInt(base.slice(i, i + 2), 16));
    const t = target === 'white' ? 255 : 0;
    return `rgb(${c.map((v) => Math.round(v + (t - v) * amount)).join(',')})`;
}

// ── 좌석 지도 (화면 너비에 맞춰 축소) ─────────────────────────────
function StaffSeatMap({ items, visitBySeat, onSeat }) {
    const boxRef = useRef(null);
    const [width, setWidth] = useState(800);
    useEffect(() => {
        const el = boxRef.current;
        if (!el) return undefined;
        const ro = new ResizeObserver(() => setWidth(el.clientWidth));
        ro.observe(el);
        setWidth(el.clientWidth);
        return () => ro.disconnect();
    }, []);
    const b = useMemo(() => {
        if (!items.length) return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
        return {
            minX: Math.min(...items.map((s) => s.pos_x || 0)),
            minY: Math.min(...items.map((s) => s.pos_y || 0)),
            maxX: Math.max(...items.map((s) => (s.pos_x || 0) + (s.width || DEFAULT_SIZE))),
            maxY: Math.max(...items.map((s) => (s.pos_y || 0) + (s.height || DEFAULT_SIZE))),
        };
    }, [items]);
    // 좌석이 너무 작아지지 않게 최소 배율 0.45 (넘치면 가로 스크롤)
    const scale = Math.min(1.2, Math.max(0.45, (width - 16) / Math.max(1, b.maxX - b.minX)));

    if (!items.length) return <p className="text-sm font-bold text-ios-gray p-6 text-center">'공간 배치 편집'에서 좌석을 먼저 배치하세요.</p>;
    return (
        <div ref={boxRef} className="w-full overflow-auto">
            {/* 화면이 배치보다 넓으면 가운데 정렬 (좁으면 왼쪽부터 가로 스크롤) */}
            <div className="relative mx-auto" style={{ width: (b.maxX - b.minX) * scale + 16, height: (b.maxY - b.minY) * scale + 16 }}>
                {items.map((s) => {
                    const base = {
                        position: 'absolute', left: ((s.pos_x || 0) - b.minX) * scale + 8, top: ((s.pos_y || 0) - b.minY) * scale + 8,
                        width: (s.width || DEFAULT_SIZE) * scale, height: (s.height || DEFAULT_SIZE) * scale,
                        transform: `rotate(${s.rotation || 0}deg)`, transformOrigin: 'top left',
                    };
                    if (!isSeat(s)) {
                        return (
                            <div key={s.id} style={{ ...base, background: s.bg_color || '#E5E5EA', border: `1px solid ${s.stroke_color || '#D1D1D6'}`, color: s.text_color || '#8E8E93', fontSize: Math.max(7, (s.font_size || 10) * scale) }}
                                className="flex items-center justify-center font-bold overflow-hidden pointer-events-none">{s.label}</div>
                        );
                    }
                    const v = visitBySeat.get(s.id);
                    const color = s.zone_color || '#F57C00';
                    // 사용 중: 구역 색 진하게 / 빈자리: 구역 색 옅은 파스텔 / 사용 금지: 흰색 + '(사용불가)'
                    const style = s.is_disabled
                        ? { background: '#fff', color: '#AEAEB2', borderColor: '#E5E5EA' }
                        : v ? { background: color, color: '#fff', borderColor: color }
                            : { background: mixColor(color, 'white', 0.82), color: mixColor(color, 'black', 0.35), borderColor: mixColor(color, 'white', 0.5) };
                    // 좌석번호·'사용불가' 글자: 공간 배치 편집과 같은 폰트·크기(12)·굵기(900)·위치(왼쪽 위 6px)
                    const seatText = { fontFamily: SEAT_FONT, fontWeight: 900, fontSize: Math.max(7, 12 * scale), lineHeight: 1 };
                    return (
                        <button key={s.id} type="button" onClick={() => onSeat(s, v)}
                            style={{ ...base, ...style, borderWidth: Math.max(1, 2 * scale), borderRadius: 8 * scale, fontSize: Math.max(8, 12 * scale), paddingTop: 14 * scale }}
                            className="relative overflow-hidden border-solid font-black flex flex-col items-center justify-center leading-tight hover:ring-2 hover:ring-ios-indigo/40">
                            <span className="absolute whitespace-nowrap" style={{ ...seatText, left: 6 * scale, top: 6 * scale }}>{seatLabel(s)}</span>
                            {/* 사용 중: 학번 / 이름 줄을 나눠 표시 */}
                            {v && v.student?.username && <span className="truncate max-w-full px-0.5 tabular-nums" style={{ fontSize: Math.max(7, 11 * scale) }}>{v.student.username}</span>}
                            {v && <span className="truncate max-w-full px-0.5" style={{ fontSize: Math.max(8, 13 * scale) }}>{v.student?.full_name || '?'}</span>}
                            {s.is_disabled && <span style={seatText}>사용불가</span>}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

// ── 메인 ─────────────────────────────────────────────────────────
export default function LivePresence({ mobile = false }) {
    const [zones, setZones] = useState([]);
    const [zoneId, setZoneId] = useState(null);
    const [items, setItems] = useState([]);
    const [openVisits, setOpenVisits] = useState([]);
    const [missed, setMissed] = useState([]);
    const [windows, setWindows] = useState([]);
    const [strikes, setStrikes] = useState([]);   // 퇴실 누락 스트라이크 (지금 운영 기간)
    // 넓은 화면(PC): 좌석 지도 아래에 재실 학생 표를 함께 / 휴대폰: 목록과 지도를 탭으로
    const [wide, setWide] = useState(() => !mobile && window.innerWidth >= 768);
    useEffect(() => {
        if (mobile) return undefined;
        const onResize = () => setWide(window.innerWidth >= 768);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [mobile]);
    const [tab, setTab] = useState(() => (!mobile && window.innerWidth >= 768 ? 'map' : 'list'));
    useEffect(() => { if (wide && tab === 'list') setTab('map'); }, [wide, tab]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [sheet, setSheet] = useState(null);     // { kind, seat, visit }
    const [busy, setBusy] = useState(false);
    const [query, setQuery] = useState('');
    const [now, setNow] = useState(Date.now());
    // 공용 교사 계정(teacher)으로 들어온 경우: 수동 처리 기록은 그날 감독 서명한 교사 이름으로 남김
    const [sharedAccount, setSharedAccount] = useState(false);
    const [gate, setGate] = useState(null);        // { slot, today, resolve }
    const [gateSign, setGateSign] = useState(null); // 서명 화면 열기 { slot, resolve }
    useEffect(() => {
        supabase.auth.getUser().then(({ data }) => setSharedAccount(String(data?.user?.email || '').split('@')[0].toLowerCase() === 'teacher'));
    }, []);

    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 30 * 1000);
        return () => clearInterval(id);
    }, []);

    useEffect(() => {
        supabase.from('zones').select('id, name').eq('is_active', true).order('created_at', { ascending: true })
            .then(({ data }) => {
                setZones(data || []);
                const saved = Number(sessionStorage.getItem('scaSelectedZoneId'));
                setZoneId((data || []).some((z) => z.id === saved) ? saved : data?.[0]?.id ?? null);
            });
    }, []);

    const loadLive = useCallback(async () => {
        if (!zoneId) return;
        const since = format(subDays(new Date(), 7), 'yyyy-MM-dd');
        const [openRes, missedRes, winRes, strikeRes] = await Promise.all([
            supabase.from('visits')
                .select('id, seat_id, check_in_at, check_in_source, note, student:profiles_student(id, full_name, username)')
                .eq('zone_id', zoneId).eq('status', 'open').order('check_in_at', { ascending: true }),
            supabase.from('visits')
                .select('id, seat_id, check_in_at, note, student:profiles_student(id, full_name, username), seat:seats(display_number, seat_number)')
                .eq('zone_id', zoneId).eq('status', 'no_checkout').gte('check_in_at', `${since}T00:00:00+09:00`)
                .order('check_in_at', { ascending: false }),
            supabase.rpc('session_group_windows', { p_date: todayStr(), p_zone_id: zoneId }),
            supabase.rpc('strike_overview'),
        ]);
        setStrikes(strikeRes.error ? [] : (strikeRes.data || []));
        if (openRes.error) { setError(openRes.error.message); return; }
        setError('');
        setOpenVisits(openRes.data || []);
        setMissed(missedRes.data || []);
        setWindows(winRes.data || []);
        setNow(Date.now());
    }, [zoneId]);

    useEffect(() => {
        if (!zoneId) return undefined;
        let alive = true;
        sessionStorage.setItem('scaSelectedZoneId', String(zoneId));
        setLoading(true);
        supabase.from('seats').select('*').eq('zone_id', zoneId).then(({ data }) => {
            if (!alive) return;
            setItems(data || []);
        });
        loadLive().finally(() => alive && setLoading(false));
        // 학생이 입·퇴실하면 좌석 사용 현황이 바뀜 → 바로 다시 불러오기 (+30초마다 보조 확인)
        const channel = supabase
            .channel(`sca-live-${zoneId}-${Math.random().toString(36).slice(2)}`)
            .on('postgres_changes', { event: '*', schema: 'sca', table: 'seat_occupancy', filter: `zone_id=eq.${zoneId}` }, () => loadLive())
            .subscribe();
        const poll = setInterval(loadLive, 30 * 1000);
        return () => { alive = false; supabase.removeChannel(channel); clearInterval(poll); };
    }, [zoneId, loadLive]);

    const visitBySeat = useMemo(() => new Map(openVisits.filter((v) => v.seat_id).map((v) => [v.seat_id, v])), [openVisits]);
    const seats = items.filter(isSeat);
    const seatById = useMemo(() => new Map(items.map((s) => [s.id, s])), [items]);
    const usable = seats.filter((s) => !s.is_disabled);
    const free = usable.filter((s) => !visitBySeat.has(s.id)).length;

    // 처리할 교사 이름 정하기 (공용 계정만). 돌려주는 값: 이름 / null(필요 없음) / undefined(취소)
    //  · 지금 시간대 감독 칸에 서명이 있으면 그 이름을 한 번 확인 (이 기기에서 같은 칸은 다시 묻지 않음)
    //  · 서명 전이면 감독 서명부터 → 서명한 이름으로 처리. 다른 교사가 처리하면 그 교사가 서명(재서명)
    const pickSlot = (slots) => {
        const t = Date.now();
        const mine = slots.filter((s) => s.zone_id === zoneId && !s.no_duty).sort((a, b) => String(a.core_start).localeCompare(String(b.core_start)));
        return [...mine].reverse().find((s) => new Date(s.core_start).getTime() - 130 * 60000 <= t) || mine[0] || null;
    };
    const loadDuty = async () => {
        const { data, error: e } = await supabase.rpc('duty_today');
        if (e) { alert(e.message); return null; }
        return data;
    };
    const ensureActor = async () => {
        if (!sharedAccount) return null;
        const data = await loadDuty();
        if (!data) return undefined;
        const slot = pickSlot(data.slots || []);
        if (!slot) {
            const n = window.prompt('오늘 이 장소에는 감독 시간이 없습니다. 처리하는 선생님 성함을 입력하세요.');
            return n?.trim() || undefined;
        }
        const key = `sca_actor_ok_${data.today}_${slot.zone_id}_${slot.group_key}`;
        if (slot.signed_at && slot.signer_name && sessionStorage.getItem(key) === slot.signer_name) return slot.signer_name;
        return new Promise((resolve) => setGate({ slot, key, resolve }));
    };
    const closeGate = (value) => { const g = gate; setGate(null); g?.resolve(value); };
    const confirmGate = () => { sessionStorage.setItem(gate.key, gate.slot.signer_name); closeGate(gate.slot.signer_name); };
    const openGateSign = () => { const g = gate; setGate(null); setGateSign(g); };
    const afterGateSign = async () => {
        const g = gateSign;
        setGateSign(null);
        const data = await loadDuty();
        const slot = data && (data.slots || []).find((s) => s.zone_id === g.slot.zone_id && s.group_key === g.slot.group_key);
        if (slot?.signed_at && slot.signer_name) {
            sessionStorage.setItem(g.key, slot.signer_name);
            g.resolve(slot.signer_name);
        } else {
            alert('감독 서명이 되지 않아 처리하지 않았습니다. 서명한 뒤 다시 처리해 주세요.');
            g.resolve(undefined);
        }
    };

    const run = async (fn, params, okMsg) => {
        const actor = await ensureActor();
        if (actor === undefined) return false;
        setBusy(true);
        const { error: e } = await supabase.rpc(fn, actor ? { ...params, p_actor: actor } : params);
        setBusy(false);
        if (e) { alert(e.message); return false; }
        setSheet(null);
        if (okMsg) alert(okMsg);
        loadLive();
        return true;
    };

    const onSeat = (seat, visit) => {
        if (visit) setSheet({ kind: 'visit', seat, visit });
        else if (seat.is_disabled) alert(`${seatLabel(seat)} 좌석은 사용 금지된 좌석입니다.${seat.disabled_reason ? ` (${seat.disabled_reason})` : ''}`);
        else setSheet({ kind: 'checkin', seat });
    };

    const filteredOpen = openVisits.filter((v) => {
        const q = query.trim();
        if (!q) return true;
        return (v.student?.full_name || '').includes(q) || (v.student?.username || '').includes(q) || seatLabel(seatById.get(v.seat_id)).includes(q);
    }).sort((a, b) => seatLabel(seatById.get(a.seat_id)).localeCompare(seatLabel(seatById.get(b.seat_id)), 'ko', { numeric: true }));

    const tabs = [
        ...(wide
            ? [{ id: 'map', label: `좌석 지도 · 재실 학생 ${openVisits.length}명`, icon: MapIcon }]
            : [{ id: 'list', label: `재실 목록 ${openVisits.length}`, icon: List }, { id: 'map', label: '좌석 지도', icon: MapIcon }]),
        { id: 'missed', label: `퇴실 누락 ${missed.length}`, icon: AlertTriangle, alert: missed.length > 0 },
        { id: 'strike', label: `스트라이크 ${strikes.length}${strikes.some((x) => x.banned) ? ` · 제한 ${strikes.filter((x) => x.banned).length}` : ''}`, icon: ShieldAlert, alert: strikes.some((x) => x.banned) },
        { id: 'today', label: '오늘 기록', icon: ClipboardList },
    ];
    const mdText = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');
    const releaseStrike = async (x) => {
        const reason = window.prompt(`${x.student_name} 학생의 이용 제한(스트라이크 ${x.strikes}회)을 해제할까요?
해제하면 이번 운영 기간 스트라이크를 0회부터 다시 셉니다.

해제 사유를 입력하세요 (관리자만 가능):`);
        if (!reason || !reason.trim()) return;
        const { error: e } = await supabase.rpc('strike_release', { p_student_id: x.student_id, p_reason: reason.trim() });
        if (e) return alert(e.message);
        alert('해제했습니다.');
        loadLive();
    };

    return (
        <div className={`${mobile ? '' : 'bg-white rounded-t-md h-full overflow-y-auto'} animate-spring-up`}>
            <div className={`${mobile ? 'p-4' : 'p-6 md:p-8'} space-y-5 max-w-6xl mx-auto`}>
                {/* 머리 */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        {!mobile && <h2 className="text-2xl font-black text-[#1C1C1E] tracking-tight">실시간 출석 현황</h2>}
                        <p className="text-sm font-bold text-ios-gray">{format(new Date(now), 'M월 d일 HH:mm')} 기준 · 학생이 QR로 입·퇴실하면 바로 반영됩니다</p>
                    </div>
                    <div className="flex items-center gap-2">
                        {zones.length > 1 && (
                            <select value={zoneId ?? ''} onChange={(e) => setZoneId(Number(e.target.value))}
                                className="text-sm font-black border border-gray-200 rounded-lg px-3 py-2">
                                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                            </select>
                        )}
                        <button onClick={loadLive} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" title="새로고침">
                            <RefreshCw className={`w-4 h-4 text-ios-gray ${loading ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {error && <p className="text-sm font-bold text-red-600 bg-red-50 rounded-xl p-3">불러오지 못했습니다: {error}</p>}

                {/* 요약 */}
                <div className="grid grid-cols-3 gap-2">
                    <div className="bg-ios-indigo/5 rounded-2xl p-3 md:p-4">
                        <p className="flex items-center gap-1 text-[11px] font-black text-ios-indigo"><Users className="w-3.5 h-3.5" /> 재실</p>
                        <p className="text-2xl md:text-3xl font-black text-[#1C1C1E]">{openVisits.length}<span className="text-sm text-ios-gray ml-0.5">명</span></p>
                    </div>
                    <div className="bg-ios-emerald/5 rounded-2xl p-3 md:p-4">
                        <p className="flex items-center gap-1 text-[11px] font-black text-ios-emerald"><Armchair className="w-3.5 h-3.5" /> 빈자리</p>
                        <p className="text-2xl md:text-3xl font-black text-[#1C1C1E]">{free}<span className="text-sm text-ios-gray ml-0.5">/ {usable.length}</span></p>
                    </div>
                    <div className={`rounded-2xl p-3 md:p-4 ${missed.length ? 'bg-red-50' : 'bg-gray-50'}`}>
                        <p className={`flex items-center gap-1 text-[11px] font-black ${missed.length ? 'text-red-600' : 'text-ios-gray'}`}><AlertTriangle className="w-3.5 h-3.5" /> 퇴실 누락(7일)</p>
                        <p className="text-2xl md:text-3xl font-black text-[#1C1C1E]">{missed.length}<span className="text-sm text-ios-gray ml-0.5">건</span></p>
                    </div>
                </div>

                {/* 오늘 세션 묶음 */}
                <div className="flex flex-wrap gap-2">
                    {windows.length === 0 ? (
                        <span className="text-xs font-bold text-ios-gray">오늘은 운영하는 세션이 없습니다.</span>
                    ) : windows.map((w) => {
                        const st = groupStatus(w, now);
                        return (
                            <span key={w.group_key} className="flex items-center gap-1.5 bg-white border border-gray-100 rounded-full pl-3 pr-1.5 py-1 text-xs font-black text-[#1C1C1E] shadow-xs">
                                <Clock className="w-3.5 h-3.5 text-ios-gray" />
                                {w.group_name} {hm(w.core_start)}~{hm(w.core_end)}{w.has_extension ? ' ★' : ''}
                                <span className={`px-2 py-0.5 rounded-full text-[10px] ${st.cls}`}>{st.label}</span>
                            </span>
                        );
                    })}
                </div>

                {/* 탭 */}
                <div className="flex gap-1 p-1 bg-gray-100 rounded-xl overflow-x-auto">
                    {tabs.map((t) => (
                        <button key={t.id} onClick={() => setTab(t.id)}
                            className={`flex-1 min-w-fit flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black whitespace-nowrap ${tab === t.id ? 'bg-white text-[#1C1C1E] shadow-xs' : t.alert ? 'text-red-600' : 'text-ios-gray'}`}>
                            <t.icon className="w-3.5 h-3.5" /> {t.label}
                        </button>
                    ))}
                </div>

                {tab === 'map' && (
                    <div className="space-y-2">
                        <div className="border border-gray-100 rounded-2xl p-2">
                            <StaffSeatMap items={items} visitBySeat={visitBySeat} onSeat={onSeat} />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-bold text-ios-gray">
                            <span className="flex items-center gap-1"><i className="w-3.5 h-3.5 rounded inline-block bg-ios-indigo" />사용 중 (구역 색 진하게 + 학생 이름)</span>
                            <span className="flex items-center gap-1"><i className="w-3.5 h-3.5 rounded inline-block border" style={{ background: mixColor('#F57C00', 'white', 0.82), borderColor: mixColor('#F57C00', 'white', 0.5) }} />빈자리 (구역 색 옅게)</span>
                            <span className="flex items-center gap-1"><i className="w-3.5 h-3.5 rounded inline-block bg-white border border-gray-200" />사용불가</span>
                            <span>· 앉은 좌석을 누르면 퇴실·무효 처리, 빈 좌석을 누르면 수동 입실</span>
                        </div>
                    </div>
                )}

                {/* PC: 지도 아래 재실 학생 표 */}
                {tab === 'map' && wide && (
                    <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-base font-black text-[#1C1C1E]">재실 학생 {openVisits.length}명</h3>
                            <div className="flex items-center gap-2">
                                <div className="flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-1.5">
                                    <Search className="w-4 h-4 text-ios-gray" />
                                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="이름·학번·좌석 검색" className="w-40 text-sm font-bold outline-hidden" />
                                </div>
                                <button onClick={() => setSheet({ kind: 'checkin', seat: null })}
                                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black text-white bg-[#1C1C1E]">
                                    <LogIn className="w-3.5 h-3.5" /> 수동 입실
                                </button>
                            </div>
                        </div>
                        <div className="overflow-x-auto border border-gray-100 rounded-2xl">
                            <table className="w-full text-sm font-bold">
                                <thead className="bg-gray-50">
                                    <tr className="text-[11px] font-black text-ios-gray">
                                        <th className="text-left px-4 py-2.5">좌석</th>
                                        <th className="text-left px-4 py-2.5">이름</th>
                                        <th className="text-left px-4 py-2.5">학번</th>
                                        <th className="text-left px-4 py-2.5">입실</th>
                                        <th className="text-left px-4 py-2.5">경과</th>
                                        <th className="text-left px-4 py-2.5">방식</th>
                                        <th className="text-right px-4 py-2.5">처리</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredOpen.length === 0 ? (
                                        <tr><td colSpan={7} className="text-center text-ios-gray py-8">{openVisits.length ? '검색 결과가 없습니다.' : '지금 재실 중인 학생이 없습니다.'}</td></tr>
                                    ) : filteredOpen.map((v) => {
                                        const seat = seatById.get(v.seat_id);
                                        return (
                                            <tr key={v.id} className="border-t border-gray-50 hover:bg-gray-50/60">
                                                <td className="px-4 py-2.5 font-black text-ios-indigo">{seatLabel(seat) || '-'}</td>
                                                <td className="px-4 py-2.5 font-black text-[#1C1C1E]">{v.student?.full_name}</td>
                                                <td className="px-4 py-2.5 text-ios-gray">{v.student?.username}</td>
                                                <td className="px-4 py-2.5">{hm(v.check_in_at)}</td>
                                                <td className="px-4 py-2.5 text-ios-gray">{elapsedText(v.check_in_at)}</td>
                                                <td className="px-4 py-2.5">
                                                    {v.check_in_source === 'manual'
                                                        ? <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-gray-100 text-ios-gray" title={v.note || ''}>수동</span>
                                                        : <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-ios-indigo/10 text-ios-indigo">QR</span>}
                                                </td>
                                                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                                    <button onClick={() => setSheet({ kind: 'visit', seat, visit: v, mode: 'out' })} className="px-2.5 py-1 rounded-lg text-[11px] font-black text-white bg-[#1C1C1E] mr-1">퇴실</button>
                                                    <button onClick={() => setSheet({ kind: 'visit', seat, visit: v, mode: 'void' })} className="px-2.5 py-1 rounded-lg text-[11px] font-black text-red-600 bg-red-50">무효</button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {tab === 'list' && (
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2">
                            <Search className="w-4 h-4 text-ios-gray" />
                            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="이름·학번·좌석 검색" className="flex-1 text-sm font-bold outline-hidden" />
                        </div>
                        {filteredOpen.length === 0 ? (
                            <p className="text-sm font-bold text-ios-gray text-center py-8">{openVisits.length ? '검색 결과가 없습니다.' : '지금 재실 중인 학생이 없습니다.'}</p>
                        ) : filteredOpen.map((v) => (
                            <button key={v.id} onClick={() => setSheet({ kind: 'visit', seat: seatById.get(v.seat_id), visit: v })}
                                className="w-full flex items-center gap-3 bg-white border border-gray-100 rounded-2xl px-4 py-3 text-left hover:shadow-md">
                                <span className="w-12 h-12 shrink-0 rounded-xl bg-ios-indigo/10 text-ios-indigo font-black text-sm flex items-center justify-center">{seatLabel(seatById.get(v.seat_id)) || '-'}</span>
                                <span className="flex-1 min-w-0">
                                    <span className="block text-base font-black text-[#1C1C1E] truncate">{v.student?.full_name} <span className="text-xs text-ios-gray">{v.student?.username}</span></span>
                                    <span className="block text-xs font-bold text-ios-gray">{hm(v.check_in_at)} 입실 · {elapsedText(v.check_in_at)}{v.check_in_source === 'manual' ? ' · 수동' : ''}</span>
                                </span>
                            </button>
                        ))}
                        <button onClick={() => setSheet({ kind: 'checkin', seat: null })}
                            className="w-full py-3 rounded-2xl border-2 border-dashed border-gray-200 text-sm font-black text-ios-gray hover:bg-gray-50 flex items-center justify-center gap-2">
                            <LogIn className="w-4 h-4" /> 수동 입실 (학생 휴대폰·태블릿 문제일 때)
                        </button>
                    </div>
                )}

                {tab === 'missed' && (
                    <div className="space-y-2">
                        <p className="text-xs font-bold text-ios-gray leading-relaxed">
                            최근 7일 동안 퇴실 QR을 찍지 않아 <b className="text-red-600">무효</b>가 된 기록입니다. 학생이 실제로 나간 시각을 확인했다면 입력해서 구제할 수 있습니다. (사유 필수, '수동'으로 기록)
                        </p>
                        {missed.length === 0 ? (
                            <p className="text-sm font-bold text-ios-gray text-center py-8">퇴실 누락 기록이 없습니다.</p>
                        ) : missed.map((v) => (
                            <div key={v.id} className="flex items-center gap-3 bg-red-50/60 border border-red-100 rounded-2xl px-4 py-3">
                                <span className="flex-1 min-w-0">
                                    <span className="block text-base font-black text-[#1C1C1E] truncate">{v.student?.full_name} <span className="text-xs text-ios-gray">{v.student?.username}</span></span>
                                    <span className="block text-xs font-bold text-ios-gray">
                                        {format(new Date(v.check_in_at), 'M/d(EEE) HH:mm', { locale: ko })} 입실 · 좌석 {seatLabel(v.seat) || '-'}
                                    </span>
                                </span>
                                <button onClick={() => setSheet({ kind: 'rescue', visit: v })} className="shrink-0 px-3 py-2 rounded-xl text-xs font-black text-white bg-[#1C1C1E]">퇴실 시각 입력</button>
                            </div>
                        ))}
                    </div>
                )}

                {tab === 'strike' && (
                    <div className="space-y-2">
                        <p className="text-xs font-bold text-ios-gray leading-relaxed">
                            이번 운영 기간에 <b className="text-red-600">퇴실 QR을 안 찍은 날</b>을 하루 1회로 셉니다. 3회째 날의 <b>다음 날부터 그 운영 기간이 끝날 때까지</b> QR 입실과 수동 입실이 막힙니다.
                            '퇴실 누락' 탭에서 실제 퇴실 시각을 넣어 구제하면 그 날은 스트라이크에서 빠집니다. 이용 제한 해제는 관리자만 할 수 있습니다.
                        </p>
                        {strikes.length === 0 ? (
                            <p className="text-sm font-bold text-ios-gray text-center py-8">이번 운영 기간에 스트라이크가 있는 학생이 없습니다.</p>
                        ) : strikes.map((x) => (
                            <div key={x.student_id} className={`flex items-center gap-3 rounded-2xl px-4 py-3 border ${x.banned ? 'bg-red-50 border-red-200' : 'bg-white border-gray-100'}`}>
                                <span className={`w-12 h-12 shrink-0 rounded-xl flex flex-col items-center justify-center font-black ${x.banned ? 'bg-red-600 text-white' : x.strikes >= 2 ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-ios-gray'}`}>
                                    <span className="text-base leading-none">{x.strikes}</span><span className="text-[9px]">/3</span>
                                </span>
                                <span className="flex-1 min-w-0">
                                    <span className="block text-base font-black text-[#1C1C1E] truncate">{x.student_name} <span className="text-xs text-ios-gray">{x.student_code}</span></span>
                                    <span className="block text-xs font-bold text-ios-gray">누락한 날: {(x.strike_dates || []).map(mdText).join(', ')}</span>
                                    {x.banned_from && (
                                        <span className={`block text-xs font-black ${x.banned ? 'text-red-600' : 'text-amber-700'}`}>
                                            {x.banned ? `이용 제한 중 (${mdText(x.period_end)}까지)` : `${mdText(x.banned_from)}부터 이용 제한 예정`}
                                        </span>
                                    )}
                                </span>
                                {x.strikes >= 3 && (
                                    <button onClick={() => releaseStrike(x)} className="shrink-0 px-3 py-2 rounded-xl text-xs font-black text-white bg-[#1C1C1E]">제한 해제</button>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                {tab === 'today' && zoneId && <TodayAttendancePreview zoneId={zoneId} />}
            </div>

            {/* ── 처리 창 ── */}
            {sheet?.kind === 'visit' && (
                <VisitSheet sheet={sheet} busy={busy} onClose={() => setSheet(null)} run={run} />
            )}
            {sheet?.kind === 'checkin' && (
                <CheckInSheet sheet={sheet} busy={busy} onClose={() => setSheet(null)} run={run}
                    seats={usable.filter((s) => !visitBySeat.has(s.id))} openVisits={openVisits} />
            )}
            {sheet?.kind === 'rescue' && (
                <Sheet title="퇴실 누락 구제" onClose={() => setSheet(null)}>
                    <p className="text-sm font-bold text-[#1C1C1E] mb-3">
                        {sheet.visit.student?.full_name} · {format(new Date(sheet.visit.check_in_at), 'M/d HH:mm')} 입실
                    </p>
                    <ReasonTimeForm
                        timeLabel="실제로 나간 시각" date={format(new Date(sheet.visit.check_in_at), 'yyyy-MM-dd')} requireTime
                        defaultTime={format(new Date(sheet.visit.check_in_at), 'HH:mm')}
                        submitLabel="퇴실 완료로 구제" busy={busy} onCancel={() => setSheet(null)}
                        hint="입력한 시각으로 '퇴실 완료'가 되고, 그날 출결이 다시 계산됩니다. (이미 확정된 날도 자동으로 다시 확정)"
                        onSubmit={({ note, time }) => run('staff_check_out', {
                            p_visit_id: sheet.visit.id, p_note: note,
                            p_at: toKstIso(format(new Date(sheet.visit.check_in_at), 'yyyy-MM-dd'), time),
                        }, '퇴실 완료로 구제했습니다.')}
                    />
                </Sheet>
            )}

            {/* 공용 교사 계정: 처리한 교사 확인 (그날 감독 서명 기준) */}
            {gate && (
                <div className="fixed inset-0 z-90 bg-black/40 flex items-end md:items-center justify-center" onClick={() => closeGate(undefined)}>
                    <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-3xl shadow-2xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
                        <h3 className="text-lg font-black text-[#1C1C1E]">처리하는 선생님 확인</h3>
                        <p className="text-sm font-bold text-ios-gray">
                            {gate.slot.zone_name} · {gate.slot.group_name} {hm(gate.slot.core_start)}~{hm(gate.slot.core_end)} 감독
                            {gate.slot.assigned_name ? ` (배정: ${gate.slot.assigned_name})` : ''}
                        </p>
                        {gate.slot.signed_at && gate.slot.signer_name ? (
                            <>
                                <p className="text-base font-bold text-[#1C1C1E]">이 처리는 오늘 감독 서명한 <b className="text-ios-amber">{gate.slot.signer_name} 선생님</b> 이름으로 기록됩니다.</p>
                                <button onClick={confirmGate} className="w-full py-3.5 rounded-xl font-black text-white bg-[#1C1C1E]">네, {gate.slot.signer_name}입니다</button>
                                <button onClick={openGateSign} className="w-full py-3 rounded-xl font-black text-[#1C1C1E] bg-gray-100">다른 선생님입니다 (감독 서명하기)</button>
                                <p className="text-[11px] font-bold text-ios-gray">다른 선생님이 감독 중이면 그 선생님이 감독 서명을 하면 됩니다. 서명한 이름으로 처리됩니다.</p>
                            </>
                        ) : (
                            <>
                                <p className="text-base font-bold text-[#1C1C1E]">처리하기 전에 <b className="text-ios-amber">오늘 감독 서명</b>을 먼저 해 주세요. 서명한 선생님 이름으로 처리 기록이 남습니다.</p>
                                <button onClick={openGateSign} className="w-full py-3.5 rounded-xl font-black text-white bg-ios-amber">감독 서명하기</button>
                            </>
                        )}
                        <button onClick={() => closeGate(undefined)} className="w-full py-2.5 rounded-xl text-sm font-black text-ios-gray">취소</button>
                    </div>
                </div>
            )}
            {gateSign && (
                <KioskDutySign initialZoneId={gateSign.slot.zone_id} onClose={afterGateSign}
                    notice={`처리하기 전 감독 서명입니다. '${gateSign.slot.group_name}' 칸에 본인 이름으로 서명하세요.`} />
            )}
        </div>
    );
}

// 앉아 있는 학생: 퇴실 / 무효
function VisitSheet({ sheet, busy, onClose, run }) {
    const [mode, setMode] = useState(sheet.mode || '');   // '' / 'out' / 'void'
    const v = sheet.visit;
    return (
        <Sheet title={`${seatLabel(sheet.seat) || '좌석'} · ${v.student?.full_name || ''}`} onClose={onClose}>
            <div className="bg-gray-50 rounded-2xl p-4 space-y-1 text-sm font-bold mb-4">
                <p className="flex justify-between"><span className="text-ios-gray">학번</span><span>{v.student?.username}</span></p>
                <p className="flex justify-between"><span className="text-ios-gray">입실</span><span>{hm(v.check_in_at)} ({elapsedText(v.check_in_at)}){v.check_in_source === 'manual' ? ' · 수동' : ''}</span></p>
                {v.note && <p className="text-[11px] text-ios-gray pt-1">{v.note}</p>}
            </div>
            {mode === '' && (
                <div className="space-y-2">
                    <button onClick={() => setMode('out')} className="w-full py-3.5 rounded-xl font-black text-white bg-[#1C1C1E] flex items-center justify-center gap-2"><LogOut className="w-4 h-4" /> 퇴실 처리</button>
                    <button onClick={() => setMode('void')} className="w-full py-3.5 rounded-xl font-black text-red-600 bg-red-50 flex items-center justify-center gap-2"><Ban className="w-4 h-4" /> 무효 처리 (출석으로 치지 않음)</button>
                    <p className="text-[11px] font-bold text-ios-gray leading-relaxed pt-1">학생이 퇴실 QR을 못 찍는 상황(휴대폰 방전 등)일 때 퇴실 처리하세요. 장난 입실·대리 입실은 무효 처리하세요.</p>
                </div>
            )}
            {mode === 'out' && (
                <ReasonTimeForm timeLabel="퇴실 시각" date="오늘" submitLabel="퇴실 처리" busy={busy} onCancel={() => setMode('')}
                    onSubmit={({ note, time }) => run('staff_check_out', {
                        p_visit_id: v.id, p_note: note, p_at: time ? toKstIso(format(new Date(v.check_in_at), 'yyyy-MM-dd'), time) : null,
                    }, '퇴실 처리했습니다.')} />
            )}
            {mode === 'void' && (
                <ReasonTimeForm submitLabel="무효 처리" danger busy={busy} onCancel={() => setMode('')}
                    hint="무효 처리하면 이 입실 기록은 출석·공부 시간에서 빠지고 좌석이 비워집니다."
                    onSubmit={({ note }) => window.confirm('이 입실 기록을 무효로 할까요?') && run('staff_void_visit', { p_visit_id: v.id, p_note: note }, '무효 처리했습니다.')} />
            )}
        </Sheet>
    );
}

// 수동 입실: 학생 검색 → (좌석) → 시각·사유
function CheckInSheet({ sheet, busy, onClose, run, seats, openVisits }) {
    const [q, setQ] = useState('');
    const [results, setResults] = useState([]);
    const [student, setStudent] = useState(null);
    const [seatId, setSeatId] = useState(sheet.seat?.id || '');
    const inRoom = useMemo(() => new Set(openVisits.map((v) => v.student?.id)), [openVisits]);

    useEffect(() => {
        const term = q.trim().replace(/[,()%*]/g, '');
        if (term.length < 1) { setResults([]); return undefined; }
        const id = setTimeout(async () => {
            const { data } = await supabase.from('profiles_student')
                .select('id, full_name, username, status')
                .or(`full_name.ilike.%${term}%,username.ilike.%${term}%`)
                .order('username').limit(20);
            setResults((data || []).filter((s) => !s.status || s.status === 'approved'));
        }, 250);
        return () => clearTimeout(id);
    }, [q]);

    const sortedSeats = [...seats].sort((a, b) => seatLabel(a).localeCompare(seatLabel(b), 'ko', { numeric: true }));

    return (
        <Sheet title={`수동 입실${sheet.seat ? ` · ${seatLabel(sheet.seat)} 좌석` : ''}`} onClose={onClose}>
            {!student ? (
                <div className="space-y-2">
                    <div className="flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2.5">
                        <Search className="w-4 h-4 text-ios-gray" />
                        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="학생 이름 또는 학번" className="flex-1 text-base font-bold outline-hidden" />
                    </div>
                    <div className="max-h-72 overflow-y-auto space-y-1">
                        {results.map((s) => (
                            <button key={s.id} disabled={inRoom.has(s.id)} onClick={() => setStudent(s)}
                                className="w-full flex justify-between items-center px-3 py-2.5 rounded-xl hover:bg-gray-50 text-left disabled:opacity-40">
                                <span className="text-sm font-black text-[#1C1C1E]">{s.full_name} <span className="text-xs text-ios-gray">{s.username}</span></span>
                                {inRoom.has(s.id) && <span className="text-[11px] font-bold text-ios-indigo">재실 중</span>}
                            </button>
                        ))}
                        {q.trim() && results.length === 0 && <p className="text-xs font-bold text-ios-gray text-center py-4">검색 결과가 없습니다.</p>}
                    </div>
                </div>
            ) : (
                <div className="space-y-3">
                    <p className="flex items-center justify-between text-sm font-black text-[#1C1C1E] bg-gray-50 rounded-xl px-4 py-3">
                        <span>{student.full_name} <span className="text-xs text-ios-gray">{student.username}</span></span>
                        <button onClick={() => setStudent(null)} className="text-xs font-bold text-ios-indigo">다른 학생</button>
                    </p>
                    {!sheet.seat && (
                        <label className="block space-y-1">
                            <span className="text-xs font-black text-ios-gray">좌석</span>
                            <select value={seatId} onChange={(e) => setSeatId(e.target.value)} className="w-full text-base font-bold border border-gray-200 rounded-xl px-4 py-3">
                                <option value="">좌석을 고르세요</option>
                                {sortedSeats.map((s) => <option key={s.id} value={s.id}>{seatLabel(s)}{s.zone_name ? ` (${s.zone_name}구역)` : ''}</option>)}
                            </select>
                        </label>
                    )}
                    <ReasonTimeForm timeLabel="입실 시각" date="오늘" submitLabel="입실 처리" busy={busy || !seatId} onCancel={onClose}
                        hint="학년 전용 구역 제한은 적용되지 않습니다. 입실 가능 시간 밖에 입실시키면 그 기록은 무효로 계산됩니다."
                        onSubmit={({ note, time }) => run('staff_check_in', {
                            p_student_id: student.id, p_seat_id: seatId, p_note: note,
                            p_at: time ? toKstIso(todayStr(), time) : null,
                        }, `${student.full_name} 학생을 입실 처리했습니다.`)} />
                </div>
            )}
        </Sheet>
    );
}
