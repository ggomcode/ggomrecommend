<template>
  <div class="px-4 py-8 sm:px-10">
    <header class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p class="m-0 mb-1 text-sm text-slate-400">관리자</p>
        <h1 class="m-0 text-2xl font-semibold text-slate-900">학교장 추천 선발</h1>
      </div>
      <button v-if="chosen" type="button" :class="BTN.ghost" @click="chosen = null">
        <ArrowLeft :size="14" /> 차수 목록으로
      </button>
    </header>

    <!-- ── 차수 목록 · 일정 ───────────────────────────── -->
    <template v-if="!chosen">
      <section class="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 class="m-0 flex items-center gap-2 text-lg font-bold text-slate-800"><CalendarDays :size="20" /> 차수별 선발 일정</h2>
        <div class="flex flex-wrap items-center gap-2.5">
          <label class="flex items-center gap-2 text-xs font-semibold text-slate-500">
            구분
            <select
              :value="term"
              :disabled="isLoading"
              class="cursor-pointer rounded-lg border bg-white py-1.5 pl-3 pr-8 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-400"
              :class="term === '정시' ? 'border-emerald-300 text-emerald-700' : 'border-slate-200 text-blue-700'"
              @change="changeTerm($event.target.value, $event)"
            >
              <option v-for="t in TERMS" :key="t" :value="t">{{ t }}</option>
            </select>
          </label>
          <label class="flex items-center gap-2 text-xs font-semibold text-slate-500">
            총 선발 회수
            <select
              v-model.number="totalRounds"
              class="cursor-pointer rounded-lg border border-slate-200 bg-white py-1.5 pl-3 pr-8 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
              @change="saveTotalRounds"
            >
              <option v-for="n in 5" :key="n" :value="n">{{ n === 1 ? '1회 (단일)' : `최대 ${n}차` }}</option>
            </select>
          </label>
          <button type="button" :class="BTN.blue" :disabled="isLoading" @click="addRound"><Plus :size="14" /> 차수 추가</button>
          <button type="button" :class="BTN.green" @click="saveAllSchedules"><Save :size="14" /> 일정 모두 저장</button>
          <button type="button" :class="BTN.indigo" @click="directOpen = true"><UserPlus :size="14" /> 학추 직접 입력</button>
        </div>
      </section>

      <p v-if="listError" class="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">차수를 불러오지 못했습니다: {{ listError }}</p>

      <div class="flex flex-col gap-4">
        <article v-for="r in rounds" :key="r.id" class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-colors hover:border-blue-300">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div class="flex flex-wrap items-center gap-3">
              <h3 class="m-0 text-base font-bold text-slate-900">{{ roundTitle(r.id) }} 일정</h3>
              <span class="rounded-full border px-3 py-0.5 text-xs font-bold" :class="STATUS_TONE[displayStatus(r)]">{{ phaseName(displayStatus(r)) }}</span>
            </div>
            <div class="items-center gap-2 flex">
              <button
                v-if="r.id === latestRoundId && rounds.length > 1"
                type="button"
                :class="BTN.softRose"
                title="이 차수를 지우고 이전 차수로 되돌립니다"
                @click="removeLatestRound"
              ><Trash2 :size="13" /> {{ roundLabel(r.id) }} 삭제</button>
              <button type="button" :class="BTN.softBlue" @click="openRoundBoard(r)">지원 현황 · 추천 확정 <ChevronRight :size="14" /></button>
            </div>
          </div>
          <ScheduleFields :schedule="scheduleOf(r.id)" />
        </article>
      </div>
    </template>

    <!-- ── 한 차수: 지원 현황 · 추천 확정 ───────────────── -->
    <template v-else>
      <section class="mb-5 rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <div v-if="abandonOnly">
          <h2 class="m-0 text-xl font-bold text-rose-600">전체 차수 포기원 확인</h2>
          <p class="m-0 mt-1 text-xs text-slate-500">모든 차수에서 들어온 추천 포기 신청과 이미 처리된 포기 학생입니다. 학생마다 포기원 서류를 확인하고 승인하세요.</p>
        </div>
        <template v-else>
          <div class="flex flex-wrap items-center gap-3">
            <h2 class="m-0 text-xl font-bold text-slate-900">{{ roundTitle(chosen.id) }} 현황</h2>
            <span class="rounded-full border px-3.5 py-1 text-sm font-semibold" :class="STATUS_TONE[selectedStatus]">{{ phaseName(selectedStatus) }}</span>
            <button v-if="selectedStatus === 'taking'" type="button" :class="BTN.lineRed" :disabled="roundBusy" @click="closeSelected">접수 종료</button>
            <template v-else-if="selectedStatus === 'review'">
              <button type="button" :class="BTN.line" :disabled="roundBusy" @click="reopenSelected">다시 열기</button>
              <button type="button" :class="BTN.linePurple" :disabled="roundBusy" @click="finalizeSelected">최종 마감</button>
            </template>
          </div>
          <p v-if="selectedStatus !== 'DRAFT'" class="m-0 mt-2 flex flex-wrap gap-x-3 text-sm font-medium text-slate-400">
            <span>접수 시작 {{ stamp(chosen.intake_started_at) }}</span>
            <span v-if="chosen.intake_ended_at">· 접수 종료 {{ stamp(chosen.intake_ended_at) }}</span>
            <span v-if="chosen.sealed_at">· 최종 마감 {{ stamp(chosen.sealed_at) }}</span>
          </p>
          <div class="mt-4 border-t border-slate-100 pt-4">
            <div class="mb-2 flex items-center justify-between">
              <h3 class="m-0 text-base font-semibold text-slate-800">{{ roundTitle(chosen.id) }} 세부 일정</h3>
              <button type="button" :class="BTN.blue" @click="saveSelectedSchedule">일정 저장</button>
            </div>
            <ScheduleFields :schedule="draft" />
          </div>
        </template>
      </section>

      <GuideFold v-if="help && !abandonOnly" :key="help.key" class="mb-5" :storage-key="help.key" :title="help.title" :intro="help.intro" :items="help.items" />

      <div class="mb-4 flex flex-wrap items-center gap-2.5">
        <select
          v-model="trackFilter"
          class="cursor-pointer rounded-lg border border-slate-200 bg-white py-2 pl-3 pr-8 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-400"
          @change="reloadApplicants"
        >
          <option value="">모든 대학</option>
          <option v-for="t in trackOptions" :key="t.id" :value="t.id">{{ t.univ_name }} {{ t.track_name }}</option>
        </select>
        <button type="button" :class="BTN.line" @click="reloadApplicants"><RefreshCw :size="14" /> 새로고침</button>
        <label class="flex cursor-pointer select-none items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-semibold text-rose-700">
          <input v-model="abandonOnly" type="checkbox" class="rounded text-rose-600" /> 포기 신청 학생만
        </label>
        <span class="text-slate-300" aria-hidden="true">|</span>
        <button v-if="chosen.status === 'review'" type="button" :class="BTN.amber" :disabled="autoBusy" @click="autoAll">순위대로 모두 확정</button>
        <button type="button" :class="BTN.green" :disabled="!results.length || isDownloading" @click="download('applicants')">지원자 명단 받기</button>
        <button type="button" :class="BTN.blue" :disabled="chosen.status !== 'sealed' || isDownloading" @click="download('summary')">선발 현황 받기</button>
      </div>

      <section v-if="autoResult" class="mb-5 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <p v-if="autoScope" class="m-0 mb-1 text-sm text-slate-500">처리 범위: {{ autoScope }}</p>
        <p v-if="autoResult.confirmed.length" class="m-0 mb-1 text-sm font-semibold text-green-700">
          {{ autoResult.confirmed.length }}개 모집단위 {{ autoResult.confirmed.reduce((s, c) => s + c.count, 0) }}명 추천 확정
        </p>
        <p v-if="!autoResult.confirmed.length && !autoResult.manual.length" class="m-0 text-sm text-slate-400">자동 확정할 대상이 없습니다 (정원이 찼거나 후보가 없음)</p>
        <div v-if="autoResult.manual.length" class="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p class="m-0 mb-1 font-semibold">직접 확인해야 할 곳</p>
          <p v-for="(m, i) in autoResult.manual" :key="i" class="m-0">{{ m.univ_name }} {{ m.track_name || '(대학 전체)' }} — {{ m.reason }}</p>
        </div>
      </section>

      <p v-if="!groups.length" class="py-12 text-center text-sm text-slate-400">
        {{ abandonOnly ? '포기 신청을 기다리는 학생이 없습니다.' : '이 차수에 지원자가 없습니다.' }}
      </p>
      <ApplicantGroupTable
        v-for="g in groups"
        :key="`${g.key}-${loadSeq}`"
        :group="g"
        :status="chosen.status"
        :round-id="chosen.id"
        :multi="totalRounds > 1"
        :tied="tied"
        :abandon-only="abandonOnly"
        :busy="rowBusy"
        :auto-button="chosen.status === 'review' && autoKeys.has(g.key)"
        :auto-busy="autoBusy"
        @act="onRowAction"
        @auto="autoUniv"
      />
    </template>

    <ExcludeReasonDialog v-if="excluding" :target="excluding" :busy="rowBusy" @close="excluding = null" @confirm="exclude" />
    <UndecidedListDialog v-if="undecided.length" :list="undecided" @close="undecided = []" />
    <AbandonFormDialog v-if="abandonTarget" :target="abandonTarget" @close="abandonTarget = null" @done="afterAbandon" />
    <DirectEntryDialog
      v-if="directOpen"
      :term="term"
      :round-base="roundBase"
      :total-rounds="totalRounds"
      @close="directOpen = false"
      @saved="afterDirectEntry"
    />
  </div>
