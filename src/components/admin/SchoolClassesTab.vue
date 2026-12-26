<template>
  <div class="px-4 py-8 sm:px-10">
    <header class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p class="m-0 mb-1 text-xs font-bold text-slate-400">통합 시스템 설정</p>
        <h1 class="m-0 text-2xl font-bold tracking-tight text-slate-900">학교 설정</h1>
      </div>
      <button
        type="button"
        class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-2xs hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        :disabled="!existingAccounts.length"
        @click="downloadList"
      >
        <FileSpreadsheet :size="16" class="text-emerald-600" />
        보이는 학급 목록 내려받기
      </button>
    </header>

    <GuideFold class="mb-5" storage-key="school-classes" :title="GUIDE.title" :intro="GUIDE.intro" :items="GUIDE.items" />

    <!-- 학교 이름·시스템 명칭·가입코드 -->
    <SchoolBasicSettings />

    <!-- 학년도별 학급 수·학생 수 (저장하면 반과 교사 계정이 생김) -->
    <SchoolGradeStatsPanel class="mb-5" @saved="afterStatsSaved" @password-changed="(v) => { starterPassword = v }" />

    <!-- 학년도 · 학년 -->
    <div class="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
      <label class="flex items-center gap-2 text-sm font-bold text-slate-700">
        <CalendarDays :size="17" class="text-blue-600" />
        학년도
        <select
          v-model.number="year"
          class="cursor-pointer rounded-lg border border-slate-300 bg-slate-50 py-2 pl-3 pr-8 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option v-for="y in years" :key="y" :value="y">{{ y }}학년도{{ y === currentYear ? ' (지금)' : '' }}</option>
        </select>
      </label>

      <div class="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="학년">
        <button
          v-for="t in gradeTabs"
          :key="t.key"
          type="button"
          role="tab"
          :aria-selected="gradeView === t.key"
          class="cursor-pointer rounded-md border-0 px-3 py-1.5 text-xs font-semibold"
          :class="gradeView === t.key ? 'bg-white text-blue-700 shadow-xs' : 'bg-transparent text-slate-500 hover:text-slate-800'"
          @click="gradeView = t.key"
        >{{ t.label }} <span class="ml-0.5 text-slate-400">{{ t.count }}</span></button>
      </div>

      <p class="m-0 ml-auto text-xs text-slate-600">
        새 교사 계정 처음 비밀번호
        <b v-if="starterPassword" class="ml-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-blue-700">{{ starterPassword }}</b>
        <span v-else class="ml-1 font-bold text-amber-600">아직 없음 (위 표에서 정하기)</span>
      </p>
    </div>

    <p v-if="problem" class="m-0 mb-4 flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700">
      {{ problem }}
      <button type="button" class="cursor-pointer border-0 bg-transparent font-bold text-rose-500" aria-label="닫기" @click="problem = ''">✕</button>
    </p>

    <!-- 학년별 학급 카드 -->
    <section v-for="block in visibleBlocks" :key="block.grade" class="mb-6">
      <h2 class="m-0 mb-2.5 flex items-center gap-2 text-sm font-bold text-slate-800">
        <span class="inline-block size-2.5 rounded-full" :class="GRADE_DOT[block.grade]"></span>
        {{ block.title }}
        <span class="font-normal text-slate-400">{{ block.cells.length }}개</span>
      </h2>

      <div v-if="block.cells.length" class="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2.5">
        <button
          v-for="cell in block.cells"
          :key="cell.key"
          type="button"
          class="flex cursor-pointer flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors"
          :class="cell.missing ? 'border-dashed border-amber-300 bg-amber-50/40 hover:bg-amber-50' : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50/40'"
          @click="openEditor(cell)"
        >
          <span class="text-base font-bold text-slate-900">{{ cell.name }}</span>
          <span v-if="cell.missing" class="text-xs font-semibold text-amber-700">계정 없음 · 눌러서 만들기</span>
          <span v-else class="flex items-center gap-1 text-sm text-slate-700"><User :size="13" class="text-slate-400" />{{ cell.teacher }}</span>
          <code class="font-mono text-11 text-slate-400">{{ cell.login }}</code>
          <span v-if="cell.grade === 0" class="text-11 text-slate-500">로그인한 졸업생 {{ gradMembers[year + 1] || 0 }}명</span>
        </button>
      </div>
      <p v-else class="m-0 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-400">
        {{ year }}학년도 {{ block.title }} 학급이 없습니다. 위 학급 수 표에 학급 수를 넣고 저장하세요.
      </p>
    </section>

    <div v-if="notes.length" class="space-y-0.5 text-11 text-slate-500">
      <p v-for="n in notes" :key="n.text" class="m-0" :class="n.warn ? 'text-amber-700' : ''">{{ n.text }}</p>
    </div>

    <!-- 학급 계정 편집 창 -->
    <Teleport to="body">
      <div v-if="editor" class="fixed inset-0 z-70 grid place-items-center bg-slate-900/40 px-4" role="dialog" aria-modal="true" @keydown.esc="closeEditor">
        <form class="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" @submit.prevent="saveEditor">
          <h3 class="m-0 text-lg font-bold text-slate-900">{{ editor.name }} {{ editor.missing ? '계정 만들기' : '계정' }}</h3>
          <p class="m-0 mt-1 font-mono text-xs text-slate-400">{{ editor.login }}</p>

          <label class="mt-5 block text-sm font-semibold text-slate-600">
            담임 선생님 이름
            <input v-model="editor.teacher" type="text" :placeholder="defaultTeacherName(editor)" class="mt-1 box-border w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
          </label>
          <label class="mt-3 block text-sm font-semibold text-slate-600">
            {{ editor.missing ? '처음 비밀번호 (4자 이상)' : '새 비밀번호 (바꿀 때만)' }}
            <input v-model="editor.password" :type="editor.missing ? 'text' : 'password'" autocomplete="new-password" class="mt-1 box-border w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
          </label>
          <p v-if="editorProblem" class="m-0 mt-3 text-sm text-rose-600">{{ editorProblem }}</p>

          <div class="mt-6 flex items-center gap-2">
            <button v-if="!editor.missing" type="button" class="cursor-pointer rounded-lg border border-rose-200 bg-white px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50" :disabled="busy" @click="deleteAccount">계정 삭제</button>
            <span class="flex-1"></span>
            <button type="button" class="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-slate-50" :disabled="busy" @click="closeEditor">닫기</button>
            <button type="submit" class="cursor-pointer rounded-lg border-0 bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50" :disabled="busy">
              {{ busy ? '저장 중…' : editor.missing ? '만들기' : '저장' }}
            </button>
          </div>
        </form>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
