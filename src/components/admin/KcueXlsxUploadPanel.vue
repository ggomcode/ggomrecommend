<template>
  <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
    <div>
      <p class="text-sm font-bold text-slate-900 dark:text-white m-0">📥 대교협 '수시진학관리' xlsx 업로드</p>
      <!-- 설명 숨김 (화면 단순화)
      <p class="text-11 text-slate-500 m-0 mt-0.5 leading-relaxed">
        대교협에서 내려받은 파일을 올리면 구글시트의 'YYYY수시' 탭 없이 Supabase에 바로 저장합니다.
        대입 연도별로 따로 보관되며(과거·미래 대입 연도 모두 가능), 올린 대입 연도는 구글시트 동기화가 덮어쓰지 않습니다.
      </p>
      -->
    </div>

    <!-- 학년도 고르기 + 그 학년도 자료 + 파일 선택 -->
    <div class="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <label class="font-bold text-slate-600">대입 연도
          <select v-model="year" :disabled="busy || !!preview" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:bg-slate-800 font-bold">
            <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}대입{{ sheetOf(y) ? '' : ' (없음)' }}</option>
          </select>
        </label>
        <template v-if="cur">
          <span class="text-slate-500">{{ cur.rows }}행</span>
          <!-- 설명 숨김 (화면 단순화)
          <span class="px-1.5 py-0.5 rounded font-bold" :class="cur.source === 'xlsx' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'">
            {{ cur.source === 'xlsx' ? 'xlsx 업로드' : '구글시트 동기화' }}
          </span>
          -->
          <span v-if="cur.as_of" class="text-slate-500">파일 기준 {{ fmt(cur.as_of) }}</span>
        </template>
        <span v-else class="text-slate-400">아직 없음</span>
        <span class="ml-auto flex flex-wrap items-center gap-1">
          <label class="px-2 py-1 rounded bg-slate-900 text-white font-bold cursor-pointer hover:bg-slate-700" :class="busy || preview ? 'opacity-40 pointer-events-none' : ''">
            파일 선택
            <input type="file" accept=".xlsx,.xls" class="hidden" @change="onFile" :disabled="busy || !!preview" />
          </label>
          <button v-if="cur?.source === 'xlsx'" type="button" :disabled="busy" @click="rollback(year)" class="px-2 py-1 font-bold text-slate-400 underline hover:text-rose-600">직전 업로드로 되돌리기</button>
        </span>
      </div>
      <p v-if="file" class="m-0 mt-1 text-11 text-slate-600 dark:text-slate-300 truncate">선택한 파일: {{ file.name }}</p>
    </div>

    <!-- 업로드 뒤 지원 건과 떨어진 앱 입력 점검 (가장 최근 학년도) -->
    <KcueOrphanPanel ref="orphanPanel" :year="orphanYear" />

    <div v-if="parsed" class="space-y-2 text-xs">
      <p v-if="yearNote" class="m-0 text-11 font-bold text-indigo-700">{{ yearNote }}</p>
      <div class="grid grid-cols-2 gap-2">
        <div class="space-y-0.5">
          <span class="text-11 font-bold text-slate-500">대입 연도</span>
          <p class="m-0 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold">{{ year }}대입 <span class="font-normal text-slate-500">(위 드롭다운에서 바꿈)</span></p>
        </div>
        <label class="space-y-0.5">
          <span class="text-11 font-bold text-slate-500">파일 기준 시각 (다운로드한 때)</span>
          <input v-model="asOf" type="datetime-local" step="1" @input="asOfFromFile = false"
            class="w-full px-2 py-1.5 rounded-lg border dark:bg-slate-800"
            :class="asOf ? 'border-slate-300 dark:border-slate-700' : 'border-rose-400 bg-rose-50'" />
          <span v-if="asOf && asOfFromFile" class="block text-10 font-bold text-emerald-700">✓ 파일에 기록된 생성 시각 (대교협에서 내려받은 때)</span>
          <span v-else-if="asOf" class="block text-10 font-bold text-amber-700">직접 입력한 시각 — 실제로 내려받은 시각이 맞는지 확인하세요</span>
          <span v-else class="block text-10 font-bold text-rose-600">파일에 생성 시각이 없습니다. 대교협에서 내려받은 정확한 시각을 입력하세요.</span>
        </label>
      </div>
      <p class="text-11 text-slate-500 m-0 leading-relaxed">
        파일 기준 시각 이후에 학생·교사가 앱에서 입력한 합불은 이 파일이 덮어쓰지 않습니다.
        (시트에서 빈칸인 값도 기존 입력을 지우지 않습니다)
      </p>

      <div class="p-2 rounded-lg bg-slate-50 dark:bg-slate-800 space-y-1">
        <p class="m-0">시트 <b>{{ parsed.sheetName }}</b> · 열 {{ parsed.header.length }}개 · 지원 {{ parsed.dataRows }}건 (머리글 {{ parsed.report.headerRow }}행{{ parsed.report.twoRowHeader ? ' · 2줄 머리글을 1줄로 합침' : '' }})</p>
        <p v-for="(e, i) in parsed.errors" :key="'e' + i" class="m-0 text-rose-600 font-bold">⛔ {{ e }}</p>
        <p v-for="(w, i) in parsed.warnings" :key="'w' + i" class="m-0 text-amber-700">⚠ {{ w }}</p>
        <p v-if="!parsed.errors.length" class="m-0 text-emerald-700 font-bold">필수 열과 값 점검 통과</p>
        <details v-if="notableRenames.length || parsed.report.unknown.length" class="text-11">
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
        <p class="m-0 font-bold text-indigo-900 dark:text-indigo-200">{{ preview.year }}대입 미리보기 (아직 반영 전)</p>
        <p class="m-0">지원 {{ preview.rows_current }}건 → <b>{{ preview.rows_new }}건</b>
          (추가 {{ preview.rows_added }} · 삭제 {{ preview.rows_removed }})</p>
        <p class="m-0">합불: 신규 입력 <b>{{ preview.result_filled }}</b> · 값 변경 <b>{{ preview.result_changed }}</b>
          · 시트에서 비워짐(기존 값 유지) <b>{{ preview.result_cleared_ignored }}</b></p>
        <p v-if="preview.current_source === 'gas'" class="m-0 text-amber-700">현재 데이터는 구글시트 동기화본입니다. 확정하면 이 대입 연도는 xlsx 기준으로 전환됩니다.</p>
        <p v-if="preview.missing_required.length" class="m-0 text-rose-600 font-bold">필수 열 없음: {{ preview.missing_required.join(', ') }}</p>
        <p v-if="preview.columns_missing_vs_current.length" class="m-0 text-rose-600">
          현재 시트에 있고 이 파일에 없는 열 {{ preview.columns_missing_vs_current.length }}개: {{ preview.columns_missing_vs_current.slice(0, 12).join(', ') }}
        </p>
        <p v-else-if="preview.has_current" class="m-0 text-emerald-700">현재 시트의 열이 모두 들어 있습니다.</p>
        <p v-if="preview.columns_added_vs_current.length" class="m-0 text-slate-500">새로 생긴 열: {{ preview.columns_added_vs_current.slice(0, 12).join(', ') }}</p>
      </div>

      <details v-if="preview.samples.length" class="text-11">
        <summary class="cursor-pointer font-bold text-slate-600">합불이 바뀌는 지원 (최대 40건)</summary>
        <div class="mt-1 space-y-1 max-h-56 overflow-auto">
          <div v-for="(s, i) in preview.samples" :key="i" class="px-2 py-1 rounded bg-slate-50 dark:bg-slate-800">
            <b>{{ s['반'] }}-{{ s['번호'] }} {{ s['이름'] }}</b> · {{ s['대학'] }} {{ s['모집단위'] }}<br />
            <span class="text-slate-500">{{ show(s['이전']) || '(빈칸)' }}</span> → <span class="font-bold">{{ show(s['이후']) || '(빈칸)' }}</span>
          </div>
        </div>
      </details>

      <!-- 학생·교사가 앱에서 입력한 값과 파일 값이 다른 건 -->
      <div v-if="conflicts === null" class="text-11 text-amber-700">
        충돌 확인 기능이 서버에 없어 건별 제외를 쓸 수 없습니다.
      </div>
      <div v-else-if="conflicts.length" class="p-2 rounded-lg border border-amber-300 bg-amber-50/70 dark:bg-amber-950/20 space-y-1.5">
        <div class="flex-wrap items-center gap-2 flex">
          <p class="m-0 font-bold text-amber-900 dark:text-amber-200">⚠ 확정하면 앱 입력값이 파일 값으로 바뀌는 건 {{ conflicts.length }}건</p>
          <span class="text-11 text-amber-800"><b>체크한 건은 대교협(파일) 값으로 바꿉니다.</b> 체크를 풀면 앱에 입력된 값을 그대로 둡니다.</span>
          <button type="button" class="ml-auto text-11 underline text-amber-800" @click="applied = conflicts.map(c => c.app_key)">모두 대교협 값 반영</button>
          <button type="button" class="text-11 underline text-amber-800" @click="applied = []">모두 앱 값 유지</button>
        </div>
        <div class="max-h-72 overflow-auto space-y-1">
          <label v-for="c in conflicts" :key="c.app_key"
            class="flex items-start gap-2 px-2 py-1.5 rounded bg-white dark:bg-slate-800 border cursor-pointer"
            :class="applied.includes(c.app_key) ? 'border-rose-300 bg-rose-50/40' : 'border-slate-300'">
            <input type="checkbox" class="mt-0.5" :value="c.app_key" v-model="applied" title="체크 = 대교협 값으로 바꿈" />
            <span class="min-w-0 text-11">
              <b>{{ c['반'] }}-{{ c['번호'] }} {{ c['이름'] }}</b> · {{ c['대학'] }} {{ c['모집단위'] }}
              <span v-for="f in c.fields" :key="f.field" class="block">
                {{ f.label }}:
                <span class="text-indigo-700">앱 {{ f.mine || '(빈칸)' }}</span>
                <span class="text-slate-400">({{ f.by || '입력' }} {{ fmt(f.at) }})</span>
                → <span class="font-bold text-rose-700">파일 {{ f.sheet }}</span>
                <span v-if="f.merged" class="font-bold text-emerald-700"> ⇒ 저장 {{ f.merged }}</span>
              </span>
            </span>
          </label>
        </div>
        <p class="m-0 text-11 text-amber-800">
          대교협 값 반영 <b>{{ applied.length }}</b>건 · 앱 값 유지 <b>{{ conflicts.length - applied.length }}</b>건
        </p>
      </div>
      <p v-else-if="conflicts" class="m-0 text-11 text-emerald-700">파일 값으로 바뀌는 앱 입력이 없습니다.</p>

      <!-- 후보 번호 이력 합치기 (덮지 않고 큰 수부터 이어 저장) -->
      <details v-if="rankMerges && rankMerges.length" class="p-2 rounded-lg border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20 text-11">
        <summary class="cursor-pointer font-bold text-emerald-900 dark:text-emerald-200">
          후보 번호 이력 합치기 {{ rankMerges.length }}건 <span class="font-normal text-emerald-800">(덮지 않고 큰 수부터 이어 저장)</span>
        </summary>
        <p class="m-0 mt-1 text-emerald-800">앱 값과 파일 값이 다르면 두 번호를 모두 남깁니다. 위 목록에서 체크를 푼 건('앱 값 유지')은 합치지 않습니다.</p>
        <div class="mt-1 max-h-56 overflow-auto space-y-1">
          <div v-for="m in rankMerges" :key="m.app_key" class="px-2 py-1 rounded bg-white dark:bg-slate-800 border border-emerald-100"
            :class="excluded.includes(m.app_key) ? 'opacity-40 line-through' : ''">
            <b>{{ m['반'] }}-{{ m['번호'] }} {{ m['이름'] }}</b> · {{ m['대학'] }} {{ m['모집단위'] }}<br />
            <span class="text-slate-600">지금 {{ m.cur }} · 파일 {{ m.file }}</span> → <span class="font-bold text-emerald-700">{{ m.merged }}</span>
          </div>
        </div>
      </details>

      <!-- 앱 값이 그대로 남는 건 (파일이 바꾸지 못함 → 대입 통계(학급별) '*' 유지) -->
      <details v-if="kept && kept.length" class="p-2 rounded-lg border border-indigo-200 bg-indigo-50/50 dark:bg-indigo-950/20 text-11">
        <summary class="cursor-pointer font-bold text-indigo-900 dark:text-indigo-200">
          앱 입력값이 그대로 남는 건 {{ kept.length }}건 <span class="font-normal text-indigo-800">(파일과 달라 대입 통계에 * 가 남음)</span>
        </summary>
        <p class="m-0 mt-1 text-indigo-800">파일 기준 시각 이후에 입력했거나, 파일에서 그 칸이 바뀌지 않았거나 빈칸이라 파일이 앱 값을 바꾸지 않습니다. 담임이 대교협에 반영하면 다음 업로드에서 * 가 사라집니다.</p>
        <div class="mt-1 max-h-56 overflow-auto space-y-1">
          <div v-for="k in kept" :key="k.app_key" class="px-2 py-1 rounded bg-white dark:bg-slate-800 border border-indigo-100">
            <b>{{ k['반'] }}-{{ k['번호'] }} {{ k['이름'] }}</b> · {{ k['대학'] }} {{ k['모집단위'] }}<br />
            <span class="text-indigo-700">앱 {{ k.mine || '발표 전' }}</span>
            <span class="text-slate-400">({{ k.by || '입력' }} {{ fmt(k.at) }})</span>
            · <span class="text-slate-600">파일 {{ k.sheet || '(빈칸)' }}</span>
          </div>
        </div>
      </details>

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
  parseSusiXlsx, guessFromFileName, toLocalInput, listSheets, uploadAndPreview,
  commitUpload, cancelUpload, rollbackUpload, rebuildNow
} from '../../api/kcueSheetUploadApi'
import KcueOrphanPanel from './KcueOrphanPanel.vue'
import { getCurrentAcademicYear } from '../../utils/academicYear.js'

