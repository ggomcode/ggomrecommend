<template>
  <div class="px-10 py-8">
    <header class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="m-0 text-sm text-slate-400">학교장추천전형</p>
        <h1 class="m-0 text-2xl font-semibold text-slate-800">현황판</h1>
      </div>
      <p class="m-0 flex items-center gap-2 text-sm text-slate-600">
        <CalendarDays :size="16" class="text-blue-500" />
        {{ AY }} 수시 원서 접수
        <b class="rounded-md bg-blue-50 px-2 py-0.5 text-blue-700">{{ applyPeriod }}</b>
      </p>
    </header>

    <p v-if="isLoading" class="py-16 text-center text-slate-400">불러오는 중…</p>
    <p v-else-if="loadFailure" class="rounded-xl bg-red-50 px-5 py-4 text-red-500">{{ loadFailure }}</p>

    <div v-else-if="board" class="flex flex-col gap-5">
      <!-- 준비 단계: 아직 차수가 없을 때 -->
      <section v-if="!board.round && steps" class="rounded-xl bg-white p-6 ring-1 ring-slate-200">
        <h2 class="m-0 mb-4 text-base font-semibold text-slate-700">첫 추천 선발을 열기 전에</h2>
        <ol class="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4">
          <li v-for="(s, i) in steps" :key="s.label">
            <button
              type="button"
              class="flex h-full w-full cursor-pointer flex-col gap-1 rounded-lg border p-4 text-left transition hover:shadow-sm"
              :class="s.count > 0 ? 'border-green-200 bg-green-50/60' : 'border-red-200 bg-red-50/60'"
              @click="goTab(s.tab)"
            >
              <span class="flex items-center gap-2 text-sm font-semibold" :class="s.count > 0 ? 'text-green-700' : 'text-red-600'">
                <CheckCircle2 v-if="s.count > 0" :size="16" /><CircleDashed v-else :size="16" />
                {{ i + 1 }}. {{ s.label }}
              </span>
              <span class="text-xs text-slate-500">{{ s.hint }}</span>
              <span class="mt-auto pt-2 text-sm font-semibold" :class="s.count > 0 ? 'text-slate-700' : 'text-red-600'">
                {{ s.count > 0 ? `${s.count}${s.unit}` : '비어 있음 — 눌러서 입력' }}
              </span>
            </button>
          </li>
        </ol>
        <div v-if="ready" class="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-blue-50 px-4 py-3">
          <p class="m-0 text-sm font-semibold text-blue-700">준비가 끝났습니다. 첫 추천 선발을 열어 담임교사 입력을 시작하세요.</p>
          <button type="button" class="ml-auto flex cursor-pointer items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700" @click="goTab('rounds')">
            학교장 추천 선발 <ArrowRight :size="15" />
          </button>
        </div>
      </section>

      <GuideFold :key="guide.key" :storage-key="guide.key" :title="guide.title" :intro="guide.intro" :items="guide.items" />

      <!-- 차수 고르기 + 지금 상태 -->
      <section class="flex flex-wrap items-center gap-4 rounded-xl bg-white p-6 ring-1 ring-slate-200">
        <template v-if="board.round">
          <h2 class="m-0 text-2xl font-bold text-slate-800">{{ viewTitle }}</h2>
          <span class="rounded-full px-3 py-1 text-sm font-semibold" :class="statusTone(viewStatus)">{{ phaseName(viewStatus) }}</span>
          <span v-if="board.round.intake_started_at" class="text-sm text-slate-400">접수 시작 {{ board.round.intake_started_at.slice(0, 10) }}</span>
        </template>
        <p v-else class="m-0 text-slate-400">아직 열린 추천 선발이 없습니다.</p>

        <nav v-if="multi" class="ml-auto flex flex-wrap gap-1" aria-label="차수 선택">
          <button
            v-if="doneCount > 0"
            type="button"
            class="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold"
            :class="picked === 'cumulative' ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300'"
            @click="pick('cumulative')"
          >{{ cumulativeName }}</button>
          <button
            v-for="id in roundIds"
            :key="id"
            type="button"
            class="flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold"
            :class="picked === id ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300'"
            @click="pick(id)"
          >
            {{ roundLabel(id) }}
            <span class="rounded-full px-1.5 py-px text-xs font-semibold" :class="statusTone(statusOf(id))">{{ phaseName(statusOf(id)) }}</span>
          </button>
        </nav>
      </section>

      <template v-if="board.round">
        <!-- 학급별 -->
        <section class="rounded-xl bg-white p-6 ring-1 ring-slate-200">
          <div class="mb-4 flex flex-wrap items-center gap-3">
            <h2 class="m-0 text-base font-semibold text-slate-700">학급별 지원자</h2>
            <span class="text-sm text-slate-500">총 <b class="text-slate-800">{{ applicantTotal }}명</b></span>
            <span class="text-sm" :class="emptyClasses ? 'text-red-500' : 'text-green-600'">
              {{ emptyClasses ? `아직 0명인 학급 ${emptyClasses}곳` : '모든 학급 입력 있음' }}
            </span>
            <button
              type="button"
              class="ml-auto flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
              :disabled="batchPrinting"
              @click="printEveryClass"
            >
              <RefreshCw v-if="batchPrinting" :size="13" class="animate-spin" /><Printer v-else :size="13" />
              {{ batchPrinting ? '모으는 중…' : '전 학급 지원자 대장 인쇄' }}
            </button>
          </div>

          <p v-if="!classRows.length" class="py-10 text-center text-slate-400">등록된 학급이 없습니다.</p>
          <div v-else class="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            <div
              v-for="row in classRows"
              :key="row.key"
              class="group relative rounded-lg border transition hover:border-blue-400 hover:shadow-sm"
              :class="row.submitted ? 'border-slate-200 bg-white' : 'border-red-200 bg-red-50'"
            >
              <button type="button" class="w-full cursor-pointer bg-transparent px-3 py-3 text-left" @click="openClass(row)">
                <span class="block text-sm font-semibold text-slate-700">{{ row.title }}</span>
                <span class="block text-xs text-slate-400">{{ row.teacher }}</span>
                <span class="mt-1 block text-xl font-bold tabular-nums" :class="row.submitted ? 'text-slate-800' : 'text-red-500'">{{ row.submitted }}명</span>
              </button>
              <button
                type="button"
                class="absolute right-2 top-2 cursor-pointer rounded-md p-1 text-slate-300 hover:bg-slate-100 hover:text-blue-600"
                :title="`${row.title} 지원자 인쇄`"
                :disabled="printingKey === row.key"
                @click="printOneClass(row)"
              >
                <RefreshCw v-if="printingKey === row.key" :size="14" class="animate-spin" /><Printer v-else :size="14" />
              </button>
            </div>
          </div>
        </section>

        <!-- 모집단위별 -->
        <section class="rounded-xl bg-white p-6 ring-1 ring-slate-200">
          <h2 class="m-0 mb-4 text-base font-semibold text-slate-700">모집단위별 지원과 남은 자리</h2>
          <p v-if="!board.universities?.length" class="py-10 text-center text-slate-400">등록된 대학·모집단위가 없습니다.</p>
          <div v-else class="grid gap-4 lg:grid-cols-2">
            <article v-for="u in board.universities" :key="u.univ_id" class="rounded-lg border border-slate-200">
              <header class="flex flex-wrap items-baseline gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                <h3 class="m-0 text-sm font-bold text-slate-800">{{ u.univ_name }}</h3>
                <span v-if="u.college_cap !== null" class="text-xs text-slate-500">
                  정원 {{ u.college_cap }}명
                  <template v-if="laterRound"> · 이전 확정 {{ u.prior_total_used || 0 }}명 · 이번 {{ u.available_total_quota != null ? `${u.available_total_quota}명` : '제한 없음' }}</template>
                </span>
              </header>
              <p v-if="!u.tracks.length" class="m-0 px-4 py-3 text-xs text-slate-400">모집단위 없음</p>
              <ul v-else class="m-0 list-none divide-y divide-slate-100 p-0">
                <li v-for="t in u.tracks" :key="t.track_id" class="flex items-center gap-3 px-4 py-2.5">
                  <span class="flex w-6 shrink-0 justify-center">
                    <RatioRing v-if="usableQuota(t) > 0" :filled="t.applicants || 0" :total="usableQuota(t)" :size="20" />
                    <span v-else-if="usableQuota(t) == null" class="text-slate-400">∞</span>
                    <span v-else class="size-2.5 rounded-full bg-rose-400" />
                  </span>
                  <span class="min-w-0 flex-1 truncate text-sm text-slate-800" :title="t.track_name">{{ t.track_name }}</span>
                  <span class="shrink-0 text-sm tabular-nums text-slate-600">
                    <template v-if="t.unit_cap !== null">
                      <b :class="seatState(t, laterRound).tone === 'full' ? 'text-red-500' : 'text-slate-800'">{{ t.applicants }}</b>
                      / {{ laterRound ? usableQuota(t) : t.unit_cap }}
                      <span v-if="laterRound" class="text-xs text-slate-400">(총 {{ t.unit_cap }}<template v-if="t.prior_used > 0">·확정 {{ t.prior_used }}</template>)</span>
                    </template>
                    <b v-else class="text-slate-800">{{ t.applicants }}명</b>
                  </span>
                  <span class="w-32 shrink-0 text-right text-xs font-semibold" :class="SEAT_TONE[seatState(t, laterRound).tone]">
                    {{ seatState(t, laterRound).text }}
                  </span>
                </li>
              </ul>
            </article>
          </div>
        </section>
      </template>

      <!-- 지금까지 합계 -->
      <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div v-for="t in totals" :key="t.label" class="rounded-xl bg-white px-4 py-4 ring-1 ring-slate-200">
          <p class="m-0 text-xs text-slate-400">{{ t.label }}</p>
          <p class="m-0 mt-1 text-xl font-bold text-slate-800">{{ t.value }}</p>
        </div>
      </section>
    </div>

    <ClassApplicantsDialog
      v-if="openedClass"
      :cls="openedClass"
      :round-ref="roundRef"
      :round-title="printTitle"
      :status-text="phaseName(viewStatus)"
      :multi="multi"
      :finalized="viewStatus === 'sealed'"
      @close="openedClass = null"
      @go-rounds="openedClass = null; goTab('rounds')"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { ArrowRight, CalendarDays, CheckCircle2, CircleDashed, Printer, RefreshCw } from 'lucide-vue-next'
