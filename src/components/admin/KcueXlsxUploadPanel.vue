<template>
  <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
    <div>
      <p class="text-sm font-bold text-slate-900 dark:text-white m-0">📥 대교협 '수시진학관리' xlsx 업로드</p>
      <p class="text-[11px] text-slate-500 m-0 mt-0.5 leading-relaxed">
        대교협에서 내려받은 파일을 올리면 구글시트의 'YYYY수시' 탭 없이 Supabase에 바로 저장합니다.
        학년도별로 따로 보관되며(과거·미래 학년도 모두 가능), 올린 학년도는 구글시트 동기화가 덮어쓰지 않습니다.
      </p>
    </div>

    <!-- 등록된 수시 시트 -->
    <div v-if="sheets.length" class="text-[11px] space-y-1">
      <div v-for="s in sheets" :key="s.sheet_name" class="flex flex-wrap items-center gap-2 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-800">
        <span class="font-bold text-slate-800 dark:text-slate-100">{{ s.year }}학년도</span>
        <span class="text-slate-500">{{ s.rows }}행</span>
        <span class="px-1.5 py-0.5 rounded font-bold" :class="s.source === 'xlsx' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'">
          {{ s.source === 'xlsx' ? 'xlsx 업로드' : '구글시트 동기화' }}
        </span>
        <span v-if="s.as_of" class="text-slate-500">파일 기준 {{ fmt(s.as_of) }}</span>
        <button v-if="s.source === 'xlsx'" type="button" @click="rollback(s.year)" class="ml-auto text-slate-400 underline hover:text-rose-600">직전 업로드로 되돌리기</button>
      </div>
    </div>

    <!-- 1. 파일 선택 -->
    <div class="flex flex-wrap items-end gap-2">
      <label class="px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer hover:bg-slate-700">
        파일 선택
        <input type="file" accept=".xlsx,.xls" class="hidden" @change="onFile" :disabled="busy" />
      </label>
      <span v-if="file" class="text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-65">{{ file.name }}</span>
    </div>

    <div v-if="parsed" class="space-y-2 text-xs">
      <div class="grid grid-cols-2 gap-2">
        <label class="space-y-0.5">
          <span class="text-[11px] font-bold text-slate-500">대입 학년도</span>
          <input v-model="year" type="text" maxlength="4" class="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 dark:bg-slate-800 font-mono" />
        </label>
        <label class="space-y-0.5">
          <span class="text-[11px] font-bold text-slate-500">파일 기준 시각 (다운로드한 때)</span>
          <input v-model="asOf" type="datetime-local" class="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 dark:bg-slate-800" />
        </label>
      </div>
      <p class="text-[11px] text-slate-500 m-0 leading-relaxed">
        파일 기준 시각 이후에 학생·교사가 앱에서 입력한 합불은 이 파일이 덮어쓰지 않습니다.
        (시트에서 빈칸인 값도 기존 입력을 지우지 않습니다)
      </p>

      <div class="p-2 rounded-lg bg-slate-50 dark:bg-slate-800 space-y-1">
        <p class="m-0">시트 <b>{{ parsed.sheetName }}</b> · 열 {{ parsed.header.length }}개 · 지원 {{ parsed.dataRows }}건 (머리글 {{ parsed.report.headerRow }}행{{ parsed.report.twoRowHeader ? ' · 2줄 머리글을 1줄로 합침' : '' }})</p>
        <p v-for="(e, i) in parsed.errors" :key="'e' + i" class="m-0 text-rose-600 font-bold">⛔ {{ e }}</p>
        <p v-for="(w, i) in parsed.warnings" :key="'w' + i" class="m-0 text-amber-700">⚠ {{ w }}</p>
        <p v-if="!parsed.errors.length" class="m-0 text-emerald-700 font-bold">필수 열과 값 점검 통과</p>
        <details v-if="notableRenames.length || parsed.report.unknown.length" class="text-[11px]">
          <summary class="cursor-pointer font-bold text-slate-600">열 이름 자동 대응 결과 보기</summary>
          <p v-for="(r, i) in notableRenames" :key="'r' + i" class="m-0">· '{{ r.from }}' → <b>{{ r.to }}</b> ({{ r.how }})</p>
          <p v-if="parsed.report.unknown.length" class="m-0">· 표준 목록에 없는 새 열 {{ parsed.report.unknown.length }}개(그대로 보관): {{ parsed.report.unknown.slice(0, 10).join(', ') }}</p>
        </details>
      </div>

      <button type="button" @click="upload" :disabled="busy || parsed.errors.length || !yearOk || !asOf"
        class="px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold disabled:opacity-40">
        {{ busy ? progressText || '처리 중…' : '서버로 올려 미리보기' }}
      </button>
    </div>

    <!-- 2. 미리보기 -->
    <div v-if="preview" class="space-y-2 text-xs">
      <div class="p-2 rounded-lg border border-indigo-200 bg-indigo-50/60 dark:bg-indigo-950/30 space-y-1">
        <p class="m-0 font-bold text-indigo-900 dark:text-indigo-200">{{ preview.year }}학년도 미리보기 (아직 반영 전)</p>
        <p class="m-0">지원 {{ preview.rows_current }}건 → <b>{{ preview.rows_new }}건</b>
          (추가 {{ preview.rows_added }} · 삭제 {{ preview.rows_removed }})</p>
        <p class="m-0">합불: 신규 입력 <b>{{ preview.result_filled }}</b> · 값 변경 <b>{{ preview.result_changed }}</b>
          · 시트에서 비워짐(기존 값 유지) <b>{{ preview.result_cleared_ignored }}</b></p>
        <p v-if="preview.current_source === 'gas'" class="m-0 text-amber-700">현재 데이터는 구글시트 동기화본입니다. 확정하면 이 학년도는 xlsx 기준으로 전환됩니다.</p>
        <p v-if="preview.missing_required.length" class="m-0 text-rose-600 font-bold">필수 열 없음: {{ preview.missing_required.join(', ') }}</p>
        <p v-if="preview.columns_missing_vs_current.length" class="m-0 text-rose-600">
          현재 시트에 있고 이 파일에 없는 열 {{ preview.columns_missing_vs_current.length }}개: {{ preview.columns_missing_vs_current.slice(0, 12).join(', ') }}
        </p>
        <p v-else-if="preview.has_current" class="m-0 text-emerald-700">현재 시트의 열이 모두 들어 있습니다.</p>
        <p v-if="preview.columns_added_vs_current.length" class="m-0 text-slate-500">새로 생긴 열: {{ preview.columns_added_vs_current.slice(0, 12).join(', ') }}</p>
      </div>

      <details v-if="preview.samples.length" class="text-[11px]">
        <summary class="cursor-pointer font-bold text-slate-600">합불이 바뀌는 지원 (최대 40건)</summary>
        <div class="mt-1 space-y-1 max-h-56 overflow-auto">
          <div v-for="(s, i) in preview.samples" :key="i" class="px-2 py-1 rounded bg-slate-50 dark:bg-slate-800">
            <b>{{ s['반'] }}-{{ s['번호'] }} {{ s['이름'] }}</b> · {{ s['대학'] }} {{ s['모집단위'] }}<br />
            <span class="text-slate-500">{{ show(s['이전']) || '(빈칸)' }}</span> → <span class="font-bold">{{ show(s['이후']) || '(빈칸)' }}</span>
          </div>
        </div>
      </details>

      <!-- 학생·교사가 앱에서 입력한 값과 파일 값이 다른 건 -->
      <div v-if="conflicts === null" class="text-[11px] text-amber-700">
        충돌 확인 기능(12단계 SQL)이 서버에 없어 건별 제외를 쓸 수 없습니다.
      </div>
      <div v-else-if="conflicts.length" class="p-2 rounded-lg border border-amber-300 bg-amber-50/70 dark:bg-amber-950/20 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2">
          <p class="m-0 font-bold text-amber-900 dark:text-amber-200">⚠ 앱에서 입력한 값과 다른 건 {{ conflicts.length }}건</p>
          <span class="text-[11px] text-amber-800">체크한 건은 파일 값을 반영하지 않고 기존 값을 유지합니다.</span>
          <button type="button" class="ml-auto text-[11px] underline text-amber-800" @click="excluded = conflicts.map(c => c.app_key)">모두 기존 값 유지</button>
          <button type="button" class="text-[11px] underline text-amber-800" @click="excluded = []">모두 파일 값 반영</button>
        </div>
        <div class="max-h-72 overflow-auto space-y-1">
          <label v-for="c in conflicts" :key="c.app_key"
            class="flex items-start gap-2 px-2 py-1.5 rounded bg-white dark:bg-slate-800 border cursor-pointer"
            :class="excluded.includes(c.app_key) ? 'border-slate-300' : 'border-amber-200'">
            <input type="checkbox" class="mt-0.5" :value="c.app_key" v-model="excluded" />
            <span class="min-w-0 text-[11px]">
              <b>{{ c['반'] }}-{{ c['번호'] }} {{ c['이름'] }}</b> · {{ c['대학'] }} {{ c['모집단위'] }}
              <span v-for="f in c.fields" :key="f.field" class="block">
                {{ f.label }}:
                <span class="text-indigo-700">앱 {{ f.mine }}</span>
                <span class="text-slate-400">({{ f.by || '입력' }} {{ fmt(f.at) }})</span>
                → <span class="font-bold text-rose-700">파일 {{ f.sheet }}</span>
              </span>
            </span>
          </label>
        </div>
        <p class="m-0 text-[11px] text-amber-800">
          기존 값 유지 {{ excluded.length }}건 · 파일 값 반영 {{ conflicts.length - excluded.length }}건
        </p>
      </div>
      <p v-else-if="conflicts" class="m-0 text-[11px] text-emerald-700">앱에서 입력한 값과 충돌하는 건이 없습니다.</p>

      <div class="flex gap-2">
        <button type="button" @click="commit" :disabled="busy || preview.missing_required.length"
          class="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold disabled:opacity-40">{{ busy ? '반영 중…' : '확정하고 반영' }}</button>
        <button type="button" @click="cancel" :disabled="busy" class="px-3 py-2 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold">취소</button>
      </div>
    </div>

    <p v-if="msg" class="text-xs m-0" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import {
  parseSusiXlsx, guessFromFileName, listSheets, uploadAndPreview,
  commitUpload, cancelUpload, rollbackUpload, rebuildNow
} from '../../api/kcueSheetUploadApi'

