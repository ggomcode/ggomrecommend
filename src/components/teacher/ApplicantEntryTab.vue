<template>
  <div class="flex flex-col px-4 pb-8 pt-8 sm:px-10">
    <header class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <h1 class="m-0 text-2xl font-semibold text-slate-800">지원자 등록</h1>
      <nav class="flex flex-wrap gap-3 text-xs font-semibold" aria-label="한글 양식">
        <a v-for="f in FORMS" :key="f.label" :href="`${baseUrl}data/${encodeURIComponent(f.file)}`" download class="flex items-center gap-1 text-blue-600 hover:underline">
          <FileDown :size="14" /> {{ f.label }}
        </a>
      </nav>
    </header>

    <section v-if="archiveMode" class="mb-4 rounded-xl border border-emerald-300 bg-emerald-50 px-5 py-4">
      <h2 class="m-0 text-sm font-bold text-emerald-900">2027대입 학교장추천 확정 내역 — 열람 전용</h2>
      <p class="m-0 mt-1 text-xs leading-relaxed text-emerald-900">
        이번 추천 선발 신청은 모두 끝났습니다. 2027.02.28까지는 우리 반 학생의 확정 지원 내역을 여기서 계속 볼 수 있습니다.
      </p>
    </section>

    <section class="mb-5 rounded-xl bg-white p-5 ring-1 ring-slate-200">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="m-0 text-base font-bold text-slate-800">지원 지도 안내</h2>
        <span class="text-xs text-slate-500">수시 원서 접수 <b class="text-blue-600">{{ applyPeriod }}</b></span>
      </div>
      <p class="m-0 mt-2 text-sm leading-relaxed text-slate-600">
        <b>학생이 희망하는 대학은 {{ multi ? '1차 선발부터' : '' }} 빠짐없이 미리 신청하도록 지도해 주세요.</b>
        <template v-if="multi"> 앞 차수에서 추천 확정된 자리는 다음 차수에 성적이 더 높은 학생이 지원해도 취소되지 않습니다.</template>
        <template v-else> 교내 심의와 성적 기준으로 추천 확정된 학생의 자리는 그대로 보호됩니다.</template>
      </p>
      <ol v-if="multi" class="m-0 mt-3 grid list-none gap-2 p-0" :class="steps.length > 2 ? 'md:grid-cols-3' : 'md:grid-cols-2'">
        <li v-for="s in steps" :key="s.title" class="rounded-lg bg-slate-50 px-3 py-2.5 text-xs">
          <p class="m-0 font-bold text-slate-800">{{ s.title }}</p>
          <p class="m-0 mt-0.5 text-slate-500">{{ s.body }}</p>
        </li>
      </ol>
      <p class="m-0 mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
        포기 시: {{ multi ? '추천 확정된 학생이 포기원을 내면 그 자리는 다음 차수 남은 정원으로 넘어갑니다.' : '추천 확정된 학생이 포기원을 내면 승인 후 포기 처리됩니다.' }}
      </p>
    </section>

    <p v-if="loadFailure" class="rounded-xl bg-rose-50 px-5 py-6 text-center text-sm font-semibold text-rose-800">지원자 정보를 불러오지 못했습니다: {{ loadFailure }}</p>
    <p v-else-if="!isLoaded" class="py-16 text-center text-slate-400">불러오는 중…</p>
    <p v-else-if="!round && !archiveMode" class="rounded-xl bg-slate-50 px-5 py-12 text-center text-slate-500 ring-1 ring-slate-200">
      진행 중인 추천 선발이 없습니다. 관리자가 추천 선발을 열면 지원을 등록할 수 있습니다.
    </p>

    <div v-else class="flex flex-col gap-5 lg:flex-row">
      <aside class="w-full shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 lg:w-64">
        <p class="m-0 border-b border-slate-100 px-4 py-3 text-xs font-bold text-slate-500">학생 {{ students.length }}명</p>
        <ul class="m-0 max-h-125 list-none overflow-y-auto p-0">
          <li v-for="s in students" :key="s.id">
            <button
              type="button"
              class="flex w-full cursor-pointer items-center gap-2 border-l-4 px-3 py-2.5 text-left hover:bg-slate-50"
              :class="picked?.id === s.id ? 'border-blue-600 bg-blue-50/60' : 'border-transparent'"
              @click="picked = s"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-semibold text-slate-800">{{ s.is_enrolled ? `${s.seq_no}번 ${s.name}` : `${s.name} (졸업생)` }}</span>
                <span class="block font-mono text-xs text-slate-400">{{ s.student_code }}</span>
              </span>
              <span v-if="appsOf(s.id).length" class="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-600">{{ appsOf(s.id).length }}건</span>
            </button>
          </li>
        </ul>
      </aside>

      <section class="min-w-0 flex-1">
        <p v-if="!picked" class="rounded-xl border border-dashed border-slate-300 px-5 py-24 text-center text-slate-400">왼쪽에서 학생을 고르세요.</p>
        <div v-else class="rounded-xl bg-white p-5 ring-1 ring-slate-200">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="m-0 text-base font-bold text-slate-800">{{ picked.name }} 학생의 지원</h2>
              <p class="m-0 text-xs text-slate-400">{{ round ? `${roundLabel(round.id)} 추천 선발` : '확정 내역' }}</p>
            </div>
            <button
              v-if="canAdd"
              type="button"
              class="flex cursor-pointer items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700"
              @click="adding = true"
            ><Plus :size="14" /> 지원 추가</button>
          </div>

          <p v-if="!pickedApps.length" class="py-8 text-center text-xs text-slate-400">
            등록된 지원이 없습니다.<template v-if="canAdd"> "지원 추가"를 눌러 등록하세요.</template>
          </p>
          <ul v-else class="m-0 flex list-none flex-col gap-2 p-0">
            <li v-for="a in pickedApps" :key="a.track_id">
              <button type="button" class="flex w-full cursor-pointer flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left hover:bg-slate-50" @click="opened = a">
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-bold text-slate-800">{{ a.univ_name }} · {{ a.track_name }}</span>
                  <span v-if="a.department_name" class="block text-xs text-slate-400">{{ a.department_name }}</span>
                </span>
                <span class="text-xs font-semibold text-slate-600">{{ scoreText(a) }}</span>
                <span class="rounded border px-2 py-0.5 text-xs font-semibold" :class="liveBadge(a).cls">{{ liveBadge(a).text }}</span>
                <ChevronRight :size="16" class="text-slate-300" />
              </button>
            </li>
          </ul>
        </div>
      </section>
    </div>

    <ApplicationEditorDialog v-if="adding && picked" :student="picked" :round-id="round?.id ?? null" @close="adding = false" @saved="afterAdd" />
    <ApplicationReviewDialog v-if="opened" :app="opened" :student-name="picked?.name ?? ''" @close="opened = null" @changed="afterDelete" />
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { FileDown, Plus, ChevronRight } from 'lucide-vue-next'
import { useLoginStore } from '../../stores/loginStore.js'
import { supabase } from '../../utils/supabaseClient.js'
import { roundLabel, getPrincipalTerm, getTermRoundRange } from '../../utils/principalTerm'
import { isArchive2027Year } from '../../utils/academicYear.js'
import { fetchLiveRound, homeroomStudentList, homeroomApplications } from '../../api/homeroomDesk.js'
import { buildTeacherApplicationsFromKcue, loadKcueArchiveApps } from '../../utils/recommendationKcueAdapter.js'
import ApplicationReviewDialog from './ApplicationReviewDialog.vue'
import ApplicationEditorDialog from './ApplicationEditorDialog.vue'
import { liveBadge, scoreText } from './applicationStatus.js'

