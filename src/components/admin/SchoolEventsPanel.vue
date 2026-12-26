<template>
  <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
    <div>
      <p class="text-sm font-bold text-slate-900 dark:text-white m-0">🏫 학사일정 (학교 행사·휴일·수업 변경, 학년도별)</p>
      <!-- 설명 숨김 (화면 단순화)
      <p class="text-11 text-slate-500 m-0 mt-0.5 leading-relaxed">
        출석부 시트 '행사및휴일' A:I 와 같은 칸입니다. 출석부(휴일·수업 없는 교시·요일 바뀐 시간표·창체·원적·급식)와 로그인 화면 캘린더가 이 자료를 씁니다.
        올리면 <b>그 학년도 학사일정 전체가 파일 내용으로 바뀝니다</b>. 직전 내용 하나는 [되돌리기]용으로 남습니다.
      </p>
      -->
    </div>

    <p v-if="listError" class="text-xs font-bold text-rose-600 m-0">{{ listError }}</p>

    <div class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs space-y-2">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <label class="font-bold text-slate-600">학사 학년도
          <select v-model="year" :disabled="busy" @change="onYearChange" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800 font-bold">
            <option v-for="y in years" :key="y" :value="y">{{ y }}학년도 ({{ y }}.3~{{ y + 1 }}.2){{ infoOf(y) ? '' : ' (없음)' }}</option>
          </select>
        </label>
        <template v-if="info">
          <span class="text-slate-500">{{ info.rows.toLocaleString() }}줄 · {{ dot(info.first_date) }} ~ {{ dot(info.last_date) }}</span>
          <span class="text-slate-400">{{ fmt(info.updated_at) }}</span>
        </template>
        <span v-else class="text-slate-400">아직 없음 (출석부에 휴일·행사가 표시되지 않음)</span>
        <span class="ml-auto flex flex-wrap gap-1">
          <button type="button" @click="downloadTemplate" class="px-2 py-1 rounded border border-slate-300 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200">빈 양식</button>
          <button type="button" :disabled="!info || busy" @click="downloadCurrent" class="px-2 py-1 rounded border border-slate-300 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40">지금 내용 받기</button>
          <button type="button" :disabled="!info || busy" @click="toggleAnalysis" class="px-2 py-1 rounded border border-indigo-300 bg-indigo-50 font-bold text-indigo-700 disabled:opacity-40">{{ current ? '분석 닫기' : '분석 보기' }}</button>
          <label class="px-2 py-1 rounded bg-slate-900 text-white font-bold cursor-pointer" :class="busy ? 'opacity-40 pointer-events-none' : ''">
            xlsx 올리기
            <input type="file" accept=".xlsx,.xls" class="hidden" @change="onFile" :disabled="busy" />
          </label>
          <button v-if="info?.has_prev || (!info && infoOf(year)?.has_prev)" type="button" :disabled="busy" @click="rollback" class="px-2 py-1 font-bold text-slate-400 underline hover:text-rose-600">되돌리기</button>
        </span>
      </div>

      <!-- 지금 자료 분석 -->
      <div v-if="current && !active" class="p-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 space-y-1">
        <p class="m-0 font-bold text-slate-700 dark:text-slate-200">{{ year }}학년도 학사일정 분석 (지금 자료)</p>
        <SchoolEventsAnalysis :a="current" />
      </div>

      <!-- 올리기 확인 -->
      <div v-if="active && active.year === year" class="p-2 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 space-y-1.5">
        <p class="m-0 font-bold text-indigo-900 dark:text-indigo-200">
          '{{ active.fileName }}' ({{ active.parsed.sheetName }} 시트) → {{ year }}학년도 학사일정 (아직 반영 전)
        </p>
        <p class="m-0">자료 {{ active.parsed.rows.length.toLocaleString() }}줄{{ info ? ` (지금 ${info.rows.toLocaleString()}줄)` : '' }}</p>
        <div v-if="active.parsed.errors.length" class="text-rose-700">
          <p class="m-0 font-bold">⚠ 고쳐야 올릴 수 있습니다 ({{ active.parsed.errors.length }}건)</p>
          <ul class="m-0 pl-4 max-h-32 overflow-auto"><li v-for="(w, i) in active.parsed.errors" :key="i">{{ w }}</li></ul>
        </div>
        <details v-if="active.parsed.warnings.length" class="text-amber-800">
          <summary class="cursor-pointer font-bold">확인할 것 {{ active.parsed.warnings.length }}건 (올릴 수는 있음)</summary>
          <ul class="m-0 pl-4 max-h-40 overflow-auto"><li v-for="(w, i) in active.parsed.warnings" :key="i">{{ w }}</li></ul>
        </details>
        <SchoolEventsAnalysis :a="active.analysis" />
        <div class="flex flex-wrap gap-1.5 pt-1">
          <button type="button" :disabled="busy || active.parsed.errors.length > 0 || !active.parsed.rows.length" @click="confirmUpload" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40">{{ busy ? '올리는 중…' : '확정하고 반영' }}</button>
          <button type="button" :disabled="busy" @click="active = null" class="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold">취소</button>
        </div>
      </div>
    </div>
    <p v-if="msg" class="text-xs m-0 font-bold whitespace-pre-line" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>
  </div>
