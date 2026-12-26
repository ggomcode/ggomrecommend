// 재학생 중 전 학년 석차등급(gpa_overall)이 들어 있는 학생 수
import { supabase } from '../../../utils/supabaseClient.js'

export async function countGpaReadiness() {
  if (!supabase) return { total: 0, ready: 0, missing: 0 }
  const base = () => supabase.from('enrolled_students').select('id', { count: 'exact', head: true }).eq('is_enrolled', true)
  const [all, withGpa] = await Promise.all([base(), base().not('gpa_overall', 'is', null)])
  if (all.error) throw all.error
  if (withGpa.error) throw withGpa.error
  const total = all.count || 0
  const ready = withGpa.count || 0
  return { total, ready, missing: Math.max(0, total - ready) }
}