</template>

<script setup>
import { saveFile } from '../../utils/saveFile.js'
import { computed, inject, onMounted, ref, watch } from 'vue'
import { ArrowLeft, CalendarDays, ChevronRight, Plus, RefreshCw, Save, Trash2, UserPlus } from 'lucide-vue-next'
import {
  TERMS, roundLabel, termBase, normTerm,
  getPrincipalTermState, savePrincipalTerm, saveTermTotalRounds,
} from '../../utils/principalTerm.js'
import { supabase } from '../../utils/supabaseClient.js'
import {
  listRounds, startRound, stopIntake, resumeIntake, sealRound, deleteLatestRound, updateRoundStatus,
  listApplicantRows, fetchSeatUsage, markRecommended, unmarkRecommended, markNotSelected, unmarkNotSelected,
  deskRemoveApplication, autoPickAll, autoPickCollege, buildApplicantWorkbook, buildRoundWorkbook, downloadErrorText,
  repairCorruptedAbandonSignatures } from '../../api/selectionDesk.js'
import { computeRoundDisplayStatus, DEFAULT_SCHEDULES, normalizeSchedule } from '../../utils/roundSchedule.js'
import { phaseName } from '../../utils/roundPhaseNames.js'
import { abandonDocUrl, isAbandonCase } from '../../utils/abandonDoc.js'
import { printAbandonmentForm } from '../../utils/printTemplates.js'
import GuideFold from '../common/GuideFold.vue'
import { popup } from '../common/popup.js'
import {
  blankSchedule, copyAllStartDates, storedStatus, stamp, todayInSeoul, latestStartedRound,
  quotaByTrack, bundleByUnit, firstGroupOfEachUniv, tiedRows, trackChoices, sealBlockedText, roundPhrase,
} from './selection/roundBoard.js'
import { abandonAndPromote } from './selection/abandonFlow.js'
import ScheduleFields from './selection/ScheduleFields.vue'
import ApplicantGroupTable from './selection/ApplicantGroupTable.vue'
import ExcludeReasonDialog from './selection/ExcludeReasonDialog.vue'
import UndecidedListDialog from './selection/UndecidedListDialog.vue'
import AbandonFormDialog from './selection/AbandonFormDialog.vue'
import DirectEntryDialog from './selection/DirectEntryDialog.vue'

