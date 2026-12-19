<template>
  <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
    <div>
      <p class="text-sm font-bold text-slate-900 dark:text-white m-0">🗂️ 개인별 시간표 (학년도별)</p>
      <p class="text-[11px] text-slate-500 m-0 mt-0.5 leading-relaxed">
        학교가 배포한 <b>개인별 시간표 xlsx</b>(학생마다 '30101 고윤' 칸 + 요일×교시 칸, 예전 '시간표' 탭 B:H 모양)를 그대로 올리면 학생당 한 줄로 펼쳐 저장합니다.
        교사 칸의 괄호는 이동 교실(예: 정홍명(3-5)), 괄호가 없으면 원적학급입니다.
        출석부 명단은 <b>재학생 명단</b>이 기준이고, 없거나 아직 진급 전이면 이 시간표 기준입니다. 올리면 그 학년도 시간표 전체가 바뀌고 직전 본 하나가 남습니다.
      </p>
    </div>

    <p v-if="listError" class="text-xs font-bold text-rose-600 m-0">{{ listError }}</p>

    <div class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs space-y-2">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <label class="font-bold text-slate-600">학사 학년도
          <select v-model="year" :disabled="busy" @change="onYearChange" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800 font-bold">
            <option v-for="y in years" :key="y" :value="y">{{ y }}학년도{{ infoOf(y)?.rows ? '' : ' (없음)' }}</option>
          </select>
        </label>
        <template v-if="info?.rows">
          <span class="text-slate-500">{{ info.rows }}명</span>
          <span class="text-slate-400">{{ fmt(info.updated_at) }}</span>
        </template>
        <span v-else class="text-slate-400">아직 없음 (출석부는 재학생 명단만으로 나오고 이동수업 칸은 비어 있음)</span>
        <span class="ml-auto flex flex-wrap gap-1">
          <button type="button" :disabled="!info?.rows || busy" @click="downloadCurrent" class="px-2 py-1 rounded border border-slate-300 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40">지금 내용 받기</button>
          <button type="button" :disabled="busy" @click="checkRoster" class="px-2 py-1 rounded border border-indigo-300 bg-indigo-50 font-bold text-indigo-700 disabled:opacity-40">{{ check ? '명단 점검 닫기' : '명단 점검' }}</button>
          <label class="px-2 py-1 rounded bg-slate-900 text-white font-bold cursor-pointer" :class="busy ? 'opacity-40 pointer-events-none' : ''">
            xlsx 올리기
            <input type="file" accept=".xlsx,.xls" class="hidden" @change="onFile" :disabled="busy" />
          </label>
          <button v-if="info?.has_prev" type="button" :disabled="busy" @click="rollback" class="px-2 py-1 font-bold text-slate-400 underline hover:text-rose-600">되돌리기</button>
        </span>
      </div>

      <!-- 명단 점검 -->
      <RosterCheck v-if="check && !active" :r="check" title="재학생 명단 ↔ 지금 시간표" />

      <!-- 올리기 확인 -->
      <div v-if="active && active.year === year" class="p-2 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 space-y-1.5">
        <p class="m-0 font-bold text-indigo-900 dark:text-indigo-200">'{{ active.fileName }}' ({{ active.parsed.sheetName }} 시트) → {{ year }}학년도 시간표 (아직 반영 전)</p>
        <p class="m-0">학생 {{ active.parsed.students.length }}명{{ info?.rows ? ` (지금 ${info.rows}명)` : '' }} ·
          하루 교시 {{ Object.entries(active.periods).map(([d, n]) => `${d}${n}`).join(' ') }}</p>
        <details v-if="active.parsed.warnings.length" class="text-amber-800" open>
          <summary class="cursor-pointer font-bold">확인할 것 {{ active.parsed.warnings.length }}건</summary>
          <ul class="m-0 pl-4 max-h-32 overflow-auto"><li v-for="(w, i) in active.parsed.warnings" :key="i">{{ w }}</li></ul>
        </details>
        <details>
          <summary class="cursor-pointer font-bold text-slate-600">첫 학생 미리 보기 ({{ active.parsed.students[0]?.student_id }} {{ active.parsed.students[0]?.name }})</summary>
          <table class="text-[11px] border-collapse mt-1">
            <tr><th></th><th v-for="d in DAYS" :key="d" class="px-1.5 border border-slate-200">{{ d }}</th></tr>
            <tr v-for="p in 7" :key="p">
              <td class="px-1 border border-slate-200 font-bold">{{ p }}</td>
              <td v-for="d in DAYS" :key="d" class="px-1.5 border border-slate-200 whitespace-nowrap">
                <template v-if="active.parsed.students[0]?.slots[d + p]">
                  {{ active.parsed.students[0].slots[d + p].s }} <span class="text-slate-400">{{ active.parsed.students[0].slots[d + p].t }} {{ active.parsed.students[0].slots[d + p].r }}</span>
                </template>
              </td>
            </tr>
          </table>
        </details>
        <RosterCheck v-if="active.check" :r="active.check" title="재학생 명단 ↔ 올릴 시간표" />
        <div class="flex flex-wrap gap-1.5 pt-1">
          <button type="button" :disabled="busy || !active.parsed.students.length" @click="confirmUpload" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40">{{ busy ? '올리는 중…' : '확정하고 반영' }}</button>
          <button type="button" :disabled="busy" @click="active = null" class="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold">취소</button>
        </div>
      </div>
    </div>
    <p v-if="msg" class="text-xs m-0 font-bold whitespace-pre-line" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>
  </div>
