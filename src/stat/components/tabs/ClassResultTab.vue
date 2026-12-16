<template>
  <div class="space-y-5">
    <!-- 상단: 보기 범위 + 요약 -->
    <div class="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center gap-3">
        <div>
          <h2 class="text-lg font-black text-slate-900 m-0">{{ selectedAcademicYear }}학년도 학급별 지원·합불 현황</h2>
          <p class="text-xs text-slate-500 m-0 mt-0.5">학생 한 줄에 지원한 대학과 합불 결과를 모두 보여 줍니다.</p>
        </div>
        <select
          v-model="view"
          class="ml-auto px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="enrolled">재학생 전체</option>
          <option v-for="c in classList" :key="c" :value="`class:${c}`">{{ classLabel(c) }}</option>
          <option value="graduate">졸업생</option>
          <option value="all">재학생 + 졸업생</option>
        </select>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div v-for="k in kpis" :key="k.label" class="rounded-2xl bg-slate-50 border border-slate-100 px-3 py-2.5">
          <p class="text-[11px] font-bold text-slate-500 m-0">{{ k.label }}</p>
          <p class="text-xl font-black m-0" :class="k.color || 'text-slate-900'">{{ k.value }}</p>
          <p v-if="k.sub" class="text-[10px] text-slate-400 m-0">{{ k.sub }}</p>
        </div>
      </div>

      <!-- 관리자 입력 안내 -->
      <div v-if="auth.isAdmin" class="text-xs rounded-xl px-3 py-2 border"
        :class="canEdit ? 'bg-indigo-50 border-indigo-200 text-indigo-800' : 'bg-amber-50 border-amber-200 text-amber-800'">
        <template v-if="canEdit">✏️ 지원 칸을 누르면 합불을 바로 입력·수정할 수 있습니다. 학생이 입력 화면에서 고르는 값과 같은 값으로 저장되며, 다른 통계에는 1분 안에 반영됩니다.</template>
        <template v-else-if="staffChecked && !staffOk">이 계정은 합불 입력 허용 목록에 없어 보기만 가능합니다.</template>
        <template v-else-if="!hasLinkedRows">지금 데이터 출처가 구글 시트라 여기서 입력할 수 없습니다. (환경 설정 → 꼼스탯 데이터 출처를 Supabase로)</template>
        <template v-else>합불 입력 권한을 확인하는 중...</template>
      </div>
    </div>

    <!-- 표 -->
    <div class="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
      <div v-if="students.length === 0" class="p-10 text-center text-sm text-slate-500">
        {{ isLoadingYearData ? '자료를 불러오는 중...' : '이 범위에 지원 기록이 없습니다.' }}
      </div>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-xs border-collapse">
          <thead class="bg-slate-50 text-slate-600">
            <tr>
              <th class="sticky left-0 bg-slate-50 z-10 px-2 py-2 text-center font-black border-b border-slate-200 w-12">반</th>
              <th class="px-2 py-2 text-center font-black border-b border-slate-200 w-10">번호</th>
              <th class="px-2 py-2 text-left font-black border-b border-slate-200 w-20">이름</th>
              <th v-for="n in maxApps" :key="n" class="px-2 py-2 text-center font-black border-b border-slate-200 min-w-36">지원 {{ n }}</th>
              <th class="px-2 py-2 text-center font-black border-b border-slate-200 w-20">합격</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="st in students" :key="st.key" class="border-b border-slate-100 align-top">
              <td class="sticky left-0 bg-white z-10 px-2 py-2 text-center font-bold text-slate-700">{{ showClass(st) }}</td>
              <td class="px-2 py-2 text-center text-slate-600">{{ isFullMaskActive() ? '*' : st.studentNum }}</td>
              <td class="px-2 py-2 font-black text-slate-900 whitespace-nowrap">{{ maskName(st.name) }}</td>
              <td v-for="n in maxApps" :key="n" class="px-1 py-1">
                <button
                  v-if="st.apps[n - 1]"
                  type="button"
                  :disabled="!editableApp(st.apps[n - 1])"
                  @click="openEditor(st, st.apps[n - 1])"
                  :title="cellTitle(st.apps[n - 1])"
                  class="w-full text-left rounded-xl border px-2 py-1.5 transition-all"
                  :class="[STATUS[statusOf(st.apps[n - 1])].cell, editableApp(st.apps[n - 1]) ? 'cursor-pointer hover:ring-2 hover:ring-indigo-300' : 'cursor-default']"
                >
                  <p class="font-black text-slate-900 m-0 truncate">{{ st.apps[n - 1].univName }}</p>
                  <p class="text-[10px] text-slate-500 m-0 truncate">{{ subLine(st.apps[n - 1]) }}</p>
                  <span class="inline-block mt-1 px-1.5 py-0.5 rounded-md text-[10px] font-black" :class="STATUS[statusOf(st.apps[n - 1])].badge">
                    {{ statusText(st.apps[n - 1]) }}
                  </span>
                  <span v-if="isRegistered(st.apps[n - 1])" class="inline-block mt-1 ml-1 px-1.5 py-0.5 rounded-md text-[10px] font-black bg-slate-800 text-white">등록</span>
                  <!-- 수능최저 (참고) -->
                  <span v-if="minOf(st, st.apps[n - 1]).state !== 'none'"
                    class="inline-block mt-1 ml-1 px-1 py-0.5 rounded-md text-[9px] font-bold border"
                    :class="MIN_CHECK_STYLE[minOf(st, st.apps[n - 1]).state]"
                    :title="minTitle(minOf(st, st.apps[n - 1]))">{{ minOf(st, st.apps[n - 1]).label }}</span>
                  <span v-if="PASS.has(statusOf(st.apps[n - 1])) && minWarnOnPass(minOf(st, st.apps[n - 1]))"
                    class="block mt-1 px-1 py-0.5 rounded-md text-[9px] font-black bg-rose-600 text-white"
                    title="시스템 판단으로는 최저 미충족인데 합격으로 입력되어 있습니다. 확인해 주세요.">⚠ 최저 미충족인데 합격</span>
                </button>
              </td>
              <td class="px-2 py-2 text-center">
                <span class="font-black" :class="st.passCount > 0 ? 'text-emerald-700' : 'text-slate-400'">{{ st.passCount }}</span>
                <span class="text-slate-400"> / {{ st.apps.length }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="flex flex-wrap gap-2 px-4 py-3 border-t border-slate-100 text-[11px] text-slate-500">
        <span v-for="(s, k) in STATUS" :key="k" class="inline-flex items-center gap-1">
          <span class="px-1.5 py-0.5 rounded-md font-black" :class="s.badge">{{ s.label }}</span>
        </span>
      </div>
    </div>

    <!-- 그래프 -->
    <div v-if="students.length > 0" class="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm">
        <p class="text-sm font-black text-slate-800 m-0 mb-2">합불 결과 분포 (지원 건수)</p>
        <div class="h-64"><Doughnut :data="doughnutData" :options="doughnutOptions" /></div>
      </div>
      <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm lg:col-span-2">
        <p class="text-sm font-black text-slate-800 m-0 mb-2">{{ groupChartTitle }}</p>
        <div class="h-64"><Bar :data="groupBarData" :options="stackedOptions" /></div>
      </div>
      <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm lg:col-span-3">
        <p class="text-sm font-black text-slate-800 m-0 mb-2">전형 유형별 지원과 합격 (발표 난 건 기준 합격률)</p>
        <div class="h-64"><Bar :data="typeBarData" :options="typeOptions" /></div>
      </div>
    </div>

    <!-- 관리자 합불 입력 -->
    <div v-if="editing" class="fixed inset-0 z-90 bg-black/40 flex items-center justify-center p-4" @click.self="closeEditor">
      <div class="bg-white rounded-3xl shadow-2xl w-full max-w-md p-5 space-y-4">
        <div>
          <p class="text-xs font-bold text-slate-500 m-0">{{ showClass(editing.st) }} {{ editing.st.studentNum }}번 {{ maskName(editing.st.name) }}</p>
          <p class="text-base font-black text-slate-900 m-0 mt-1">{{ editing.app.univName }}</p>
          <p class="text-sm text-slate-600 m-0">{{ subLine(editing.app) }}</p>
        </div>

        <!-- 수능최저 (참고) -->
        <div v-if="editingMin.state !== 'none'" class="rounded-xl border px-3 py-2 text-xs" :class="MIN_CHECK_STYLE[editingMin.state]">
          <p class="font-black m-0">수능최저 (참고): {{ editingMin.label }}<span v-if="editingMin.exam" class="font-bold"> · {{ editingMin.exam }} 기준</span></p>
          <p v-if="editingMin.detail" class="m-0 mt-0.5 leading-relaxed">{{ editingMin.detail }}</p>
          <p class="m-0 mt-0.5 text-[10px] opacity-80">기준: {{ editingMin.req }} · 시스템 판단이라 틀릴 수 있습니다.</p>
        </div>

        <div>
          <label class="block text-xs font-bold text-slate-700 mb-1.5">합불 결과</label>
          <select v-model="form.status" class="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500">
            <option v-for="(s, k) in STATUS" :key="k" :value="k">{{ s.label }}</option>
          </select>
        </div>

        <div v-if="rankField">
          <label class="block text-xs font-bold text-slate-700 mb-1.5">
            예비 번호 <span class="font-normal text-slate-400">{{ form.status === 'wait' ? '(필수)' : '(예비를 받았던 경우만)' }}</span>
          </label>
          <input v-model="form.rank" type="text" inputmode="numeric" maxlength="5" placeholder="숫자만"
            class="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>

        <label v-if="form.status === 'first' || form.status === 'chuga'" class="flex items-center gap-2 text-sm font-bold text-slate-700">
          <input type="checkbox" v-model="form.register" class="w-4 h-4" /> 등록함
        </label>

        <p v-if="PASS.has(form.status) && minWarnOnPass(editingMin)" class="text-xs font-black text-white m-0 p-2.5 rounded-xl bg-rose-600">
          ⚠ 시스템 판단으로는 수능최저 미충족입니다. 합격으로 저장하기 전에 실제 결과를 한 번 더 확인하세요.
        </p>

        <p v-if="formError" class="text-xs font-bold text-rose-600 m-0 p-2.5 rounded-xl bg-rose-50 border border-rose-200">{{ formError }}</p>

        <div class="flex gap-2">
          <button type="button" @click="closeEditor" class="flex-1 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-600">취소</button>
          <button type="button" :disabled="saving" @click="save" class="flex-2 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold disabled:bg-slate-300">
            {{ saving ? '저장 중...' : '저장' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
// ────────────────────────────────────────────────────────────────
// 대입 통계(학급별): 학생별 지원 대학과 합불을 한 줄로 보여 주는 표 + 그래프
//  · 보기: 재학생 전체 / 각 학급 / 졸업생 / 재학생+졸업생
//  · 관리자(합불 입력 허용 계정)는 칸을 눌러 합불 입력·수정
//    → 학생 입력 화면(KcueResultPanel)과 같은 규칙의 값으로 kcue_staff_submit_result 에 저장
// ────────────────────────────────────────────────────────────────
import { ref, computed, onMounted, watch } from 'vue'
import { Doughnut, Bar } from 'vue-chartjs'
import { Chart as ChartJS, BarController, LineController } from 'chart.js'
import { useData } from '../../composables/useStatData'
import { staffIsAllowed, staffSubmitResult } from '../../../api/kcueResultApi'
import { judgeMinScore, minWarnOnPass, MIN_CHECK_STYLE } from '../../utils/minScoreCheck'

ChartJS.register(BarController, LineController)   // 막대 그래프 안에 합격률 선을 함께 그림

const { auth, applications, selectedAcademicYear, isLoadingYearData, maskName, isFullMaskActive, studentMockExamsMap } = useData()

// ── 수능최저 (참고): 6장 카드와 같은 성적 찾기·판정 ──
function examsFor(st) {
  const map = studentMockExamsMap.value
  if (!map || !map.size) return []
  const key = st.apps[0]?.studentKey || st.key
  if (map.has(key)) return map.get(key)
  const name = String(st.name || '').trim()
  const cn = `${String(st.classNum || '').trim()}-${String(st.studentNum || '').trim()}`
  const hits = [...map.entries()].filter(([k]) => k.includes(name))
  const exact = hits.find(([k]) => k.includes(cn))
  if (exact) return exact[1]
  return hits.length === 1 ? hits[0][1] : []
}
// 보이는 학생들의 지원 건별 판정 (성적 자료가 늦게 와도 다시 계산됨)
const minChecks = computed(() => {
  const m = new Map()
  students.value.forEach((st) => {
    const exams = examsFor(st)
    st.apps.forEach((app) => m.set(app, judgeMinScore(app.minScoreReq, app.field, exams)))
  })
  return m
})
const NO_MIN = { state: 'none', label: '', detail: '', exam: '' }
const minOf = (st, app) => minChecks.value.get(app) || NO_MIN
const minTitle = (m) => [m.label, m.exam && `${m.exam} 기준`, m.detail, m.req && `기준: ${m.req}`, '시스템 판단(참고용)'].filter(Boolean).join('\n')

// ── 합불 상태 (학생 입력 화면의 선택지와 같은 의미) ──
const STATUS = {
  pending:    { label: '발표 전',        badge: 'bg-slate-100 text-slate-500',   cell: 'bg-white border-slate-200',        color: '#CBD5E1' },
  stage1Pass: { label: '1단계 합격',     badge: 'bg-sky-100 text-sky-800',       cell: 'bg-sky-50/50 border-sky-200',      color: '#38BDF8' },
  wait:       { label: '예비',           badge: 'bg-amber-100 text-amber-800',   cell: 'bg-amber-50/60 border-amber-200',  color: '#F59E0B' },
  first:      { label: '최초 합격',      badge: 'bg-emerald-600 text-white',     cell: 'bg-emerald-50 border-emerald-300', color: '#059669' },
  chuga:      { label: '충원(추가) 합격', badge: 'bg-teal-500 text-white',        cell: 'bg-teal-50 border-teal-300',       color: '#14B8A6' },
  fail:       { label: '불합격',         badge: 'bg-rose-100 text-rose-700',     cell: 'bg-rose-50/40 border-rose-200',    color: '#FB7185' },
  stage1Fail: { label: '1단계 불합격',   badge: 'bg-rose-100 text-rose-700',     cell: 'bg-rose-50/40 border-rose-200',    color: '#E11D48' },
  absent:     { label: '미응시',         badge: 'bg-slate-200 text-slate-600',   cell: 'bg-slate-50 border-slate-200',     color: '#94A3B8' },
}
const PASS = new Set(['first', 'chuga'])

const rankOf = (a) => {
  const r = String(a.rawRow?.col_25 ?? '').replace(/\D/g, '')
  if (r) return r
  const c = String(a.candidateRank || '').replace(/\D/g, '')
  return c
}

// 저장된 값 → 화면 상태 (시트 표기 차이도 흡수)
function statusOf(a) {
  const final = String(a.finalStage || '').trim()
  const fail = String(a.failReason || '').trim()
  const stage1 = String(a.stage1 || '').trim()
  if (/충원|추합|추가/.test(final)) return 'chuga'
  if (/^(합격|최초합격|최초합|등록)$/.test(final)) return 'first'
  if (final.includes('불합')) {
    if (fail.includes('1단계') || stage1.includes('불합')) return 'stage1Fail'
    if (fail.includes('미응시')) return 'absent'
    return 'fail'
  }
  if (final.includes('합격')) return 'first'
  if (stage1.includes('불합')) return 'stage1Fail'
  if (rankOf(a)) return 'wait'
  if (stage1 === '합격') return 'stage1Pass'
  return 'pending'
}
const isRegistered = (a) => String(a.registerStatus || '').toUpperCase() === 'Y'
function statusText(a) {
  const s = statusOf(a)
  const r = rankOf(a)
  if ((s === 'wait' || s === 'chuga') && r) return `${STATUS[s].label} ${r}번`
  return STATUS[s].label
}
const subLine = (a) => [a.admissionDetailType || a.admissionType, a.dept].filter(Boolean).join(' · ')
const appKeyOf = (a) => String(a.rawRow?._app_key || '').trim()

// ── 보기 범위 ──
const view = ref('enrolled')
const isGrad = (a) => a.isGraduate || a.studentType === '졸업생' || String(a.classNum).includes('졸업')
const rows = computed(() => (applications.value || []).filter((a) => a && a.name && a.univName))
const classList = computed(() => [...new Set(rows.value.filter((a) => !isGrad(a)).map((a) => String(a.classNum)))]
  .filter(Boolean).sort((x, y) => (Number(x) || 99) - (Number(y) || 99)))
const classLabel = (c) => (/^\d+$/.test(c) ? `${c}반` : c)
const inView = computed(() => rows.value.filter((a) => {
  if (view.value === 'enrolled') return !isGrad(a)
  if (view.value === 'graduate') return isGrad(a)
  if (view.value === 'all') return true
  return !isGrad(a) && String(a.classNum) === view.value.slice(6)
}))
watch(classList, (list) => {
  if (view.value.startsWith('class:') && !list.includes(view.value.slice(6))) view.value = 'enrolled'
})

const students = computed(() => {
  const m = new Map()
  inView.value.forEach((a) => {
    const key = a.studentKey || `${a.classNum}-${a.studentNum}_${a.name}`
    if (!m.has(key)) m.set(key, { key, name: a.name, classNum: a.classNum, studentNum: a.studentNum, grad: isGrad(a), apps: [] })
    m.get(key).apps.push(a)
  })
  const list = [...m.values()]
  list.forEach((st) => { st.passCount = st.apps.filter((a) => PASS.has(statusOf(a))).length })
  return list.sort((x, y) => (x.grad === y.grad ? 0 : x.grad ? 1 : -1)
    || (Number(x.classNum) || 999) - (Number(y.classNum) || 999)
    || String(x.classNum).localeCompare(String(y.classNum), 'ko')
    || (Number(x.studentNum) || 999) - (Number(y.studentNum) || 999))
})
const maxApps = computed(() => Math.max(6, ...students.value.map((s) => s.apps.length)))
const showClass = (st) => (isFullMaskActive() ? '*' : st.grad ? (String(st.classNum).includes('졸업') ? st.classNum : '졸업') : classLabel(String(st.classNum)))

const kpis = computed(() => {
  const apps = inView.value
  const cnt = (k) => apps.filter((a) => statusOf(a) === k).length
  const pass = apps.filter((a) => PASS.has(statusOf(a))).length
  const passStudents = students.value.filter((s) => s.passCount > 0).length
  const n = students.value.length
  return [
    { label: '학생', value: `${n}명` },
    { label: '지원', value: `${apps.length}건`, sub: n ? `1인 평균 ${(apps.length / n).toFixed(1)}건` : '' },
    { label: '합격 (최초+충원)', value: `${pass}건`, color: 'text-emerald-700', sub: `최초 ${cnt('first')} · 충원 ${cnt('chuga')}` },
    { label: '합격 학생', value: `${passStudents}명`, color: 'text-emerald-700', sub: n ? `${Math.round((passStudents / n) * 100)}%` : '' },
    { label: '예비 대기', value: `${cnt('wait')}건`, color: 'text-amber-600' },
    { label: '발표 전', value: `${cnt('pending') + cnt('stage1Pass')}건`, color: 'text-slate-500', sub: cnt('stage1Pass') ? `1단계 합격 ${cnt('stage1Pass')}` : '' },
  ]
})

// ── 그래프 ──
const doughnutData = computed(() => {
  const keys = Object.keys(STATUS)
  const counts = keys.map((k) => inView.value.filter((a) => statusOf(a) === k).length)
  const used = keys.map((k, i) => ({ k, n: counts[i] })).filter((x) => x.n > 0)
  return {
    labels: used.map((x) => STATUS[x.k].label),
    datasets: [{ data: used.map((x) => x.n), backgroundColor: used.map((x) => STATUS[x.k].color), borderWidth: 1 }],
  }
})
const doughnutOptions = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { boxWidth: 12, font: { size: 11 } } } } }