const refreshShell = inject('reloadRound', () => {})
const abandonOnly = inject('showAbandonOnly', ref(false))

const SCHEDULE_KEY = 'round_schedules_map'

const BASE = 'flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold shadow-sm transition-colors disabled:cursor-default disabled:opacity-40'
const BTN = {
  blue: `${BASE} bg-blue-600 text-white hover:bg-blue-700`,
  green: `${BASE} bg-emerald-600 text-white hover:bg-emerald-700`,
  indigo: `${BASE} bg-indigo-600 text-white hover:bg-indigo-700`,
  amber: `${BASE} bg-amber-600 text-white hover:bg-amber-700`,
  ghost: `${BASE} border border-slate-200 bg-white text-slate-600 hover:bg-slate-50`,
  line: `${BASE} border border-slate-200 bg-white text-slate-600 hover:bg-slate-50`,
  lineRed: `${BASE} border border-red-300 bg-white text-red-500 hover:bg-red-50`,
  linePurple: `${BASE} border border-purple-300 bg-white text-purple-700 hover:bg-purple-50`,
  softRose: `${BASE} border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100`,
  softBlue: `${BASE} border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100`,
}
const STATUS_TONE = {
  DRAFT: 'border-slate-300 bg-slate-100 text-slate-500',
  taking: 'border-green-200 bg-green-100 text-green-700',
  review: 'border-blue-200 bg-blue-100 text-blue-700',
  sealed: 'border-purple-200 bg-purple-100 text-purple-700',
}

