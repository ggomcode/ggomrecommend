<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm" @click.self="emit('close')">
      <section
        ref="panel"
        tabindex="-1"
        class="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl outline-none"
        @keydown.esc="emit('close')"
      >
        <header class="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div>
            <p class="m-0 text-xs font-semibold text-slate-400">{{ roundTitle }} · {{ statusText }}</p>
            <h2 class="m-0 mt-0.5 text-lg font-bold text-slate-800">{{ heading }}</h2>
            <p class="m-0 mt-0.5 text-xs text-slate-500">{{ graduate ? '담당' : '담임' }} {{ cls.teacher_name || (graduate ? '관리자' : '미배정') }}</p>
          </div>
          <button type="button" class="flex size-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600" title="닫기 (ESC)" @click="emit('close')">
            <X :size="20" />
          </button>
        </header>

        <div class="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-100 px-6 py-3 text-sm">
          <span v-for="m in metrics" :key="m.label" class="text-slate-500">
            {{ m.label }} <b class="ml-1 tabular-nums" :class="m.cls">{{ m.value }}</b>
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-3 px-6 pt-3">
          <div class="flex rounded-lg border border-slate-200 p-0.5">
            <button
              v-for="v in views"
              :key="v.id"
              type="button"
              class="cursor-pointer rounded-md px-3 py-1 text-xs font-semibold"
              :class="view === v.id ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'"
              @click="view = v.id"
            >{{ v.label }} {{ v.count }}</button>
          </div>
          <label class="relative ml-auto w-full max-w-60">
            <Search :size="14" class="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input v-model="keyword" type="search" placeholder="이름·학번·대학 찾기" class="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-2 text-xs focus:border-blue-500 focus:outline-none" />
          </label>
        </div>

        <div class="min-h-60 flex-1 overflow-y-auto px-6 py-3">
          <p v-if="busy" class="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
            <RefreshCw :size="16" class="animate-spin" /> 명단을 불러오는 중…
          </p>
          <p v-else-if="failed" class="py-16 text-center text-sm text-red-500">명단을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>
          <p v-else-if="!shown.length" class="py-16 text-center text-sm text-slate-400">{{ emptyText }}</p>
          <ul v-else class="m-0 list-none divide-y divide-slate-100 p-0">
            <li v-for="(s, i) in shown" :key="s.id" class="flex gap-4 py-3">
              <span class="w-8 shrink-0 pt-0.5 text-right text-xs font-semibold tabular-nums text-slate-400">{{ s.seq_no || i + 1 }}</span>
              <div class="w-32 shrink-0">
                <p class="m-0 text-sm font-bold text-slate-800">
                  {{ s.name }}
                  <span v-if="!s.is_enrolled" class="ml-1 rounded border border-amber-200 bg-amber-50 px-1 text-xs font-semibold text-amber-700">졸업생</span>
                </p>
                <p class="m-0 font-mono text-xs text-slate-400">{{ s.student_code || '—' }}</p>
                <p class="m-0 text-xs text-slate-500">내신 {{ s.gpa_overall != null ? Number(s.gpa_overall).toFixed(2) : '—' }}</p>
              </div>
              <div class="min-w-0 flex-1">
                <p v-if="!s.apps.length" class="m-0 pt-0.5 text-xs text-slate-400">지원 없음</p>
                <ol v-else class="m-0 flex list-none flex-col gap-1 p-0">
                  <li v-for="(a, k) in s.apps" :key="`${a.univ_id || a.track_id}-${k}`" class="flex flex-wrap items-center gap-1.5 text-xs">
                    <span class="font-bold text-slate-400">{{ k + 1 }}.</span>
                    <span v-if="multi && (a.round || a.round_id)" class="rounded bg-indigo-50 px-1 font-semibold text-indigo-700">{{ roundLabel(a.round || a.round_id) }}</span>
                    <span class="font-semibold text-slate-800" :class="{ 'line-through opacity-50': a.abandoned || a.excluded }">
                      {{ a.univ_name }} — {{ a.track_name }}<span v-if="a.department_name" class="font-normal text-slate-500"> {{ a.department_name }}</span>
                    </span>
                    <span class="rounded border px-1.5 font-semibold" :class="badge(a).cls">{{ badge(a).text }}</span>
                  </li>
                </ol>
              </div>
            </li>
          </ul>
        </div>

        <footer class="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-6 py-3">
          <button type="button" class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40" :disabled="!applied.length" @click="print(true)">
            <Printer :size="13" /> 지원자만 인쇄
          </button>
          <button type="button" class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40" :disabled="!roster.length" @click="print(false)">
            <Printer :size="13" /> 학급 전체 인쇄
          </button>
          <button type="button" class="ml-auto flex cursor-pointer items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700" @click="emit('go-rounds')">
            추천 확정은 [학교장 추천 선발]에서 <ArrowRight :size="13" />
          </button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { X, Search, RefreshCw, Printer, ArrowRight } from 'lucide-vue-next'
