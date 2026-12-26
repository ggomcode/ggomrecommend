<template>
  <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
    <div>
      <p class="text-sm font-bold text-slate-900 dark:text-white m-0">🗓️ 대입 일정 (대입 연도별)</p>
      <!-- 설명 숨김 (화면 단순화)
      <p class="text-11 text-slate-500 m-0 mt-0.5 leading-relaxed">
        주요일정·원서접수마감·4년제·전문대 일정을 <b>한 줄 = 일정 하나</b> 형식으로 한 시트에 적습니다 (로그인 화면 캘린더).
        올리면 <b>파일에 든 분류만</b> 그 대입 연도 내용이 파일로 바뀌고, 파일에 없는 분류는 그대로 둡니다.
        구글 시트를 xlsx 로 받은 파일(주요일정·원서접수마감·4년제일정·전문대일정 탭)도 그대로 올리면 알아서 바꿔 넣습니다.
      </p>
      -->
    </div>

    <p v-if="listError" class="text-xs font-bold text-rose-600 m-0">{{ listError }}</p>

    <div class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs space-y-2">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <label class="font-bold text-slate-600">대입 연도
          <select v-model="year" :disabled="busy" @change="active = null" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800 font-bold">
            <option v-for="y in years" :key="y" :value="y">{{ y }}대입{{ totalOf(y) ? '' : ' (없음)' }}</option>
          </select>
        </label>
        <span v-for="c in ADM_CATEGORIES" :key="c" class="px-1.5 py-0.5 rounded border"
              :class="infoOf(year, c)?.rows ? 'border-slate-300 text-slate-700 dark:text-slate-200' : 'border-dashed border-slate-300 text-slate-400'">
          {{ c }} {{ (infoOf(year, c)?.rows || 0).toLocaleString() }}
        </span>
        <span v-if="lastUpdated" class="text-slate-400">{{ lastUpdated }}</span>
        <span class="ml-auto flex flex-wrap gap-1">
          <button type="button" @click="downloadTemplate" class="px-2 py-1 rounded border border-slate-300 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200">빈 양식</button>
          <button type="button" :disabled="!totalOf(year) || busy" @click="downloadCurrent" class="px-2 py-1 rounded border border-slate-300 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40">지금 내용 받기</button>
          <label class="px-2 py-1 rounded bg-slate-900 text-white font-bold cursor-pointer" :class="busy ? 'opacity-40 pointer-events-none' : ''">
            xlsx 올리기
            <input type="file" accept=".xlsx,.xls" class="hidden" @change="onFile" :disabled="busy" />
          </label>
        </span>
      </div>
      <div v-if="prevCats.length" class="flex flex-wrap items-center gap-1 text-slate-400">
        <span>직전 내용으로 되돌리기:</span>
        <button v-for="c in prevCats" :key="c.category" type="button" :disabled="busy" @click="rollback(c.category)"
                class="px-1.5 py-0.5 font-bold underline hover:text-rose-600">{{ c.category }} ({{ c.prev_rows }}줄)</button>
      </div>

      <!-- 올리기 확인 -->
      <div v-if="active && active.year === year" class="p-2 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 space-y-1">
        <p class="m-0 font-bold text-indigo-900 dark:text-indigo-200">'{{ active.fileName }}' → {{ year }}대입 일정 (아직 반영 전)</p>
        <p class="m-0 text-slate-500">읽은 곳: {{ active.parsed.source || '없음' }}</p>
        <table class="text-xs">
          <tr v-for="c in ADM_CATEGORIES" :key="c">
            <td class="pr-3 font-bold">{{ c }}</td>
            <td v-if="active.parsed.counts[c]" class="pr-3">지금 {{ (infoOf(year, c)?.rows || 0).toLocaleString() }}줄 → <b>{{ active.parsed.counts[c].toLocaleString() }}줄</b>로 바꿈
              <span v-if="infoOf(year, c)?.rows && active.parsed.counts[c] < infoOf(year, c).rows * 0.5" class="text-amber-700 font-bold"> ⚠ 많이 줄어듦</span>
            </td>
            <td v-else class="text-slate-400">파일에 없음 → 그대로 둠</td>
          </tr>
        </table>
        <p v-if="otherYearText" class="m-0 text-amber-700 font-bold">⚠ 다른 대입 연도 줄은 뺐습니다: {{ otherYearText }}</p>
        <details v-if="active.parsed.warnings.length" class="text-amber-800">
          <summary class="cursor-pointer font-bold">확인할 것 {{ active.parsed.warnings.length }}건{{ active.parsed.warnings.length >= 200 ? '+' : '' }}</summary>
          <ul class="m-0 pl-4 max-h-40 overflow-auto">
            <li v-for="(w, i) in active.parsed.warnings" :key="i">{{ w }}</li>
          </ul>
        </details>
        <div class="flex flex-wrap gap-1.5 pt-1">
          <button type="button" :disabled="busy || !active.parsed.rows.length" @click="confirmUpload" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40">{{ busy ? '올리는 중…' : '확정하고 반영' }}</button>
          <button type="button" :disabled="busy" @click="active = null" class="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold">취소</button>
        </div>
      </div>
    </div>
    <p v-if="msg" class="text-xs m-0 font-bold whitespace-pre-line" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>
  </div>