// ── 구분 · 차수 · 일정 ─────────────────────────────────
const term = ref('수시')
const totalRounds = ref(3)
const roundBase = computed(() => termBase(term.value))
const rounds = ref([])
const schedules = ref({})
const isLoading = ref(false)
const listError = ref('')
const chosen = ref(null)
const draft = ref(blankSchedule())

const latestRoundId = computed(() =>
  rounds.value.length ? Math.max(...rounds.value.map((r) => Number(r.id) || 0)) : roundBase.value + 1)
const roundTitle = (id) => roundLabel(id, { single: totalRounds.value === 1 })
const storedOrDefault = (id) => schedules.value[id] || DEFAULT_SCHEDULES[id]
const displayStatus = (r) => (r ? computeRoundDisplayStatus(r, storedOrDefault(r.id)) : 'DRAFT')
const selectedStatus = computed(() => displayStatus(chosen.value))

/** 목록 화면 입력칸이 쓸 일정 (없으면 기본값·빈칸으로 만들어 둔다) */
function scheduleOf(id) {
  if (!schedules.value[id]) schedules.value[id] = normalizeSchedule(DEFAULT_SCHEDULES[id] || blankSchedule())
  return schedules.value[id]
}

function readStoredJson(text) {
  try { return text ? JSON.parse(text) : null } catch { return null }
}

async function loadSchedules() {
  let stored = null
  if (supabase) {
    try {
      const { data } = await supabase.from('config').select('value').eq('key', SCHEDULE_KEY).maybeSingle()
      stored = readStoredJson(data?.value)
    } catch { /* 아래에서 이 브라우저 값 사용 */ }
  }
  if (!stored) stored = readStoredJson(localStorage.getItem(SCHEDULE_KEY))
  if (!stored && supabase) {
    // 어디에도 없으면 기본 일정을 저장해 둔다
    try {
      await supabase.from('config').upsert({ key: SCHEDULE_KEY, value: JSON.stringify(DEFAULT_SCHEDULES) }, { onConflict: 'key' })
    } catch (e) { console.error('기본 일정 저장 실패:', e) }
  }
  const merged = { ...DEFAULT_SCHEDULES, ...(stored || {}) }
  schedules.value = Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, normalizeSchedule(v)]))
  resetDraft()
}

function resetDraft() {
  if (!chosen.value) return
  const s = storedOrDefault(chosen.value.id)
  draft.value = s ? { ...normalizeSchedule(s) } : blankSchedule()
}
watch(() => chosen.value?.id, resetDraft)

async function loadTermState() {
  const st = await getPrincipalTermState({ force: true })
  term.value = st.term
  totalRounds.value = st.limits[st.term]
}

/** 일정으로 계산한 상태가 DB 와 다르면 DB 를 맞춘다 */
async function syncStatuses(list) {
  if (!supabase || !list?.length) return list
  const out = []
  for (const r of list) {
    const want = storedStatus(computeRoundDisplayStatus(r, storedOrDefault(r.id)))
    if (r.status === want) { out.push(r); continue }
    try {
      await updateRoundStatus(r.id, want)
      out.push({ ...r, status: want })
    } catch (e) {
      console.error(`${roundLabel(r.id)} 상태 맞추기 실패:`, e)
      out.push(r)
    }
  }
  return out
}

async function fetchRounds() {
  listError.value = ''
  try {
    const synced = await syncStatuses(await listRounds())
    const lo = roundBase.value
    rounds.value = synced.filter((r) => r.id > lo && r.id <= lo + totalRounds.value)
    rounds.value.forEach((r) => scheduleOf(r.id))
  } catch (e) {
    rounds.value = []
    listError.value = e?.message || '오류가 발생했습니다'
  }
}

async function saveTotalRounds() {
  try { await saveTermTotalRounds(term.value, totalRounds.value) } catch (e) { console.warn('총 선발 회수 저장 실패:', e) }
  await fetchRounds()
  await refreshShell()
}

