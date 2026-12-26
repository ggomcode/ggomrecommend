<template>
  <div class="space-y-3">
    <!-- 머리 -->
    <div class="flex-wrap items-center gap-2 flex">
      <span class="text-11 font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
        <span>📤</span><span>xlsx 업로드 (Supabase에 바로 저장 · 대입 연도별)</span>
      </span>
      <span v-if="yearCounts" class="text-10 text-slate-500">
        저장된 자료:
        <template v-if="Object.keys(yearCounts).length">
          <span v-for="y in storedYears" :key="y" class="ml-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{{ y }}대입 {{ yearCounts[y] }}건</span>
        </template>
        <span v-else>없음</span>
      </span>
      <span v-else-if="yearCounts === null" class="text-10 text-amber-600">서버에 대입학년도 열이 아직 없습니다 (track_xlsx_upload.sql 실행 필요)</span>
    </div>

    <!-- 학년도 + 버튼 -->
    <div class="flex-wrap items-center gap-2 flex">
      <label class="text-11 font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
        대입 연도
        <select v-model.number="year" :disabled="busy" class="text-xs font-bold border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 bg-white dark:bg-slate-900 text-slate-800 dark:text-white">
          <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}대입{{ y === todayYear ? ' (오늘 기준)' : '' }}</option>
        </select>
      </label>
      <span v-if="prep && prep.parsed.fileYear" class="text-10 text-indigo-600">파일의 {{ prep.parsed.fileYearSource }}에서 {{ prep.parsed.fileYear }}대입을 읽었습니다</span>
      <div class="flex flex-wrap gap-1.5 ml-auto">
        <button type="button" @click="onTemplate" :class="btnSub">빈 양식 받기</button>
        <button type="button" @click="onDownloadRows" :disabled="busy || !yearRowCount" :class="[btnSub, 'disabled:opacity-40']" :title="yearRowCount ? '' : '이 대입 연도에 저장된 자료가 없습니다'">
          기존 자료 내려받기 ({{ year }}{{ termText }}{{ yearRowCount ? ` · ${yearRowCount}건` : ' · 없음' }})
        </button>
        <label :class="[btnMain, busy ? 'opacity-50 pointer-events-none' : '']">
          파일 선택
          <input type="file" accept=".xlsx,.xls,.csv" class="hidden" @change="onFile" />
        </label>
      </div>
    </div>
    <!-- 설명 숨김 (화면 단순화)
    <p class="text-10 text-slate-500 m-0 leading-relaxed">
      대입 연도는 오늘 날짜로 자동 지정됩니다(3월 1일에 다음 대입 연도로 넘어감). 파일에 '대입학년도' 열이나 'YYYY학년도'·'YYYY대입' 제목이 있으면 그 대입 연도로 맞추며, 직접 바꿀 수도 있습니다.
      올리면 <b>그 대입 연도 자료만</b> 파일 내용으로 바뀌고(파일에 없는 전형은 지워짐) 다른 대입 연도는 그대로입니다. 반영 후에도 <b>직전 상태로 되돌리기</b>가 됩니다.
    </p>
    -->

    <!-- 메시지 -->
    <div v-if="msg" :class="['text-11 rounded-lg px-3 py-2 whitespace-pre-line', msgErr ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200']">{{ msg }}</div>

    <!-- 미리보기 -->
    <div v-if="prep" class="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2 text-11">
      <div class="font-bold text-slate-800 dark:text-slate-100">
        {{ fileName }} · 시트 '{{ prep.parsed.sheetName }}' · 머리글 {{ prep.parsed.headerRow }}행 · 전형 {{ prep.parsed.rows.length }}건
        → <span class="text-indigo-700">{{ year }}대입{{ termText }}</span>으로 저장
      </div>
      <div v-if="prep.parsed.fileYear && prep.parsed.fileYear !== year" class="text-amber-700 font-bold">
        ⚠ 파일은 {{ prep.parsed.fileYear }}대입인데 {{ year }}대입으로 저장하려고 합니다. 맞는지 확인하세요.
      </div>

      <div v-if="prep.parsed.errors.length" class="text-rose-700 space-y-0.5">
        <div class="font-bold">고칠 곳 {{ prep.parsed.errors.length }}건 — 고친 뒤 다시 올리세요</div>
        <div v-for="(e, i) in prep.parsed.errors.slice(0, 20)" :key="'e' + i">· {{ e }}</div>
        <div v-if="prep.parsed.errors.length > 20">… 외 {{ prep.parsed.errors.length - 20 }}건</div>
      </div>
      <div v-if="prep.parsed.missingOptional.length" class="text-amber-700">
        파일에 없는 열: {{ prep.parsed.missingOptional.join(', ') }} → 이미 있는 전형은 기존 값을 그대로 두고, 새로 추가되는 전형만 빈칸으로 저장됩니다
      </div>
      <div v-if="prep.parsed.warnings.length" class="text-amber-700">
        <div v-for="(w, i) in prep.parsed.warnings.slice(0, 5)" :key="'w' + i">· {{ w }}</div>
        <div v-if="prep.parsed.warnings.length > 5">… 외 {{ prep.parsed.warnings.length - 5 }}건</div>
      </div>

      <div v-if="diffLoading" class="text-slate-500">{{ year }}대입 저장 자료와 비교하는 중…</div>
      <template v-else-if="!prep.parsed.errors.length && cmp">
        <div class="flex flex-wrap gap-x-4 gap-y-1 text-slate-700 dark:text-slate-300">
          <span>{{ year }}대입{{ termText }} 현재 {{ cmp.currentCount }}건 → {{ prep.parsed.rows.length }}건</span>
          <span class="text-emerald-700">추가 {{ cmp.diff.added.length }}</span>
          <span class="text-indigo-700">변경 {{ realChanges.length }}</span>
          <span v-if="orderOnly" class="text-slate-500">순번만 바뀜 {{ orderOnly }}</span>
          <span class="text-rose-700">삭제 {{ cmp.diff.removed.length }}</span>
          <span class="text-slate-500">그대로 {{ cmp.diff.unchanged }}</span>
        </div>
        <div v-if="!cmp.currentCount" class="text-indigo-700">{{ year }}대입에는 아직 자료가 없어 새로 저장합니다.</div>
        <div v-if="bigDelete" class="text-rose-700 font-bold">
          ⚠ {{ year }}대입 기존 전형의 절반 이상({{ cmp.diff.removed.length }}건)이 지워집니다. 맞는 파일·대입 연도인지 확인하세요.
        </div>
        <div v-if="nothingToDo" class="text-slate-500">{{ year }}대입 저장 자료와 내용이 같습니다. 반영할 것이 없습니다.</div>

        <details v-if="cmp.diff.added.length" class="text-slate-600 dark:text-slate-400">
          <summary class="cursor-pointer text-emerald-700">추가 {{ cmp.diff.added.length }}건 보기</summary>
          <div v-for="(r, i) in cmp.diff.added.slice(0, 100)" :key="'a' + i">+ {{ describeRow(kind, r) }}</div>
        </details>
        <details v-if="realChanges.length" class="text-slate-600 dark:text-slate-400">
          <summary class="cursor-pointer text-indigo-700">변경 {{ realChanges.length }}건 보기</summary>
          <div v-for="(c, i) in realChanges.slice(0, 100)" :key="'c' + i">
            ~ {{ describeRow(kind, c.row) }}:
            <span v-for="f in c.fields.filter(x => x.field !== 'seq_no')" :key="f.field" class="mr-2">
              {{ columnLabel(kind, f.field) }} '{{ f.before }}' → '{{ f.after }}'
            </span>
          </div>
        </details>
        <details v-if="cmp.diff.removed.length" class="text-slate-600 dark:text-slate-400">
          <summary class="cursor-pointer text-rose-700">삭제 {{ cmp.diff.removed.length }}건 보기</summary>
          <div v-for="(r, i) in cmp.diff.removed.slice(0, 100)" :key="'r' + i">− {{ describeRow(kind, r) }}</div>
        </details>
      </template>

      <div class="flex gap-2 justify-end pt-1">
        <button type="button" @click="reset" :class="btnSub">취소</button>
        <button type="button" @click="onCommit" :disabled="!canCommit" :class="[btnMain, 'disabled:opacity-50']">
          {{ busy ? '반영 중…' : `${year}대입${termText}으로 확정하고 반영` }}
        </button>
      </div>
    </div>

    <!-- 이 학년도의 최근 업로드 / 되돌리기 -->
    <div v-if="yearHistory.length" class="flex flex-wrap items-center gap-2 text-10 text-slate-500">
      <span>{{ year }}대입 마지막 업로드: {{ fmt(yearHistory[0].uploaded_at) }} · {{ yearHistory[0].file_name || '파일명 없음' }} · {{ yearHistory[0].row_count }}건
        <b v-if="yearHistory[0].rolled_back_at" class="text-amber-600">(되돌림)</b></span>
      <button v-if="rollbackTarget" type="button" @click="onRollback" :disabled="busy" :class="[btnSub, 'text-10 py-1']">직전 상태로 되돌리기</button>
    </div>
    <div v-else-if="historyError" class="text-10 text-amber-600">{{ historyError }}</div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { describeRow, columnLabel, TRACK_KINDS } from '../../utils/trackXlsx'
