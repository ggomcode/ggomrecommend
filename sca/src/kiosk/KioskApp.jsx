import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Settings, Maximize, Lock, LogIn, LayoutDashboard, QrCode, Unplug, Wifi, WifiOff, Sun, SunDim, CheckCircle2, AlertTriangle, ClipboardCheck, Moon, Clock, PenLine } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { loadBranding, getCachedBranding } from '../lib/branding';
import usePortalTitle from '../lib/usePortalTitle';
import { loginStaff, logoutStaff, resolveStaffFromSession } from '../lib/staffAuth';
import {
    getKioskCredentials, saveKioskCredentials, unregisterThisKiosk, getScaBasePath, getScanUrl,
} from './kioskDevice';
import KioskChecklist, { runKioskChecks, detectPlatform } from './KioskChecklist';
import KioskDutySign from './KioskDutySign';

// ────────────────────────────────────────────────────────────────
// 태블릿 키오스크 화면 (주소: /<repo>/sca/?kiosk)
//  · 서버가 발급한 일회용 QR 을 크게 보여 줍니다. 1분마다, 그리고 학생이 스캔하는 즉시 새 QR 로 바뀝니다.
//  · 화면 꺼짐 방지(Wake Lock). 오른쪽 아래 버튼 → 교사/관리자 로그인(20초 안에 못 하면 QR 로 복귀)
//  · 홈/뒤로 가기 막기는 태블릿 기능(안드로이드 '앱 고정', 아이패드 '사용법 유도 접근')으로 설정합니다.
// ────────────────────────────────────────────────────────────────

const ROTATE_MS = 60 * 1000;          // QR 정기 교체 주기
const RETRY_MS = 5 * 1000;            // 연결 오류 시 재시도
const SWITCH_TIMEOUT_SEC = 20;        // 관리 전환 창 자동 닫힘
const FATAL_PATTERNS = ['등록되지 않은', '사용이 중지된'];

const pad2 = (n) => String(n).padStart(2, '0');
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// ── 화면 꺼짐 방지 ────────────────────────────────────────────────
function useWakeLock() {
    const [state, setState] = useState('off');   // on / off / unsupported
    const lockRef = useRef(null);

    const request = useCallback(async () => {
        if (!('wakeLock' in navigator)) { setState('unsupported'); return; }
        if (document.visibilityState !== 'visible') return;
        if (lockRef.current && !lockRef.current.released) return;
        try {
            const lock = await navigator.wakeLock.request('screen');
            lockRef.current = lock;
            setState('on');
            lock.addEventListener('release', () => setState('off'));
        } catch (e) {
            setState('off');
        }
    }, []);

    useEffect(() => {
        request();
        const onVisible = () => { if (document.visibilityState === 'visible') request(); };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            lockRef.current?.release?.().catch(() => {});
        };
    }, [request]);

    return [state, request];
}

// ── 1초마다 갱신되는 현재 시각 ────────────────────────────────────
function useNow() {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    return now;
}

// ── 교사/관리자 로그인 폼 (선택: 제한 시간) ──────────────────────
function StaffLoginForm({ title, description, timeoutSec, onSuccess, onCancel }) {
    const portalTitle = usePortalTitle();
    const [id, setId] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [left, setLeft] = useState(timeoutSec || 0);
    const cancelRef = useRef(onCancel);
    cancelRef.current = onCancel;

    // 제한 시간이 지나면 취소 (부모 화면이 1초마다 다시 그려져도 타이머는 처음 한 번만 시작)
    useEffect(() => {
        if (!timeoutSec) return undefined;
        const started = Date.now();
        const timer = setInterval(() => {
            const remain = timeoutSec - Math.floor((Date.now() - started) / 1000);
            setLeft(Math.max(0, remain));
            if (remain <= 0) { clearInterval(timer); cancelRef.current?.(); }
        }, 250);
        return () => clearInterval(timer);
    }, [timeoutSec]);

    const submit = async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            const staff = await loginStaff(id, password);
            onSuccess(staff);
        } catch (err) {
            setError(err.message || '로그인에 실패했습니다.');
            setBusy(false);
        }
    };

    return (
        <form onSubmit={submit} className="space-y-4">
            <div className="flex items-start justify-between gap-4">
                <div>
                    <h2 className="text-xl font-black text-ios-ink flex items-center gap-2"><Lock className="w-5 h-5 text-ios-indigo" /> {title}</h2>
                    {description && <p className="text-sm font-bold text-ios-gray mt-1">{description}</p>}
                </div>
                {timeoutSec > 0 && (
                    <span className="shrink-0 text-xs font-black text-ios-rose bg-ios-rose/10 rounded-full px-3 py-1">{left}초 후 QR 화면으로</span>
                )}
            </div>
            <input
                autoFocus
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder={`${portalTitle} 아이디`}
                autoComplete="off"
                className="w-full text-base font-bold border border-gray-200 rounded-xl px-4 py-3 focus:border-ios-indigo focus:ring-0"
            />
            <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호"
                autoComplete="off"
                className="w-full text-base font-bold border border-gray-200 rounded-xl px-4 py-3 focus:border-ios-indigo focus:ring-0"
            />
            {error && <p className="text-sm font-bold text-ios-rose">{error}</p>}
            <div className="flex gap-2">
                {onCancel && (
                    <button type="button" onClick={onCancel} className="flex-1 py-3 rounded-xl font-black text-ios-gray bg-gray-100 hover:bg-gray-200">취소</button>
                )}
                <button type="submit" disabled={busy || !id || !password} className="flex-1 py-3 rounded-xl font-black text-white bg-ios-ink hover:bg-gray-800 disabled:opacity-40 flex items-center justify-center gap-2">
                    <LogIn className="w-4 h-4" /> {busy ? '확인 중...' : '로그인'}
                </button>
            </div>
        </form>
    );
}