import { supabase } from '../../utils/supabaseClient.js'
import { getCurrentAcademicYear } from '../../utils/academicYear.js'
import { roundLabel, getTermRoundRange } from '../../utils/principalTerm'
import { fetchDeskSummary, listClassRooms, listStudentsPage, listUnivRows } from '../../api/selectionDesk.js'
import { countGpaReadiness } from './ranking/gpaReadiness.js'
import { phaseName } from '../../utils/roundPhaseNames.js'
import { fetchRoundSchedulesMap, computeRoundDisplayStatus, isRoundAnnouncedOrDone } from '../../utils/roundSchedule.js'
import { printClassApplicationsReport, printAllClassesApplicationsReport } from '../../utils/printTemplates.js'
import RatioRing from './RatioRing.vue'
import GuideFold from '../common/GuideFold.vue'
import ClassApplicantsDialog from './dashboard/ClassApplicantsDialog.vue'
import { loadClassRoster, loadAllClassRosters } from './dashboard/classRoster.js'
import { statusTone, usableQuota, seatState, stageGuide } from './dashboard/dashboardRules.js'

const AY = getCurrentAcademicYear()
const goTab = inject('setActiveTab', () => {})

const SEAT_TONE = { full: 'text-red-500', empty: 'text-slate-400', open: 'text-slate-600', free: 'text-slate-400' }

