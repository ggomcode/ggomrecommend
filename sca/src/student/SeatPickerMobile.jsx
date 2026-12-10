import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus, Minus, Maximize2 } from 'lucide-react';
import { supabase } from '../lib/supabase';

// ────────────────────────────────────────────────────────────────
// 휴대폰 좌석 지도 (입실할 좌석 고르기)
//  · 사용 중 좌석은 실시간(seat_occupancy)으로 회색 표시, 선택 불가
//  · 학년 전용 좌석/구역(구역별 학년 설정)은 이용 불가로 표시 (서버에서도 다시 검사)
//  · 구역 버튼을 누르면 그 구역으로 확대, ＋/－ 로 확대·축소, 손가락으로 끌어 이동
// ────────────────────────────────────────────────────────────────

const DEFAULT_SIZE = 72;
const MIN_SCALE = 0.2;
const MAX_SCALE = 2.5;

const isSeat = (s) => !s.type || s.type === 'seat';
export const seatLabel = (s) => s?.display_number || s?.seat_number || '';

function boundsOf(items) {
    if (!items.length) return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    return {
        minX: Math.min(...items.map((s) => s.pos_x || 0)),
        minY: Math.min(...items.map((s) => s.pos_y || 0)),
        maxX: Math.max(...items.map((s) => (s.pos_x || 0) + (s.width || DEFAULT_SIZE))),
        maxY: Math.max(...items.map((s) => (s.pos_y || 0) + (s.height || DEFAULT_SIZE))),
    };
}

