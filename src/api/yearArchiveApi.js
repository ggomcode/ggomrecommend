/**
 * 학년도 보관함 (학교장추천 · 농어촌)
 * - 초기화 직전에 해당 시스템 테이블 전체를 '그 학년도 자료'로 서버에 통째 보관
 * - 보관 자료는 API 비노출 스키마(kcue_private)에 있고, 대입통계 허용 목록 교사 계정만 RPC 로 접근
 */
import { supabase } from '../utils/supabaseClient'
import { getAdmissionYearNumber } from '../utils/academicYear'

export const ARCHIVE_MODULE_LABELS = {
  principal: '학교장추천',
  rural: '농어촌'
}

export const ARCHIVE_TABLE_LABELS = {
  applications: '추천 신청(지원서)',
  universities: '대학·전형 설정',
  regional_recommendations: '지역균형 요강',
  timeline_rounds: '선발 차수',
  enrolled_students: '학생 명단',
  config: '설정값',
  audit_logs: '작업 기록',
  rural_applications: '농어촌 신청(지망)',
  rural_tracks: '농어촌 전형 요강',
  student_rural_eligibility: '자격 검증 결과',
  student_rural_addresses: '주소 이력',
  student_academic_records: '학적(출신학교) 이력',
  rural_signatures: '서명'
}

/**
 * 초기화할 때 붙일 학년도:
 *  3~6월(새 학년도 준비 기간)에 초기화하면 방금 끝난 지난 학년도 자료, 그 밖에는 지금 학년도 자료
 *  예) 2027.03 초기화 → '2027', 2026.12 초기화 → '2027'
 */
export function getDefaultArchiveYear(date = new Date()) {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000)
  const m = kst.getUTCMonth() + 1
  const ay = getAdmissionYearNumber(date)
  return String(m >= 3 && m <= 6 ? Math.max(ay - 1, 2027) : ay)
}

function friendlyError(error) {
  const msg = String(error?.message || error || '')
  if (/forbidden|42501/i.test(msg) || error?.code === '42501') {
    return '보관 권한이 없는 계정입니다. 대입통계 허용 목록에 등록된 교사 계정으로 로그인해 주세요.'
  }
  if (/kcue_year_archive|function .* does not exist|PGRST202/i.test(msg)) {
    return '보관함 기능이 아직 서버에 설치되지 않았습니다. (kcue_supabase_phase6_year_archive.sql 실행 필요)'
  }
  return msg || '알 수 없는 오류'
}

async function rpc(name, args) {
  if (!supabase) throw new Error('서버에 연결되어 있지 않습니다.')
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(friendlyError(error))
  return data
}

export function createYearArchive(module, year, reason = null) {
  return rpc('kcue_year_archive_create', { p_module: module, p_year: String(year), p_reason: reason })
}

export async function listYearArchives(module) {
  return (await rpc('kcue_year_archive_list', { p_module: module })) || []
}

export async function getYearArchiveRows(archiveId, table) {
  return (await rpc('kcue_year_archive_rows', { p_archive_id: archiveId, p_table: table })) || []
}

export function deleteYearArchive(archiveId) {
  return rpc('kcue_year_archive_delete', { p_archive_id: archiveId })
}

/**
 * 초기화 전 보관. 하나라도 실패하면 예외 → 호출한 초기화는 진행하지 않음.
 * @param {('principal'|'rural')[]} modules
 * @param {string} reason
 */
export async function archiveBeforeReset(modules, reason) {
  const year = getDefaultArchiveYear()
  const done = []
  for (const m of modules) {
    try {
      done.push(await createYearArchive(m, year, `초기화 전 자동 보관: ${reason}`))
    } catch (e) {
      throw new Error(`초기화 전에 ${ARCHIVE_MODULE_LABELS[m] || m} 자료를 보관하지 못해 초기화를 중단했습니다. 삭제된 자료는 없습니다.\n(${e.message})`)
    }
  }
  return done
}