// ── 불러온 값 ─────────────────────────────────────────────
const board = ref(null) // fetchDeskSummary 결과
const isLoading = ref(true)
const loadFailure = ref('')
const schedules = ref({})
const roundCount = ref(3)
const roundBase = ref(0) // 수시 0, 정시 100
const applyStart = ref('')
const applyEnd = ref('')
const prep = ref(null) // 준비 단계 개수 (못 불러오면 null → 카드 숨김)
const picked = ref(null) // 차수 id 또는 'cumulative'

const applyPeriod = computed(() => (applyStart.value && applyEnd.value ? `${applyStart.value} ~ ${applyEnd.value}` : '미설정'))
const multi = computed(() => roundCount.value > 1)
const roundIds = computed(() => Array.from({ length: roundCount.value }, (_, i) => roundBase.value + i + 1))

// ── 차수 상태 ─────────────────────────────────────────────
const roundOf = (id) => board.value?.all_rounds?.find((r) => r.id === id) || { id, status: 'taking' }
const statusOf = (id) => computeRoundDisplayStatus(roundOf(id), schedules.value[id])
const doneCount = computed(() => (board.value?.all_rounds || []).filter((r) => isRoundAnnouncedOrDone(r, schedules.value[r.id])).length)
const cumulativeName = computed(() => {
  const n = doneCount.value
  if (multi.value && n >= roundCount.value) return '전체 합산 (최종)'
  if (n >= 2) return `누적 합산 (${roundBase.value ? '정시 ' : ''}1~${n}차)`
  return `${roundLabel(roundBase.value + 1)} 합산`
})

