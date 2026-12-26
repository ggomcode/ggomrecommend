import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// ────────────────────────────────────────────────────────────────
// 교사 그룹 (교사가 학습 공간을 이용할 때)
//   · 학번: 't' + 내선번호 (예: t731)
//   · 전화번호: 휴대폰 또는 내선형(0XX-XXX-XXXX) — 내선형은 교사만
//   · 환경 설정의 '교사 그룹 사용'(configs.teacher_group = { enabled: true })을 켰을 때만
//     교사 입력·표시·필터가 보임. 끄면 화면에서 교사 관련 표시가 모두 사라짐
// ────────────────────────────────────────────────────────────────

const LS_KEY = 'sca_teacher_group';

export const isTeacherCode = (code) => /^t\d{1,6}$/i.test(String(code ?? '').replace(/[\s-]/g, ''));

/** 입력칸 정리: 교사 그룹을 쓰면 't'로 시작하는 입력을 허용, 아니면 숫자 5자리 */
export function cleanCodeInput(value, allowTeacher) {
    const s = String(value ?? '').replace(/[\s-]/g, '');
    if (allowTeacher && /^t/i.test(s)) return 't' + s.slice(1).replace(/\D/g, '').slice(0, 6);
    return s.replace(/\D/g, '').slice(0, 5);
}

/** 학번 형식이 맞는지 (학생 5자리, 교사 그룹을 쓰면 t + 숫자) */
export const codeValid = (code, allowTeacher) => /^\d{5}$/.test(code) || (!!allowTeacher && isTeacherCode(code));

/** 전화번호 형식 (숫자만): 휴대폰 01로 시작 10~11자리, 교사는 0으로 시작 9~11자리도 허용 */
export const phoneValid = (digits, teacher) => /^01\d{8,9}$/.test(digits) || (!!teacher && /^0\d{8,10}$/.test(digits));

/** 엑셀·명단의 학번 정리: 교사는 't' + 숫자, 학생은 5자리 */
export function normalizeCode(raw) {
    const s = String(raw ?? '').trim();
    if (isTeacherCode(s)) return 't' + s.replace(/\D/g, '');
    const digits = s.replace(/\D/g, '');
    return digits ? digits.padStart(5, '0') : '';
}

/** 학년 묶음 키: 학생은 학번 첫 자리, 교사는 't' */
export const gradeKeyOf = (code) => (isTeacherCode(code) ? 't' : String(code ?? '')[0] || '');
export const gradeLabelOf = (key) => (key === 't' ? '교사' : key ? `${key}학년` : '학년 미상');

const cached = () => { try { return localStorage.getItem(LS_KEY) === '1'; } catch { return false; } };

let shared = null;   // 한 화면에서 여러 번 불러도 한 번만 읽음

export async function loadTeacherGroup() {
    const { data } = await supabase.from('configs').select('value').eq('key', 'teacher_group').maybeSingle();
    const on = !!data?.value?.enabled;
    try { localStorage.setItem(LS_KEY, on ? '1' : '0'); } catch { /* 무시 */ }
    return on;
}

export async function saveTeacherGroup(on) {
    const { error } = await supabase.from('configs').upsert({ key: 'teacher_group', value: { enabled: !!on }, updated_at: new Date().toISOString() });
    if (error) throw error;
    try { localStorage.setItem(LS_KEY, on ? '1' : '0'); } catch { /* 무시 */ }
    shared = Promise.resolve(!!on);
}

/** 교사 그룹 사용 여부 (화면 표시용) */
export function useTeacherGroup() {
    const [on, setOn] = useState(cached);
    useEffect(() => {
        let alive = true;
        if (!shared) shared = loadTeacherGroup().catch(() => cached());
        shared.then((v) => { if (alive) setOn(v); });
        return () => { alive = false; };
    }, []);
    return on;
}
