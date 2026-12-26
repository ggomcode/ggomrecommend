import React, { useEffect, useState } from 'react';
import { X, FileCheck2, Clock, Trash2, Upload, Loader2, UserPlus, Printer, History } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useTeacherGroup, isTeacherCode, cleanCodeInput } from '../../lib/teacherGroup';

// ────────────────────────────────────────────────────────────────
// 학생 관리 → 학부모 동의(서명) 관리 + 한 명 추가
//   · 상태 배지: 전자 서명(대조됨/미대조) / 현장 서명 / 서면 / 임시 허용 / 오늘만 가능 / 서명 대기
//   · 서면 동의 확인: 종이 동의서를 받은 날짜 (+사진 선택) → 학부모 서명과 똑같이 입실 가능
//   · 임시 이용 허용: 정한 날짜까지 학부모 서명 없이 입실 가능
//   · 학부모 서명 취소: 학부모가 직접 서명하지 않은 것으로 의심될 때
//   · 포털 표시: 포털 미등록 / 이름 다름 / 번호 미대조 / 졸업생
// ────────────────────────────────────────────────────────────────

const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const md = (d) => { if (!d) return ''; const s = String(d).slice(0, 10).split('-'); return `${Number(s[1])}/${Number(s[2])}`; };

export const consentKind = (a, flag) => {
    const c = flag?.consent;
    if (!c) return null;
    if (c.done) {
        const m = c.method || a.parent_consent_method || 'electronic';
        if (m === 'paper') return { key: 'done', label: '서면', cls: 'bg-ios-indigo/10 text-ios-indigo' };
        if (m === 'onsite') return { key: 'done', label: '현장 서명', cls: 'bg-success-soft text-success' };
        return a.parent_phone_verified
            ? { key: 'done', label: '전자 서명 · 대조됨', cls: 'bg-success-soft text-success' }
            : { key: 'done', label: '전자 서명 · 미대조', cls: 'bg-warning-soft text-warning', title: '포털에 학부모 번호가 없어 번호를 대조하지 못했습니다. 서명을 확인해 보세요.' };
    }
    if (!c.required) return null;   // 예전부터 쓰던 학생 (학부모 서명 의무 없음)
    if (c.temp_active) return { key: 'wait', label: `임시 허용 ~${md(c.temp_until)}`, cls: 'bg-warning-soft text-warning' };
    if (c.grace_today) return { key: 'wait', label: '오늘만 가능', cls: 'bg-warning-soft text-warning' };
    return { key: 'wait', label: '서명 대기 (입실 불가)', cls: 'bg-danger-soft text-danger' };
};

// 이용 기간 등록 표시: 이번 기간 미등록 / 사전 신청으로 등록 / 다음 기간 사전 신청
export const termStatus = (flag) => {
    const t = flag?.term;
    if (!t) return {};
    return {
        unregistered: t.in_use && !t.registered,
        viaApply: t.registered && t.via === 'apply',
        applications: t.applications || [],
    };
};

export function TermBadges({ flag }) {
    const st = termStatus(flag);
    const tags = [];
    if (st.unregistered) tags.push(['이번 기간 미등록', 'bg-gray-100 text-ios-gray', '이번 운영 기간에 아직 서약·등록하지 않았습니다.']);
    if (st.viaApply) tags.push([flag.term.device ? '사전 신청' : '사전 신청 · 첫 QR 전', 'bg-ios-indigo/10 text-ios-indigo', '집에서 사전 신청한 학생']);
    (st.applications || []).forEach((ap) => tags.push([
        `${ap.term_name} 신청${ap.parent_done ? '' : ' · 학부모 서명 대기'}`,
        ap.parent_done ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning',
        '다음 운영 기간 사전 신청',
    ]));
    if (!tags.length) return null;
    return (
        <div className="flex flex-wrap justify-center gap-1 mt-1">
            {tags.map(([t, c, title]) => <span key={t} title={title} className={`px-1.5 py-0.5 rounded-sm text-9 font-black ${c}`}>{t}</span>)}
        </div>
    );
}