async function changeTerm(value, ev) {
  const next = normTerm(value)
  const now = term.value
  if (next === now) return
  const undo = () => { if (ev?.target) ev.target.value = now }
  const lines = [
    `학교장추천 운영 구분을 [${next}]로 바꿀까요?`,
    '',
    `· 교사·학생 화면도 ${next} 차수와 ${next} 대학만 보입니다.`,
    `· ${now} 자료(차수·지원·추천 결과)는 지워지지 않고, 다시 [${now}]를 고르면 그대로 보입니다.`,
  ]
  if (next === '정시') lines.push('· 정시 대학은 [대학 설정]에서 구분을 정시로 골라 등록하세요.')
  if (!(await popup.ask({ title: `${next} 추천으로 바꾸기`, message: lines.join('\n'), yes: `${next}로 바꾸기` }))) return undo()
  isLoading.value = true
  try {
    await savePrincipalTerm(next)
    chosen.value = null
    await loadTermState()
    await fetchRounds()
    await refreshShell()
  } catch (e) {
    undo()
    await popup.tell({ title: '오류', message: e.message || '구분을 바꾸지 못했습니다.', tone: 'fail' })
  } finally {
    isLoading.value = false
  }
}

async function saveAllSchedules() {
  const clean = {}
  for (const [k, v] of Object.entries(schedules.value)) {
    const s = normalizeSchedule(v)
    if (!s) continue
    copyAllStartDates(s)
    clean[k] = s
  }
  schedules.value = clean
  localStorage.setItem(SCHEDULE_KEY, JSON.stringify(clean))
  if (supabase) {
    try {
      await supabase.from('config').upsert({ key: SCHEDULE_KEY, value: JSON.stringify(clean) }, { onConflict: 'key' })
    } catch (e) { console.error(e) }
  }
  // 바뀐 일정에 맞춰 각 차수 상태도 맞춘다
  if (rounds.value.length) {
    rounds.value = await syncStatuses(rounds.value)
    await refreshShell()
  }
  await popup.tell({ title: '저장 완료', message: '모든 차수의 일정(시각·공지 기간 포함)을 저장하고 진행 상태를 맞췄습니다.', tone: 'plain' })
}

async function saveSelectedSchedule() {
  if (!chosen.value) return
  copyAllStartDates(draft.value)
  schedules.value[chosen.value.id] = { ...normalizeSchedule(draft.value) }
  await saveAllSchedules()
}

// ── 차수 추가 · 삭제 · 상태 바꾸기 ───────────────────────
const roundBusy = ref(false)
const errText = (e) => e?.message

async function addRound() {
  const ok = await popup.ask({
    title: '선발 차수 추가',
    message: '새 선발 차수를 추가할까요?\n추가하면 담임교사가 지원자를 입력할 수 있습니다.',
    yes: '차수 추가',
  })
  if (!ok) return
  isLoading.value = true
  try {
    await startRound()
    await fetchRounds()
    const open = rounds.value.find((r) => r.status === 'taking')
    if (open) await openRoundBoard(open)
    await refreshShell()
  } catch (e) {
    await popup.tell({ title: '오류', message: errText(e), tone: 'fail' })
  } finally {
    isLoading.value = false
  }
}

async function countApplications(roundId) {
  if (!supabase) return 0
  try {
    const { count } = await supabase.from('applications').select('id', { count: 'exact', head: true }).eq('round', roundId)
    return count || 0
  } catch {
    return 0
  }
}

async function removeLatestRound() {
  if (isLoading.value || roundBusy.value) return
  const id = latestRoundId.value
  const name = roundLabel(id)
  if (id <= roundBase.value + 1) {
    await popup.tell({ title: '안내', message: `${roundLabel(roundBase.value + 1)} 선발 일정은 지울 수 없습니다.`, tone: 'plain' })
    return
  }
  const apps = await countApplications(id)
  const message = apps > 0
    ? `[${name} 선발 일정]을 완전히 지울까요?\n\n주의: ${name}에 등록된 학생 지원서 ${apps}건도 함께 지워집니다.\n지운 뒤에는 이전 차수(${roundLabel(id - 1)})까지로 돌아갑니다.`
    : `[${name} 선발 일정]을 지울까요?\n지운 뒤에는 이전 차수(${roundLabel(id - 1)})까지로 돌아갑니다.`
  const ok = await popup.ask({
    title: `${name} 선발 일정 삭제`,
    message,
    yes: `${name} 삭제`,
    tone: 'destructive',
    consequence: '지운 선발 차수와 지원 내역은 되돌릴 수 없습니다.',
  })
  if (!ok) return
  isLoading.value = true
  try {
    const res = await deleteLatestRound(id)
    await loadTermState()
    await loadSchedules()
    await fetchRounds()
    if (chosen.value?.id === id) chosen.value = null
    await refreshShell()
    await popup.tell({ title: '삭제 완료', message: `${name} 선발 일정을 지웠습니다.\n(총 선발 회수: ${res.newTotalRounds}차)`, tone: 'plain' })
  } catch (e) {
    await popup.tell({ title: '오류', message: e.message || '차수를 지우는 중 오류가 발생했습니다.', tone: 'fail' })
  } finally {
    isLoading.value = false
  }
}

