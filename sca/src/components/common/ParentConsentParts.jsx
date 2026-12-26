import React, { useState } from 'react';
import { AlertTriangle, Copy, Eraser, Send, CheckCircle2, X, Users } from 'lucide-react';
import SignaturePad from './SignaturePad';
import { buildParentMessage, shareText, copyText, mdKo, nextDay, kstDate } from '../../lib/parentConsent';

// ────────────────────────────────────────────────────────────────
// 학부모 서명 공통 화면 조각 (QR 첫 이용 · 웹 서약 · 다음 날 막혔을 때)
//  · ParentSignChoice : 학부모님이 옆에 계시면 지금 서명 / 안 계시면 서명 링크 보내기
//  · ParentLinkModal  : 학부모님께 보낼 안내문 + 카카오톡 등으로 보내기 / 복사
// ────────────────────────────────────────────────────────────────

/** 서명 칸 + 지우기 버튼 */
export function SignatureBox({ label, padRef, hint }) {
    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between">
                <span className="text-sm font-black text-ios-ink">{label}</span>
                <button type="button" onClick={() => padRef.current?.clear()}
                    className="text-xs text-ios-gray font-bold flex items-center gap-1">
                    <Eraser className="w-3.5 h-3.5" /> 지우기
                </button>
            </div>
            <div className="bg-gray-50 rounded-2xl border border-gray-200 overflow-hidden h-36 relative">
                <SignaturePad ref={padRef} penColor="#1C1C1E" />
            </div>
            {hint && <p className="text-11 font-bold text-ios-gray">{hint}</p>}
        </div>
    );
}

/**
 * 학부모 서명 방법 고르기
 *   variant = 'apply' (집에서 사전 신청): 함께 서명할 때 학부모 휴대폰 번호도 받음, 안내 문구가 다름
 * @param {{ mode: ''|'now'|'link', onMode: Function, padRef: object, variant?: string, parentPhone?: string, onParentPhone?: Function }} props
 */
export function ParentSignChoice({ mode, onMode, padRef, variant, parentPhone, onParentPhone }) {
    const apply = variant === 'apply';
    const opt = (key, title, desc) => (
        <button type="button" onClick={() => onMode(key)}
            className={`w-full text-left rounded-2xl p-4 border-2 transition-all ${mode === key ? 'border-ios-amber bg-ios-amber/10' : 'border-gray-200 bg-white'}`}>
            <p className="text-sm font-black text-ios-ink">{title}</p>
            <p className="text-xs font-bold text-ios-gray mt-1 leading-relaxed">{desc}</p>
        </button>
    );
    return (
        <div className="space-y-3">
            <div className="flex items-center gap-2"><Users className="w-5 h-5 text-ios-indigo" /><p className="text-base font-black text-ios-ink">학부모 서명</p></div>
            <p className="text-xs font-bold text-ios-gray leading-relaxed">
                이용 서약서에는 <b className="text-ios-ink">학부모님 서명</b>도 필요합니다. 아래에서 하나를 고르세요.
            </p>
            {opt('now', '학부모님이 지금 옆에 계십니다', '이 화면에서 학부모님이 직접 서명합니다.')}
            {opt('link', '학부모님이 지금 안 계십니다', '학부모님께 서명 링크를 카카오톡으로 보내 서명을 받습니다.')}
            {mode === 'now' && apply && (
                <div className="space-y-1.5">
                    <p className="text-sm font-black text-ios-ink">학부모님 휴대폰 번호</p>
                    <input value={parentPhone || ''} onChange={(e) => onParentPhone?.(e.target.value.replace(/[^0-9]/g, '').replace(/^(\d{0,3})(\d{0,4})(\d{0,4})$/g, '$1-$2-$3').replace(/(-{1,2})$/g, ''))}
                        inputMode="tel" placeholder="010-1234-5678" autoComplete="off"
                        className="w-full text-lg font-bold rounded-xl px-4 py-3 border border-gray-200" />
                    <p className="text-11 font-bold text-ios-gray">학교에 등록된 학부모님 번호와 같은지 확인합니다. (학생 번호 X)</p>
                </div>
            )}
            {mode === 'now' && (
                <SignatureBox label="학부모 서명" padRef={padRef} hint="※ 반드시 학부모님께서 직접 서명하셔야 합니다. 학생이 대신 서명하면 이용이 제한될 수 있습니다." />
            )}
            {mode === 'link' && apply && (
                <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-1.5 text-xs font-bold text-amber-900 leading-relaxed">
                    <p className="text-sm font-black">다음 화면에서 학부모님께 보낼 안내문과 서명 링크가 나옵니다.</p>
                    <p>· [카카오톡 등으로 보내기] 또는 [안내문 복사]로 <b>학부모님께 꼭 보내세요.</b></p>
                    <p>· <b className="text-red-700">학부모님 서명이 없으면 이용 기간 첫 이용일 하루만 이용할 수 있습니다.</b></p>
                    <p>· 학부모님이 직접 서명해야 합니다. 대신 서명하면 이용이 제한될 수 있습니다.</p>
                </div>
            )}
            {mode === 'link' && !apply && (
                <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-1.5 text-xs font-bold text-amber-900 leading-relaxed">
                    <p className="text-sm font-black">다음 화면에서 학부모님께 보낼 안내문과 서명 링크가 나옵니다.</p>
                    <p>· [카카오톡 등으로 보내기] 또는 [안내문 복사]로 <b>학부모님께 꼭 보내세요.</b></p>
                    <p>· <b>오늘은 이용할 수 있습니다.</b></p>
                    <p>· <b className="text-red-700">내일부터는 학부모님 서명이 도착해야 이용할 수 있습니다.</b></p>
                    <p>· 학부모님이 직접 서명해야 합니다. 대신 서명하면 이용이 제한될 수 있습니다.</p>
                </div>
            )}
        </div>
    );
}

