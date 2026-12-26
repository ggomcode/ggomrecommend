import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileCheck2, Phone, Loader2 } from 'lucide-react';
import PledgeTerms, { PLEDGE_INTRO } from '../components/common/PledgeTerms';
import { SignatureBox } from '../components/common/ParentConsentParts';
import { supabase } from '../lib/supabase';
import { getCachedBranding, loadBranding } from '../lib/branding';
import { uploadSignature, mdKo } from '../lib/parentConsent';
import { getDeviceId } from './deviceId';

// ────────────────────────────────────────────────────────────────
// 학부모 서명 화면 (주소: /<repo>/sca/?ps=토큰)
//   학생이 카카오톡으로 보낸 링크를 학부모님이 열어 서약 내용 확인 → 학부모 휴대폰 번호 → 서명
//   · 학부모 번호는 포털에 등록된 학부모 번호와 대조 (등록 번호가 없으면 대조 없이 저장, 관리자 화면에 '미대조')
//   · 학생 본인 번호 / 학생 본인 휴대폰(꼼스카에 등록된 브라우저)에서는 서명 불가
// ────────────────────────────────────────────────────────────────

const autoHyphen = (v) => v.replace(/[^0-9]/g, '').replace(/^(\d{0,3})(\d{0,4})(\d{0,4})$/g, '$1-$2-$3').replace(/(-{1,2})$/g, '');