/** 상태 바꾸기 공통: 확인 → 실행 → 목록·선택 차수 새로 읽기 */
async function changeRoundState(ask, run, { after = null, onError = showError } = {}) {
  if (roundBusy.value || !(await popup.ask(ask))) return
  const id = chosen.value.id
  roundBusy.value = true
  try {
    await run(id)
    await fetchRounds()
    if (chosen.value?.id === id) {
      const fresh = rounds.value.find((r) => r.id === id)
      if (fresh) chosen.value = fresh
      if (after) await after()
    }
    await refreshShell()
  } catch (e) {
    await onError(e)
  } finally {
    roundBusy.value = false
  }
}

const showError = (e) => popup.tell({ title: '오류', message: errText(e), tone: 'fail' })

/** 마감 실패: 정하지 않은 사람이 있으면 그 명단 창, 아니면 까닭(정원 초과 목록 포함)을 알림 */
async function showFinalizeError(e) {
  const people = e?.blocked?.undecided
  if (people?.length) { undecided.value = people; return }
  await popup.tell({ title: '마감할 수 없습니다', message: sealBlockedText(e), tone: 'fail' })
}

function closeSelected() {
  return changeRoundState({
    title: '접수 종료',
    message: '이 차수의 접수를 끝낼까요?\n담임교사 입력이 막히고 추천 확정 단계로 넘어갑니다.\n필요하면 "다시 열기"로 되돌릴 수 있습니다.',
    yes: '접수 종료',
    tone: 'caution',
  }, stopIntake, { after: reloadApplicants })
}

function reopenSelected() {
  return changeRoundState({
    title: '다시 열기',
    message: '이 차수를 다시 열까요?\n지금까지 확정한 추천 표시가 모두 지워집니다.',
    yes: '다시 열기',
    tone: 'caution',
  }, resumeIntake)
}

function finalizeSelected() {
  return changeRoundState({
    title: '최종 마감',
    message: '이 차수를 최종 마감할까요?\n추천 확정이 고정되고 결과가 담임교사에게 공개됩니다.',
    yes: '마감하기',
    tone: 'destructive',
    consequence: '최종 마감한 차수는 되돌릴 수 없습니다.',
    lastYes: '네, 최종 마감합니다',
  }, sealRound, { onError: showFinalizeError })
}

// ── 지원 결과 ─────────────────────────────────────────
const results = ref([])
const seatStats = ref(null)
const trackFilter = ref('')
const trackOptions = ref([])
const loadSeq = ref(0)
const rowBusy = ref(false)   // 같은 줄을 두 번 눌러 정원 자리를 두 번 쓰지 않게
const isDownloading = ref(false)
const undecided = ref([])
const excluding = ref(null)
const abandonTarget = ref(null)
const directOpen = ref(false)

const groups = computed(() =>
  bundleByUnit(results.value, quotaByTrack(seatStats.value), abandonOnly.value ? isAbandonCase : null))
const autoKeys = computed(() => firstGroupOfEachUniv(groups.value))
const tied = computed(() => tiedRows(results.value))

async function openRoundBoard(r) {
  chosen.value = r
  autoResult.value = null
  autoScope.value = ''
  trackFilter.value = ''
  trackOptions.value = []
  await reloadApplicants()
}

async function reloadApplicants() {
  if (!chosen.value) return
  const roundId = abandonOnly.value ? null : chosen.value.id
  const [list, stats] = await Promise.all([listApplicantRows(roundId, trackFilter.value || null), fetchSeatUsage()])
  results.value = list
  seatStats.value = stats
  if (!trackFilter.value) trackOptions.value = trackChoices(list)
  loadSeq.value++
}

/** 줄 단위 조작 공통: 진행 표시 → 실행 → 결과 새로 읽기 */
async function rowTask(run) {
  if (rowBusy.value) return
  rowBusy.value = true
  try {
    await run()
    await reloadApplicants()
  } catch (e) {
    await popup.tell({ title: '오류', message: errText(e), tone: 'fail' })
  } finally {
    rowBusy.value = false
  }
}

const ids = (r) => [r.student_id, r.track_id, r.round_id]

