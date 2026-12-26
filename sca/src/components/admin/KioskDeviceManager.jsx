import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { QrCode, Smartphone, History, RefreshCw, Pencil, Power, Trash2, Copy, AlertTriangle, CheckCircle2, Search } from 'lucide-react';
import { format, formatDistanceToNowStrict, subDays } from 'date-fns';
import { ko } from 'date-fns/locale';
import { supabase } from '../../lib/supabase';
import { getKioskCredentials, getKioskPath } from '../../kiosk/kioskDevice';

// ────────────────────────────────────────────────────────────────
// 키오스크·휴대폰 관리 (관리자)
//  · 키오스크: 등록된 태블릿 목록, 작동 상태(1분마다 보내는 신호·기기 상태), 이름 변경, 사용 중지/삭제
//  · 휴대폰 변경 기록: 학생이 휴대폰을 처음 등록/바꾼 기록, 대리 출석 의심 표시
//  · 등록된 휴대폰: 학생별 등록 시각·마지막 사용, 관리자는 한 명씩 삭제 (분실·고장 등 → 7일 제한 없이 다시 등록)
// ────────────────────────────────────────────────────────────────
const ONLINE_MS = 3 * 60 * 1000;   // 마지막 신호가 3분 안이면 '작동 중'
const PLATFORM = { android: '안드로이드', ios: '아이패드', windows: '윈도우', mac: '맥', chromeos: '크롬북', other: '' };
const ago = (iso) => (iso ? formatDistanceToNowStrict(new Date(iso), { locale: ko, addSuffix: true }) : '-');
const dt = (iso) => (iso ? format(new Date(iso), 'M/d(EEE) HH:mm', { locale: ko }) : '-');

function kioskHealth(k) {
    const st = k.last_status || {};
    const warns = [];
    if (st.wake && st.wake !== 'on') warns.push('화면 꺼짐 방지 꺼짐 (전체 화면 버튼을 눌러야 함)');
    if (st.charging === false) warns.push(`충전기 연결 안 됨 (${st.battery_pct ?? '?'}%)`);
    if (st.sleeps24h > 0) warns.push(`최근 24시간 화면 멈춤 ${st.sleeps24h}회 (절전·화면 꺼짐 설정 확인)`);
    if (typeof st.skew_sec === 'number' && Math.abs(st.skew_sec) > 60) warns.push(`기기 시계 ${Math.round(Math.abs(st.skew_sec) / 60)}분 차이`);
    if (st.realtime === false) warns.push('실시간 연결 대기 (동작은 함, QR 교체가 몇 초 늦을 수 있음)');
    return warns;
}

