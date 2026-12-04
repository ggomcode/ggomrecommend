import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getDeviceId } from './deviceId';

// ────────────────────────────────────────────────────────────────
// 학생이 키오스크 QR 을 찍으면 열리는 화면 (주소: /<repo>/sca/?t=토큰)
// ※ C단계 임시 화면: 스캔(토큰 사용 → 태블릿 QR 즉시 교체)까지만 확인합니다.
//    본인 확인·좌석 선택·입실/퇴실 화면은 D단계에서 완성합니다.
// ────────────────────────────────────────────────────────────────

const MODE_TEXT = {
    identify: '처음 사용하는 휴대폰입니다 → 다음 단계: 본인 확인(이름·학번·전화번호)',
    check_in: '본인 확인됨 → 다음 단계: 좌석 선택 후 입실',
    check_out: '입실 중 → 다음 단계: 퇴실 확인',
    not_open: '지금은 입실 가능한 시간이 아닙니다.',
};

export default function ScanLanding({ token }) {
    const [state, setState] = useState({ loading: true });
    const once = useRef(false);

    useEffect(() => {
        if (once.current) return;           // 개발 모드에서 두 번 호출되어 QR 이 '이미 사용됨'이 되는 것 방지
        once.current = true;
        // 주소창에서 토큰 제거 (새로고침·공유로 재사용 방지)
        window.history.replaceState(null, '', window.location.pathname);
        supabase.rpc('scan_qr', { p_token: token, p_device_id: getDeviceId() })
            .then(({ data, error }) => {
                if (error) setState({ error: error.message });
                else setState({ data });
            });
    }, [token]);

    return (
        <div className="min-h-dvh bg-[#F2F2F7] flex items-center justify-center p-6">
            <div className="w-full max-w-sm bg-white rounded-3xl shadow-xl p-7 space-y-4 text-center">
                {state.loading && <p className="font-bold text-ios-gray">QR 확인 중...</p>}
                {state.error && (
                    <>
                        <p className="text-lg font-black text-ios-rose">확인할 수 없습니다</p>
                        <p className="text-sm font-bold text-[#1C1C1E]">{state.error}</p>
                    </>
                )}
                {state.data && (
                    <>
                        <p className="text-lg font-black text-ios-emerald">QR 인식 성공</p>
                        <p className="text-sm font-bold text-[#1C1C1E]">{state.data.zone?.name}</p>
                        {state.data.student && <p className="text-sm font-bold text-[#1C1C1E]">{state.data.student.name} 학생</p>}
                        <p className="text-sm font-bold text-ios-gray">{MODE_TEXT[state.data.mode] || state.data.mode}</p>
                        <p className="text-[11px] font-bold text-ios-gray pt-2 border-t border-gray-100">학생용 입·퇴실 화면은 준비 중입니다 (D단계).</p>
                    </>
                )}
            </div>
        </div>
    );
}
