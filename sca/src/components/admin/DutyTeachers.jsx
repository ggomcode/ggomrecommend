import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Users, Download, Upload, Plus, Search, X, AlertTriangle, History, Pencil, Trash2, CheckCircle2 } from 'lucide-react';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import { supabase } from '../../lib/supabase';
import { getCachedBranding } from '../../lib/branding';
import { DAYS, parseDutyExcel, downloadDutyTemplate } from '../../lib/dutyExcel';

// ────────────────────────────────────────────────────────────────
// 감독 배정 후보 (관리자)
//  · 엑셀 양식 내려받기 → 작성 → 올리기 (미리 보기·주의 사항 확인 후 등록)
//  · 이후에는 화면에서 직접 수정 (수정·추가·삭제마다 사유 필수, 변경 기록 남음)
//  · 재직: 빈칸 = 계속 근무, '휴직' = 그 학기 근무 안 함, 2학기 두 칸이 비면 2학기 재직
// ────────────────────────────────────────────────────────────────
const schoolYearOf = (d = new Date()) => (d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const md = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '');
const semText = (start, end, leave) => {
    if (leave) return '휴직';
    if (!start && !end) return '재직';
    if (start && end) return `${md(start)}~${md(end)}`;
    return start ? `${md(start)}부터` : `~${md(end)}`;
};
const EMPTY = {
    name: '', department: '', birth_year: '', seq: '',
    s1_start: '', s1_end: '', s1_leave: false, s2_start: '', s2_end: '', s2_leave: false,
    preferred_days: [], unavailable_days: [], opt_out: false, memo: '',
};
const FIELD_LABEL = {
    name: '성명', department: '부서', birth_year: '출생연도', seq: '순번',
    s1_start: '1학기 시작', s1_end: '1학기 종료', s1_leave: '1학기 휴직',
    s2_start: '2학기 시작', s2_end: '2학기 종료', s2_leave: '2학기 휴직',
    preferred_days: '희망요일', unavailable_days: '불가요일', opt_out: '감독 비희망', memo: '메모',
};
const show = (v) => (Array.isArray(v) ? (v.join(',') || '없음') : v === true ? '예' : v === false ? '아니오' : (v ?? '') === '' ? '(빈칸)' : String(v));

function DayChips({ value, onChange, tone }) {
    return (
        <div className="flex gap-1">
            {DAYS.map((d) => {
                const on = value.includes(d);
                return (
                    <button key={d} type="button" onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d])}
                        className={`w-8 h-8 rounded-lg text-xs font-black border ${on ? (tone === 'red' ? 'bg-red-500 text-white border-red-500' : 'bg-ios-indigo text-white border-ios-indigo') : 'bg-white text-ios-gray border-gray-200'}`}>
                        {d}
                    </button>
                );
            })}
        </div>
    );
}

