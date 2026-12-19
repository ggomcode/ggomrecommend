<template>
  <div class="py-8 px-4 sm:px-10">

    <!-- 페이지 헤더 -->
    <div class="flex items-end justify-between flex-wrap gap-3 mb-5">
      <div>
        <p class="text-xs font-bold mb-1 text-slate-400">통합 시스템 설정</p>
        <h1 class="text-2xl font-bold text-slate-900 tracking-tight m-0">학교 설정</h1>
      </div>
      <button
        class="flex items-center gap-1.5 text-sm font-medium rounded-lg disabled:opacity-40 bg-white hover:bg-slate-50 transition-all cursor-pointer shadow-2xs"
        style="padding: 9px 16px; border: 1px solid #cbd5e1; color: #334155;"
        :disabled="exportRows.length === 0"
        @click="dlExport"
      >
        <FileSpreadsheet :size="16" class="text-emerald-600" />
        {{ selectedYear }}학년도 {{ selectedGradeLabel }} 학급 목록 다운로드
      </button>
    </div>

    <!-- 도움말 박스 -->
    <HelpBox class="mb-5" storage-key="classes_settings" :title="HELP.title" :intro="HELP.intro" :items="HELP.items" />

    <!-- 학교 이름 · 시스템 명칭 · 학교별 기능 · 가입코드 -->
    <SchoolBasicSettings />

    <!-- 학년도별 1·2·3학년 학급 수·학생 수 → 저장하면 반·교사 계정 자동 생성 -->
    <SchoolGradeStatsPanel class="mb-5" @saved="onStatsSaved" @password-changed="(v) => { initialPassword = v }" />

    <!-- 학년도 → 학년 선택 -->
    <div class="bg-white rounded-xl border border-slate-200/90 p-4 mb-5 shadow-2xs flex flex-wrap items-center justify-between gap-4">
      <div class="flex flex-wrap items-center gap-4">
        <div class="flex items-center gap-2">
          <label for="year-select" class="text-sm font-bold text-slate-700 whitespace-nowrap flex items-center gap-1.5">
            <CalendarDays :size="17" class="text-blue-600" />
            학년도:
          </label>
          <select
            id="year-select"
            v-model.number="selectedYear"
            class="text-sm font-bold text-slate-900 bg-slate-50 hover:bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer shadow-2xs"
          >
            <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}학년도{{ y === seniorYear ? ' (지금)' : '' }}</option>
          </select>
        </div>
        <div class="flex items-center gap-2">
          <label for="grade-select" class="text-sm font-bold text-slate-700 whitespace-nowrap flex items-center gap-1.5">
            <GraduationCap :size="17" class="text-blue-600" />
            학년:
          </label>
          <select
            id="grade-select"
            v-model="selectedGrade"
            class="text-sm font-bold text-slate-900 bg-slate-50 hover:bg-white border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer shadow-2xs"
            style="min-width: 170px;"
          >
            <option v-for="opt in gradeOptions" :key="opt.value" :value="opt.value">{{ opt.label }} ({{ opt.count }})</option>
          </select>
        </div>
      </div>

      <div class="flex items-center gap-1.5 flex-wrap">
        <button
          v-for="opt in gradeOptions"
          :key="opt.value"
          @click="selectedGrade = opt.value"
          class="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5"
          :class="selectedGrade === opt.value
            ? 'bg-blue-600 text-white shadow-xs font-bold'
            : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200/60'"
        >
          <span>{{ opt.label }}</span>
          <span
            class="text-[10px] px-1.5 py-0.5 rounded-full font-bold"
            :class="selectedGrade === opt.value ? 'bg-blue-700/80 text-white' : 'bg-white text-slate-600 border border-slate-200'"
          >
            {{ opt.count }}
          </span>
        </button>
      </div>
    </div>

    <div v-if="error" class="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between">
      <span>{{ error }}</span>
      <button @click="error = ''" class="text-rose-500 hover:text-rose-700 font-bold bg-transparent border-none cursor-pointer">✕</button>
    </div>

    <!-- 학급 테이블 -->
    <div class="rounded-xl overflow-hidden bg-white border border-slate-200 shadow-xs">
      <div class="px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
        <div class="flex items-center gap-2">
          <School :size="16" class="text-slate-600" />
          <h2 class="text-sm font-bold text-slate-800 m-0">
            {{ selectedYear }}학년도 {{ selectedGradeLabel }} 학급 목록
          </h2>
          <span class="text-xs font-bold text-blue-600 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
            총 {{ displayedClasses.length }}개 학급
          </span>
        </div>
        <div class="flex flex-col items-end gap-0.5 text-xs">
          <span class="text-slate-700">
            새 교사 계정 초기 비밀번호:
            <b v-if="initialPassword" class="font-mono text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5">{{ initialPassword }}</b>
            <span v-else class="text-amber-600 font-bold">미설정 (위 표에서 정하세요)</span>
          </span>
          <span class="text-slate-500">* 교사 계정은 학년도와 관계없이 학년·반마다 하나입니다 (삭제하면 모든 학년도에서 지워짐).</span>
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-left text-sm" style="table-layout: fixed;">
          <colgroup>
            <col style="width: 12%;">
            <col style="width: 12%;">
            <col style="width: 20%;">
            <col style="width: 38%;">
            <col style="width: 18%;">
          </colgroup>
          <thead>
            <tr class="bg-slate-100/80 border-b border-slate-200 text-xs font-bold text-slate-600">
              <th class="px-5 py-3">학년</th>
              <th class="px-5 py-3">반</th>
              <th class="px-5 py-3">담임교사 성함</th>
              <th class="px-5 py-3">교사 로그인 ID</th>
              <th class="px-5 py-3 text-right">관리</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <template v-for="row in displayedClasses" :key="`${row.grade}-${row.class_no}`">
              <!-- 일반 보기 행 -->
              <tr
                v-if="editing?.grade !== row.grade || editing?.class_no !== row.class_no"
                class="transition-colors"
                :class="row.missing ? 'bg-amber-50/40' : 'hover:bg-slate-50/80'"
              >
                <td class="px-5 py-3.5 whitespace-nowrap">
                  <span class="inline-flex items-center px-2.5 py-0.8 rounded-md text-xs font-bold border" :class="getGradeBadgeClass(row.grade)">
                    {{ formatGradeName(row.grade) }}
                  </span>
                </td>
                <td class="px-5 py-3.5 whitespace-nowrap font-bold text-slate-900">
                  <template v-if="Number(row.grade) === 0">
                    {{ selectedYear + 1 }} 대입 졸업생
                    <span class="block text-[11px] font-medium text-slate-500">로그인한 졸업생 {{ gradCounts[selectedYear + 1] || 0 }}명</span>
                  </template>
                  <template v-else>{{ row.class_no }}반</template>
                </td>
                <td class="px-5 py-3.5 whitespace-nowrap text-slate-800 font-medium">
                  <div v-if="row.missing" class="text-amber-700 text-xs font-bold">계정 없음</div>
                  <div v-else class="flex items-center gap-1.5">
                    <User :size="14" class="text-slate-400" />
                    <span>{{ row.teacher_name || '담임교사' }}</span>
                  </div>
                </td>
                <td class="px-5 py-3.5 whitespace-nowrap">
                  <span class="font-mono text-xs font-semibold px-2 py-1 rounded border"
                    :class="row.missing ? 'bg-white text-slate-400 border-dashed border-slate-300' : 'bg-slate-100 text-slate-700 border-slate-200'">
                    teacher_{{ row.grade }}_{{ row.class_no }}
                  </span>
                </td>
                <td class="px-5 py-3.5 whitespace-nowrap text-right">
                  <div class="flex items-center justify-end gap-2">
                    <button
                      v-if="row.missing"
                      class="px-2.5 py-1 text-xs font-semibold rounded-md text-amber-700 hover:bg-amber-50 border border-amber-300 bg-white cursor-pointer transition-colors"
                      :disabled="saving"
                      @click="startEdit(row)"
                    >
                      계정 만들기
                    </button>
                    <template v-else>
                      <button
                        class="px-2.5 py-1 text-xs font-semibold rounded-md text-blue-600 hover:text-blue-800 hover:bg-blue-50 border border-blue-200 bg-white cursor-pointer transition-colors"
                        :disabled="saving"
                        @click="startEdit(row)"
                      >
                        편집
                      </button>
                      <button
                        class="px-2.5 py-1 text-xs font-semibold rounded-md text-rose-600 hover:text-rose-800 hover:bg-rose-50 border border-rose-200 bg-white cursor-pointer transition-colors"
                        :disabled="saving"
                        @click="remove(row)"
                      >
                        삭제
                      </button>
                    </template>
                  </div>
                </td>
              </tr>

              <!-- 인라인 편집 · 계정 만들기 행 -->
              <tr v-else class="bg-blue-50/50 border-y border-blue-200">
                <td class="px-5 py-3 whitespace-nowrap">
                  <span class="inline-flex items-center px-2.5 py-0.8 rounded-md text-xs font-bold border" :class="getGradeBadgeClass(row.grade)">
                    {{ formatGradeName(row.grade) }}
                  </span>
                </td>
                <td class="px-5 py-3 whitespace-nowrap font-bold text-slate-900">
                  {{ Number(row.grade) === 0 ? '졸업생' : `${row.class_no}반` }}
                </td>
                <td class="px-5 py-3 whitespace-nowrap">
                  <input
                    v-model="editTeacherName"
                    type="text"
                    class="text-xs bg-white border border-blue-300 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-400 w-32"
                    placeholder="담임 성함"
                  />
                </td>
                <td class="px-5 py-3 whitespace-nowrap">
                  <div class="flex items-center gap-2">
                    <span class="font-mono text-xs font-semibold px-2 py-1 rounded border shrink-0"
                      :class="editing?.missing ? 'bg-white text-slate-400 border-dashed border-slate-300' : 'bg-slate-100 text-slate-700 border-slate-200'">
                      teacher_{{ row.grade }}_{{ row.class_no }}
                    </span>
                    <input
                      v-model="editPassword"
                      :type="editing?.missing ? 'text' : 'password'"
                      autocomplete="new-password"
                      :placeholder="editing?.missing ? '초기 비밀번호 (4자 이상)' : '새 비밀번호 (변경시만)'"
                      class="text-xs bg-white border border-blue-300 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-400 w-40 min-w-0"
                    />
                  </div>
                </td>
                <td class="px-5 py-3 whitespace-nowrap text-right">
                  <div class="flex items-center justify-end gap-1.5">
                    <button
                      class="px-3 py-1.5 text-xs font-bold rounded-md bg-blue-600 text-white hover:bg-blue-700 border-none cursor-pointer shadow-2xs transition-colors"
                      :disabled="saving"
                      @click="saveEdit(row)"
                    >
                      {{ saving ? '저장 중…' : (editing?.missing ? '만들기' : '저장') }}
                    </button>
                    <button
                      class="px-3 py-1.5 text-xs font-semibold rounded-md bg-white text-slate-600 hover:bg-slate-100 border border-slate-300 cursor-pointer transition-colors"
                      :disabled="saving"
                      @click="editing = null"
                    >
                      취소
                    </button>
                  </div>
                </td>
              </tr>
            </template>

            <tr v-if="displayedClasses.length === 0">
              <td colspan="5" class="px-5 py-12 text-center text-slate-400">
                <School :size="32" class="mx-auto mb-2 text-slate-300" />
                <p class="text-sm font-semibold mb-1 text-slate-600">{{ selectedYear }}학년도 {{ selectedGradeLabel }} 학급이 없습니다.</p>
                <p class="text-xs text-slate-400">위 '학년도별 1·2·3학년 학급 수 · 학생 수' 표에 학급 수를 넣고 저장하세요.</p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="unsetGrades.length || hiddenAccounts.length" class="px-5 py-3 border-t border-slate-100 text-[11px] text-slate-500 space-y-0.5">
        <p v-if="unsetGrades.length" class="m-0 text-amber-700">
          ⚠️ {{ selectedYear }}학년도 {{ unsetGrades.map(g => `${g}학년`).join(', ') }} 학급 수가 없어 등록된 반을 모두 보여 줍니다.
        </p>
        <p v-if="hiddenAccounts.length" class="m-0">
          이 학년도에는 보이지 않는 계정 (학급 수보다 큰 반): {{ hiddenAccounts.map(c => `${c.grade}-${c.class_no}`).join(', ') }}
        </p>
      </div>
    </div>

  </div>