const curYear = String(getCurrentAcademicYear())
const sheets = ref([])
const file = ref(null)
const parsed = ref(null)
const year = ref(curYear)   // 드롭다운에서 고른 대입 연도 = 올릴 대입 연도
const yearNote = ref('')
const asOf = ref('')
const asOfFromFile = ref(false)   // 파일 안의 생성 시각을 그대로 쓰는 중인지
const preview = ref(null)
const conflicts = ref([])   // null = 서버 함수 없음
const kept = ref([])        // 앱 값이 그대로 남는 건 (null = 서버 함수 없음)
const rankMerges = ref([])  // 후보 번호 이력 합치기 (null = 서버 함수 없음)
const applied = ref([])     // 체크 = 대교협(파일) 값으로 바꿀 app_key (기본: 모두 체크)
// 서버에는 '앱 값 유지'(체크 안 한 것) 목록을 보냄
const excluded = computed(() => (conflicts.value || []).map(c => c.app_key).filter(k => !applied.value.includes(k)))
const batchId = ref('')
const busy = ref(false)
const progressText = ref('')
const msg = ref('')
const msgErr = ref(false)

const yearOk = computed(() => /^\d{4}$/.test(year.value))
// 학년도 고르기: 내년도 ~ 5년 전 (+ 이미 있는 학년도, 파일 이름의 학년도)
const yearOptions = computed(() => {
  const set = new Set(Array.from({ length: 7 }, (_, i) => String(Number(curYear) + 1 - i)))
  sheets.value.forEach(s => set.add(String(s.year)))
  if (yearOk.value) set.add(String(year.value))
  return [...set].sort((a, b) => Number(b) - Number(a))
})
const sheetOf = (y) => sheets.value.find(s => String(s.year) === String(y)) || null
const cur = computed(() => sheetOf(year.value))
// 연결 끊긴 앱 입력 점검: xlsx 로 올린 학년도 중 가장 최근
const orphanPanel = ref(null)
const orphanYear = computed(() => sheets.value.filter(s => s.source === 'xlsx').map(s => String(s.year)).sort().pop() || '')
const recheckOrphans = () => orphanPanel.value?.reload?.()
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
    // 파일 이름에 학년도가 있으면 드롭다운을 그 학년도로 맞춤
    yearNote.value = ''
    if (g.year && String(g.year) !== String(year.value)) {
      yearNote.value = `파일 이름의 대입 연도에 맞춰 ${g.year}대입으로 바꿨습니다. 다르면 위 드롭다운에서 고르세요.`
      year.value = String(g.year)
    } else if (!g.year) {
      yearNote.value = `파일 이름에 대입 연도가 없어 드롭다운에서 고른 ${year.value}대입으로 올립니다. 맞는지 확인하세요.`
    }
    // 기준 시각 = 파일 안의 생성 시각. 없으면 비워 두고 직접 입력하게 함 (파일명 날짜로 임의 시각을 채우지 않음)
    asOf.value = toLocalInput(parsed.value.createdAt)
    asOfFromFile.value = !!asOf.value
    if (!asOf.value) say('파일 기준 시각(내려받은 시각)을 직접 입력하세요.', true)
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
    kept.value = r.kept
    rankMerges.value = r.rankMerges
    applied.value = (r.conflicts || []).map(c => c.app_key)   // 기본: 모두 대교협 값 반영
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
    say(`${r.year}대입 ${r.rows}행을 반영했습니다.${r.excluded ? ` 앱 입력값 유지 ${r.excluded}건.` : ''}${r.rank_merged ? ` 후보 번호 이력 합침 ${r.rank_merged}건.` : ''} 통계에는 1분 안에 나타납니다.`)
    batchId.value = ''
    preview.value = null
    conflicts.value = []
    kept.value = []
    rankMerges.value = []
    applied.value = []
    parsed.value = null
    file.value = null
    await refresh()
    recheckOrphans()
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
  kept.value = []
  rankMerges.value = []
  applied.value = []
}
async function cancel() {
  await discardBatch()
  say('취소했습니다. 아무것도 바뀌지 않았습니다.')
}

async function rollback(y) {
  if (!window.confirm(`${y}대입 수시 시트를 직전 업로드 상태로 되돌릴까요?\n\n· 마지막 업로드로 바뀐 합불 값도 함께 취소되어, 그 업로드 전 값(학생·교사 입력 포함)으로 돌아갑니다.\n· 학생·교사가 앱에서 입력한 기록은 지워지지 않습니다.`)) return
  try {
    const r = await rollbackUpload(y)
    try { await rebuildNow() } catch (e) { /* 1분 안에 자동 재계산됨 */ }
    say(`${y}대입을 직전 업로드로 되돌렸습니다.${r?.voided_entries != null ? ` 취소한 합불 기록 ${r.voided_entries}건.` : ''} 통계에는 1분 안에 나타납니다.`)
    await refresh()
    recheckOrphans()
  } catch (e) {
    say(e.message, true)
  }
}
</script>
