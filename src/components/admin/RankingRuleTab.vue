<template>
  <div class="mx-auto w-full max-w-4xl px-4 py-8 sm:px-10">
    <header class="mb-6">
      <h1 class="m-0 text-2xl font-semibold text-slate-800">추천 순위 규칙</h1>
      <p class="m-0 mt-1 text-sm text-slate-500">같은 대학·모집단위, 같은 차수에 지원한 학생끼리 아래 순서대로 비교해 순위를 매깁니다.</p>
    </header>

    <section class="rounded-xl bg-white p-6 ring-1 ring-slate-200">
      <ol class="m-0 flex list-none flex-col gap-3 p-0">
        <li v-for="(r, i) in RULES" :key="r.title" class="flex gap-4">
          <span class="flex size-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">{{ i + 1 }}</span>
          <div>
            <p class="m-0 font-semibold text-slate-800">{{ r.title }}</p>
            <p class="m-0 mt-0.5 text-sm text-slate-500">{{ r.body }}</p>
          </div>
        </li>
      </ol>
      <div class="mt-5 grid gap-3 border-t border-slate-100 pt-4 text-sm text-slate-600 sm:grid-cols-2">
        <p class="m-0"><b class="text-slate-800">같은 순위</b> — 재학 여부·환산점수·석차등급이 모두 같으면 같은 순위를 주고, 다음 순위는 그 인원만큼 건너뜁니다 (1, 1, 3위).</p>
        <p class="m-0"><b class="text-slate-800">추천 인원</b> — 입력이 끝나면 모집단위 정원 안의 순위는 추천, 넘는 순위는 '추천인원 초과(성적 미달)'로 정해집니다. 관리자가 [학교장 추천 선발]에서 직접 바꿀 수 있습니다.</p>
      </div>
    </section>

    <section class="mt-5 rounded-xl bg-white p-6 ring-1 ring-slate-200">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 class="m-0 text-base font-semibold text-slate-700">석차등급 준비 상태 (재학생)</h2>
        <button type="button" class="flex cursor-pointer items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700" @click="goTab('students')">
          학생 관리에서 석차연명부 올리기 <ArrowRight :size="15" />
        </button>
      </div>
      <p v-if="readyInfo === null" class="m-0 text-sm text-slate-400">불러오는 중…</p>
      <p v-else-if="readyInfo.error" class="m-0 text-sm text-red-500">{{ readyInfo.error }}</p>
      <template v-else>
        <div class="grid grid-cols-3 gap-3">
          <div v-for="c in cells" :key="c.label" class="rounded-lg px-4 py-3" :class="c.bg">
            <p class="m-0 text-xs text-slate-500">{{ c.label }}</p>
            <p class="m-0 mt-0.5 text-xl font-bold tabular-nums" :class="c.fg">{{ c.value }}명</p>
          </div>
        </div>
        <p v-if="readyInfo.missing" class="m-0 mt-3 text-sm text-amber-700">
          석차등급이 없는 학생은 같은 환산점수끼리 비교할 때 맨 뒤로 갑니다. 학생 명단 화면에서 유니브 엑셀(석차연명부)을 올리면 채워집니다.
        </p>
      </template>
    </section>

    <section class="mt-5 rounded-xl bg-slate-50 p-5 text-sm text-slate-600 ring-1 ring-slate-200">
      <p class="m-0"><b class="text-slate-700">대학 환산점수</b>는 담임교사가 [지원자 등록]에서 지원마다 입력합니다. 관리자는 [학교장 추천 선발]에서 지원별 점수와 순위를 볼 수 있습니다.</p>
    </section>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { ArrowRight } from 'lucide-vue-next'
import { countGpaReadiness } from './ranking/gpaReadiness.js'

// api/selectionDesk.js listApplicantRows 의 정렬 규칙과 같은 순서 (바꾸면 둘 다 고친다)
const RULES = [
  { title: '재학생이 졸업생보다 앞', body: '재학 여부가 다르면 재학생이 먼저입니다.' },
  { title: '대학 환산점수가 높은 순', body: '담임교사가 입력한 대학별 환산점수입니다. 입력하지 않았거나 0 이하면 0점으로 봅니다.' },
  { title: '전 학년 석차등급이 낮은 순', body: '석차등급이 낮을수록(예: 1.20 이 1.85 보다) 앞입니다. 석차등급이 없거나 0 이하면 같은 환산점수 안에서 맨 뒤입니다.' },
  { title: '학번 순', body: '위가 모두 같으면 학번이 빠른 학생이 앞에 놓입니다. 순위 숫자는 같게 매깁니다.' },
]

const goTab = inject('setActiveTab', () => {})
const readyInfo = ref(null)

const cells = computed(() => {
  const r = readyInfo.value || {}
  return [
    { label: '재학생', value: r.total ?? 0, bg: 'bg-slate-50', fg: 'text-slate-800' },
    { label: '석차등급 있음', value: r.ready ?? 0, bg: 'bg-green-50', fg: 'text-green-700' },
    { label: '석차등급 없음', value: r.missing ?? 0, bg: r.missing ? 'bg-amber-50' : 'bg-slate-50', fg: r.missing ? 'text-amber-700' : 'text-slate-500' },
  ]
})

onMounted(async () => {
  try {
    readyInfo.value = await countGpaReadiness()
  } catch (e) {
    readyInfo.value = { error: `준비 상태를 불러오지 못했습니다: ${e.message || e}` }
  }
})
</script>
