import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PenLine, X, ChevronLeft, ChevronRight, MapPin, CheckCircle2, RotateCcw, UserPlus, AlertTriangle } from 'lucide-react';
import { supabase } from '../lib/supabase';

// ────────────────────────────────────────────────────────────────
// 감독자 서명 — 키오스크(로그인 없이, 기기 열쇠로 확인)와 교사 휴대폰(교사 로그인)이 함께 씀
//  · 휴대폰: 서명 후 메뉴로, 2분 자동 닫힘 없음, 'mobile' 출처로 저장
//  1. 오늘 감독 장소 고르기 (장소가 1곳이면 생략)
//  2. 감독 교사 고르기 (배정된 이름) 또는 이름 직접 입력 (교사끼리 바꾼 경우)
//     - 입력한 이름은 감독 배정 후보와 대조, 명단에 없으면 '입력한 이름이 맞습니까?' 확인 후 허용
//  3. 서명 → 확인 → 바로 QR 화면으로
//  · 감독이 여러 명이면 도착하는 대로 한 명씩 / 이미 서명한 칸도 다시 서명 가능(기존 서명 교체)
//  · 2분 동안 아무것도 안 하면 QR 화면으로 돌아감
// ────────────────────────────────────────────────────────────────
const IDLE_MS = 2 * 60 * 1000;
const localYmd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shiftYmd = (ymd, n) => { const d = new Date(`${ymd}T00:00:00`); d.setDate(d.getDate() + n); return localYmd(d); };
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const hm = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

// 흰 종이 바탕 캔버스를 아래에 깔아, 휴대폰이 강제로 어둡게 바꿔도 검은 서명이 보이게 함
function SignaturePad({ onChange }) {
    const ref = useRef(null);
    const bgRef = useRef(null);
    const drawing = useRef(false);
    useEffect(() => {
        const c = ref.current;
        const ratio = window.devicePixelRatio || 1;
        const rect = c.getBoundingClientRect();
        c.width = rect.width * ratio;
        c.height = rect.height * ratio;
        const ctx = c.getContext('2d');
        ctx.scale(ratio, ratio);
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#1C1C1E';
        const bg = bgRef.current;
        if (bg) { const b = bg.getContext('2d'); b.fillStyle = '#ffffff'; b.fillRect(0, 0, bg.width, bg.height); }
    }, []);
    const pos = (e) => { const r = ref.current.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e) => { e.preventDefault(); ref.current.setPointerCapture?.(e.pointerId); drawing.current = true; const p = pos(e); const ctx = ref.current.getContext('2d'); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
    const move = (e) => { if (!drawing.current) return; const p = pos(e); const ctx = ref.current.getContext('2d'); ctx.lineTo(p.x, p.y); ctx.stroke(); onChange(true); };
    const up = () => { drawing.current = false; };
    return (
        <div className="relative w-full h-full">
            <canvas ref={bgRef} aria-hidden="true" className="absolute inset-0 w-full h-full rounded-2xl pointer-events-none" />
            <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}
                className="relative block w-full h-full touch-none rounded-2xl border-2 border-dashed border-gray-300 cursor-crosshair" />
        </div>
    );
}

