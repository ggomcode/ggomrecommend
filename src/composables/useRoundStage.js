// 머리줄에 띄우는 "지금 차수 · 상태" 표시
import { ref, computed } from 'vue'
import { roundLabel, roundTerm, getPrincipalTermState } from '../utils/principalTerm'
import { fetchRoundSchedulesMap, computeRoundDisplayStatus } from '../utils/roundSchedule.js'
import { phaseName } from '../utils/roundPhaseNames.js'

const LOOK = {
  DRAFT: { dot: 'bg-yellow-500', text: 'text-amber-700' },
  taking: { dot: 'bg-green-500', text: 'text-green-700' },
  review: { dot: 'bg-blue-500', text: 'text-blue-700' },
  sealed: { dot: 'bg-slate-500', text: 'text-slate-600' },
}
const NONE = { label: '진행 중인 추천 선발 없음', dot: 'bg-slate-400', text: 'text-slate-500' }

/** @param fetchCurrentRound 관리자/담임 각자의 fetchLiveRound */
export function useRoundStage(fetchCurrentRound) {
  const round = ref(null)
  const schedules = ref({})
  const limits = ref({ 수시: 3, 정시: 1 })

  const stage = computed(() => {
    const r = round.value
    if (!r) return NONE
    const st = computeRoundDisplayStatus(r, schedules.value[r.id])
    const single = limits.value[roundTerm(r.id)] === 1
    return { label: `${roundLabel(r.id, { single })} · ${phaseName(st)}`, ...(LOOK[st] || LOOK.taking) }
  })

  async function refresh() {
    try {
      const [map, cur, term] = await Promise.all([fetchRoundSchedulesMap(), fetchCurrentRound(), getPrincipalTermState()])
      schedules.value = map
      round.value = cur
      limits.value = term.limits
    } catch {
      round.value = null
    }
  }

  return { round, stage, refresh }
}