</template>

<script setup>
// 관리자 환경설정: 대입 일정 xlsx 관리 (서버 ggom_scratch/schedule_supabase.sql)
import { ref, computed, onMounted } from 'vue'
import {
  ADM_CATEGORIES, ADM_HEADERS, ADM_COL_WIDTHS, listAdmissionSchedule, rollbackAdmissionSchedule, replaceAdmissionSchedule,
  fetchAdmissionRows, admissionRowsToAoa, parseAdmissionWorkbook, readWorkbook, downloadSheets,
} from '../../api/scheduleApi'
import { clearAdmissionCalendarCache } from '../../services/admissionCalendarService'
import { getCurrentAcademicYear } from '../../utils/academicYear.js'

const list = ref([])
const listError = ref('')
const active = ref(null)
const busy = ref(false)
const msg = ref('')
const msgErr = ref(false)
const say = (t, err = false) => { msg.value = t; msgErr.value = err }

// 대입 학년도: 내년도 ~ 5년 전 (기본: 지금 대입 학년도)
const curYear = Number(getCurrentAcademicYear())
const years = Array.from({ length: 7 }, (_, i) => curYear + 1 - i)
const year = ref(curYear)
const infoOf = (y, c) => list.value.find((x) => Number(x.year) === Number(y) && x.category === c) || null
const totalOf = (y) => list.value.filter((x) => Number(x.year) === Number(y)).reduce((s, x) => s + (x.rows || 0), 0)
const prevCats = computed(() => list.value.filter((x) => Number(x.year) === Number(year.value) && x.has_prev))
const lastUpdated = computed(() => {
  const ts = list.value.filter((x) => Number(x.year) === Number(year.value) && x.updated_at).map((x) => new Date(x.updated_at).getTime())
  if (!ts.length) return ''
  const d = new Date(Math.max(...ts))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
})
const otherYearText = computed(() => {
  const o = active.value?.parsed?.otherYears || {}
  return Object.entries(o).map(([y, n]) => `${y} (${n}줄)`).join(', ')
})

async function refresh() {
  listError.value = ''
  try { list.value = (await listAdmissionSchedule()) || [] } catch (e) { list.value = []; listError.value = e.message }
}
onMounted(refresh)