// 관리자 > 학교 설정
//  · 학급(=교사 계정)은 학년·반마다 하나이고 학년도와 무관. 화면에는 고른 학년도의 학급 수만큼만 보인다
//  · 졸업생 학급은 하나(0학년 0반). 졸업생은 로그인할 때 서버가 그 대입 학년도 졸업생 학급에 넣는다
import { ref, computed, onMounted } from 'vue'
import { listClassRooms, saveClassRoom, removeClassRoom } from '../../api/selectionDesk.js'
import { getGradeStats, classCountOf, getGraduateMemberCounts, getTeacherInitialPassword } from '../../api/schoolClassesApi'
import { getSeniorSchoolYear } from '../../utils/academicYear'
import GuideFold from '../common/GuideFold.vue'
import SchoolBasicSettings from './SchoolBasicSettings.vue'
import SchoolGradeStatsPanel from './SchoolGradeStatsPanel.vue'
import { popup } from '../common/popup.js'
import { FileSpreadsheet, CalendarDays, User } from 'lucide-vue-next'

const GUIDE = {
  title: '도움말 — 학교 설정',
  intro: '학교 이름·가입코드, 학년도별 학급 수와 학생 수, 반마다 하나씩 있는 담임 계정을 관리합니다.',
  items: [
    '학년도별 학급 수 표에 학급 수를 넣고 저장하면 그 학년도의 반이 생기고, 아직 계정이 없는 반은 담임 계정(teacher_학년_반)이 자동으로 만들어집니다.',
    '아래 카드는 고른 학년도의 학급 수만큼 보입니다. 학급 수가 줄면 남는 반은 그 학년도에서만 안 보입니다.',
    '카드를 누르면 담임 이름과 비밀번호를 바꾸거나 계정을 만들 수 있습니다.',
    '졸업생 학급은 하나뿐입니다. 졸업생이 추천 기간에 로그인하면 그 대입 연도 졸업생 학급에 자동으로 들어갑니다.',
    { text: '담임 계정은 모든 학년도가 함께 쓰므로, 지우면 모든 학년도에서 사라집니다.', warn: true },
  ],
}

