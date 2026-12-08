import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { fetchSchoolInfoRow } from '../../lib/branding';
import { Check, User, PenTool, LogOut, ChevronLeft, Trophy, X } from 'lucide-react';
import { format } from 'date-fns';
import LivePresence from '../admin/LivePresence';
import DateSessionSelector from '../common/DateSessionSelector';
import StudyRanking from '../common/StudyRanking';
import '../../styles/mobile.css';

const SignaturePad = ({ onSave, onCancel, teacherName }) => {
    const canvasRef = useRef(null);
    const [isDrawing, setIsDrawing] = useState(false);
    const [hasDrawn, setHasDrawn] = useState(false);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        
        const ctx = canvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        ctx.scale(dpr, dpr);

        ctx.strokeStyle = '#1C1C1E';
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
    }, []);

    const getPos = (e) => {
        const canvas = canvasRef.current;
        const rect = canvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
            x: clientX - rect.left,
            y: clientY - rect.top
        };
    };

    const startDrawing = (e) => {
        setIsDrawing(true);
        const { x, y } = getPos(e);
        const ctx = canvasRef.current.getContext('2d');
        ctx.beginPath();
        ctx.moveTo(x, y);
    };

    const draw = (e) => {
        if (!isDrawing) return;
        const { x, y } = getPos(e);
        const ctx = canvasRef.current.getContext('2d');
        ctx.lineTo(x, y);
        ctx.stroke();
        setHasDrawn(true);
    };

    const stopDrawing = () => setIsDrawing(false);

    const handleSave = () => {
        if (!hasDrawn) return alert('서명을 입력해 주세요.');
        const canvas = canvasRef.current;
        canvas.toBlob((blob) => onSave(blob), 'image/png');
    };

    return (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex flex-col justify-end">
            <div className="bg-white/90 backdrop-blur-2xl rounded-t-[32px] p-6 mobile-slide-up h-[70vh] border-t border-white/20">
                <div className="flex justify-between items-center mb-8">
                    <div>
                        <h2 className="text-2xl font-black text-[#1C1C1E] tracking-tight">{teacherName}님</h2>
                        <p className="text-ios-gray text-sm font-bold opacity-70">오늘의 감독 확인을 위해 서명해 주세요.</p>
                    </div>
                    <button onClick={onCancel} className="p-2.5 bg-gray-100/50 rounded-apple-md ios-tap">
                        <X className="w-5 h-5 text-ios-gray" />
                    </button>
                </div>

                <div className="mobile-signature-pad mb-8">
                    <canvas
                        ref={canvasRef}
                        style={{ width: '100%', height: '100%' }}
                        onMouseDown={startDrawing}
                        onMouseMove={draw}
                        onMouseUp={stopDrawing}
                        onMouseLeave={stopDrawing}
                        onTouchStart={startDrawing}
                        onTouchMove={draw}
                        onTouchEnd={stopDrawing}
                    />
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <button 
                        onClick={() => {
                            const ctx = canvasRef.current.getContext('2d');
                            ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
                            setHasDrawn(false);
                        }}
                        className="py-4 bg-gray-100/80 text-[#1C1C1E] rounded-apple-md font-black ios-tap"
                    >
                        다시 그리기
                    </button>
                    <button 
                        onClick={handleSave}
                        className="py-4 bg-[#007AFF] text-white rounded-apple-md font-black ios-tap shadow-lg shadow-blue-500/20"
                    >
                        서명 저장
                    </button>
                </div>
            </div>
        </div>
    );
};

