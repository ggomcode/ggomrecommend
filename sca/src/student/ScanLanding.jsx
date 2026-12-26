import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Clock, LogOut, Armchair, UserCheck, Timer, ExternalLink, Copy, FileCheck2, MessageCircle, PenLine, Send, GraduationCap, CalendarDays } from 'lucide-react';
import { SignatureBox, ParentSignChoice, ParentLinkModal } from '../components/common/ParentConsentParts';
import { uploadSignature, mdKo, nextDay } from '../lib/parentConsent';
import PledgeTerms, { PLEDGE_INTRO, PLEDGE_CHECK_LABEL, PRIVACY_CHECK_LABEL } from '../components/common/PledgeTerms';
import { supabase } from '../lib/supabase';
import { getCachedBranding, loadBranding } from '../lib/branding';
import { getDeviceId } from './deviceId';
import { useTeacherGroup, isTeacherCode, cleanCodeInput, codeValid } from '../lib/teacherGroup';
import SeatPickerMobile, { seatLabel } from './SeatPickerMobile';

// ────────────────────────────────────────────────────────────────
// 학생이 키오스크 QR 을 찍으면 열리는 화면 (주소: /<repo>/sca/?t=토큰)
//   QR 확인 → (처음 쓰는 휴대폰이면) 본인 확인 → 좌석 선택·입실  또는  퇴실
//   QR 첫 이용: 본인 확인 → 오픈채팅방 안내 → 이용 서약·개인정보 동의 → 학생 서명 → 학부모 서명(또는 서명 링크)
//   스캔 후 3분(QR 첫 이용은 5분) 안에 끝내야 하며, 모든 시각은 서버 시각으로 기록됩니다.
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
                    <b className="text-ios-ink">휴대폰 기본 카메라 앱</b>으로 QR을 찍는 것이 가장 좋습니다.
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
        <div className="h-dvh bg-ios-gray-6 flex flex-col overflow-hidden">
            {header}
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">{children}</div>
        </div>
    );
}
function Card({ children }) {
    return <div className="m-4 bg-white rounded-3xl shadow-sm p-6 space-y-4">{children}</div>;
}
function BigButton({ children, onClick, disabled, icon: Icon, variant = 'dark', type = 'button' }) {
    const cls = variant === 'dark' ? 'bg-ios-ink text-white' : variant === 'danger' ? 'bg-ios-rose text-white' : variant === 'brand' ? 'bg-ios-amber text-white' : 'bg-gray-100 text-ios-ink';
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
                <p className="text-lg font-black text-ios-ink leading-none">{cafeName}</p>
                <p className="text-10 font-black text-ios-amber tracking-em-25 pl-em-25 mt-1.5 leading-none whitespace-nowrap">
                    STUDY CAFE{zoneName && zoneName !== cafeName ? ` · ${zoneName}` : ''}
                </p>
            </div>
            <div className="text-right">
                {student && <p className="text-sm font-black text-ios-ink">{student.name} <span className="text-ios-gray font-bold">{student.student_code}</span></p>}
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
    const teacherOn = useTeacherGroup();          // 교사 그룹: 학번 t + 내선번호, 전화번호 내선형 허용
    const teacher = teacherOn && isTeacherCode(code);
    const phoneDigits = phone.replace(/\D/g, '');
    const minPhone = teacher ? 9 : 10;
    const ok = name.trim() && codeValid(code, teacherOn) && phoneDigits.length >= minPhone;
    const bad = identifyErrorFields(error);
    const edit = (setter) => (e) => { setter(e); if (error) onEdit?.(); };
    const codeShort = !teacher && code.length > 0 && code.length < 5;
    const phoneShort = phoneDigits.length > 0 && phoneDigits.length < minPhone;
    return (
        <form onSubmit={(e) => { e.preventDefault(); if (ok) onSubmit({ name, code, phone }); }}>
            <Card>
                <div className="flex items-center gap-2"><UserCheck className="w-6 h-6 text-ios-indigo" /><h1 className="text-xl font-black">본인 확인</h1></div>
                <p className="text-sm font-bold text-ios-gray leading-relaxed">
                    이 휴대폰을 처음 사용합니다. 한 번만 입력하면 다음부터는 QR만 찍으면 됩니다.
                </p>
                <input value={name} onChange={edit((e) => setName(e.target.value))} placeholder="이름" autoComplete="name"
                    aria-invalid={bad.person} className={fieldClass(bad.person)} />
                <input value={code} onChange={edit((e) => setCode(cleanCodeInput(e.target.value, teacherOn)))} placeholder="학번 5자리 (예: 30215)" inputMode={teacherOn ? 'text' : 'numeric'}
                    aria-invalid={bad.person || codeShort} className={fieldClass(bad.person || codeShort)} />
                {codeShort && <FieldHint>학번은 5자리입니다. (예: 3학년 2반 15번 → 30215)</FieldHint>}
                <input value={phone} onChange={edit((e) => setPhone(e.target.value))} placeholder={teacher ? '휴대폰 번호' : '학생 본인 휴대폰 번호'} inputMode="tel" autoComplete="tel"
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
                <div className="bg-ios-amber/10 rounded-xl p-3 text-xs font-bold text-ios-ink leading-relaxed">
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
                {who?.name ? <><b className="text-ios-ink">{who.name}</b> 학생, </> : ''}처음 이용하므로 아래 내용을 읽고 동의해 주세요. 한 번만 동의하면 됩니다.
            </p>
            <p className="text-11 font-bold text-ios-gray leading-relaxed">{PLEDGE_INTRO}</p>
            <PledgeTerms placeName={cafeName} className="max-h-64" />
            <label className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl cursor-pointer">
                <input type="checkbox" checked={pledge} onChange={(e) => setPledge(e.target.checked)} className="mt-0.5 w-5 h-5" />
                <span className="text-sm font-black text-ios-ink">{PLEDGE_CHECK_LABEL}</span>
            </label>
            <label className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl cursor-pointer">
                <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} className="mt-0.5 w-5 h-5" />
                <span className="text-sm font-black text-ios-ink">{PRIVACY_CHECK_LABEL}</span>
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

// ── 카카오톡 오픈채팅방 안내 (QR 첫 이용, 동의 화면 앞) ─────────────────
function OpenChatStep({ config, onNext, onBack }) {
    const [joined, setJoined] = useState(false);
    const [opened, setOpened] = useState(false);
    return (
        <Card>
            <div className="flex items-center gap-2"><MessageCircle className="w-6 h-6 text-ios-indigo" /><h1 className="text-xl font-black">오픈채팅방에 들어가세요</h1></div>
            <p className="text-sm font-bold text-ios-gray leading-relaxed">
                스터디카페 공지와 안내는 <b className="text-ios-ink">카카오톡 오픈채팅방</b>으로 합니다. 처음 이용하는 학생은 꼭 들어가야 합니다.
            </p>
            <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-3 text-sm font-black text-red-700 leading-relaxed">
                반드시 아래 [오픈채팅방 열기] 버튼(링크)으로 들어가세요.<br />
                <span className="text-xs font-bold">검색해서 들어가거나 다른 방에 들어가면 안 됩니다.</span>
            </div>
            <a href={config.url} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}
                className="w-full py-4 rounded-2xl font-black text-base flex items-center justify-center gap-2 bg-[#FEE500] text-[#191919]">
                <MessageCircle className="w-5 h-5" /> 오픈채팅방 열기
            </a>
            {config.qr_url && (
                <div className="flex flex-col items-center gap-1.5">
                    <img src={config.qr_url} alt="오픈채팅방 QR" className="w-36 h-36 object-contain rounded-xl border border-gray-200" />
                    <p className="text-11 font-bold text-ios-gray">다른 휴대폰으로 들어갈 때는 이 QR을 찍으세요.</p>
                </div>
            )}
            <p className="text-xs font-bold text-ios-gray leading-relaxed">
                오픈채팅방에 들어간 뒤 <b className="text-ios-ink">이 화면으로 돌아와</b> 아래를 체크하세요. 시간 안에 끝내지 못하면 QR을 다시 찍으면 됩니다.
            </p>
            <label className={`flex items-start gap-3 p-3 rounded-xl cursor-pointer ${joined ? 'bg-ios-amber/10' : 'bg-gray-50'}`}>
                <input type="checkbox" checked={joined} onChange={(e) => setJoined(e.target.checked)} className="mt-0.5 w-5 h-5" />
                <span className="text-sm font-black text-ios-ink">위 링크를 눌러 오픈채팅방에 들어갔습니다. (필수)</span>
            </label>
            {!opened && joined && (
                <p className="text-xs font-bold text-ios-amber">아직 [오픈채팅방 열기]를 누르지 않았다면 먼저 눌러 들어가세요.</p>
            )}
            <BigButton onClick={onNext} disabled={!joined} variant="brand" icon={CheckCircle2}>다음</BigButton>
            <BigButton onClick={onBack} variant="light">이전으로</BigButton>
        </Card>
    );
}

