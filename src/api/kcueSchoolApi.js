// 구글 시트 '기본통계' · '진급명렬' 대체 (서버: scratch/kcue_supabase_phase21_year_stats_promotion.sql)
import { supabase } from '../utils/supabaseClient'
import { encryptText, hashText } from '../utils/cryptoUtils'
import { hashPhone } from '../utils/phoneUtils'

async function rpc(name, params = {}) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data, error } = await supabase.rpc(name, params)
  if (error) {
    const msg = String(error.message || '')
    if (msg === 'forbidden') throw new Error('권한이 없는 계정입니다. (대입통계 허용 목록에 등록된 교사·관리자만 가능)')
    if (/Could not find the function|schema cache/.test(msg)) throw new Error(`서버에 이 기능이 아직 없습니다. 관리자에게 ${/promotion_(apply|undo|last_run)/.test(name) ? '23' : '21'}단계 SQL 실행을 요청하세요.`)
    throw new Error(msg || '서버 오류가 발생했습니다.')
  }
  return data
}

/** 학년도별 3학년 학급 수·학생 수 → [{ year, class_count, student_count, updated_at }] */
export const getSchoolYearStats = () => rpc('kcue_school_year_stats')

/** 한 학년도 저장 (둘 다 비우면 그 학년도 삭제) */
export const saveSchoolYearStats = (year, classCount, studentCount) =>
  rpc('kcue_staff_school_year_stats_save', {
    p_year: String(year),
    p_class_count: classCount === '' || classCount == null ? null : Number(classCount),
    p_student_count: studentCount === '' || studentCount == null ? null : Number(studentCount),
  })

/** 진급명렬 (신 학사학년도 기준) */
export const listPromotion = (newYear) => rpc('kcue_staff_promotion_list', { p_new_year: Number(newYear) })
export const savePromotion = (newYear, rows, replace = false) =>
  rpc('kcue_staff_promotion_save', { p_new_year: Number(newYear), p_rows: rows, p_replace: !!replace })
export const deletePromotion = (id) => rpc('kcue_staff_promotion_delete', { p_id: id })

// ── 진급 실행 (서버 phase23) ──
const pad2 = (n) => String(Number(n) || 0).padStart(2, '0')
export const studentCodeOf = (grade, cls, no) => `${Number(grade)}${pad2(cls)}${pad2(no)}`

/**
 * 진급 계획 만들기 (화면에서 미리보기용, 서버에는 아직 아무것도 보내지 않음)
 * @param {object[]} roster 진급명렬 (kcue_staff_promotion_list 결과)
 * @param {number} gradYear 졸업생 학번 앞 4자리 (= 지금 3학년의 대입학년도)
 * @returns {Promise<{ graduates, moves, inserts, untouched, problems, blocking }>}
 */