// 포털 대조 표시
export function PortalBadges({ a, flag }) {
    const teacherOn = useTeacherGroup();
    const p = flag?.portal;
    const tags = [];
    if (isTeacherCode(a.student_id)) {
        // 교사 이용자: 포털 대조 없음. 교사 그룹을 쓸 때만 '교사' 표시
        if (teacherOn) tags.push(['교사', 'bg-ios-indigo/10 text-ios-indigo']);
    } else if (p?.available) {
        if (p.graduate) tags.push(['졸업생', 'bg-danger-soft text-danger']);
        else if (!p.in_portal) tags.push(['포털 미등록', 'bg-gray-100 text-ios-gray']);
        else if (!p.name_match) tags.push(['이름 다름', 'bg-warning-soft text-warning']);
    }
    if (a.phone_number && a.phone_verified === false) tags.push(['번호 미대조', 'bg-gray-100 text-ios-gray']);
    if (!tags.length) return null;
    return (
        <div className="flex flex-wrap justify-center gap-1 mt-1">
            {tags.map(([t, c]) => <span key={t} className={`px-1.5 py-0.5 rounded-sm text-9 font-black ${c}`}>{t}</span>)}
        </div>
    );
}

export function ConsentCell({ a, flag, onOpen }) {
    const k = consentKind(a, flag);
    return (
        <button onClick={() => onOpen(a)} title={k?.title || '학부모 동의 관리'}
            className={`px-2.5 py-1 rounded-full text-10 font-black whitespace-nowrap ${k ? k.cls : 'bg-gray-50 text-ios-gray/60'}`}>
            {k ? k.label : '해당 없음'}
        </button>
    );
}