// ── 서명 (학생 서명 + 학부모 서명 또는 서명 링크) ─────────────────────
function SignStep({ who, onSubmit, onBack, busy, error, teacher = false }) {
    const studentPad = useRef(null);
    const parentPad = useRef(null);
    const [mode, setMode] = useState('');
    const [localError, setLocalError] = useState('');
    const submit = () => {
        setLocalError('');
        if (!studentPad.current || studentPad.current.isEmpty()) { setLocalError('학생 서명을 해 주세요.'); return; }
        // 교사 이용자는 학부모 서명 없음
        if (!teacher && !mode) { setLocalError('학부모 서명 방법을 골라 주세요.'); return; }
        if (!teacher && mode === 'now' && (!parentPad.current || parentPad.current.isEmpty())) { setLocalError('학부모님 서명을 받아 주세요.'); return; }
        onSubmit({
            studentCanvas: studentPad.current.getCanvas(),
            parentCanvas: !teacher && mode === 'now' ? parentPad.current.getCanvas() : null,
        });
    };
    const msg = localError || error;
    return (
        <Card>
            <div className="flex items-center gap-2"><PenLine className="w-6 h-6 text-ios-indigo" /><h1 className="text-xl font-black">서약서 서명</h1></div>
            <p className="text-sm font-bold text-ios-gray leading-relaxed">
                {teacher
                    ? <>{who?.name ? <><b className="text-ios-ink">{who.name}</b> 선생님, </> : ''}아래에 서명해 주세요.</>
                    : <>{who?.name ? <><b className="text-ios-ink">{who.name}</b> 학생, </> : ''}먼저 학생이 서명하고, 이어서 학부모님 서명을 받습니다.</>}
            </p>
            <SignatureBox label={teacher ? '서명' : '① 학생 서명'} padRef={studentPad} />
            {!teacher && (
                <div className="border-t border-gray-100 pt-4">
                    <ParentSignChoice mode={mode} onMode={setMode} padRef={parentPad} />
                </div>
            )}
            {msg && (
                <div role="alert" className="flex items-start gap-2 bg-red-50 border-2 border-red-500 rounded-xl p-3">
                    <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                    <p className="text-sm font-black text-red-700">{msg}</p>
                </div>
            )}
            <BigButton onClick={submit} disabled={busy} variant="brand" icon={CheckCircle2}>{busy ? '저장 중...' : '서명 완료'}</BigButton>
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
    const [openChat, setOpenChat] = useState(null);           // 오픈채팅방 안내 설정 { url, qr_url }
    const [linkModal, setLinkModal] = useState(null);         // 학부모 서명 링크 안내 { link, kind }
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
    const active = ['identify', 'openchat', 'consent', 'sign', 'check_in', 'check_out'].includes(phase);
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

    const identify = async ({ name, code, phone }, consent = false, sigs = null) => {
        setIdentifyError('');
        const { data, e } = await call('identify_student', {
            p_name: name, p_student_code: code, p_phone: phone, p_consent: consent,
            p_student_sig: sigs?.student || null, p_parent_sig: sigs?.parent || null,
        });
        if (e) {
            if (/시간이 초과|이미 처리|유효하지 않은/.test(e.message)) { setError(e.message); setPhase('error'); return; }
            setIdentifyError(e.message);
            try { navigator.vibrate?.(200); } catch { /* 진동 미지원 */ }
            return;
        }
        // QR 첫 이용 → (오픈채팅방 안내) → 이용 서약·개인정보 동의 → 서명 (진행 시간은 서버가 5분으로 늘림)
        if (data?.need_consent) {
            if (data.pass_expires_at && data.server_time) {
                setPassDeadline(Date.now() + (Date.parse(data.pass_expires_at) - Date.parse(data.server_time)));
            }
            setConsentFor({ name, code, phone, studentName: data.name, studentCode: data.student_code, teacher: !!data.teacher });
            const { data: cfg } = await supabase.from('configs').select('value').eq('key', 'kakao_openchat').maybeSingle();
            const oc = cfg?.value && String(cfg.value.url || '').trim() ? cfg.value : null;
            setOpenChat(oc);
            setPhase(oc ? 'openchat' : 'consent');
            return;
        }
        setConsentFor(null);
        applyState(data);
        // 학부모 서명을 못 받았으면 학부모님께 보낼 링크 안내 (오늘은 이용 가능, 내일부터 막힘)
        if (data?.parent_link) setLinkModal({ link: data.parent_link, kind: 'first' });
    };

    // 서명 저장: 서명 그림을 올린 뒤 같은 정보로 다시 확인 (서약 저장)
    const submitSignatures = async ({ studentCanvas, parentCanvas }) => {
        if (!consentFor) return;
        setIdentifyError('');
        setBusy(true);
        let sigs;
        try {
            const code = consentFor.studentCode || consentFor.code;
            const student = await uploadSignature(studentCanvas, 'sca-student-signatures', code);
            const parent = parentCanvas ? await uploadSignature(parentCanvas, 'sca-parent-signatures', code) : null;
            sigs = { student, parent };
        } catch (err) {
            setBusy(false);
            setIdentifyError('서명을 저장하지 못했습니다. 다시 시도해 주세요. (' + (err.message || '') + ')');
            return;
        }
        setBusy(false);
        await identify(consentFor, true, sigs);
    };

    // 학부모 서명 링크 다시 받기 (이 휴대폰이 등록된 학생)
    const resendParentLink = async () => {
        setBusy(true);
        const { data, error: e } = await supabase.rpc('parent_sign_link', { p_device_id: deviceId.current });
        setBusy(false);
        if (e) { setNotice(e.message); return; }
        setLinkModal({ link: data, kind: 'resend' });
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
    const linkModalEl = linkModal && (
        <ParentLinkModal link={linkModal.link} kind={linkModal.kind} schoolName={getCachedBranding().schoolName} cafeName={cafeName}
            onClose={() => setLinkModal(null)} />
    );
    // 학부모 동의 대기 안내 (오늘만 이용 가능 / 임시 이용 허용 중)
    const pc = info?.parent_consent;
    const parentBanner = pc && !pc.done && (pc.grace_today || pc.temp_active) && (
        <div className="mx-4 mt-3 bg-amber-50 border-2 border-amber-400 rounded-xl p-3 space-y-2">
            <p className="text-xs font-black text-amber-900 leading-relaxed">
                {pc.grace_today
                    ? <>오늘({mdKo(pc.grace_date)})은 이용할 수 있습니다. <span className="text-red-700">내일({mdKo(nextDay(String(pc.grace_date).slice(0, 10)))})부터는 학부모님 서명이 도착해야 이용할 수 있습니다.</span></>
                    : <>학부모 서명 대기 중 · 선생님이 <b>{mdKo(pc.temp_until)}까지</b> 임시 이용을 허용했습니다.</>}
            </p>
            <button onClick={resendParentLink} disabled={busy} className="w-full py-2.5 rounded-xl bg-[#FEE500] text-[#191919] text-xs font-black flex items-center justify-center gap-1.5">
                <Send className="w-4 h-4" /> 학부모님께 서명 링크 보내기
            </button>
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
                    <p className="text-sm font-bold text-ios-ink text-center leading-relaxed">
                        {phase === 'expired' ? '스캔 후 정해진 시간(3분, 처음 이용은 5분)이 지났습니다.' : error}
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
                    onAgree={() => { setIdentifyError(''); setPhase('sign'); }}
                    onBack={() => { setIdentifyError(''); setPhase(openChat ? 'openchat' : 'identify'); }}
                />
            </Shell>
        );
    }

    if (phase === 'openchat' && consentFor && openChat) {
        return (
            <Shell header={header}>
                <OpenChatStep config={openChat} onNext={() => setPhase('consent')} onBack={() => setPhase('identify')} />
            </Shell>
        );
    }

    if (phase === 'sign' && consentFor) {
        return (
            <Shell header={header}>
                <SignStep teacher={!!consentFor.teacher} who={{ name: consentFor.studentName || consentFor.name }} busy={busy} error={identifyError}
                    onSubmit={submitSignatures} onBack={() => { setIdentifyError(''); setPhase('consent'); }} />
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

    if (phase === 'no_term') {
        const nt = info?.term?.next;
        return (
            <Shell header={header}>
                <Card>
                    <CalendarDays className="w-14 h-14 text-ios-gray mx-auto" />
                    <h1 className="text-xl font-black text-center">지금은 이용 기간이 아닙니다</h1>
                    <p className="text-sm font-bold text-ios-gray text-center leading-relaxed">
                        {nt
                            ? <>다음 이용 기간: <b className="text-ios-ink">{nt.name}</b><br />{mdKo(nt.start_date)} ~ {mdKo(nt.end_date)}</>
                            : '다음 이용 기간이 정해지면 다시 이용할 수 있습니다.'}
                    </p>
                    <p className="text-xs font-bold text-ios-gray text-center">새 이용 기간에는 처음 이용할 때처럼 서약·서명을 다시 합니다.</p>
                </Card>
            </Shell>
        );
    }

    if (phase === 'graduate') {
        return (
            <Shell header={header}>
                <Card>
                    <GraduationCap className="w-14 h-14 text-ios-gray mx-auto" />
                    <h1 className="text-xl font-black text-center">졸업생은 이용할 수 없습니다</h1>
                    <p className="text-sm font-bold text-ios-gray text-center leading-relaxed">스터디카페는 재학생만 이용할 수 있습니다.<br />잘못된 안내라면 담당 선생님께 말씀해 주세요.</p>
                </Card>
            </Shell>
        );
    }

    if (phase === 'parent_blocked') {
        return (
            <Shell header={header}>
                {toast}
                <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4">
                    <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 space-y-4">
                        <AlertTriangle className="w-14 h-14 text-red-600 mx-auto" />
                        <h1 className="text-xl font-black text-center text-red-700">학부모 서명이 없어 이용할 수 없습니다</h1>
                        <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-4 space-y-1.5 text-sm font-bold text-red-800 leading-relaxed">
                            <p>학부모님 서명이 아직 도착하지 않았습니다.</p>
                            <p>학생 서명한 날({mdKo(pc?.grace_date)})까지만 학부모 서명 없이 이용할 수 있습니다.</p>
                            <p><b>학부모님이 서명하시면 바로 이용할 수 있습니다.</b></p>
                        </div>
                        <BigButton onClick={resendParentLink} disabled={busy} icon={Send}>{busy ? '준비 중...' : '학부모님께 서명 링크 다시 보내기'}</BigButton>
                        <p className="text-xs font-bold text-ios-gray text-center leading-relaxed">
                            학부모님이 카카오톡이 없거나 서명하기 어려우면<br />담당 선생님께 <b className="text-ios-ink">종이 동의서</b>를 요청하세요.
                        </p>
                    </div>
                </div>
                {linkModalEl}
            </Shell>
        );
    }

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
                {linkModalEl}
                {staleBanner}
                {parentBanner}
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
                    {v?.before_start ? (
                        <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
                            아직 세션 시작 전입니다{v?.group_start ? ` (${hm(v.group_start)} 시작)` : ''}. 지금 퇴실하고 <b>다시 입실하지 않으면 오늘 출석으로 인정되지 않습니다.</b> 잠깐 나갔다 올 때는 돌아와서 입실 QR을 다시 찍으세요.
                        </p>
                    ) : early && (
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
                {linkModalEl}
                {staleBanner}
                {strikeWarn}
                {parentBanner}
                <div className="px-4 pt-3 shrink-0">
                    <h1 className="text-lg font-black flex items-center gap-2"><Armchair className="w-5 h-5 text-ios-indigo" /> 앉을 좌석을 고르세요</h1>
                </div>
                <SeatPickerMobile zoneId={info.zone.id} grade={grade} selectedId={seat?.id} onSelect={setSeat} onNotice={setNotice} />
                <div className="bg-white border-t border-gray-100 p-4 shrink-0 space-y-2">
                    <p className="text-sm font-bold text-center text-ios-gray">
                        {seat ? <>선택한 좌석: <b className="text-ios-ink text-base">{seatLabel(seat)}</b></> : '지도에서 빈자리를 눌러 주세요'}
                    </p>
                    <BigButton onClick={checkIn} disabled={!seat || busy} variant="brand" icon={CheckCircle2}>{busy ? '처리 중...' : '이 좌석으로 입실'}</BigButton>
                </div>
            </Shell>
        );
    }

    if (phase === 'done_in') {
        return (
            <Shell header={<Header cafeName={cafeName} zoneName={info?.zone?.name} student={student} passLeft={null} />}>
                {linkModalEl}
                {parentBanner}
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