</template>

<script setup>
// 관리자 > 학교 설정: 학교 기본 설정 + 학년도별 학급 수·학생 수 + 학년도·학년별 학급(교사 계정) 목록
//  · 반 목록은 그 학년도·학년의 학급 수까지만 보임 (교사 계정은 학년·반마다 하나, 학년도와 무관)
//  · 졸업생 학급은 하나 (teacher_0_0). 학생은 로그인한 대입 학년도마다 서버가 그 학년도 졸업생 학급에 넣음
import { ref, computed, onMounted } from 'vue'
import * as XLSX from 'xlsx'
import { getClasses, upsertClass, deleteClass } from '../../api/admin.js'
import { getGradeStats, classCountOf, getGraduateMemberCounts, getTeacherInitialPassword } from '../../api/schoolClassesApi'
import { getSeniorSchoolYear } from '../../utils/academicYear'
import HelpBox from '../common/HelpBox.vue'
import SchoolBasicSettings from './SchoolBasicSettings.vue'
import SchoolGradeStatsPanel from './SchoolGradeStatsPanel.vue'
import { dialog } from '../common/dialog.js'
import { School, FileSpreadsheet, GraduationCap, CalendarDays, User } from 'lucide-vue-next'

const HELP = {
  title: '도움말 — 학교 설정',
  intro: '학교 이름·시스템 명칭·가입코드와, 학년도별 학급 수·학생 수(정보공시 학생 수 포함)·담임교사 계정을 관리합니다.',
  items: [
    "'학년도별 1·2·3학년 학급 수 · 학생 수' 표에 학급 수를 넣고 저장하면, 그 학년도의 반이 생기고 아직 없는 반은 교사 로그인 계정(teacher_학년_반)이 자동으로 만들어집니다.",
    '학급 수가 줄어든 학년도에서는 넘치는 반이 보이지 않습니다. (예: 2027학년도 2학년 10반 → 2학년 11반은 2027학년도 목록에 안 보임)',
    '아래 목록은 학년도를 먼저 고르고 학년을 고릅니다. 담임교사 성함·비밀번호는 [편집]에서 바꿉니다.',
    '졸업생 학급은 하나입니다. 졸업생이 학교장추천·농어촌 모집 기간에 로그인하면 그 대입 학년도 졸업생 학급에 자동으로 들어갑니다 (예전 학년도 학급에도 그대로 남음).',
    { text: '교사 계정은 학년도와 관계없이 학년·반마다 하나라서, 삭제하면 모든 학년도에서 지워집니다.', warn: true },
  ],
}

