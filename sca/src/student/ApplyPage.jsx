import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, FileCheck2, PenLine, Send, CalendarDays } from 'lucide-react';
import PledgeTerms, { PLEDGE_INTRO, PLEDGE_CHECK_LABEL, PRIVACY_CHECK_LABEL } from '../components/common/PledgeTerms';
import { SignatureBox, ParentSignChoice, ParentLinkModal } from '../components/common/ParentConsentParts';
import { supabase } from '../lib/supabase';
import { getCachedBranding, loadBranding, DEFAULT_CAFE_NAME } from '../lib/branding';
import { uploadSignature, mdKo } from '../lib/parentConsent';
import { useTeacherGroup, isTeacherCode, cleanCodeInput, codeValid } from '../lib/teacherGroup';

// ────────────────────────────────────────────────────────────────
// 사전 신청 화면 (주소: /<repo>/sca/?apply=토큰, 운영 기간마다 공용 링크 1개)
//   집에서: 이름·학번·휴대폰(포털 대조) → 오픈채팅방 → 이용 서약·개인정보 동의 → 학생 서명 → 학부모 서명(함께 / 링크)
//   이용 기간이 시작되면 신청 내용이 학생 등록으로 옮겨지고, 스터디카페에서 처음 QR을 찍을 때 휴대폰 번호만 확인
//   학부모 서명이 없으면 이용 기간 첫 이용일 하루만 이용 가능
// ────────────────────────────────────────────────────────────────

const autoHyphen = (v) => {
    const d = v.replace(/[^0-9]/g, '').slice(0, 11);
    if (d.length === 10 && !d.startsWith('01')) return d.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');   // 내선형 0XX-XXX-XXXX
    return d.replace(/^(\d{0,3})(\d{0,4})(\d{0,4})$/g, '$1-$2-$3').replace(/(-{1,2})$/g, '');
};
const range = (a, b) => `${mdKo(a)} ~ ${mdKo(b)}`;

function Card({ children }) {
    return <div className="bg-white rounded-3xl p-5 shadow-sm space-y-4">{children}</div>;
}
function ErrorBox({ text }) {
    if (!text) return null;
    return (
        <div role="alert" className="flex items-start gap-2 bg-red-50 border-2 border-red-500 rounded-xl p-3">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
            <p className="text-sm font-black text-red-700">{text}</p>
        </div>
    );
}
function Btn({ children, onClick, disabled, kind = 'main', type = 'button' }) {
    const cls = kind === 'main' ? 'bg-ios-amber text-white' : kind === 'kakao' ? 'bg-[#FEE500] text-[#191919]' : 'bg-gray-100 text-ios-ink';
    return (
        <button type={type} onClick={onClick} disabled={disabled}
            className={`w-full py-4 rounded-2xl font-black text-base flex items-center justify-center gap-2 disabled:opacity-50 ${cls}`}>
            {children}
        </button>
    );
}