import { getAdmissionYearNumber } from '../../utils/academicYear'
import {
  readTrackFile, diffForYear, commitTrackUpload, rollbackTrackUpload, trackUploadHistory,
  downloadTrackTemplate, downloadTrackRows, trackYearCounts
} from '../../api/trackUploadApi'

// term: 학추만 — '수시' / '정시' 이면 그 구분 자료만 올리고 내려받음 (다른 구분 자료는 그대로)
const props = defineProps({ kind: { type: String, required: true }, term: { type: String, default: '' } })
const termText = computed(() => (props.term ? ` ${props.term}` : ''))
const emit = defineEmits(['changed'])

const btnSub = 'text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap'
const btnMain = 'text-xs font-bold px-3.5 py-1.5 rounded-lg border-none bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer whitespace-nowrap'

const todayYear = getAdmissionYearNumber()
const year = ref(todayYear)
const busy = ref(false)
const msg = ref('')
const msgErr = ref(false)
const prep = ref(null)      // { parsed }
const cmp = ref(null)       // { diff, currentCount } — 고른 대입 연도 기준
const diffLoading = ref(false)
const fileName = ref('')
const history = ref([])
const historyError = ref('')
const yearCounts = ref(undefined) // undefined=불러오는 중, null=열 없음

const storedYears = computed(() => Object.keys(yearCounts.value || {}).map(Number).sort((a, b) => b - a))
const yearOptions = computed(() => {
  // 내년도 ~ 5년 전 (+ 이미 저장된 학년도, 파일에 적힌 학년도)
  const set = new Set([...Array.from({ length: 7 }, (_, i) => todayYear + 1 - i), ...storedYears.value])
  if (prep.value?.parsed.fileYear) set.add(prep.value.parsed.fileYear)
  return [...set].sort((a, b) => b - a)
})
const yearRowCount = computed(() => (yearCounts.value || {})[year.value] || 0)
const yearHistory = computed(() => history.value.filter(h => Number(h.year) === year.value))
const rollbackTarget = computed(() => yearHistory.value.find(h => !h.rolled_back_at))

