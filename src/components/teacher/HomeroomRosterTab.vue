<template>
  <div class="px-4 py-8 sm:px-10">
    <header class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <h1 class="m-0 text-2xl font-semibold text-slate-800">{{ heading }}</h1>
      <p class="m-0 text-sm text-slate-500">
        학생 <b class="text-slate-800">{{ students.length }}</b>명 ·
        지원 <b class="text-emerald-700">{{ appliedCount }}</b>명 ·
        미지원 <b class="text-slate-700">{{ students.length - appliedCount }}</b>명
      </p>
    </header>

    <GuideFold :key="guide.key" class="mb-5" :storage-key="guide.key" :title="guide.title" :intro="guide.intro" :items="guide.items" />

    <p v-if="loadFailure" class="rounded-xl bg-red-50 px-5 py-10 text-center text-red-700">학급 현황을 불러오지 못했습니다: {{ loadFailure }}</p>
    <p v-else-if="!students.length" class="rounded-xl bg-white px-5 py-16 text-center text-slate-400 ring-1 ring-slate-200">학생이 없습니다. 관리자에게 학생 명단 등록을 요청하세요.</p>

    <template v-else>
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <div class="flex rounded-lg border border-slate-200 bg-white p-0.5">
          <button
            v-for="v in VIEWS"
            :key="v.id"
            type="button"
            class="cursor-pointer rounded-md px-3.5 py-1.5 text-sm font-semibold"
            :class="view === v.id ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'"
            @click="view = v.id"
          >{{ v.label }}</button>
        </div>
      </div>

      <p v-if="!shown.length" class="rounded-xl bg-white px-5 py-12 text-center text-slate-500 ring-1 ring-slate-200">해당하는 학생이 없습니다.</p>
      <div v-else class="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        <article v-for="s in shown" :key="s.id" class="rounded-xl bg-white p-4 ring-1 ring-slate-200">
          <header class="mb-2 flex items-baseline gap-2">
            <span class="text-xs font-bold tabular-nums text-slate-400">{{ s.seq_no ?? '' }}</span>
            <h2 class="m-0 text-base font-bold text-slate-800">{{ s.name }}</h2>
            <span v-if="!s.is_enrolled" class="rounded border border-amber-200 bg-amber-50 px-1.5 text-xs font-semibold text-amber-700">졸업생</span>
            <span class="ml-auto font-mono text-xs text-slate-400">{{ s.student_code }}</span>
          </header>

          <p v-if="!appsOf(s.id).length" class="m-0 text-xs text-slate-400">지원 없음</p>
          <ol v-else class="m-0 flex list-none flex-col gap-2 p-0">
            <li v-for="(a, i) in appsOf(s.id)" :key="`${a.track_id}-${a.round_id}`" class="rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
              <div class="flex flex-wrap items-center gap-1.5 text-xs">
                <span class="font-bold text-slate-400">{{ i + 1 }}.</span>
                <span v-if="roundTag(a)" class="rounded bg-indigo-50 px-1.5 font-semibold text-indigo-700">{{ roundTag(a) }}</span>
                <span v-if="outcomeTag(a)" class="rounded border px-1.5 font-semibold" :class="outcomeTag(a).cls">{{ outcomeTag(a).text }}</span>
                <span v-if="a.univ_calc_score != null" class="rounded border border-violet-200 bg-violet-50 px-1.5 font-semibold text-violet-700">환산 {{ a.univ_calc_score }}점</span>
              </div>
              <p class="m-0 mt-1 text-sm font-medium" :class="isStruck(a) ? 'text-slate-400 line-through' : 'text-slate-800'">
                {{ a.univ_name }} — {{ a.track_name }}<template v-if="a.department_name"> · {{ a.department_name }}</template>
              </p>
              <div v-if="editable(a)" class="mt-1.5 flex gap-1.5">
                <button type="button" class="cursor-pointer rounded border border-blue-200 bg-white px-2 py-0.5 text-xs font-semibold text-blue-600 hover:bg-blue-50" @click="fixing = a">고치기</button>
                <button type="button" class="cursor-pointer rounded border border-red-200 bg-white px-2 py-0.5 text-xs font-semibold text-red-600 hover:bg-red-50" @click="withdraw(a)">지원 취소</button>
              </div>
            </li>
          </ol>
        </article>
      </div>
    </template>

    <ApplicationEditorDialog
      v-if="fixing"
      :student="studentOf(fixing)"
      :app="fixing"
      @close="fixing = null"
      @saved="afterSave"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useLoginStore } from '../../stores/loginStore.js'
