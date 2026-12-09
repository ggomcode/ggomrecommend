import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { fetchSchoolInfoRow } from '../../lib/branding';
import { Check, PenTool, LogOut, ChevronLeft, Trophy } from 'lucide-react';
import { format } from 'date-fns';
import LivePresence from '../admin/LivePresence';
import StudyRanking from '../common/StudyRanking';
import KioskDutySign from '../../kiosk/KioskDutySign';
import '../../styles/mobile.css';

// ────────────────────────────────────────────────────────────────
// 교사 휴대폰 화면 (교사 계정, 또는 관리자가 휴대폰 세로 화면으로 들어온 경우)
//  · 감독 서명(키오스크와 같은 흐름: 장소 → 감독 교사 고르기·이름 입력 → 서명) / 실시간 출석 현황(QR 입·퇴실) / 학습 랭킹(확정 기록 기준)
//  · 예약 방식은 QR 키오스크 입·퇴실로 바뀌어 '학생 좌석 예약'은 없앴습니다. (예전 예약 데이터는 DB에 그대로 남아 있음)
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
                <div className="mobile-header flex items-center justify-between px-6 py-4 bg-white border-b border-gray-100 z-50">
                    <button onClick={() => setCurrentView('menu')} className="p-2 -ml-2 text-gray-400 hover:text-black active:scale-95 transition-all">
                        <ChevronLeft className="w-6 h-6" />
                    </button>
                    <h1 className="mobile-header-title text-lg font-black text-[#1C1C1E] tracking-tight">{TITLES[currentView]}</h1>
                    <div className="w-10" />
                </div>
            );
        }
        return (
            <header className="flex-none glass-header px-6 pt-4 pb-4 flex items-center justify-between shadow-xs z-50 bg-white/80 backdrop-blur-xl border-b border-gray-100">
                <div className="flex flex-col">
                    <h1 className="text-xl font-black text-[#1C1C1E] tracking-tight">{schoolName.split(' ')[0] || '학습실 카페'}</h1>
                    <p className="text-[9px] font-black text-ios-indigo tracking-[0.2em] uppercase opacity-70 leading-none mt-1">Study Cafe Manager</p>
                </div>
                <div className="flex items-center gap-3">
                    <div className="flex flex-col items-end">
                        <span className="text-[9px] font-black text-ios-gray uppercase tracking-widest leading-none mb-1">선생님</span>
                        <span className="text-sm font-black text-[#1C1C1E]">{currentUser?.full_name}</span>
                    </div>
                    <button onClick={handleLogout} className="p-2 bg-ios-rose/5 text-ios-rose border border-ios-rose/10 rounded-apple-md ios-tap transition-all hover:bg-ios-rose/10">
                        <LogOut className="w-4 h-4" />
                    </button>
                </div>
            </header>
        );
    };

    const renderMenuView = () => (
        <div className="mobile-menu-container">
            <div className="mobile-menu-grid">
                <button onClick={() => setCurrentView('attendance')} className="mobile-menu-btn">
                    <div className="mobile-menu-btn-icon bg-rose-50">
                        <Check className="w-8 h-8 text-[#FF3B30]" />
                    </div>
                    <span className="mobile-menu-btn-text">실시간 출석 현황</span>
                </button>
                <button onClick={() => setShowDutySign(true)} className="mobile-menu-btn">
                    <div className="mobile-menu-btn-icon bg-blue-50">
                        <PenTool className="w-8 h-8 text-[#007AFF]" />
                    </div>
                    <span className="mobile-menu-btn-text">감독 서명</span>
                </button>
                <button onClick={() => setCurrentView('ranking')} className="mobile-menu-btn">
                    <div className="mobile-menu-btn-icon bg-amber-50">
                        <Trophy className="w-8 h-8 text-ios-amber" />
                    </div>
                    <span className="mobile-menu-btn-text">학습 랭킹</span>
                </button>
            </div>
            <div className="text-center">
                <p className="text-sm font-bold text-gray-400">오늘은 {format(new Date(), 'yyyy년 M월 d일')} 입니다.</p>
            </div>
        </div>
    );

    return (
        <div className="mobile-dashboard-container h-[100dvh] overflow-hidden flex flex-col">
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