// 학급별(전체 보기) 또는 학생별(한 학급 보기) 누적 막대
const GROUPS = [
  { label: '합격', keys: ['first', 'chuga'], color: '#059669' },
  { label: '예비', keys: ['wait'], color: '#F59E0B' },
  { label: '불합격', keys: ['fail', 'stage1Fail', 'absent'], color: '#FB7185' },
  { label: '발표 전', keys: ['pending', 'stage1Pass'], color: '#CBD5E1' },
]
const byStudent = computed(() => view.value.startsWith('class:') || view.value === 'graduate')
const groupChartTitle = computed(() => (byStudent.value ? '학생별 합불 (지원 건수)' : '학급별 합불 (지원 건수)'))
const groupBarData = computed(() => {
  let labels = []
  let buckets = []
  if (byStudent.value) {
    labels = students.value.map((s) => maskName(s.name))
    buckets = students.value.map((s) => s.apps)
  } else {
    const m = new Map()
    inView.value.forEach((a) => {
      const k = isGrad(a) ? '졸업생' : classLabel(String(a.classNum))
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(a)
    })
    const keys = [...m.keys()].sort((x, y) => (x === '졸업생') - (y === '졸업생') || (parseInt(x, 10) || 99) - (parseInt(y, 10) || 99))
    labels = keys
    buckets = keys.map((k) => m.get(k))
  }
  return {
    labels,
    datasets: GROUPS.map((g) => ({
      label: g.label,
      backgroundColor: g.color,
      data: buckets.map((apps) => apps.filter((a) => g.keys.includes(statusOf(a))).length),
    })),
  }
})
const stackedOptions = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } } },
  scales: { x: { stacked: true, ticks: { font: { size: 10 } } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } },
}

