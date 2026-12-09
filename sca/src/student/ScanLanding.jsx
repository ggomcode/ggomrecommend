import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Clock, LogOut, Armchair, UserCheck, Timer, ExternalLink, Copy, FileCheck2 } from 'lucide-react';
import PledgeTerms, { PLEDGE_INTRO, PLEDGE_CHECK_LABEL, PRIVACY_CHECK_LABEL } from '../components/common/PledgeTerms';
import { supabase } from '../lib/supabase';
import { getCachedBranding, loadBranding } from '../lib/branding';
import { getDeviceId } from './deviceId';
import SeatPickerMobile, { seatLabel } from './SeatPickerMobile';

// ────────────────────────────────────────────────────────────────
// 학생이 키오스크 QR 을 찍으면 열리는 화면 (주소: /<repo>/sca/?t=토큰)
//   QR 확인 → (처음 쓰는 휴대폰이면) 본인 확인 → 좌석 선택·입실  또는  퇴실
//   스캔 후 3분 안에 끝내야 하며, 모든 시각은 서버 시각으로 기록됩니다.
// ────────────────────────────────────────────────────────────────

const hm = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// 앱 안 브라우저(카카오톡·네이버·인스타그램 등)는 저장 공간이 따로라서 매번 '새 휴대폰'으로 인식됨
function detectInAppBrowser() {
    const ua = navigator.userAgent || '';
    if (/KAKAOTALK/i.test(ua)) return 'kakao';
    if (/NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|everytimeApp|DaumApps|DaumDevice|; wv\)/i.test(ua)) return 'other';
    return null;
}

