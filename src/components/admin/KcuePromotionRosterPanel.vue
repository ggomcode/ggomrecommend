<template>
  <div class="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs space-y-3">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <p class="text-sm font-bold text-slate-900 m-0">🔁 진급명렬 (구 학년·반·번호 → 신 학년·반·번호)</p>
        <p class="text-[11px] text-slate-500 m-0 mt-0.5 leading-relaxed">
          새 학년도 반 편성 결과를 넣어 두면 학생 진급(학적·성적 이관)에 씁니다. 예전 구글 시트 '진급명렬' 탭 대신 Supabase에 저장합니다.
          학생·학부모 연락처가 들어 있어 허용 목록 교사·관리자만 볼 수 있습니다.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-1.5 text-xs">
        <label class="font-bold text-slate-600">신 학사학년도
          <select v-model="newYear" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 font-bold">
            <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}학년도</option>
          </select>
        </label>
        <select v-model="gradeFilter" class="px-2 py-1.5 rounded-lg border border-slate-300">
          <option value="">전체 학년</option>
          <option v-for="g in [1, 2, 3]" :key="g" :value="String(g)">신 {{ g }}학년</option>
        </select>
      </div>
    </div>

    <!-- 도구 -->
    <div class="flex flex-wrap items-center gap-1.5 text-xs">
      <button type="button" @click="addRow" class="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold">＋ 한 줄 추가</button>
      <button type="button" :disabled="!dirtyCount || busy" @click="saveDirty"
        class="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold disabled:opacity-40">{{ busy ? '저장 중…' : `바뀐 줄 저장 (${dirtyCount})` }}</button>
      <span class="text-slate-300">|</span>
      <label class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 cursor-pointer hover:bg-slate-50">
        엑셀 올리기
        <input type="file" accept=".xlsx,.xls,.csv" class="hidden" @change="onFile" :disabled="busy" />
      </label>
      <button type="button" @click="downloadTemplate" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-50">빈 양식 받기</button>
      <button type="button" :disabled="!rows.length" @click="exportRows" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40">지금 명렬 엑셀로 받기</button>
      <span class="ml-auto text-slate-500">{{ shown.length }}명{{ gradeFilter ? ` (전체 ${rows.length}명)` : '' }}</span>
    </div>

    <!-- 엑셀 올리기 확인 -->
    <div v-if="pending" class="p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-xs space-y-1.5">
      <p class="m-0 font-bold text-amber-900">'{{ pending.fileName }}' — {{ pending.rows.length }}명을 읽었습니다.</p>
      <p v-if="pending.unknown.length" class="m-0 text-amber-800">알 수 없는 열(무시): {{ pending.unknown.join(', ') }}</p>
      <p v-if="pending.missing.length" class="m-0 text-rose-700 font-bold">찾지 못한 열: {{ pending.missing.join(', ') }}</p>
      <div class="flex flex-wrap gap-1.5">
        <button type="button" :disabled="busy" @click="applyPending(true)" class="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold">{{ newYear }}학년도 명렬을 이 파일로 바꾸기</button>
        <button type="button" :disabled="busy" @click="applyPending(false)" class="px-3 py-1.5 rounded-lg border border-amber-400 bg-white font-bold text-amber-800">지금 명렬 뒤에 덧붙이기</button>
        <button type="button" :disabled="busy" @click="pending = null" class="px-3 py-1.5 rounded-lg bg-slate-200 font-bold text-slate-700">취소</button>
      </div>
    </div>

    <p v-if="msg" class="text-xs m-0 font-bold" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>

    <!-- 표 (구글 시트 A:O 와 같은 칸) -->
    <div class="overflow-auto max-h-140 border border-slate-200 rounded-lg">
      <table class="text-xs border-collapse min-w-full">
        <thead class="sticky top-0 z-10">
          <tr class="bg-slate-100 text-slate-700">
            <th v-for="c in COLS" :key="c.key" class="px-1.5 py-1.5 border border-slate-200 font-bold whitespace-nowrap"
              :class="c.group === 'new' ? 'bg-indigo-50 text-indigo-800' : c.group === 'contact' ? 'bg-amber-50 text-amber-800' : ''">{{ c.label }}</th>
            <th class="px-1.5 py-1.5 border border-slate-200 font-bold"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!shown.length">
            <td :colspan="COLS.length + 1" class="px-2 py-6 text-center text-slate-400">
              {{ loading ? '불러오는 중…' : `${newYear}학년도 진급명렬이 없습니다. [엑셀 올리기] 또는 [＋ 한 줄 추가]로 넣으세요.` }}
            </td>
          </tr>
          <tr v-for="r in shown" :key="r.key" :class="r.dirty ? 'bg-amber-50/60' : ''">
            <td v-for="c in COLS" :key="c.key" class="border border-slate-200 p-0">
              <span v-if="c.key === 'new_year'" class="block px-1.5 py-1 text-center text-slate-500">{{ newYear }}</span>
              <input v-else v-model="r[c.key]" type="text" :inputmode="c.num ? 'numeric' : 'text'"
                @input="r.dirty = true" :class="c.w"
                class="block px-1.5 py-1 bg-transparent focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                :style="c.num ? 'text-align:center' : ''" />
            </td>
            <td class="border border-slate-200 px-1 text-center whitespace-nowrap">
              <button type="button" @click="removeRow(r)" class="text-[11px] text-slate-400 underline hover:text-rose-600">지우기</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="text-[10px] text-slate-400 m-0">고친 줄은 노란색으로 표시됩니다. [바뀐 줄 저장]을 눌러야 저장됩니다. 이름(구·신)이 둘 다 빈 줄은 저장하지 않습니다.</p>
  </div>