const seniorYear = getSeniorSchoolYear()

// ── 상태 ──────────────────────────────────────────────────────
const classes = ref([])   // 교사 계정 [{ grade, class_no, teacher_name }]
const stats = ref([])     // 학년도별 학급 수
const gradCounts = ref({})
const initialPassword = ref('')   // 새 교사 계정 초기 비밀번호 (관리자 전용 서버 저장소)
const error = ref('')
const saving = ref(false)

const selectedYear = ref(seniorYear)
const selectedGrade = ref('ALL')   // ALL, 3, 2, 1, 0

const editing = ref(null)
const editTeacherName = ref('')
const editPassword = ref('')

// ── 학년도별 반 목록 ──────────────────────────────────────────
const yearOptions = computed(() => {
  const set = new Set([seniorYear, ...stats.value.map((s) => Number(s.school_year))])
  return [...set].filter(Boolean).sort((a, b) => b - a)
})

function accountsOf(g) {
  return classes.value
    .filter((c) => (Number(c.grade) || 0) === g)
    .sort((a, b) => (Number(a.class_no) || 0) - (Number(b.class_no) || 0))
}

function rowsForGrade(g) {
  const accounts = accountsOf(g)
  if (g === 0) return accounts.length ? accounts.map((a) => ({ ...a })) : [{ grade: 0, class_no: 0, missing: true }]
  const n = classCountOf(stats.value, selectedYear.value, g)
  if (n == null) return accounts.map((a) => ({ ...a }))
  const out = []
  for (let c = 1; c <= n; c++) {
    const acc = accounts.find((a) => Number(a.class_no) === c)
    out.push(acc ? { ...acc } : { grade: g, class_no: c, missing: true })
  }
  return out
}