function InAppGuide({ kind }) {
    const url = window.location.href;
    const isAndroid = /Android/i.test(navigator.userAgent);

    useEffect(() => {
        // 카카오톡은 바로 기본 브라우저로 열기 지원
        if (kind === 'kakao') window.location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`;
    }, [kind, url]);

    const openChrome = () => {
        const noScheme = url.replace(/^https?:\/\//, '');
        window.location.href = `intent://${noScheme}#Intent;scheme=https;package=com.android.chrome;end`;
    };
    const copy = async () => {
        try { await navigator.clipboard.writeText(url); alert('주소를 복사했습니다. 사파리/크롬 주소창에 붙여넣으세요.'); }
        catch (e) { window.prompt('아래 주소를 복사하세요', url); }
    };

    return (
        <Shell>
            <Card>
                <AlertTriangle className="w-12 h-12 text-ios-amber mx-auto" />
                <h1 className="text-xl font-black text-center">기본 브라우저로 열어 주세요</h1>
                <p className="text-sm font-bold text-ios-gray text-center leading-relaxed">
                    카카오톡·네이버 등 앱 안에서 열면 휴대폰이 매번 다른 기기로 인식되어 입·퇴실이 막힐 수 있습니다.<br />
                    <b className="text-[#1C1C1E]">휴대폰 기본 카메라 앱</b>으로 QR을 찍는 것이 가장 좋습니다.
                </p>
                {isAndroid && (
                    <BigButton onClick={openChrome} icon={ExternalLink}>크롬으로 열기</BigButton>
                )}
                <BigButton onClick={copy} icon={Copy} variant="light">주소 복사 (사파리·크롬에 붙여넣기)</BigButton>
                <p className="text-xs font-bold text-ios-gray text-center">오른쪽 위 메뉴(⋮ 또는 …)의 '다른 브라우저로 열기'를 써도 됩니다.</p>
            </Card>
        </Shell>
    );
}

// ── 공통 틀 ──────────────────────────────────────────────────────
function Shell({ children, header }) {
    return (
        <div className="h-dvh bg-[#F2F2F7] flex flex-col overflow-hidden">
            {header}
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">{children}</div>
        </div>
    );
}
function Card({ children }) {
    return <div className="m-4 bg-white rounded-3xl shadow-sm p-6 space-y-4">{children}</div>;
}
function BigButton({ children, onClick, disabled, icon: Icon, variant = 'dark', type = 'button' }) {
    const cls = variant === 'dark' ? 'bg-[#1C1C1E] text-white' : variant === 'danger' ? 'bg-ios-rose text-white' : variant === 'brand' ? 'bg-ios-amber text-white' : 'bg-gray-100 text-[#1C1C1E]';
    return (
        <button type={type} onClick={onClick} disabled={disabled} className={`w-full py-4 rounded-2xl font-black text-base flex items-center justify-center gap-2 disabled:opacity-40 ${cls}`}>
            {Icon && <Icon className="w-5 h-5" />}{children}
        </button>
    );
}
function Header({ cafeName, zoneName, student, passLeft }) {
    return (
        <div className="bg-white px-4 py-3 flex items-center justify-between shrink-0 border-b border-gray-100">
            <div className="inline-flex flex-col items-center">
                <p className="text-lg font-black text-[#1C1C1E] leading-none">{cafeName}</p>
                <p className="text-[10px] font-black text-ios-amber tracking-[0.25em] pl-[0.25em] mt-1.5 leading-none whitespace-nowrap">
                    STUDY CAFE{zoneName && zoneName !== cafeName ? ` · ${zoneName}` : ''}
                </p>
            </div>
            <div className="text-right">
                {student && <p className="text-sm font-black text-[#1C1C1E]">{student.name} <span className="text-ios-gray font-bold">{student.student_code}</span></p>}
                {passLeft !== null && (
                    <p className={`text-xs font-black flex items-center justify-end gap-1 ${passLeft <= 30 ? 'text-ios-rose' : 'text-ios-gray'}`}>
                        <Timer className="w-3.5 h-3.5" /> {Math.floor(passLeft / 60)}:{String(passLeft % 60).padStart(2, '0')} 안에 완료
                    </p>
                )}
            </div>
        </div>
    );
}

// ── 본인 확인 ────────────────────────────────────────────────────
// 서버 오류 문구로 어느 칸이 틀렸는지 판단
const identifyErrorFields = (msg) => ({
    phone: /휴대폰|전화/.test(msg || ''),
    person: /이름|학번/.test(msg || ''),
});

const fieldClass = (bad) =>
    `w-full text-lg font-bold rounded-xl px-4 py-3 ${bad ? 'border-2 border-red-500 bg-red-50 text-red-900' : 'border border-gray-200'}`;

function FieldHint({ children }) {
    return <p className="-mt-1 text-xs font-black text-red-600 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5 shrink-0" />{children}</p>;
}

function IdentifyForm({ initial, onSubmit, busy, error, onEdit }) {
    // 동의 화면에서 '이전으로' 돌아오면 입력했던 값을 그대로 보여 줌
    const [name, setName] = useState(initial?.name || '');
    const [code, setCode] = useState(initial?.code || '');
    const [phone, setPhone] = useState(initial?.phone || '');
    const [errorKey, setErrorKey] = useState(0);   // 같은 오류가 다시 나도 흔들리도록
    useEffect(() => { if (error) setErrorKey((k) => k + 1); }, [error]);
    const phoneDigits = phone.replace(/\D/g, '');
    const ok = name.trim() && /^\d{5}$/.test(code) && phoneDigits.length >= 10;
    const bad = identifyErrorFields(error);
    const edit = (setter) => (e) => { setter(e); if (error) onEdit?.(); };
    const codeShort = code.length > 0 && code.length < 5;
    const phoneShort = phoneDigits.length > 0 && phoneDigits.length < 10;
    return (
        <form onSubmit={(e) => { e.preventDefault(); if (ok) onSubmit({ name, code, phone }); }}>
            <Card>
                <div className="flex items-center gap-2"><UserCheck className="w-6 h-6 text-ios-indigo" /><h1 className="text-xl font-black">본인 확인</h1></div>
                <p className="text-sm font-bold text-ios-gray leading-relaxed">
                    이 휴대폰을 처음 사용합니다. 한 번만 입력하면 다음부터는 QR만 찍으면 됩니다.
                </p>
                <input value={name} onChange={edit((e) => setName(e.target.value))} placeholder="이름" autoComplete="name"
                    aria-invalid={bad.person} className={fieldClass(bad.person)} />
                <input value={code} onChange={edit((e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 5)))} placeholder="학번 5자리 (예: 30215)" inputMode="numeric"
                    aria-invalid={bad.person || codeShort} className={fieldClass(bad.person || codeShort)} />
                {codeShort && <FieldHint>학번은 5자리입니다. (예: 3학년 2반 15번 → 30215)</FieldHint>}
                <input value={phone} onChange={edit((e) => setPhone(e.target.value))} placeholder="학생 본인 휴대폰 번호" inputMode="tel" autoComplete="tel"
                    aria-invalid={bad.phone || phoneShort} className={fieldClass(bad.phone || phoneShort)} />
                {phoneShort && <FieldHint>휴대폰 번호를 끝까지 입력하세요.</FieldHint>}

                {error && (
                    <div key={errorKey} role="alert" className="animate-shake flex items-start gap-3 bg-red-50 border-2 border-red-500 rounded-xl p-4">
                        <AlertTriangle className="w-6 h-6 text-red-600 shrink-0" />
                        <div className="space-y-1">
                            <p className="text-base font-black text-red-700 leading-snug">{error}</p>
                            <p className="text-xs font-bold text-red-700/80 leading-relaxed">
                                {bad.phone
                                    ? '스터디카페 이용 신청할 때 적은 학생 본인 휴대폰 번호를 입력하세요. (부모님 번호 X)'
                                    : bad.person
                                        ? '이름은 띄어쓰기 없이, 학번은 학년·반·번호 5자리로 입력하세요. 이용 신청을 하지 않았다면 담당 선생님께 문의하세요.'
                                        : '입력한 내용을 다시 확인하세요.'}
                            </p>
                        </div>
                    </div>
                )}
                <div className="bg-ios-amber/10 rounded-xl p-3 text-xs font-bold text-[#1C1C1E] leading-relaxed">
                    · 이 휴대폰은 <b>입력한 학생 전용</b>으로 등록됩니다.<br />
                    · 휴대폰 변경은 <b>7일에 한 번</b>만 가능합니다. 친구 휴대폰으로 대신 찍으면 두 사람 모두 7일간 바꿀 수 없습니다.<br />
                    · 시크릿(비공개) 모드로 열면 매번 새 휴대폰으로 인식되니 일반 모드로 사용하세요.
                </div>
                <BigButton type="submit" disabled={!ok || busy}>{busy ? '확인 중...' : '확인'}</BigButton>
            </Card>
        </form>
    );
}