import { popup } from '../common/popup.js'
import GuideFold from '../common/GuideFold.vue'
import ApplicationEditorDialog from './ApplicationEditorDialog.vue'
import { roundTag, outcomeTag, isStruck } from './applicationStatus.js'
import { fetchLiveRound, homeroomStudentList, homeroomApplications, homeroomRemoveApplication } from '../../api/homeroomDesk.js'

const VIEWS = [
  { id: 'all', label: '전체' },
  { id: 'applied', label: '지원한 학생' },
  { id: 'none', label: '지원 안 한 학생' },
]

const auth = useLoginStore()
const round = ref(null)
const students = ref([])
const classApps = ref([])
const loadFailure = ref('')
const view = ref('all')
const fixing = ref(null)

const heading = computed(() => {
  if (auth.grade === 'all') return '전체 학생 (3학년 + 졸업생)'
  if (Number(auth.grade) === 0) return '졸업생 학급'
  if (!Number(auth.classNo)) return `${auth.grade}학년 전체 학급`
  return `${auth.grade}학년 ${auth.classNo}반`
})

const appsByStudent = computed(() => {
  const map = new Map()
  for (const a of classApps.value) {
    if (!map.has(a.student_id)) map.set(a.student_id, [])
    map.get(a.student_id).push(a)
  }
  return map
})
const appsOf = (id) => appsByStudent.value.get(id) || []
const appliedCount = computed(() => students.value.filter((s) => appsOf(s.id).length).length)
const shown = computed(() => {
  if (view.value === 'applied') return students.value.filter((s) => appsOf(s.id).length)
  if (view.value === 'none') return students.value.filter((s) => !appsOf(s.id).length)
  return students.value
})

// 지금 진행 중인 차수의 지원만 고치거나 취소할 수 있다
const editable = (a) => !!round.value && a.round_id === round.value.id && !a.abandoned
const studentOf = (a) => students.value.find((s) => s.id === a.student_id) || { id: a.student_id, name: a.name, is_enrolled: true, gpa_overall: a.gpa_overall }

const guide = computed(() => (students.value.length
  ? {
      key: 'homeroom-list',
      title: '도움말 — 우리 반 지원 현황',
      intro: '담당 학급 학생마다 지원한 대학·전형을 카드로 보여 줍니다.',
      items: [
        '위의 [전체 / 지원한 학생 / 지원 안 한 학생]으로 보고 싶은 학생만 추릴 수 있습니다.',
        '지금 진행 중인 차수의 지원에만 "고치기"와 "지원 취소"가 나옵니다.',
        '"고치기"에서는 전형·학과·대학별 환산점수를 바꿀 수 있습니다.',
        '줄이 그어진 지원은 학생이 포기했거나 최종 마감에서 뽑히지 않은 것입니다.',
      ],
    }
  : {
      key: 'homeroom-nobody',
      title: '도움말 — 아직 우리 반 학생이 없습니다',
      intro: '학생 명단은 관리자가 한꺼번에 등록합니다. 이 화면에서는 추가할 수 없습니다.',
      items: [
        '담당 학급 학생이 보이지 않으면 학교장추천 담당 선생님께 명단 등록을 요청하세요.',
        '명단이 등록되면 학생과 지원 현황이 이 화면에 나타납니다.',
      ],
    }))

async function load() {
  loadFailure.value = ''
  try {
    const [r, sts, apps] = await Promise.all([fetchLiveRound(), homeroomStudentList(), homeroomApplications()])
    round.value = r
    students.value = sts
    classApps.value = apps
  } catch (e) {
    round.value = null
    students.value = []
    classApps.value = []
    loadFailure.value = e?.message || '오류가 났습니다'
  }
}

async function withdraw(a) {
  const ok = await popup.ask({
    title: '지원 취소',
    message: `${a.name} 학생의 ${a.univ_name} ${a.track_name} 지원을 취소할까요?\n차수가 진행 중이면 다시 등록할 수 있습니다.`,
    yes: '지원 취소',
    tone: 'caution',
  })
  if (!ok) return
  try {
    await homeroomRemoveApplication(a.student_id, a.track_id, a.round_id)
    classApps.value = await homeroomApplications()
  } catch (e) {
    await popup.tell({ title: '취소하지 못했습니다', message: e?.message, tone: 'fail' })
  }
}

async function afterSave() {
  fixing.value = null
  classApps.value = await homeroomApplications()
}

onMounted(load)
</script>
