import { supabase } from './supabase'
// ggomsuite 와 완전히 같은 복호화/해시 함수를 그대로 사용 (암호화 키·해시 규칙 불일치 방지)
import { decryptText } from '../../../src/utils/cryptoUtils.js'
import { hashPhone } from '../../../src/utils/phoneUtils.js'

// ────────────────────────────────────────────────────────────────
// ggomsuite 재학생 명단(public.enrolled_students) 연동
//  · importEnrolledStudents : 재학생을 꼼스카 신청자 명단(sca.applicant_pool)으로 가져오기
//  · verifyStudentPhone     : 서약 시 입력한 휴대폰 번호를 ggomsuite 등록 번호와 대조
// ────────────────────────────────────────────────────────────────

const PAGE = 1000

async function fetchAll(buildQuery) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await buildQuery().range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < PAGE) break
  }
  return rows
}

const keyOf = (name, studentId) => `${String(name).normalize('NFC').replace(/\s+/g, '')}|${studentId}`
const cleanCode = (v) => String(v ?? '').replace(/\D/g, '')

/**
 * ggomsuite 재학생을 꼼스카 명단에 추가합니다. 이미 있는 학생(이름+학번 동일)은 건너뜁니다.
 * @returns {{ found:number, added:number, skipped:number, invalid:number, byGrade:Record<string,number> }}
 */
export async function importEnrolledStudents() {
  const enrolled = await fetchAll(() =>
    supabase.schema('public')
      .from('enrolled_students')
      .select('student_code, name, grade, status')
      .eq('is_enrolled', true)
      .order('student_code', { ascending: true })
  )

  const existing = await fetchAll(() =>
    supabase.from('applicant_pool').select('name, student_id')
  )
  const existingKeys = new Set(existing.map(r => keyOf(r.name, r.student_id)))

  const toInsert = []
  const byGrade = {}
  let invalid = 0
  let skipped = 0

  for (const row of enrolled) {
    if (row.status === 'rejected') { invalid++; continue }
    const code = cleanCode(row.student_code)
    const name = (await decryptText(row.name)).trim()
    if (code.length !== 5 || !name || name.startsWith('enc:')) { invalid++; continue }

    const key = keyOf(name, code)
    if (existingKeys.has(key)) { skipped++; continue }
    existingKeys.add(key)

    toInsert.push({ name, student_id: code, role: 'student', status: 'approved' })   // 관리자가 가져옴 = 바로 승인
    const g = String(row.grade ?? code[0])
    byGrade[g] = (byGrade[g] || 0) + 1
  }

  for (let i = 0; i < toInsert.length; i += 500) {
    const { error } = await supabase
      .from('applicant_pool')
      .upsert(toInsert.slice(i, i + 500), { onConflict: 'name,student_id', ignoreDuplicates: true })
    if (error) throw error
  }

  return { found: enrolled.length, added: toInsert.length, skipped, invalid, byGrade }
}

/**
 * 서약 시 입력한 학생 휴대폰 번호를 ggomsuite 등록 번호(해시)와 대조합니다.
 * ggomsuite 에 해당 학번이 없거나 번호가 등록되지 않은 학생은 대조 없이 통과합니다.
 * @returns {Promise<{ checked: boolean, ok: boolean }>}
 */
export async function verifyStudentPhone(studentId, phone) {
  const code = cleanCode(studentId)
  if (!code) return { checked: false, ok: true }

  const { data, error } = await supabase
    .schema('public')
    .from('enrolled_students')
    .select('student_phone_hash')
    .eq('student_code', code)
    .eq('is_enrolled', true)
    .maybeSingle()

  if (error || !data?.student_phone_hash) return { checked: false, ok: true }

  const inputHash = await hashPhone(phone)
  return { checked: true, ok: inputHash === data.student_phone_hash }
}