export default function ApplyPage({ token }) {
    const [brand, setBrand] = useState(getCachedBranding());
    const [info, setInfo] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [step, setStep] = useState('identify');   // identify → already | openchat → pledge → sign → done
    const [form, setForm] = useState({ name: '', code: '', phone: '' });
    const [who, setWho] = useState(null);           // apply_check 결과
    const [openChat, setOpenChat] = useState(null);
    const [joined, setJoined] = useState(false);
    const [agree, setAgree] = useState({ pledge: false, privacy: false });
    const [parentMode, setParentMode] = useState('');
    const [parentPhone, setParentPhone] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [result, setResult] = useState(null);     // apply_submit 결과
    const [linkModal, setLinkModal] = useState(null);
    const studentPad = useRef(null);
    const parentPad = useRef(null);

    useEffect(() => {
        loadBranding().then(setBrand).catch(() => {});
        supabase.rpc('apply_info', { p_token: token }).then(({ data, error: e }) => {
            if (e) { setLoadError(e.message); return; }
            setInfo(data);
        });
        supabase.from('configs').select('value').eq('key', 'kakao_openchat').maybeSingle().then(({ data }) => {
            const v = data?.value;
            if (v && String(v.url || '').trim()) setOpenChat(v);
        });
    }, [token]);

    const cafe = brand.cafeName || DEFAULT_CAFE_NAME;
    const teacherOn = useTeacherGroup();
    const teacherInput = teacherOn && isTeacherCode(form.code);
    const teacher = !!who?.teacher;   // 서버가 확인한 교사 이용자 → 학부모 서명 없음
    const ident = () => ({ p_token: token, p_name: form.name.normalize('NFC').trim(), p_code: form.code.trim(), p_phone: form.phone.replace(/\D/g, '') });

    const check = async (e) => {
        e.preventDefault();
        setError('');
        if (!form.name.trim() || !codeValid(form.code.trim(), teacherOn) || form.phone.replace(/\D/g, '').length < (teacherInput ? 9 : 10)) {
            setError('이름, 학번 5자리, 휴대폰 번호를 모두 입력하세요.');
            return;
        }
        setBusy(true);
        const { data, error: e2 } = await supabase.rpc('apply_check', ident());
        setBusy(false);
        if (e2) { setError(e2.message); return; }
        setWho(data);
        setStep(data.applied ? 'already' : (openChat ? 'openchat' : 'pledge'));
    };

    const resend = async () => {
        setError('');
        setBusy(true);
        const { data, error: e } = await supabase.rpc('apply_parent_link', ident());
        setBusy(false);
        if (e) { setError(e.message); return; }
        setLinkModal({ link: data, kind: 'resend' });
    };

    const submit = async () => {
        setError('');
        if (!studentPad.current || studentPad.current.isEmpty()) { setError('학생 서명을 해 주세요.'); return; }
        if (!teacher && !parentMode) { setError('학부모 서명 방법을 골라 주세요.'); return; }
        if (!teacher && parentMode === 'now') {
            if (parentPhone.replace(/\D/g, '').length < 10) { setError('학부모님 휴대폰 번호를 입력해 주세요.'); return; }
            if (!parentPad.current || parentPad.current.isEmpty()) { setError('학부모님 서명을 받아 주세요.'); return; }
        }
        setBusy(true);
        try {
            const code = who?.student_code || form.code.trim();
            const studentSig = await uploadSignature(studentPad.current.getCanvas(), 'sca-student-signatures', `apply_${code}`);
            const parentSig = !teacher && parentMode === 'now'
                ? await uploadSignature(parentPad.current.getCanvas(), 'sca-parent-signatures', `apply_${code}`)
                : null;
            const { data, error: e } = await supabase.rpc('apply_submit', {
                ...ident(), p_student_sig: studentSig, p_parent_sig: parentSig,
                p_parent_phone: !teacher && parentMode === 'now' ? parentPhone.replace(/\D/g, '') : null,
            });
            if (e) throw e;
            setResult(data);
            setStep('done');
            if (data.parent_link) setLinkModal({ link: data.parent_link, kind: 'first' });
        } catch (err) {
            setError(err.message || '저장하지 못했습니다. 다시 시도해 주세요.');
        } finally {
            setBusy(false);
        }
    };

    const header = (
        <div className="bg-white rounded-3xl p-5 shadow-sm">
            <p className="text-xs font-black text-ios-amber">사전 신청</p>
            <h1 className="text-lg font-black text-ios-ink leading-snug mt-1">
                {brand.schoolName && brand.schoolName !== '우리학교' ? `${brand.schoolName} ` : ''}{cafe} {info?.term_name || ''} 이용 신청
            </h1>
            {info && (
                <p className="text-xs font-bold text-ios-gray mt-2 flex items-center gap-1.5">
                    <CalendarDays className="w-4 h-4 text-ios-indigo" />
                    이용 기간 {range(info.start_date, info.end_date)} · 신청 {range(info.apply_start, info.apply_end)}
                </p>
            )}
        </div>
    );
    const shell = (children) => (
        <div className="min-h-dvh bg-ios-gray-6 py-4">
            <div className="max-w-md mx-auto px-3 space-y-3">
                {header}
                {children}
                {linkModal && (
                    <ParentLinkModal link={linkModal.link} kind={linkModal.kind} schoolName={brand.schoolName} cafeName={cafe}
                        onClose={() => setLinkModal(null)} />
                )}
            </div>
        </div>
    );

    if (loadError) return shell(<Card><ErrorBox text={loadError} /></Card>);
    if (!info) return shell(<Card><Loader2 className="w-8 h-8 animate-spin text-ios-gray mx-auto" /></Card>);

    if (info.state !== 'open' && step === 'identify') {
        const msg = info.state === 'not_yet' ? `사전 신청은 ${mdKo(info.apply_start)}부터 할 수 있습니다.`
            : info.state === 'closed' ? `사전 신청 기간이 끝났습니다. 이용 기간에 ${cafe}에서 QR을 찍어 등록하세요.`
            : '지금은 사전 신청을 받지 않습니다.';
        return shell(
            <Card>
                <p className="text-base font-black text-ios-ink">{msg}</p>
                {info.state === 'closed' && (
                    <p className="text-xs font-bold text-ios-gray">이미 신청한 학생은 아래에서 신청 내용을 확인하고 학부모 서명 링크를 다시 받을 수 있습니다.</p>
                )}
                {info.state === 'closed' && <IdentifyForm form={form} setForm={setForm} onSubmit={check} busy={busy} error={error} cafe={cafe} teacherOn={teacherOn} />}
            </Card>
        );
    }

    if (step === 'identify') {
        return shell(
            <Card>
                <p className="text-sm font-bold text-ios-gray leading-relaxed">
                    <b className="text-ios-ink">{info.term_name}</b>에 {cafe}를 이용하려면 신청하세요. 집에서 학부모님과 함께 하면 학부모 서명까지 한 번에 끝납니다. (3분 정도)
                </p>
                <IdentifyForm form={form} setForm={setForm} onSubmit={check} busy={busy} error={error} cafe={cafe} teacherOn={teacherOn} />
            </Card>
        );
    }

    if (step === 'already') {
        return shell(
            <Card>
                <CheckCircle2 className="w-12 h-12 text-ios-emerald mx-auto" />
                <p className="text-lg font-black text-center">{who.student_code} {who.name} · 이미 신청했습니다</p>
                <p className="text-sm font-bold text-ios-gray text-center">신청일 {mdKo(who.applied_at)}</p>
                <div className={`rounded-2xl p-4 text-sm font-black ${who.parent_done ? 'bg-success-soft text-success' : 'bg-amber-50 text-amber-900 border-2 border-amber-300'}`}>
                    {teacher ? '학부모 서명 없이 이용할 수 있습니다.' : who.parent_done ? '학부모 서명 완료' : '학부모 서명이 아직 없습니다. 서명이 없으면 이용 기간 첫 이용일 하루만 이용할 수 있습니다.'}
                </div>
                {!who.parent_done && !teacher && <Btn kind="kakao" onClick={resend} disabled={busy}><Send className="w-5 h-5" /> 학부모님께 서명 링크 보내기</Btn>}
                <ErrorBox text={error} />
            </Card>
        );
    }

    if (step === 'openchat') {
        return shell(
            <Card>
                <div className="flex items-center gap-2"><MessageCircle className="w-6 h-6 text-ios-indigo" /><h2 className="text-xl font-black">오픈채팅방에 들어가세요</h2></div>
                <p className="text-sm font-bold text-ios-gray leading-relaxed">{cafe} 공지와 안내는 <b className="text-ios-ink">카카오톡 오픈채팅방</b>으로 합니다. 꼭 들어가야 합니다.</p>
                <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-3 text-sm font-black text-red-700">반드시 아래 [오픈채팅방 열기] 버튼(링크)으로 들어가세요.</div>
                <a href={openChat.url} target="_blank" rel="noopener noreferrer"
                    className="w-full py-4 rounded-2xl font-black text-base flex items-center justify-center gap-2 bg-[#FEE500] text-[#191919]">
                    <MessageCircle className="w-5 h-5" /> 오픈채팅방 열기
                </a>
                {openChat.qr_url && <img src={openChat.qr_url} alt="오픈채팅방 QR" className="w-36 h-36 object-contain rounded-xl border border-gray-200 mx-auto" />}
                <label className={`flex items-start gap-3 p-3 rounded-xl cursor-pointer ${joined ? 'bg-ios-amber/10' : 'bg-gray-50'}`}>
                    <input type="checkbox" checked={joined} onChange={(e) => setJoined(e.target.checked)} className="mt-0.5 w-5 h-5" />
                    <span className="text-sm font-black text-ios-ink">위 링크를 눌러 오픈채팅방에 들어갔습니다. (필수)</span>
                </label>
                <Btn onClick={() => setStep('pledge')} disabled={!joined}>다음</Btn>
            </Card>
        );
    }

    if (step === 'pledge') {
        return shell(
            <Card>
                <div className="flex items-center gap-2"><FileCheck2 className="w-6 h-6 text-ios-indigo" /><h2 className="text-xl font-black">이용 서약 · 개인정보 동의</h2></div>
                <p className="text-11 font-bold text-ios-gray leading-relaxed">{PLEDGE_INTRO}</p>
                <PledgeTerms placeName={cafe} className="max-h-72" />
                {[['pledge', PLEDGE_CHECK_LABEL], ['privacy', PRIVACY_CHECK_LABEL]].map(([k, label]) => (
                    <label key={k} className={`flex items-start gap-3 p-3 rounded-xl cursor-pointer ${agree[k] ? 'bg-ios-amber/10' : 'bg-gray-50'}`}>
                        <input type="checkbox" checked={agree[k]} onChange={(e) => setAgree((p) => ({ ...p, [k]: e.target.checked }))} className="mt-0.5 w-5 h-5" />
                        <span className="text-sm font-black text-ios-ink">{label}</span>
                    </label>
                ))}
                <Btn onClick={() => setStep('sign')} disabled={!agree.pledge || !agree.privacy}>다음 (서명)</Btn>
                <Btn kind="light" onClick={() => setStep(openChat ? 'openchat' : 'identify')}>이전으로</Btn>
            </Card>
        );
    }

    if (step === 'sign') {
        return shell(
            <Card>
                <div className="flex items-center gap-2"><PenLine className="w-6 h-6 text-ios-indigo" /><h2 className="text-xl font-black">서약서 서명</h2></div>
                <p className="text-sm font-bold text-ios-gray">{teacher
                    ? <><b className="text-ios-ink">{who?.name}</b> 선생님, 아래에 서명해 주세요.</>
                    : <><b className="text-ios-ink">{who?.name}</b> 학생이 먼저 서명하고, 이어서 학부모님 서명을 받습니다.</>}</p>
                <SignatureBox label={teacher ? '서명' : '① 학생 서명'} padRef={studentPad} />
                {!teacher && (
                    <div className="border-t border-gray-100 pt-4">
                        <ParentSignChoice mode={parentMode} onMode={setParentMode} padRef={parentPad} variant="apply"
                            parentPhone={parentPhone} onParentPhone={setParentPhone} />
                    </div>
                )}
                <ErrorBox text={error} />
                <Btn onClick={submit} disabled={busy}>{busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />} 신청 완료</Btn>
                <Btn kind="light" onClick={() => setStep('pledge')} disabled={busy}>이전으로</Btn>
            </Card>
        );
    }

    // done
    return shell(
        <Card>
            <CheckCircle2 className="w-14 h-14 text-ios-emerald mx-auto" />
            <p className="text-xl font-black text-center">신청이 완료되었습니다</p>
            <div className="bg-gray-50 rounded-2xl p-4 space-y-1.5 text-sm font-bold text-ios-ink leading-relaxed">
                <p>· {result?.term_name}: <b>{range(result?.start_date, result?.end_date)}</b></p>
                <p>· 이용 기간에 {cafe} 태블릿의 QR을 찍으면, <b>휴대폰 번호만 확인</b>하고 바로 입실합니다.</p>
                <p>· 신청할 때 입력한 휴대폰으로 QR을 찍으세요.</p>
                {teacher ? null : result?.parent_link
                    ? <p className="text-red-700">· 학부모님 서명이 없으면 첫 이용일 하루만 이용할 수 있습니다. 학부모님께 서명 링크를 꼭 보내세요.</p>
                    : <p className="text-ios-emerald">· 학부모 서명도 완료되었습니다.</p>}
            </div>
            {result?.parent_link && !linkModal && (
                <Btn kind="kakao" onClick={() => setLinkModal({ link: result.parent_link, kind: 'resend' })}><Send className="w-5 h-5" /> 학부모님께 보낼 안내문 다시 보기</Btn>
            )}
        </Card>
    );
}