const sheets = ref([])
const file = ref(null)
const parsed = ref(null)
const year = ref('')
const asOf = ref('')
const preview = ref(null)
const conflicts = ref([])   // null = 서버에 12단계 SQL 없음
const excluded = ref([])    // 파일 값을 반영하지 않고 기존 값을 유지할 app_key
const batchId = ref('')
const busy = ref(false)
const progressText = ref('')
const msg = ref('')
const msgErr = ref(false)

const yearOk = computed(() => /^\d{4}$/.test(year.value))
// 열 이름이 바뀌어 자동으로 짝지은 것 (단순히 2줄 머리글을 합친 것은 제외)
const notableRenames = computed(() => (parsed.value?.report.renamed || []).filter(r => r.how !== '두 줄 합침'))

function say(t, err = false) { msg.value = t; msgErr.value = err }
function fmt(at) {
  const d = new Date(at)
  return isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
function show(v) {
  if (!v) return ''
  return [v['1단계'] && `1단계 ${v['1단계']}`, v['최종'] && `최종 ${v['최종']}`, v['사유'], v['후보'], v['번호'] && `${v['번호']}번`, v['등록'] && `등록 ${v['등록']}`]
    .filter(Boolean).join(' · ')
}

async function refresh() {
  try { sheets.value = (await listSheets()) || [] } catch (e) { sheets.value = [] }
}
onMounted(refresh)

async function onFile(ev) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  await discardBatch()
  say('')
  parsed.value = null
  file.value = f
  try {
    busy.value = true
    parsed.value = await parseSusiXlsx(f)
    const g = guessFromFileName(f.name)
    year.value = g.year
    asOf.value = g.asOf
    if (!g.year) say('파일명에서 날짜를 찾지 못했습니다. 학년도와 기준 시각을 직접 입력하세요.', true)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function upload() {
  say('')
  busy.value = true
  try {
    const r = await uploadAndPreview({
      year: year.value, header: parsed.value.header, rows: parsed.value.rows,
      fileName: file.value.name, asOf: asOf.value
    }, (n, t) => { progressText.value = `올리는 중… ${n}/${t}` })
    batchId.value = r.batchId
    preview.value = r.preview
    conflicts.value = r.conflicts
    excluded.value = []
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
    progressText.value = ''
  }
}

async function commit() {
  busy.value = true
  say('')
  try {
    const r = await commitUpload(batchId.value, excluded.value)
    try { await rebuildNow() } catch (e) { /* 1분 안에 자동 재계산됨 */ }
    say(`${r.year}학년도 ${r.rows}행을 반영했습니다.${r.excluded ? ` 앱 입력값 유지 ${r.excluded}건.` : ''} 통계에는 1분 안에 나타납니다.`)
    batchId.value = ''
    preview.value = null
    conflicts.value = []
    excluded.value = []
    parsed.value = null
    file.value = null
    await refresh()
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function discardBatch() {
  if (batchId.value) { try { await cancelUpload(batchId.value) } catch (e) { /* ignore */ } }
  batchId.value = ''
  preview.value = null
  conflicts.value = []
  excluded.value = []
}
async function cancel() {
  await discardBatch()
  say('취소했습니다. 아무것도 바뀌지 않았습니다.')
}

async function rollback(y) {
  if (!window.confirm(`${y}학년도 수시 시트를 직전 업로드 상태로 되돌릴까요?\n(이미 기록된 합불 입력 이력은 유지됩니다)`)) return
  try {
    await rollbackUpload(y)
    say(`${y}학년도를 직전 업로드로 되돌렸습니다.`)
    await refresh()
  } catch (e) {
    say(e.message, true)
  }
}
</script>