async function onRowAction(kind, r) {
  if (kind === 'recommend') return rowTask(() => markRecommended(...ids(r)))
  if (kind === 'unrecommend') {
    if (rowBusy.value) return
    const ok = await popup.ask({ title: '추천 취소', message: `${r.name} 학생의 추천을 취소할까요?`, yes: '추천 취소', tone: 'caution' })
    if (ok) await rowTask(() => unmarkRecommended(...ids(r)))
    return
  }
  if (kind === 'exclude') { excluding.value = r; return }
  if (kind === 'unexclude') {
    if (rowBusy.value) return
    const ok = await popup.ask({ title: '미선발 해제', message: `${r.name} 학생의 미선발 처리를 풀까요?`, yes: '해제', tone: 'caution' })
    if (ok) await rowTask(() => unmarkNotSelected(...ids(r)))
    return
  }
  if (kind === 'abandon') { abandonTarget.value = r; return }
  if (kind === 'approve') return approveAbandon(r)
  if (kind === 'print') return printAbandonmentForm(r)
  if (kind === 'remove') return dropApplicant(r)
}

function exclude(reason) {
  const r = excluding.value
  return rowTask(async () => {
    await markNotSelected(...ids(r), reason)
    excluding.value = null
  })
}

async function afterAbandon(successionNote) {
  abandonTarget.value = null
  await reloadApplicants()
  await popup.tell({ title: '완료', message: '포기 처리를 마쳤습니다.' + successionNote, tone: 'plain' })
}

async function approveAbandon(r) {
  const ok = await popup.ask({
    title: '추천 포기 승인',
    message: `${r.name} 학생의 ${r.univ_name} ${r.track_name} 추천 포기 신청을 승인할까요?`,
    yes: '포기 승인',
    tone: 'destructive',
    consequence: '승인하면 추천이 취소되고 자리가 돌아갑니다. 되돌릴 수 없습니다.',
    lastYes: '네, 승인합니다',
  })
  if (!ok || rowBusy.value) return
  rowBusy.value = true
  try {
    const note = await abandonAndPromote(r, abandonDocUrl(r))
    await reloadApplicants()
    await popup.tell({ title: '완료', message: '포기 처리를 마쳤습니다.' + note, tone: 'plain' })
  } catch (e) {
    await popup.tell({ title: '오류', message: e.message || '포기 처리 도중 오류가 발생했습니다.', tone: 'fail' })
  } finally {
    rowBusy.value = false
  }
}

async function dropApplicant(r) {
  if (rowBusy.value) return
  const who = r.name || '해당 학생'
  const where = `${r.univ_name || ''} ${r.track_name || ''} (${r.department_name || ''})`.trim()
  const when = roundPhrase(r, 'applied', chosen.value?.id, '', { pre: '사전 선발' })
  const ok = await popup.ask({
    title: '지원 내역 삭제',
    message: `${who} 학생의 [${where}] ${when} 추천 지원 내역을 지울까요?\n\n※ 지원서만 지워지고, 학생의 학적·성적 자료는 그대로 남습니다.`,
    yes: '지원 내역 삭제',
    tone: 'destructive',
    consequence: '지운 지원 신청은 되돌릴 수 없습니다.',
  })
  if (!ok) return
  rowBusy.value = true
  try {
    await deskRemoveApplication(r.id, r.student_id, r.track_id, r.round || r.round_id || chosen.value?.id)
    await reloadApplicants()
    await popup.tell({ title: '삭제 완료', message: `${who} 학생의 지원 내역을 지웠습니다.`, tone: 'plain' })
  } catch (e) {
    await popup.tell({ title: '오류', message: e.message || '지원 내역을 지우는 중 오류가 발생했습니다.', tone: 'fail' })
  } finally {
    rowBusy.value = false
  }
}

async function afterDirectEntry(message) {
  directOpen.value = false
  await fetchRounds()
  await reloadApplicants()
  await popup.tell({ title: '등록 완료', message, tone: 'plain' })
}

// ── 자동 추천 ─────────────────────────────────────────
const autoBusy = ref(false)
const autoResult = ref(null)
const autoScope = ref('')
const AUTO_NOTE = '모집단위마다 1등부터 정원이 찰 때까지 확정합니다. 대학 정원이 따로 있으면 대학 안 등수로 다시 잘라 냅니다.\n'
  + '동점이 정원 경계에 걸린 곳은 자동 확정하지 않고 직접 확인할 곳으로 알려 드립니다.'

async function runAuto(ask, call, scope) {
  if (!(await popup.ask(ask))) return
  autoBusy.value = true
  autoResult.value = null
  autoScope.value = ''
  try {
    autoResult.value = await call()
    autoScope.value = scope
    await reloadApplicants()
  } catch (e) {
    await popup.tell({ title: '오류', message: errText(e), tone: 'fail' })
  } finally {
    autoBusy.value = false
  }
}