import { roundLabel } from '../../../utils/principalTerm'
import { printClassApplicationsReport } from '../../../utils/printTemplates.js'
import { loadClassRoster, isGraduateClass } from './classRoster.js'
import { applicationBadge } from './dashboardRules.js'

const given = defineProps({
  cls: { type: Object, required: true },
  roundRef: { type: [Number, Array], default: null },
  roundTitle: { type: String, default: '' },
  statusText: { type: String, default: '' },
  multi: { type: Boolean, default: false },
  finalized: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'go-rounds'])

const panel = ref(null)
const roster = ref([])
const busy = ref(true)
const failed = ref(false)
const keyword = ref('')
const view = ref(given.cls.submitted > 0 ? 'applied' : 'all')

const graduate = computed(() => isGraduateClass(given.cls))
const heading = computed(() => (graduate.value ? '졸업생 지원 현황' : `${given.cls.grade}학년 ${given.cls.class_no}반 지원 현황`))
const applied = computed(() => roster.value.filter((s) => s.apps.length))
const notApplied = computed(() => roster.value.filter((s) => !s.apps.length))
const caseCount = computed(() => roster.value.reduce((n, s) => n + s.apps.length, 0))

const metrics = computed(() => [
  { label: '학생', value: `${roster.value.length}명`, cls: 'text-slate-800' },
  { label: '지원', value: `${applied.value.length}명`, cls: 'text-blue-700' },
  { label: '미지원', value: `${notApplied.value.length}명`, cls: 'text-amber-700' },
  { label: '지원 건수', value: `${caseCount.value}건`, cls: 'text-indigo-700' },
])
const views = computed(() => [
  { id: 'applied', label: '지원', count: applied.value.length },
  { id: 'none', label: '미지원', count: notApplied.value.length },
  { id: 'all', label: '전체', count: roster.value.length },
])

const shown = computed(() => {
  const base = view.value === 'applied' ? applied.value : view.value === 'none' ? notApplied.value : roster.value
  const q = keyword.value.trim().toLowerCase()
  if (!q) return base
  const hit = (v) => String(v || '').toLowerCase().includes(q)
  return base.filter((s) => hit(s.name) || hit(s.student_code) || s.apps.some((a) => hit(a.univ_name) || hit(a.track_name) || hit(a.department_name)))
})
const emptyText = computed(() => {
  if (keyword.value.trim()) return '찾는 학생이 없습니다.'
  if (view.value === 'applied') return '이 학급에서 지원한 학생이 없습니다.'
  if (view.value === 'none') return '모두 지원했습니다.'
  return '등록된 학생이 없습니다. 학생 명단을 먼저 올려 주세요.'
})

const badge = (a) => applicationBadge(a, { multi: given.multi, finalized: given.finalized })

function print(appliedOnly) {
  printClassApplicationsReport({
    className: graduate.value ? '졸업생' : `${given.cls.grade}학년 ${given.cls.class_no}반`,
    teacherName: given.cls.teacher_name || (graduate.value ? '관리자' : ''),
    roundTitle: given.roundTitle,
    roundStatus: given.statusText,
    students: roster.value,
    appliedOnly,
  })
}

onMounted(async () => {
  await nextTick()
  panel.value?.focus()
  try {
    roster.value = await loadClassRoster(given.cls, given.roundRef)
  } catch (e) {
    console.error('학급 명단 불러오기 실패:', e)
    failed.value = true
  } finally {
    busy.value = false
  }
})
</script>