export async function buildPromotionPlan(roster, gradYear) {
  if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.')
  const { data: enrolled, error } = await supabase
    .from('enrolled_students')
    .select('id, student_code, grade, class_no, student_no, name_hash, is_enrolled')
    .eq('is_enrolled', true)
  if (error) throw new Error(error.message)

  const bySlot = new Map((enrolled || []).filter((s) => s.grade && s.class_no && s.student_no)
    .map((s) => [`${s.grade}-${s.class_no}-${s.student_no}`, s]))
  const problems = []          // { level: 'error'|'warn', text }
  const moves = []
  const inserts = []
  const usedIds = new Set()

  for (const p of roster || []) {
    const label = `${p.old_name || p.new_name || ''} (구 ${p.old_grade || '-'}-${p.old_class || '-'}-${p.old_no || '-'} → 신 ${p.new_grade || '-'}-${p.new_class || '-'}-${p.new_no || '-'})`
    if (!p.new_grade || !p.new_class || !p.new_no) { problems.push({ level: 'error', text: `신 학년·반·번호가 비어 있음: ${label}` }); continue }
    const newCode = studentCodeOf(p.new_grade, p.new_class, p.new_no)
    const newName = String(p.new_name || p.old_name || '').trim()
    const hasOld = p.old_grade && p.old_class && p.old_no && p.old_name
    const sPhone = String(p.student_phone || '').replace(/\D/g, '')
    const pPhone = String(p.parent_phone1 || p.parent_phone2 || '').replace(/\D/g, '')
    const phones = {
      student_phone_hash: sPhone ? await hashPhone(sPhone) : '',
      parent_phone_hash: pPhone ? await hashPhone(pPhone) : '',
    }
    if (hasOld) {
      const cur = bySlot.get(`${p.old_grade}-${p.old_class}-${p.old_no}`)
      if (!cur) {
        problems.push({ level: 'warn', text: `재학생 명단에 구 학번 학생이 없어 새 학생으로 넣음: ${label}` })
      } else {
        const oldHash = await hashText(String(p.old_name).trim())
        if (cur.name_hash && oldHash !== cur.name_hash) {
          problems.push({ level: 'error', text: `구 학번 학생의 이름이 명단과 다름: ${label}` })
          continue
        }
        if (usedIds.has(cur.id)) { problems.push({ level: 'error', text: `같은 학생이 진급명렬에 두 번 있음: ${label}` }); continue }
        usedIds.add(cur.id)
        const renamed = newName && newName !== String(p.old_name).trim()
        moves.push({
          id: cur.id, old_code: cur.student_code, new_code: newCode, label,
          grade: Number(p.new_grade), class_no: Number(p.new_class), student_no: Number(p.new_no),
          ...(renamed ? { name: await encryptText(newName), name_hash: await hashText(newName) } : {}),
          ...phones,
        })
        continue
      }
    }
    if (!newName) { problems.push({ level: 'error', text: `이름이 비어 있음: ${label}` }); continue }
    inserts.push({
      new_code: newCode, label, grade: Number(p.new_grade), class_no: Number(p.new_class), student_no: Number(p.new_no),
      name: await encryptText(newName), name_hash: await hashText(newName), ...phones,
    })
  }

  // 지금 3학년 → 졸업 (진급명렬에 따로 있는 학생은 그 줄을 따름: 유급 등)
  const graduates = (enrolled || [])
    .filter((s) => Number(s.grade) === 3 && !usedIds.has(s.id))
    .map((s) => {
      const base = /^\d{5}$/.test(String(s.student_code || '')) ? s.student_code : studentCodeOf(3, s.class_no, s.student_no)
      return { id: s.id, old_code: s.student_code, new_code: `${gradYear}${base}` }
    })
  const gradIds = new Set(graduates.map((g) => g.id))

  // 그대로 남는 재학생 (진급명렬에 없는 1·2학년: 전출·자퇴 등)
  const untouched = (enrolled || []).filter((s) => !usedIds.has(s.id) && !gradIds.has(s.id))

  // 새 학번 겹침 검사
  const seen = new Map()
  for (const x of [...moves, ...inserts]) {
    if (seen.has(x.new_code)) problems.push({ level: 'error', text: `신 학번 ${x.new_code}이(가) 겹침: ${seen.get(x.new_code)} / ${x.label}` })
    else seen.set(x.new_code, x.label)
  }
  const stayCodes = new Set(untouched.map((s) => s.student_code))
  for (const x of [...moves, ...inserts]) {
    if (stayCodes.has(x.new_code)) problems.push({ level: 'error', text: `신 학번 ${x.new_code}을(를) 진급명렬에 없는 재학생이 쓰고 있음: ${x.label}` })
  }
  const { data: gradTaken } = graduates.length
    ? await supabase.from('enrolled_students').select('student_code').in('student_code', graduates.map((g) => g.new_code))
    : { data: [] }
  for (const t of gradTaken || []) problems.push({ level: 'error', text: `졸업생 학번 ${t.student_code}이(가) 이미 명단에 있음 (이미 졸업 처리된 학년도인지 확인)` })

  return { graduates, moves, inserts, untouched, problems, blocking: problems.some((p) => p.level === 'error') }
}

/** 진급 실행 (계획을 그대로 서버로) */
export const applyPromotion = (newYear, gradYear, plan) => rpc('kcue_staff_promotion_apply', {
  p_new_year: Number(newYear), p_grad_year: Number(gradYear),
  p_plan: {
    graduates: plan.graduates.map(({ id, new_code }) => ({ id, new_code })),
    moves: plan.moves.map(({ label, old_code, ...m }) => m),
    inserts: plan.inserts.map(({ label, ...m }) => m),
  },
})
export const lastPromotionRun = () => rpc('kcue_staff_promotion_last_run')
export const undoPromotion = (run) => rpc('kcue_staff_promotion_undo', { p_run: run })