const yearRows = computed(() => [3, 2, 1, 0].flatMap(rowsForGrade))

const unsetGrades = computed(() => [3, 2, 1].filter((g) => classCountOf(stats.value, selectedYear.value, g) == null && (selectedGrade.value === 'ALL' || Number(selectedGrade.value) === g)))

const hiddenAccounts = computed(() => [3, 2, 1]
  .filter((g) => selectedGrade.value === 'ALL' || Number(selectedGrade.value) === g)
  .flatMap((g) => {
    const n = classCountOf(stats.value, selectedYear.value, g)
    return n == null ? [] : accountsOf(g).filter((a) => Number(a.class_no) > n)
  }))

const gradeCount = (g) => yearRows.value.filter((r) => Number(r.grade) === g).length
const gradeOptions = computed(() => [
  { value: 'ALL', label: '전체', count: yearRows.value.length },
  { value: 3, label: '3학년', count: gradeCount(3) },
  { value: 2, label: '2학년', count: gradeCount(2) },
  { value: 1, label: '1학년', count: gradeCount(1) },
  { value: 0, label: '졸업생', count: gradeCount(0) },
])

const selectedGradeLabel = computed(() => {
  if (selectedGrade.value === 'ALL') return '전체 학년'
  if (Number(selectedGrade.value) === 0) return '졸업생'
  return `${selectedGrade.value}학년`
})