export default function ParentSignPage({ token }) {
    const [brand, setBrand] = useState(getCachedBranding());
    const [info, setInfo] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [phone, setPhone] = useState('');
    const [agree, setAgree] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [done, setDone] = useState(false);
    const pad = useRef(null);

    useEffect(() => {
        loadBranding().then(setBrand).catch(() => {});
        // 주소창에서 토큰은 남겨 둠 (학부모님이 다시 열 수 있게)
        supabase.rpc('parent_sign_info', { p_token: token }).then(({ data, error: e }) => {
            if (e) { setLoadError(e.message); return; }
            setInfo(data);
        });
    }, [token]);

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        const digits = phone.replace(/\D/g, '');
        if (digits.length < 10) { setError('학부모님 휴대폰 번호를 끝까지 입력해 주세요.'); return; }
        if (!agree) { setError('서약 내용 확인에 체크해 주세요.'); return; }
        if (!pad.current || pad.current.isEmpty()) { setError('서명해 주세요.'); return; }
        setBusy(true);
        const deviceId = getDeviceId();
        try {
            // 1) 번호 먼저 확인 (서명 그림을 올리기 전에)
            const { data: chk, error: e1 } = await supabase.rpc('parent_sign_submit', { p_token: token, p_parent_phone: digits, p_signature: null, p_device_id: deviceId });
            if (e1) throw e1;
            if (chk?.error) { setError(chk.message); return; }
            if (chk?.already) { setDone(true); return; }
            // 2) 서명 그림 올리기 → 저장
            const url = await uploadSignature(pad.current.getCanvas(), 'sca-parent-signatures', `parent_${info?.student_code || 'x'}`);
            const { data: res, error: e2 } = await supabase.rpc('parent_sign_submit', { p_token: token, p_parent_phone: digits, p_signature: url, p_device_id: deviceId });
            if (e2) throw e2;
            if (res?.error) { setError(res.message); return; }
            setDone(true);
        } catch (err) {
            setError('저장하지 못했습니다. 잠시 후 다시 시도해 주세요. (' + (err.message || '') + ')');
        } finally {
            setBusy(false);
        }
    };

    const cafe = brand.cafeName || '스터디카페';
    const title = `${brand.schoolName && brand.schoolName !== '우리학교' ? `${brand.schoolName} ` : ''}${cafe} 이용 서약 — 학부모 서명`;

    const shell = (children) => (
        <div className="min-h-dvh bg-ios-gray-6 py-4">
            <div className="max-w-md mx-auto px-3 space-y-3">
                <div className="bg-white rounded-3xl p-5 shadow-sm">
                    <p className="text-xs font-black text-ios-amber">학부모 서명</p>
                    <h1 className="text-lg font-black text-ios-ink leading-snug mt-1">{title}</h1>
                    {info && <p className="text-base font-black text-ios-indigo mt-2">{info.student_code} {info.student_name} 학생</p>}
                </div>
                {children}
            </div>
        </div>
    );

    if (loadError) {
        return shell(
            <div className="bg-white rounded-3xl p-6 shadow-sm text-center space-y-3">
                <AlertTriangle className="w-12 h-12 text-ios-rose mx-auto" />
                <p className="text-base font-black text-ios-ink">{loadError}</p>
            </div>
        );
    }
    if (!info) {
        return shell(
            <div className="bg-white rounded-3xl p-10 shadow-sm flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-ios-gray" /></div>
        );
    }
    if (done || info.signed) {
        return shell(
            <div className="bg-white rounded-3xl p-6 shadow-sm text-center space-y-3">
                <CheckCircle2 className="w-14 h-14 text-ios-emerald mx-auto" />
                <p className="text-xl font-black text-ios-ink">{done ? '서명이 저장되었습니다' : '이미 서명이 완료되었습니다'}</p>
                <p className="text-sm font-bold text-ios-gray leading-relaxed">
                    {info.kind === 'apply'
                        ? <>학생은 {info.term_name || '이용 기간'}{info.term_start ? `(${mdKo(info.term_start)}부터)` : ''}에 {cafe}를 이용할 수 있습니다.</>
                        : <>학생은 이제 {cafe}를 계속 이용할 수 있습니다.</>}
                    <br />이 화면은 닫으셔도 됩니다.
                </p>
            </div>
        );
    }
    if (info.expired || info.locked) {
        return shell(
            <div className="bg-white rounded-3xl p-6 shadow-sm text-center space-y-3">
                <AlertTriangle className="w-12 h-12 text-ios-rose mx-auto" />
                <p className="text-base font-black text-ios-ink">
                    {info.expired ? '링크 사용 기간이 지났습니다.' : '번호를 여러 번 잘못 입력해 이 링크는 잠겼습니다.'}
                </p>
                <p className="text-sm font-bold text-ios-gray">학생에게 서명 링크를 다시 보내 달라고 해 주세요. 궁금한 점은 담당 선생님께 문의해 주세요.</p>
            </div>
        );
    }

    return shell(
        <form onSubmit={submit} className="bg-white rounded-3xl p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-2"><FileCheck2 className="w-5 h-5 text-ios-indigo" /><h2 className="text-base font-black">서약 내용 확인</h2></div>
            <p className="text-xs font-bold text-ios-gray leading-relaxed">
                자녀가 {cafe}{info.kind === 'apply' && info.term_name ? ` ${info.term_name}` : ''} 이용 서약을 했습니다. 아래 내용을 확인하시고 서명해 주세요. 링크는 {mdKo(info.expires_at)}까지 쓸 수 있습니다.
            </p>
            <p className="text-11 font-bold text-ios-gray leading-relaxed">{PLEDGE_INTRO}</p>
            <PledgeTerms placeName={cafe} className="max-h-64" />
            <label className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl cursor-pointer">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 w-5 h-5" />
                <span className="text-sm font-black text-ios-ink">위 서약 내용과 개인정보 수집·활용을 확인했으며, 자녀의 이용에 동의합니다. (필수)</span>
            </label>

            <div className="space-y-1.5">
                <p className="text-sm font-black text-ios-ink flex items-center gap-1.5"><Phone className="w-4 h-4 text-ios-indigo" /> 학부모님 휴대폰 번호</p>
                <input value={phone} onChange={(e) => setPhone(autoHyphen(e.target.value))} inputMode="tel" placeholder="010-1234-5678" autoComplete="off"
                    className="w-full text-lg font-bold rounded-xl px-4 py-3 border border-gray-200" />
                <p className="text-11 font-bold text-ios-gray">학교에 등록된 학부모님 번호와 같은지 확인합니다. (학생 번호 X)</p>
            </div>

            <SignatureBox label="학부모 서명" padRef={pad} hint="※ 반드시 학부모님께서 직접 서명해 주세요." />

            {error && (
                <div role="alert" className="flex items-start gap-2 bg-red-50 border-2 border-red-500 rounded-xl p-3">
                    <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                    <p className="text-sm font-black text-red-700">{error}</p>
                </div>
            )}
            <button type="submit" disabled={busy}
                className="w-full py-4 rounded-2xl font-black text-base flex items-center justify-center gap-2 bg-ios-amber text-white disabled:opacity-50">
                {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />} 서명 완료
            </button>
        </form>
    );
}