function Modal({ title, onClose, children, wide }) {
    return (
        <div className="fixed inset-0 z-[80] bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
            <div className={`w-full ${wide ? 'max-w-5xl' : 'max-w-lg'} bg-white rounded-3xl shadow-2xl p-6 max-h-[92dvh] overflow-y-auto`} onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-black text-[#1C1C1E]">{title}</h3>
                    <button onClick={onClose} className="p-2 rounded-full hover:bg-gray-100"><X className="w-5 h-5 text-ios-gray" /></button>
                </div>
                {children}
            </div>
        </div>
    );
}

// 한 명 수정·추가
function TeacherEditor({ teacher, year, onClose, onSaved }) {
    const [f, setF] = useState(() => ({ ...EMPTY, ...(teacher || {}), birth_year: teacher?.birth_year ?? '', seq: teacher?.seq ?? '' }));
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
    const clash = f.preferred_days.filter((d) => f.unavailable_days.includes(d));

    const save = async () => {
        if (!f.name.trim()) return alert('성명을 입력하세요.');
        if (!reason.trim()) return alert('변경 사유를 입력하세요.');
        const row = {
            ...(teacher?.id ? { id: teacher.id } : { academic_year: year }),
            name: f.name.trim(), department: f.department?.trim() || null,
            birth_year: f.birth_year === '' ? null : Number(f.birth_year), seq: f.seq === '' ? null : Number(f.seq),
            s1_start: f.s1_leave ? null : f.s1_start || null, s1_end: f.s1_leave ? null : f.s1_end || null, s1_leave: !!f.s1_leave,
            s2_start: f.s2_leave ? null : f.s2_start || null, s2_end: f.s2_leave ? null : f.s2_end || null, s2_leave: !!f.s2_leave,
            preferred_days: f.preferred_days.filter((d) => !f.unavailable_days.includes(d)),
            unavailable_days: f.unavailable_days, opt_out: !!f.opt_out, memo: f.memo?.trim() || null,
        };
        setBusy(true);
        const { error } = await supabase.rpc('duty_teacher_save', { p_row: row, p_reason: reason.trim() });
        setBusy(false);
        if (error) return alert(error.message);
        onSaved();
    };
    const remove = async () => {
        const why = window.prompt(`${teacher.name} 교사를 명단에서 삭제할까요?\n삭제 사유를 입력하세요:`);
        if (!why || !why.trim()) return;
        const { error } = await supabase.rpc('duty_teacher_delete', { p_id: teacher.id, p_reason: why.trim() });
        if (error) return alert(error.message);
        onSaved();
    };

    // (컴포넌트로 만들면 입력할 때마다 다시 그려져 글자 입력이 끊기므로 함수로 그림)
    const renderSem = (n) => (
        <div key={n} className="rounded-2xl border border-gray-100 p-3 space-y-2">
            <div className="flex items-center justify-between">
                <p className="text-sm font-black text-[#1C1C1E]">{n}학기</p>
                <div className="flex gap-1 p-0.5 bg-gray-100 rounded-lg">
                    {[['재직', false], ['휴직', true]].map(([t, v]) => (
                        <button key={t} type="button" onClick={() => set(`s${n}_leave`, v)}
                            className={`px-3 py-1 rounded-md text-xs font-black ${!!f[`s${n}_leave`] === v ? 'bg-white text-[#1C1C1E] shadow-xs' : 'text-ios-gray'}`}>{t}</button>
                    ))}
                </div>
            </div>
            {!f[`s${n}_leave`] && (
                <div className="flex items-center gap-2">
                    <input type="date" value={f[`s${n}_start`] || ''} onChange={(e) => set(`s${n}_start`, e.target.value)} className="flex-1 text-sm font-bold border border-gray-200 rounded-lg px-2 py-1.5" />
                    <span className="text-xs text-ios-gray">~</span>
                    <input type="date" value={f[`s${n}_end`] || ''} onChange={(e) => set(`s${n}_end`, e.target.value)} className="flex-1 text-sm font-bold border border-gray-200 rounded-lg px-2 py-1.5" />
                </div>
            )}
            <p className="text-[11px] font-bold text-ios-gray">{f[`s${n}_leave`] ? '이 학기에는 배정하지 않습니다.' : '빈칸이면 학기 처음부터 / 계속 근무로 봅니다.'}</p>
        </div>
    );

    return (
        <Modal title={teacher ? `${teacher.name} 교사 수정` : '교사 추가'} onClose={onClose}>
            <div className="space-y-3">
                <div className="grid grid-cols-4 gap-2">
                    <label className="col-span-1 space-y-1"><span className="text-[11px] font-black text-ios-gray">순번</span>
                        <input value={f.seq} onChange={(e) => set('seq', e.target.value.replace(/\D/g, ''))} className="w-full text-sm font-bold border border-gray-200 rounded-lg px-2 py-2" /></label>
                    <label className="col-span-3 space-y-1"><span className="text-[11px] font-black text-ios-gray">성명</span>
                        <input value={f.name} onChange={(e) => set('name', e.target.value)} className="w-full text-sm font-bold border border-gray-200 rounded-lg px-2 py-2" /></label>
                    <label className="col-span-2 space-y-1"><span className="text-[11px] font-black text-ios-gray">부서</span>
                        <input value={f.department || ''} onChange={(e) => set('department', e.target.value)} className="w-full text-sm font-bold border border-gray-200 rounded-lg px-2 py-2" /></label>
                    <label className="col-span-2 space-y-1"><span className="text-[11px] font-black text-ios-gray">출생연도 (선택)</span>
                        <input value={f.birth_year} onChange={(e) => set('birth_year', e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="예: 1985" className="w-full text-sm font-bold border border-gray-200 rounded-lg px-2 py-2" /></label>
                </div>
                <div className="grid grid-cols-2 gap-2">{renderSem(1)}{renderSem(2)}</div>
                <div className="space-y-1"><p className="text-[11px] font-black text-ios-gray">희망요일 (되도록)</p><DayChips value={f.preferred_days} onChange={(v) => set('preferred_days', v)} /></div>
                <div className="space-y-1"><p className="text-[11px] font-black text-ios-gray">불가요일 (절대 배정 안 함)</p><DayChips value={f.unavailable_days} onChange={(v) => set('unavailable_days', v)} tone="red" /></div>
                {clash.length > 0 && <p className="text-xs font-bold text-amber-700">희망과 불가가 겹치는 요일({clash.join(',')})은 불가로 처리합니다.</p>}
                <label className="flex items-center gap-2 text-sm font-black text-[#1C1C1E]">
                    <input type="checkbox" checked={!!f.opt_out} onChange={(e) => set('opt_out', e.target.checked)} /> 감독 비희망 (배정 대상에서 제외)
                </label>
                <label className="block space-y-1"><span className="text-[11px] font-black text-ios-gray">메모</span>
                    <input value={f.memo || ''} onChange={(e) => set('memo', e.target.value)} className="w-full text-sm font-bold border border-gray-200 rounded-lg px-2 py-2" /></label>
                <label className="block space-y-1"><span className="text-[11px] font-black text-red-600">변경 사유 (필수)</span>
                    <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 5월부터 육아휴직, 3월 16일 발령" className="w-full text-sm font-bold border border-red-200 rounded-lg px-2 py-2" /></label>
                <div className="flex gap-2 pt-1">
                    {teacher && <button onClick={remove} className="px-4 py-3 rounded-xl text-sm font-black text-red-600 bg-red-50 flex items-center gap-1"><Trash2 className="w-4 h-4" /> 삭제</button>}
                    <button onClick={onClose} className="flex-1 py-3 rounded-xl text-sm font-black bg-gray-100">취소</button>
                    <button onClick={save} disabled={busy || !reason.trim()} className="flex-[2] py-3 rounded-xl text-sm font-black text-white bg-[#1C1C1E] disabled:opacity-40">{busy ? '저장 중...' : '저장'}</button>
                </div>
            </div>
        </Modal>
    );
}

export default function DutyTeachers() {
    const [year, setYear] = useState(schoolYearOf());
    const [teachers, setTeachers] = useState([]);
    const [log, setLog] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');
    const [editing, setEditing] = useState(null);     // teacher | 'new' | null
    const [preview, setPreview] = useState(null);     // { rows, warnings, fileName }
    const [replace, setReplace] = useState(true);
    const [importing, setImporting] = useState(false);
    const [showLog, setShowLog] = useState(false);
    const fileRef = useRef(null);
    const cafeName = getCachedBranding().cafeName;

    const load = useCallback(async () => {
        setLoading(true);
        const [t, l] = await Promise.all([
            supabase.from('duty_teachers').select('*').eq('academic_year', year).order('seq', { ascending: true }).order('name'),
            supabase.from('duty_change_log').select('*').eq('academic_year', year).in('target', ['teacher', 'import']).order('changed_at', { ascending: false }).limit(100),
        ]);
        setLoading(false);
        if (t.error) { setError(t.error.message); return; }
        setError('');
        setTeachers(t.data || []);
        setLog(l.data || []);
    }, [year]);
    useEffect(() => { load(); }, [load]);

    const onFile = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
            const { rows, warnings } = await parseDutyExcel(file, year);
            if (!rows.length) return alert('읽을 수 있는 교사가 없습니다. 양식(1행 제목, 2행부터 교사)을 확인하세요.');
            setReplace(true);
            setPreview({ rows, warnings, fileName: file.name });
        } catch (err) {
            alert('엑셀을 읽지 못했습니다: ' + err.message);
        }
    };
    const doImport = async () => {
        if (replace && teachers.length && !window.confirm(`${year}학년도 기존 명단 ${teachers.length}명을 지우고 새 명단 ${preview.rows.length}명으로 바꿀까요?`)) return;
        setImporting(true);
        const { data, error: e } = await supabase.rpc('duty_teachers_import', { p_year: year, p_rows: preview.rows, p_replace: replace });
        setImporting(false);
        if (e) return alert(e.message);
        setPreview(null);
        alert(`${data}명을 등록했습니다.`);
        load();
    };

    const filtered = teachers.filter((t) => {
        const q = query.trim();
        return !q || t.name.includes(q) || (t.department || '').includes(q) || (t.memo || '').includes(q);
    });
    const stats = useMemo(() => ({
        total: teachers.length,
        optOut: teachers.filter((t) => t.opt_out).length,
        leave1: teachers.filter((t) => t.s1_leave).length,
        leave2: teachers.filter((t) => t.s2_leave).length,
        noBirth: teachers.filter((t) => !t.birth_year).length,
        depts: new Set(teachers.map((t) => t.department).filter(Boolean)).size,
    }), [teachers]);

    const diffText = (entry) => {
        const b = entry.detail?.before, a = entry.detail?.after;
        if (entry.action !== 'edit' || !b || !a) return '';
        return Object.keys(FIELD_LABEL).filter((k) => JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null))
            .map((k) => `${FIELD_LABEL[k]}: ${show(b[k])} → ${show(a[k])}`).join(' · ');
    };

    return (
        <div className="bg-white rounded-t-[6px] h-full overflow-y-auto animate-spring-up">
            <div className="p-6 md:p-8 space-y-5 max-w-6xl mx-auto">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-black text-[#1C1C1E] tracking-tight">감독 배정 후보</h2>
                        <p className="text-sm font-bold text-ios-gray">처음에는 엑셀로 올리고, 이후에는 이 화면에서 사유와 함께 고칩니다.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="text-sm font-black border border-gray-200 rounded-lg px-3 py-2">
                            {[schoolYearOf() - 1, schoolYearOf(), schoolYearOf() + 1].map((y) => <option key={y} value={y}>{y}학년도</option>)}
                        </select>
                        <button onClick={() => downloadDutyTemplate(year, cafeName)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black border border-gray-200 hover:bg-gray-50"><Download className="w-3.5 h-3.5" /> 엑셀 양식 내려받기</button>
                        <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black text-white bg-ios-emerald"><Upload className="w-3.5 h-3.5" /> 엑셀 올리기</button>
                        <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={onFile} />
                        <button onClick={() => setEditing('new')} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black text-white bg-[#1C1C1E]"><Plus className="w-3.5 h-3.5" /> 교사 추가</button>
                    </div>
                </div>

                {error && <p className="text-sm font-bold text-red-600 bg-red-50 rounded-xl p-3">불러오지 못했습니다: {error} (SQL을 다시 실행했는지 확인하세요)</p>}

                <div className="flex flex-wrap gap-2 text-xs font-black">
                    <span className="px-3 py-1.5 rounded-full bg-ios-indigo/10 text-ios-indigo">전체 {stats.total}명</span>
                    <span className="px-3 py-1.5 rounded-full bg-gray-100 text-ios-gray">부서 {stats.depts}개</span>
                    <span className="px-3 py-1.5 rounded-full bg-gray-100 text-ios-gray">감독 비희망 {stats.optOut}</span>
                    <span className="px-3 py-1.5 rounded-full bg-gray-100 text-ios-gray">1학기 휴직 {stats.leave1} · 2학기 휴직 {stats.leave2}</span>
                    {stats.total > 0 && stats.noBirth > stats.total / 2 && (
                        <span className="px-3 py-1.5 rounded-full bg-amber-50 text-amber-800">생년월일 빈칸 {stats.noBirth}명 → 나이순보다 이름순이 사실상 기준이 됩니다</span>
                    )}
                </div>

                <div className="flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2">
                    <Search className="w-4 h-4 text-ios-gray" />
                    <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="이름·부서·메모 검색" className="flex-1 text-sm font-bold outline-hidden" />
                </div>

                <div className="overflow-x-auto border border-gray-100 rounded-2xl">
                    <table className="w-full text-sm font-bold">
                        <thead className="bg-gray-50 text-[11px] font-black text-ios-gray">
                            <tr>
                                {['순번', '성명', '부서', '출생', '1학기', '2학기', '희망', '불가', '비희망', '메모', ''].map((h) => <th key={h} className="px-3 py-2.5 text-left whitespace-nowrap">{h}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {!loading && filtered.length === 0 && (
                                <tr><td colSpan={11} className="text-center text-ios-gray py-10">{teachers.length ? '검색 결과가 없습니다.' : "아직 명단이 없습니다. '엑셀 양식 내려받기'로 양식을 받아 작성한 뒤 '엑셀 올리기'를 누르세요."}</td></tr>
                            )}
                            {filtered.map((t) => (
                                <tr key={t.id} className={`border-t border-gray-50 hover:bg-gray-50/60 ${t.opt_out ? 'text-ios-gray' : ''}`}>
                                    <td className="px-3 py-2 tabular-nums text-ios-gray">{t.seq}</td>
                                    <td className="px-3 py-2 font-black text-[#1C1C1E] whitespace-nowrap">{t.name}</td>
                                    <td className="px-3 py-2 whitespace-nowrap">{t.department || '-'}</td>
                                    <td className="px-3 py-2 tabular-nums text-ios-gray">{t.birth_year || ''}</td>
                                    <td className={`px-3 py-2 whitespace-nowrap ${t.s1_leave ? 'text-red-600' : ''}`}>{semText(t.s1_start, t.s1_end, t.s1_leave)}</td>
                                    <td className={`px-3 py-2 whitespace-nowrap ${t.s2_leave ? 'text-red-600' : ''}`}>{semText(t.s2_start, t.s2_end, t.s2_leave)}</td>
                                    <td className="px-3 py-2 text-ios-indigo">{(t.preferred_days || []).join(',')}</td>
                                    <td className="px-3 py-2 text-red-600">{(t.unavailable_days || []).join(',')}</td>
                                    <td className="px-3 py-2">{t.opt_out ? '비희망' : ''}</td>
                                    <td className="px-3 py-2 text-xs text-ios-gray max-w-[180px] truncate" title={t.memo || ''}>{t.memo}</td>
                                    <td className="px-3 py-2 text-right"><button onClick={() => setEditing(t)} className="p-1.5 rounded-lg hover:bg-gray-100" title="수정"><Pencil className="w-4 h-4 text-ios-gray" /></button></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {/* 변경 기록 */}
                <div className="border border-gray-100 rounded-2xl">
                    <button onClick={() => setShowLog((v) => !v)} className="w-full flex items-center justify-between px-4 py-3 text-sm font-black text-[#1C1C1E]">
                        <span className="flex items-center gap-1.5"><History className="w-4 h-4 text-ios-gray" /> 변경 기록 {log.length}건</span>
                        <span className="text-xs text-ios-gray">{showLog ? '접기' : '펼치기'}</span>
                    </button>
                    {showLog && (
                        <div className="border-t border-gray-100 divide-y divide-gray-50">
                            {log.length === 0 && <p className="text-xs font-bold text-ios-gray px-4 py-6 text-center">변경 기록이 없습니다.</p>}
                            {log.map((e) => (
                                <div key={e.id} className="px-4 py-2.5 text-xs font-bold">
                                    <p className="flex flex-wrap gap-x-2 text-[#1C1C1E]">
                                        <span className="text-ios-gray tabular-nums">{format(new Date(e.changed_at), 'M/d(EEE) HH:mm', { locale: ko })}</span>
                                        <span className="font-black">{e.summary}</span>
                                        <span className="text-ios-gray">· {e.changed_by_name}</span>
                                    </p>
                                    <p className="text-ios-indigo">사유: {e.reason}</p>
                                    {diffText(e) && <p className="text-ios-gray">{diffText(e)}</p>}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {editing && (
                <TeacherEditor teacher={editing === 'new' ? null : editing} year={year}
                    onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
            )}

            {preview && (
                <Modal title={`엑셀 미리 보기 · ${preview.fileName}`} onClose={() => setPreview(null)} wide>
                    <div className="space-y-3">
                        <p className="flex items-center gap-1.5 text-sm font-black text-[#1C1C1E]"><CheckCircle2 className="w-4 h-4 text-ios-emerald" /> {preview.rows.length}명을 읽었습니다.</p>
                        {preview.warnings.length > 0 && (
                            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1 max-h-40 overflow-y-auto">
                                <p className="flex items-center gap-1.5 text-xs font-black text-amber-800"><AlertTriangle className="w-4 h-4" /> 확인할 것 {preview.warnings.length}건 (등록은 가능, 등록 후 화면에서 고칠 수 있음)</p>
                                {preview.warnings.map((w, i) => <p key={i} className="text-xs font-bold text-amber-800">{w.line}행 {w.name}: {w.msg}</p>)}
                            </div>
                        )}
                        <div className="overflow-x-auto border border-gray-100 rounded-xl max-h-80">
                            <table className="w-full text-xs font-bold">
                                <thead className="bg-gray-50 text-ios-gray sticky top-0">
                                    <tr>{['순번', '성명', '부서', '출생', '1학기', '2학기', '희망', '불가', '비희망', '메모'].map((h) => <th key={h} className="px-2 py-2 text-left whitespace-nowrap">{h}</th>)}</tr>
                                </thead>
                                <tbody>
                                    {preview.rows.map((r, i) => (
                                        <tr key={i} className="border-t border-gray-50">
                                            <td className="px-2 py-1.5">{r.seq}</td>
                                            <td className="px-2 py-1.5 font-black text-[#1C1C1E]">{r.name}</td>
                                            <td className="px-2 py-1.5">{r.department || '-'}</td>
                                            <td className="px-2 py-1.5">{r.birth_year || ''}</td>
                                            <td className={`px-2 py-1.5 ${r.s1_leave ? 'text-red-600' : ''}`}>{semText(r.s1_start, r.s1_end, r.s1_leave)}</td>
                                            <td className={`px-2 py-1.5 ${r.s2_leave ? 'text-red-600' : ''}`}>{semText(r.s2_start, r.s2_end, r.s2_leave)}</td>
                                            <td className="px-2 py-1.5">{r.preferred_days.join(',')}</td>
                                            <td className="px-2 py-1.5 text-red-600">{r.unavailable_days.join(',')}</td>
                                            <td className="px-2 py-1.5">{r.opt_out ? '비희망' : ''}</td>
                                            <td className="px-2 py-1.5 text-ios-gray">{r.memo}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {teachers.length > 0 && (
                            <div className="flex gap-2 text-sm font-black">
                                {[[true, `기존 ${teachers.length}명 지우고 새로 등록`], [false, '기존 명단에 추가']].map(([v, t]) => (
                                    <button key={t} onClick={() => setReplace(v)} className={`flex-1 py-2.5 rounded-xl border-2 ${replace === v ? 'border-ios-indigo bg-ios-indigo/5 text-[#1C1C1E]' : 'border-gray-100 text-ios-gray'}`}>{t}</button>
                                ))}
                            </div>
                        )}
                        <div className="flex gap-2">
                            <button onClick={() => setPreview(null)} className="flex-1 py-3 rounded-xl text-sm font-black bg-gray-100">취소</button>
                            <button onClick={doImport} disabled={importing} className="flex-[2] py-3 rounded-xl text-sm font-black text-white bg-[#1C1C1E] disabled:opacity-40">{importing ? '등록 중...' : `${year}학년도 명단으로 등록`}</button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    );
}
