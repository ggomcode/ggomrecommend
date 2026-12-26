import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { X, Copy, RefreshCw, Loader2, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { applyUrl, copyText, mdKo } from '../../lib/parentConsent';
import { getCachedBranding, loadBranding } from '../../lib/branding';

// 운영 기간의 사전 신청 링크 · QR (오픈채팅방·담임 공지로 보냄)
//   [새 링크 만들기]를 누르면 이전 링크는 더 이상 쓸 수 없음
export default function ApplyLinkModal({ quarter, onClose }) {
    const [token, setToken] = useState('');
    const [img, setImg] = useState('');
    const [err, setErr] = useState('');
    const [cafeName, setCafeName] = useState(getCachedBranding().cafeName);
    useEffect(() => { loadBranding().then((b) => setCafeName(b.cafeName)).catch(() => {}); }, []);
    const [busy, setBusy] = useState(true);
    const [copied, setCopied] = useState('');

    const load = async (renew = false) => {
        setBusy(true);
        setErr('');
        const { data, error } = await supabase.rpc('staff_apply_link', { p_quarter_id: quarter.id, p_renew: renew });
        setBusy(false);
        if (error) { setErr(error.message); return; }
        setToken(data);
        setImg(await QRCode.toDataURL(applyUrl(data), { margin: 1, width: 480 }));
    };
    useEffect(() => { load(false); }, [quarter.id]); // eslint-disable-line react-hooks/exhaustive-deps

    const url = token ? applyUrl(token) : '';
    const name = (quarter.quarter_name || '').trim() || `${quarter.quarter}번 기간`;
    const notice = token ? [
        `[${cafeName} ${name} 사전 신청 안내]`,
        `· 이용 기간: ${mdKo(quarter.start_date)} ~ ${mdKo(quarter.end_date)}`,
        `· 신청 기간: ${mdKo(quarter.apply_start)} ~ ${mdKo(quarter.apply_end)}`,
        '· 집에서 학부모님과 함께 신청하면 학부모 서명까지 한 번에 끝납니다.',
        `👉 ${url}`,
    ].join('\n') : '';

    const copy = async (text, what) => { await copyText(text); setCopied(what); setTimeout(() => setCopied(''), 3000); };
    const renew = () => {
        if (!confirm('새 링크를 만들까요?\n이전에 보낸 링크는 더 이상 쓸 수 없습니다.')) return;
        load(true);
    };

    return (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-xs z-50 flex items-center justify-center p-6">
            <div className="bg-white rounded-ios w-full max-w-md shadow-2xl animate-spring-up p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex items-start justify-between">
                    <div>
                        <h4 className="text-14 font-black text-ios-ink">{name} · 사전 신청 링크</h4>
                        <p className="text-10 font-bold text-ios-gray mt-1">신청 {mdKo(quarter.apply_start)} ~ {mdKo(quarter.apply_end)} · 이용 {mdKo(quarter.start_date)} ~ {mdKo(quarter.end_date)}</p>
                    </div>
                    <button onClick={onClose} className="p-1 text-ios-gray"><X className="w-5 h-5" /></button>
                </div>
                {busy && <Loader2 className="w-6 h-6 animate-spin text-ios-gray mx-auto" />}
                {err && <p className="text-11 font-black text-ios-rose">{err}</p>}
                {token && !busy && (
                    <>
                        {img && <img src={img} alt="사전 신청 QR" className="w-48 h-48 mx-auto border border-gray-100 rounded-lg" />}
                        <p className="text-11 font-mono break-all bg-gray-50 rounded-sm p-2">{url}</p>
                        <div className="grid grid-cols-2 gap-2">
                            <button onClick={() => copy(url, 'url')} className="py-2.5 rounded-sm bg-ios-ink text-white text-11 font-black flex items-center justify-center gap-1.5"><Copy className="w-3.5 h-3.5" /> 링크 복사</button>
                            <button onClick={() => copy(notice, 'notice')} className="py-2.5 rounded-sm bg-ios-indigo text-white text-11 font-black flex items-center justify-center gap-1.5"><Copy className="w-3.5 h-3.5" /> 안내문 복사</button>
                        </div>
                        {copied && <p className="text-11 font-black text-ios-emerald flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> 복사했습니다.</p>}
                        <p className="text-10 font-bold text-ios-gray leading-relaxed">
                            오픈채팅방이나 담임 공지로 보내세요. 링크는 공용이며, 학생은 이름·학번·휴대폰 번호로 본인 확인을 합니다.
                            신청 기간 밖이거나 사전 신청을 끄면 링크를 열어도 신청할 수 없습니다.
                        </p>
                        <button onClick={renew} className="text-10 font-black text-ios-gray flex items-center gap-1 hover:text-ios-rose"><RefreshCw className="w-3 h-3" /> 새 링크 만들기 (이전 링크 사용 중지)</button>
                    </>
                )}
            </div>
        </div>
    );
}