function autoAll() {
  const id = chosen.value.id
  return runAuto(
    { title: '순위대로 모두 확정', message: `모든 대학에서 순위대로 확정할까요?\n${AUTO_NOTE}`, yes: '확정하기' },
    () => autoPickAll(id),
    '전체 대학',
  )
}

function autoUniv(group) {
  if (group.collegeId == null) return
  const id = chosen.value.id
  return runAuto(
    { title: `${group.college} 자동 확정`, message: `${group.college}에 지원한 학생만 순위대로 확정할까요?\n${AUTO_NOTE}`, yes: '확정하기' },
    () => autoPickCollege(id, group.collegeId),
    group.college,
  )
}

// ── 엑셀 받기 ─────────────────────────────────────────
async function download(kind) {
  if (!chosen.value) return
  const id = chosen.value.id
  isDownloading.value = true
  try {
    const res = kind === 'summary' ? await buildRoundWorkbook(id) : await buildApplicantWorkbook(id)
    saveFile(res.data, `round_${id}_${kind}.xlsx`)
  } catch (e) {
    await popup.tell({ title: '받기 실패', message: await downloadErrorText(e), tone: 'fail' })
  } finally {
    isDownloading.value = false
  }
}

// ── 도움말 ───────────────────────────────────────────
const GUIDE = {
  DRAFT: {
    key: 'selection-draft',
    title: '도움말 — 접수 시작 전',
    intro: '아직 희망자 접수 기간이 오지 않은 차수입니다.',
    items: [
      '접수 시작 일시가 되면 자동으로 접수가 열리고 담임교사가 지원자를 입력할 수 있습니다.',
      '필요하면 위의 세부 일정(접수 · 협의 · 공지 기간)을 고친 뒤 [일정 저장]을 누르세요.',
    ],
  },
  taking: {
    key: 'selection-open',
    title: '도움말 — 접수 진행 중',
    intro: '담임교사들이 지원자를 입력하고 있습니다.',
    items: [
      '입력이 모두 끝나면 [접수 종료]를 누르세요. 담임 입력이 막히고 추천 확정 단계로 넘어갑니다.',
      '순위는 [추천 순위 규칙]에 따라 자동으로 매겨집니다.',
    ],
  },
  review: {
    key: 'selection-closed',
    title: '도움말 — 확정과 포기',
    intro: '순위대로 정렬된 지원자 가운데 추천할 학생을 확정하는 단계입니다.',
    items: [
      '[순위대로 모두 확정]을 누르면 모집단위마다 남은 자리만큼 위에서부터 확정됩니다.',
      '학생마다 [추천 확정] · [추천 취소] · [미선발 처리]를 직접 할 수도 있습니다.',
      { text: '모두 정했으면 위의 [최종 마감]을 누르세요. 마감하면 결과가 담임교사에게 공개됩니다.', warn: true },
    ],
  },
  sealed: {
    key: 'selection-finalized',
    title: '도움말 — 최종 마감됨',
    intro: '결과가 확정되어 담임교사에게 공개된 차수입니다.',
    items: [
      '[지원자 명단 받기](지원 학생 전원의 결과)와 [선발 현황 받기](모집단위별 지원·추천·포기·남은 자리)를 엑셀로 받을 수 있습니다.',
      { text: '확정된 학생이 그만두겠다고 하면 [포기하기]를 누르세요. 한 번 처리한 포기는 취소되지 않습니다.', warn: true },
      '포기 등으로 빈자리가 생겨 추가 추천이 필요하면 차수 목록에서 [차수 추가]로 다음 차수를 여세요.',
    ],
  },
}
const help = computed(() => (chosen.value ? GUIDE[selectedStatus.value] || GUIDE.sealed : null))

// ── 포기 신청만 보기 (왼쪽 메뉴의 포기원 바로가기와 함께 씀) ─
async function openForAbandon() {
  const target = chosen.value || latestStartedRound(rounds.value, storedOrDefault, todayInSeoul())
  if (target) await openRoundBoard(target)
}
watch(abandonOnly, () => { if (rounds.value.length) openForAbandon() })

onMounted(async () => {
  repairCorruptedAbandonSignatures().catch(() => {})
  await loadSchedules()
  await loadTermState()
  await fetchRounds()
  if (abandonOnly.value && rounds.value.length) await openForAbandon()
})
</script>