const typeOf = (a) => {
  const t = `${a.admissionType || ''} ${a.admissionMajorType || ''}`
  if (t.includes('교과')) return '학생부교과'
  if (t.includes('종합')) return '학생부종합'
  if (t.includes('논술')) return '논술'
  if (t.includes('실기') || t.includes('특기')) return '실기/실적'
  return '기타'
}
const typeBarData = computed(() => {
  const order = ['학생부교과', '학생부종합', '논술', '실기/실적', '기타']
  const stats = order.map((t) => {
    const apps = inView.value.filter((a) => typeOf(a) === t)
    const decided = apps.filter((a) => !['pending', 'stage1Pass', 'wait'].includes(statusOf(a)))
    const pass = apps.filter((a) => PASS.has(statusOf(a))).length
    return { t, total: apps.length, pass, rate: decided.length ? Math.round((pass / decided.length) * 100) : 0 }
  }).filter((x) => x.total > 0)
  return {
    labels: stats.map((x) => x.t),
    datasets: [
      { type: 'bar', label: '지원', backgroundColor: '#C7D2FE', data: stats.map((x) => x.total), yAxisID: 'y' },
      { type: 'bar', label: '합격', backgroundColor: '#059669', data: stats.map((x) => x.pass), yAxisID: 'y' },
      { type: 'line', label: '합격률(%)', borderColor: '#F97316', backgroundColor: '#F97316', data: stats.map((x) => x.rate), yAxisID: 'y1', tension: 0.3 },
    ],
  }
})
const typeOptions = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } } },
  scales: {
    y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: '건수' } },
    y1: { beginAtZero: true, max: 100, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: '합격률 %' } },
  },
}