const realChanges = computed(() => (cmp.value?.diff.changed || []).filter(c => c.fields.some(f => f.field !== 'seq_no')))
const orderOnly = computed(() => (cmp.value?.diff.changed.length || 0) - realChanges.value.length)
const nothingToDo = computed(() => {
  const d = cmp.value?.diff
  return !!d && !d.added.length && !d.changed.length && !d.removed.length
})
const bigDelete = computed(() => {
  const c = cmp.value
  return !!c && c.currentCount >= 4 && c.diff.removed.length * 2 >= c.currentCount
})
const canCommit = computed(() => !busy.value && !diffLoading.value && !!prep.value && !!cmp.value &&
  !prep.value.parsed.errors.length && prep.value.parsed.rows.length > 0 && !nothingToDo.value)

function say(text, isErr = false) { msg.value = text; msgErr.value = isErr }
function reset() { prep.value = null; cmp.value = null; fileName.value = '' }
const fmt = s => (s ? new Date(s).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '')

async function refresh() {
  yearCounts.value = await trackYearCounts(props.kind, props.term).catch(() => null)
  try { history.value = await trackUploadHistory(props.kind); historyError.value = '' } catch (e) { history.value = []; historyError.value = e.message }
}

async function recompare() {
  if (!prep.value || prep.value.parsed.errors.length) { cmp.value = null; return }
  diffLoading.value = true
  const forYear = year.value
  try {
    const r = await diffForYear(props.kind, prep.value.parsed, forYear, props.term)
    if (forYear === year.value) cmp.value = r
  } catch (e) {
    say(e.message, true)
    cmp.value = null
  } finally { diffLoading.value = false }
}

watch(year, () => { if (prep.value) recompare() })
watch(() => props.term, () => { reset(); say(''); refresh() })

function onTemplate() { downloadTrackTemplate(props.kind) }