// ────────────────────────────────────────────────────────────────
// 교사 휴대폰 화면 (교사 계정, 또는 관리자가 휴대폰 세로 화면으로 들어온 경우)
//  · 감독 서명 / 실시간 출석 현황(QR 입·퇴실) / 학습 랭킹(확정 기록 기준)
//  · 예약 방식은 QR 키오스크 입·퇴실로 바뀌어 '학생 좌석 예약'은 없앴습니다. (예전 예약 데이터는 DB에 그대로 남아 있음)
// ────────────────────────────────────────────────────────────────
const TeacherMobileView = ({ onLogout, currentUser }) => {
    const [currentView, setCurrentView] = useState('menu');   // menu / supervision / attendance / ranking
    const [loading, setLoading] = useState(true);
    const [todayAssignments, setTodayAssignments] = useState([]);
    const [selectedTeacher, setSelectedTeacher] = useState(null);
    const [showSignPad, setShowSignPad] = useState(false);
    const [zones, setZones] = useState([]);
    const [selectedZoneId, setSelectedZoneId] = useState(null);
    const [selectedDate, setSelectedDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [schoolName, setSchoolName] = useState('');

    useEffect(() => {
        (async () => {
            const { data: zoneData } = await supabase.from('zones').select('*').eq('is_active', true).order('created_at', { ascending: true });
            if (zoneData?.length) {
                setZones(zoneData);
                setSelectedZoneId(zoneData[0].id);
            }
            const { data } = await fetchSchoolInfoRow();
            if (data?.value?.name_en) setSchoolName(data.value.name_en);
            setLoading(false);
        })();
    }, []);

    useEffect(() => {
        fetchSupervisionData();
    }, [selectedDate]); // eslint-disable-line react-hooks/exhaustive-deps

    const fetchSupervisionData = async () => {
        const { data } = await supabase
            .from('supervision_assignments')
            .select('*')
            .eq('date', selectedDate);
        if (data) setTodayAssignments(data);
    };

    const handleSignatureSave = async (blob) => {
        const fileName = `sig_duty_${selectedTeacher.id}_${Date.now()}.png`;
        const { error: uploadError } = await supabase.storage
            .from('sca-signatures')
            .upload(fileName, blob, { contentType: 'image/png' });

        if (uploadError) return alert('이미지 저장 오류');

        const { data: { publicUrl } } = supabase.storage.from('sca-signatures').getPublicUrl(fileName);
        const { error: updateError } = await supabase
            .from('supervision_assignments')
            .update({ signature_url: publicUrl })
            .eq('id', selectedTeacher.id);

        if (!updateError) {
            setShowSignPad(false);
            fetchSupervisionData();
        }
    };

    const handleLogout = () => { if (onLogout) onLogout(); };

    const TITLES = { attendance: '실시간 출석 현황', ranking: '학습 랭킹', supervision: '감독 서명' };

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
                <button onClick={() => setCurrentView('supervision')} className="mobile-menu-btn">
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

    const renderSupervisionView = () => (
        <main className="flex-1 flex flex-col h-full overflow-hidden" style={{ padding: '0 1rem 1rem 1rem' }}>
            <div className="pt-2">
                <DateSessionSelector
                    selectedDate={selectedDate}
                    onDateChange={(date) => setSelectedDate(date)}
                    sessions={[]}
                    activeSessionId={null}
                    onSessionChange={() => {}}
                    zones={zones}
                    selectedZoneId={selectedZoneId}
                    onZoneChange={setSelectedZoneId}
                    showSessions={false}
                />
            </div>
            <div className="flex-1 flex flex-col gap-4 h-full overflow-y-auto pb-6 pt-2">
                {todayAssignments.map((assign) => (
                    <div key={assign.id} className="flex-1 min-h-[300px] bg-white rounded-[32px] p-6 border border-gray-100 shadow-xs flex flex-col items-center justify-center">
                        <div className="flex flex-col items-center gap-4 w-full">
                            <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center shadow-inner">
                                <User className="w-8 h-8 text-[#8E8E93]" />
                            </div>
                            <div className="text-center">
                                <h3 className="text-lg font-black text-[#1C1C1E]">{assign.supervisor_name} 선생님</h3>
                                {assign.signature_url ? (
                                    <p className="mt-1.5 text-xs font-bold text-emerald-500 flex items-center justify-center gap-1.5">
                                        <Check className="w-4 h-4" /> 감독교사 서명 완료
                                    </p>
                                ) : (
                                    <p className="mt-1.5 text-xs font-bold text-[#FF9500]">감독 확인 서명이 필요합니다</p>
                                )}
                            </div>
                            {!assign.signature_url && (
                                <button onClick={() => { setSelectedTeacher(assign); setShowSignPad(true); }} className="w-full py-5 bg-[#007AFF] text-white rounded-2xl text-base font-black mobile-tap-feedback shadow-lg shadow-blue-100">
                                    서명하기
                                </button>
                            )}
                            {assign.signature_url && (
                                <div className="w-full bg-gray-50 rounded-2xl p-4 flex items-center justify-center border border-dashed border-gray-200 min-h-[100px]">
                                    <img src={assign.signature_url} alt="Signature" className="max-h-16 opacity-60 object-contain" />
                                </div>
                            )}
                        </div>
                    </div>
                ))}
                {todayAssignments.length === 0 && (
                    <div className="flex-1 bg-white rounded-[32px] border border-dashed border-gray-200 text-gray-400 text-center flex items-center justify-center p-6">
                        <p className="text-base font-bold">이 날 배정된 감독 교사가 없습니다.</p>
                    </div>
                )}
            </div>
        </main>
    );

    return (
        <div className="mobile-dashboard-container h-[100dvh] overflow-hidden flex flex-col">
            {renderHeader()}
            {loading ? <div className="flex-1 flex items-center justify-center"><p className="text-sm font-bold text-gray-400">로딩 중...</p></div> : (
                <>
                    {currentView === 'menu' && renderMenuView()}
                    {currentView === 'supervision' && renderSupervisionView()}
                    {currentView === 'attendance' && <div className="flex-1 overflow-y-auto"><LivePresence mobile /></div>}
                    {currentView === 'ranking' && (
                        <div className="flex-1 overflow-y-auto p-4 pb-16 bg-gray-50/50">
                            <StudyRanking mode="staff" title="학습 랭킹 (공부 시간)" />
                        </div>
                    )}
                </>
            )}
            {showSignPad && <SignaturePad teacherName={selectedTeacher?.supervisor_name} onSave={handleSignatureSave} onCancel={() => setShowSignPad(false)} />}
        </div>
    );
};

export default TeacherMobileView;