const GRADES = [3, 2, 1, 0]
const GRADE_DOT = { 3: 'bg-blue-500', 2: 'bg-indigo-500', 1: 'bg-emerald-500', 0: 'bg-slate-400' }
const MIN_PASSWORD = 4

const currentYear = getSeniorSchoolYear()
const year = ref(currentYear)
const gradeView = ref('all')

const accounts = ref([])     // [{ grade, class_no, teacher_name }]
const yearStats = ref([])    // 학년도별 학급 수
const gradMembers = ref({})  // 대입 학년도 → 로그인한 졸업생 수
const starterPassword = ref('')
const problem = ref('')
const busy = ref(false)

const gradeTitle = (g) => (g === 0 ? '졸업생' : `${g}학년`)
const loginOf = (g, c) => `teacher_${g}_${c}`
const defaultTeacherName = (cell) => (cell.grade === 0 ? '졸업생 담당' : `${cell.grade}학년 ${cell.classNo}반 담임`)

const years = computed(() => {
  const set = new Set([currentYear, ...yearStats.value.map((s) => Number(s.school_year))])
  return [...set].filter(Boolean).sort((a, b) => b - a)
})

function makeCell(grade, classNo, acc) {
  return {
    key: `${grade}-${classNo}`,
    grade,
    classNo,
    name: grade === 0 ? `${year.value + 1}대입 졸업생` : `${grade}학년 ${classNo}반`,
    teacher: acc?.teacher_name || '담임 선생님',
    login: loginOf(grade, classNo),
    missing: !acc,
  }
}

function accountsIn(grade) {
  return accounts.value.filter((a) => (Number(a.grade) || 0) === grade).sort((a, b) => Number(a.class_no) - Number(b.class_no))
}

// 한 학년의 카드: 학급 수가 정해져 있으면 1반부터 그 수까지(없는 계정은 빈 카드), 안 정해졌으면 있는 계정 전부
function cellsOf(grade) {
  const own = accountsIn(grade)
  if (grade === 0) return own.length ? own.map((a) => makeCell(0, Number(a.class_no), a)) : [makeCell(0, 0, null)]
  const count = classCountOf(yearStats.value, year.value, grade)
  if (count == null) return own.map((a) => makeCell(grade, Number(a.class_no), a))
  return Array.from({ length: count }, (_, i) => makeCell(grade, i + 1, own.find((a) => Number(a.class_no) === i + 1)))
}

const blocks = computed(() => GRADES.map((g) => ({ grade: g, title: gradeTitle(g), cells: cellsOf(g) })))
const visibleBlocks = computed(() => (gradeView.value === 'all' ? blocks.value : blocks.value.filter((b) => String(b.grade) === gradeView.value)))
const gradeTabs = computed(() => [
  { key: 'all', label: '전체', count: blocks.value.reduce((n, b) => n + b.cells.length, 0) },
  ...blocks.value.map((b) => ({ key: String(b.grade), label: b.title, count: b.cells.length })),
])
const existingAccounts = computed(() => visibleBlocks.value.flatMap((b) => b.cells).filter((c) => !c.missing))

