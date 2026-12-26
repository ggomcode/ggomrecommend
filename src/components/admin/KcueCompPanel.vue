<template>
  <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
    <div>
      <p class="text-sm font-bold text-slate-900 dark:text-white m-0">📈 대입 경쟁률 자료 (대입 연도별)</p>
      <!-- 설명 숨김 (화면 단순화)
      <p class="text-11 text-slate-500 m-0 mt-0.5 leading-relaxed">
        대학·모집단위별 모집인원·지원인원·경쟁률. 통계가 학생 지원 건의 경쟁률을 이 자료로 자동으로 짝지어 넣습니다 (전문대 제외).
        <b>올리면 그 대입 연도 자료 전체가 파일 내용으로 바뀝니다</b> — 고칠 때는 [지금 내용 받기]로 받은 파일을 고치거나 줄을 더해 통째로 올리세요.
        직전 본 하나는 [되돌리기]용으로 남습니다. 서울대·한예종 등 보충 자료는 서버가 올릴 때마다 자동으로 다시 붙입니다.
      </p>
      -->
    </div>

    <p v-if="listError" class="text-xs font-bold text-rose-600 m-0">{{ listError }}</p>

    <div class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs space-y-2">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <label class="font-bold text-slate-600">대입 연도
          <select v-model="year" :disabled="busy" @change="active = null" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800 font-bold">
            <option v-for="y in years" :key="y" :value="y">{{ y }}대입{{ infoOf(y) ? '' : ' (없음)' }}</option>
          </select>
        </label>
        <template v-if="info">
          <span class="text-slate-500">{{ info.rows.toLocaleString() }}행</span>
          <span v-if="info.supplement_rows" class="text-slate-400">(+보충 {{ info.supplement_rows }}행)</span>
          <span class="text-slate-400">{{ fmt(info.committed_at) }}{{ info.file_name ? ` · ${info.file_name}` : '' }}</span>
        </template>
        <span v-else class="text-slate-400">아직 없음</span>
        <span class="ml-auto flex flex-wrap gap-1">
          <button type="button" @click="downloadTemplate(year)" class="px-2 py-1 rounded border border-slate-300 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200">빈 양식</button>
          <button type="button" :disabled="!info || busy" @click="downloadCurrent(year)" class="px-2 py-1 rounded border border-slate-300 bg-white dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40">{{ busy && progress.startsWith('받는') ? progress : '지금 내용 받기' }}</button>
          <label class="px-2 py-1 rounded bg-slate-900 text-white font-bold cursor-pointer" :class="busy ? 'opacity-40 pointer-events-none' : ''">
            xlsx 올리기
            <input type="file" accept=".xlsx,.xls" class="hidden" @change="onFile($event, year)" :disabled="busy" />
          </label>
          <button v-if="info?.has_prev" type="button" :disabled="busy" @click="rollback(year)" class="px-2 py-1 font-bold text-slate-400 underline hover:text-rose-600">되돌리기</button>
        </span>
      </div>

      <!-- 올리기 확인 -->
      <div v-if="active && active.year === year" class="p-2 rounded-lg bg-white dark:bg-slate-800 border border-indigo-200 space-y-1">
        <p class="m-0 font-bold text-indigo-900 dark:text-indigo-200">'{{ active.fileName }}' → {{ year }}대입 경쟁률 (아직 반영 전)</p>
        <p class="m-0">자료 {{ active.prepared.rows.length.toLocaleString() }}줄{{ info ? ` (지금 ${info.rows.toLocaleString()}줄)` : '' }}</p>
        <p v-if="active.prepared.missing.length" class="m-0 text-rose-700 font-bold">⚠ 꼭 필요한 열이 없습니다: {{ active.prepared.missing.join(', ') }} — [빈 양식]과 비교해 보세요.</p>
        <p v-if="active.prepared.otherYears.length" class="m-0 text-rose-700 font-bold">⚠ 학년도 열에 {{ year }}대입이 아닌 값이 있습니다: {{ active.prepared.otherYears.join(', ') }} — 서버가 받지 않습니다.</p>
        <p v-if="active.prepared.extra.length" class="m-0 text-slate-500">쓰지 않는 열(무시됨): {{ active.prepared.extra.slice(0, 8).join(', ') }}{{ active.prepared.extra.length > 8 ? ' …' : '' }}</p>
        <p v-if="info && active.prepared.rows.length < info.rows * 0.5" class="m-0 text-amber-700 font-bold">
          ⚠ 지금 자료보다 줄이 훨씬 적습니다. 새로 더할 줄만 올리면 나머지가 지워집니다.
        </p>
        <div class="flex flex-wrap gap-1.5 pt-1">
          <button type="button" :disabled="busy || active.prepared.missing.length > 0 || active.prepared.otherYears.length > 0" @click="confirmUpload" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40">{{ busy ? (progress || '올리는 중…') : '확정하고 반영' }}</button>
          <button type="button" :disabled="busy" @click="active = null" class="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold">취소</button>
        </div>
      </div>
    </div>
    <p v-if="msg" class="text-xs m-0 font-bold" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>
  </div>