const viewStatus = computed(() => {
  const r = board.value?.round
  if (!r) return 'DRAFT'
  return r.is_cumulative ? 'sealed' : computeRoundDisplayStatus(r, schedules.value[r.id])
})
const viewTitle = computed(() => {
  const r = board.value?.round
  if (r?.is_cumulative) return r.name
  return multi.value ? `${roundLabel(r?.id)} 추천 선발` : '추천 선발'
})
const printTitle = computed(() => (multi.value ? `${roundLabel(board.value?.round?.id || roundBase.value + 1)} 추천 선발` : '추천 선발'))
// 2차 이상이면 이전 차수에서 확정된 인원만큼 정원이 줄어든다
const laterRound = computed(() => multi.value && !!board.value?.round && board.value.round.id > roundBase.value + 1)
// 학급 명단에 붙일 지원서 범위 (누적이면 여러 차수)
const roundRef = computed(() => board.value?.round?.cumulative_round_ids || board.value?.round?.id || null)

async function pick(id) {
  if (picked.value === id) return
  picked.value = id
  try {
    board.value = await fetchDeskSummary(id)
  } catch (e) {
    loadFailure.value = e.message || '차수 정보를 불러오지 못했습니다.'
  }
}

// ── 준비 단계 ─────────────────────────────────────────────
const steps = computed(() => {
  const p = prep.value
  if (!p) return null
  return [
    { tab: 'classes', label: '학교 설정', hint: '학급 수와 담임교사 계정', count: p.classes, unit: '개 학급' },
    { tab: 'students', label: '학생 명단', hint: '추천 대상 재학생·졸업생', count: p.students, unit: '명' },
    { tab: 'students', label: '석차등급', hint: '순위 비교에 쓰는 전 학년 석차등급 (유니브 엑셀에서 가져옴)', count: p.gpa, unit: '명 등록' },
    { tab: 'univs', label: '대학 설정', hint: '대학·모집단위와 정원', count: p.univs, unit: '개 대학' },
  ]
})
const ready = computed(() => !!steps.value && steps.value.every((s) => s.count > 0))

async function loadPrep() {
  try {
    const [classes, studentPage, gpa, univs] = await Promise.all([listClassRooms(), listStudentsPage({ page: 1, per_page: 1 }), countGpaReadiness(), listUnivRows()])
    const senior = classes.filter((c) => (c.grade == null || Number(c.grade) === 3) && !(c.grade === 0 && c.class_no === 0))
    prep.value = { classes: senior.length, students: studentPage.total, gpa: gpa.ready, univs: univs.length }
  } catch {
    prep.value = null
  }
}