const FORMS = [
  { label: '선정 신청서 양식 (HWP)', file: '2027학년도 학교장추천전형 선정 신청서_양식.hwp' },
  { label: '지원 포기원 양식 (HWP)', file: '2027학년도 학교장추천전형 지원 포기원_양식.hwp' },
]
const baseUrl = import.meta.env.BASE_URL || '/'
const auth = useLoginStore()

const round = ref(null)
const roundCount = ref(3)
const applyStart = ref('')
const applyEnd = ref('')
const students = ref([])
const appList = ref([])
const isLoaded = ref(false)
const loadFailure = ref('')
const archiveMode = ref(false) // 2027 확정 원장으로 보여 주는 중 (등록 불가)
const picked = ref(null)
const adding = ref(false)
const opened = ref(null)

const multi = computed(() => roundCount.value > 1)
const applyPeriod = computed(() => (applyStart.value && applyEnd.value ? `${applyStart.value} ~ ${applyEnd.value}` : '미설정'))
const canAdd = computed(() => !!round.value && !archiveMode.value)

// 여러 차수일 때 차수별 역할
const steps = computed(() => Array.from({ length: roundCount.value }, (_, i) => {
  const n = i + 1
  if (n === 1) return { title: '1차 — 본 선발', body: '희망자를 받아 1차 추천자를 확정합니다. 확정된 자리는 끝까지 보장됩니다.' }
  if (n === roundCount.value) return { title: `${n}차 — 마무리 선발`, body: '남은 모집단위와 정원을 마지막으로 접수해 선발을 마칩니다.' }
  return { title: `${n}차 — 남은 정원`, body: '앞 차수 확정자를 뺀 남은 정원만 놓고 이번 신청자끼리 성적순으로 겨룹니다.' }
}))