// creds 가 있으면 키오스크(기기 열쇠), 없으면 교사 휴대폰(로그인) — 화면 흐름은 같음
export default function KioskDutySign({ creds, onClose, initialDate, initialZoneId, notice }) {
    const mobile = !creds;
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [zoneId, setZoneId] = useState(initialZoneId ?? null);
    const [target, setTarget] = useState(null);       // { slot, name, typed }
    const [typing, setTyping] = useState(null);       // 이름 직접 입력 중인 칸
    const [typedName, setTypedName] = useState('');
    const [hasInk, setHasInk] = useState(false);
    const [padKey, setPadKey] = useState(0);
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState('');
    const [date, setDate] = useState(initialDate && initialDate <= localYmd() ? initialDate : localYmd());     // 휴대폰만 날짜 고르기 (키오스크는 오늘만)
    const todayYmd = localYmd();
    const padWrap = useRef(null);
    const idleRef = useRef(null);

    const resetIdle = useCallback(() => {
        if (mobile) return;
        clearTimeout(idleRef.current);
        idleRef.current = setTimeout(onClose, IDLE_MS);
    }, [onClose, mobile]);
    useEffect(() => { if (mobile) return undefined; resetIdle(); return () => clearTimeout(idleRef.current); }, [resetIdle, mobile]);

    useEffect(() => {
        let alive = true;
        setData(null); setError(''); setTarget(null); setTyping(null);
        const req = creds ? supabase.rpc('kiosk_duty_today', { p_kiosk_id: creds.id, p_secret: creds.secret }) : supabase.rpc('duty_today', { p_date: date });
        req.then(({ data: d, error: e }) => {
            if (!alive) return;
            if (e) { setError(e.message); return; }
            setData(d);
            const zs = [...new Set((d.slots || []).map((s) => s.zone_id))];
            setZoneId((cur) => (zs.length === 1 ? zs[0] : zs.includes(cur) ? cur : null));
        });
        return () => { alive = false; };
    }, [creds, date]);

    const zones = useMemo(() => {
        const m = new Map();
        (data?.slots || []).forEach((s) => m.set(s.zone_id, s.zone_name));
        return [...m.entries()].map(([id, name]) => ({ id, name }));
    }, [data]);
    const slots = (data?.slots || []).filter((s) => s.zone_id === zoneId);
    const roster = data?.roster || [];
    const rosterNames = useMemo(() => new Set(roster.map((r) => r.name)), [roster]);
    const suggestions = typedName.trim() ? roster.filter((r) => r.name.includes(typedName.trim())).slice(0, 6) : [];

    const pickTyped = (slot) => {
        const name = typedName.trim();
        if (!name) return;
        if (!rosterNames.has(name) && !window.confirm(`'${name}'은(는) 감독 배정 후보에 없습니다.\n입력한 이름이 맞습니까?`)) return;
        setTyping(null);
        setTarget({ slot, name, typed: true });
    };

    const save = async () => {
        if (!hasInk || !target) return;
        setBusy(true);
        try {
            const canvas = padWrap.current.querySelector('canvas');
            const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
            const s = target.slot;
            const fileName = `${creds ? 'kiosk' : 'mobile'}_${data.today}_${s.zone_id}_${s.group_key}_${Date.now()}.png`;
            const up = await supabase.storage.from('sca-signatures').upload(fileName, blob, { contentType: 'image/png' });
            if (up.error) throw up.error;
            const { data: { publicUrl } } = supabase.storage.from('sca-signatures').getPublicUrl(fileName);
            const args = { p_zone_id: s.zone_id, p_group_key: s.group_key, p_signer_name: target.name, p_signature_url: publicUrl };
            const { data: r, error: e } = creds
                ? await supabase.rpc('kiosk_duty_sign', { p_kiosk_id: creds.id, p_secret: creds.secret, ...args })
                : await supabase.rpc('duty_sign', { ...args, p_date: data.today });
            if (e) throw e;
            // 다시 서명한 경우 예전 서명 이미지는 지움 (실패해도 진행)
            const old = r?.old_signature_url;
            if (old && old.includes('/sca-signatures/')) {
                supabase.storage.from('sca-signatures').remove([decodeURIComponent(old.split('/sca-signatures/')[1])]).catch(() => {});
            }
            setDone(`${target.name} 선생님 서명이 저장되었습니다.`);
            setTimeout(onClose, 1500);
        } catch (err) {
            alert('서명을 저장하지 못했습니다: ' + (err.message || err));
            setBusy(false);
        }
    };

    const header = (title, back) => (
        <div className={`flex items-center justify-between ${mobile ? 'px-4 py-3' : 'px-6 py-4'} bg-white border-b border-gray-100`}>
            <div className="flex items-center gap-2">
                {back && <button onClick={back} className="p-2 -ml-2 rounded-full hover:bg-gray-100"><ChevronLeft className="w-7 h-7" /></button>}
                <h1 className={`${mobile ? 'text-xl' : 'text-2xl'} font-black text-ios-ink flex items-center gap-2`}><PenLine className="w-6 h-6 text-ios-amber" /> {title}</h1>
            </div>
            <button onClick={onClose} className="flex items-center gap-1 px-4 py-2 rounded-xl text-base font-black text-ios-gray bg-gray-100"><X className="w-5 h-5" /> {mobile ? '닫기' : 'QR 화면으로'}</button>
        </div>
    );

    let body;
    if (done) {
        body = (
            <div className="flex-1 flex flex-col items-center justify-center gap-4">
                <CheckCircle2 className="w-24 h-24 text-ios-emerald" />
                <p className="text-3xl font-black text-ios-ink">{done}</p>
                <p className="text-lg font-bold text-ios-gray">{mobile ? '처음 화면으로 돌아갑니다.' : 'QR 화면으로 돌아갑니다.'}</p>
            </div>
        );
    } else if (error) {
        body = <div className="flex-1 flex items-center justify-center p-8"><p className="text-xl font-black text-red-600">{error}</p></div>;
    } else if (!data) {
        body = <div className="flex-1 flex items-center justify-center"><p className="text-xl font-bold text-ios-gray">불러오는 중...</p></div>;
    } else if (!data.slots.length) {
        body = <div className="flex-1 flex items-center justify-center"><p className="text-2xl font-black text-ios-gray">{mobile && date !== todayYmd ? '이 날은' : '오늘은'} 감독 일정이 없습니다.</p></div>;
    } else if (target) {
        // 서명
        body = (
            <div className={`flex-1 flex flex-col ${mobile ? 'p-4' : 'p-6'} gap-4 min-h-0`}>
                <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                        <p className="text-base font-bold text-ios-gray">{mobile && data.today !== todayYmd ? `${data.today} · ` : ''}{target.slot.zone_name} · {target.slot.group_name} {hm(target.slot.core_start)}~{hm(target.slot.core_end)}</p>
                        <p className="text-3xl font-black text-ios-ink">{target.name} 선생님{target.typed && !rosterNames.has(target.name) && <span className="ml-2 text-base text-amber-700">(명단에 없는 이름)</span>}</p>
                    </div>
                    <p className="text-lg font-bold text-ios-gray">아래 칸에 서명해 주세요.</p>
                </div>
                <div ref={padWrap} className="flex-1 min-h-60"><SignaturePad key={padKey} onChange={(v) => { setHasInk(v); resetIdle(); }} /></div>
                <div className="flex gap-3">
                    <button onClick={() => { setPadKey((k) => k + 1); setHasInk(false); }} className="flex items-center gap-2 px-6 py-4 rounded-2xl text-lg font-black bg-gray-100"><RotateCcw className="w-5 h-5" /> 다시 쓰기</button>
                    <button onClick={() => { setTarget(null); setHasInk(false); }} className="px-6 py-4 rounded-2xl text-lg font-black bg-gray-100">취소</button>
                    <button onClick={save} disabled={!hasInk || busy} className="flex-1 py-4 rounded-2xl text-xl font-black text-white bg-ios-amber disabled:opacity-40">{busy ? '저장 중...' : '서명 확인'}</button>
                </div>
            </div>
        );
    } else if (!zoneId) {
        // 장소 고르기
        body = (
            <div className={`flex-1 ${mobile ? 'p-4' : 'p-8'} space-y-4 overflow-y-auto`}>
                <p className="text-xl font-black text-ios-ink">감독하는 장소를 고르세요.</p>
                <div className={`grid ${mobile ? "grid-cols-1" : "grid-cols-2"} gap-4`}>
                    {zones.map((z) => (
                        <button key={z.id} onClick={() => setZoneId(z.id)} className="flex items-center gap-3 p-6 rounded-3xl bg-white border-2 border-gray-100 hover:border-ios-amber text-2xl font-black text-ios-ink">
                            <MapPin className="w-8 h-8 text-ios-amber" /> {z.name}
                        </button>
                    ))}
                </div>
            </div>
        );
    } else {
        // 감독 교사 고르기
        body = (
            <div className={`flex-1 ${mobile ? 'p-4' : 'p-8'} space-y-4 overflow-y-auto`}>
                <p className="text-xl font-black text-ios-ink">본인 이름을 누르세요. 다른 선생님과 바꿔서 감독하면 '다른 선생님'을 누르세요.</p>
                {slots.map((s) => {
                    const signed = !!s.signed_at;
                    const key = `${s.zone_id}-${s.group_key}`;
                    return (
                        <div key={key} className="rounded-3xl bg-white border-2 border-gray-100 p-5 space-y-3">
                            <p className="text-lg font-black text-ios-gray">{s.group_name} {hm(s.core_start)}~{hm(s.core_end)}</p>
                            {s.is_extended && (
                                <p className="text-sm font-black text-amber-700">★ 특별 세션으로 감독 시간이 늘었습니다 (원래 {hm(s.base_start)}~{hm(s.base_end)})</p>
                            )}
                            {s.no_duty && !signed && (
                                <p className="text-base font-bold text-ios-gray">감독 없이 운영하는 시간입니다{s.no_duty_reason ? ` (${s.no_duty_reason})` : ''}. 감독했다면 '다른 선생님'으로 서명하세요.</p>
                            )}
                            <div className="flex flex-wrap items-center gap-3">
                                {s.no_duty && !signed ? null : s.assigned_name ? (
                                    <button onClick={() => setTarget({ slot: s, name: s.assigned_name, typed: false })}
                                        className={`px-6 py-4 rounded-2xl text-2xl font-black border-2 ${signed && s.signer_name === s.assigned_name ? 'border-ios-emerald bg-ios-emerald/5 text-ios-ink' : 'border-ios-amber bg-ios-amber/5 text-ios-ink'}`}>
                                        {s.assigned_name} 선생님
                                    </button>
                                ) : <span className="text-lg font-bold text-ios-gray">배정된 감독 교사가 없습니다.</span>}
                                <button onClick={() => { setTyping(key); setTypedName(''); }} className="flex items-center gap-2 px-5 py-4 rounded-2xl text-lg font-black bg-gray-100 text-ios-ink"><UserPlus className="w-5 h-5" /> 다른 선생님 (이름 입력)</button>
                            </div>
                            {signed && (
                                <div className="flex flex-wrap items-center gap-3 text-base font-bold text-ios-emerald">
                                    <CheckCircle2 className="w-5 h-5" /> {s.signer_name} 선생님 서명 완료 ({hm(s.signed_at)})
                                    {s.signature_url && <img src={s.signature_url} alt="서명" className="h-10 bg-white border border-gray-100 rounded" />}
                                    <span className="text-sm text-ios-gray">· 다시 서명하려면 이름을 다시 누르세요</span>
                                </div>
                            )}
                            {typing === key && (
                                <div className="space-y-2">
                                    <div className="flex gap-2">
                                        <input autoFocus value={typedName} onChange={(e) => { setTypedName(e.target.value); resetIdle(); }} placeholder="감독한 선생님 이름"
                                            className="flex-1 text-2xl font-black border-2 border-gray-200 rounded-2xl px-4 py-3" />
                                        <button onClick={() => pickTyped(s)} disabled={!typedName.trim()} className="px-6 rounded-2xl text-lg font-black text-white bg-ios-ink disabled:opacity-40">다음</button>
                                    </div>
                                    {suggestions.length > 0 && (
                                        <div className="flex flex-wrap gap-2">
                                            {suggestions.map((r) => (
                                                <button key={r.id} onClick={() => setTypedName(r.name)} className="px-4 py-2 rounded-xl text-lg font-black bg-ios-amber/10 text-ios-ink">
                                                    {r.name}{r.department ? <span className="text-sm text-ios-gray ml-1">{r.department}</span> : null}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                    {typedName.trim() && !rosterNames.has(typedName.trim()) && (
                                        <p className="flex items-center gap-1.5 text-sm font-bold text-amber-700"><AlertTriangle className="w-4 h-4" /> 명단에 없는 이름입니다. 맞게 입력했는지 확인하세요.</p>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        );
    }

    const dateBar = mobile && !target && !done && (
        <div className="flex items-center gap-2 px-4 py-3 bg-white border-b border-gray-100">
            <button onClick={() => setDate((d) => shiftYmd(d, -1))} className="p-2 rounded-xl bg-gray-100"><ChevronLeft className="w-5 h-5" /></button>
            <input type="date" value={date} max={todayYmd} onChange={(e) => e.target.value && setDate(e.target.value > todayYmd ? todayYmd : e.target.value)}
                className="flex-1 text-lg font-black text-center border-2 border-gray-200 rounded-xl px-2 py-1.5" />
            <span className="text-base font-black text-ios-gray w-6 text-center">{WD[new Date(`${date}T00:00:00`).getDay()]}</span>
            <button onClick={() => setDate((d) => (d < todayYmd ? shiftYmd(d, 1) : d))} disabled={date >= todayYmd} className="p-2 rounded-xl bg-gray-100 disabled:opacity-30"><ChevronRight className="w-5 h-5" /></button>
            {date !== todayYmd && <button onClick={() => setDate(todayYmd)} className="px-3 py-2 rounded-xl text-sm font-black bg-ios-amber/10 text-ios-amber">오늘</button>}
        </div>
    );
    const back = target ? null : (zoneId && zones.length > 1 ? () => setZoneId(null) : null);
    return (
        <div className="fixed inset-0 z-100 h-dvh bg-ios-gray-6 flex flex-col select-none" onPointerDown={resetIdle}>
            {header(target ? '서명' : '감독자 서명', back)}
            {dateBar}
            {notice && !done && <p className="px-4 py-2.5 text-sm font-bold text-amber-800 bg-amber-50 border-b border-amber-200">{notice}</p>}
            {body}
        </div>
    );
}