// ── 관리자 합불 입력 ──
const staffOk = ref(false)
const staffChecked = ref(false)
const hasLinkedRows = computed(() => rows.value.some((a) => appKeyOf(a)))
const canEdit = computed(() => auth.isAdmin && staffOk.value && hasLinkedRows.value)
onMounted(async () => {
  if (!auth.isAdmin) return
  staffOk.value = await staffIsAllowed().catch(() => false)
  staffChecked.value = true
})
const editableApp = (a) => canEdit.value && !!appKeyOf(a)
function cellTitle(a) {
  if (!auth.isAdmin) return ''
  if (!appKeyOf(a)) return '합불 입력 시스템과 연결되지 않은 지원이라 여기서 수정할 수 없습니다.'
  return canEdit.value ? '눌러서 합불 입력·수정' : ''
}

const editing = ref(null)
const form = ref({ status: 'pending', rank: '', register: false })
const formError = ref('')
const saving = ref(false)
const rankField = computed(() => ['wait', 'chuga', 'fail'].includes(form.value.status))
const editingMin = computed(() => (editing.value ? minOf(editing.value.st, editing.value.app) : { state: 'none' }))

function openEditor(st, app) {
  if (!editableApp(app)) return
  editing.value = { st, app }
  form.value = { status: statusOf(app), rank: rankOf(app), register: isRegistered(app) }
  formError.value = ''
}
const closeEditor = () => { editing.value = null }