const byStudent = computed(() => {
  const map = new Map()
  for (const a of appList.value) {
    if (!map.has(a.student_id)) map.set(a.student_id, [])
    map.get(a.student_id).push(a)
  }
  return map
})
const appsOf = (id) => byStudent.value.get(id) || []
const pickedApps = computed(() => (picked.value ? appsOf(picked.value.id) : []))

watch(picked, () => { adding.value = false })

const reloadApps = async () => { appList.value = round.value ? await homeroomApplications(round.value.id) : [] }

function useArchiveData() {
  const kcue = buildTeacherApplicationsFromKcue(null, auth.classNo, auth.grade)
  if (!students.value.length) students.value = kcue.students
  appList.value = kcue.applications
  archiveMode.value = true
}

async function loadSettings() {
  try { roundCount.value = (await getTermRoundRange()).limit } catch { /* 기본 3 */ }
  if (!supabase) return
  try {
    const { data } = await supabase.from('config').select('key, value').in('key', ['susi_apply_start_date', 'susi_apply_end_date'])
    for (const row of data || []) {
      if (row.key === 'susi_apply_start_date') applyStart.value = row.value || ''
      if (row.key === 'susi_apply_end_date') applyEnd.value = row.value || ''
    }
  } catch { /* '미설정' */ }
}

async function load() {
  loadFailure.value = ''
  // 2027 확정 원장은 수시 자료라 2027대입 기간 + 수시 운영일 때만 쓴다 (필요할 때 서버에서 읽는다)
  const archiveYear = isArchive2027Year() && (await getPrincipalTerm()) === '수시'
  if (archiveYear) await loadKcueArchiveApps()
  try {
    round.value = await fetchLiveRound()
    students.value = await homeroomStudentList()
    await reloadApps()
    archiveMode.value = false
    if (archiveYear && !appList.value.length) useArchiveData()
  } catch (e) {
    console.warn('담임 지원 조회 실패:', e)
    if (archiveYear) useArchiveData()
    else loadFailure.value = e?.message || '오류가 났습니다'
  } finally {
    isLoaded.value = true
  }
}

async function afterAdd() {
  adding.value = false
  await reloadApps()
}
async function afterDelete() {
  opened.value = null
  await reloadApps()
}

onMounted(() => {
  loadSettings()
  load()
})
</script>