const GUIDE = [
  ['칸', '적는 법'],
  ['학년도', '대입 연도 (예: 2027). 비우면 고른 대입 연도'],
  ['분류', '주요일정 · 원서접수마감 · 4년제 · 전문대 중 하나'],
  ['구분', '주요일정: 공통/일반대/전문대 · 4년제: 원서접수마감/면접/실기/논술/1단계합격/최종합격 등 · 전문대: 원서접수/면접/실기/합격자발표/등록/충원'],
  ['일정명', '주요일정의 일정 이름 (예: 수시모집 원서접수)'],
  ['대학', '원서접수마감·4년제·전문대: 대학명'],
  ['전형/모집시기', '4년제: 전형 · 전문대: 수시1차/수시2차/정시 등'],
  ['지역', '전문대: 권역·지역 (선택)'],
  ['시작일 / 종료일', '2026.09.07. 또는 2026-09-07. 하루짜리는 둘 다 같은 날 또는 한쪽만. 주요일정 "합격자 발표"처럼 마감만 있으면 종료일만'],
  ['시각', '예: 18시, 17:00'],
  ['비고', '자유'],
  ['', ''],
  ['예시', ''],
]
const EXAMPLES = [
  [curYear, '주요일정', '일반대', '수시모집 원서접수', '', '', '', `${curYear - 1}.09.07.`, `${curYear - 1}.09.11.`, '', '기간 중 3일 이상'],
  [curYear, '원서접수마감', '원서접수마감', '', '서울대학교', '', '', `${curYear - 1}.09.09.`, `${curYear - 1}.09.09.`, '18시', ''],
  [curYear, '4년제', '면접', '', 'OO대학교', '학생부종합(일반)', '', `${curYear - 1}.11.21.`, `${curYear - 1}.11.21.`, '09:00', ''],
  [curYear, '전문대', '원서접수', '', 'OO대', '수시1차', '수도권 서울', `${curYear - 1}.09.07.`, `${curYear - 1}.09.30.`, '', ''],
]

function downloadTemplate() {
  say('')
  downloadSheets([
    { name: `${year.value}대입일정`, aoa: [ADM_HEADERS.slice()], widths: ADM_COL_WIDTHS },
    { name: '작성법', aoa: [...GUIDE, ADM_HEADERS.slice(), ...EXAMPLES], widths: [14, 90, 12, 24, 14, 18, 12, 12, 12, 8, 16] },
  ], `${year.value}대입일정_양식.xlsx`)
}

async function downloadCurrent() {
  say('')
  busy.value = true
  try {
    const rows = await fetchAdmissionRows([year.value])
    downloadSheets([{ name: `${year.value}대입일정`, aoa: admissionRowsToAoa(rows), widths: ADM_COL_WIDTHS }], `${year.value}대입일정_현재.xlsx`)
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
    const parsed = parseAdmissionWorkbook(await readWorkbook(f), year.value)
    if (!parsed.rows.length) {
      throw new Error(`${year.value}대입 일정 줄을 찾지 못했습니다. [빈 양식] 모양(분류·시작일 칸)이나 시트 탭 이름(주요일정·원서접수마감·4년제일정·전문대일정)인지 확인하세요.`
        + (Object.keys(parsed.otherYears).length ? `\n학년도 칸에 다른 대입 연도만 있습니다: ${Object.keys(parsed.otherYears).join(', ')} — 위 대입 연도 고르기를 맞춰 주세요.` : ''))
    }
    active.value = { year: year.value, fileName: f.name, parsed }
  } catch (e) {
    say(e.message, true)
  }
}

async function confirmUpload() {
  const a = active.value
  if (!a) return
  const shrink = a.parsed.categories.filter((c) => infoOf(a.year, c)?.rows && a.parsed.counts[c] < infoOf(a.year, c).rows * 0.5)
  if (shrink.length && !window.confirm(`${shrink.join(', ')} 줄 수가 지금의 절반도 안 됩니다. 그래도 바꿀까요?`)) return
  busy.value = true
  say('')
  try {
    const r = await replaceAdmissionSchedule(a.year, a.parsed.categories, a.parsed.rows)
    clearAdmissionCalendarCache()
    active.value = null
    await refresh()
    say(`${a.year}대입 일정 ${a.parsed.categories.join('·')} ${r?.rows ?? ''}줄을 반영했습니다. 캘린더에 바로 보입니다 (다른 사람 화면은 30분 안에).`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function rollback(category) {
  if (!window.confirm(`${year.value}대입 일정 '${category}'를 직전 내용으로 되돌릴까요? (한 번 더 누르면 다시 돌아옵니다)`)) return
  busy.value = true
  try {
    await rollbackAdmissionSchedule(year.value, category)
    clearAdmissionCalendarCache()
    await refresh()
    say(`${year.value}대입 '${category}'를 직전 내용으로 되돌렸습니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}
</script>