</template>

<script setup>
// 관리자 > 학생 관리: 진급명렬 (구글 시트 '진급명렬' 탭 A:O 대체, 서버 phase21)
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import * as XLSX from 'xlsx'
import { listPromotion, savePromotion, deletePromotion } from '../../api/kcueSchoolApi'

// 구글 시트 A:O 와 같은 순서·이름
const COLS = [
  { key: 'old_year',      label: '구_학사학년도', num: true,  w: 'w-20' },
  { key: 'old_grade',     label: '학년',         num: true,  w: 'w-12' },
  { key: 'old_class',     label: '반',           num: true,  w: 'w-12' },
  { key: 'old_no',        label: '번호',         num: true,  w: 'w-12' },
  { key: 'old_name',      label: '이름',         w: 'w-20' },
  { key: 'new_year',      label: '신_학사학년도', num: true,  w: 'w-20', group: 'new' },
  { key: 'new_grade',     label: '신학년',       num: true,  w: 'w-12', group: 'new' },
  { key: 'new_class',     label: '신반',         num: true,  w: 'w-12', group: 'new' },
  { key: 'new_no',        label: '신번호',       num: true,  w: 'w-12', group: 'new' },
  { key: 'new_name',      label: '신이름',       w: 'w-20', group: 'new' },
  { key: 'student_phone', label: '학생연락처',    w: 'w-28', group: 'contact' },
  { key: 'parent_phone1', label: '학부모연락처1', w: 'w-28', group: 'contact' },
  { key: 'parent_phone2', label: '학부모연락처2', w: 'w-28', group: 'contact' },
  { key: 'note',          label: '참고',         w: 'w-36' },
  { key: 'remark',        label: '비고',         w: 'w-36' },
]
const squash = (s) => String(s ?? '').replace(/[\s_()（）]/g, '')
const HEADER_MAP = Object.fromEntries(COLS.map((c) => [squash(c.label), c.key]))
// 비슷한 이름도 받아 줌
Object.assign(HEADER_MAP, {
  구학사학년도: 'old_year', 구학년: 'old_grade', 구반: 'old_class', 구번호: 'old_no', 구이름: 'old_name',
  신학사학년도: 'new_year', 학생전화: 'student_phone', 학생휴대폰: 'student_phone',
  학부모연락처: 'parent_phone1', 보호자연락처1: 'parent_phone1', 보호자연락처2: 'parent_phone2',
})

const thisYear = new Date().getFullYear()
const yearOptions = [thisYear + 2, thisYear + 1, thisYear, thisYear - 1].map(String)
// 기본: 다가오는 새 학사학년도 (9월 이후면 내년, 아니면 올해)
const newYear = ref(String(new Date().getMonth() >= 8 ? thisYear + 1 : thisYear))
const gradeFilter = ref('')
const rows = ref([])
const loading = ref(false)
const busy = ref(false)
const msg = ref('')
const msgErr = ref(false)
const pending = ref(null)
let seq = 0

const say = (t, err = false) => { msg.value = t; msgErr.value = err }
const toRow = (p) => {
  const r = { key: `id${p.id}`, id: p.id, dirty: false }
  COLS.forEach((c) => { r[c.key] = p[c.key] == null ? '' : String(p[c.key]) })
  return r
}
const shown = computed(() => (gradeFilter.value ? rows.value.filter((r) => String(r.new_grade) === gradeFilter.value) : rows.value))
const dirtyCount = computed(() => rows.value.filter((r) => r.dirty).length)
const payloadOf = (r) => {
  const o = { id: r.id || null }
  COLS.forEach((c) => { if (c.key !== 'new_year') o[c.key] = String(r[c.key] ?? '').trim() })
  return o
}

