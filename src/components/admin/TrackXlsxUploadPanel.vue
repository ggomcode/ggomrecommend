<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
        <span>📤</span><span>xlsx 업로드 (Supabase에 바로 저장)</span>
      </span>
      <span class="text-[10px] text-slate-400">현재 DB {{ currentCount == null ? '…' : `${currentCount}건` }}</span>
      <div class="flex flex-wrap gap-1.5 ml-auto">
        <button type="button" @click="onTemplate" :class="btnSub">빈 양식 받기</button>
        <button type="button" @click="onDownloadCurrent" :disabled="busy" :class="btnSub">현재 DB 내려받기</button>
        <label :class="[btnMain, busy ? 'opacity-50 pointer-events-none' : '']">
          파일 선택
          <input type="file" accept=".xlsx,.xls,.csv" class="hidden" @change="onFile" />
        </label>
      </div>
    </div>
    <p class="text-[10px] text-slate-500 m-0 leading-relaxed">
      양식의 열 이름(머리글)으로 읽습니다. 올린 파일 내용으로 전체가 바뀌며, 파일에 없는 전형은 지워집니다.
      반영 전에 미리보기로 확인하고, 반영 후에도 <b>직전 상태로 되돌리기</b>가 됩니다.
    </p>

    <!-- 메시지 -->
    <div v-if="msg" :class="['text-[11px] rounded-lg px-3 py-2 whitespace-pre-line', msgErr ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200']">{{ msg }}</div>

    <!-- 미리보기 -->
    <div v-if="prep" class="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2 text-[11px]">
      <div class="font-bold text-slate-800 dark:text-slate-100">
        {{ fileName }} · 시트 '{{ prep.parsed.sheetName }}' · 머리글 {{ prep.parsed.headerRow }}행 · 전형 {{ prep.parsed.rows.length }}건
      </div>

      <div v-if="prep.parsed.errors.length" class="text-rose-700 space-y-0.5">
        <div class="font-bold">고칠 곳 {{ prep.parsed.errors.length }}건 — 고친 뒤 다시 올리세요</div>
        <div v-for="(e, i) in prep.parsed.errors.slice(0, 20)" :key="'e' + i">· {{ e }}</div>
        <div v-if="prep.parsed.errors.length > 20">… 외 {{ prep.parsed.errors.length - 20 }}건</div>
      </div>
      <div v-if="prep.parsed.missingOptional.length" class="text-amber-700">
        파일에 없는 열: {{ prep.parsed.missingOptional.join(', ') }} → 이 칸은 모두 빈칸으로 저장됩니다
      </div>
      <div v-if="prep.parsed.warnings.length" class="text-amber-700">
        <div v-for="(w, i) in prep.parsed.warnings.slice(0, 5)" :key="'w' + i">· {{ w }}</div>
        <div v-if="prep.parsed.warnings.length > 5">… 외 {{ prep.parsed.warnings.length - 5 }}건</div>
      </div>

      <template v-if="!prep.parsed.errors.length">
        <div class="flex flex-wrap gap-x-4 gap-y-1 text-slate-700 dark:text-slate-300">
          <span>현재 {{ prep.currentCount }}건 → {{ prep.parsed.rows.length }}건</span>
          <span class="text-emerald-700">추가 {{ prep.diff.added.length }}</span>
          <span class="text-indigo-700">변경 {{ realChanges.length }}</span>
          <span v-if="orderOnly" class="text-slate-500">순번만 바뀜 {{ orderOnly }}</span>
          <span class="text-rose-700">삭제 {{ prep.diff.removed.length }}</span>
          <span class="text-slate-500">그대로 {{ prep.diff.unchanged }}</span>
        </div>
        <div v-if="bigDelete" class="text-rose-700 font-bold">
          ⚠ 기존 전형의 절반 이상({{ prep.diff.removed.length }}건)이 지워집니다. 맞는 파일인지 확인하세요.
        </div>
        <div v-if="nothingToDo" class="text-slate-500">DB와 내용이 같습니다. 반영할 것이 없습니다.</div>

        <details v-if="prep.diff.added.length" class="text-slate-600 dark:text-slate-400">
          <summary class="cursor-pointer text-emerald-700">추가 {{ prep.diff.added.length }}건 보기</summary>
          <div v-for="(r, i) in prep.diff.added.slice(0, 100)" :key="'a' + i">+ {{ describeRow(kind, r) }}</div>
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
        <details v-if="prep.diff.removed.length" class="text-slate-600 dark:text-slate-400">
          <summary class="cursor-pointer text-rose-700">삭제 {{ prep.diff.removed.length }}건 보기</summary>
          <div v-for="(r, i) in prep.diff.removed.slice(0, 100)" :key="'r' + i">− {{ describeRow(kind, r) }}</div>
        </details>
      </template>

      <div class="flex gap-2 justify-end pt-1">
        <button type="button" @click="reset" :class="btnSub">취소</button>
        <button type="button" @click="onCommit" :disabled="busy || !!prep.parsed.errors.length || nothingToDo || !prep.parsed.rows.length" :class="[btnMain, 'disabled:opacity-50']">
          {{ busy ? '반영 중…' : '확정하고 반영' }}
        </button>
      </div>
    </div>

    <!-- 최근 업로드 / 되돌리기 -->
    <div v-if="history.length" class="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
      <span>마지막 업로드: {{ fmt(history[0].uploaded_at) }} · {{ history[0].file_name || '파일명 없음' }} · {{ history[0].row_count }}건
        <b v-if="history[0].rolled_back_at" class="text-amber-600">(되돌림)</b></span>
      <button v-if="canRollback" type="button" @click="onRollback" :disabled="busy" :class="[btnSub, 'text-[10px] py-1']">직전 상태로 되돌리기</button>
    </div>
    <div v-else-if="historyError" class="text-[10px] text-amber-600">{{ historyError }}</div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { describeRow, columnLabel, TRACK_KINDS } from '../../utils/trackXlsx'
