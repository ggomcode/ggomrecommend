import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import YearResetCard from './YearResetCard';
import OpenChatSettingsCard from './OpenChatSettingsCard';
import { loadTeacherGroup, saveTeacherGroup } from '../../lib/teacherGroup';
import {
    Save, MapPin, Navigation, Radius, AlertCircle,
    CheckCircle2, School, Clock, ListRestart,
    PlusCircle, Edit, Trash2, Layout, Settings,
    ChevronRight, Info, Plus, Check, Users
} from 'lucide-react';

// 교사 그룹 사용 여부: 켜면 교사(학번 t+내선번호)도 등록·이용할 수 있고, 교사 관련 표시·필터가 보임
function TeacherGroupCard() {
    const [on, setOn] = useState(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => { loadTeacherGroup().then(setOn).catch(() => setOn(false)); }, []);
    const toggle = async () => {
        const next = !on;
        if (!next && !window.confirm('교사 그룹을 끌까요?\n끄면 교사 이용자(t로 시작하는 학번)는 입실·로그인할 수 없고, 화면에서 교사 표시가 사라집니다. (등록된 교사 명단은 지워지지 않습니다)')) return;
        setBusy(true);
        try { await saveTeacherGroup(next); setOn(next); } catch (e) { alert('저장하지 못했습니다: ' + e.message); }
        setBusy(false);
    };
    return (
        <section className="space-y-4">
            <div className="flex items-center gap-3">
                <Users className="w-5 h-5 text-ios-indigo" />
                <h3 className="text-lg font-black text-ios-ink">교사 그룹</h3>
            </div>
            <div className="bg-gray-50/50 border border-gray-100 rounded-2xl p-6 flex items-start justify-between gap-6">
                <div className="space-y-1.5">
                    <p className="text-sm font-black text-ios-ink">교사도 학습 공간을 이용합니다</p>
                    <p className="text-xs font-bold text-ios-gray leading-relaxed">
                        켜면 학생 명단 엑셀에 교사를 함께 올릴 수 있습니다. 학번은 <b className="text-ios-ink">t + 내선번호</b>(예: t731),
                        전화번호는 휴대폰 또는 <b className="text-ios-ink">내선형(0XX-XXX-XXXX)</b>으로 적습니다.<br />
                        교사는 학부모 동의가 없고, 학년 대신 '교사' 묶음으로 표시됩니다. 끄면 교사 관련 표시·입력이 모두 숨겨집니다.
                    </p>
                </div>
                <button onClick={toggle} disabled={on === null || busy} aria-pressed={!!on}
                    className={`relative shrink-0 w-12 h-7 rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-ios-indigo' : 'bg-gray-300'}`}>
                    <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
                </button>
            </div>
        </section>
    );
}

