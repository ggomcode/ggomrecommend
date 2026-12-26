<template>
  <div class="px-4 py-8 sm:px-10">
    <header class="mb-5">
      <h1 class="m-0 text-2xl font-semibold text-slate-800">추천 결과</h1>
    </header>

    <p v-if="archiveMode" class="mb-5 rounded-xl border border-emerald-300 bg-emerald-50 px-5 py-3 text-sm font-bold text-emerald-900">
      2027대입 학교장추천 추천 결과 확정 대장 — 열람 전용
    </p>

    <GuideFold v-if="!isLoading && !loadFailure" :key="guide.key" class="mb-5" :storage-key="guide.key" :title="guide.title" :intro="guide.intro" :items="guide.items" />

    <p v-if="isLoading" class="rounded-xl bg-white py-20 text-center text-slate-400 ring-1 ring-slate-200">불러오는 중…</p>
    <p v-else-if="loadFailure" class="rounded-xl bg-red-50 py-20 text-center text-red-800">결과를 불러오지 못했습니다: {{ loadFailure }}</p>
    <p v-else-if="!rounds.length" class="rounded-xl bg-white py-20 text-center text-slate-400 ring-1 ring-slate-200">아직 열린 추천 선발이 없습니다.</p>

    <div v-else class="flex gap-6 flex-col">
      <section v-for="round in rounds" :key="round.id" class="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
        <header class="flex flex-wrap items-center gap-3 border-b border-slate-100 px-6 py-4">
          <h2 class="m-0 text-base font-semibold text-slate-800">{{ scopeName }} — {{ roundLabel(round.id) }} 결과</h2>
          <span class="rounded-full border px-3 py-0.5 text-xs font-bold" :class="PHASE_TONE[round.status] || PHASE_TONE.DRAFT">{{ phaseName(round.status) }}</span>
          <button
            v-if="isFinal(round)"
            type="button"
            class="ml-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-100 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-600 hover:bg-blue-100"
            @click="printRound(round.id)"
          ><Printer :size="13" /> 결과 보고서 인쇄</button>
        </header>

        <p v-if="round.status === 'DRAFT'" class="m-0 px-6 py-10 text-center text-slate-500">
          아직 지원서 접수 전입니다. 희망자 접수 기간: {{ periodText(round.schedule) }}
        </p>

        <template v-else>
          <p v-if="NOTICE[round.status]" class="m-0 border-b px-6 py-2.5 text-sm font-medium" :class="NOTICE[round.status].cls">{{ NOTICE[round.status].text }}</p>

          <p v-if="!(byRound[round.id] || []).length" class="m-0 px-6 py-10 text-center text-slate-400">
            {{ round.status === 'taking' ? '아직 등록된 지원서가 없습니다.' : round.status === 'review' ? '등록된 지원서 없이 마감되었습니다.' : '등록된 지원 결과가 없습니다.' }}
          </p>

          <ul v-else class="m-0 list-none divide-y divide-slate-100 p-0">
            <li v-for="s in byRound[round.id]" :key="s.student_id" class="px-6 py-4">
              <p class="m-0 mb-2 flex items-baseline gap-2">
                <b class="text-slate-800">{{ s.name }}</b>
                <span class="font-mono text-xs text-slate-400">{{ s.student_code }}</span>
                <span v-if="auth.grade !== 0 && s.seq_no != null" class="text-xs text-slate-400">{{ s.seq_no }}번</span>
              </p>
              <div class="flex gap-2 flex-col">
                <div
                  v-for="r in s.results"
                  :key="r.track_id"
                  class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-4 py-2.5"
                  :class="ROW_TONE[stateOf(r, round).tone]"
                >
                  <div class="min-w-48 flex-1">
                    <p class="m-0 text-sm font-semibold text-slate-800">{{ r.univ_name }} · {{ r.track_name }}</p>
                    <p v-if="r.department_name" class="m-0 text-xs text-slate-500">{{ r.department_name }}</p>
                  </div>
                  <div class="w-20 text-center">
                    <p class="m-0 text-xs text-slate-400">순위</p>
                    <p class="m-0 font-bold text-slate-800">{{ r.ranking ?? '-' }}위<span v-if="stateOf(r, round).tone === 'tie'" class="ml-0.5 text-xs font-semibold text-amber-600">동점</span></p>
                  </div>
                  <div class="w-40">
                    <p class="m-0 text-xs text-slate-400">석차등급 / 환산점수</p>
                    <p class="m-0 text-sm font-semibold text-slate-800">{{ r.score_text || showScore(r.total_score) }}</p>
                  </div>
                  <span class="w-24 text-center text-sm font-bold" :class="LABEL_TONE[stateOf(r, round).label]">{{ stateOf(r, round).label }}</span>
                  <div class="w-28 text-right">
                    <button v-if="stateOf(r, round).action === 'print'" type="button" class="cursor-pointer rounded-lg border border-rose-300 bg-rose-50 px-3 py-1 text-sm font-semibold text-rose-600 hover:bg-rose-100" @click="printAbandonmentForm(r)">포기원 인쇄</button>
                    <button v-else-if="stateOf(r, round).action === 'approve'" type="button" class="cursor-pointer rounded-lg bg-rose-600 px-3 py-1 text-sm font-semibold text-white hover:bg-rose-700" @click="approveAbandon(r)">포기 승인</button>
                    <button v-else-if="stateOf(r, round).action === 'abandon'" type="button" class="cursor-pointer rounded-lg border border-red-300 bg-white px-3 py-1 text-sm text-red-500 hover:bg-red-50" @click="abandon(r)">추천 포기</button>
                  </div>
                </div>
              </div>
            </li>
          </ul>
        </template>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { Printer } from 'lucide-vue-next'