</template>

<script setup>
// 관리자 환경설정: 출석부 개인별 시간표 xlsx 관리 (서버 scratch/rollbook_roster_supabase.sql)
import { ref, computed, onMounted } from 'vue'
import {
  DAYS, parseTimetableWorkbook, parseFlatTimetable, periodsPerDayFrom, timetablesToAoa,
  listTimetables, replaceTimetables, rollbackTimetables, fetchTimetables, fetchEnrolledRoster, reconcileRoster,
} from '../../api/rollbookRosterApi'
import { readWorkbook, downloadSheets } from '../../api/scheduleApi'
import { getCurrentAcademicYear } from '../../utils/academicYear.js'
import RosterCheck from './RollbookRosterCheck.vue'

const emit = defineEmits(['changed'])
const list = ref([])
const listError = ref('')
const active = ref(null)
const check = ref(null)
const busy = ref(false)
const msg = ref('')
const msgErr = ref(false)
const say = (t, err = false) => { msg.value = t; msgErr.value = err }
function fmt(at) {
  const d = new Date(at)
  return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const curYear = Number(getCurrentAcademicYear()) - 1
const years = Array.from({ length: 7 }, (_, i) => curYear + 1 - i)
const year = ref(curYear)
const infoOf = (y) => list.value.find((x) => Number(x.year) === Number(y)) || null
const info = computed(() => infoOf(year.value))

async function refresh() {
  listError.value = ''
  try { list.value = (await listTimetables()) || [] } catch (e) { list.value = []; listError.value = e.message }
}
onMounted(refresh)

function onYearChange() {
  active.value = null
  check.value = null
}

const gradeOf = (rows) => Number(String(rows[0]?.student_id || '3').slice(0, 1)) || 3

async function checkRoster() {
  if (check.value) { check.value = null; return }
  busy.value = true
  say('')
  try {
    const tt = info.value?.rows ? await fetchTimetables(year.value) : []
    const enrolled = await fetchEnrolledRoster(gradeOf(tt))
    check.value = reconcileRoster(enrolled, tt)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function downloadCurrent() {
  say('')
  busy.value = true
  try {
    const rows = await fetchTimetables(year.value)
    downloadSheets([{ name: `${year.value}개인별시간표`, aoa: timetablesToAoa(rows) }], `${year.value}개인별시간표_현재.xlsx`)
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
  busy.value = true
  try {
    const wb = await readWorkbook(f)
    const parsed = parseFlatTimetable(wb) || parseTimetableWorkbook(wb)
    if (!parsed.students.length) throw new Error("학생 시간표를 찾지 못했습니다. '30101 홍길동'처럼 학번과 이름이 든 칸과 그 아래 월~금 칸이 있는 개인별 시간표 파일인지 확인하세요.")
    let chk = null
    try { chk = reconcileRoster(await fetchEnrolledRoster(gradeOf(parsed.students)), parsed.students) } catch (_) { /* 명단 조회 실패는 올리기와 무관 */ }
    active.value = { year: year.value, fileName: f.name, parsed, periods: periodsPerDayFrom(parsed.students), check: chk }
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function confirmUpload() {
  const a = active.value
  if (!a) return
  const cur = infoOf(a.year)
  if (cur?.rows && a.parsed.students.length < cur.rows * 0.5 &&
      !window.confirm(`${a.year}학년도 시간표: 지금 ${cur.rows}명인데 ${a.parsed.students.length}명으로 바뀝니다.\n그래도 바꿀까요?`)) return
  busy.value = true
  say('')
  try {
    const r = await replaceTimetables(a.year, a.parsed.students)
    active.value = null
    check.value = null
    await refresh()
    emit('changed')
    say(`${a.year}학년도 개인별 시간표 ${r?.rows ?? ''}명을 반영했습니다. 출석부는 새로 고치면 이 시간표를 씁니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function rollback() {
  if (!window.confirm(`${year.value}학년도 시간표를 직전 본으로 되돌릴까요? (한 번 더 누르면 다시 돌아옵니다)`)) return
  busy.value = true
  try {
    await rollbackTimetables(year.value)
    await refresh()
    emit('changed')
    say(`${year.value}학년도 시간표를 직전 본으로 되돌렸습니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}
</script>
