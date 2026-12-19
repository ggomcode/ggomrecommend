import React, { useMemo, useState } from 'react';
import { AlertTriangle, Eye, Trash2, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import usePortalTitle from '../../lib/usePortalTitle';

// ────────────────────────────────────────────────────────────────
// 학년도 초기화 (환경 설정 맨 아래, 관리자)
//  · 학년도(3월 1일 ~ 다음 해 2월 말일)의 기록 중 고른 항목만 지움 (서버 sca.reset_academic_year)
//  · [미리 보기]로 지울 건수를 먼저 확인 → 'YYYY학년도 초기화' 를 정확히 입력해야 실행
//  · 학습 공간·좌석 배치·세션 시간표·요일 설정·키오스크·환경 설정은 그대로 남음
//  · 지운 감독 서명·서약서 서명의 그림 파일도 저장소(Storage)에서 함께 지움
// ────────────────────────────────────────────────────────────────
const schoolYearOf = (d = new Date()) => (d.getMonth() + 1 >= 3 ? d.getFullYear() : d.getFullYear() - 1);

// 서명 그림 주소(…/storage/v1/object/public/<버킷>/<경로>) → 버킷별로 저장소에서 지움 (100개씩)
const SIGN_BUCKETS = ['sca-signatures', 'sca-student-signatures', 'sca-parent-signatures'];
async function removeSignatureFiles(urls) {
    const byBucket = {};
    (urls || []).forEach((u) => {
        const m = String(u).match(/\/object\/public\/([^/]+)\/(.+?)(\?.*)?$/);
        if (m && SIGN_BUCKETS.includes(m[1])) (byBucket[m[1]] = byBucket[m[1]] || []).push(decodeURIComponent(m[2]));
    });
    let removed = 0, failed = 0;
    for (const [bucket, paths] of Object.entries(byBucket)) {
        for (let i = 0; i < paths.length; i += 100) {
            const chunk = paths.slice(i, i + 100);
            const { data, error } = await supabase.storage.from(bucket).remove(chunk);
            if (error) failed += chunk.length;
            else removed += data?.length || 0;
        }
    }
    return { removed, failed };
}

const PARTS = [
    { id: 'attendance', label: '출결 기록', desc: '입·퇴실 기록, 출결 확정 기록(통계·랭킹), 퇴실 누락 3회 해제 기록', on: true },
    { id: 'duty', label: '감독 기록', desc: '감독표·감독 서명, 감독 변경 기록, 그 학년도의 감독 배정 설정', on: true },
    { id: 'duty_teachers', label: '감독 배정 후보 명단', desc: '그 학년도의 감독 배정 후보(교사) 명단', on: false },
    { id: 'schedule', label: '학습 일정', desc: '운영 기간·학기, 휴무일, 날짜별 세션 조정, 특별 세션 (세션 시간표·요일 설정은 남김)', on: false },
    { id: 'students', label: '학생 명단 전체', desc: '모든 학생과 휴대폰 등록·서약, 그리고 모든 입·퇴실 기록 (학년도와 관계없이). 새 명단은 엑셀이나 {portal}에서 다시 가져옵니다.', on: false, danger: true },
];

export default function YearResetCard() {
  const portalTitle = usePortalTitle();
    const [year, setYear] = useState(schoolYearOf());
    const [parts, setParts] = useState(() => PARTS.filter((p) => p.on).map((p) => p.id));
    const [preview, setPreview] = useState(null);      // { key, counts }
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState(null);

    const key = useMemo(() => `${year}|${[...parts].sort().join(',')}`, [year, parts]);
    const phrase = `${year}학년도 초기화`;
    const range = `${year}. 3. 1. ~ ${year + 1}. 2. ${new Date(year + 1, 2, 0).getDate()}.`;
    const previewOk = preview && preview.key === key;

    const toggle = (id) => { setParts((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); setDone(null); };

    const call = async (dryRun) => {
        setBusy(true);
        const { data, error } = await supabase.rpc('reset_academic_year', {
            p_year: year, p_parts: parts, p_confirm: dryRun ? null : confirm.trim(), p_dry_run: dryRun,
        });
        setBusy(false);
        if (error) { alert(error.message); return null; }
        return data;
    };

    const runPreview = async () => {
        if (!parts.length) return alert('지울 항목을 하나 이상 고르세요.');
        const data = await call(true);
        if (data) { setPreview({ key, counts: data.counts || {} }); setDone(null); }
    };

    const runReset = async () => {
        if (!previewOk) return alert('먼저 [미리 보기]로 지울 건수를 확인하세요.');
        if (confirm.trim() !== phrase) return alert(`확인 문구 '${phrase}' 를 정확히 입력하세요.`);
        if (!window.confirm(`${year}학년도 기록을 정말 지울까요?\n지운 기록은 되돌릴 수 없습니다.`)) return;
        const data = await call(false);
        if (!data) return;
        // 기록을 지운 뒤 서명 그림 파일도 저장소에서 지움 (실패해도 기록 삭제는 이미 끝남)
        let files = null;
        if (data.files?.length) {
            setBusy(true);
            files = await removeSignatureFiles(data.files);
            setBusy(false);
        }
        setDone({ counts: data.counts || {}, files });
        setPreview(null);
        setConfirm('');
    };

    const countRows = (counts) => Object.entries(counts);

    return (
        <section className="space-y-4">
            <div className="flex items-center gap-3">
                <AlertTriangle className="w-5 h-5 text-ios-rose" />
                <h3 className="text-lg font-black text-[#1C1C1E]">학년도 초기화</h3>
            </div>
            <div className="p-6 rounded-2xl border-2 border-ios-rose/20 bg-ios-rose/[0.03] space-y-5">
                <p className="text-xs font-bold text-ios-gray leading-relaxed">
                    새 학년도를 시작할 때 지난 학년도 기록을 지웁니다. <b className="text-[#1C1C1E]">지운 기록은 되돌릴 수 없으니</b>, 필요한 기록(감독 서명부·출결 요약표 등)은 먼저 인쇄하거나 저장하세요.
                    학습 공간·좌석 배치·세션 시간표·요일 설정·키오스크·환경 설정은 그대로 남습니다.
                </p>

                <div className="flex flex-wrap items-center gap-3">
                    <select value={year} onChange={(e) => { setYear(Number(e.target.value)); setDone(null); }}
                        className="text-sm font-black border border-gray-200 rounded-lg px-3 py-2 bg-white">
                        {[schoolYearOf() - 2, schoolYearOf() - 1, schoolYearOf()].map((y) => <option key={y} value={y}>{y}학년도</option>)}
                    </select>
                    <span className="text-xs font-bold text-ios-gray">{range}</span>
                </div>

                <div className="space-y-2">
                    {PARTS.map((p) => (
                        <label key={p.id} className={`flex items-start gap-3 p-3 rounded-xl bg-white border cursor-pointer ${parts.includes(p.id) ? (p.danger ? 'border-ios-rose' : 'border-[#1C1C1E]/30') : 'border-gray-100'}`}>
                            <input type="checkbox" checked={parts.includes(p.id)} onChange={() => toggle(p.id)} className="mt-1 w-4 h-4" />
                            <span>
                                <span className={`block text-sm font-black ${p.danger ? 'text-ios-rose' : 'text-[#1C1C1E]'}`}>{p.label}</span>
                                <span className="block text-[11px] font-bold text-ios-gray leading-relaxed">{p.desc.replace('{portal}', portalTitle)}</span>
                            </span>
                        </label>
                    ))}
                </div>

                <button onClick={runPreview} disabled={busy || !parts.length}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-black bg-white border border-gray-200 disabled:opacity-40">
                    <Eye className="w-4 h-4" /> {busy && !previewOk ? '계산 중...' : '미리 보기 (지울 건수)'}
                </button>

                {previewOk && (
                    <div className="space-y-3">
                        <div className="bg-white rounded-xl border border-gray-100 divide-y divide-gray-50">
                            {countRows(preview.counts).length === 0
                                ? <p className="px-4 py-3 text-sm font-bold text-ios-gray">지울 기록이 없습니다.</p>
                                : countRows(preview.counts).map(([k, v]) => (
                                    <div key={k} className="flex justify-between px-4 py-2 text-sm font-bold">
                                        <span className="text-ios-gray">{k}</span><span className="tabular-nums text-[#1C1C1E]">{v.toLocaleString()}건</span>
                                    </div>
                                ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={`'${phrase}' 입력`}
                                className="flex-1 min-w-[200px] text-sm font-bold border border-gray-200 rounded-lg px-3 py-2 bg-white" />
                            <button onClick={runReset} disabled={busy || confirm.trim() !== phrase}
                                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-black text-white bg-ios-rose disabled:opacity-30">
                                <Trash2 className="w-4 h-4" /> {busy ? '지우는 중...' : `${year}학년도 초기화`}
                            </button>
                        </div>
                    </div>
                )}

                {done && (
                    <div className="bg-white rounded-xl border border-ios-emerald/30 p-4 space-y-1">
                        <p className="flex items-center gap-1.5 text-sm font-black text-ios-emerald"><CheckCircle2 className="w-4 h-4" /> {year}학년도 초기화를 마쳤습니다.</p>
                        {countRows(done.counts).filter(([k]) => k !== '서명 그림 파일').map(([k, v]) => <p key={k} className="text-xs font-bold text-ios-gray">· {k} {v.toLocaleString()}건 삭제</p>)}
                        {done.files && (
                            <p className={`text-xs font-bold ${done.files.failed ? 'text-ios-rose' : 'text-ios-gray'}`}>
                                · 서명 그림 파일 {done.files.removed.toLocaleString()}개 삭제
                                {done.files.failed ? ` (${done.files.failed}개는 지우지 못함 — Supabase → Storage 에서 직접 지울 수 있습니다)` : ''}
                            </p>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}