import { useLoginStore } from '../../stores/loginStore.js'
import { roundLabel, getPrincipalTerm } from '../../utils/principalTerm'
import { isArchive2027Year } from '../../utils/academicYear.js'
import { homeroomOutcome, homeroomRecordAbandon } from '../../api/homeroomDesk.js'
import { promoteNextEligibleStudent } from '../../api/selectionDesk.js'
import { phaseName } from '../../utils/roundPhaseNames.js'
import { showScore } from '../../utils/scoreFormat.js'
import { formatKoreanDateTimePeriod } from '../../utils/roundSchedule.js'
import { printRoundsReport, printAbandonmentForm } from '../../utils/printTemplates.js'
import { buildTeacherResultsFromKcue, loadKcueArchiveApps } from '../../utils/recommendationKcueAdapter.js'
import { popup } from '../common/popup.js'
import GuideFold from '../common/GuideFold.vue'
import { findTies, isTied, groupByRoundAndStudent, resultState, abandonDocUrl } from './resultsBoard.js'

const PHASE_TONE = {
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  taking: 'bg-blue-50 text-blue-700 border-blue-200',
  review: 'bg-amber-50 text-amber-700 border-amber-200',
  sealed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
}
const NOTICE = {
  taking: { cls: 'border-blue-100 bg-blue-50 text-blue-700', text: '지원서 접수 중입니다. 마감 전의 실시간 지원 현황입니다.' },
  review: { cls: 'border-orange-100 bg-orange-50 text-orange-700', text: '접수가 마감되어 관리자가 선발·심사를 진행하고 있습니다.' },
}
const ROW_TONE = {
  abandoned: 'border-red-200 bg-red-50',
  requested: 'border-rose-200 bg-rose-50',
  picked: 'border-green-200 bg-green-50',
  tie: 'border-amber-200 bg-amber-50',
  missed: 'border-rose-100 bg-rose-50/60',
  plain: 'border-slate-200 bg-white',
}
const LABEL_TONE = { 포기됨: 'text-red-500', '포기 신청중': 'text-rose-500', '추천 확정': 'text-green-600', 미선발: 'text-red-500', '접수 완료': 'text-blue-600' }

const auth = useLoginStore()
/** 지원 한 건을 가리키는 세 값 (학생 · 전형 · 차수) */
const rowIds = (r) => [r.student_id, r.track_id, r.round_id]
const isFinal = (round) => round.status === 'sealed'
const rounds = ref([])
const results = ref([])
const isLoading = ref(false)
const loadFailure = ref('')
const archiveMode = ref(false)

const scopeName = computed(() => (auth.grade === 0 ? '졸업생' : `3학년 ${auth.classNo ? `${auth.classNo}반` : '전체 학급'}`))
const ties = computed(() => findTies(results.value))
const byRound = computed(() => groupByRoundAndStudent(results.value, auth.grade === 0))
const stateOf = (r, round) => resultState(r, round.status, isTied(ties.value, r))
const periodText = (s) => (s && (s.apply_start || s.apply_end) ? formatKoreanDateTimePeriod(s.apply_start, s.apply_end) : '접수 기간 미정')