const displayedClasses = computed(() => selectedGrade.value === 'ALL'
  ? yearRows.value
  : yearRows.value.filter((r) => Number(r.grade) === Number(selectedGrade.value)))

const exportRows = computed(() => displayedClasses.value.filter((r) => !r.missing))

function formatGradeName(grade) {
  const g = Number(grade) || 0
  return g === 0 ? '졸업생' : `${g}학년`
}

function getGradeBadgeClass(grade) {
  const g = Number(grade) || 0
  if (g === 3) return 'bg-blue-50 text-blue-700 border-blue-200'
  if (g === 2) return 'bg-indigo-50 text-indigo-700 border-indigo-200'
  if (g === 1) return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  return 'bg-slate-100 text-slate-700 border-slate-300'
}

// ── 데이터 로드 ──────────────────────────────────────────────
async function load() {
  try {
    const [cls, st, gc, pw] = await Promise.all([getClasses(), getGradeStats(), getGraduateMemberCounts(), getTeacherInitialPassword()])
    initialPassword.value = pw
    classes.value = cls
    stats.value = st
    gradCounts.value = gc
  } catch (e) {
    error.value = e.response?.data ?? e.message
  }
}

function onStatsSaved({ schoolYear } = {}) {
  if (schoolYear) selectedYear.value = schoolYear
  load()
}