// ── 최초 등록 화면 (관리자) ──────────────────────────────────────
function RegisterScreen({ onRegistered }) {
    const [staff, setStaff] = useState(null);
    const [checking, setChecking] = useState(true);
    const [zones, setZones] = useState([]);
    const [zoneId, setZoneId] = useState('');
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    // 이미 관리자로 로그인된 브라우저라면 로그인 단계 생략
    useEffect(() => {
        resolveStaffFromSession().then((s) => setStaff(s)).catch(() => {}).finally(() => setChecking(false));
    }, []);

    useEffect(() => {
        if (staff?.role !== 'admin') return;
        supabase.from('zones').select('id, name').eq('is_active', true).order('created_at', { ascending: true })
            .then(({ data }) => {
                setZones(data || []);
                if (data?.length) {
                    setZoneId(String(data[0].id));
                    setName(`${data[0].name} 입구 태블릿`);
                }
            });
    }, [staff]);

    const register = async () => {
        setBusy(true);
        setError('');
        try {
            const { data, error: rpcError } = await supabase.rpc('kiosk_register', { p_name: name, p_zone_id: Number(zoneId) });
            if (rpcError) throw rpcError;
            saveKioskCredentials({ id: data.kiosk_id, secret: data.secret, name: name.trim() || '키오스크', zoneId: Number(zoneId) });
            // 태블릿에 관리자 로그인을 남기지 않습니다 (이후 QR 발급은 기기 전용 열쇠로만)
            await logoutStaff();
            onRegistered();
        } catch (err) {
            setError(err.message || '등록에 실패했습니다.');
            setBusy(false);
        }
    };

    return (
        <div className="min-h-dvh bg-ios-gray-6 flex items-center justify-center p-6">
            <div className="w-full max-w-md bg-white rounded-3xl shadow-xl p-8 space-y-6">
                <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-ios-amber/10 flex items-center justify-center"><QrCode className="w-6 h-6 text-ios-amber" /></div>
                    <div>
                        <h1 className="text-2xl font-black text-ios-ink">키오스크 등록</h1>
                        <p className="text-sm font-bold text-ios-gray">이 태블릿을 입·퇴실 QR 화면으로 등록합니다.</p>
                    </div>
                </div>

                {checking ? (
                    <p className="text-sm font-bold text-ios-gray">확인 중...</p>
                ) : !staff ? (
                    <StaffLoginForm
                        title="관리자 로그인"
                        description="등록은 관리자만 할 수 있습니다. 등록 후에는 자동으로 로그아웃됩니다."
                        onSuccess={setStaff}
                    />
                ) : staff.role !== 'admin' ? (
                    <div className="space-y-4">
                        <p className="text-sm font-bold text-ios-rose">관리자 계정으로 로그인해야 키오스크를 등록할 수 있습니다.</p>
                        <button onClick={async () => { await logoutStaff(); setStaff(null); }} className="w-full py-3 rounded-xl font-black text-white bg-ios-ink">다른 계정으로 로그인</button>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <label className="block space-y-1">
                            <span className="text-xs font-black text-ios-gray">학습 공간</span>
                            <select value={zoneId} onChange={(e) => {
                                setZoneId(e.target.value);
                                const z = zones.find((zz) => String(zz.id) === e.target.value);
                                if (z) setName(`${z.name} 입구 태블릿`);
                            }} className="w-full text-base font-bold border border-gray-200 rounded-xl px-4 py-3">
                                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                            </select>
                        </label>
                        <label className="block space-y-1">
                            <span className="text-xs font-black text-ios-gray">태블릿 이름 (관리 화면에 표시)</span>
                            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full text-base font-bold border border-gray-200 rounded-xl px-4 py-3" />
                        </label>
                        {error && <p className="text-sm font-bold text-ios-rose">{error}</p>}
                        <button onClick={register} disabled={busy || !zoneId} className="w-full py-4 rounded-xl font-black text-white bg-ios-amber hover:opacity-90 disabled:opacity-40">
                            {busy ? '등록 중...' : '이 태블릿을 키오스크로 등록'}
                        </button>
                        <p className="text-11 font-bold text-ios-gray leading-relaxed">
                            · 기기 전용 열쇠는 이 태블릿 브라우저에만 저장됩니다. 브라우저 데이터를 지우면 다시 등록해야 합니다.<br />
                            · 학생 휴대폰이 QR 주소로 접속하므로, 이 화면은 실제 서비스 주소(https)에서 여는 것이 좋습니다.
                        </p>
                        <details className="rounded-xl border-2 border-ios-amber/40 bg-ios-amber/5 p-3" open>
                            <summary className="cursor-pointer text-sm font-black text-ios-ink">⚠ 등록 전에 이 기기 설정하기 (절전·화면 꺼짐 끄기)</summary>
                            <div className="mt-3"><KioskChecklist status={null} /></div>
                        </details>
                    </div>
                )}
            </div>
        </div>
    );
}