import {
  prepareTrackUpload, commitTrackUpload, rollbackTrackUpload, trackUploadHistory,
  downloadTrackTemplate, downloadCurrentTracks, fetchCurrentTracks
} from '../../api/trackUploadApi'

const props = defineProps({ kind: { type: String, required: true } })
const emit = defineEmits(['changed'])

const btnSub = 'text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap'
const btnMain = 'text-xs font-bold px-3.5 py-1.5 rounded-lg border-none bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer whitespace-nowrap'

const busy = ref(false)
const msg = ref('')
const msgErr = ref(false)
const prep = ref(null)
const fileName = ref('')
const history = ref([])
const historyError = ref('')
const currentCount = ref(null)

const realChanges = computed(() => (prep.value?.diff.changed || []).filter(c => c.fields.some(f => f.field !== 'seq_no')))
const orderOnly = computed(() => (prep.value?.diff.changed.length || 0) - realChanges.value.length)
const nothingToDo = computed(() => {
  const d = prep.value?.diff
  return !!d && !d.added.length && !d.changed.length && !d.removed.length
})
const bigDelete = computed(() => {
  const p = prep.value
  return !!p && p.currentCount >= 4 && p.diff.removed.length * 2 >= p.currentCount
})
const canRollback = computed(() => history.value.some(h => !h.rolled_back_at && h.previous_rows > 0))

function say(text, isErr = false) { msg.value = text; msgErr.value = isErr }
function reset() { prep.value = null; fileName.value = '' }
const fmt = s => (s ? new Date(s).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '')

async function refresh() {
  try { currentCount.value = (await fetchCurrentTracks(props.kind)).length } catch (e) { currentCount.value = null }
  try { history.value = await trackUploadHistory(props.kind); historyError.value = '' } catch (e) { history.value = []; historyError.value = e.message }
}

function onTemplate() { downloadTrackTemplate(props.kind) }

async function onDownloadCurrent() {
  busy.value = true
  try {
    const n = await downloadCurrentTracks(props.kind)
    say(`현재 DB ${n}건을 양식 파일로 내려받았습니다. 이 파일을 고쳐서 다시 올리면 됩니다.`)
  } catch (e) { say(e.message, true) } finally { busy.value = false }
}

async function onFile(ev) {
  const f = ev.target.files && ev.target.files[0]
  ev.target.value = ''
  if (!f) return
  busy.value = true
  say('')
  reset()
  try {
    prep.value = await prepareTrackUpload(props.kind, f)
    fileName.value = f.name
  } catch (e) {
    say(e.message, true)
  } finally { busy.value = false }
}

async function onCommit() {
  const p = prep.value
  if (!p) return
  const d = p.diff
  const ok = window.confirm(`${TRACK_KINDS[props.kind].label} 모집요강을 이 파일로 바꿉니다.\n\n추가 ${d.added.length} · 변경 ${realChanges.value.length} · 삭제 ${d.removed.length}\n\n반영할까요? (반영 후 '직전 상태로 되돌리기' 가능)`)
  if (!ok) return
  busy.value = true
  try {
    const r = await commitTrackUpload(props.kind, d.rows, fileName.value)
    let text = `반영했습니다. 추가 ${r.inserted} · 변경 ${r.updated} · 삭제 ${r.deleted} (전체 ${r.rows}건)`
    if (r.univSync) text += `\n2단계 대학 목록: 새로 등록 ${r.univSync.count} · 갱신 ${r.univSync.updatedCount}`
    if (r.univSync?.percentWarnings?.length) text += `\n※ ${r.univSync.percentWarnings.length}건은 정보공시 인원 미설정으로 % 인원제한을 무제한 처리`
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
  const h = history.value.find(x => !x.rolled_back_at)
  if (!h) return
  if (!window.confirm(`${fmt(h.uploaded_at)}에 올린 '${h.file_name || '파일'}' 직전 상태(${h.previous_rows}건)로 되돌릴까요?`)) return
  busy.value = true
  try {
    const r = await rollbackTrackUpload(props.kind)
    say(`되돌렸습니다. ${r.restored_rows}건 (추가 ${r.inserted} · 변경 ${r.updated} · 삭제 ${r.deleted})`)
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