// ── 이용 서약·개인정보 동의 (QR 첫 이용 때 한 번) ──────────────────
function ConsentForm({ cafeName, who, onAgree, onBack, busy, error }) {
    const [pledge, setPledge] = useState(false);
    const [privacy, setPrivacy] = useState(false);
    return (
        <Card>
            <div className="flex items-center gap-2"><FileCheck2 className="w-6 h-6 text-ios-indigo" /><h1 className="text-xl font-black">이용 서약·개인정보 동의</h1></div>
            <p className="text-sm font-bold text-ios-gray leading-relaxed">
                {who?.name ? <><b className="text-[#1C1C1E]">{who.name}</b> 학생, </> : ''}처음 이용하므로 아래 내용을 읽고 동의해 주세요. 한 번만 동의하면 됩니다.
            </p>
            <p className="text-[11px] font-bold text-ios-gray leading-relaxed">{PLEDGE_INTRO}</p>
            <PledgeTerms placeName={cafeName} className="max-h-64" />
            <label className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl cursor-pointer">
                <input type="checkbox" checked={pledge} onChange={(e) => setPledge(e.target.checked)} className="mt-0.5 w-5 h-5" />
                <span className="text-sm font-black text-[#1C1C1E]">{PLEDGE_CHECK_LABEL}</span>
            </label>
            <label className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl cursor-pointer">
                <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} className="mt-0.5 w-5 h-5" />
                <span className="text-sm font-black text-[#1C1C1E]">{PRIVACY_CHECK_LABEL}</span>
            </label>
            {error && (
                <div role="alert" className="flex items-start gap-2 bg-red-50 border-2 border-red-500 rounded-xl p-3">
                    <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                    <p className="text-sm font-black text-red-700">{error}</p>
                </div>
            )}
            <BigButton onClick={onAgree} disabled={!pledge || !privacy || busy} variant="brand" icon={CheckCircle2}>{busy ? '처리 중...' : '동의하고 계속'}</BigButton>
            <BigButton onClick={onBack} disabled={busy} variant="light">이전으로</BigButton>
        </Card>
    );
}

