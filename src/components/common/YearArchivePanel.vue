<template>
  <div class="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-6 shadow-sm space-y-4">
    <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
      <div>
        <h2 class="text-base font-bold text-slate-800 dark:text-slate-100 m-0 flex items-center gap-2">
          🗄️ 학년도 보관함 ({{ moduleLabel }})
        </h2>
        <p class="text-xs text-slate-500 mt-1 mb-0 leading-relaxed">
          초기화하기 전에 그 학년도 자료를 통째로 보관해 둔 곳입니다. 지난 학년도 신청·추천 내역을 조회하고 엑셀로 내려받을 수 있습니다.
          (대입통계 허용 목록 교사 계정만 이용 가능 · 스토리지의 서명·스캔 이미지 파일은 보관되지 않음)
        </p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <select v-model="manualYear" class="text-xs border border-slate-300 rounded-lg px-2 py-2 bg-white dark:bg-slate-900">
          <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}학년도</option>
        </select>
        <button
          type="button"
          :disabled="busy"
          @click="archiveNow"
          class="text-xs font-bold text-white bg-slate-700 hover:bg-slate-800 border-none rounded-lg px-3 py-2 cursor-pointer disabled:opacity-50"
        >
          {{ busy ? '처리 중…' : '지금 보관' }}
        </button>
        <button
          type="button"
          :disabled="loading"
          @click="loadList"
          class="text-xs font-bold text-slate-600 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 cursor-pointer disabled:opacity-50"
        >
          새로고침
        </button>
      </div>
    </div>

    <p v-if="errorMsg" class="text-xs text-rose-600 m-0 whitespace-pre-line">{{ errorMsg }}</p>

    <div v-if="loading" class="text-xs text-slate-400">불러오는 중…</div>
    <div v-else-if="archives.length === 0 && !errorMsg" class="text-xs text-slate-400">
      아직 보관된 자료가 없습니다.
    </div>

    <!-- 보관 목록 -->
    <div v-else-if="archives.length > 0" class="overflow-x-auto">
      <table class="w-full text-xs border-collapse">
        <thead>
          <tr class="bg-slate-50 dark:bg-slate-900/40 text-slate-600">
            <th class="text-left px-2 py-2 border-b border-slate-200">학년도</th>
            <th class="text-left px-2 py-2 border-b border-slate-200">보관 시각</th>
            <th class="text-left px-2 py-2 border-b border-slate-200">사유</th>
            <th class="text-left px-2 py-2 border-b border-slate-200">건수</th>
            <th class="px-2 py-2 border-b border-slate-200"></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="a in archives"
            :key="a.id"
            :class="selected?.id === a.id ? 'bg-blue-50/60 dark:bg-blue-950/20' : ''"
          >
            <td class="px-2 py-2 border-b border-slate-100 font-bold">{{ a.academic_year }}</td>
            <td class="px-2 py-2 border-b border-slate-100 whitespace-nowrap">{{ formatTime(a.created_at) }}</td>
            <td class="px-2 py-2 border-b border-slate-100 text-slate-500">{{ a.reason || '-' }}</td>
            <td class="px-2 py-2 border-b border-slate-100 text-slate-500">{{ countSummary(a.counts) }}</td>
            <td class="px-2 py-2 border-b border-slate-100 whitespace-nowrap text-right">
              <button type="button" class="text-xs font-bold text-blue-700 bg-transparent border-none cursor-pointer px-1" @click="selectArchive(a)">보기</button>
              <button type="button" class="text-xs text-rose-600 bg-transparent border-none cursor-pointer px-1" :disabled="busy" @click="removeArchive(a)">삭제</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 선택한 보관본 -->
    <div v-if="selected" class="border border-slate-200 dark:border-slate-700 rounded-lg p-4 space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-bold text-slate-700 dark:text-slate-200">{{ selected.academic_year }}학년도 · {{ formatTime(selected.created_at) }}</span>
        <select v-model="selectedTable" class="text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white dark:bg-slate-900" @change="loadTable">
          <option v-for="t in tableOptions" :key="t.key" :value="t.key" :disabled="t.count === null">
            {{ t.label }} ({{ t.count === null ? '없음' : t.count + '건' }})
          </option>
        </select>
        <button
          type="button"
          :disabled="tableLoading || !viewRows.length"
          @click="downloadExcel"
          class="text-xs font-bold text-emerald-700 bg-white hover:bg-emerald-50 border border-emerald-300 rounded-lg px-3 py-1.5 cursor-pointer disabled:opacity-50"
        >
          엑셀 내려받기
        </button>
        <button type="button" class="text-xs text-slate-500 bg-transparent border-none cursor-pointer ml-auto" @click="closeView">닫기</button>
      </div>

      <div v-if="tableLoading" class="text-xs text-slate-400">불러오는 중…</div>
      <template v-else-if="viewRows.length">
        <div class="overflow-auto max-h-[28rem] border border-slate-100 rounded">
          <table class="text-[11px] border-collapse min-w-full">
            <thead class="sticky top-0 bg-slate-50 dark:bg-slate-900">
              <tr>
                <th v-for="c in viewColumns" :key="c" class="text-left px-2 py-1.5 border-b border-slate-200 whitespace-nowrap text-slate-600">{{ c }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in viewRows.slice(0, PREVIEW_LIMIT)" :key="i">
                <td v-for="c in viewColumns" :key="c" class="px-2 py-1 border-b border-slate-100 whitespace-nowrap max-w-[18rem] truncate" :title="String(r[c] ?? '')">{{ r[c] }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="viewRows.length > PREVIEW_LIMIT" class="text-[11px] text-slate-400 m-0">
          화면에는 앞 {{ PREVIEW_LIMIT }}건만 표시합니다. 전체 {{ viewRows.length }}건은 엑셀로 내려받으세요.
        </p>
      </template>
      <div v-else class="text-xs text-slate-400">자료가 없습니다.</div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import * as XLSX from 'xlsx'
import { dialog } from './dialog.js'
import { decryptText } from '../../utils/cryptoUtils'
import { getAdmissionYearNumber } from '../../utils/academicYear.js'
import {
  ARCHIVE_MODULE_LABELS,
  ARCHIVE_TABLE_LABELS,
  getDefaultArchiveYear,
  createYearArchive,
  listYearArchives,
  getYearArchiveRows,
  deleteYearArchive
} from '../../api/yearArchiveApi.js'

const props = defineProps({
  module: { type: String, required: true, validator: (v) => ['principal', 'rural'].includes(v) }
})

const PREVIEW_LIMIT = 200
const MAIN_TABLE = { principal: 'applications', rural: 'rural_applications' }

const moduleLabel = computed(() => ARCHIVE_MODULE_LABELS[props.module] || props.module)
const yearOptions = computed(() => {
  const ay = getAdmissionYearNumber()
  return [...new Set([ay, ay - 1].filter(y => y >= 2027).map(String))]
})

const archives = ref([])
const loading = ref(false)
const busy = ref(false)
const errorMsg = ref('')
const manualYear = ref(getDefaultArchiveYear())

const selected = ref(null)
const selectedTable = ref('')
const tableLoading = ref(false)
const viewRows = ref([])
const viewColumns = ref([])

const tableOptions = computed(() => {
  const counts = selected.value?.counts || {}
  return Object.keys(counts).map(key => ({ key, label: ARCHIVE_TABLE_LABELS[key] || key, count: counts[key] }))
})

function formatTime(t) {
  if (!t) return '-'
  return new Date(t).toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function countSummary(counts) {
  const main = MAIN_TABLE[props.module]
  const parts = []
  if (counts?.[main] != null) parts.push(`${ARCHIVE_TABLE_LABELS[main]} ${counts[main]}건`)
  if (counts?.enrolled_students != null) parts.push(`학생 ${counts.enrolled_students}명`)
  return parts.join(' · ') || '-'
}

async function loadList() {
  loading.value = true
  errorMsg.value = ''
  try {
    archives.value = await listYearArchives(props.module)
  } catch (e) {
    errorMsg.value = e.message
    archives.value = []
  } finally {
    loading.value = false
  }
}

async function archiveNow() {
  const ok = await dialog.confirm({
    title: '지금 보관',
    message: `현재 ${moduleLabel.value} 자료 전체를 ${manualYear.value}학년도 보관본으로 저장합니다.\n(지우지는 않습니다)`,
    confirmText: '보관'
  })
  if (!ok) return
  busy.value = true
  try {
    const res = await createYearArchive(props.module, manualYear.value, '수동 보관')
    await loadList()
    await dialog.alert({ title: '보관 완료', message: `${manualYear.value}학년도 보관본을 만들었습니다.\n${countSummary(res?.counts)}` })
  } catch (e) {
    await dialog.alert({ title: '보관 실패', message: e.message, level: 'error' })
  } finally {
    busy.value = false
  }
}

async function removeArchive(a) {
  const ok = await dialog.confirm({
    title: '보관본 삭제',
    message: `${a.academic_year}학년도 보관본(${formatTime(a.created_at)})을 삭제합니다.`,
    confirmText: '삭제',
    level: 'danger',
    dangerNotice: '삭제한 보관본은 되돌릴 수 없습니다. 보존 기간이 지난 자료만 삭제하세요.',
    finalConfirmText: '보관본 영구 삭제'
  })
  if (!ok) return
  busy.value = true
  try {
    await deleteYearArchive(a.id)
    if (selected.value?.id === a.id) closeView()
    await loadList()
  } catch (e) {
    await dialog.alert({ title: '삭제 실패', message: e.message, level: 'error' })
  } finally {
    busy.value = false
  }
}

function closeView() {
  selected.value = null
  viewRows.value = []
  viewColumns.value = []
}

async function selectArchive(a) {
  selected.value = a
  const main = MAIN_TABLE[props.module]
  selectedTable.value = a.counts?.[main] != null ? main : (tableOptions.value.find(t => t.count !== null)?.key || '')
  await loadTable()
}

// 암호화된 값(enc:…)은 복호화, 서명·해시처럼 화면에 필요 없는 칸은 숨김
const HIDDEN_KEY_RE = /signature|hash|password|token/i
async function cleanRow(row) {
  const out = {}
  for (const [k, v] of Object.entries(row || {})) {
    if (HIDDEN_KEY_RE.test(k)) continue
    if (typeof v === 'string' && v.startsWith('enc:')) {
      try { out[k] = await decryptText(v) } catch { out[k] = '(복호화 실패)' }
    } else if (v !== null && typeof v === 'object') {
      out[k] = JSON.stringify(v)
    } else {
      out[k] = v
    }
  }
  return out
}

function studentIndex(students) {
  const m = new Map()
  for (const s of students) m.set(s.id, s)
  return m
}

async function buildPrincipalApplications(archiveId) {
  const [apps, univs, studentsRaw] = await Promise.all([
    getYearArchiveRows(archiveId, 'applications'),
    getYearArchiveRows(archiveId, 'universities'),
    getYearArchiveRows(archiveId, 'enrolled_students')
  ])
  const students = studentIndex(await Promise.all(studentsRaw.map(cleanRow)))
  const univMap = new Map(univs.map(u => [u.id, u]))
  const rows = apps.map(a => {
    const s = students.get(a.student_id) || {}
    const u = univMap.get(a.univ_id) || {}
    return {
      학번: s.student_code ?? '',
      이름: s.name ?? '',
      반: s.class_no ?? '',
      번호: s.student_no ?? '',
      차수: a.round ?? '',
      대학: u.univ_name ?? '',
      전형: u.track_name ?? '',
      학과: a.department_name ?? '',
      추천확정: a.is_recommended ? 'O' : '',
      포기: a.is_abandoned ? 'O' : '',
      부적합: a.is_excluded ? (a.excluded_reason || 'O') : '',
      신청일시: a.created_at ? formatTime(a.created_at) : ''
    }
  })
  return rows.sort((x, y) => String(x.학번).localeCompare(String(y.학번)) || Number(x.차수) - Number(y.차수))
}

async function buildRuralApplications(archiveId) {
  const [apps, studentsRaw] = await Promise.all([
    getYearArchiveRows(archiveId, 'rural_applications'),
    getYearArchiveRows(archiveId, 'enrolled_students')
  ])
  const students = studentIndex(await Promise.all(studentsRaw.map(cleanRow)))
  const rows = apps.map(a => {
    const s = students.get(a.student_id) || {}
    return {
      학번: s.student_code ?? '',
      이름: s.name ?? '',
      반: s.class_no ?? '',
      번호: s.student_no ?? '',
      지망: a.choice_number ?? '',
      구분: a.term_type ?? '',
      대학: a.univ_name ?? '',
      학과: a.department ?? '',
      전형유형: a.track_type ?? '',
      전형명: a.track_name ?? '',
      상태: a.status ?? '',
      서명일시: a.signed_at ? formatTime(a.signed_at) : ''
    }
  })
  return rows.sort((x, y) => String(x.학번).localeCompare(String(y.학번)) || Number(x.지망) - Number(y.지망))
}

async function loadTable() {
  if (!selected.value || !selectedTable.value) return
  tableLoading.value = true
  viewRows.value = []
  viewColumns.value = []
  try {
    const id = selected.value.id
    const t = selectedTable.value
    let rows
    if (t === 'applications' && props.module === 'principal') rows = await buildPrincipalApplications(id)
    else if (t === 'rural_applications' && props.module === 'rural') rows = await buildRuralApplications(id)
    else rows = await Promise.all((await getYearArchiveRows(id, t)).map(cleanRow))

    const cols = []
    for (const r of rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k)
    viewColumns.value = cols
    viewRows.value = rows
  } catch (e) {
    await dialog.alert({ title: '불러오기 실패', message: e.message, level: 'error' })
  } finally {
    tableLoading.value = false
  }
}

function downloadExcel() {
  if (!viewRows.value.length) return
  const ws = XLSX.utils.json_to_sheet(viewRows.value, { header: viewColumns.value })
  const wb = XLSX.utils.book_new()
  const label = ARCHIVE_TABLE_LABELS[selectedTable.value] || selectedTable.value
  XLSX.utils.book_append_sheet(wb, ws, label.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet1')
  const stamp = String(selected.value.created_at || '').slice(0, 10)
  XLSX.writeFile(wb, `${selected.value.academic_year}학년도_${moduleLabel.value}_보관본_${label}_${stamp}.xlsx`)
}

onMounted(loadList)
</script>
