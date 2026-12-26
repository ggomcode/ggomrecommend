import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import { ClipboardList, Plus, Save, X, Copy, Link2, BarChart3, Trash2, Lock, Unlock, Pencil, Download, Loader2, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getScaBasePath } from '../../kiosk/kioskDevice';
import { copyText } from '../../lib/parentConsent';
import { getCachedBranding, loadBranding } from '../../lib/branding';
import { isTeacherCode } from '../../lib/teacherGroup';

// ────────────────────────────────────────────────────────────────
// 학습 일정 → 특정일 참가 사전조사 (참고용 · 출석에는 반영하지 않음)
//   날짜를 고르면 그날 세션 묶음을 자동으로 읽어 조사를 만들고, 전용 링크·QR을 오픈채팅방에 보냄
//   학생: 학년·반·번호 → 이름·휴대폰 11자리 확인 → 참가할 세션(여러 개) / 참가 안 함
//   대상: 그 운영 기간에 등록한 학생 + 그 기간에 조사 날짜까지 한 번이라도 참가한 학생
// ────────────────────────────────────────────────────────────────

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const dateKo = (ymd) => {
    if (!ymd) return '';
    const d = new Date(`${String(ymd).slice(0, 10)}T00:00:00+09:00`);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`;
};
const kstInput = (iso) => (iso ? new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 16) : '');
const fromKstInput = (v) => (v ? new Date(`${v}:00+09:00`).toISOString() : null);
const dateTimeKo = (iso) => { const v = kstInput(iso); return v ? `${Number(v.slice(5, 7))}월 ${Number(v.slice(8, 10))}일 ${v.slice(11)}` : ''; };
const surveyUrl = (token) => `${window.location.origin}${getScaBasePath()}?survey=${encodeURIComponent(token)}`;
const isClosed = (s) => s.closed || Date.now() > Date.parse(s.deadline || `${s.survey_date}T00:00:00+09:00`);
const emptyForm = { id: null, survey_date: '', title: '', message: '', deadline: '' };

export default function DaySurveyManager() {
    const [list, setList] = useState([]);
    const [loading, setLoading] = useState(true);
    const [form, setForm] = useState(null);
    const [busy, setBusy] = useState(false);
    const [linkOf, setLinkOf] = useState(null);
    const [resultOf, setResultOf] = useState(null);

    const load = async () => {
        setLoading(true);
        const { data, error } = await supabase.from('day_surveys').select('*').order('survey_date', { ascending: false });
        if (error) alert('조사 목록을 읽지 못했습니다: ' + error.message + ' (SQL 을 실행했는지 확인하세요)');
        setList(data || []);
        setLoading(false);
    };
    useEffect(() => { load(); }, []);

    const save = async () => {
        if (!form.survey_date) { alert('조사할 날짜를 고르세요.'); return; }
        if (!form.title.trim()) { alert('제목을 입력하세요.'); return; }
        setBusy(true);
        const { error } = await supabase.rpc('staff_survey_save', {
            p_id: form.id, p_date: form.survey_date, p_title: form.title, p_message: form.message,
            p_deadline: fromKstInput(form.deadline),
        });
        setBusy(false);
        if (error) { alert(error.message); return; }
        setForm(null);
        load();
    };

    const setClosed = async (s, closed) => {
        const { error } = await supabase.from('day_surveys').update({ closed, updated_at: new Date().toISOString() }).eq('id', s.id);
        if (error) { alert(error.message); return; }
        load();
    };
    const remove = async (s) => {
        if (!confirm(`'${s.title}' 조사를 지울까요?\n학생 응답도 모두 지워집니다.`)) return;
        const { error } = await supabase.from('day_surveys').delete().eq('id', s.id);
        if (error) { alert(error.message); return; }
        load();
    };

    const inp = 'w-full bg-gray-50 border border-gray-200 rounded-sm px-3 py-2 text-xs font-bold';

    return (
        <div className="h-full flex flex-col overflow-hidden">
            <div className="p-6 border-b border-gray-50 flex items-center justify-between gap-4 shrink-0">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-sm bg-ios-indigo/10 flex items-center justify-center"><ClipboardList className="w-5 h-5 text-ios-indigo" /></div>
                    <div>
                        <h3 className="text-14 font-black text-ios-ink">특정일 참가 사전조사</h3>
                        <p className="text-10 text-ios-gray font-bold mt-0.5">특별한 날·이용이 적을 것 같은 날, 학생들에게 참가할 세션을 미리 묻습니다. (참고용 · 출석에는 반영하지 않음)</p>
                    </div>
                </div>
                <button onClick={() => setForm({ ...emptyForm })} className="flex items-center gap-2 bg-ios-ink text-white px-4 py-2.5 rounded-sm text-xs font-black">
                    <Plus className="w-4 h-4" /> 조사 만들기
                </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-3">
                {form && (
                    <div className="border-2 border-ios-indigo/30 rounded-sm p-5 space-y-3 bg-ios-indigo/5">
                        <p className="text-xs font-black text-ios-ink">{form.id ? '조사 고치기' : '새 조사'}</p>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <label className="space-y-1"><span className="text-10 font-black text-ios-gray">조사할 날짜</span>
                                <input type="date" value={form.survey_date} onChange={(e) => setForm({ ...form, survey_date: e.target.value })} className={inp} /></label>
                            <label className="space-y-1 md:col-span-2"><span className="text-10 font-black text-ios-gray">제목</span>
                                <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="예: 개교기념일 참가 조사" className={inp} /></label>
                        </div>
                        <label className="block space-y-1"><span className="text-10 font-black text-ios-gray">안내 문구 (선택)</span>
                            <textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} rows={3} placeholder="예: 이날은 감독 선생님 배정을 위해 미리 참가 인원을 확인합니다." className={inp} /></label>
                        <label className="block space-y-1 max-w-xs"><span className="text-10 font-black text-ios-gray">응답 마감 (비우면 조사 날짜 전날 밤 12시)</span>
                            <input type="datetime-local" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} className={inp} /></label>
                        <p className="text-10 font-bold text-ios-gray">저장하면 그날 운영되는 세션 묶음을 자동으로 읽어 선택지로 씁니다. 세션을 바꿨다면 [고치기 → 저장]으로 다시 읽으세요.</p>
                        <div className="flex gap-2">
                            <button onClick={save} disabled={busy} className="flex items-center gap-1.5 px-4 py-2 rounded-sm bg-ios-indigo text-white text-xs font-black disabled:opacity-50">
                                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} 저장
                            </button>
                            <button onClick={() => setForm(null)} className="px-4 py-2 rounded-sm bg-gray-100 text-ios-gray text-xs font-black">취소</button>
                        </div>
                    </div>
                )}

                {loading ? <Loader2 className="w-6 h-6 animate-spin text-ios-gray mx-auto" /> : list.length === 0 && !form ? (
                    <p className="text-xs font-bold text-ios-gray text-center py-16">만든 조사가 없습니다. [조사 만들기]를 누르세요.</p>
                ) : list.map((s) => {
                    const closed = isClosed(s);
                    return (
                        <div key={s.id} className="border border-gray-100 rounded-sm p-4 flex flex-col md:flex-row md:items-center gap-3">
                            <div className="flex-1 min-w-0">
                                <p className="text-xs font-black text-ios-indigo">{dateKo(s.survey_date)}</p>
                                <p className="text-sm font-black text-ios-ink truncate">{s.title}</p>
                                <p className="text-10 font-bold text-ios-gray mt-0.5">
                                    세션 {(s.options || []).map((o) => o.name).join(', ') || '없음'} · 마감 {dateTimeKo(s.deadline || `${s.survey_date}T00:00:00+09:00`)}
                                    <span className={`ml-2 px-1.5 py-0.5 rounded-sm ${closed ? 'bg-gray-100 text-ios-gray' : 'bg-success-soft text-success'}`}>{closed ? '마감' : '응답 받는 중'}</span>
                                </p>
                            </div>
                            <div className="flex flex-wrap gap-1.5 shrink-0">
                                <button onClick={() => setLinkOf(s)} className="flex items-center gap-1 px-3 py-2 rounded-sm bg-ios-ink text-white text-10 font-black"><Link2 className="w-3.5 h-3.5" /> 링크·QR</button>
                                <button onClick={() => setResultOf(s)} className="flex items-center gap-1 px-3 py-2 rounded-sm bg-ios-indigo text-white text-10 font-black"><BarChart3 className="w-3.5 h-3.5" /> 결과</button>
                                <button onClick={() => setForm({ id: s.id, survey_date: s.survey_date, title: s.title, message: s.message || '', deadline: kstInput(s.deadline) })}
                                    className="flex items-center gap-1 px-3 py-2 rounded-sm border border-gray-200 text-10 font-black"><Pencil className="w-3.5 h-3.5" /> 고치기</button>
                                <button onClick={() => setClosed(s, !s.closed)} className="flex items-center gap-1 px-3 py-2 rounded-sm border border-gray-200 text-10 font-black">
                                    {s.closed ? <><Unlock className="w-3.5 h-3.5" /> 다시 열기</> : <><Lock className="w-3.5 h-3.5" /> 마감</>}
                                </button>
                                <button onClick={() => remove(s)} className="p-2 rounded-sm text-ios-gray hover:text-ios-rose"><Trash2 className="w-4 h-4" /></button>
                            </div>
                        </div>
                    );
                })}
            </div>

            {linkOf && <SurveyLinkModal survey={linkOf} onClose={() => setLinkOf(null)} />}
            {resultOf && <SurveyResultModal survey={resultOf} onClose={() => setResultOf(null)} />}
        </div>
    );
}

function SurveyLinkModal({ survey, onClose }) {
    const [img, setImg] = useState('');
    const [copied, setCopied] = useState('');
    const [cafeName, setCafeName] = useState(getCachedBranding().cafeName);
    useEffect(() => { loadBranding().then((b) => setCafeName(b.cafeName)).catch(() => {}); }, []);
    const url = surveyUrl(survey.token);
    useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 480 }).then(setImg); }, [url]);
    const notice = [
        `[${cafeName} 참가 사전조사] ${survey.title}`,
        `· 날짜: ${dateKo(survey.survey_date)}`,
        survey.message ? `· ${survey.message}` : null,
        `· 응답 마감: ${dateTimeKo(survey.deadline || `${survey.survey_date}T00:00:00+09:00`)}`,
        '· 아래 링크에서 학년·반·번호를 고르고 참가할 세션을 체크해 주세요.',
        `👉 ${url}`,
    ].filter(Boolean).join('\n');
    const copy = async (t, w) => { await copyText(t); setCopied(w); setTimeout(() => setCopied(''), 3000); };
    return (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-xs z-50 flex items-center justify-center p-6">
            <div className="bg-white rounded-ios w-full max-w-md shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex items-start justify-between">
                    <h4 className="text-14 font-black text-ios-ink">{survey.title} · 링크</h4>
                    <button onClick={onClose} className="p-1 text-ios-gray"><X className="w-5 h-5" /></button>
                </div>
                {img && <img src={img} alt="조사 QR" className="w-48 h-48 mx-auto border border-gray-100 rounded-lg" />}
                <p className="text-11 font-mono break-all bg-gray-50 rounded-sm p-2">{url}</p>
                <pre className="whitespace-pre-wrap text-11 font-bold bg-gray-50 rounded-sm p-3 font-sans">{notice}</pre>
                <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => copy(url, 'url')} className="py-2.5 rounded-sm bg-ios-ink text-white text-11 font-black flex items-center justify-center gap-1.5"><Copy className="w-3.5 h-3.5" /> 링크 복사</button>
                    <button onClick={() => copy(notice, 'notice')} className="py-2.5 rounded-sm bg-ios-indigo text-white text-11 font-black flex items-center justify-center gap-1.5"><Copy className="w-3.5 h-3.5" /> 안내문 복사</button>
                </div>
                {copied && <p className="text-11 font-black text-ios-emerald flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> 복사했습니다. 오픈채팅방에 붙여 넣으세요.</p>}
            </div>
        </div>
    );
}

function SurveyResultModal({ survey, onClose }) {
    const [rows, setRows] = useState(null);
    const [err, setErr] = useState('');
    const [view, setView] = useState('all');   // all / attend / no / none
    useEffect(() => {
        supabase.rpc('staff_survey_result', { p_id: survey.id }).then(({ data, error }) => {
            if (error) { setErr(error.message); return; }
            setRows(data || []);
        });
    }, [survey.id]);

    const opts = survey.options || [];
    const stats = useMemo(() => {
        const r = rows || [];
        return {
            total: r.length,
            attend: r.filter((x) => x.attend === true),
            no: r.filter((x) => x.attend === false),
            none: r.filter((x) => x.attend === null || x.attend === undefined),
            per: opts.map((o) => ({ ...o, list: r.filter((x) => x.attend && (x.choices || []).includes(o.key)) })),
        };
    }, [rows, opts]);
    const label = (x) => (x.attend === true ? opts.filter((o) => (x.choices || []).includes(o.key)).map((o) => o.name).join(', ') : x.attend === false ? '참가 안 함' : '미응답');
    const shown = view === 'attend' ? stats.attend : view === 'no' ? stats.no : view === 'none' ? stats.none : (rows || []);

    const exportXlsx = () => {
        const data = (rows || []).map((x) => {
            const t = isTeacherCode(x.student_code);   // 교사(t…)는 학년 칸에 '교사'
            const row = { 학번: x.student_code, 학년: t ? '교사' : Number(x.student_code[0]), 반: t ? '' : Number(x.student_code.slice(1, 3)), 번호: t ? '' : Number(x.student_code.slice(3)), 이름: x.name,
                응답: x.attend === true ? '참가' : x.attend === false ? '참가 안 함' : '미응답' };
            opts.forEach((o) => { row[`${o.name}${opts.filter((y) => y.name === o.name).length > 1 ? `(${o.zone})` : ''}`] = x.attend && (x.choices || []).includes(o.key) ? 'O' : ''; });
            row['응답 시각'] = x.updated_at ? dateTimeKo(x.updated_at) : '';
            return row;
        });
        const ws = XLSX.utils.json_to_sheet(data);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, '참가 조사');
        XLSX.writeFile(wb, `참가조사_${survey.survey_date}_${survey.title.replace(/[\\/:*?"<>|]/g, '')}.xlsx`);
    };

    return (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-xs z-50 flex items-center justify-center p-6">
            <div className="bg-white rounded-ios w-full max-w-3xl shadow-2xl p-6 space-y-4 max-h-[90vh] flex flex-col">
                <div className="flex items-start justify-between shrink-0">
                    <div>
                        <h4 className="text-14 font-black text-ios-ink">{survey.title} · 결과</h4>
                        <p className="text-10 font-bold text-ios-gray mt-0.5">{dateKo(survey.survey_date)} · 참고용 (출석에는 반영하지 않음)</p>
                    </div>
                    <div className="flex items-center gap-2">
                        {rows && <button onClick={exportXlsx} className="flex items-center gap-1 px-3 py-2 rounded-sm border border-gray-200 text-10 font-black"><Download className="w-3.5 h-3.5" /> 엑셀</button>}
                        <button onClick={onClose} className="p-1 text-ios-gray"><X className="w-5 h-5" /></button>
                    </div>
                </div>
                {err && <p className="text-11 font-black text-ios-rose">{err}</p>}
                {!rows && !err && <Loader2 className="w-6 h-6 animate-spin text-ios-gray mx-auto" />}
                {rows && (
                    <>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 shrink-0">
                            {stats.per.map((o) => (
                                <div key={o.key} className="bg-ios-amber/10 rounded-sm p-3">
                                    <p className="text-10 font-black text-ios-gray truncate">{o.name} {o.start}~{o.end}{new Set(opts.map((y) => y.zone)).size > 1 ? ` · ${o.zone}` : ''}</p>
                                    <p className="text-xl font-black text-ios-ink">{o.list.length}명</p>
                                </div>
                            ))}
                        </div>
                        <div className="flex flex-wrap gap-1.5 shrink-0">
                            {[['all', `대상 전체 ${stats.total}`], ['attend', `참가 ${stats.attend.length}`], ['no', `참가 안 함 ${stats.no.length}`], ['none', `미응답 ${stats.none.length}`]].map(([k, t]) => (
                                <button key={k} onClick={() => setView(k)} className={`px-3 py-1.5 rounded-sm text-10 font-black ${view === k ? 'bg-ios-ink text-white' : 'bg-gray-100 text-ios-gray'}`}>{t}</button>
                            ))}
                        </div>
                        <div className="flex-1 overflow-y-auto border border-gray-100 rounded-sm">
                            <table className="w-full text-xs">
                                <thead className="sticky top-0 bg-gray-50"><tr>
                                    <th className="px-3 py-2 text-left text-10 font-black text-ios-gray">학번</th>
                                    <th className="px-3 py-2 text-left text-10 font-black text-ios-gray">이름</th>
                                    <th className="px-3 py-2 text-left text-10 font-black text-ios-gray">응답</th>
                                    <th className="px-3 py-2 text-left text-10 font-black text-ios-gray">응답 시각</th>
                                </tr></thead>
                                <tbody>
                                    {shown.map((x) => (
                                        <tr key={x.applicant_id} className="border-t border-gray-50">
                                            <td className="px-3 py-1.5 font-mono font-black text-ios-indigo">{x.student_code}</td>
                                            <td className="px-3 py-1.5 font-bold">{x.name}</td>
                                            <td className={`px-3 py-1.5 font-black ${x.attend === true ? 'text-ios-ink' : 'text-ios-gray'}`}>{label(x)}</td>
                                            <td className="px-3 py-1.5 text-ios-gray">{x.updated_at ? dateTimeKo(x.updated_at) : ''}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {shown.length === 0 && <p className="text-xs font-bold text-ios-gray text-center py-8">해당 학생이 없습니다.</p>}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