const guide = computed(() => {
  if (rounds.value.some((r) => r.status === 'sealed')) {
    return {
      key: 'outcome-sealed',
      title: '도움말 — 이 화면 읽기',
      intro: '마감된 차수의 우리 반 학생 결과입니다.',
      items: [
        '초록 줄의 "추천 확정"은 학교장추천 대상으로 확정된 것이고, 붉은 줄의 "미선발"은 이번 차수에서 추천되지 않은 것입니다.',
        '추천 확정된 학생이 추천을 포기하려면 "추천 포기"를 누르세요.',
        { text: '포기는 되돌릴 수 없습니다. 학생·학부모와 꼭 확인한 뒤 처리하세요. 다시 추천받으려면 다음 차수에 다시 지원해야 합니다.', warn: true },
        '"미선발"된 학생은 다음 차수가 열리면 다시 지원할 수 있습니다.',
      ],
    }
  }
  if (!rounds.value.length) {
    return {
      key: 'outcome-empty',
      title: '도움말 — 최종 마감이 끝나면 결과가 보입니다',
      intro: '아직 열린 추천 선발이 없습니다.',
      items: ['관리자가 추천 선발을 열면 지원자 등록이 시작되고, 마감되면 이 화면에 우리 반 학생의 순위·점수·추천 여부가 나옵니다.'],
    }
  }
  return {
    key: 'outcome-pending',
    title: '도움말 — 지원 현황과 결과',
    intro: '우리 반 학생의 지원 현황을 실시간으로 볼 수 있습니다.',
    items: [
      '"접수 진행중": 지원서를 받는 기간입니다. 들어온 지원서를 바로 볼 수 있습니다.',
      '"심사 진행중": 접수가 끝나 관리자가 선발을 진행하는 중입니다.',
      { text: '순위·점수·추천 여부는 관리자가 "최종 마감"을 마친 뒤 확정되어 나옵니다.', warn: true },
    ],
  }
})

function useArchive() {
  const kcue = buildTeacherResultsFromKcue(null, auth.classNo, auth.grade)
  rounds.value = kcue.rounds
  results.value = kcue.results
  archiveMode.value = true
}

async function load() {
  isLoading.value = true
  loadFailure.value = ''
  // 2027 확정 원장은 수시 자료라 2027대입 기간 + 수시 운영일 때만 (필요할 때 서버에서 읽는다)
  const archiveYear = isArchive2027Year() && (await getPrincipalTerm()) === '수시'
  if (archiveYear) await loadKcueArchiveApps()
  try {
    ;({ rounds: rounds.value, results: results.value } = await homeroomOutcome())
    archiveMode.value = false
    if (archiveYear && !results.value?.length) useArchive()
  } catch (e) {
    console.warn('담임 추천 결과 조회 실패:', e)
    if (archiveYear) useArchive()
    else {
      loadFailure.value = '추천 결과를 불러오지 못했습니다.'
      archiveMode.value = false
    }
  } finally {
    isLoading.value = false
  }
}

function printRound(roundId) {
  printRoundsReport(roundId, results.value.filter((r) => r.round_id === roundId))
}

const errorText = (e) => e?.message

async function abandon(r) {
  const ok = await popup.ask({
    title: '추천 포기',
    message: `${r.name} 학생의 ${r.univ_name} ${r.track_name} 지원을 포기 처리할까요?`,
    yes: '포기 처리',
    tone: 'destructive',
    consequence: '포기는 되돌릴 수 없습니다. 다시 추천받으려면 다음 차수에 다시 지원해야 합니다.',
    lastYes: '네, 포기 처리합니다',
  })
  if (!ok) return
  try {
    await homeroomRecordAbandon(...rowIds(r))
    await load()
  } catch (e) {
    await popup.tell({ title: '포기 처리하지 못했습니다', message: errorText(e), tone: 'fail' })
  }
}

async function approveAbandon(r) {
  const ok = await popup.ask({
    title: '추천 포기 승인',
    message: `${r.name} 학생의 ${r.univ_name} ${r.track_name} 추천 포기 신청을 승인할까요?`,
    yes: '포기 승인',
    tone: 'destructive',
    consequence: '승인하면 이 추천이 취소되고 자리가 비워집니다. 되돌릴 수 없습니다.',
    lastYes: '네, 승인합니다',
  })
  if (!ok) return
  try {
    await homeroomRecordAbandon(...rowIds(r), abandonDocUrl(r))
    // 빈자리에 다음 순위 학생을 올린다
    let next = null
    try {
      next = await promoteNextEligibleStudent(r.track_id, r.round_id)
    } catch (e) {
      console.warn('차순위 승계 실패:', e)
    }
    await load()
    const extra = next ? `\n\n차순위 승계: ${next.univ_name} ${next.track_name} — ${next.name} (${next.student_code}) 학생이 추천 후보로 올라갔습니다.` : ''
    await popup.tell({ title: '완료', message: `포기 처리가 끝났습니다.${extra}` })
  } catch (e) {
    await popup.tell({ title: '포기 승인하지 못했습니다', message: errorText(e), tone: 'fail' })
  }
}

onMounted(load)
</script>