// 화면 선택 → 학생 입력 화면(KcueResultPanel.cleanedValues)과 같은 규칙의 저장 값
function toValues(status, rankRaw, register, prevStage1) {
  const rank = String(rankRaw || '').replace(/\D/g, '')
  const v = { stage1: prevStage1 === '합격' ? '합격' : '', final: '', fail_reason: '', wait_type: '', wait_rank: '', register: '' }
  if (status === 'stage1Pass') v.stage1 = '합격'
  else if (status === 'wait') { v.wait_type = '직접입력'; v.wait_rank = rank }
  else if (status === 'first') { v.final = '합격'; v.register = register ? 'Y' : '' }
  else if (status === 'chuga') {
    v.final = '충원합격'; v.register = register ? 'Y' : ''
    if (rank) { v.wait_type = '직접입력'; v.wait_rank = rank }
  } else if (status === 'fail') {
    v.final = '불합격'; v.fail_reason = '불합격'
    if (rank) { v.wait_type = '직접입력'; v.wait_rank = rank } else v.wait_type = '후보순위없음'
  } else if (status === 'stage1Fail') {
    v.stage1 = '불합격'; v.final = '불합격'; v.fail_reason = '1단계 불합격'; v.wait_type = '후보순위없음'
  } else if (status === 'absent') {
    v.final = '불합격'; v.fail_reason = '미응시'; v.wait_type = '후보순위없음'
  }
  return v
}