// ── 메인 ─────────────────────────────────────────────────────────
export default function ScanLanding({ token }) {
    const inApp = detectInAppBrowser();
    const [cafeName, setCafeName] = useState(getCachedBranding().cafeName);
    const [info, setInfo] = useState(null);          // scan_qr / identify_student 응답
    const [phase, setPhase] = useState('loading');   // loading / error / identify / check_in / check_out / not_open / done_in / done_out / expired
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [identifyError, setIdentifyError] = useState('');   // 본인 확인 실패 (입력 칸 아래 빨간 경고)
    const [consentFor, setConsentFor] = useState(null);       // 동의 화면: 방금 입력한 본인 확인 정보
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState(null);
    const [seat, setSeat] = useState(null);
    const [passDeadline, setPassDeadline] = useState(null);
    const [now, setNow] = useState(Date.now());
    const once = useRef(false);
    const deviceId = useRef(null);

    const applyState = useCallback((data) => {
        setInfo(data);
        setPhase(data.mode);
        if (data.pass_expires_at && data.server_time) {
            setPassDeadline(Date.now() + (Date.parse(data.pass_expires_at) - Date.parse(data.server_time)));
        }
    }, []);

    useEffect(() => {
        if (inApp || once.current) return;    // 개발 모드 이중 실행 방지 (QR 은 1회용)
        once.current = true;
        loadBranding().then((b) => setCafeName(b.cafeName)).catch(() => {});
        deviceId.current = getDeviceId();
        // 주소창에서 토큰 제거 (새로고침·공유로 재사용 방지)
        window.history.replaceState(null, '', window.location.pathname);
        supabase.rpc('scan_qr', { p_token: token, p_device_id: deviceId.current }).then(({ data, error: e }) => {
            if (e) { setError(e.message); setPhase('error'); return; }
            applyState(data);
        });
    }, [token, inApp, applyState]);

    // 3분 제한 표시
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    const active = ['identify', 'consent', 'check_in', 'check_out'].includes(phase);
    const passLeft = active && passDeadline ? Math.max(0, Math.round((passDeadline - now) / 1000)) : null;
    useEffect(() => {
        if (active && passLeft === 0) setPhase('expired');
    }, [active, passLeft]);

    useEffect(() => {
        if (!notice) return undefined;
        const id = setTimeout(() => setNotice(''), 5000);   // 경고는 5초간 표시
        return () => clearTimeout(id);
    }, [notice]);

    const call = async (fn, params) => {
        setBusy(true);
        const { data, error: e } = await supabase.rpc(fn, { p_pass_id: info.pass_id, p_device_id: deviceId.current, ...params });
        setBusy(false);
        return { data, e };
    };

    const identify = async ({ name, code, phone }, consent = false) => {
        setIdentifyError('');
        const { data, e } = await call('identify_student', { p_name: name, p_student_code: code, p_phone: phone, p_consent: consent });
        if (e) {
            if (/시간이 초과|이미 처리|유효하지 않은/.test(e.message)) { setError(e.message); setPhase('error'); return; }
            setIdentifyError(e.message);
            try { navigator.vibrate?.(200); } catch { /* 진동 미지원 */ }
            return;
        }
        // QR 첫 이용 → 이용 서약·개인정보 동의 화면 (동의하면 같은 정보로 다시 확인)
        if (data?.need_consent) {
            setConsentFor({ name, code, phone, studentName: data.name });
            setPhase('consent');
            return;
        }
        setConsentFor(null);
        applyState(data);
    };

    const checkIn = async () => {
        if (!seat) return;
        const { data, e } = await call('check_in', { p_seat_id: seat.id });
        if (e) {
            setNotice(e.message);
            if (/시간이 초과|이미 처리|유효하지 않은/.test(e.message)) { setError(e.message); setPhase('error'); }
            setSeat(null);
            return;
        }
        setResult(data);
        setPhase('done_in');
    };

    const checkOut = async () => {
        const { data, e } = await call('check_out', {});
        if (e) { setError(e.message); setPhase('error'); return; }
        setResult(data);
        setPhase('done_out');
    };

    if (inApp) return <InAppGuide kind={inApp} />;

    const student = info?.student;
    const grade = student?.grade || (/^[1-3]\d{4}$/.test(student?.student_code || '') ? Number(student.student_code[0]) : null);
    const header = <Header cafeName={cafeName} zoneName={info?.zone?.name} student={student} passLeft={passLeft} />;
    const toast = notice && (
        <div role="alert" className="animate-shake fixed left-4 right-4 top-20 z-50 bg-red-600 text-white text-sm font-black rounded-2xl px-4 py-3 shadow-xl shadow-red-600/30 flex items-start gap-2">
            <AlertTriangle className="w-5 h-5 shrink-0" /><span>{notice}</span>
        </div>
    );
    const staleBanner = info?.stale_closed > 0 && (
        <div className="mx-4 mt-4 bg-ios-rose/10 text-ios-rose text-xs font-bold rounded-xl p-3">
            지난번 퇴실 QR을 찍지 않아 그 기록은 <b>퇴실 누락(무효)</b>으로 처리되었습니다.
        </div>
    );

    if (phase === 'loading') {
        return <Shell><div className="flex-1 flex items-center justify-center text-base font-bold text-ios-gray">QR 확인 중...</div></Shell>;
    }

    if (phase === 'error' || phase === 'expired') {
        return (
            <Shell header={info ? header : null}>
                <Card>
                    <AlertTriangle className="w-12 h-12 text-ios-rose mx-auto" />
                    <h1 className="text-xl font-black text-center">{phase === 'expired' ? '시간이 초과되었습니다' : '처리할 수 없습니다'}</h1>
                    <p className="text-sm font-bold text-[#1C1C1E] text-center leading-relaxed">
                        {phase === 'expired' ? '스캔 후 3분이 지났습니다.' : error}
                    </p>
                    <p className="text-sm font-bold text-ios-gray text-center">태블릿 화면의 QR을 다시 찍어 주세요.</p>
                </Card>
            </Shell>
        );
    }

    if (phase === 'identify') {
        return <Shell header={header}>{toast}<IdentifyForm initial={consentFor} onSubmit={identify} busy={busy} error={identifyError} onEdit={() => setIdentifyError('')} /></Shell>;
    }

    if (phase === 'consent' && consentFor) {
        return (
            <Shell header={header}>
                <ConsentForm
                    cafeName={cafeName}
                    who={{ name: consentFor.studentName || consentFor.name }}
                    busy={busy}
                    error={identifyError}
                    onAgree={() => identify(consentFor, true)}
                    onBack={() => { setIdentifyError(''); setPhase('identify'); }}
                />
            </Shell>
        );
    }

    // 퇴실 누락 스트라이크 (3회 아웃)
    const strike = info?.strike;
    const mdText = (d) => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : '');
    const strikeWarn = strike && strike.strikes > 0 && !strike.banned && (
        <div className="mx-4 mt-3 bg-red-50 border-2 border-red-300 rounded-xl p-3 flex gap-2">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
            <p className="text-xs font-black text-red-700 leading-relaxed">
                퇴실 누락 스트라이크 {strike.strikes}/{strike.limit}회 ({(strike.dates || []).map(mdText).join(', ')})<br />
                {strike.strikes >= strike.limit
                    ? `${mdText(strike.banned_from)}부터 이번 운영 기간 동안 이용이 제한됩니다.`
                    : `${strike.limit}회가 되면 다음 날부터 이번 운영 기간 동안 이용이 제한됩니다. 나갈 때 꼭 퇴실 QR을 찍으세요.`}
            </p>
        </div>
    );

    if (phase === 'banned') {
        return (
            <Shell header={header}>
                <Card>
                    <AlertTriangle className="w-14 h-14 text-red-600 mx-auto" />
                    <h1 className="text-xl font-black text-center text-red-700">이용이 제한되었습니다</h1>
                    <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-4 space-y-1.5 text-sm font-bold text-red-800">
                        <p>이번 운영 기간({strike?.period_name})에 퇴실 QR을 찍지 않은 날이 {strike?.strikes}번 있었습니다.</p>
                        <p className="text-xs">{(strike?.dates || []).map(mdText).join(', ')}</p>
                        <p>{mdText(strike?.banned_until)}까지 입실할 수 없습니다.</p>
                    </div>
                    <p className="text-xs font-bold text-ios-gray text-center leading-relaxed">
                        잘못된 기록이거나 사정이 있었다면 담당 선생님께 말씀드리세요.<br />관리자 선생님이 확인 후 해제할 수 있습니다.
                    </p>
                </Card>
            </Shell>
        );
    }

    if (phase === 'not_open') {
        const windows = info?.windows || [];
        return (
            <Shell header={header}>
                {staleBanner}
                <Card>
                    <Clock className="w-12 h-12 text-ios-gray mx-auto" />
                    <h1 className="text-xl font-black text-center">지금은 입실 시간이 아닙니다</h1>
                    {windows.length === 0 ? (
                        <p className="text-sm font-bold text-ios-gray text-center">오늘은 운영하지 않습니다.</p>
                    ) : (
                        <div className="space-y-2">
                            <p className="text-xs font-black text-ios-gray">오늘 입실 가능 시간</p>
                            {windows.map((w) => (
                                <div key={w.name + w.group_start} className="flex justify-between bg-gray-50 rounded-xl px-4 py-3 text-sm font-bold">
                                    <span>{w.name}</span>
                                    <span>{hm(w.entry_open)} ~ {hm(w.group_end)}{w.has_extension ? ' ★' : ''}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </Card>
            </Shell>
        );
    }

    if (phase === 'check_out') {
        const v = info.open_visit;
        // 조퇴 여부는 서버가 원래 묶음 시간(특별 세션 연장 제외)으로 판단
        const early = typeof v?.early_leave === 'boolean'
            ? v.early_leave
            : !!(v?.deadline && now < Date.parse(v.deadline) - 10 * 60 * 1000);
        return (
            <Shell header={header}>
                {toast}
                <Card>
                    <LogOut className="w-12 h-12 text-ios-indigo mx-auto" />
                    <h1 className="text-xl font-black text-center">퇴실하시겠어요?</h1>
                    <div className="bg-gray-50 rounded-2xl p-4 space-y-2 text-sm font-bold">
                        <div className="flex justify-between"><span className="text-ios-gray">좌석</span><span>{v?.seat_label || '-'}</span></div>
                        <div className="flex justify-between"><span className="text-ios-gray">입실 시각</span><span>{hm(v?.check_in_at)}</span></div>
                        <div className="flex justify-between"><span className="text-ios-gray">퇴실 마감</span><span>{hm(v?.deadline)}</span></div>
                    </div>
                    {early && (
                        <p className="text-xs font-bold text-ios-amber bg-ios-amber/10 rounded-xl p-3">
                            아직 세션이 끝나기 전입니다. 지금 퇴실하면 <b>조퇴</b>로 기록됩니다. 잠깐 나갔다 올 때도 퇴실 후 다시 입실 QR을 찍으면 됩니다.
                        </p>
                    )}
                    <BigButton onClick={checkOut} disabled={busy} icon={LogOut}>{busy ? '처리 중...' : '퇴실하기'}</BigButton>
                </Card>
            </Shell>
        );
    }

    if (phase === 'check_in') {
        return (
            <Shell header={header}>
                {toast}
                {staleBanner}
                {strikeWarn}
                <div className="px-4 pt-3 shrink-0">
                    <h1 className="text-lg font-black flex items-center gap-2"><Armchair className="w-5 h-5 text-ios-indigo" /> 앉을 좌석을 고르세요</h1>
                </div>
                <SeatPickerMobile zoneId={info.zone.id} grade={grade} selectedId={seat?.id} onSelect={setSeat} onNotice={setNotice} />
                <div className="bg-white border-t border-gray-100 p-4 shrink-0 space-y-2">
                    <p className="text-sm font-bold text-center text-ios-gray">
                        {seat ? <>선택한 좌석: <b className="text-[#1C1C1E] text-base">{seatLabel(seat)}</b></> : '지도에서 빈자리를 눌러 주세요'}
                    </p>
                    <BigButton onClick={checkIn} disabled={!seat || busy} variant="brand" icon={CheckCircle2}>{busy ? '처리 중...' : '이 좌석으로 입실'}</BigButton>
                </div>
            </Shell>
        );
    }

    if (phase === 'done_in') {
        return (
            <Shell header={<Header cafeName={cafeName} zoneName={info?.zone?.name} student={student} passLeft={null} />}>
                <Card>
                    <CheckCircle2 className="w-16 h-16 text-ios-emerald mx-auto" />
                    <h1 className="text-2xl font-black text-center">입실 완료</h1>
                    <div className="bg-gray-50 rounded-2xl p-4 space-y-2 text-sm font-bold">
                        <div className="flex justify-between"><span className="text-ios-gray">좌석</span><span className="text-base">{result.seat_label}</span></div>
                        <div className="flex justify-between"><span className="text-ios-gray">입실 시각</span><span>{hm(result.check_in_at)}{result.is_late && <span className="ml-2 text-ios-rose">지각</span>}</span></div>
                        <div className="flex justify-between"><span className="text-ios-gray">{result.group_name}</span><span>{hm(result.core_start || result.group_start)} ~ {hm(result.core_end || result.group_end)}</span></div>
                        {result.has_extension && (
                            <div className="flex justify-between text-amber-700"><span>★ 특별 세션 포함</span><span>{hm(result.group_start)} ~ {hm(result.group_end)}</span></div>
                        )}
                    </div>
                    <p className="text-sm font-black text-ios-rose text-center bg-ios-rose/5 rounded-xl p-3">
                        나갈 때 꼭 태블릿 QR을 다시 찍어 퇴실하세요.<br />{hm(result.exit_close)}까지 퇴실하지 않으면 오늘 기록이 무효가 되고,
                        퇴실 누락 스트라이크가 1회 쌓입니다{strike ? ` (지금 ${strike.strikes}/${strike.limit}회)` : ''}.
                    </p>
                    <p className="text-xs font-bold text-ios-gray text-center">이 화면은 닫아도 됩니다.</p>
                </Card>
            </Shell>
        );
    }

    if (phase === 'done_out') {
        return (
            <Shell header={<Header cafeName={cafeName} zoneName={info?.zone?.name} student={student} passLeft={null} />}>
                <Card>
                    {result.stale ? (
                        <>
                            <AlertTriangle className="w-16 h-16 text-ios-rose mx-auto" />
                            <h1 className="text-xl font-black text-center">퇴실 시간이 지났습니다</h1>
                            <p className="text-sm font-bold text-center leading-relaxed">{result.message}</p>
                        </>
                    ) : (
                        <>
                            <CheckCircle2 className="w-16 h-16 text-ios-emerald mx-auto" />
                            <h1 className="text-2xl font-black text-center">퇴실 완료</h1>
                            <div className="bg-gray-50 rounded-2xl p-4 space-y-2 text-sm font-bold">
                                <div className="flex justify-between"><span className="text-ios-gray">입실</span><span>{hm(result.check_in_at)}</span></div>
                                <div className="flex justify-between"><span className="text-ios-gray">퇴실</span><span>{hm(result.check_out_at)}</span></div>
                                <div className="flex justify-between"><span className="text-ios-gray">머문 시간</span><span>{result.stay_minutes}분</span></div>
                            </div>
                            <p className="text-xs font-bold text-ios-gray text-center">수고했어요! 이 화면은 닫아도 됩니다.</p>
                        </>
                    )}
                </Card>
            </Shell>
        );
    }

    return null;
}