// ── 관리 전환 창 (오른쪽 아래 버튼) ──────────────────────────────
function AdminSwitch({ creds, onClose, onUnregistered, status }) {
    const [staff, setStaff] = useState(null);
    const [left, setLeft] = useState(SWITCH_TIMEOUT_SEC);
    const [showGuide, setShowGuide] = useState(false);   // 점검·설정 안내 보는 동안은 자동 복귀 멈춤
    const problems = runKioskChecks(status).filter((c) => c.level === 'warn');

    const closeRef = useRef(onClose);
    closeRef.current = onClose;

    const closeAndLogout = useCallback(async () => {
        await logoutStaff();
        closeRef.current();
    }, []);

    // 로그인 후 메뉴도 20초 동안 아무것도 안 하면 로그아웃하고 QR 로 복귀
    useEffect(() => {
        if (!staff || showGuide) return undefined;
        const started = Date.now();
        setLeft(SWITCH_TIMEOUT_SEC);
        const timer = setInterval(() => {
            const remain = SWITCH_TIMEOUT_SEC - Math.floor((Date.now() - started) / 1000);
            setLeft(Math.max(0, remain));
            if (remain <= 0) { clearInterval(timer); closeAndLogout(); }
        }, 250);
        return () => clearInterval(timer);
    }, [staff, closeAndLogout, showGuide]);

    const goManage = () => {
        window.location.href = getScaBasePath();
    };

    const unregister = async () => {
        if (!confirm('이 태블릿의 키오스크 등록을 해제할까요?\n해제하면 이 태블릿의 QR 은 더 이상 사용할 수 없고, 다시 등록해야 합니다.')) return;
        await unregisterThisKiosk(supabase);
        await logoutStaff();
        onUnregistered();
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-6">
            <div className={`w-full ${showGuide ? 'max-w-2xl' : 'max-w-md'} max-h-dvh-92 overflow-y-auto bg-white rounded-3xl shadow-2xl p-8`}>
                {staff && showGuide ? (
                    <div className="space-y-5">
                        <div className="flex items-center justify-between gap-4">
                            <h2 className="text-xl font-black text-ios-ink flex items-center gap-2"><ClipboardCheck className="w-5 h-5 text-ios-indigo" /> 키오스크 점검·설정 안내</h2>
                            <span className="shrink-0 text-xs font-black text-ios-gray bg-gray-100 rounded-full px-3 py-1">보는 동안 자동 복귀 멈춤</span>
                        </div>
                        <KioskChecklist status={status} />
                        <button onClick={() => setShowGuide(false)} className="w-full py-4 rounded-xl font-black text-white bg-ios-ink hover:bg-gray-800">
                            확인 (메뉴로 돌아가기)
                        </button>
                    </div>
                ) : !staff ? (
                    <StaffLoginForm
                        title="관리 화면으로 전환"
                        description="교사 또는 관리자 계정으로 로그인하세요."
                        timeoutSec={SWITCH_TIMEOUT_SEC}
                        onSuccess={setStaff}
                        onCancel={onClose}
                    />
                ) : (
                    <div className="space-y-4">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <h2 className="text-xl font-black text-ios-ink">{staff.full_name} ({staff.role === 'admin' ? '관리자' : '교사'})</h2>
                                <p className="text-sm font-bold text-ios-gray mt-1">무엇을 할까요?</p>
                            </div>
                            <span className="shrink-0 text-xs font-black text-ios-rose bg-ios-rose/10 rounded-full px-3 py-1">{left}초 후 QR 화면으로</span>
                        </div>

                        {/* 키오스크 주의 사항: 자동 점검 요약 */}
                        {problems.length > 0 ? (
                            <div className="rounded-xl border-2 border-red-400 bg-red-50 p-4 space-y-2">
                                <p className="flex items-center gap-2 text-sm font-black text-red-700">
                                    <AlertTriangle className="w-5 h-5 shrink-0" /> 키오스크 점검 필요 {problems.length}개
                                </p>
                                <ul className="text-xs font-bold text-red-700 space-y-0.5 pl-7 list-disc">
                                    {problems.map((p, i) => <li key={i}>{p.label}</li>)}
                                </ul>
                                <button onClick={() => setShowGuide(true)} className="w-full py-2.5 rounded-lg font-black text-sm text-white bg-red-600 hover:bg-red-700">
                                    점검 결과와 설정 방법 보기
                                </button>
                            </div>
                        ) : (
                            <div className="rounded-xl bg-ios-emerald/10 p-3 flex items-center justify-between gap-2">
                                <p className="flex items-center gap-2 text-sm font-black text-ios-emerald"><CheckCircle2 className="w-4 h-4" /> 키오스크 상태 정상</p>
                                <button onClick={() => setShowGuide(true)} className="text-xs font-black text-ios-emerald underline">설정 안내 보기</button>
                            </div>
                        )}
                        <p className="text-11 font-bold text-ios-gray leading-relaxed -mt-1">
                            주의: 이 기기의 <b>절전·화면 꺼짐·화면 보호기</b>가 켜져 있으면 QR 교체가 멈춰 학생이 "만료된 QR"을 찍게 됩니다. 충전기를 꽂고, 이 화면만 열어 두세요.
                        </p>

                        <button onClick={goManage} className="w-full py-4 rounded-xl font-black text-white bg-ios-ink hover:bg-gray-800 flex items-center justify-center gap-2">
                            <LayoutDashboard className="w-5 h-5" /> 관리 화면으로 이동
                        </button>
                        <button onClick={closeAndLogout} className="w-full py-4 rounded-xl font-black text-ios-ink bg-gray-100 hover:bg-gray-200 flex items-center justify-center gap-2">
                            <QrCode className="w-5 h-5" /> QR 화면으로 돌아가기 (로그아웃)
                        </button>
                        {staff.role === 'admin' ? (
                            <button onClick={unregister} className="w-full py-3 rounded-xl font-bold text-sm text-ios-rose hover:bg-ios-rose/5 flex items-center justify-center gap-2">
                                <Unplug className="w-4 h-4" /> 이 태블릿 키오스크 등록 해제
                            </button>
                        ) : (
                            <p className="text-xs font-bold text-ios-gray text-center">키오스크 등록 해제는 관리자 계정으로 로그인해야 할 수 있습니다.</p>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

// ── [개발용] PC 에서 '휴대폰으로 찍은 것'처럼 시험 (개발 서버에서만 표시) ──
function DevScanTools({ url }) {
    const [copied, setCopied] = useState('');
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url);
        } catch (e) {
            window.prompt('아래 주소를 복사하세요 (Ctrl+C)', url);
        }
        setCopied(url);
    };
    return (
        <div className="w-full mt-3 p-3 rounded-xl bg-ios-indigo/5 border border-ios-indigo/10 text-left space-y-2">
            <p className="text-10 font-black text-ios-indigo">[개발용] 현재 QR 안의 주소</p>
            <p className="text-10 font-mono text-ios-ink break-all select-all">{url}</p>
            <div className="flex gap-2">
                <a href={url} target="_blank" rel="noreferrer" className="flex-1 text-center text-11 font-bold text-white bg-ios-indigo rounded-lg py-1.5">새 탭에서 열기</a>
                <button type="button" onClick={copy} className="flex-1 text-11 font-bold text-ios-indigo bg-white border border-ios-indigo/30 rounded-lg py-1.5">주소 복사</button>
            </div>
            {copied && (
                <p className="text-10 font-bold text-ios-emerald break-all">복사됨: …{copied.slice(-12)} (QR 이 바뀌어도 복사한 주소는 그대로)</p>
            )}
        </div>
    );
}

// ── QR 화면 ──────────────────────────────────────────────────────
function QrScreen({ creds, onUnregistered }) {
    const now = useNow();
    const [wakeState, requestWake] = useWakeLock();
    const [cafeName, setCafeName] = useState(getCachedBranding().cafeName);
    const [qr, setQr] = useState(null);             // { img, issuedAt, expiresAt, zoneName, kioskName }
    const [netError, setNetError] = useState(false);
    const [fatal, setFatal] = useState('');
    const [realtimeOk, setRealtimeOk] = useState(false);
    const [scanFlash, setScanFlash] = useState(false);
    // 학부모 동의가 없어 막힌 학생 알림 (감독 교사 확인용): { name, code, shownAt }
    const [blockAlert, setBlockAlert] = useState(null);
    const seenAlertsRef = useRef(new Set());
    const [showSwitch, setShowSwitch] = useState(false);
    const [showDutySign, setShowDutySign] = useState(false);   // 감독자 서명 (로그인 없이)
    // 운영 시간표: QR은 입·퇴실 가능 시간(각 묶음의 입실 시작 ~ 퇴실 마감)에만 발급
    const [schedule, setSchedule] = useState(null);   // { windows, nextOpen, nextName, zoneName, kioskName, offset }
    const activeRef = useRef(false);

    const timerRef = useRef(null);
    const inflightRef = useRef(false);
    const againRef = useRef(false);
    const flashTimerRef = useRef(null);
    const qrRef = useRef(null);
    const lastTickRef = useRef(Date.now());
    const statusRef = useRef({});   // 서버에 1분마다 보내는 기기 상태 (관리 화면 '키오스크 관리'에 표시)
    const buildStatus = () => {
        const st = statusRef.current;
        const recent = (st.sleeps || []).filter((x) => Date.now() - x.at < 24 * 60 * 60 * 1000);
        const last = recent[recent.length - 1];
        return {
            wake: st.wakeState || null,
            fullscreen: !!(document.fullscreenElement || document.webkitFullscreenElement),
            realtime: !!st.realtimeOk,
            charging: st.battery ? !!st.battery.charging : null,
            battery_pct: st.battery ? Math.round((st.battery.level ?? 1) * 100) : null,
            sleeps24h: recent.length,
            last_sleep_at: last ? new Date(last.at).toISOString() : null,
            last_sleep_sec: last ? last.gapSec : null,
            skew_sec: typeof st.clockSkewMs === 'number' ? Math.round(st.clockSkewMs / 1000) : null,
            platform: detectPlatform(),
            visible: document.visibilityState === 'visible',
        };
    };
    const [sleeps, setSleeps] = useState([]);          // 화면이 멈췄던 기록 (절전·화면 꺼짐 감지)
    const [clockSkewMs, setClockSkewMs] = useState(null);
    const [battery, setBattery] = useState(null);      // { charging, level } (지원 브라우저만)

    useEffect(() => {
        let b = null;
        const update = () => b && setBattery({ charging: b.charging, level: b.level });
        navigator.getBattery?.().then((bat) => {
            b = bat;
            update();
            bat.addEventListener('chargingchange', update);
            bat.addEventListener('levelchange', update);
        }).catch(() => {});
        return () => {
            b?.removeEventListener?.('chargingchange', update);
            b?.removeEventListener?.('levelchange', update);
        };
    }, []);

    useEffect(() => {
        loadBranding().then((b) => setCafeName(b.cafeName)).catch(() => {});
    }, []);

    const issue = useCallback(async () => {
        if (!activeRef.current) return;   // 입·퇴실 가능 시간이 아니면 발급하지 않음
        if (inflightRef.current) { againRef.current = true; return; }
        inflightRef.current = true;
        clearTimeout(timerRef.current);
        try {
            const { data, error } = await supabase.rpc('kiosk_issue_token', { p_kiosk_id: creds.id, p_secret: creds.secret, p_status: buildStatus() });
            if (error) throw error;
            const img = await QRCode.toDataURL(getScanUrl(data.token), { errorCorrectionLevel: 'M', margin: 1, width: 720 });
            const ttlMs = Date.parse(data.expires_at) - Date.parse(data.server_time);
            const next = { img, url: getScanUrl(data.token), issuedAt: Date.now(), expiresAt: Date.now() + ttlMs, serverIssuedAt: data.server_time, zoneName: data.zone_name, kioskName: data.kiosk_name };
            qrRef.current = next;
            setQr(next);
            // 새 알림만 표시 (같은 알림은 한 번만)
            const fresh = (data.alerts || []).filter((a) => a && a.id != null && !seenAlertsRef.current.has(a.id));
            fresh.forEach((a) => seenAlertsRef.current.add(a.id));
            const last = fresh.filter((a) => a.type === 'parent_consent').pop();
            if (last) { setBlockAlert({ name: last.name, code: last.student_code, shownAt: Date.now() }); setScanFlash(false); }
            setClockSkewMs(Date.now() - Date.parse(data.server_time));
            setNetError(false);
            setFatal('');
            timerRef.current = setTimeout(() => issue(), ROTATE_MS);
        } catch (err) {
            const msg = err?.message || '';
            if (FATAL_PATTERNS.some((p) => msg.includes(p))) {
                setFatal(msg);
            } else {
                console.warn('[kiosk] QR 발급 실패, 재시도:', msg);
                setNetError(true);
                timerRef.current = setTimeout(() => issue(), RETRY_MS);
            }
        } finally {
            inflightRef.current = false;
            if (againRef.current) {
                againRef.current = false;
                issue();
            }
        }
    }, [creds]);

    const fetchSchedule = useCallback(async () => {
        const { data, error } = await supabase.rpc('kiosk_schedule', { p_kiosk_id: creds.id, p_secret: creds.secret, p_status: buildStatus() });
        if (error) {
            const msg = error.message || '';
            if (FATAL_PATTERNS.some((p) => msg.includes(p))) setFatal(msg);
            else setNetError(true);
            return;
        }
        setNetError(false);
        setFatal('');
        setClockSkewMs(Date.now() - Date.parse(data.server_time));
        setSchedule({
            windows: data.windows || [],
            nextOpen: data.next_open,
            nextName: data.next_name,
            termClosed: !!data.term_closed,        // 운영 기간 사이의 빈 날
            nextTerm: data.next_term || null,
            zoneName: data.zone_name,
            kioskName: data.kiosk_name,
            offset: Date.parse(data.server_time) - Date.now(),   // 서버 시각 기준으로 계산
        });
    }, [creds]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        fetchSchedule();
        const id = setInterval(fetchSchedule, 60 * 1000);
        return () => clearInterval(id);
    }, [fetchSchedule]);

    // 지금 입·퇴실 가능 시간인지 (서버 시각 기준)
    const serverNow = now + (schedule?.offset || 0);
    const active = !!schedule && schedule.windows.some((w) => serverNow >= Date.parse(w.entry_open) && serverNow <= Date.parse(w.exit_close));
    activeRef.current = active;

    // 가능 시간이 시작되면 바로 발급, 끝나면 QR 내림
    useEffect(() => {
        if (active) {
            issue();
        } else {
            clearTimeout(timerRef.current);
            qrRef.current = null;
            setQr(null);
        }
    }, [active, issue]);

    // 쉬는 시간: 다음 입실 시작 시각이 지나면 시간표 다시 받기 (자정을 넘긴 경우 등)
    useEffect(() => {
        if (!active && schedule?.nextOpen && serverNow >= Date.parse(schedule.nextOpen) && serverNow - Date.parse(schedule.nextOpen) < 5000) fetchSchedule();
    }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

    // 화면 복귀/네트워크 복구 시 즉시 새 QR (쉬는 시간이면 시간표만 새로)
    useEffect(() => {
        const onVisible = () => { if (document.visibilityState === 'visible') { fetchSchedule(); issue(); } };
        const onOnline = () => { fetchSchedule(); issue(); };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('online', onOnline);
        window.addEventListener('focus', onOnline);
        window.addEventListener('pageshow', onOnline);
        return () => {
            clearTimeout(timerRef.current);
            clearTimeout(flashTimerRef.current);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('online', onOnline);
            window.removeEventListener('focus', onOnline);
            window.removeEventListener('pageshow', onOnline);
        };
    }, [issue, fetchSchedule]);

    // 감시: 절전·화면 꺼짐·브라우저 타이머 지연으로 QR 교체가 늦어지면 바로 새 QR
    //   (노트북/태블릿이 잠들었다 깨면 예약해 둔 1분 타이머가 늦게 울려 만료된 QR이 남아 있을 수 있음)
    useEffect(() => {
        const gap = now - lastTickRef.current;
        lastTickRef.current = now;
        if (gap > 5000) setSleeps((prev) => [...prev.slice(-19), { at: now, gapSec: Math.round(gap / 1000) }]);
        if (gap > 5000) fetchSchedule();                            // 잠들었다 깨어나면 시간표도 새로
        if (!activeRef.current || fatal || netError || inflightRef.current) return;
        if (gap > 5000) { issue(); return; }                       // 잠들었다 깨어남
        const cur = qrRef.current;
        if (cur && now > Math.min(cur.expiresAt - 3000, cur.issuedAt + ROTATE_MS + 3000)) issue();   // 교체 시간 지남
    }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

    // 보조 확인: 실시간 연결이 끊겨 스캔 신호를 놓쳐도 4초 안에 새 QR
    useEffect(() => {
        const id = setInterval(async () => {
            if (!activeRef.current || document.visibilityState !== 'visible' || inflightRef.current) return;
            const cur = qrRef.current;
            if (!cur?.serverIssuedAt) return;
            const { data } = await supabase.from('kiosk_signals').select('last_scan_at').eq('kiosk_id', creds.id).maybeSingle();
            if (data?.last_scan_at && Date.parse(data.last_scan_at) > Date.parse(cur.serverIssuedAt) && qrRef.current === cur) {
                setScanFlash(true);
                clearTimeout(flashTimerRef.current);
                flashTimerRef.current = setTimeout(() => setScanFlash(false), 2500);
                issue();
            }
        }, 4000);
        return () => clearInterval(id);
    }, [creds, issue]);

    // 학생이 스캔하면 서버가 kiosk_signals 를 갱신 → 즉시 새 QR
    useEffect(() => {
        const channel = supabase
            .channel(`sca-kiosk-${creds.id}`)
            .on('postgres_changes', { event: '*', schema: 'sca', table: 'kiosk_signals', filter: `kiosk_id=eq.${creds.id}` }, () => {
                setScanFlash(true);
                clearTimeout(flashTimerRef.current);
                flashTimerRef.current = setTimeout(() => setScanFlash(false), 2500);
                issue();
            })
            .subscribe((status) => setRealtimeOk(status === 'SUBSCRIBED'));
        return () => { supabase.removeChannel(channel); };
    }, [creds, issue]);

    statusRef.current = { wakeState, realtimeOk, battery, sleeps, clockSkewMs };

    const enterFullscreen = () => {
        requestWake();
        const el = document.documentElement;
        (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)?.catch?.(() => {});
    };

    const d = new Date(now);
    const dateText = `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`;
    const timeText = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const expired = !qr || now > qr.expiresAt;
    const progress = qr ? Math.max(0, Math.min(1, 1 - (now - qr.issuedAt) / ROTATE_MS)) : 0;
    const resting = !!schedule && !active && !fatal;   // 입·퇴실 가능 시간이 아님
    const zoneName = qr?.zoneName || schedule?.zoneName;

    // 다음 입실 시작 안내 (오늘 / 내일 / 날짜)
    const nextOpenMs = schedule?.nextOpen ? Date.parse(schedule.nextOpen) : null;
    const kst = (ms) => new Date(ms + 9 * 3600 * 1000);   // 한국 시각
    const dayKey = (ms) => kst(ms).toISOString().slice(0, 10);
    const nextOpenText = (() => {
        if (!nextOpenMs) return '';
        const t = kst(nextOpenMs);
        const hhmm = `${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`;
        const diffDays = Math.round((Date.parse(dayKey(nextOpenMs)) - Date.parse(dayKey(serverNow))) / 86400000);
        const day = diffDays === 0 ? '오늘' : diffDays === 1 ? '내일' : `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 (${WEEKDAYS[t.getUTCDay()]})`;
        return `${day} ${hhmm}부터`;
    })();
    const remainText = (() => {
        if (!nextOpenMs) return '';
        const mins = Math.ceil((nextOpenMs - serverNow) / 60000);
        if (mins <= 1) return '곧 시작합니다';
        const dd = Math.floor(mins / 1440), hh = Math.floor((mins % 1440) / 60), mm = mins % 60;
        return `${dd ? `${dd}일 ` : ''}${hh ? `${hh}시간 ` : ''}${mm ? `${mm}분` : ''}`.trim() + ' 남았습니다';
    })();
    const todayWindows = (schedule?.windows || []).filter((w) => serverNow <= Date.parse(w.exit_close));
    const hmKst = (iso) => { const t = kst(Date.parse(iso)); return `${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}`; };

    return (
        <div className="min-h-dvh h-dvh bg-ios-gray-6 flex flex-col overflow-hidden select-none">
            <div className="flex-1 flex flex-col landscape:flex-row items-center justify-center gap-8 landscape:gap-16 p-8">
                {/* 안내 */}
                <div className="text-center landscape:text-left max-w-md">
                    <div className="inline-flex flex-col items-center">
                        <h1 className="text-5xl font-black text-ios-ink tracking-tight leading-none">{cafeName}</h1>
                        <p className="text-sm font-black text-ios-amber tracking-em-30 pl-em-30 mt-3 leading-none whitespace-nowrap">
                            STUDY CAFE{zoneName && zoneName !== cafeName ? ` · ${zoneName}` : ''}
                        </p>
                    </div>
                    <p className="text-lg font-bold text-ios-gray mt-6">{dateText}</p>
                    <p className="text-7xl font-black text-ios-ink tabular-nums leading-none mt-1">{timeText}</p>
                    <ol className="mt-8 space-y-3 text-lg font-bold text-ios-ink">
                        <li className="flex gap-3 justify-center landscape:justify-start"><span className="w-7 h-7 shrink-0 rounded-full bg-ios-amber text-white text-sm flex items-center justify-center">1</span>휴대폰 카메라로 QR을 찍으세요</li>
                        <li className="flex gap-3 justify-center landscape:justify-start"><span className="w-7 h-7 shrink-0 rounded-full bg-ios-amber text-white text-sm flex items-center justify-center">2</span>휴대폰 화면에서 입실·퇴실을 확정하세요</li>
                    </ol>
                    <p className="mt-4 text-sm font-bold text-ios-gray">들어올 때도, 나갈 때도 꼭 찍어야 출석이 인정됩니다.</p>
                </div>

                {/* QR */}
                <div className="relative bg-white rounded-xl shadow-xl p-6 flex flex-col items-center">
                    <div className="relative w-[min(62vh,80vw)] landscape:w-[min(70vh,45vw)] aspect-square">
                        {/* 만료된 QR 은 흐리게 해도 휴대폰이 읽을 수 있어 아예 숨김 */}
                        {qr?.img && !expired && !fatal && (
                            <img src={qr.img} alt="입·퇴실 QR" className={`w-full h-full transition-all duration-300 ${expired || fatal ? 'blur-md opacity-30' : ''}`} draggable={false} />
                        )}
                        {resting && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 gap-4">
                                <Moon className="w-16 h-16 text-ios-amber" />
                                <p className="text-2xl font-black text-ios-ink">{schedule.termClosed ? '지금은 이용 기간이 아닙니다' : '지금은 입실 가능 시간이 아닙니다'}</p>
                                {schedule.termClosed && (
                                    <p className="text-base font-black text-ios-gray">
                                        {schedule.nextTerm
                                            ? `다음 이용 기간: ${schedule.nextTerm.name} (${Number(String(schedule.nextTerm.start_date).slice(5, 7))}월 ${Number(String(schedule.nextTerm.start_date).slice(8, 10))}일부터)`
                                            : '다음 이용 기간이 아직 정해지지 않았습니다.'}
                                    </p>
                                )}
                                {nextOpenMs ? (
                                    <>
                                        <div className="space-y-1">
                                            <p className="text-sm font-black text-ios-gray">입실 가능{schedule.nextName ? ` · ${schedule.nextName}` : ''}</p>
                                            <p className="text-3xl font-black text-ios-amber">{nextOpenText}</p>
                                        </div>
                                        <p className="flex items-center gap-1.5 text-lg font-black text-ios-ink bg-ios-amber/10 rounded-full px-5 py-2">
                                            <Clock className="w-5 h-5 text-ios-amber" /> {remainText}
                                        </p>
                                    </>
                                ) : (
                                    !schedule.termClosed && <p className="text-base font-bold text-ios-gray">앞으로 2주 안에 예정된 운영 시간이 없습니다.</p>
                                )}
                                {todayWindows.length > 0 && (
                                    <div className="text-xs font-bold text-ios-gray space-y-0.5">
                                        {todayWindows.map((w) => (
                                            <p key={w.entry_open}>오늘 {w.name}: 입실 {hmKst(w.entry_open)}부터 · 퇴실 {hmKst(w.exit_close)}까지</p>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                        {!resting && (expired || fatal) && (
                            <div className="absolute inset-0 flex items-center justify-center text-center p-6">
                                <p className={`text-lg font-black ${fatal ? 'text-ios-rose' : 'text-ios-gray'}`}>
                                    {fatal || 'QR을 준비하는 중입니다...'}
                                </p>
                            </div>
                        )}
                        {blockAlert && now - blockAlert.shownAt < 15000 && !fatal && (
                            <div className="absolute inset-0 z-10 rounded-2xl bg-red-600 flex flex-col items-center justify-center text-white text-center p-6 animate-fade-in">
                                <AlertTriangle className="w-20 h-20" />
                                <p className="text-4xl font-black mt-4 leading-tight">{blockAlert.name} ({blockAlert.code})</p>
                                <p className="text-2xl font-black mt-3">학부모 서명 미완료로 입실 불가</p>
                                <p className="text-base font-bold mt-4 opacity-95 leading-relaxed">학생 휴대폰에서 학부모님께 서명 링크를 보내게 하세요.<br />학부모 서명이 어려우면 담당 선생님께 서면 동의서를 요청하세요.</p>
                            </div>
                        )}
                        {scanFlash && !fatal && (
                            <div className="absolute inset-0 rounded-2xl bg-ios-emerald/95 flex flex-col items-center justify-center text-white animate-fade-in">
                                <CheckCircle2 className="w-20 h-20" />
                                <p className="text-2xl font-black mt-3">인식되었습니다</p>
                                <p className="text-base font-bold mt-1 opacity-90">휴대폰 화면을 확인하세요</p>
                            </div>
                        )}
                    </div>
                    {blockAlert && now - blockAlert.shownAt >= 15000 && now - blockAlert.shownAt < 90000 && (
                        <div className="w-full mt-4 rounded-xl bg-red-50 border-2 border-red-500 px-4 py-3 text-center">
                            <p className="text-xl font-black text-red-700">⚠ {blockAlert.name}({blockAlert.code}) — 학부모 서명 미완료로 입실 불가</p>
                            <p className="text-xs font-bold text-red-700/80 mt-1">학부모 서명이 어려운 경우 담당 선생님께 서면 동의서를 요청하세요.</p>
                        </div>
                    )}
                    {resting ? (
                        <p className="text-xs font-bold text-ios-gray mt-5">입실 가능 시간이 되면 QR이 자동으로 나타납니다.</p>
                    ) : (
                        <>
                            <div className="w-full h-1.5 bg-gray-100 rounded-full mt-5 overflow-hidden">
                                <div className="h-full bg-ios-amber transition-[width] duration-1000 ease-linear" style={{ width: `${progress * 100}%` }} />
                            </div>
                            <p className="text-xs font-bold text-ios-gray mt-2">QR은 1분마다, 그리고 한 번 찍으면 바로 새로 바뀝니다.</p>
                        </>
                    )}
                    {import.meta.env.DEV && qr?.url && <DevScanTools url={qr.url} />}
                </div>
            </div>

            {/* 하단 상태줄 */}
            <div className="flex items-center justify-between px-6 py-3 text-11 font-bold text-ios-gray">
                <div className="flex items-center gap-4">
                    <button onClick={enterFullscreen} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-white/60"><Maximize className="w-3.5 h-3.5" /> 전체 화면</button>
                    <span>{qr?.kioskName || schedule?.kioskName || creds.name}</span>
                    <span className="flex items-center gap-1">
                        {wakeState === 'on' ? <Sun className="w-3.5 h-3.5 text-ios-amber" /> : <SunDim className="w-3.5 h-3.5" />}
                        {wakeState === 'on' ? '화면 꺼짐 방지 켜짐' : wakeState === 'unsupported' ? '화면 꺼짐 방지 미지원(태블릿 설정에서 화면 꺼짐 시간을 늘리세요)' : '화면 꺼짐 방지 꺼짐 — 전체 화면 버튼을 누르세요'}
                    </span>
                    <span className={`flex items-center gap-1 ${netError ? 'text-ios-rose' : ''}`}>
                        {netError ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
                        {netError ? '인터넷 연결 확인 중...' : realtimeOk ? '연결됨' : '연결됨 (실시간 대기)'}
                    </span>
                    {sleeps.some((x) => Date.now() - x.at < 24 * 60 * 60 * 1000) && (
                        <span className="flex items-center gap-1 text-red-600" title="절전·화면 꺼짐으로 이 화면이 멈췄던 기록이 있습니다. 관리 → 점검에서 확인하세요.">
                            <AlertTriangle className="w-3.5 h-3.5" /> 화면 멈춤 기록 있음 (절전 설정 확인)
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <button onClick={() => setShowSwitch(true)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg opacity-60 hover:opacity-100 hover:bg-white/60" title="관리 화면으로 전환">
                        <Settings className="w-4 h-4" /> 관리
                    </button>
                    <button onClick={() => setShowDutySign(true)} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-13 font-black text-white bg-ios-amber shadow-sm" title="감독 교사 서명 (로그인 없이)">
                        <PenLine className="w-4 h-4" /> 감독자 서명
                    </button>
                </div>
            </div>

            {showDutySign && <KioskDutySign creds={creds} onClose={() => setShowDutySign(false)} />}

            {showSwitch && (
                <AdminSwitch
                    creds={creds}
                    status={{ wakeState, realtimeOk, netError, battery, sleeps, clockSkewMs }}
                    onClose={() => { setShowSwitch(false); fetchSchedule(); issue(); }}
                    onUnregistered={onUnregistered}
                />
            )}
        </div>
    );
}

// ── 진입점 ────────────────────────────────────────────────────────
export default function KioskApp() {
    const [creds, setCreds] = useState(() => getKioskCredentials());

    useEffect(() => {
        document.title = `${getCachedBranding().cafeName} 키오스크`;
    }, []);

    if (!creds) {
        return <RegisterScreen onRegistered={() => setCreds(getKioskCredentials())} />;
    }
    return <QrScreen creds={creds} onUnregistered={() => setCreds(null)} />;
}

