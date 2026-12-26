import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { fetchSchoolInfoRow } from '../../lib/branding';
import { Check, PenTool, LogOut, ChevronLeft, Trophy } from 'lucide-react';
import { format } from 'date-fns';
import LivePresence from '../admin/LivePresence';
import StudyRanking from '../common/StudyRanking';
import KioskDutySign from '../../kiosk/KioskDutySign';

// 첫 화면 메뉴 버튼
const MENU_BTN = 'bg-white aspect-square max-h-70 rounded-4xl border border-gray-100 flex flex-col items-center justify-center gap-4 shadow-[0_4px_6px_-1px_rgba(0,0,0,0.05),0_2px_4px_-1px_rgba(0,0,0,0.03)] transition-all duration-200 active:scale-95 active:bg-gray-50';
const MENU_ICON = 'w-10 h-10 p-2.5 rounded-2xl flex items-center justify-center';
const MENU_TEXT = 'text-base font-black text-ios-ink';

// ────────────────────────────────────────────────────────────────
// 교사 휴대폰 화면 (교사 계정, 또는 관리자가 휴대폰 세로 화면으로 들어온 경우)
//  · 감독 서명(키오스크와 같은 흐름: 장소 → 감독 교사 고르기·이름 입력 → 서명) / 실시간 출석 현황(QR 입·퇴실) / 학습 랭킹(확정 기록 기준)
//  · 입·퇴실은 QR 키오스크로만 합니다 (좌석 예약 메뉴 없음)
// ────────────────────────────────────────────────────────────────
const TeacherMobileView = ({ onLogout, currentUser }) => {
    const [currentView, setCurrentView] = useState('menu');   // menu / attendance / ranking
    const [loading, setLoading] = useState(true);
    const [showDutySign, setShowDutySign] = useState(false);
    const [schoolName, setSchoolName] = useState('');

    useEffect(() => {
        (async () => {
            const { data } = await fetchSchoolInfoRow();
            if (data?.value?.name_en) setSchoolName(data.value.name_en);
            setLoading(false);
        })();
    }, []);

    const handleLogout = () => { if (onLogout) onLogout(); };

    const TITLES = { attendance: '실시간 출석 현황', ranking: '학습 랭킹' };

    const renderHeader = () => {
        if (currentView !== 'menu') {
            return (
                <div className="sticky top-0 flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100 z-50 shadow-[0_4px_6px_-1px_rgba(0,0,0,0.05)]">
                    <button onClick={() => setCurrentView('menu')} className="p-2 -ml-2 text-gray-400 hover:text-black active:scale-95 transition-all">
                        <ChevronLeft className="w-6 h-6" />
                    </button>
                    <h1 className="mobile-header-title text-lg font-black text-ios-ink tracking-tight">{TITLES[currentView]}</h1>
                    <div className="w-10" />
                </div>
            );
        }
        return (
            <header className="flex-none glass-header px-6 pt-4 pb-4 flex items-center justify-between shadow-xs z-50 bg-white/80 backdrop-blur-xl border-b border-gray-100">
                <div className="flex flex-col">
                    <h1 className="text-xl font-black text-ios-ink tracking-tight">{schoolName.split(' ')[0] || '학습실 카페'}</h1>
                    <p className="text-9 font-black text-ios-indigo tracking-em-20 uppercase opacity-70 leading-none mt-1">Study Cafe Manager</p>
                </div>
                <div className="flex items-center gap-3">
                    <div className="flex flex-col items-end">
                        <span className="text-9 font-black text-ios-gray uppercase tracking-widest leading-none mb-1">선생님</span>
                        <span className="text-sm font-black text-ios-ink">{currentUser?.full_name}</span>
                    </div>
                    <button onClick={handleLogout} className="p-2 bg-ios-rose/5 text-ios-rose border border-ios-rose/10 rounded-apple-md ios-tap transition-all hover:bg-ios-rose/10">
                        <LogOut className="w-4 h-4" />
                    </button>
                </div>
            </header>
        );
    };

    const renderMenuView = () => (
        <div className="flex-1 flex flex-col items-center gap-8 px-6 py-8 overflow-y-auto">
            <div className="grid grid-cols-2 gap-6 w-full max-w-150 my-auto">
                <button onClick={() => setCurrentView('attendance')} className={MENU_BTN}>
                    <div className={`${MENU_ICON} bg-rose-50`}>
                        <Check className="w-8 h-8 text-ios-rose" />
                    </div>
                    <span className={MENU_TEXT}>실시간 출석 현황</span>
                </button>
                <button onClick={() => setShowDutySign(true)} className={MENU_BTN}>
                    <div className={`${MENU_ICON} bg-blue-50`}>
                        <PenTool className="w-8 h-8 text-ios-blue" />
                    </div>
                    <span className={MENU_TEXT}>감독 서명</span>
                </button>
                <button onClick={() => setCurrentView('ranking')} className={MENU_BTN}>
                    <div className={`${MENU_ICON} bg-amber-50`}>
                        <Trophy className="w-8 h-8 text-ios-amber" />
                    </div>
                    <span className={MENU_TEXT}>학습 랭킹</span>
                </button>
            </div>
            <div className="text-center">
                <p className="text-sm font-bold text-gray-400">오늘은 {format(new Date(), 'yyyy년 M월 d일')} 입니다.</p>
            </div>
        </div>
    );

    return (
        <div className="min-h-dvh h-dvh overflow-hidden flex flex-col bg-gray-50 text-ios-ink pb-[env(safe-area-inset-bottom)]">
            {renderHeader()}
            {loading ? <div className="flex-1 flex items-center justify-center"><p className="text-sm font-bold text-gray-400">로딩 중...</p></div> : (
                <>
                    {currentView === 'menu' && renderMenuView()}
                    {currentView === 'attendance' && <div className="flex-1 overflow-y-auto"><LivePresence mobile /></div>}
                    {currentView === 'ranking' && (
                        <div className="flex-1 overflow-y-auto p-4 pb-16 bg-gray-50/50">
                            <StudyRanking mode="staff" title="학습 랭킹 (공부 시간)" />
                        </div>
                    )}
                </>
            )}
            {showDutySign && <KioskDutySign onClose={() => setShowDutySign(false)} />}
        </div>
    );
};

export default TeacherMobileView;