// ── 편집 · 계정 만들기 ────────────────────────────────────────
function startEdit(row) {
  editing.value = { grade: row.grade, class_no: row.class_no, missing: !!row.missing }
  editTeacherName.value = row.missing ? '' : (row.teacher_name ?? '')
  editPassword.value = row.missing ? initialPassword.value : ''   // 새 계정은 초기 비밀번호로 채움
}

async function saveEdit(row) {
  const isNew = !!editing.value?.missing
  const g = Number(row.grade)
  const teacherNameInput = editTeacherName.value.trim() || (isNew ? (g === 0 ? '졸업생 담당' : `${g}학년 ${row.class_no}반 담임`) : '')
  if (!teacherNameInput) {
    error.value = '담임명을 입력해주세요.'
    return
  }
  const pw = editPassword.value.trim()
  if (isNew && pw.length < 4) {
    error.value = '새 계정의 초기 비밀번호를 4글자 이상 입력해주세요.'
    return
  }
  if (pw && pw.length < 4) {
    error.value = '비밀번호는 4글자 이상이어야 합니다.'
    return
  }
  saving.value = true
  error.value = ''
  try {
    await upsertClass(g, Number(row.class_no), { teacher_name: teacherNameInput, password: pw || undefined })
    editing.value = null
    await load()
  } catch (e) {
    error.value = e.response?.data ?? e.message
  } finally {
    saving.value = false
  }
}

// ── 계정 삭제 ────────────────────────────────────────────────
async function remove(row) {
  const label = Number(row.grade) === 0 ? '졸업생 학급' : `${row.grade}학년 ${row.class_no}반`
  if (!(await dialog.confirm({
    title: '교사 계정 삭제',
    message: `${label} 교사 계정(teacher_${row.grade}_${row.class_no})을 삭제하시겠습니까?\n모든 학년도에서 이 계정이 지워집니다. 반만 숨기려면 학년도별 학급 수를 줄이세요.`,
    confirmText: '삭제',
    level: 'danger',
    dangerNotice: '삭제된 교사 계정 정보는 복구할 수 없습니다.',
    finalConfirmText: '영구 삭제',
  }))) return

  saving.value = true
  error.value = ''
  try {
    await deleteClass(row.grade, row.class_no)
    await load()
  } catch (e) {
    error.value = e.response?.data ?? e.message
  } finally {
    saving.value = false
  }
}

// ── 엑셀 다운로드 (XLSX) ────────────────────────────────────
function dlExport() {
  try {
    const exportData = exportRows.value.map((r) => ({
      '학년도': `${selectedYear.value}학년도`,
      '학년': formatGradeName(r.grade),
      '반': Number(r.grade) === 0 ? '졸업생' : `${r.class_no}반`,
      '담임교사 성함': r.teacher_name || '담임교사',
      '교사 로그인 ID': `teacher_${r.grade}_${r.class_no}`,
      '시스템 등록 이메일': `teacher_${r.grade}_${r.class_no}@ggomrecommend.ggomcode`
    }))

    const ws = XLSX.utils.json_to_sheet(exportData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '학급현황')

    const gradeSuffix = selectedGrade.value === 'ALL'
      ? '전체학년'
      : (Number(selectedGrade.value) === 0 ? '졸업생' : `${selectedGrade.value}학년`)
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    XLSX.writeFile(wb, `학급현황_${selectedYear.value}학년도_${gradeSuffix}_${today}.xlsx`)
  } catch (e) {
    error.value = '엑셀 내보내기 중 오류가 발생했습니다: ' + e.message
  }
}

onMounted(load)
</script>
