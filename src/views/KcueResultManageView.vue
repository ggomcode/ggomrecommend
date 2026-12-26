<template>
  <div class="min-h-screen bg-slate-50">
    <!-- 헤더 -->
    <header class="bg-white border-b border-slate-200 sticky top-0 z-20">
      <div class="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-11 font-bold text-indigo-600 m-0 truncate">{{ schoolName }}</p>
          <h1 class="text-base sm:text-lg font-black text-slate-900 m-0 truncate">대입 합불 입력 · 관리</h1>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button @click="$router.push('/select-system')" class="px-3 py-2 rounded-lg text-xs font-bold text-slate-600 border border-slate-200 bg-white cursor-pointer">🏠 포털</button>
        </div>
      </div>
      <div class="max-w-5xl mx-auto px-4 flex gap-1">
        <button
          v-for="t in tabs"
          :key="t.key"
          @click="tab = t.key"
          :class="[
            'px-4 py-2.5 text-sm font-bold border-b-2 cursor-pointer',
            tab === t.key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500'
          ]"
        >{{ t.label }}<span v-if="t.count != null" class="ml-1 text-xs text-slate-400">{{ t.count }}</span></button>
      </div>
    </header>

    <main class="max-w-5xl mx-auto px-4 py-5">
      <div v-if="checking" class="py-16 text-center text-sm text-slate-500">권한을 확인하는 중입니다...</div>

      <div v-else-if="!allowed" class="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900 leading-relaxed">
        이 계정은 합불 입력 권한이 없습니다.<br />
        관리자가 Supabase SQL Editor에서 이 계정을 <code>kcue_private.staff</code> 허용 목록에 등록해야 사용할 수 있습니다.
      </div>

      <!-- 학생별 입력 -->
      <div v-else-if="tab === 'input'" class="grid md:grid-cols-[320px_1fr] gap-5">
        <section class="space-y-3 md:sticky md:top-28 md:self-start">
          <!-- 학급 선택 -->
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1.5">학급 선택</label>
            <select
              v-model="classChoice"
              @change="loadClass"
              class="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">— 학급을 고르세요 —</option>
              <optgroup v-if="classOptions.some(c => c.student_type === '재학생')" label="재학생">
                <option v-for="c in classOptions.filter(c => c.student_type === '재학생')" :key="c.value" :value="c.value">{{ c.label }}</option>
              </optgroup>
              <optgroup v-if="classOptions.some(c => c.student_type === '졸업생')" label="졸업생">
                <option v-for="c in classOptions.filter(c => c.student_type === '졸업생')" :key="c.value" :value="c.value">{{ c.label }}</option>
              </optgroup>
            </select>
          </div>

          <!-- 이름 검색 (보조) -->
          <form @submit.prevent="search" class="flex gap-2">
            <input
              v-model="query"
              type="text"
              placeholder="이름·학번으로 찾기 (예: 홍길동, 301)"
              class="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button type="submit" :disabled="searching" class="px-3.5 py-2 rounded-xl bg-slate-700 text-white text-sm font-bold disabled:bg-slate-300 cursor-pointer">검색</button>
          </form>
          <p v-if="searchError" class="text-xs font-bold text-rose-600 m-0">{{ searchError }}</p>
          <p v-if="listTitle" class="text-11 font-bold text-slate-500 m-0 px-1">{{ listTitle }} · {{ students.length }}명</p>
          <div v-if="searching" class="py-6 text-center text-xs text-slate-500">불러오는 중...</div>
          <div v-else class="space-y-1.5 max-h-[calc(100vh-20rem)] min-h-40 overflow-y-auto pr-1">
            <button
              v-for="s in students"
              :key="s.student_type + s.student_code + s.name_hash"
              @click="openStudent(s)"
              :class="[
                'w-full text-left px-3 py-2.5 rounded-xl border text-sm cursor-pointer',
                isCurrentStudent(s) ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-white'
              ]"
            >
              <div class="flex gap-2 justify-between items-center">
                <span class="font-bold text-slate-900">{{ s.name }}</span>
                <span :class="['px-1.5 py-0.5 rounded text-10 font-bold', s.student_type === '졸업생' ? 'bg-amber-100 text-amber-800' : 'bg-indigo-100 text-indigo-800']">{{ s.student_type }}</span>
              </div>
              <div class="text-xs text-slate-500 mt-0.5">
                {{ studentLine(s) }} · 지원 {{ s.apps }}건<span v-if="s.college_apps"> (전문대 {{ s.college_apps }})</span>
                <span v-if="s.needs_confirm" class="text-amber-700"> · 확인 {{ s.needs_confirm }}</span>
              </div>
            </button>
            <p v-if="searched && students.length === 0" class="text-xs text-slate-500 text-center py-6 m-0">해당 학생이 없습니다.</p>
            <p v-if="!searched" class="text-xs text-slate-400 text-center py-6 m-0">위에서 학급을 고르면 학생 전원이 번호순으로 나옵니다.</p>
          </div>
        </section>

        <section>
          <div v-if="!student" class="p-8 rounded-2xl bg-white border border-dashed border-slate-300 text-sm text-slate-500 text-center">
            왼쪽에서 학급을 고른 뒤 학생을 선택하세요.
          </div>
          <div v-else class="space-y-3">
            <div class="p-3.5 rounded-2xl bg-white border border-slate-200 flex items-center justify-between gap-2">
              <div>
                <p class="text-base font-bold text-slate-900 m-0">{{ student.name }}
                  <span class="ml-1 text-xs font-bold" :class="student.student_type === '졸업생' ? 'text-amber-700' : 'text-indigo-700'">{{ student.student_type }}</span>
                </p>
                <p class="text-xs text-slate-500 m-0">{{ studentLine(student) }}</p>
              </div>
              <button @click="fetchAppList" class="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">새로고침</button>
            </div>
            <div v-if="appsLoading" class="py-10 text-center text-sm text-slate-500">불러오는 중...</div>
            <p v-else-if="appsError" class="text-sm text-rose-600">{{ appsError }}</p>
            <KcueResultPanel
              v-else
              :key="panelKey"
              :apps="apps"
              mode="staff"
              :submit-fn="staffSubmitResult"
              :match-fn="staffSetMatch"
              :min-checks="minChecks"
              @changed="fetchAppList"
            />
          </div>
        </section>
      </div>

      <!-- 매칭 점검 -->
      <div v-else-if="tab === 'review'" class="space-y-4">
        <div class="p-4 rounded-2xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div class="text-xs text-slate-600 leading-relaxed">
            <p class="m-0">마지막 매칭 계산: <strong>{{ formatDateTime(review.last_built) || '-' }}</strong></p>
            <p class="m-0 text-slate-400">시트를 동기화하면 1분 안에 자동으로 다시 계산됩니다.</p>
          </div>
          <div class="flex gap-2">
            <button @click="loadReview" :disabled="reviewLoading" class="px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">새로고침</button>
            <button @click="rebuildNow" :disabled="rebuilding" class="px-3 py-2 rounded-lg bg-slate-800 text-white text-xs font-bold disabled:bg-slate-300 cursor-pointer">{{ rebuilding ? '계산 중...' : '지금 다시 계산' }}</button>
          </div>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <button v-for="f in reviewFilters" :key="f.key" @click="reviewFilter = f.key" :class="[
            'px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer',
            reviewFilter === f.key ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200'
          ]">{{ f.label }} <span class="opacity-70">{{ f.count }}</span></button>
        </div>
        <p class="text-xs text-slate-500 m-0">{{ reviewHelp[reviewFilter] }}</p>

        <div v-if="reviewLoading" class="py-10 text-center text-sm text-slate-500">불러오는 중...</div>
        <p v-else-if="reviewError" class="text-sm text-rose-600">{{ reviewError }}</p>
        <div v-else class="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table class="w-full text-xs">
            <thead class="bg-slate-50 text-slate-500">
              <tr>
                <th class="px-3 py-2 text-left font-bold">학생</th>
                <th class="px-3 py-2 text-left font-bold">대학</th>
                <th class="px-3 py-2 text-left font-bold">전송 기록 (평가단위명)</th>
                <th class="px-3 py-2 text-left font-bold">담임 입력 (전형 · 모집단위)</th>
                <th class="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="it in filteredReview" :key="it.app_key" class="border-t border-slate-100">
                <td class="px-3 py-2 whitespace-nowrap">{{ it.name }} <span class="text-slate-400">{{ it.student_code }}</span></td>
                <td class="px-3 py-2 whitespace-nowrap">{{ it.univ }}<span v-if="it.is_college" class="ml-1 text-teal-700">(전문대)</span></td>
                <td class="px-3 py-2">{{ it.eval_unit || '-' }}<span v-if="it.exam_no" class="text-slate-400"> [{{ it.exam_no }}]</span></td>
                <td class="px-3 py-2">{{ [it.susi_track, it.susi_dept].filter(Boolean).join(' · ') || '-' }}</td>
                <td class="px-3 py-2 text-right">
                  <button @click="openFromReview(it)" class="px-2.5 py-1 rounded-lg border border-indigo-200 text-indigo-700 font-bold whitespace-nowrap cursor-pointer">열기</button>
                </td>
              </tr>
              <tr v-if="filteredReview.length === 0">
                <td colspan="5" class="px-3 py-8 text-center text-slate-400">해당 건이 없습니다.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </main>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { schoolName, fetchSchoolName } from '../utils/schoolConfig'
