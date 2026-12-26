// 담임이 올린 추천 포기 신청 중 아직 처리되지 않은 건수
// (포기 신청 여부는 applications.scanned_doc_url 에 JSON 으로 함께 저장된다)
import { supabase } from './supabaseClient'

export async function countPendingAbandons() {
  if (!supabase) return 0
  const { data, error } = await supabase
    .from('applications')
    .select('scanned_doc_url')
    .eq('is_abandoned', false)
    .not('scanned_doc_url', 'is', null)
  if (error || !data) return 0
  return data.filter(({ scanned_doc_url: raw }) => {
    try { return JSON.parse(raw)?.abandon_requested === true } catch { return false }
  }).length
}
