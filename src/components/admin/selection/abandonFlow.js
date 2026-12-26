// 추천 포기 처리: 포기 표시 → 차순위 학생 승계. 관리자 직접 처리와 담임 신청 승인이 함께 쓴다.
import { recordAbandon, promoteNextEligibleStudent } from '../../../api/selectionDesk.js'
import { supabase } from '../../../utils/supabaseClient.js'

/** 포기원 PDF 를 올리고 공개 주소를 돌려준다 */
export async function uploadAbandonPdf(file, row) {
  const path = `abandoned_${row.student_id}_r${row.round_id}_u_${row.track_id}.pdf`
  const bucket = supabase.storage.from('documents')
  const { error } = await bucket.upload(path, file, { contentType: 'application/pdf', upsert: true })
  if (error) throw new Error('포기원 PDF 업로드에 실패했습니다: ' + error.message)
  return bucket.getPublicUrl(path).data.publicUrl
}

/**
 * 포기 처리 후 차순위 승계. 승계가 있으면 알림 문구를, 없으면 '' 를 돌려준다.
 * markAbandoned: 포기 표시 함수 (기본은 관리자용, 담임 화면은 담임용을 넘긴다)
 */
export async function abandonAndPromote(row, docUrl, markAbandoned = recordAbandon) {
  await markAbandoned(row.student_id, row.track_id, row.round_id, docUrl)
  try {
    const next = await promoteNextEligibleStudent(row.track_id, row.round_id)
    if (!next) return ''
    return [
      '',
      '',
      '🎉 [차순위 승계 알림]',
      `- 대학: ${next.univ_name} ${next.track_name}`,
      `- 차순위 후보인 ${next.name} (${next.student_code}) 학생이 새롭게 추천 후보명단에 자동 등록되었습니다.`,
    ].join('\n')
  } catch (e) {
    console.warn('차순위 승계 실패:', e)
    return ''
  }
}