export function ParentConsentModal({ a, flag, onClose, onDone, onPrint }) {
    const [paperDate, setPaperDate] = useState(kstToday());
    const [photo, setPhoto] = useState(null);
    const [tempUntil, setTempUntil] = useState(a.temp_allow_until || '');
    const [busy, setBusy] = useState(false);
    const [history, setHistory] = useState([]);           // 지난 운영 기간 등록 (서약서·서명)
    const k = consentKind(a, flag);

    useEffect(() => {
        supabase.from('pledge_history').select('*').eq('applicant_id', a.id).order('archived_at', { ascending: false })
            .then(({ data }) => setHistory(data || []));
    }, [a.id]);

    const me = async () => {
        const { data } = await supabase.auth.getUser();
        const id = data?.user?.id;
        if (!id) return '교사';
        const { data: p } = await supabase.from('profiles').select('full_name, username').eq('id', id).maybeSingle();
        return p?.full_name || p?.username || '교사';
    };

    const run = async (fn) => {
        setBusy(true);
        try { await fn(); onDone(); } catch (e) { alert('처리하지 못했습니다: ' + (e.message || e)); } finally { setBusy(false); }
    };

    const savePaper = () => run(async () => {
        if (!paperDate) throw new Error('받은 날짜를 고르세요.');
        let photoUrl = a.parent_paper_photo || null;
        if (photo) {
            const ext = (photo.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
            const path = `paper/${a.student_id}_${Date.now()}.${ext}`;
            const { error } = await supabase.storage.from('sca-parent-signatures').upload(path, photo, { contentType: photo.type });
            if (error) throw error;
            photoUrl = supabase.storage.from('sca-parent-signatures').getPublicUrl(path).data.publicUrl;
        }
        const { error } = await supabase.from('applicant_pool').update({
            parent_consent_method: 'paper', parent_paper_at: paperDate, parent_paper_by: await me(), parent_paper_photo: photoUrl,
        }).eq('id', a.id);
        if (error) throw error;
    });

    const saveTemp = (clear) => run(async () => {
        if (!clear && !tempUntil) throw new Error('날짜를 고르세요.');
        if (!clear && tempUntil < kstToday()) throw new Error('오늘 이후 날짜를 고르세요.');
        const { error } = await supabase.from('applicant_pool').update(
            clear ? { temp_allow_until: null, temp_allow_by: null } : { temp_allow_until: tempUntil, temp_allow_by: await me() },
        ).eq('id', a.id);
        if (error) throw error;
    });

    const cancelSign = () => {
        if (!confirm(`${a.name} 학생의 학부모 동의(서명·서면)를 취소할까요?\n취소하면 학부모 서명이 다시 도착할 때까지 입실할 수 없습니다.`)) return;
        run(async () => {
            const { error } = await supabase.from('applicant_pool').update({
                parent_signature: null, parent_consent_method: null, parent_signed_at: null, parent_phone_verified: null,
                parent_paper_at: null, parent_paper_by: null, parent_paper_photo: null, parent_consent_required: true,
            }).eq('id', a.id);
            if (error) throw error;
        });
    };

    return (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-xs z-50 flex items-center justify-center p-6">
            <div className="bg-white rounded-ios w-full max-w-md shadow-2xl animate-spring-up overflow-hidden max-h-[90vh] overflow-y-auto">
                <div className="p-6 space-y-5">
                    <div className="flex items-start justify-between">
                        <div>
                            <h4 className="text-14 font-black text-ios-ink">{a.student_id} {a.name} · 학부모 동의</h4>
                            <p className="text-11 font-bold text-ios-gray mt-1">현재: <b className="text-ios-ink">{k ? k.label : '해당 없음 (예전부터 이용한 학생)'}</b></p>
                        </div>
                        <button onClick={onClose} className="p-1 text-ios-gray"><X className="w-5 h-5" /></button>
                    </div>

                    {(a.parent_signature || a.parent_paper_photo) && (
                        <div className="bg-gray-50 rounded-xl p-3 space-y-2">
                            <p className="text-11 font-black text-ios-ink">
                                {a.parent_consent_method === 'paper'
                                    ? `서면 동의 · ${md(a.parent_paper_at)} · 확인 ${a.parent_paper_by || ''}`
                                    : `학부모 서명 · ${a.parent_signed_at ? new Date(a.parent_signed_at).toLocaleString() : ''}`}
                            </p>
                            <img src={a.parent_consent_method === 'paper' && a.parent_paper_photo ? a.parent_paper_photo : a.parent_signature}
                                alt="학부모 동의" className="w-full max-h-40 object-contain bg-white rounded-lg border border-gray-100" />
                        </div>
                    )}

                    <div className="space-y-2 border-t border-gray-100 pt-4">
                        <p className="text-xs font-black text-ios-ink flex items-center gap-1.5"><FileCheck2 className="w-4 h-4 text-ios-indigo" /> 서면 동의 확인</p>
                        <p className="text-10 font-bold text-ios-gray leading-relaxed">학부모님이 카카오톡이 없거나 서명이 어려울 때: [동의서 인쇄] → 학부모 서명을 받아 오면 확인하세요. 확인하면 바로 입실할 수 있습니다.</p>
                        <div className="flex flex-wrap items-center gap-2">
                            <button onClick={() => onPrint(a)} className="flex items-center gap-1 px-3 py-2 rounded-sm border border-gray-200 text-10 font-black"><Printer className="w-3.5 h-3.5" /> 동의서 인쇄</button>
                            <input type="date" value={paperDate} max={kstToday()} onChange={(e) => setPaperDate(e.target.value)} className="border border-gray-200 rounded-sm px-2 py-1.5 text-xs font-bold" />
                            <label className="flex items-center gap-1 px-3 py-2 rounded-sm border border-gray-200 text-10 font-black cursor-pointer">
                                <Upload className="w-3.5 h-3.5" /> {photo ? '사진 선택됨' : '사진(선택)'}
                                <input type="file" accept="image/*" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
                            </label>
                            <button onClick={savePaper} disabled={busy} className="px-3 py-2 rounded-sm bg-ios-indigo text-white text-10 font-black disabled:opacity-50">서면 동의 확인</button>
                        </div>
                    </div>

                    <div className="space-y-2 border-t border-gray-100 pt-4">
                        <p className="text-xs font-black text-ios-ink flex items-center gap-1.5"><Clock className="w-4 h-4 text-ios-amber" /> 임시 이용 허용</p>
                        <p className="text-10 font-bold text-ios-gray leading-relaxed">동의서를 받기 전까지 정한 날짜까지만 학부모 서명 없이 입실할 수 있게 합니다.</p>
                        <div className="flex flex-wrap items-center gap-2">
                            <input type="date" value={tempUntil || ''} min={kstToday()} onChange={(e) => setTempUntil(e.target.value)} className="border border-gray-200 rounded-sm px-2 py-1.5 text-xs font-bold" />
                            <span className="text-10 font-bold text-ios-gray">까지</span>
                            <button onClick={() => saveTemp(false)} disabled={busy} className="px-3 py-2 rounded-sm bg-ios-amber text-white text-10 font-black disabled:opacity-50">허용</button>
                            {a.temp_allow_until && <button onClick={() => saveTemp(true)} disabled={busy} className="px-3 py-2 rounded-sm bg-gray-100 text-ios-gray text-10 font-black">허용 해제</button>}
                        </div>
                        {a.temp_allow_until && <p className="text-10 font-bold text-ios-gray">현재 {md(a.temp_allow_until)}까지 허용 ({a.temp_allow_by || ''})</p>}
                    </div>

                    {(a.parent_signature || a.parent_consent_method) && (
                        <div className="border-t border-gray-100 pt-4">
                            <button onClick={cancelSign} disabled={busy} className="flex items-center gap-1.5 text-11 font-black text-ios-rose">
                                <Trash2 className="w-4 h-4" /> 학부모 동의 취소 (학부모가 직접 서명하지 않은 것 같을 때)
                            </button>
                        </div>
                    )}
                    {history.length > 0 && (
                        <div className="space-y-2 border-t border-gray-100 pt-4">
                            <p className="text-xs font-black text-ios-ink flex items-center gap-1.5"><History className="w-4 h-4 text-ios-gray" /> 지난 운영 기간 서약서</p>
                            {history.map((h) => {
                                const d = h.data || {};
                                const parent = d.parent_consent_method === 'paper' ? '서면' : d.parent_signature ? '학부모 서명' : (d.parent_consent_required ? '학부모 서명 없음' : '');
                                return (
                                    <div key={h.id} className="flex items-center justify-between gap-2 bg-gray-50 rounded-sm px-3 py-2">
                                        <div className="min-w-0">
                                            <p className="text-11 font-black text-ios-ink truncate">{h.term_name || '이전 기간'}{h.term_start ? ` (${md(h.term_start)}~${md(h.term_end)})` : ''}</p>
                                            <p className="text-10 font-bold text-ios-gray">
                                                {d.pledged_at ? `서약 ${new Date(d.pledged_at).toLocaleDateString()}` : '서약 없음'}{parent ? ` · ${parent}` : ''}{d.phone_number ? ` · ${d.phone_number}` : ''}
                                            </p>
                                        </div>
                                        {d.pledge_accepted && (
                                            <button onClick={() => onPrint({ ...a, ...d })} className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-gray-200 text-10 font-black">
                                                <Printer className="w-3.5 h-3.5" /> 인쇄
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    {busy && <Loader2 className="w-5 h-5 animate-spin text-ios-gray mx-auto" />}
                </div>
            </div>
        </div>
    );
}

// 포털에 없는 학생 한 명 추가 (이름 + 학번)
export function AddStudentModal({ onClose, onDone, existingIds }) {
    const teacherOn = useTeacherGroup();
    const [name, setName] = useState('');
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const save = async () => {
        const n = name.normalize('NFC').trim();
        if (!n) { setErr('이름을 입력하세요.'); return; }
        if (!/^[1-3]\d{4}$/.test(code) && !(teacherOn && isTeacherCode(code))) {
            setErr(teacherOn ? '학번은 5자리(예: 30101) 또는 교사는 t + 내선번호(예: t731)로 입력하세요.' : '학번은 5자리로 입력하세요. (예: 30101)'); return;
        }
        if (existingIds.has(code)) { setErr('이미 등록된 학번입니다.'); return; }
        setBusy(true);
        const { error } = await supabase.from('applicant_pool').insert({ name: n, student_id: code, role: 'student', status: 'approved' });
        setBusy(false);
        if (error) { setErr('추가하지 못했습니다: ' + error.message); return; }
        onDone();
    };
    return (
        <div className="fixed inset-0 bg-black/20 backdrop-blur-xs z-50 flex items-center justify-center p-6">
            <div className="bg-white rounded-ios w-full max-w-sm shadow-2xl animate-spring-up p-6 space-y-4">
                <h4 className="text-14 font-black text-ios-ink flex items-center gap-2"><UserPlus className="w-4 h-4 text-ios-indigo" /> 학생 한 명 추가</h4>
                <p className="text-10 font-bold text-ios-gray leading-relaxed">포털 명단에 없는 학생(전입생 등)을 직접 추가합니다. 목록에 '포털 미등록'으로 표시되고, 휴대폰 번호는 대조하지 않습니다.</p>
                <input value={code} onChange={(e) => setCode(cleanCodeInput(e.target.value, teacherOn))} inputMode={teacherOn ? 'text' : 'numeric'}
                    placeholder={teacherOn ? '학번 5자리 (예: 30101) · 교사 t731' : '학번 5자리 (예: 30101)'}
                    className="w-full border border-gray-200 rounded-sm px-3 py-2.5 text-sm font-bold" />
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름"
                    className="w-full border border-gray-200 rounded-sm px-3 py-2.5 text-sm font-bold" />
                {err && <p className="text-11 font-black text-ios-rose">{err}</p>}
                <div className="grid grid-cols-2 gap-3">
                    <button onClick={onClose} className="py-3 bg-gray-100 text-ios-gray rounded-sm text-xs font-black">취소</button>
                    <button onClick={save} disabled={busy} className="py-3 bg-ios-indigo text-white rounded-sm text-xs font-black disabled:opacity-50">{busy ? '추가 중...' : '추가'}</button>
                </div>
            </div>
        </div>
    );
}