import { popup } from '../components/common/popup.js'
import KcueResultPanel from '../components/kcueResult/KcueResultPanel.vue'
import {
  staffIsAllowed,
  staffClasses,
  staffListStudents,
  staffFindStudents,
  staffFetchApps,
  staffSubmitResult,
  staffSetMatch,
  staffReview,
  staffRebuild,
  formatDateTime,
  staffMinCheck,
} from '../api/kcueResultApi'
import { buildMinChecksFromPayload } from '../stat/utils/minScoreCheck'

const checking = ref(true)
const allowed = ref(false)
const tab = ref('input')

// ── 학생별 입력 ──
const query = ref('')
const searching = ref(false)
const searched = ref(false)
const searchError = ref('')
const students = ref([])
const listTitle = ref('')

// ── 학급 선택 ──
const CLASS_PREF_KEY = 'ggs_kcue_result_class'
const classes = ref([])
const classChoice = ref('')
const classOptions = computed(() => classes.value.map(c => {
  const isGrad = c.student_type === '졸업생'
  const value = isGrad ? `졸업생|${c.grad_year ?? ''}` : `재학생|${c.class_no ?? ''}`
  const name = isGrad
    ? (c.grad_year ? `${c.grad_year}년 졸업` : '졸업연도 미상')
    : (c.class_no != null ? `3학년 ${c.class_no}반` : '반 미상')
  return { value, student_type: c.student_type, label: `${name} (${c.students}명)`, raw: c }
}))