// 저장 후 화면의 행도 서버 통계 행과 같은 모양으로 바로 고침 (result_to_sheet 와 같은 대응)
function applyLocally(app, v) {
  app.stage1 = v.stage1
  app.finalStage = v.final
  app.failReason = v.fail_reason
  app.candidateRank = v.wait_type === '직접입력' && v.wait_rank ? v.wait_rank : v.wait_type
  app.registerStatus = v.register
  app.hasResult = Object.values(v).some((x) => x !== '')
  app.rawRow = { ...(app.rawRow || {}), col_25: v.wait_rank }
}

async function save() {
  const { app } = editing.value || {}
  if (!app) return
  formError.value = ''
  const rank = String(form.value.rank || '').replace(/\D/g, '')
  if (form.value.status === 'wait' && !rank) {
    formError.value = '예비는 예비 번호를 숫자로 입력하세요.'
    return
  }
  const vals = toValues(form.value.status, rank, form.value.register, String(app.stage1 || '').trim())
  saving.value = true
  try {
    const res = await staffSubmitResult(appKeyOf(app), vals, true)
    if (res?.status !== 'saved') throw new Error('저장하지 못했습니다. 잠시 후 다시 시도하세요.')
    applyLocally(app, vals)
    editing.value = null
  } catch (e) {
    formError.value = e.message || '저장 중 오류가 발생했습니다.'
  } finally {
    saving.value = false
  }
}
</script>