// ── 학급 ─────────────────────────────────────────────────
const classRows = computed(() => {
  const rows = (board.value?.classes || []).map((c) => ({
    ...c,
    key: `${c.grade}-${c.class_no}`,
    title: `${c.grade}학년 ${c.class_no}반`,
    teacher: c.teacher_name || '담임 미배정',
    submitted: c.submitted ?? c.count ?? 0,
  }))
  const g = board.value?.graduated
  if (g) rows.push({ ...g, grade: 0, class_no: 0, isGraduated: true, key: 'graduate', title: '졸업생', teacher: g.teacher_name || '관리자', submitted: g.submitted ?? 0 })
  return rows
})
const applicantTotal = computed(() => classRows.value.reduce((n, r) => n + r.submitted, 0))
const emptyClasses = computed(() => classRows.value.filter((r) => r.submitted === 0).length)

const openedClass = ref(null)
const openClass = (row) => { openedClass.value = row }

const printingKey = ref(null)
async function printOneClass(row) {
  printingKey.value = row.key
  try {
    const students = await loadClassRoster(row, roundRef.value)
    printClassApplicationsReport({
      className: row.title,
      teacherName: row.teacher_name || (row.isGraduated ? '관리자' : ''),
      roundTitle: printTitle.value,
      roundStatus: phaseName(viewStatus.value),
      students,
      appliedOnly: true,
    })
  } catch (e) {
    console.error('학급 인쇄 실패:', e)
  } finally {
    printingKey.value = null
  }
}

const batchPrinting = ref(false)
async function printEveryClass() {
  if (!board.value?.classes) return
  batchPrinting.value = true
  try {
    const classesData = await loadAllClassRosters(board.value.classes, board.value.graduated, roundRef.value)
    printAllClassesApplicationsReport({ classesData, roundTitle: printTitle.value, roundStatus: phaseName(viewStatus.value), appliedOnly: true })
  } catch (e) {
    console.error('전 학급 인쇄 실패:', e)
  } finally {
    batchPrinting.value = false
  }
}

// ── 안내·합계 ─────────────────────────────────────────────
const guide = computed(() => stageGuide(board.value?.round, viewStatus.value, (board.value?.every_round?.total_rounds ?? 0) > 0))

const totals = computed(() => {
  const t = board.value?.every_round || {}
  const both = (people, cases, fallback) => (people != null && cases != null ? `${people}명 (${cases}건)` : `${fallback ?? 0}명`)
  return [
    { label: '진행한 추천 선발', value: multi.value ? `${t.progressed_rounds ?? t.total_rounds ?? 1}차` : '완료' },
    { label: '누적 지원', value: both(t.applicant_students, t.applicant_cases, t.applicant_total) },
    { label: '추천 확정', value: both(t.picked_students, t.confirmed_cases, t.confirmed) },
    { label: '포기', value: both(t.abandoned_students, t.abandoned_cases, t.abandoned) },
  ]
})

// ── 시작 ─────────────────────────────────────────────────
async function loadApplyPeriod() {
  if (!supabase) return
  try {
    const { data } = await supabase.from('config').select('key, value').in('key', ['susi_apply_start_date', 'susi_apply_end_date'])
    for (const row of data || []) {
      if (row.key === 'susi_apply_start_date') applyStart.value = row.value || ''
      if (row.key === 'susi_apply_end_date') applyEnd.value = row.value || ''
    }
  } catch { /* 기간 표시는 '미설정'으로 둔다 */ }
}

onMounted(async () => {
  const range = await getTermRoundRange()
  roundCount.value = range.limit
  roundBase.value = range.base
  loadApplyPeriod()
  loadPrep() // 실패해도 준비 카드만 숨긴다
  try {
    schedules.value = await fetchRoundSchedulesMap()
    board.value = await fetchDeskSummary()
    picked.value = board.value?.round?.is_cumulative ? 'cumulative' : board.value?.round?.id ?? null
  } catch (e) {
    loadFailure.value = e?.message || '데이터를 불러오지 못했습니다.'
  } finally {
    isLoading.value = false
  }
})
</script>