async function fetchClassList() {
  try {
    const data = await staffClasses()
    classes.value = Array.isArray(data) ? data : []
    const saved = localStorage.getItem(CLASS_PREF_KEY) || ''
    if (saved && classOptions.value.some(c => c.value === saved)) {
      classChoice.value = saved
      await loadClass()
    }
  } catch (e) {
    searchError.value = e.message
  }
}

async function loadClass() {
  const opt = classOptions.value.find(c => c.value === classChoice.value)
  if (!opt) return
  try { localStorage.setItem(CLASS_PREF_KEY, opt.value) } catch (e) {}
  searching.value = true
  searchError.value = ''
  try {
    const c = opt.raw
    const data = await staffListStudents(c.student_type, c.class_no, c.grad_year)
    students.value = Array.isArray(data) ? data : []
    listTitle.value = opt.label.replace(/\s*\(\d+명\)$/, '')
    searched.value = true
  } catch (e) {
    searchError.value = e.message
  } finally {
    searching.value = false
  }
}

const student = ref(null)
const apps = ref([])
const minChecks = ref({})   // 지원 건별 수능최저 판정 (참고)
const appsLoading = ref(false)
const appsError = ref('')
const panelKey = ref(0)

function studentLine(s) {
  const parts = []
  if (s.student_type === '졸업생' && s.grad_year) parts.push(`${s.grad_year}졸업`)
  if (s.class_no != null && s.student_no != null) parts.push(`${s.class_no}반 ${s.student_no}번`)
  return `${parts.join(' ')} (${s.student_code})`.trim()
}

function isCurrentStudent(s) {
  return student.value && student.value.student_code === s.student_code &&
    student.value.student_type === s.student_type && student.value.name_hash === s.name_hash
}

async function search() {
  if (!query.value.trim()) {
    // 빈 검색은 선택한 학급으로 되돌림
    if (classChoice.value) return loadClass()
    return
  }
  searching.value = true
  searchError.value = ''
  try {
    const data = await staffFindStudents(query.value)
    students.value = Array.isArray(data) ? data : []
    listTitle.value = `'${query.value.trim()}' 검색 결과`
    searched.value = true
  } catch (e) {
    searchError.value = e.message
  } finally {
    searching.value = false
  }
}