async function load() {
  loading.value = true
  say('')
  try {
    rows.value = ((await listPromotion(newYear.value)) || []).map(toRow)
  } catch (e) {
    rows.value = []
    say(e.message, true)
  } finally {
    loading.value = false
  }
}
watch(newYear, async (y, old) => {
  if (dirtyCount.value && !window.confirm('저장하지 않은 줄이 있습니다. 버리고 다른 학년도를 볼까요?')) { newYear.value = old; return }
  pending.value = null
  await load()
}, { immediate: true })

// 저장 안 한 채 나가려 할 때 경고
const beforeUnload = (e) => { if (dirtyCount.value) { e.preventDefault(); e.returnValue = '' } }
window.addEventListener('beforeunload', beforeUnload)
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

function addRow() {
  const r = { key: `n${++seq}`, id: null, dirty: true }
  COLS.forEach((c) => { r[c.key] = '' })
  r.old_year = String(Number(newYear.value) - 1)
  r.new_grade = gradeFilter.value || ''
  rows.value.push(r)
}

async function saveDirty() {
  const list = rows.value.filter((r) => r.dirty)
  if (!list.length) return
  busy.value = true
  say('')
  try {
    const res = await savePromotion(newYear.value, list.map(payloadOf), false)
    await load()
    say(`${res?.rows ?? list.length}줄을 저장했습니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

async function removeRow(r) {
  if (!r.id) { rows.value = rows.value.filter((x) => x !== r); return }
  if (!window.confirm(`${r.old_name || r.new_name || '이 줄'}을(를) 진급명렬에서 지울까요?`)) return
  busy.value = true
  try {
    await deletePromotion(r.id)
    rows.value = rows.value.filter((x) => x !== r)
    say('지웠습니다.')
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

// ── 엑셀 올리기: 첫 줄(또는 위쪽 10줄 안)의 머리글로 열을 찾음 ──
async function onFile(ev) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  say('')
  try {
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' })
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' })
    const hIdx = aoa.slice(0, 10).findIndex((r) => r.filter((v) => HEADER_MAP[squash(v)]).length >= 4)
    if (hIdx < 0) throw new Error("머리글(구_학사학년도, 학년, 반, 번호, 이름 …)이 있는 줄을 찾지 못했습니다. [빈 양식 받기]로 받은 양식을 쓰세요.")
    const head = aoa[hIdx].map((v) => HEADER_MAP[squash(v)] || null)
    const unknown = aoa[hIdx].filter((v, i) => String(v).trim() && !head[i]).map(String)
    const missing = COLS.filter((c) => c.key !== 'new_year' && !head.includes(c.key)).map((c) => c.label)
    const out = []
    for (const line of aoa.slice(hIdx + 1)) {
      const o = {}
      head.forEach((k, i) => { if (k) o[k] = String(line[i] ?? '').trim() })
      if (!o.old_name && !o.new_name) continue
      if (o.new_year && o.new_year !== newYear.value) o.remark = [o.remark, `(파일의 신_학사학년도 ${o.new_year})`].filter(Boolean).join(' ')
      delete o.new_year
      out.push(o)
    }
    if (!out.length) throw new Error('이름이 있는 줄이 없습니다.')
    pending.value = { fileName: f.name, rows: out, unknown, missing }
  } catch (e) {
    say(e.message, true)
  }
}

async function applyPending(replace) {
  const p = pending.value
  if (!p) return
  if (replace && rows.value.length && !window.confirm(`${newYear.value}학년도 진급명렬 ${rows.value.length}명을 지우고 파일의 ${p.rows.length}명으로 바꿀까요?`)) return
  busy.value = true
  try {
    const res = await savePromotion(newYear.value, p.rows, replace)
    pending.value = null
    await load()
    say(`${res?.rows ?? p.rows.length}명을 ${replace ? '새로 채웠습니다' : '덧붙였습니다'}.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

function writeXlsx(data, name) {
  const ws = XLSX.utils.aoa_to_sheet(data)
  ws['!cols'] = COLS.map((c) => ({ wch: c.key.includes('phone') ? 16 : c.key.includes('name') ? 10 : c.key === 'note' || c.key === 'remark' ? 24 : 8 }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '진급명렬')
  XLSX.writeFile(wb, name)
}
const downloadTemplate = () => writeXlsx([COLS.map((c) => c.label)], `진급명렬_양식_${newYear.value}.xlsx`)
const exportRows = () => writeXlsx(
  [COLS.map((c) => c.label), ...rows.value.map((r) => COLS.map((c) => (c.key === 'new_year' ? newYear.value : r[c.key])))],
  `진급명렬_${newYear.value}.xlsx`,
)
</script>
