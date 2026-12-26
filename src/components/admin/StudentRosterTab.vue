<template>
  <div class="px-4 py-8 sm:px-10">
    <header class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p class="m-0 mb-1 text-base text-slate-400">관리자</p>
        <h1 class="m-0 text-2xl font-semibold text-slate-800">학생 관리</h1>
      </div>
      <button type="button" :class="BTN_LINE" :disabled="isDownloading" @click="downloadAll">
        <Download :size="15" /> {{ isDownloading ? '만드는 중…' : '전체 명단 내려받기' }}
      </button>
    </header>

    <!-- 명단을 어느 학년도 기준으로 올리는지 -->
    <p class="m-0 mb-3 text-xs" :class="basis.warn ? 'font-semibold text-rose-700' : 'text-slate-500'">
      명단 기준: <b>{{ basis.text }}</b>
      <template v-if="basis.warn"> — ⚠ {{ basis.warn }}</template>
      <template v-else> · 명렬표와 석차연명부는 이 학년도의 학년·반·번호로 올립니다.</template>
    </p>

    <!-- 명단 올리는 세 가지 방법 -->
    <div class="mb-5 grid gap-3 md:grid-cols-3">
      <article class="rounded-2xl border border-purple-200 bg-purple-50/50 p-4">
        <h2 class="m-0 flex items-center gap-1.5 text-sm font-bold text-purple-800"><Users :size="16" /> 명렬표 (재학생 명단)</h2>
        <p class="m-0 mt-1 text-xs leading-relaxed text-slate-600">학년·반·번호·이름과 연락처. 양식을 받아 채운 뒤 올립니다.</p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button type="button" :class="BTN_SMALL" @click="downloadStudentRosterTemplate">양식 받기</button>
          <label :class="[BTN_SMALL, 'border-purple-300 text-purple-700']">
            {{ busyUpload === 'roster' ? '올리는 중…' : '파일 올리기' }}
            <input type="file" accept=".xlsx,.xls" class="hidden" :disabled="!!busyUpload" @change="pickRoster" />
          </label>
        </div>
      </article>

      <article class="rounded-2xl border border-blue-200 bg-blue-50/50 p-4">
        <h2 class="m-0 flex items-center gap-1.5 text-sm font-bold text-blue-800"><FileSpreadsheet :size="16" /> 석차연명부 (유니브)</h2>
        <p class="m-0 mt-1 text-xs leading-relaxed text-slate-600">학기별·전학년 석차등급을 한 번에 넣습니다. 올리기 전에 미리 보여 줍니다.</p>
        <label :class="[BTN_SMALL, 'mt-3 border-blue-300 text-blue-700']">
          파일 고르기
          <input type="file" accept=".xlsx,.xls" class="hidden" :disabled="!!busyUpload" @change="pickRankFile" />
        </label>
      </article>

      <article class="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
        <h2 class="m-0 flex items-center gap-1.5 text-sm font-bold text-emerald-800"><UserPlus :size="16" /> 한 명씩 추가</h2>
        <p class="m-0 mt-1 text-xs leading-relaxed text-slate-600">전학생이나 빠진 졸업생을 직접 넣습니다.</p>
        <button type="button" :class="[BTN_SMALL, 'mt-3 border-emerald-300 text-emerald-700']" @click="openAdd">학생 추가</button>
      </article>
    </div>

    <GuideFold class="mb-4" storage-key="student-roster" :title="GUIDE.title" :intro="GUIDE.intro" :items="GUIDE.items" />

    <KcueStudentAuthPanel class="mb-5" />
    <KcuePromotionRosterPanel class="mb-5" />

    <!-- 목록 조건 -->
    <div class="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-900/5">
      <div class="flex gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="학생 유형">
        <button
          v-for="opt in KIND_TABS"
          :key="String(opt.value)"
          type="button"
          role="tab"
          :aria-selected="kind === opt.value"
          class="cursor-pointer rounded-md border-0 px-3 py-1.5 text-sm font-semibold"
          :class="kind === opt.value ? 'bg-white text-blue-700 shadow-xs' : 'bg-transparent text-slate-500'"
          @click="kind = opt.value"
        >{{ opt.label }}</button>
      </div>
      <template v-if="kind !== 0">
        <select v-model="grade" :class="SELECT" aria-label="학년">
          <option :value="null">모든 학년</option>
          <option v-for="g in gradeChoices.grades" :key="g" :value="g">{{ g }}학년</option>
        </select>
        <select v-model="classNo" :class="SELECT" aria-label="반">
          <option :value="null">모든 반</option>
          <option v-for="c in classChoices" :key="c" :value="c">{{ c }}반</option>
        </select>
      </template>
      <label class="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
        <input v-model="perSemester" type="checkbox" class="size-4 accent-blue-600" /> 학기별 등급 보기
      </label>
      <span class="ml-auto text-sm text-slate-500">{{ page.total.toLocaleString() }}명</span>
    </div>

    <p v-if="problem" class="m-0 mb-3 text-base text-red-500">{{ problem }}</p>

    <!-- 학생 표 -->
    <div class="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-slate-900/5">
      <table class="w-full min-w-208 border-collapse text-left">
        <thead class="border-b border-slate-200 bg-slate-50 text-sm text-slate-600">
          <tr>
            <th class="px-4 py-3 font-semibold">학번</th>
            <th class="px-4 py-3 font-semibold">이름</th>
            <th class="px-4 py-3 font-semibold">소속</th>
            <template v-if="perSemester">
              <th v-for="col in GRADE_COLUMNS" :key="col.key" class="px-2 py-3 text-center text-xs font-bold" :class="col.headClass">{{ col.label }}</th>
            </template>
            <th v-else class="px-4 py-3 font-semibold">전학년 등급</th>
            <th class="px-4 py-3 text-right font-semibold"><span class="sr-only">관리</span></th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="s in page.rows" :key="s.id" class="hover:bg-slate-50">
            <td class="px-4 py-2.5 font-mono text-sm font-semibold text-blue-600">{{ s.student_code }}</td>
            <td class="px-4 py-2.5 text-base font-medium text-slate-800">{{ s.name }}</td>
            <td class="px-4 py-2.5 text-sm text-slate-600">
              <span class="mr-1.5 rounded px-1.5 py-0.5 text-xs font-bold" :class="s.is_enrolled ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-500'">{{ s.is_enrolled ? '재학' : '졸업' }}</span>
              {{ placeOf(s) }}
            </td>
            <template v-if="perSemester">
              <td v-for="col in GRADE_COLUMNS" :key="col.key" class="px-2 py-2.5 text-center font-mono text-xs" :class="col.cellClass">{{ s[col.key] || '-' }}</td>
            </template>
            <td v-else class="px-4 py-2.5">
              <span v-if="s.gpa_overall != null" class="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-sm font-semibold text-blue-700">{{ s.gpa_overall }}</span>
              <span v-else class="text-slate-300">-</span>
            </td>
            <td class="whitespace-nowrap px-4 py-2.5 text-right">
              <button type="button" class="cursor-pointer rounded-md border-0 bg-transparent p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600" title="고치기" @click="openEdit(s)"><Pencil :size="15" /></button>
              <button type="button" class="cursor-pointer rounded-md border-0 bg-transparent p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600" title="삭제" @click="removeStudent(s)"><Trash2 :size="15" /></button>
            </td>
          </tr>
          <tr v-if="!page.rows.length">
            <td :colspan="perSemester ? GRADE_COLUMNS.length + 4 : 5" class="px-5 py-12 text-center text-base text-slate-400">
              {{ isLoading ? '불러오는 중…' : '학생이 없습니다. 위에서 석차연명부를 올리면 명단과 성적이 한 번에 들어옵니다.' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <nav v-if="pageCount > 1" class="mt-4 flex items-center justify-center gap-3 text-sm text-slate-500" aria-label="쪽">
      <button type="button" :class="BTN_LINE" :disabled="page.page <= 1" @click="fetchStudents(page.page - 1)">이전</button>
      {{ page.page }} / {{ pageCount }}
      <button type="button" :class="BTN_LINE" :disabled="page.page >= pageCount" @click="fetchStudents(page.page + 1)">다음</button>
    </nav>

    <!-- 위험한 작업 -->
    <section class="mt-10 rounded-2xl border border-red-200 bg-red-50/40 p-4">
      <h2 class="m-0 text-sm font-bold text-red-700">위험한 작업</h2>
      <div class="mt-2 flex flex-wrap items-center justify-between gap-3">
        <p class="m-0 text-xs text-red-800">학생 명단과 학기별 성적을 모두 지웁니다. 지우기 전에 {{ archiveYear }}대입 보관함에 자동으로 보관합니다.</p>
        <button type="button" class="cursor-pointer rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-40" :disabled="resetting" @click="resetEverything">
          {{ resetting ? '지우는 중…' : '명단·성적 모두 지우기' }}
        </button>
      </div>
    </section>

    <!-- 학생 추가 / 고치기 창 -->
    <Teleport to="body">
      <div v-if="form" class="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4 backdrop-blur-xs" role="dialog" aria-modal="true">
        <form class="flex max-h-vh-90 w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" @submit.prevent="saveForm">
          <div class="border-b border-slate-200 bg-slate-50 px-6 py-4">
            <h3 class="m-0 text-lg font-bold text-slate-900">{{ form.mode === 'add' ? '학생 추가' : '학생 정보 고치기' }}</h3>
            <p v-if="form.mode === 'edit'" class="m-0 mt-0.5 text-xs text-slate-500">{{ form.name }} ({{ form.student_code }})</p>
          </div>

          <div class="space-y-4 overflow-y-auto p-6">
            <div v-if="form.mode === 'add'" class="flex gap-4 text-base text-slate-600">
              <label v-for="t in ['enrolled', 'graduated']" :key="t" class="flex cursor-pointer items-center gap-1.5">
                <input v-model="form.type" type="radio" :value="t" class="accent-blue-600" /> {{ t === 'enrolled' ? '재학생' : '졸업생' }}
              </label>
            </div>

            <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <template v-if="form.mode === 'edit' || form.type === 'enrolled'">
                <label v-for="f in PLACE_FIELDS" :key="f.key" :class="LABEL">{{ f.label }}
                  <input v-model.number="form[f.key]" type="number" min="1" :max="f.max" :class="INPUT" />
                </label>
              </template>
              <template v-else>
                <label :class="LABEL">졸업연도<input v-model.number="form.grad_year" type="number" placeholder="2025" :class="INPUT" /></label>
                <label :class="LABEL">학번 5자리<input v-model="form.student_code" type="text" placeholder="30105" :class="INPUT" /></label>
              </template>
              <label :class="[LABEL, 'col-span-2 sm:col-span-1']">이름<input v-model="form.name" type="text" :class="INPUT" /></label>
            </div>

            <template v-if="form.mode === 'add'">
              <div class="grid grid-cols-2 gap-3">
                <label :class="LABEL">학생 전화<input v-model="form.student_phone" type="tel" placeholder="숫자만" :class="INPUT" /></label>
                <label :class="LABEL">보호자 전화<input v-model="form.parent_phone" type="tel" placeholder="숫자만" :class="INPUT" /></label>
              </div>
            </template>

            <template v-else>
              <label :class="LABEL">학번<input v-model="form.student_code" type="text" :class="INPUT" /></label>
              <label :class="LABEL">전학년 석차등급<input v-model="form.gpa_overall" type="text" inputmode="decimal" placeholder="예: 1.85" :class="[INPUT, 'font-semibold text-blue-700']" /></label>
              <fieldset class="m-0 rounded-xl border border-slate-200 p-3">
                <legend class="px-1 text-xs font-bold text-slate-600">학기별 석차등급</legend>
                <div class="grid grid-cols-3 gap-2">
                  <label v-for="col in SEMESTER_COLUMNS" :key="col.key" class="text-xs" :class="col.total ? 'font-bold text-blue-700' : 'text-slate-500'">{{ col.label }}
                    <input v-model="form[col.key]" type="text" inputmode="decimal" class="mt-0.5 box-border w-full rounded border px-1.5 py-1 text-center font-mono text-sm" :class="col.total ? 'border-blue-300 bg-blue-50/50' : 'border-slate-300'" />
                  </label>
                </div>
              </fieldset>
            </template>

            <p v-if="formProblem" class="m-0 text-sm font-medium text-red-500">{{ formProblem }}</p>
          </div>

          <div class="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
            <button type="button" :class="BTN_LINE" :disabled="isSaving" @click="form = null">취소</button>
            <button type="submit" class="cursor-pointer rounded-lg border-0 bg-blue-600 px-5 py-2 text-base font-semibold text-white hover:bg-blue-700 disabled:opacity-50" :disabled="isSaving">{{ isSaving ? '저장 중…' : '저장' }}</button>
          </div>
        </form>
      </div>
    </Teleport>

    <!-- 석차연명부 미리보기 창 -->
    <Teleport to="body">
      <div v-if="rankPreview" class="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4 backdrop-blur-xs" role="dialog" aria-modal="true">
        <section class="flex max-h-vh-90 w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div class="border-b border-slate-200 bg-slate-50 px-6 py-4">
            <h3 class="m-0 text-lg font-bold text-slate-900">석차연명부 미리보기</h3>
            <p class="m-0 mt-0.5 text-xs text-slate-500">{{ rankPreview.file.name }} · 모두 {{ rankPreview.total }}줄</p>
          </div>
          <div class="space-y-3 overflow-y-auto p-6">
            <p v-if="rankPreview.info" class="m-0 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">{{ rankPreview.info }}</p>
            <table class="w-full border-collapse overflow-hidden rounded-xl text-left text-sm ring-1 ring-slate-200">
              <thead class="bg-slate-50 text-slate-600">
                <tr><th v-for="h in PREVIEW_HEAD" :key="h" class="px-3 py-2 font-semibold">{{ h }}</th></tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                <tr v-for="(r, i) in rankPreview.rows" :key="i"><td v-for="(v, j) in r" :key="j" class="px-3 py-1.5">{{ v }}</td></tr>
              </tbody>
            </table>
            <p class="m-0 text-xs text-slate-400">앞쪽 {{ rankPreview.rows.length }}줄만 보여 줍니다.</p>
          </div>
          <div class="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
            <button type="button" :class="BTN_LINE" :disabled="busyUpload === 'rank'" @click="rankPreview = null">취소</button>
            <button type="button" class="cursor-pointer rounded-lg border-0 bg-blue-600 px-5 py-2 text-base font-semibold text-white hover:bg-blue-700 disabled:opacity-50" :disabled="busyUpload === 'rank'" @click="applyRankFile">
              {{ busyUpload === 'rank' ? '넣는 중…' : '명단과 성적 넣기' }}
            </button>
          </div>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { saveFile } from '../../utils/saveFile.js'
import { ref, computed, watch, onMounted } from 'vue'
import { Download, FileSpreadsheet, Users, UserPlus, Pencil, Trash2 } from 'lucide-vue-next'
import {
  listStudentsPage, listGradeChoices, buildStudentWorkbook,
  addCurrentStudent, addAlumnus, updateStudent, dropStudent,
  dryRunUnivSheet, applyUnivSheet, checkUnivImportNameChanges,
  importStudentRosterExcel, downloadStudentRosterTemplate, resetAllStudentAndGradeData } from '../../api/selectionDesk.js'
import { getDefaultArchiveYear } from '../../api/yearArchiveApi.js'
import { lastPromotionRun } from '../../api/kcueSchoolApi'
import { getSeniorSchoolYear } from '../../utils/academicYear'
import GuideFold from '../common/GuideFold.vue'
import KcueStudentAuthPanel from './KcueStudentAuthPanel.vue'
import KcuePromotionRosterPanel from './KcuePromotionRosterPanel.vue'
import { popup } from '../common/popup.js'
import { confirmNameChanges } from './nameChangeConfirm.js'

// ── 모양 ──
const BTN_LINE = 'flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40'
const BTN_SMALL = 'inline-flex cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50'
const SELECT = 'rounded-lg border border-slate-200 bg-white py-2 pl-3 pr-8 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400'
const LABEL = 'block text-xs font-bold text-slate-600'
const INPUT = 'mt-1 box-border w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base font-normal focus:outline-none focus:ring-2 focus:ring-blue-400'

const GUIDE = {
  title: '도움말 — 학생 관리',
  intro: '학생 명단과 내신 석차등급을 넣고 고치는 곳입니다.',
  items: [
    '유니브에서 받은 석차연명부 엑셀 하나면 명단과 학기별·전학년 등급이 함께 들어와 가장 빠릅니다.',
    '연락처까지 넣으려면 명렬표 양식을 받아 채워 올리세요.',
    '\'학기별 등급 보기\'를 켜면 1-1부터 3-2까지 학기별 등급이 표에 보입니다.',
    { text: '같은 학번인데 이름이 바뀐 학생이 있으면 올리기 전에 확인을 받습니다.', warn: true },
  ],
}

const KIND_TABS = [
  { value: null, label: '전체' },
  { value: 1, label: '재학생' },
  { value: 0, label: '졸업생' },
]
const PLACE_FIELDS = [
  { key: 'grade', label: '학년', max: 3 },
  { key: 'class_no', label: '반' },
  { key: 'seq_no', label: '번호' },
]
// 학기별 등급 칸: 학년마다 1학기, 2학기, 학년 전체
const SEMESTER_COLUMNS = [1, 2, 3].flatMap((y) => [
  { key: `gpa_${y}_1`, label: `${y}-1` },
  { key: `gpa_${y}_2`, label: `${y}-2` },
  { key: `gpa_${y}_all`, label: `${y}학년`, total: true },
])
const GRADE_COLUMNS = [
  ...SEMESTER_COLUMNS.map((c) => ({
    ...c,
    headClass: c.total ? 'bg-blue-100 text-blue-700' : 'bg-blue-50',
    cellClass: c.total ? 'bg-blue-50 font-bold text-blue-700' : 'bg-slate-50',
  })),
  { key: 'gpa_overall', label: '전학년', headClass: 'bg-amber-100 text-amber-800', cellClass: 'bg-amber-50 font-bold text-amber-800' },
]
const PREVIEW_HEAD = ['학년', '반', '번호', '이름', '석차', '석차등급']
const PER_PAGE = 100

const archiveYear = getDefaultArchiveYear()
const errorText = (e) => e?.message || '문제가 생겼습니다.'

// ── 목록 ──
const kind = ref(null)
const grade = ref(null)
const classNo = ref(null)
const perSemester = ref(false)
const page = ref({ rows: [], total: 0, page: 1, per_page: PER_PAGE })
const gradeChoices = ref({ grades: [], per_grade: {} })
const isLoading = ref(false)
const problem = ref('')

const pageCount = computed(() => Math.max(1, Math.ceil(page.value.total / (page.value.per_page || PER_PAGE))))
const classChoices = computed(() => {
  const byGrade = gradeChoices.value?.per_grade || {}
  if (grade.value) return byGrade[String(grade.value)] || []
  return [...new Set(Object.values(byGrade).flat())].sort((a, b) => a - b)
})

const placeOf = (s) => (s.grade ? `${s.grade}학년 ${s.class_no}반 ${s.seq_no || s.student_no}번` : s.grad_year ? `${s.grad_year}년 졸업` : '')

async function fetchStudents(n = 1) {
  isLoading.value = true
  problem.value = ''
  try {
    const q = { page: n, per_page: PER_PAGE }
    if (kind.value !== null) q.is_enrolled = kind.value
    if (kind.value !== 0 && grade.value) q.grade = grade.value
    if (kind.value !== 0 && classNo.value) q.class_no = classNo.value
    page.value = await listStudentsPage(q)
  } catch (e) {
    problem.value = errorText(e)
  } finally {
    isLoading.value = false
  }
}
async function fetchGradeChoices() {
  try { gradeChoices.value = await listGradeChoices() } catch { /* 없으면 빈 목록 */ }
}
const refreshAll = () => Promise.all([fetchStudents(), fetchGradeChoices()])

watch(grade, () => { classNo.value = null })
watch([kind, grade, classNo], () => fetchStudents())

// ── 명단 기준 학년도: 마지막 진급 실행 ──
const promotion = ref(null)
const basis = computed(() => {
  const now = getSeniorSchoolYear()
  const run = promotion.value && !promotion.value.undone_at ? promotion.value : null
  const y = Number(run?.new_year)
  if (!y) return { text: `${now}학년도 (진급 실행 기록 없음)`, warn: '' }
  const d = new Date(run.created_at)
  const when = Number.isNaN(d.getTime()) ? '' : ` · ${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} 진급 실행`
  return { text: `${y}학년도${when}`, warn: y < now ? `지금은 ${now}학년도입니다. 새 명단을 올리기 전에 아래 진급 실행을 먼저 하세요.` : '' }
})

// ── 파일 올리기 ──
const busyUpload = ref('') // '' | 'roster' | 'rank'
const rankPreview = ref(null)

function takeFile(evt) {
  const [file] = evt.target.files ?? []
  evt.target.value = ''
  return file
}

async function pickRoster(evt) {
  const file = takeFile(evt)
  if (!file) return
  busyUpload.value = 'roster'
  try {
    let res = await importStudentRosterExcel(file)
    if (res.needsConfirm) {
      busyUpload.value = ''
      if (!(await confirmNameChanges(res.changed, '명렬표'))) return
      busyUpload.value = 'roster'
      res = await importStudentRosterExcel(file, { confirmNameChange: true })
    }
    await refreshAll()
    busyUpload.value = ''
    const cleared = res.gradesCleared ? `\n이름이 바뀐 ${res.gradesCleared}명의 내신 등급은 비웠습니다.` : ''
    await popup.tell({ title: '명렬표를 넣었습니다', message: `재학생 ${res.count || 0}명을 반영했습니다.${cleared}` })
  } catch (e) {
    await popup.tell({ title: '명렬표를 넣지 못했습니다', message: errorText(e), tone: 'fail' })
  } finally {
    busyUpload.value = ''
  }
}

async function pickRankFile(evt) {
  const file = takeFile(evt)
  if (!file) return
  try {
    const p = await dryRunUnivSheet(null, file)
    rankPreview.value = { file, info: p.sheet_head, rows: p.preview || [], total: p.total || 0 }
  } catch (e) {
    await popup.tell({ title: '파일을 읽지 못했습니다', message: errorText(e), tone: 'fail' })
  }
}

async function applyRankFile() {
  const { file } = rankPreview.value
  busyUpload.value = 'rank'
  try {
    const changed = await checkUnivImportNameChanges(file)
    if (changed.length && !(await confirmNameChanges(changed, '석차연명부'))) return
    await applyUnivSheet(null, file)
    rankPreview.value = null
    await refreshAll()
    await popup.tell({ title: '석차연명부를 넣었습니다', message: '학생 명단과 석차등급을 반영했습니다.' })
  } catch (e) {
    await popup.tell({ title: '넣지 못했습니다', message: errorText(e), tone: 'fail' })
  } finally {
    busyUpload.value = ''
  }
}

// ── 추가 / 고치기 창 ──
const form = ref(null)
const formProblem = ref('')
const isSaving = ref(false)

function openAdd() {
  formProblem.value = ''
  form.value = { mode: 'add', type: 'enrolled', grade: null, class_no: null, seq_no: null, grad_year: null, student_code: '', name: '', student_phone: '', parent_phone: '' }
}

function openEdit(s) {
  formProblem.value = ''
  const grades = Object.fromEntries(SEMESTER_COLUMNS.map((c) => [c.key, s[c.key] || '']))
  form.value = {
    mode: 'edit',
    id: s.id,
    student_code: s.student_code || '',
    name: s.name || '',
    is_enrolled: s.is_enrolled !== false,
    grade: s.grade || null,
    class_no: s.class_no || null,
    seq_no: s.seq_no || s.student_no || null,
    grad_year: s.grad_year || null,
    gpa_overall: s.gpa_overall ?? '',
    ...grades,
  }
}

function missingFields(f) {
  if (f.mode === 'edit') return ''
  if (f.type === 'enrolled') return f.grade && f.class_no && f.seq_no && f.name.trim() ? '' : '학년, 반, 번호, 이름을 모두 적어 주세요.'
  return f.grad_year && f.student_code.trim() && f.name.trim() ? '' : '졸업연도, 학번, 이름을 모두 적어 주세요.'
}

async function saveForm() {
  const f = form.value
  formProblem.value = missingFields(f)
  if (formProblem.value) return
  isSaving.value = true
  try {
    if (f.mode === 'add' && f.type === 'enrolled') {
      await addCurrentStudent({ grade: f.grade, class_no: f.class_no, seq_no: f.seq_no, name: f.name.trim(), student_phone: f.student_phone, parent_phone: f.parent_phone })
    } else if (f.mode === 'add') {
      await addAlumnus({ grad_year: f.grad_year, student_code: f.student_code.trim(), name: f.name.trim(), student_phone: f.student_phone, parent_phone: f.parent_phone })
    } else {
      const overall = f.gpa_overall === '' || f.gpa_overall == null ? null : parseFloat(f.gpa_overall)
      await updateStudent(f.id, {
        student_code: f.student_code,
        name: f.name,
        is_enrolled: f.is_enrolled,
        grade: f.grade,
        class_no: f.class_no,
        seq_no: f.seq_no,
        grad_year: f.grad_year,
        gpa_overall: overall,
        ...Object.fromEntries(SEMESTER_COLUMNS.map((c) => [c.key, f[c.key]])),
      })
    }
    const keepPage = f.mode === 'edit' ? page.value.page : 1
    form.value = null
    await Promise.all([fetchStudents(keepPage), fetchGradeChoices()])
  } catch (e) {
    formProblem.value = errorText(e)
  } finally {
    isSaving.value = false
  }
}

async function removeStudent(st) {
  const ok = await popup.ask({
    title: '학생 삭제',
    message: `${st.name}(${st.student_code}) 학생을 지울까요?`,
    yes: '삭제',
    tone: 'destructive',
    consequence: '지운 학생 정보는 되살릴 수 없습니다.',
    lastYes: '네, 지웁니다',
  })
  if (!ok) return
  try {
    await dropStudent(st.id)
    await fetchStudents(page.value.page)
  } catch (e) {
    problem.value = errorText(e)
  }
}

// ── 전체 지우기 ──
const resetting = ref(false)
async function resetEverything() {
  const ok = await popup.ask({
    title: '명단과 성적 모두 지우기',
    message: `학생 명단과 학기별 내신 성적을 모두 지웁니다.\n지우기 전에 학교장추천·농어촌 자료를 ${archiveYear}대입 보관함에 보관하며, 보관에 실패하면 지우지 않습니다.`,
    yes: '모두 지우기',
    tone: 'destructive',
    consequence: '되돌릴 수 없습니다. 저장된 학생 명단과 성적이 모두 사라집니다.',
    lastYes: '네, 지웁니다',
  })
  if (!ok) return
  resetting.value = true
  try {
    await resetAllStudentAndGradeData()
    await refreshAll()
    await popup.tell({ title: '지웠습니다', message: '학생 명단과 성적을 모두 지웠습니다.' })
  } catch (e) {
    await popup.tell({ title: '지우지 못했습니다', message: errorText(e), tone: 'fail' })
  } finally {
    resetting.value = false
  }
}

// ── 전체 명단 내려받기 ──
const isDownloading = ref(false)
async function downloadAll() {
  isDownloading.value = true
  try {
    const { data } = await buildStudentWorkbook()
    saveFile(data, `학생명단_${new Date().toISOString().slice(0, 10).replaceAll('-', '')}.xlsx`)
  } catch (e) {
    problem.value = errorText(e)
  } finally {
    isDownloading.value = false
  }
}

onMounted(async () => {
  refreshAll()
  try { promotion.value = await lastPromotionRun() } catch { promotion.value = null }
})
</script>