</template>

<script setup>
// 관리자 환경설정: 대입 경쟁률 자료 xlsx 관리 (서버 ggom_scratch/kcue_comp_xlsx_upload.sql)
import { ref, computed, onMounted } from 'vue'
import { listComp, rollbackComp, fetchCompAoa, prepareCompRows, uploadComp, COMP_HEADERS } from '../../api/kcueCompApi'
import { readXlsxFile, downloadAoa } from '../../api/kcueSheetFilesApi'
import { getCurrentAcademicYear } from '../../utils/academicYear.js'

const list = ref([])
const listError = ref('')
const active = ref(null)
const busy = ref(false)
const progress = ref('')
const msg = ref('')
const msgErr = ref(false)
const say = (t, err = false) => { msg.value = t; msgErr.value = err }

// 학년도 고르기: 내년도 ~ 5년 전 (기본: 지금 대입 학년도)
const curYear = Number(getCurrentAcademicYear())
const years = Array.from({ length: 7 }, (_, i) => curYear + 1 - i)
const year = ref(curYear)
const infoOf = (y) => list.value.find((x) => Number(x.year) === Number(y)) || null
const info = computed(() => infoOf(year.value))
function fmt(at) {
  const d = new Date(at)
  return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function refresh() {
  listError.value = ''
  try { list.value = (await listComp()) || [] } catch (e) { list.value = []; listError.value = e.message }
}
onMounted(refresh)

function downloadTemplate(y) {
  say('')
  downloadAoa([COMP_HEADERS.slice()], `${y}경쟁률_양식.xlsx`, `${y}경쟁률`)
}

async function downloadCurrent(y) {
  say('')
  busy.value = true
  try {
    const aoa = await fetchCompAoa(y, (n) => { progress.value = `받는 중… ${n.toLocaleString()}줄` })
    downloadAoa(aoa, `${y}경쟁률_현재.xlsx`, `${y}경쟁률`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
    progress.value = ''
  }
}

async function onFile(ev, y) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  say('')
  active.value = null
  try {
    const { aoa } = await readXlsxFile(f, `${y}경쟁률`)
    const prepared = prepareCompRows(aoa, y)
    if (!prepared.rows.length) throw new Error('자료 줄이 없습니다.')
    active.value = { year: y, fileName: f.name, prepared }
  } catch (e) {
    say(e.message, true)
  }
}

async function confirmUpload() {
  const a = active.value
  if (!a) return
  const cur = infoOf(a.year)
  if (cur && a.prepared.rows.length < cur.rows * 0.5 &&
      !window.confirm(`${a.year}대입 경쟁률: 지금 ${cur.rows}줄인데 ${a.prepared.rows.length}줄로 바뀝니다.\n그래도 바꿀까요?`)) return
  busy.value = true
  say('')
  try {
    const r = await uploadComp(a.year, a.prepared, a.fileName, (n, t) => { progress.value = `올리는 중… ${n}/${t}` })
    active.value = null
    await refresh()
    say(`${a.year}대입 경쟁률 ${r?.rows ?? ''}줄을 반영했습니다. 통계의 경쟁률은 몇 분 안에 다시 짝지어집니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
    progress.value = ''
  }
}

async function rollback(y) {
  if (!window.confirm(`${y}대입 경쟁률을 직전 본으로 되돌릴까요?`)) return
  busy.value = true
  try {
    await rollbackComp(y)
    await refresh()
    say(`${y}대입 경쟁률을 직전 본으로 되돌렸습니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}
</script>