export default function SeatPickerMobile({ zoneId, grade, selectedId, onSelect, onNotice }) {
    const [items, setItems] = useState([]);
    const [occupied, setOccupied] = useState(() => new Set());
    const [restriction, setRestriction] = useState({ enabled: false, map: {} });
    const [loading, setLoading] = useState(true);
    const [scale, setScale] = useState(0.5);
    const [section, setSection] = useState('');
    const boxRef = useRef(null);
    const pendingScroll = useRef(null);

    const loadOccupancy = useCallback(async () => {
        const { data } = await supabase.from('seat_occupancy').select('seat_id').eq('zone_id', zoneId);
        setOccupied(new Set((data || []).map((r) => r.seat_id)));
    }, [zoneId]);

    useEffect(() => {
        let alive = true;
        (async () => {
            const [seatRes, enabledRes, mapRes] = await Promise.all([
                supabase.from('seats').select('*').eq('zone_id', zoneId),
                supabase.from('configs').select('value').eq('key', 'grade_restriction_enabled').maybeSingle(),
                supabase.from('configs').select('value').eq('key', 'sub_zone_grade_restrictions').maybeSingle(),
            ]);
            await loadOccupancy();
            if (!alive) return;
            setItems(seatRes.data || []);
            setRestriction({ enabled: enabledRes.data?.value === true, map: mapRes.data?.value?.[String(zoneId)] || {} });
            setLoading(false);
        })();
        return () => { alive = false; };
    }, [zoneId, loadOccupancy]);

    // 다른 학생이 입실/퇴실하면 바로 반영
    useEffect(() => {
        const channel = supabase
            .channel(`sca-occupancy-${zoneId}-${Math.random().toString(36).slice(2)}`)
            .on('postgres_changes', { event: '*', schema: 'sca', table: 'seat_occupancy', filter: `zone_id=eq.${zoneId}` }, () => loadOccupancy())
            .subscribe();
        return () => { supabase.removeChannel(channel); };
    }, [zoneId, loadOccupancy]);

    const seats = useMemo(() => items.filter(isSeat), [items]);
    const sections = useMemo(() => [...new Set(seats.map((s) => s.zone_name || '').filter(Boolean))].sort(), [seats]);
    const all = useMemo(() => boundsOf(items), [items]);

    // 학년 때문에 못 쓰는 좌석·구역 (흐리게 표시)
    const gradeBlock = useCallback((s) => {
        if (s.grade_limit && grade && Number(s.grade_limit) !== Number(grade)) return `${s.grade_limit}학년 전용 좌석입니다.`;
        if (restriction.enabled) {
            const allowed = restriction.map[s.zone_name || ''];
            // 빈 목록 = 아무 학년도 못 쓰는 닫힌 구역
            if (Array.isArray(allowed) && allowed.length === 0) return `'${s.zone_name}' 구역은 지금 이용할 수 없습니다.`;
            if (grade && Array.isArray(allowed) && !allowed.map(Number).includes(Number(grade))) {
                return `'${s.zone_name}' 구역은 ${allowed.map(Number).sort().join(', ')}학년 전용입니다.`;
            }
        }
        return '';
    }, [grade, restriction]);

    const blockReason = useCallback((s) => {
        if (s.is_disabled) return `${seatLabel(s)} 좌석은 사용 금지된 좌석입니다${s.disabled_reason ? ` (${s.disabled_reason})` : ''}. 다른 좌석을 골라 주세요.`;
        const g = gradeBlock(s);
        if (g) return g;
        if (occupied.has(s.id)) return '다른 학생이 사용 중인 좌석입니다.';
        return '';
    }, [gradeBlock, occupied]);

    // 구역 단추: 그 구역 좌석이 모두 학년 때문에 막혔으면 흐리게
    const sectionClosed = useCallback((name) => {
        const list = seats.filter((s) => (s.zone_name || '') === name);
        return list.length > 0 && list.every((s) => gradeBlock(s));
    }, [seats, gradeBlock]);

    const freeCount = seats.filter((s) => !blockReason(s)).length;

    // 원하는 영역이 화면에 꽉 차도록 확대하고 그 위치로 이동
    const fitTo = useCallback((b) => {
        const box = boxRef.current;
        if (!box) return;
        const pad = 16;
        const w = Math.max(1, b.maxX - b.minX);
        const h = Math.max(1, b.maxY - b.minY);
        const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min((box.clientWidth - pad * 2) / w, (box.clientHeight - pad * 2) / h)));
        pendingScroll.current = { x: (b.minX - all.minX) * next - pad, y: (b.minY - all.minY) * next - pad };
        setScale(next);
    }, [all]);

    useLayoutEffect(() => {
        const box = boxRef.current;
        if (box && pendingScroll.current) {
            box.scrollTo({ left: pendingScroll.current.x, top: pendingScroll.current.y });
            pendingScroll.current = null;
        }
    }, [scale]);

    // 처음 열 때: 전체 보기
    useEffect(() => {
        if (!loading && items.length) fitTo(all);
    }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

    const chooseSection = (name) => {
        setSection(name);
        fitTo(name ? boundsOf(seats.filter((s) => (s.zone_name || '') === name)) : all);
    };

    const zoom = (factor) => {
        const box = boxRef.current;
        if (!box) return;
        const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
        const cx = (box.scrollLeft + box.clientWidth / 2) / scale;
        const cy = (box.scrollTop + box.clientHeight / 2) / scale;
        pendingScroll.current = { x: cx * next - box.clientWidth / 2, y: cy * next - box.clientHeight / 2 };
        setScale(next);
    };

    const tap = (s) => {
        const reason = blockReason(s);
        if (reason) { onNotice?.(reason); return; }
        onSelect(s);
    };

    // 선택했던 좌석이 그 사이 사용 중이 되면 선택 해제
    useEffect(() => {
        if (selectedId && occupied.has(selectedId)) {
            onSelect(null);
            onNotice?.('선택한 좌석을 방금 다른 학생이 사용하기 시작했습니다. 다른 좌석을 골라 주세요.');
        }
    }, [occupied]); // eslint-disable-line react-hooks/exhaustive-deps

    if (loading) {
        return <div className="flex-1 flex items-center justify-center text-sm font-bold text-ios-gray">좌석 정보를 불러오는 중...</div>;
    }

    return (
        <div className="flex-1 flex flex-col min-h-0">
            {/* 구역 선택 + 빈자리 수 */}
            <div className="flex items-center gap-2 px-4 py-2 overflow-x-auto shrink-0">
                <button onClick={() => chooseSection('')} className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-black ${section === '' ? 'bg-[#1C1C1E] text-white' : 'bg-white text-ios-gray border border-gray-200'}`}>전체</button>
                {sections.map((name) => {
                    const closed = sectionClosed(name);   // 내 학년은 못 쓰는 구역 → 흐리게
                    return (
                        <button key={name} onClick={() => chooseSection(name)}
                            className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-black ${section === name ? 'bg-[#1C1C1E] text-white' : 'bg-white text-ios-gray border border-gray-200'} ${closed ? 'opacity-40' : ''}`}>
                            {name}구역{closed ? ' (이용 불가)' : ''}
                        </button>
                    );
                })}
                <span className="ml-auto shrink-0 text-xs font-black text-ios-emerald">빈자리 {freeCount}석</span>
            </div>

            {/* 지도 */}
            <div className="relative flex-1 min-h-0">
                <div ref={boxRef} className="absolute inset-0 overflow-auto bg-white" style={{ WebkitOverflowScrolling: 'touch' }}>
                    <div className="relative" style={{ width: (all.maxX - all.minX) * scale + 32, height: (all.maxY - all.minY) * scale + 32 }}>
                        {items.map((s) => {
                            const left = ((s.pos_x || 0) - all.minX) * scale + 16;
                            const top = ((s.pos_y || 0) - all.minY) * scale + 16;
                            const w = (s.width || DEFAULT_SIZE) * scale;
                            const h = (s.height || DEFAULT_SIZE) * scale;
                            const base = { position: 'absolute', left, top, width: w, height: h, transform: `rotate(${s.rotation || 0}deg)`, transformOrigin: 'top left' };

                            if (!isSeat(s)) {
                                // 구조물(벽·감독 책상 등): 연한 색이라도 보이도록 진한 안쪽 테두리, 얇은 벽은 최소 3px
                                return (
                                    <div key={s.id} style={{
                                        ...base, width: Math.max(3, w), height: Math.max(3, h),
                                        background: s.bg_color || '#E5E5EA', border: `1px solid ${s.stroke_color || '#D1D1D6'}`,
                                        boxShadow: 'inset 0 0 0 1px rgba(0,0,0,0.28)',
                                        color: s.text_color || '#636366', fontSize: Math.max(7, (s.font_size || 10) * scale),
                                    }}
                                        className="flex items-center justify-center font-bold overflow-hidden pointer-events-none">
                                        {s.label}
                                    </div>
                                );
                            }

                            const blocked = blockReason(s);
                            const faded = !!gradeBlock(s) && s.id !== selectedId;   // 학년 제한·닫힌 구역 → 흐리게
                            const isOccupied = occupied.has(s.id);
                            const isDisabled = !!s.is_disabled;
                            const isSelected = s.id === selectedId;
                            const color = s.zone_color || '#5E5CE6';
                            const style = isSelected
                                ? { background: color, color: '#fff', borderColor: color }
                                : isDisabled
                                    ? { background: '#FFF1F0', color: '#C7C7CC', borderColor: '#FFC9C5' }
                                : isOccupied
                                    ? { background: '#D1D1D6', color: '#8E8E93', borderColor: '#C7C7CC' }
                                    : blocked
                                        ? { background: 'repeating-linear-gradient(45deg,#F2F2F7,#F2F2F7 4px,#E5E5EA 4px,#E5E5EA 8px)', color: '#AEAEB2', borderColor: '#E5E5EA' }
                                        : { background: '#fff', color: '#1C1C1E', borderColor: color };
                            return (
                                <button key={s.id} type="button" onClick={() => tap(s)}
                                    style={{ ...base, ...style, borderWidth: Math.max(1, 2 * scale), borderRadius: 10 * scale, fontSize: Math.max(8, 15 * scale),
                                        ...(faded ? { opacity: 0.25, filter: 'grayscale(1)' } : {}) }}
                                    aria-label={isDisabled ? `${seatLabel(s)} 사용 금지` : seatLabel(s)}
                                    className="relative overflow-hidden border-solid font-black flex flex-col items-center justify-center leading-tight">
                                    <span>{seatLabel(s)}</span>
                                    {isOccupied && !isDisabled && scale >= 0.6 && <span style={{ fontSize: Math.max(7, 10 * scale) }}>사용 중</span>}
                                    {isDisabled && (
                                        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                                            <line x1="14" y1="14" x2="86" y2="86" stroke="#FF3B30" strokeWidth="9" strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ strokeWidth: Math.max(2, 4 * scale) }} />
                                            <line x1="86" y1="14" x2="14" y2="86" stroke="#FF3B30" strokeWidth="9" strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ strokeWidth: Math.max(2, 4 * scale) }} />
                                        </svg>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* 확대·축소 */}
                <div className="absolute right-3 bottom-3 flex flex-col gap-2">
                    <button onClick={() => zoom(1.3)} className="w-10 h-10 rounded-full bg-white shadow-lg border border-gray-100 flex items-center justify-center"><Plus className="w-5 h-5" /></button>
                    <button onClick={() => zoom(1 / 1.3)} className="w-10 h-10 rounded-full bg-white shadow-lg border border-gray-100 flex items-center justify-center"><Minus className="w-5 h-5" /></button>
                    <button onClick={() => chooseSection(section)} className="w-10 h-10 rounded-full bg-white shadow-lg border border-gray-100 flex items-center justify-center"><Maximize2 className="w-4 h-4" /></button>
                </div>
            </div>

            {/* 범례 */}
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-[11px] font-bold text-ios-gray shrink-0">
                <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm border-2 border-ios-indigo bg-white inline-block" />빈자리</span>
                <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm bg-[#D1D1D6] inline-block" />사용 중</span>
                <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm inline-block opacity-25" style={{ background: 'repeating-linear-gradient(45deg,#F2F2F7,#F2F2F7 2px,#AEAEB2 2px,#AEAEB2 4px)' }} />내 학년 이용 불가</span>
                <span className="flex items-center gap-1">
                    <svg className="w-3 h-3" viewBox="0 0 12 12" aria-hidden="true"><rect x="0.5" y="0.5" width="11" height="11" rx="2" fill="#FFF1F0" stroke="#FFC9C5" /><path d="M3 3l6 6M9 3l-6 6" stroke="#FF3B30" strokeWidth="1.6" strokeLinecap="round" /></svg>
                    사용 금지
                </span>
                <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm bg-ios-indigo inline-block" />선택</span>
            </div>
        </div>
    );
}