function IdentifyForm({ form, setForm, onSubmit, busy, error, cafe, teacherOn }) {
    const inp = 'w-full text-lg font-bold rounded-xl px-4 py-3 border border-gray-200';
    return (
        <form onSubmit={onSubmit} className="space-y-3">
            <input value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="이름" autoComplete="off" className={inp} />
            <input value={form.code} onChange={(e) => setForm((p) => ({ ...p, code: cleanCodeInput(e.target.value, teacherOn) }))}
                inputMode={teacherOn ? 'text' : 'numeric'} placeholder="학번 5자리 (예: 30101)" className={inp} />
            <input value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: autoHyphen(e.target.value) }))}
                inputMode="tel" placeholder={teacherOn && isTeacherCode(form.code) ? '휴대폰 번호' : '학생 휴대폰 번호 010-1234-5678'} autoComplete="off" className={inp} />
            <p className="text-11 font-bold text-ios-gray">학교에 등록된 학생 휴대폰 번호와 같은지 확인합니다. {cafe}에서 QR을 찍을 휴대폰의 번호를 넣으세요.</p>
            <ErrorBox text={error} />
            <Btn type="submit" disabled={busy}>{busy ? <Loader2 className="w-5 h-5 animate-spin" /> : null} 확인</Btn>
        </form>
    );
}
