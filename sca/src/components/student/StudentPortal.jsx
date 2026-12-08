import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Home, CalendarDays, Trophy, LogOut, RefreshCw, Armchair, Clock, CheckCircle2, AlertTriangle, ChevronLeft, ChevronRight, PenLine, QrCode } from 'lucide-react';
import { format, startOfWeek, startOfMonth, endOfMonth, startOfWeek as sow, endOfWeek, eachDayOfInterval, addMonths, subMonths, isSameMonth } from 'date-fns';
import { ko } from 'date-fns/locale';
import { supabase } from '../../lib/supabase';
import { fetchSchoolInfoRow } from '../../lib/branding';
import StudyRanking from '../common/StudyRanking';

// ────────────────────────────────────────────────────────────────
// 학생·학부모 화면 (QR 입·퇴실 방식)
//  · 홈: 지금 입실 상태, 오늘 세션 일정, 오늘 출결, 이번 주·이번 달 공부 시간, 오늘 학습 계획
//  · 출결 달력: 날짜별 유효·지각·조퇴·무효와 공부 시간
//  · 랭킹: 상위 10명(이름 일부 가림) + 내 순위
//  · 학부모(parent)는 같은 내용을 읽기 전용으로 봄
//  · 데이터는 sca.student_overview (학생 id + 학번 + 휴대폰 번호로 본인 확인)
// ────────────────────────────────────────────────────────────────
const schoolYearOf = (d = new Date()) => (d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const hm = (iso) => (iso ? format(new Date(iso), 'HH:mm') : '');
const hoursText = (min) => {
    const m = Math.round(Number(min) || 0);
    if (m <= 0) return '0분';
    const h = Math.floor(m / 60);
    return h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
};

// 하루 판정 요약: 무효 > 지각·조퇴 > 유효
function dayStatus(list) {
    if (!list?.length) return null;
    if (list.some((r) => !r.is_valid)) return { label: '무효 있음', dot: 'bg-red-500', cls: 'bg-red-50 text-red-700' };
    if (list.some((r) => r.is_late || r.is_early_leave)) return { label: list.some((r) => r.is_late) ? '지각' : '조퇴', dot: 'bg-amber-500', cls: 'bg-amber-50 text-amber-800' };
    return { label: '출석', dot: 'bg-ios-emerald', cls: 'bg-ios-emerald/10 text-ios-emerald' };
}

function rowBadges(r) {
    const out = [];
    if (r.last_check_out == null && !r.invalid_reason) out.push({ t: '재실 중', c: 'bg-ios-indigo/10 text-ios-indigo' });
    else if (r.is_valid) out.push({ t: '유효', c: 'bg-ios-emerald/10 text-ios-emerald' });
    else out.push({ t: r.invalid_reason === 'out_of_window' ? '시간 밖 입·퇴실(무효)' : '퇴실 누락(무효)', c: 'bg-red-100 text-red-700' });
    if (r.is_late) out.push({ t: '지각', c: 'bg-amber-100 text-amber-800' });
    if (r.is_early_leave) out.push({ t: '조퇴', c: 'bg-amber-100 text-amber-800' });
    return out;
}

function windowStatus(w, now) {
    if (now < Date.parse(w.entry_open)) return { label: '예정', cls: 'bg-gray-100 text-ios-gray' };
    if (now < Date.parse(w.core_start || w.group_start)) return { label: '입실 가능', cls: 'bg-ios-indigo/10 text-ios-indigo' };
    if (now <= Date.parse(w.group_end)) return { label: '진행 중', cls: 'bg-ios-emerald/10 text-ios-emerald' };
    return { label: '종료', cls: 'bg-gray-100 text-ios-gray' };
}

export default function StudentPortal({ currentUser, onLogout, parent = false }) {
    const [tab, setTab] = useState('home');
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [schoolName, setSchoolName] = useState('');
    const [month, setMonth] = useState(new Date());
    const [pickedDay, setPickedDay] = useState(null);
    const [plan, setPlan] = useState('');
    const [planSaved, setPlanSaved] = useState('');
    const [savingPlan, setSavingPlan] = useState(false);
    const [now, setNow] = useState(Date.now());

    const year = schoolYearOf();
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const studentId = currentUser?.id;
    const studentCode = currentUser?.student_id || currentUser?.username;

    const load = useCallback(async () => {
        setLoading(true);
        const { data: d, error: e } = await supabase.rpc('student_overview', {
            p_student_id: studentId,
            p_student_code: studentCode,
            p_phone: currentUser?.phone_number || '',
            p_from: `${year - 1}-03-01`,   // 지난 학년도까지 (달력에서 이전 달 보기)
            p_to: todayStr,
        });
        setLoading(false);
        if (e) { setError(e.message); return; }
        setError('');
        setData(d);
        setNow(Date.now());
    }, [studentId, studentCode, currentUser?.phone_number, year, todayStr]);

    useEffect(() => {
        load();
        fetchSchoolInfoRow().then(({ data: s }) => setSchoolName(s?.value?.name_en || s?.value?.name || '')).catch(() => {});
        const id = setInterval(load, 60 * 1000);
        return () => clearInterval(id);
    }, [load]);

    // 오늘 학습 계획 (study_plans)
    useEffect(() => {
        if (!studentId) return;
        supabase.from('study_plans').select('content').eq('student_id', studentId).eq('date', todayStr).order('created_at', { ascending: false })
            .then(({ data: plans }) => {
                const text = (plans || []).map((p) => p.content).filter(Boolean).join('\n');
                setPlan(text);
                setPlanSaved(text);
            });
    }, [studentId, todayStr]);

    const savePlan = async () => {
        setSavingPlan(true);
        await supabase.from('study_plans').delete().eq('student_id', studentId).eq('date', todayStr);
        const text = plan.trim();
        const { error: e } = text
            ? await supabase.from('study_plans').insert([{ student_id: studentId, date: todayStr, content: text }])
            : { error: null };
        setSavingPlan(false);
        if (e) return alert('저장하지 못했습니다: ' + e.message);
        setPlanSaved(text);
    };

    // 날짜별 묶음 (확정 기록 + 오늘)
    const byDate = useMemo(() => {
        const m = {};
        (data?.days || []).forEach((r) => { (m[r.date] = m[r.date] || []).push(r); });
        const todayDone = (data?.today || []).filter((r) => r.last_check_out || r.invalid_reason);
        if (todayDone.length) m[todayStr] = todayDone;
        return m;
    }, [data, todayStr]);

    const sumMinutes = (from) => Object.entries(byDate)
        .filter(([d]) => d >= from && d <= todayStr)
        .reduce((s, [, list]) => s + list.filter((r) => r.is_valid).reduce((a, r) => a + Number(r.study_minutes || 0), 0), 0);
    const weekMin = sumMinutes(format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd'));
    const monthMin = sumMinutes(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
    const weekDays = Object.keys(byDate).filter((d) => d >= format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd') && byDate[d].some((r) => r.is_valid)).length;

    const s = data?.student;
    const open = data?.open_visit;
    const who = parent ? `${s?.name || currentUser?.name || ''} 학생` : `${s?.name || currentUser?.name || ''}`;

    // 퇴실 누락 스트라이크
    const strike = data?.strike;
    const md = (d) => (d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : '');
    const strikeBanner = strike && strike.strikes > 0 && (
        <div className={`rounded-2xl p-4 flex gap-3 ${strike.banned ? 'bg-red-600 text-white' : 'bg-red-50 border-2 border-red-300 text-red-800'}`}>
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <div className="space-y-1">
                <p className="text-sm font-black">
                    {strike.banned
                        ? `이용 제한 중 · ${md(strike.banned_until)}까지 입실할 수 없습니다`
                        : `퇴실 누락 스트라이크 ${strike.strikes}/${strike.limit}회`}
                </p>
                <p className="text-xs font-bold opacity-90 leading-relaxed">
                    이번 운영 기간({strike.period_name}) 퇴실 QR을 안 찍은 날: {(strike.dates || []).map(md).join(', ')}.
                    {strike.banned
                        ? ' 사정이 있었다면 담당 선생님께 말씀드리세요.'
                        : strike.strikes >= strike.limit
                            ? ` ${md(strike.banned_from)}부터 이번 운영 기간 동안 이용이 제한됩니다.`
                            : ` ${strike.limit}회가 되면 다음 날부터 이번 운영 기간 동안 이용이 제한됩니다.`}
                </p>
            </div>
        </div>
    );

    // ── 홈 ──
    const renderHome = () => (
        <div className="space-y-4">
            {strikeBanner}
            {/* 지금 상태 */}
            <div className={`rounded-3xl p-5 ${open ? 'bg-ios-indigo text-white' : 'bg-white border border-gray-100'}`}>
                {open ? (
                    <>
                        <p className="text-xs font-black opacity-80">지금 {open.zone_name || '스터디카페'}에서 공부 중</p>
                        <p className="text-3xl font-black mt-1 flex items-center gap-2"><Armchair className="w-7 h-7" /> {open.seat_label || '-'}</p>
                        <p className="text-sm font-bold mt-2 opacity-90">{hm(open.check_in_at)} 입실 · {Math.max(0, Math.round((now - Date.parse(open.check_in_at)) / 60000))}분째</p>
                        {!parent && (
                            <p className="text-xs font-black mt-3 bg-white/15 rounded-xl px-3 py-2">
                                나갈 때 꼭 태블릿 QR을 찍어 퇴실하세요. {hm(open.deadline)}까지 퇴실하지 않으면 무효가 됩니다.
                            </p>
                        )}
                    </>
                ) : (
                    <>
                        <p className="text-xs font-black text-ios-gray">지금 상태</p>
                        <p className="text-xl font-black text-[#1C1C1E] mt-1">
                            {(data?.today || []).some((r) => r.last_check_out) ? '오늘 공부를 마치고 퇴실했습니다' : '입실 전입니다'}
                        </p>
                        {!parent && (
                            <p className="text-xs font-bold text-ios-gray mt-2 flex items-center gap-1.5"><QrCode className="w-4 h-4" /> 입실·퇴실은 스터디카페 입구 태블릿의 QR을 휴대폰 카메라로 찍으면 됩니다.</p>
                        )}
                    </>
                )}
            </div>

            {/* 이번 주 / 이번 달 */}
            <div className="grid grid-cols-2 gap-3">
                <div className="bg-white border border-gray-100 rounded-2xl p-4">
                    <p className="text-[11px] font-black text-ios-gray">이번 주 공부 시간</p>
                    <p className="text-xl font-black text-[#1C1C1E] mt-1">{hoursText(weekMin)}</p>
                    <p className="text-[11px] font-bold text-ios-gray">{weekDays}일 출석</p>
                </div>
                <div className="bg-white border border-gray-100 rounded-2xl p-4">
                    <p className="text-[11px] font-black text-ios-gray">이번 달 공부 시간</p>
                    <p className="text-xl font-black text-[#1C1C1E] mt-1">{hoursText(monthMin)}</p>
                    <p className="text-[11px] font-bold text-ios-gray">{format(new Date(), 'M월')} 누적</p>
                </div>
            </div>

            {/* 오늘 세션 일정 */}
            <div className="bg-white border border-gray-100 rounded-2xl p-4 space-y-2">
                <p className="flex items-center gap-1.5 text-sm font-black text-[#1C1C1E]"><Clock className="w-4 h-4 text-ios-gray" /> 오늘 운영 시간 {data?.zone?.name ? `· ${data.zone.name}` : ''}</p>
                {(data?.windows || []).length === 0 ? (
                    <p className="text-xs font-bold text-ios-gray">오늘은 운영하지 않습니다.</p>
                ) : data.windows.map((w) => {
                    const st = windowStatus(w, now);
                    return (
                        <div key={w.name + w.group_start} className="flex items-center justify-between bg-gray-50 rounded-xl px-3 py-2.5">
                            <span className="text-sm font-black text-[#1C1C1E]">{w.name}{w.has_extension ? ' ★' : ''}</span>
                            <span className="flex items-center gap-2 text-xs font-bold text-ios-gray">
                                {hm(w.core_start)}~{hm(w.core_end)}
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${st.cls}`}>{st.label}</span>
                            </span>
                        </div>
                    );
                })}
                {(data?.windows || []).length > 0 && (
                    <p className="text-[11px] font-bold text-ios-gray">입실은 시작 2시간 10분 전부터, 퇴실은 끝난 뒤 10분까지 할 수 있습니다. ★는 특별 세션이 이어진 시간입니다.</p>
                )}
            </div>

            {/* 오늘 출결 */}
            {(data?.today || []).length > 0 && (
                <div className="bg-white border border-gray-100 rounded-2xl p-4 space-y-2">
                    <p className="flex items-center gap-1.5 text-sm font-black text-[#1C1C1E]"><CheckCircle2 className="w-4 h-4 text-ios-gray" /> 오늘 출결</p>
                    {data.today.map((r, i) => (
                        <div key={i} className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-black text-[#1C1C1E]">{r.group_name}</span>
                                <span className="text-xs font-bold text-ios-gray">{hm(r.first_check_in)} ~ {r.last_check_out ? hm(r.last_check_out) : '재실 중'}</span>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="flex flex-wrap gap-1">{rowBadges(r).map((b) => <span key={b.t} className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${b.c}`}>{b.t}</span>)}</span>
                                <span className="text-xs font-black text-[#1C1C1E]">{r.last_check_out ? hoursText(r.study_minutes) : ''}</span>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* 오늘 학습 계획 */}
            <div className="bg-white border border-gray-100 rounded-2xl p-4 space-y-2">
                <p className="flex items-center gap-1.5 text-sm font-black text-[#1C1C1E]"><PenLine className="w-4 h-4 text-ios-gray" /> 오늘 학습 계획</p>
                {parent ? (
                    <p className="text-sm font-bold text-[#1C1C1E] whitespace-pre-wrap">{planSaved || <span className="text-ios-gray">아직 작성하지 않았습니다.</span>}</p>
                ) : (
                    <>
                        <textarea value={plan} onChange={(e) => setPlan(e.target.value)} rows={3} placeholder="예: 수학 문제집 3단원, 영어 단어 50개"
                            className="w-full text-sm font-bold border border-gray-200 rounded-xl px-3 py-2 resize-none" />
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-ios-gray">학부모님 화면에도 보입니다.</span>
                            <button onClick={savePlan} disabled={savingPlan || plan.trim() === planSaved}
                                className="px-4 py-2 rounded-xl text-xs font-black text-white bg-[#1C1C1E] disabled:opacity-30">
                                {savingPlan ? '저장 중...' : plan.trim() === planSaved && planSaved ? '저장됨' : '저장'}
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );

    // ── 출결 달력 ──
    const renderCalendar = () => {
        const days = eachDayOfInterval({ start: sow(startOfMonth(month), { weekStartsOn: 0 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 0 }) });
        const monthKey = format(month, 'yyyy-MM');
        const monthRows = Object.entries(byDate).filter(([d]) => d.startsWith(monthKey));
        const mStats = monthRows.reduce((acc, [, list]) => {
            if (list.some((r) => r.is_valid)) acc.days += 1;
            list.forEach((r) => {
                if (r.is_valid) acc.min += Number(r.study_minutes || 0); else acc.invalid += 1;
                if (r.is_late) acc.late += 1;
                if (r.is_early_leave) acc.early += 1;
            });
            return acc;
        }, { days: 0, min: 0, late: 0, early: 0, invalid: 0 });
        const picked = pickedDay && byDate[pickedDay];

        return (
            <div className="space-y-4">
                <div className="flex items-center justify-between">
                    <button onClick={() => setMonth(subMonths(month, 1))} className="p-2 rounded-full hover:bg-gray-100"><ChevronLeft className="w-5 h-5" /></button>
                    <p className="text-lg font-black text-[#1C1C1E]">{format(month, 'yyyy년 M월')}</p>
                    <button onClick={() => setMonth(addMonths(month, 1))} disabled={isSameMonth(month, new Date())} className="p-2 rounded-full hover:bg-gray-100 disabled:opacity-20"><ChevronRight className="w-5 h-5" /></button>
                </div>

                <div className="grid grid-cols-4 gap-2 text-center">
                    {[['출석', `${mStats.days}일`], ['공부 시간', hoursText(mStats.min)], ['지각·조퇴', `${mStats.late}·${mStats.early}`], ['무효', `${mStats.invalid}`]].map(([k, v]) => (
                        <div key={k} className="bg-white border border-gray-100 rounded-xl py-2">
                            <p className="text-[10px] font-black text-ios-gray">{k}</p>
                            <p className="text-sm font-black text-[#1C1C1E]">{v}</p>
                        </div>
                    ))}
                </div>

                <div className="bg-white border border-gray-100 rounded-2xl p-2">
                    <div className="grid grid-cols-7 text-center text-[10px] font-black text-ios-gray mb-1">
                        {['일', '월', '화', '수', '목', '금', '토'].map((d, i) => <span key={d} className={i === 0 ? 'text-ios-rose' : i === 6 ? 'text-ios-indigo' : ''}>{d}</span>)}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                        {days.map((d) => {
                            const k = format(d, 'yyyy-MM-dd');
                            const list = byDate[k];
                            const st = dayStatus(list);
                            const mins = (list || []).filter((r) => r.is_valid).reduce((a, r) => a + Number(r.study_minutes || 0), 0);
                            const inMonth = isSameMonth(d, month);
                            return (
                                <button key={k} onClick={() => setPickedDay(list ? k : null)}
                                    className={`aspect-square rounded-xl flex flex-col items-center justify-center text-[11px] font-black ${!inMonth ? 'opacity-25' : ''} ${pickedDay === k ? 'ring-2 ring-ios-indigo' : ''} ${st ? st.cls : 'text-[#1C1C1E]'} ${k === todayStr ? 'border-2 border-ios-indigo' : ''}`}>
                                    {format(d, 'd')}
                                    {st && <span className="text-[8px] font-bold leading-tight">{mins ? `${Math.round(mins / 6) / 10}h` : st.label}</span>}
                                </button>
                            );
                        })}
                    </div>
                </div>
                <div className="flex items-center justify-center gap-3 text-[10px] font-bold text-ios-gray">
                    <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-ios-emerald inline-block" />출석</span>
                    <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />지각·조퇴</span>
                    <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" />무효 있음</span>
                    <span>· h = 공부 시간</span>
                </div>

                {picked && (
                    <div className="bg-white border border-gray-100 rounded-2xl p-4 space-y-2">
                        <p className="text-sm font-black text-[#1C1C1E]">{format(new Date(pickedDay), 'M월 d일 (EEE)', { locale: ko })}</p>
                        {picked.map((r, i) => (
                            <div key={i} className="bg-gray-50 rounded-xl px-3 py-2.5 space-y-1">
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-black text-[#1C1C1E]">{r.group_name}</span>
                                    <span className="text-xs font-bold text-ios-gray">{hm(r.first_check_in)} ~ {hm(r.last_check_out)}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="flex flex-wrap gap-1">{rowBadges(r).map((b) => <span key={b.t} className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${b.c}`}>{b.t}</span>)}</span>
                                    <span className="text-xs font-black text-[#1C1C1E]">{hoursText(r.study_minutes)}</span>
                                </div>
                            </div>
                        ))}
                        {picked.some((r) => !r.is_valid) && (
                            <p className="flex items-start gap-1.5 text-[11px] font-bold text-red-700"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> 무효는 입·퇴실 QR을 시간 안에 찍지 않은 경우입니다. 잘못된 기록이면 감독 선생님께 말씀드리세요.</p>
                        )}
                    </div>
                )}
                <p className="text-[11px] font-bold text-ios-gray text-center">공부 시간은 세션 시간 안에서만, 쉬는 시간을 빼고 계산합니다.</p>
            </div>
        );
    };

    const tabs = [
        { id: 'home', label: '홈', icon: Home },
        { id: 'calendar', label: '출결 달력', icon: CalendarDays },
        { id: 'ranking', label: '랭킹', icon: Trophy },
    ];

    return (
        <div className="h-[100dvh] flex flex-col bg-[#F2F2F7]">
            <header className="flex-none bg-white/90 backdrop-blur-xl border-b border-gray-100 px-5 py-3 flex items-center justify-between">
                <div className="min-w-0">
                    <p className="text-[10px] font-black text-ios-indigo tracking-widest">{schoolName || '스터디카페'}{parent ? ' · 학부모' : ''}</p>
                    <h1 className="text-lg font-black text-[#1C1C1E] truncate">{who}{s?.grade ? <span className="text-xs text-ios-gray font-bold ml-1.5">{s.grade}학년 {s.class}반 · {s.code}</span> : null}</h1>
                </div>
                <div className="flex items-center gap-1">
                    <button onClick={load} className="p-2 rounded-xl hover:bg-gray-100" title="새로고침"><RefreshCw className={`w-4 h-4 text-ios-gray ${loading ? 'animate-spin' : ''}`} /></button>
                    <button onClick={onLogout} className="p-2 rounded-xl bg-ios-rose/5 text-ios-rose" title="로그아웃"><LogOut className="w-4 h-4" /></button>
                </div>
            </header>

            <main className="flex-1 overflow-y-auto p-4 pb-28">
                {error ? (
                    <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-sm font-bold text-red-700 space-y-2">
                        <p>{error}</p>
                        <button onClick={onLogout} className="px-4 py-2 rounded-xl text-xs font-black text-white bg-red-600">다시 로그인</button>
                    </div>
                ) : !data ? (
                    <p className="text-sm font-bold text-ios-gray text-center py-16">불러오는 중...</p>
                ) : tab === 'home' ? renderHome()
                    : tab === 'calendar' ? renderCalendar()
                        : <StudyRanking mode="student" studentId={studentId} studentCode={studentCode} title={parent ? '공부 시간 랭킹 (자녀 순위)' : '공부 시간 랭킹'} />}
            </main>

            <nav className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-xl border-t border-gray-100 flex justify-around pb-[env(safe-area-inset-bottom)]">
                {tabs.map((t) => (
                    <button key={t.id} onClick={() => setTab(t.id)} className={`flex flex-col items-center gap-0.5 py-2.5 w-24 ${tab === t.id ? 'text-ios-indigo' : 'text-gray-300'}`}>
                        <t.icon className="w-6 h-6" />
                        <span className="text-[10px] font-black">{t.label}</span>
                    </button>
                ))}
            </nav>
        </div>
    );
}