const SystemSettings = () => {
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(null);
    const [success, setSuccess] = useState(false);

    // GPS & Safety States
    const [gpsSettings, setGpsSettings] = useState({
        points: [{ lat: 37.5665, lng: 126.9780, name: '기본 지점' }],
        radius: 100,
        enabled: true
    });

    // Simple setter for global state
    const updateGpsSettings = (newSettings) => {
        setGpsSettings(newSettings);
    };

    useEffect(() => {
        fetchInitialData();
    }, []);


    const fetchInitialData = async () => {
        setLoading(true);
        try {
            // GPS Config (Global) - 학교명/카페 이름은 ggomsuite 환경설정에서 관리
            const { data: gpsData, error: gpsError } = await supabase.from('configs').select('*').eq('key', 'gps_settings').maybeSingle();
            if (gpsError && gpsError.code !== 'PGRST116') throw gpsError;

            if (gpsData?.value) {
                // 위도·경도 한 점으로만 저장된 설정도 점 목록으로 읽음
                if (gpsData.value.points) {
                    setGpsSettings({
                        ...gpsData.value,
                        enabled: gpsData.value.enabled !== undefined ? gpsData.value.enabled : true
                    });
                } else if (gpsData.value.lat) {
                    setGpsSettings({
                        points: [{ lat: gpsData.value.lat, lng: gpsData.value.lng, name: '기본 지점' }],
                        radius: gpsData.value.radius || 100,
                        enabled: true
                    });
                }
            }
        } catch (err) {
            console.error('Error fetching initial data:', err);
            setError('데이터를 불러오는 중 오류가 발생했습니다.');
        } finally {
            setLoading(false);
        }
    };





    const handleSaveAll = async () => {
        setSaving(true);
        setError(null);
        setSuccess(false);

        try {
            // GPS Settings (Global) - 학교명/카페 이름은 ggomsuite 환경설정에서 관리
            const { error: gError } = await supabase.from('configs').upsert({
                key: 'gps_settings',
                value: gpsSettings
            });
            if (gError) throw gError;


            setSuccess(true);
            setTimeout(() => setSuccess(false), 2000);
        } catch (err) {
            console.error('Save error:', err);
            setError('저장 중 오류가 발생했습니다: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="h-full flex flex-col items-center justify-center bg-white rounded-t-sm">
                <div className="w-10 h-10 border-4 border-ios-indigo/20 border-t-ios-indigo rounded-full animate-spin mb-4" />
                <p className="text-sm font-bold text-ios-gray">설정 데이터를 불러오는 중...</p>
            </div>
        );
    }

    return (
        <div className="bg-white rounded-t-sm h-full flex flex-col overflow-hidden animate-spring-up">
            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-8 pb-32">
                <div className="max-w-4xl mx-auto space-y-12">

                    {/* Header Summary */}
                    <div className="flex items-center justify-between bg-gray-50/50 p-6 rounded-2xl border border-gray-100">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-xl bg-ios-ink flex items-center justify-center shadow-lg">
                                <Settings className="w-6 h-6 text-white" />
                            </div>
                            <div>
                                <h2 className="text-2xl font-black text-ios-ink tracking-tight">환경 설정</h2>
                                <p className="text-sm text-ios-gray font-bold">오픈채팅방 안내, 교사 그룹, 출석 인증 안전 반경(GPS), 학년도 초기화를 관리합니다.</p>
                            </div>
                        </div>
                        {error && (
                            <div className="flex items-center gap-2 bg-ios-rose/10 px-4 py-2 rounded-lg border border-ios-rose/20 text-ios-rose font-bold text-xs animate-shake">
                                <AlertCircle className="w-4 h-4" /> {error}
                            </div>
                        )}
                    </div>

                    {/* 학교명·스터디카페 이름은 ggomsuite 통합 시스템 설정 → 환경 설정에서 관리 */}

                    {/* 카카오톡 오픈채팅방 안내 (QR 첫 이용 학생, 동의 화면 전) */}
                    <OpenChatSettingsCard />

                    {/* 교사 그룹 사용 여부 */}
                    <TeacherGroupCard />

                    {/* Global GPS & Safety */}
                    <section className="space-y-6 animate-fade-in">
                        <div className="flex items-center gap-3 mb-2">
                            <Navigation className="w-5 h-5 text-ios-rose" />
                            <h3 className="text-lg font-black text-ios-ink">출석 인증 안전 반경</h3>
                        </div>
                        <div className="bg-gray-50/50 p-6 rounded-2xl border border-gray-100 space-y-8">
                            <div className="flex items-start gap-3 p-4 bg-ios-amber/5 border border-ios-amber/10 rounded-xl">
                                <Info className="w-4 h-4 text-ios-amber mt-0.5" />
                                <div className="space-y-1">
                                    <p className="text-xs text-ios-amber font-bold leading-relaxed">
                                        출석 인증을 위해 여러 개의 GPS 인증 지점을 등록할 수 있습니다.<br />
                                        ※ 이 설정은 모든 학습 공간(Zone)에 공통으로 적용됩니다.
                                    </p>
                                    <div className="flex items-center gap-3 pt-2 mt-2 border-t border-ios-amber/10">
                                        <button
                                            onClick={() => updateGpsSettings({ ...gpsSettings, enabled: !gpsSettings.enabled })}
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-hidden ${gpsSettings.enabled ? 'bg-ios-indigo' : 'bg-gray-200'}`}
                                        >
                                            <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${gpsSettings.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                                        </button>
                                        <span className={`text-xs font-black ${gpsSettings.enabled ? 'text-ios-indigo' : 'text-gray-400'}`}>
                                            {gpsSettings.enabled ? '인증 안전 반경 활성화됨' : '인증 안전 반경 비활성 (전체 허용)'}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-4">
                                <div className="flex items-center justify-between">
                                    <label className="text-10 font-black text-ios-gray uppercase tracking-widest flex items-center gap-1.5 ml-1">인증 반경 설정</label>
                                </div>
                                <div className="flex items-center gap-3">
                                    <Radius className="w-5 h-5 text-ios-indigo" />
                                    <div className="flex-1">
                                        <input
                                            type="number"
                                            value={gpsSettings.radius || 100}
                                            onChange={(e) => updateGpsSettings({ ...gpsSettings, radius: parseInt(e.target.value) })}
                                            className="w-full bg-white border border-gray-100 rounded-xl px-4 py-3 text-sm font-bold text-ios-ink outline-hidden focus:ring-1 focus:ring-ios-indigo transition-all"
                                            placeholder="허용 반경 (m)"
                                        />
                                    </div>
                                    <span className="text-xs font-bold text-ios-gray">미터(m)</span>
                                </div>
                            </div>

                            <div className="space-y-4">
                                <div className="flex items-center justify-between">
                                    <label className="text-10 font-black text-ios-gray uppercase tracking-widest flex items-center gap-1.5 ml-1">
                                        인증 지점 관리 ({gpsSettings.points?.length || 0}개)
                                    </label>
                                    {(!gpsSettings.points || gpsSettings.points.length < 10) && (
                                        <button
                                            onClick={() => {
                                                const newPoints = [...(gpsSettings.points || [])];
                                                newPoints.push({ lat: 37.5665, lng: 126.9780, name: `지점 ${newPoints.length + 1}` });
                                                updateGpsSettings({ ...gpsSettings, points: newPoints });
                                            }}
                                            className="text-10 font-bold text-ios-indigo hover:bg-ios-indigo/10 px-2 py-1 rounded-sm transition-colors"
                                        >
                                            + 지점 추가
                                        </button>
                                    )}
                                </div>

                                <div className="space-y-3">
                                    {gpsSettings.points?.map((point, idx) => (
                                        <div key={idx} className="bg-white p-4 rounded-xl border border-gray-200 shadow-xs relative group">
                                            <div className="flex items-center gap-3 mb-3">
                                                <MapPin className="w-4 h-4 text-ios-rose" />
                                                <input
                                                    type="text"
                                                    value={point.name || `지점 ${idx + 1}`}
                                                    onChange={(e) => {
                                                        const newPoints = [...gpsSettings.points];
                                                        newPoints[idx].name = e.target.value;
                                                        updateGpsSettings({ ...gpsSettings, points: newPoints });
                                                    }}
                                                    className="text-sm font-black text-ios-ink border-none p-0 focus:ring-0 w-32 bg-transparent"
                                                    placeholder="지점 이름"
                                                />
                                                {gpsSettings.points.length > 1 && (
                                                    <button
                                                        onClick={() => {
                                                            const newPoints = gpsSettings.points.filter((_, i) => i !== idx);
                                                            updateGpsSettings({ ...gpsSettings, points: newPoints });
                                                        }}
                                                        className="ml-auto p-1.5 text-gray-300 hover:text-ios-rose hover:bg-red-50 rounded-lg transition-colors"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                            <div className="grid grid-cols-2 gap-3">
                                                <div>
                                                    <label className="text-9 text-gray-400 font-bold mb-1 block">위도 (Latitude)</label>
                                                    <input
                                                        type="number" step="0.000001"
                                                        value={point.lat}
                                                        onChange={(e) => {
                                                            const newPoints = [...gpsSettings.points];
                                                            newPoints[idx].lat = parseFloat(e.target.value);
                                                            updateGpsSettings({ ...gpsSettings, points: newPoints });
                                                        }}
                                                        className="w-full bg-gray-50/50 border border-gray-100 rounded-lg px-3 py-2 text-xs font-bold font-mono text-ios-ink focus:bg-white focus:border-ios-indigo transition-all"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-9 text-gray-400 font-bold mb-1 block">경도 (Longitude)</label>
                                                    <input
                                                        type="number" step="0.000001"
                                                        value={point.lng}
                                                        onChange={(e) => {
                                                            const newPoints = [...gpsSettings.points];
                                                            newPoints[idx].lng = parseFloat(e.target.value);
                                                            updateGpsSettings({ ...gpsSettings, points: newPoints });
                                                        }}
                                                        className="w-full bg-gray-50/50 border border-gray-100 rounded-lg px-3 py-2 text-xs font-bold font-mono text-ios-ink focus:bg-white focus:border-ios-indigo transition-all"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* 학년도 초기화 (따로 실행, 아래 저장 버튼과 무관) */}
                    <YearResetCard />

                </div>
            </div>

            {/* Sticky Bottom Save Bar */}
            <div className="flex-none p-6 border-t border-gray-100 bg-white/80 backdrop-blur-xl z-20">
                <div className="max-w-4xl mx-auto flex items-center gap-4">
                    <button
                        onClick={handleSaveAll}
                        disabled={saving}
                        className={`flex-1 py-5 rounded-2xl font-black text-base flex items-center justify-center gap-3 transition-all ios-tap shadow-lg ${success
                                ? 'bg-ios-ink text-white'
                                : 'bg-ios-ink text-white hover:bg-gray-800'
                            }`}
                    >
                        {saving ? (
                            <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                        ) : success ? (
                            <><CheckCircle2 className="w-5 h-5" /> 모든 설정 저장 완료</>
                        ) : (
                            <><Save className="w-5 h-5" /> 변경 사항 안전하게 저장하기</>
                        )}
                    </button>
                    {success && (
                        <div className="bg-ios-emerald/10 text-ios-emerald px-6 py-5 rounded-2xl font-black text-sm animate-fade-in flex items-center gap-2">
                            <Check className="w-4 h-4" /> 완벽합니다!
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default SystemSettings;