/**
 * 학부모님께 보낼 안내문 창 (모달)
 * @param {{ link: { token, expires_at, grace_date, student_name, student_code }, schoolName, cafeName,
 *           kind: 'first'|'resend', onClose: Function }} props
 */
export function ParentLinkModal({ link, schoolName, cafeName, kind = 'first', onClose }) {
    const [copied, setCopied] = useState(false);
    const [sent, setSent] = useState(false);
    if (!link) return null;
    const message = buildParentMessage({
        schoolName, cafeName,
        studentName: link.student_name, studentCode: link.student_code,
        token: link.token, expiresAt: link.expires_at, graceDate: link.grace_date,
        kind: link.kind, termName: link.term_name, termStart: link.term_start,
    });
    const isApply = link.kind === 'apply';
    const today = kstDate(new Date());
    const grace = link.grace_date ? String(link.grace_date).slice(0, 10) : null;
    const graceToday = grace && grace >= today;

    const onShare = async () => {
        const ok = await shareText(message, '학부모 서명 요청');
        if (ok) { setSent(true); return; }
        await onCopy();
    };
    const onCopy = async () => {
        await copyText(message);
        setCopied(true);
        setSent(true);
        setTimeout(() => setCopied(false), 4000);
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-3">
            <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl max-h-[92dvh] overflow-y-auto">
                <div className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                        <h2 className="text-lg font-black text-ios-ink">학부모님께 서명 링크 보내기</h2>
                        {kind === 'resend' && (
                            <button onClick={onClose} className="p-1 text-ios-gray"><X className="w-5 h-5" /></button>
                        )}
                    </div>

                    {isApply ? (
                        <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-1">
                            <p className="text-sm font-black text-amber-900">아래 안내문을 학부모님께 보내 서명을 받아 주세요.</p>
                            <p className="text-sm font-black text-red-700">학부모님 서명이 없으면 이용 기간 첫 이용일 하루만 이용할 수 있습니다.</p>
                        </div>
                    ) : kind === 'first' && graceToday ? (
                        <div className="bg-red-50 border-2 border-red-400 rounded-2xl p-4 space-y-1">
                            <p className="text-base font-black text-ios-ink">✅ 오늘({mdKo(grace)})은 이용할 수 있습니다.</p>
                            <p className="text-base font-black text-red-700">⛔ 내일({mdKo(nextDay(grace))})부터는 학부모님 서명이 도착해야 이용할 수 있습니다.</p>
                            <p className="text-xs font-bold text-red-800 pt-1">아래 안내문을 지금 학부모님께 보내 서명을 받아 주세요.</p>
                        </div>
                    ) : (
                        <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4">
                            <p className="text-sm font-black text-amber-900">아래 안내문을 학부모님께 보내 서명을 받아 주세요. 서명이 도착하면 바로 이용할 수 있습니다.</p>
                        </div>
                    )}

                    <div>
                        <p className="text-xs font-black text-ios-gray mb-1.5">학부모님께 보낼 안내문 (그대로 보내면 됩니다)</p>
                        <pre className="whitespace-pre-wrap break-all bg-gray-50 border border-gray-200 rounded-2xl p-3 text-xs font-bold text-ios-ink leading-relaxed max-h-56 overflow-y-auto font-sans">{message}</pre>
                    </div>

                    <div className="space-y-2">
                        <button type="button" onClick={onShare}
                            className="w-full py-4 rounded-2xl font-black text-base flex items-center justify-center gap-2 bg-[#FEE500] text-[#191919]">
                            <Send className="w-5 h-5" /> 카카오톡 등으로 보내기
                        </button>
                        <button type="button" onClick={onCopy}
                            className="w-full py-3.5 rounded-2xl font-black text-sm flex items-center justify-center gap-2 bg-gray-100 text-ios-ink">
                            <Copy className="w-4 h-4" /> 안내문 복사
                        </button>
                        {copied && (
                            <p className="text-xs font-black text-ios-emerald text-center">복사되었습니다. 카카오톡에서 학부모님께 붙여 넣어 보내세요.</p>
                        )}
                    </div>

                    <p className="text-11 font-bold text-ios-gray leading-relaxed flex gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-ios-amber" />
                        학부모님이 카카오톡이 없거나 서명하기 어려우면 담당 선생님께 <b className="text-ios-ink">종이 동의서</b>를 요청하세요.
                    </p>

                    <button type="button" onClick={onClose}
                        className={`w-full py-4 rounded-2xl font-black text-base flex items-center justify-center gap-2 ${sent ? 'bg-ios-ink text-white' : 'bg-gray-200 text-ios-gray'}`}>
                        <CheckCircle2 className="w-5 h-5" /> {kind === 'first' ? (sent ? '보냈습니다 · 계속하기' : '나중에 보내기 · 계속하기') : '닫기'}
                    </button>
                </div>
            </div>
        </div>
    );
}