async function onDownloadRows() {
  busy.value = true
  try {
    const n = await downloadTrackRows(props.kind, year.value, props.term)
    say(`${year.value}대입${termText.value} 기존 자료 ${n}건을 내려받았습니다. 이 파일을 고쳐서 다시 올리면 됩니다.`)
  } catch (e) { say(e.message, true) } finally { busy.value = false }
}

async function onFile(ev) {
  const f = ev.target.files && ev.target.files[0]
  ev.target.value = ''
  if (!f) return
  if (yearCounts.value === null) {
    say('서버 DB에 대입학년도 열이 아직 없어 올릴 수 없습니다. 이 학교 Supabase SQL Editor에서 ggom_scratch/track_xlsx_upload.sql 을 실행한 뒤 새로고침하세요.', true)
    return
  }
  busy.value = true
  say('')
  reset()
  try {
    const parsed = await readTrackFile(props.kind, f)
    fileName.value = f.name
    prep.value = { parsed }
    // 파일에 학년도가 있으면 그 학년도로 (없으면 오늘 날짜 기준 그대로)
    if (parsed.fileYear && parsed.fileYear !== year.value) year.value = parsed.fileYear // watch → recompare
    else await recompare()
  } catch (e) {
    say(e.message, true)
  } finally { busy.value = false }
}

async function onCommit() {
  const p = prep.value
  const c = cmp.value
  if (!p || !c) return
  const y = year.value
  const ok = window.confirm(`${TRACK_KINDS[props.kind].label} ${y}대입${termText.value} 모집요강을 이 파일로 바꿉니다.\n(다른 대입 연도${props.term ? '·다른 구분(수시/정시)' : ''} 자료는 그대로)\n\n추가 ${c.diff.added.length} · 변경 ${realChanges.value.length} · 삭제 ${c.diff.removed.length}\n\n반영할까요? (반영 후 '직전 상태로 되돌리기' 가능)`)
  if (!ok) return
  busy.value = true
  try {
    const r = await commitTrackUpload(props.kind, y, c.diff.rows, fileName.value)
    let text = `${y}대입${termText.value} 자료를 반영했습니다. 추가 ${r.inserted} · 변경 ${r.updated} · 삭제 ${r.deleted} (전체 ${r.rows}건)`
    if (y !== todayYear) text += `\n※ 화면(학생·교사)은 오늘 기준 ${todayYear}대입 자료를 씁니다${(yearCounts.value || {})[todayYear] ? '' : ' (없으면 가장 가까운 이전 대입 연도)'}.`
    if (r.univSync) text += `\n2단계 대학 목록: 새로 등록 ${r.univSync.count} · 갱신 ${r.univSync.updatedCount}`
    if (r.univSync?.percentWarnings?.length) text += `\n※ ${r.univSync.percentWarnings.length}건은 정보공시 인원 미설정으로 % 인원제한을 무제한 처리`
    if (r.univSync?.duplicateWarnings?.length) text += `\n※ 대학명·전형명이 같은 줄이 있어 2단계 목록에 한 번만 반영: ${r.univSync.duplicateWarnings.join(', ')} — 전형명을 구분되게 고쳐 다시 올려 주세요 (예: 학생부교과(추천형) / 학생부종합(추천형))`
    if (r.univSyncError) text += `\n※ 2단계 대학 목록 갱신 실패: ${r.univSyncError}`
    say(text, !!r.univSyncError)
    reset()
    emit('changed')
  } catch (e) {
    say('반영하지 못했습니다(아무것도 바뀌지 않음): ' + e.message, true)
  } finally {
    busy.value = false
    refresh()
  }
}

async function onRollback() {
  const h = rollbackTarget.value
  if (!h) return
  const y = year.value
  const what = h.previous_rows ? `직전 상태(${h.previous_rows}건)로` : `올리기 전 상태(자료 없음)로 — ${y}대입 자료가 모두 지워집니다`
  if (!window.confirm(`${y}대입: ${fmt(h.uploaded_at)}에 올린 '${h.file_name || '파일'}' ${what} 되돌릴까요?`)) return
  busy.value = true
  try {
    const r = await rollbackTrackUpload(props.kind, y)
    say(`${y}대입을 되돌렸습니다. ${r.restored_rows}건 (추가 ${r.inserted} · 변경 ${r.updated} · 삭제 ${r.deleted})`)
    reset()
    emit('changed')
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
    refresh()
  }
}

onMounted(refresh)
</script>