// 아래 안내: 학급 수가 없는 학년, 학급 수보다 번호가 큰 계정
const notes = computed(() => {
  const shown = visibleBlocks.value.map((b) => b.grade).filter((g) => g !== 0)
  const out = []
  const unset = shown.filter((g) => classCountOf(yearStats.value, year.value, g) == null)
  if (unset.length) out.push({ warn: true, text: `⚠️ ${year.value}학년도 ${unset.map(gradeTitle).join(', ')} 학급 수가 없어 등록된 반을 모두 보여 줍니다.` })
  const extra = shown.flatMap((g) => {
    const count = classCountOf(yearStats.value, year.value, g)
    return count == null ? [] : accountsIn(g).filter((a) => Number(a.class_no) > count).map((a) => `${g}-${a.class_no}`)
  })
  if (extra.length) out.push({ warn: false, text: `이 학년도에는 안 보이는 계정 (학급 수보다 큰 반): ${extra.join(', ')}` })
  return out
})

const errorText = (e) => e?.message || String(e)

async function refresh() {
  try {
    const [acc, st, gm, pw] = await Promise.all([listClassRooms(), getGradeStats(), getGraduateMemberCounts(), getTeacherInitialPassword()])
    accounts.value = acc
    yearStats.value = st
    gradMembers.value = gm
    starterPassword.value = pw
  } catch (e) {
    problem.value = errorText(e)
  }
}

function afterStatsSaved({ schoolYear } = {}) {
  if (schoolYear) year.value = schoolYear
  refresh()
}

// ── 편집 창 ──
const editor = ref(null)
const editorProblem = ref('')

function openEditor(cell) {
  editorProblem.value = ''
  editor.value = {
    ...cell,
    teacher: cell.missing ? '' : accountsIn(cell.grade).find((a) => Number(a.class_no) === cell.classNo)?.teacher_name || '',
    password: cell.missing ? starterPassword.value : '',
  }
}
function closeEditor() {
  if (!busy.value) editor.value = null
}

async function saveEditor() {
  const ed = editor.value
  const teacher = ed.teacher.trim() || (ed.missing ? defaultTeacherName(ed) : '')
  const password = ed.password.trim()
  if (!teacher) {
    editorProblem.value = '담임 선생님 이름을 적어 주세요.'
    return
  }
  if ((ed.missing || password) && password.length < MIN_PASSWORD) {
    editorProblem.value = `비밀번호는 ${MIN_PASSWORD}글자 이상이어야 합니다.`
    return
  }
  busy.value = true
  try {
    await saveClassRoom(ed.grade, ed.classNo, { teacher_name: teacher, password: password || undefined })
    editor.value = null
    await refresh()
  } catch (e) {
    editorProblem.value = errorText(e)
  } finally {
    busy.value = false
  }
}

async function deleteAccount() {
  const ed = editor.value
  const ok = await popup.ask({
    title: '담임 계정 삭제',
    message: `${ed.name} 담임 계정(${ed.login})을 지울까요?\n모든 학년도에서 이 계정이 사라집니다. 이 학년도에서만 숨기려면 학급 수를 줄이세요.`,
    yes: '삭제',
    tone: 'destructive',
    consequence: '지운 계정은 되살릴 수 없습니다.',
    lastYes: '네, 지웁니다',
  })
  if (!ok) return
  busy.value = true
  try {
    await removeClassRoom(ed.grade, ed.classNo)
    editor.value = null
    await refresh()
  } catch (e) {
    editorProblem.value = errorText(e)
  } finally {
    busy.value = false
  }
}

// ── 내려받기: 지금 보이는 학급 중 계정이 있는 것 ──
async function downloadList() {
  try {
    const XLSX = await import('xlsx')
    const rows = existingAccounts.value.map((c) => ({
      학년도: `${year.value}학년도`,
      학급: c.name,
      '담임 선생님': c.teacher,
      '로그인 아이디': c.login,
      '시스템 등록 이메일': `${c.login}@ggomrecommend.ggomcode`,
    }))
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), '학급')
    const scope = gradeView.value === 'all' ? '전체' : gradeTitle(Number(gradeView.value))
    const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '')
    XLSX.writeFile(book, `학급목록_${year.value}학년도_${scope}_${stamp}.xlsx`)
  } catch (e) {
    problem.value = `파일을 만들지 못했습니다: ${errorText(e)}`
  }
}

onMounted(refresh)
</script>
