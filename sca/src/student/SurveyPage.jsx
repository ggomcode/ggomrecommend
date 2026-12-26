import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, CalendarDays, ClipboardList } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { isTeacherCode, gradeKeyOf } from '../lib/teacherGroup';
import { getCachedBranding, loadBranding, DEFAULT_CAFE_NAME } from '../lib/branding';

// ────────────────────────────────────────────────────────────────
// 특정일 참가 사전조사 (주소: /<repo>/sca/?survey=토큰) — 참고용, 출석에는 반영하지 않음
//   학년 → 반 → 번호 선택 (이름은 가려서 보임) → 이름·휴대폰 11자리 확인 → 참가할 세션(여러 개) 또는 참가 안 함 저장
//   마감 전까지 다시 들어와 고칠 수 있음
// ────────────────────────────────────────────────────────────────

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const dateKo = (ymd) => {
    if (!ymd) return '';
    const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00+09:00`);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`;
};
const dateTimeKo = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    const k = new Date(d.getTime() + 9 * 3600 * 1000);
    return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`;
};
const autoHyphen = (v) => {
    const d = v.replace(/[^0-9]/g, '').slice(0, 11);
    if (d.length === 10 && !d.startsWith('01')) return d.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');   // 내선형 0XX-XXX-XXXX (교사)
    return d.replace(/^(\d{0,3})(\d{0,4})(\d{0,4})$/g, '$1-$2-$3').replace(/(-{1,2})$/g, '');
};
const selCls = 'w-full appearance-none bg-white border border-gray-200 rounded-xl pl-3 pr-9 py-3 text-base font-bold min-w-24';

function ErrorBox({ text }) {
    if (!text) return null;
    return (
        <div role="alert" className="flex items-start gap-2 bg-red-50 border-2 border-red-500 rounded-xl p-3">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
            <p className="text-sm font-black text-red-700">{text}</p>
        </div>
    );
}

export default function SurveyPage({ token }) {
    const [brand, setBrand] = useState(getCachedBranding());
    const [info, setInfo] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [grade, setGrade] = useState('');
    const [klass, setKlass] = useState('');
    const [code, setCode] = useState('');
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [me, setMe] = useState(null);          // 본인 확인 결과
    const [attend, setAttend] = useState(null);  // true / false
    const [choices, setChoices] = useState([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        loadBranding().then(setBrand).catch(() => {});
        supabase.rpc('survey_info', { p_token: token }).then(({ data, error: e }) => {
            if (e) { setLoadError(e.message); return; }
            setInfo(data);
        });
    }, [token]);

    const roster = info?.roster || [];
    // 학년 묶음: 학생은 학번 첫 자리, 교사(t…)는 '교사' 묶음 — 교사는 교사 그룹을 켰을 때만 서버가 명단에 넣음
    const grades = useMemo(() => [...new Set(roster.map((r) => gradeKeyOf(r.code)))].sort((a, b) => (a === 't') - (b === 't') || a.localeCompare(b)), [roster]);
    const classes = useMemo(() => [...new Set(roster.filter((r) => gradeKeyOf(r.code) === grade).map((r) => r.code.slice(1, 3)))].sort(), [roster, grade]);
    const numbers = useMemo(() => roster.filter((r) => gradeKeyOf(r.code) === grade && r.code.slice(1, 3) === klass), [roster, grade, klass]);
    const teachers = useMemo(() => roster.filter((r) => isTeacherCode(r.code)), [roster]);
    const picked = roster.find((r) => r.code === code);
    const pickedTeacher = !!picked && isTeacherCode(picked.code);

    const identify = async (e) => {
        e.preventDefault();
        setError('');
        if (!code) { setError(grade === 't' ? '이름을 고르세요.' : '학년·반·번호를 고르세요.'); return; }
        if (!name.trim()) { setError('이름을 입력하세요.'); return; }
        const pl = phone.replace(/\D/g, '').length;
        if (pickedTeacher ? (pl < 9 || pl > 11) : pl !== 11) { setError(pickedTeacher ? '등록한 전화번호를 입력하세요.' : '휴대폰 번호 11자리를 입력하세요.'); return; }
        setBusy(true);
        const { data, error: e2 } = await supabase.rpc('survey_identify', {
            p_token: token, p_code: code, p_name: name.normalize('NFC').trim(), p_phone: phone.replace(/\D/g, ''),
        });
        setBusy(false);
        if (e2) { setError(e2.message); return; }
        setMe(data);
        setAttend(data.answered ? data.attend : null);
        setChoices(data.choices || []);
    };

    const save = async () => {
        setError('');
        if (attend === null) { setError('참가 여부를 고르세요.'); return; }
        if (attend && choices.length === 0) { setError('참가할 세션을 하나 이상 고르세요.'); return; }
        setBusy(true);
        const { error: e } = await supabase.rpc('survey_submit', {
            p_token: token, p_code: code, p_name: name.normalize('NFC').trim(), p_phone: phone.replace(/\D/g, ''),
            p_attend: attend, p_choices: attend ? choices : [],
        });
        setBusy(false);
        if (e) { setError(e.message); return; }
        setSaved(true);
    };

    const toggle = (key) => setChoices((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));
    const cafe = brand.cafeName || DEFAULT_CAFE_NAME;

    const shell = (children) => (
        <div className="min-h-dvh bg-ios-gray-6 py-4">
            <div className="max-w-md mx-auto px-3 space-y-3">
                <div className="bg-white rounded-3xl p-5 shadow-sm">
                    <p className="text-xs font-black text-ios-amber flex items-center gap-1"><ClipboardList className="w-4 h-4" /> {cafe} 참가 사전조사</p>
                    {info && (
                        <>
                            <h1 className="text-lg font-black text-ios-ink leading-snug mt-1">{info.title}</h1>
                            <p className="text-base font-black text-ios-indigo mt-2 flex items-center gap-1.5"><CalendarDays className="w-5 h-5" /> {dateKo(info.survey_date)}</p>
                            {info.message && <p className="text-sm font-bold text-ios-gray mt-2 whitespace-pre-wrap leading-relaxed">{info.message}</p>}
                            <p className="text-11 font-bold text-ios-gray mt-2">응답 마감: {dateTimeKo(info.deadline)} · 참고용 조사이며 출석에는 반영되지 않습니다.</p>
                        </>
                    )}
                </div>
                {children}
            </div>
        </div>
    );

    if (loadError) return shell(<div className="bg-white rounded-3xl p-5 shadow-sm"><ErrorBox text={loadError} /></div>);
    if (!info) return shell(<div className="bg-white rounded-3xl p-10 shadow-sm flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-ios-gray" /></div>);
    if (info.closed) return shell(<div className="bg-white rounded-3xl p-6 shadow-sm text-center text-base font-black text-ios-ink">응답이 마감되었습니다.</div>);

    if (saved) {
        const labels = (info.options || []).filter((o) => choices.includes(o.key));
        return shell(
            <div className="bg-white rounded-3xl p-6 shadow-sm text-center space-y-3">
                <CheckCircle2 className="w-14 h-14 text-ios-emerald mx-auto" />
                <p className="text-xl font-black">저장되었습니다</p>
                <p className="text-sm font-bold text-ios-gray">{me?.name} · {attend ? labels.map((o) => o.name).join(', ') + ' 참가' : '참가 안 함'}</p>
                <p className="text-xs font-bold text-ios-gray">마감 전까지 이 링크로 다시 들어와 고칠 수 있습니다.</p>
                <button onClick={() => setSaved(false)} className="text-sm font-black text-ios-indigo">응답 고치기</button>
            </div>
        );
    }

    if (!me) {
        return shell(
            <form onSubmit={identify} className="bg-white rounded-3xl p-5 shadow-sm space-y-3">
                <p className="text-sm font-black text-ios-ink">학년 · 반 · 번호를 고르세요</p>
                <div className="grid grid-cols-3 gap-2">
                    <div className="relative">
                        <select value={grade} onChange={(e) => { setGrade(e.target.value); setKlass(''); setCode(''); }} className={selCls}>
                            <option value="">학년</option>
                            {grades.map((g) => <option key={g} value={g}>{g === 't' ? '교사' : `${g}학년`}</option>)}
                        </select>
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ios-gray">▾</span>
                    </div>
                    {grade === 't' ? (
                        <div className="relative col-span-2">
                            <select value={code} onChange={(e) => setCode(e.target.value)} className={selCls}>
                                <option value="">선생님</option>
                                {teachers.map((r) => <option key={r.code} value={r.code}>{r.code} {r.masked}</option>)}
                            </select>
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ios-gray">▾</span>
                        </div>
                    ) : (<>
                    <div className="relative">
                        <select value={klass} onChange={(e) => { setKlass(e.target.value); setCode(''); }} className={selCls} disabled={!grade}>
                            <option value="">반</option>
                            {classes.map((c) => <option key={c} value={c}>{Number(c)}반</option>)}
                        </select>
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ios-gray">▾</span>
                    </div>
                    <div className="relative">
                        <select value={code} onChange={(e) => setCode(e.target.value)} className={selCls} disabled={!klass}>
                            <option value="">번호</option>
                            {numbers.map((r) => <option key={r.code} value={r.code}>{Number(r.code.slice(3))}번 {r.masked}</option>)}
                        </select>
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ios-gray">▾</span>
                    </div>
                    </>)}
                </div>
                {picked && <p className="text-sm font-black text-ios-indigo">{picked.code} {picked.masked}</p>}
                <p className="text-11 font-bold text-ios-gray">목록에 없으면 이번 이용 기간에 등록하지 않았거나 참가한 적이 없는 학생입니다. 담당 선생님께 문의하세요.</p>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" autoComplete="off"
                    className="w-full text-lg font-bold rounded-xl px-4 py-3 border border-gray-200" />
                <input value={phone} onChange={(e) => setPhone(autoHyphen(e.target.value))} inputMode="tel" placeholder={pickedTeacher ? '전화번호' : '휴대폰 번호 010-1234-5678'} autoComplete="off"
                    className="w-full text-lg font-bold rounded-xl px-4 py-3 border border-gray-200" />
                <p className="text-11 font-bold text-ios-gray">{pickedTeacher ? `${cafe}에 등록한 전화번호를 넣으세요.` : `${cafe}에 등록한 학생 휴대폰 번호 11자리를 넣으세요.`}</p>
                <ErrorBox text={error} />
                <button type="submit" disabled={busy} className="w-full py-4 rounded-2xl font-black text-base bg-ios-amber text-white disabled:opacity-50 flex items-center justify-center gap-2">
                    {busy && <Loader2 className="w-5 h-5 animate-spin" />} 확인
                </button>
            </form>
        );
    }

    return shell(
        <div className="bg-white rounded-3xl p-5 shadow-sm space-y-4">
            <p className="text-base font-black text-ios-ink">{code} {me.name} 학생</p>
            {me.answered && <p className="text-xs font-bold text-ios-gray">이미 응답했습니다. 고쳐서 다시 저장할 수 있습니다.</p>}
            <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setAttend(true)}
                    className={`py-4 rounded-2xl text-base font-black border-2 ${attend === true ? 'border-ios-amber bg-ios-amber/10 text-ios-ink' : 'border-gray-200 text-ios-gray'}`}>참가합니다</button>
                <button type="button" onClick={() => setAttend(false)}
                    className={`py-4 rounded-2xl text-base font-black border-2 ${attend === false ? 'border-ios-ink bg-gray-100 text-ios-ink' : 'border-gray-200 text-ios-gray'}`}>참가 안 함</button>
            </div>
            {attend === true && (
                <div className="space-y-2">
                    <p className="text-sm font-black text-ios-ink">참가할 세션 (여러 개 고를 수 있습니다)</p>
                    {(info.options || []).map((o) => (
                        <label key={o.key} className={`flex items-center gap-3 p-3 rounded-xl border-2 cursor-pointer ${choices.includes(o.key) ? 'border-ios-amber bg-ios-amber/10' : 'border-gray-100 bg-gray-50'}`}>
                            <input type="checkbox" checked={choices.includes(o.key)} onChange={() => toggle(o.key)} className="w-5 h-5" />
                            <span className="text-sm font-black text-ios-ink">{o.name}</span>
                            <span className="text-xs font-bold text-ios-gray ml-auto">{o.start}~{o.end}{new Set((info.options || []).map((x) => x.zone)).size > 1 ? ` · ${o.zone}` : ''}</span>
                        </label>
                    ))}
                </div>
            )}
            <ErrorBox text={error} />
            <button onClick={save} disabled={busy} className="w-full py-4 rounded-2xl font-black text-base bg-ios-amber text-white disabled:opacity-50 flex items-center justify-center gap-2">
                {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />} 저장
            </button>
        </div>
    );
}