async function openStudent(s) {
  student.value = s
  panelKey.value++
  await fetchAppList()
}

async function fetchAppList() {
  if (!student.value) return
  appsLoading.value = true
  appsError.value = ''
  try {
    const data = await staffFetchApps(student.value)
    apps.value = Array.isArray(data?.apps) ? data.apps : []
    // 수능최저 참고 (서버에 없으면 조용히 건너뜀)
    const who = student.value
    minChecks.value = {}
    staffMinCheck(who).then((p) => { if (student.value === who) minChecks.value = buildMinChecksFromPayload(p) }).catch(() => {})
  } catch (e) {
    appsError.value = e.message
  } finally {
    appsLoading.value = false
  }
}

// ── 매칭 점검 ──
const review = ref({ items: [], counts: {}, last_built: null })
const reviewLoading = ref(false)
const reviewError = ref('')
const rebuilding = ref(false)
const reviewFilter = ref('ambiguous')

const reviewFilters = computed(() => {
  const items = review.value.items || []
  const n = s => items.filter(i => i.match_status === s).length
  return [
    { key: 'ambiguous', label: '후보 여럿', count: n('ambiguous') },
    { key: 'check', label: '확인 필요', count: n('check') },
    { key: 'transfer_only', label: '전송에만 (4년제)', count: n('transfer_only') },
    { key: 'susi_only', label: '담임 입력에만', count: n('susi_only') }
  ]
})
const reviewHelp = {
  ambiguous: '같은 대학에 여러 건을 지원해 어느 모집단위인지 자동으로 정하지 못한 건입니다. 학생이 합불을 입력할 때 직접 고르며, 여기서 먼저 정해 줄 수도 있습니다.',
  check: '전송 기록과 담임 입력이 1건씩이라 연결했지만 학과명이 많이 다른 건입니다. 대부분 표기 차이이며, 다르면 "연결 안 함"으로 바꾸세요.',
  transfer_only: '원서 전송 기록은 있지만 담임 선생님이 대교협에 입력하지 않은 4년제 지원입니다. 전송 기록 기준으로 통계에 들어갑니다.',
  susi_only: '담임 선생님이 입력했지만 원서 전송 기록이 없는 건입니다. 실제로 지원하지 않은 건(허수)으로 보고 수시 원서접수 마감 3일 뒤부터 통계에서 뺍니다. 실제 지원이면 전송 기록과 연결해 주세요.'
}
const filteredReview = computed(() => (review.value.items || []).filter(i => i.match_status === reviewFilter.value))

const tabs = computed(() => [
  { key: 'input', label: '학생별 입력', count: null },
  { key: 'review', label: '매칭 점검', count: (review.value.items || []).length || null }
])

async function loadReview() {
  reviewLoading.value = true
  reviewError.value = ''
  try {
    const data = await staffReview()
    review.value = { items: data?.items || [], counts: data?.counts || {}, last_built: data?.last_built || null }
  } catch (e) {
    reviewError.value = e.message
  } finally {
    reviewLoading.value = false
  }
}

async function rebuildNow() {
  rebuilding.value = true
  try {
    await staffRebuild()
    await loadReview()
    await popup.tell({ title: '재계산 완료', message: '매칭을 다시 계산했습니다.' })
  } catch (e) {
    await popup.tell({
      title: '재계산 실패',
      message: `${e.message}\n\n시간 초과라면 1분 뒤 자동 재계산 결과를 새로고침으로 확인하세요.`,
      tone: 'fail'
    })
  } finally {
    rebuilding.value = false
  }
}

async function openFromReview(it) {
  tab.value = 'input'
  await openStudent({
    student_type: it.student_type,
    student_code: it.student_code,
    name: it.name,
    name_hash: it.name_hash
  })
}

watch(tab, t => {
  if (t === 'review' && !review.value.items.length && !reviewLoading.value) loadReview()
})

onMounted(async () => {
  fetchSchoolName().catch(() => {})
  allowed.value = await staffIsAllowed()
  checking.value = false
  if (allowed.value) {
    fetchClassList()
    loadReview()
  }
})
</script>