export default function KioskDeviceManager({ isAdmin = false }) {
    const [tab, setTab] = useState('kiosks');
    const [kiosks, setKiosks] = useState([]);
    const [changes, setChanges] = useState([]);
    const [devices, setDevices] = useState([]);
    const [names, setNames] = useState({});      // 학생 id → { full_name, username }
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');
    const [now, setNow] = useState(Date.now());
    const myKioskId = getKioskCredentials()?.id;
    const kioskUrl = `${window.location.origin}${getKioskPath()}`;

    const load = useCallback(async () => {
        setLoading(true);
        const since = subDays(new Date(), 90).toISOString();
        const [kRes, cRes, dRes] = await Promise.all([
            supabase.from('kiosks').select('id, name, zone_id, is_active, created_at, last_seen_at, last_status, zone:zones(name)').order('created_at', { ascending: true }),
            supabase.from('device_changes').select('id, student_id, old_device_id, previous_student_id, kiosk_id, changed_at, action, actor').gte('changed_at', since).order('changed_at', { ascending: false }).limit(500),
            supabase.from('student_devices').select('student_id, bound_at, last_used_at').order('last_used_at', { ascending: false, nullsFirst: false }).limit(2000),
        ]);
        setLoading(false);
        const err = kRes.error || cRes.error || dRes.error;
        if (err) { setError(err.message); return; }
        setError('');
        setKiosks(kRes.data || []);
        setChanges(cRes.data || []);
        setDevices(dRes.data || []);
        // 학생 이름 (변경 기록의 본인·이전 사용자 + 등록 휴대폰)
        const ids = [...new Set([
            ...(cRes.data || []).flatMap((c) => [c.student_id, c.previous_student_id]),
            ...(dRes.data || []).map((d) => d.student_id),
        ].filter(Boolean))];
        const map = {};
        for (let i = 0; i < ids.length; i += 200) {
            const { data } = await supabase.from('profiles_student').select('id, full_name, username').in('id', ids.slice(i, i + 200));
            (data || []).forEach((p) => { map[p.id] = p; });
        }
        setNames(map);
        setNow(Date.now());
    }, []);

    useEffect(() => {
        load();
        const id = setInterval(load, 60 * 1000);
        return () => clearInterval(id);
    }, [load]);

    const kioskName = useMemo(() => Object.fromEntries(kiosks.map((k) => [k.id, k.name])), [kiosks]);
    const who = (id) => (names[id] ? `${names[id].full_name} ${names[id].username || ''}` : '(알 수 없음)');

    // 의심 표시: 다른 학생이 쓰던 휴대폰으로 등록 / 30일 안에 휴대폰을 2번 이상 바꿈
    const changeCount30 = useMemo(() => {
        const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const m = {};
        changes.filter((c) => c.old_device_id && c.action !== 'admin_delete' && Date.parse(c.changed_at) >= since).forEach((c) => { m[c.student_id] = (m[c.student_id] || 0) + 1; });
        return m;
    }, [changes]);
    const suspicious = changes.filter((c) => c.previous_student_id || changeCount30[c.student_id] >= 2).length;

    const rpc = async (fn, params, okMsg) => {
        const { error: e } = await supabase.rpc(fn, params);
        if (e) return alert(e.message);
        if (okMsg) alert(okMsg);
        load();
    };
    const rename = (k) => {
        const name = window.prompt('키오스크 이름', k.name);
        if (name && name.trim() && name.trim() !== k.name) rpc('kiosk_rename', { p_kiosk_id: k.id, p_name: name.trim() });
    };
    const toggle = (k) => {
        const msg = k.is_active
            ? `'${k.name}'을(를) 사용 중지할까요?\n그 태블릿의 QR이 바로 멈추고, 다시 사용하려면 여기서 '다시 사용'을 누르면 됩니다.`
            : `'${k.name}'을(를) 다시 사용할까요?`;
        if (window.confirm(msg)) rpc('kiosk_set_active', { p_kiosk_id: k.id, p_active: !k.is_active });
    };
    const remove = (k) => {
        if (window.confirm(`'${k.name}'을(를) 목록에서 삭제할까요?\n입·퇴실 기록은 그대로 남습니다. 이 태블릿을 다시 쓰려면 새로 등록해야 합니다.`)) {
            rpc('kiosk_delete', { p_kiosk_id: k.id }, '삭제했습니다.');
        }
    };
    const removeDevice = (d) => {
        if (window.confirm(`${who(d.student_id)} 학생의 휴대폰 등록을 지울까요?\n\n· 서약·서명·출석 기록·등록 번호는 그대로 남습니다.\n· 학생은 새 휴대폰(또는 같은 휴대폰)으로 QR을 찍고 본인 확인을 하면 바로 다시 등록됩니다. (7일 제한 없음)`)) {
            rpc('staff_device_delete', { p_student_id: d.student_id }, '지웠습니다.');
        }
    };
    const copyUrl = async () => {
        try { await navigator.clipboard.writeText(kioskUrl); alert('주소를 복사했습니다.'); }
        catch { window.prompt('아래 주소를 복사하세요', kioskUrl); }
    };

    const filteredDevices = devices.filter((d) => {
        const q = query.trim();
        if (!q) return true;
        const p = names[d.student_id];
        return (p?.full_name || '').includes(q) || (p?.username || '').includes(q);
    });

    const tabs = [
        { id: 'kiosks', label: `키오스크 ${kiosks.length}`, icon: QrCode },
        { id: 'changes', label: `휴대폰 변경 기록${suspicious ? ` · 확인 ${suspicious}` : ''}`, icon: History, alert: suspicious > 0 },
        { id: 'devices', label: `등록된 휴대폰 ${devices.length}`, icon: Smartphone },
    ];

    return (
        <div className="bg-white rounded-t-sm h-full overflow-y-auto animate-spring-up">
            <div className="p-6 md:p-8 space-y-5 max-w-5xl mx-auto">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-black text-ios-ink tracking-tight">키오스크·휴대폰 관리</h2>
                        <p className="text-sm font-bold text-ios-gray">입·퇴실 태블릿 상태와 학생 휴대폰 등록·변경 기록을 확인합니다.</p>
                    </div>
                    <button onClick={load} className="p-2 rounded-lg border border-gray-200 hover:bg-gray-50" title="새로고침">
                        <RefreshCw className={`w-4 h-4 text-ios-gray ${loading ? 'animate-spin' : ''}`} />
                    </button>
                </div>

                {error && <p className="text-sm font-bold text-red-600 bg-red-50 rounded-xl p-3">불러오지 못했습니다: {error}</p>}

                <div className="flex gap-1 p-1 bg-gray-100 rounded-xl overflow-x-auto">
                    {tabs.map((t) => (
                        <button key={t.id} onClick={() => setTab(t.id)}
                            className={`flex-1 min-w-fit flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black whitespace-nowrap ${tab === t.id ? 'bg-white text-ios-ink shadow-xs' : t.alert ? 'text-red-600' : 'text-ios-gray'}`}>
                            <t.icon className="w-3.5 h-3.5" /> {t.label}
                        </button>
                    ))}
                </div>

                {/* ── 키오스크 ── */}
                {tab === 'kiosks' && (
                    <div className="space-y-3">
                        {kiosks.length === 0 && <p className="text-sm font-bold text-ios-gray text-center py-8">등록된 키오스크가 없습니다.</p>}
                        {kiosks.map((k) => {
                            const online = k.is_active && k.last_seen_at && now - Date.parse(k.last_seen_at) < ONLINE_MS;
                            const warns = online ? kioskHealth(k) : [];
                            const platform = PLATFORM[k.last_status?.platform] || '';
                            return (
                                <div key={k.id} className={`border rounded-2xl p-4 space-y-3 ${!k.is_active ? 'border-red-100 bg-red-50/30' : 'border-gray-100'}`}>
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="flex items-center gap-2 text-base font-black text-ios-ink">
                                                {k.name}
                                                {k.id === myKioskId && <span className="text-10 font-black bg-ios-indigo/10 text-ios-indigo rounded-full px-2 py-0.5">이 기기</span>}
                                            </p>
                                            <p className="text-xs font-bold text-ios-gray mt-0.5">
                                                {k.zone?.name || '(공간 없음)'}{platform ? ` · ${platform}` : ''} · 등록 {format(new Date(k.created_at), 'yyyy-MM-dd')}
                                            </p>
                                        </div>
                                        <span className={`shrink-0 text-xs font-black rounded-full px-3 py-1 ${
                                            !k.is_active ? 'bg-red-100 text-red-700' : online ? 'bg-ios-emerald/10 text-ios-emerald' : 'bg-gray-100 text-ios-gray'
                                        }`}>
                                            {!k.is_active ? '사용 중지' : online ? '● 작동 중' : `꺼져 있음 · 마지막 신호 ${ago(k.last_seen_at)}`}
                                        </span>
                                    </div>

                                    {online && (warns.length ? (
                                        <ul className="space-y-1">
                                            {warns.map((w) => (
                                                <li key={w} className="flex items-start gap-1.5 text-xs font-black text-red-700"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> {w}</li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p className="flex items-center gap-1.5 text-xs font-bold text-ios-emerald"><CheckCircle2 className="w-3.5 h-3.5" /> 기기 상태 정상</p>
                                    ))}

                                    <div className="flex flex-wrap gap-2">
                                        <button onClick={() => rename(k)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-black text-ios-ink bg-gray-100 hover:bg-gray-200"><Pencil className="w-3 h-3" /> 이름 변경</button>
                                        <button onClick={() => toggle(k)} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-black ${k.is_active ? 'text-red-600 bg-red-50 hover:bg-red-100' : 'text-white bg-ios-emerald'}`}>
                                            <Power className="w-3 h-3" /> {k.is_active ? '사용 중지' : '다시 사용'}
                                        </button>
                                        {!k.is_active && (
                                            <button onClick={() => remove(k)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-black text-ios-gray hover:text-red-600 hover:bg-red-50"><Trash2 className="w-3 h-3" /> 삭제</button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}

                        <div className="bg-gray-50 rounded-2xl p-4 space-y-2">
                            <p className="text-sm font-black text-ios-ink">새 태블릿 등록 방법</p>
                            <p className="text-xs font-bold text-ios-gray leading-relaxed">
                                태블릿 브라우저(Chrome 권장)에서 아래 주소를 열고 관리자로 로그인하면 등록됩니다.
                                태블릿을 바꿀 때는 새 태블릿을 등록한 뒤, 예전 태블릿을 여기서 사용 중지·삭제하세요.
                            </p>
                            <div className="flex items-center gap-2">
                                <code className="flex-1 min-w-0 truncate text-xs font-bold bg-white border border-gray-200 rounded-lg px-3 py-2">{kioskUrl}</code>
                                <button onClick={copyUrl} className="flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-black text-white bg-ios-ink"><Copy className="w-3 h-3" /> 복사</button>
                            </div>
                        </div>
                    </div>
                )}

                {/* ── 휴대폰 변경 기록 ── */}
                {tab === 'changes' && (
                    <div className="space-y-2">
                        <p className="text-xs font-bold text-ios-gray leading-relaxed">
                            최근 90일 기록입니다. 학생은 휴대폰을 <b>7일에 한 번</b>만 바꿀 수 있습니다.
                            <span className="text-red-600"> 빨간 표시</span>는 대리 출석 가능성이 있어 확인이 필요한 기록입니다.
                        </p>
                        <div className="overflow-x-auto border border-gray-100 rounded-2xl">
                            <table className="w-full text-sm font-bold">
                                <thead className="bg-gray-50">
                                    <tr className="text-11 font-black text-ios-gray">
                                        <th className="text-left px-4 py-2.5">시각</th>
                                        <th className="text-left px-4 py-2.5">학생</th>
                                        <th className="text-left px-4 py-2.5">내용</th>
                                        <th className="text-left px-4 py-2.5">키오스크</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {changes.length === 0 ? (
                                        <tr><td colSpan={4} className="text-center text-ios-gray py-8">기록이 없습니다.</td></tr>
                                    ) : changes.map((c) => {
                                        const flags = [];
                                        const adminDel = c.action === 'admin_delete';
                                        if (!adminDel && c.previous_student_id) flags.push(`${who(c.previous_student_id)} 학생이 쓰던 휴대폰`);
                                        if (!adminDel && changeCount30[c.student_id] >= 2 && c.old_device_id) flags.push(`30일 안에 ${changeCount30[c.student_id]}번 변경`);
                                        return (
                                            <tr key={c.id} className={`border-t border-gray-50 ${flags.length ? 'bg-red-50/50' : ''}`}>
                                                <td className="px-4 py-2.5 whitespace-nowrap text-ios-gray">{dt(c.changed_at)}</td>
                                                <td className="px-4 py-2.5 whitespace-nowrap text-ios-ink font-black">{who(c.student_id)}</td>
                                                <td className="px-4 py-2.5">
                                                    {adminDel ? <span className="text-ios-gray">관리자 삭제{c.actor ? ` (${c.actor})` : ''}</span> : c.old_device_id ? '휴대폰 변경' : '처음 등록'}
                                                    {flags.map((f) => (
                                                        <span key={f} className="ml-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-10 font-black bg-red-100 text-red-700">
                                                            <AlertTriangle className="w-3 h-3" /> {f}
                                                        </span>
                                                    ))}
                                                </td>
                                                <td className="px-4 py-2.5 whitespace-nowrap text-ios-gray">{kioskName[c.kiosk_id] || '-'}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* ── 등록된 휴대폰 ── */}
                {tab === 'devices' && (
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2">
                            <Search className="w-4 h-4 text-ios-gray" />
                            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="학생 이름·학번 검색" className="flex-1 text-sm font-bold outline-hidden" />
                        </div>
                        <p className="text-xs font-bold text-ios-gray">
                            휴대폰을 등록한 학생 {devices.length}명. 학생이 휴대폰을 바꾸면 새 휴대폰으로 QR을 찍고 본인 확인을 다시 하면 됩니다. (7일에 한 번){isAdmin && ' 분실·고장으로 급하면 [삭제] 후 바로 다시 등록할 수 있습니다.'}
                        </p>
                        <div className="overflow-x-auto border border-gray-100 rounded-2xl">
                            <table className="w-full text-sm font-bold">
                                <thead className="bg-gray-50">
                                    <tr className="text-11 font-black text-ios-gray">
                                        <th className="text-left px-4 py-2.5">학생</th>
                                        <th className="text-left px-4 py-2.5">등록</th>
                                        <th className="text-left px-4 py-2.5">마지막 사용</th>
                                        {isAdmin && <th className="px-4 py-2.5 w-20" />}
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredDevices.length === 0 ? (
                                        <tr><td colSpan={isAdmin ? 4 : 3} className="text-center text-ios-gray py-8">{devices.length ? '검색 결과가 없습니다.' : '등록된 휴대폰이 없습니다.'}</td></tr>
                                    ) : filteredDevices.map((d) => (
                                        <tr key={d.student_id} className="border-t border-gray-50">
                                            <td className="px-4 py-2.5 font-black text-ios-ink">{who(d.student_id)}</td>
                                            <td className="px-4 py-2.5 text-ios-gray">{dt(d.bound_at)}</td>
                                            <td className="px-4 py-2.5 text-ios-gray">{d.last_used_at ? ago(d.last_used_at) : '-'}</td>
                                            {isAdmin && (
                                                <td className="px-4 py-2.5 text-right">
                                                    <button onClick={() => removeDevice(d)} title="휴대폰 등록 삭제"
                                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-11 font-black text-red-600 hover:bg-red-50">
                                                        <Trash2 className="w-3.5 h-3.5" /> 삭제
                                                    </button>
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