</template>

<script setup>
// 관리자 환경설정: 학사일정 xlsx 관리 (서버 ggom_scratch/schedule_supabase.sql)
import { ref, computed, onMounted } from 'vue'
import {
  EVENT_HEADERS, EVENT_COL_WIDTHS, listSchoolEvents, rollbackSchoolEvents, replaceSchoolEvents, fetchSchoolEventRows,
  schoolEventsToAoa, parseSchoolEventsWorkbook, analyzeSchoolEvents, readWorkbook, downloadSheets, toDot,
} from '../../api/scheduleApi'
import { clearAdmissionCalendarCache } from '../../services/admissionCalendarService'
import { getCurrentAcademicYear } from '../../utils/academicYear.js'
import SchoolEventsAnalysis from './SchoolEventsAnalysis.vue'

const list = ref([])
const listError = ref('')
const active = ref(null)
const current = ref(null)
const busy = ref(false)
const msg = ref('')
const msgErr = ref(false)
const say = (t, err = false) => { msg.value = t; msgErr.value = err }
const dot = (d) => toDot(d || '')
function fmt(at) {
  const d = new Date(at)
  return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// 학사 학년도 = 대입 학년도 - 1 (2027 대입 = 2026.3 ~ 2027.2). 내년도 ~ 5년 전
const curYear = Number(getCurrentAcademicYear()) - 1
const years = Array.from({ length: 7 }, (_, i) => curYear + 1 - i)
const year = ref(curYear)
const infoOf = (y) => list.value.find((x) => Number(x.year) === Number(y)) || null
const info = computed(() => {
  const i = infoOf(year.value)
  return i && i.rows ? i : null
})

async function refresh() {
  listError.value = ''
  try { list.value = (await listSchoolEvents()) || [] } catch (e) { list.value = []; listError.value = e.message }
}
onMounted(refresh)

function onYearChange() {
  active.value = null
  current.value = null
}

const GUIDE = [
  ['칸', '적는 법'],
  ['날짜', '2026.03.03. 또는 2026-03-03 (그 학년도 3.1 ~ 이듬해 2월 말). 한 날짜에 여러 줄 가능 (교시별로 한 줄씩)'],
  ['요일', '비워도 됨 (자동). 적으면 날짜와 맞는지 검사'],
  ['학년', '빈칸 = 전 학년. 3 / 1,2 처럼 해당 학년만'],
  ['교시(빈칸=종일)', '빈칸 = 하루 전체. 1~7, 1~4, 1,2'],
  ['행사(등교일)', '등교하는 행사 이름: 입학식·개학식, 1차 정기시험, 전국연합학력평가, 체육한마당, 현장체험학습, 방학식 …'],
  ['창체/변경수업', '자율·동아리·봉사·진로 = 창체 / 시험 / X = 그 교시 수업 없음 / 금6 = 그 교시에 금요일 6교시 수업 / 목 = 하루 종일 목요일 시간표'],
  ['원적/선택', '원적 = 선택과목 반이 아닌 원적학급에서 수업. 빈칸 = 평소대로'],
  ['휴일(비등교)', '등교하지 않는 날 이름: 공휴일·대체공휴일·재량휴업일·수능 등. 이 칸이 있으면 그날 수업 전부 없음'],
  ['급식(빈칸=자동, O/X)', 'X = 급식 없음, O = 급식 있음, 빈칸 = 자동'],
  ['', ''],
  ['예시', ''],
]
const y0 = curYear
const EXAMPLES = [
  [`${y0}.03.02.`, '', '', '', '', '', '', '대체공휴일', ''],
  [`${y0}.03.03.`, '', '', '1', '입학식·개학식', '자율', '', '', ''],
  [`${y0}.04.29.`, '', '', '1', '1차 정기시험', '시험', '원적', '', 'X'],
  [`${y0}.04.29.`, '', '', '4', '', 'X', '', '', 'X'],
  [`${y0}.05.07.`, '', '3', '', '전국연합학력평가', '', '원적', '', ''],
  [`${y0}.07.16.`, '', '', '', '', '금', '', '', ''],
  [`${y0}.03.17.`, '', '', '1', '', '금1', '', '', ''],
]

function downloadTemplate() {
  say('')
  downloadSheets([
    { name: '행사및휴일', aoa: [EVENT_HEADERS.slice()], widths: EVENT_COL_WIDTHS },
    { name: '작성법', aoa: [...GUIDE, EVENT_HEADERS.slice(), ...EXAMPLES], widths: [18, 100, 6, 9, 18, 12, 9, 16, 10] },
  ], `${year.value}학사일정_양식.xlsx`)
}

async function loadRows() {
  return fetchSchoolEventRows([year.value])
}

async function downloadCurrent() {
  say('')
  busy.value = true
  try {
    const rows = await loadRows()
    downloadSheets([{ name: '행사및휴일', aoa: schoolEventsToAoa(rows), widths: EVENT_COL_WIDTHS }], `${year.value}학사일정_현재.xlsx`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function toggleAnalysis() {
  if (current.value) { current.value = null; return }
  busy.value = true
  try {
    current.value = analyzeSchoolEvents(await loadRows())
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function onFile(ev) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  say('')
  active.value = null
  try {
    const parsed = parseSchoolEventsWorkbook(await readWorkbook(f), year.value)
    if (!parsed.rows.length && !parsed.errors.length) throw new Error('자료 줄이 없습니다.')
    active.value = { year: year.value, fileName: f.name, parsed, analysis: analyzeSchoolEvents(parsed.rows) }
  } catch (e) {
    say(e.message, true)
  }
}

async function confirmUpload() {
  const a = active.value
  if (!a) return
  const cur = infoOf(a.year)
  if (cur?.rows && a.parsed.rows.length < cur.rows * 0.5 &&
      !window.confirm(`${a.year}학년도 학사일정: 지금 ${cur.rows}줄인데 ${a.parsed.rows.length}줄로 바뀝니다.\n그래도 바꿀까요?`)) return
  busy.value = true
  say('')
  try {
    const r = await replaceSchoolEvents(a.year, a.parsed.rows)
    clearAdmissionCalendarCache()
    active.value = null
    current.value = null
    await refresh()
    say(`${a.year}학년도 학사일정 ${r?.rows ?? ''}줄을 반영했습니다. 출석부·캘린더는 새로 고치면 바로 반영됩니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function rollback() {
  if (!window.confirm(`${year.value}학년도 학사일정을 직전 내용으로 되돌릴까요? (한 번 더 누르면 다시 돌아옵니다)`)) return
  busy.value = true
  try {
    await rollbackSchoolEvents(year.value)
    clearAdmissionCalendarCache()
    current.value = null
    await refresh()
    say(`${year.value}학년도 학사일정을 직전 내용으로 되돌렸습니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}
</script>
