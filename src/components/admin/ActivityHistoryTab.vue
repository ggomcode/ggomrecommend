<template>
  <div class="px-4 py-8 sm:px-10">
    <header class="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <p class="m-0 mb-1 text-base text-slate-400">관리자</p>
        <h1 class="m-0 text-2xl font-semibold text-slate-800">작업 기록</h1>
      </div>
      <button
        type="button"
        class="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-base font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-40"
        :disabled="exporting || total === 0"
        @click="exportExcel"
      >
        <Download :size="16" />
        {{ exporting ? '파일 만드는 중…' : '엑셀로 내려받기' }}
      </button>
    </header>

    <GuideFold class="mb-5" storage-key="activity-history" :title="GUIDE.title" :intro="GUIDE.intro" :items="GUIDE.items" />

    <!-- 고르기 -->
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <select
        v-model="pick"
        class="rounded-lg border border-slate-200 bg-white py-2 pl-3 pr-8 text-base text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
        aria-label="작업 종류"
      >
        <option value="">모든 작업</option>
        <optgroup v-for="g in ACTIVITY_GROUPS" :key="g.name" :label="g.name">
          <option v-for="item in g.items" :key="item.label" :value="item.codes.join(',')">{{ item.label }}</option>
        </optgroup>
      </select>
      <span class="text-base text-slate-500">
        <template v-if="isLoading && !rows.length">불러오는 중…</template>
        <template v-else>{{ total.toLocaleString() }}건<template v-if="rows.length < total"> 중 {{ rows.length.toLocaleString() }}건 표시</template></template>
      </span>
    </div>

    <p v-if="problem" class="m-0 mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-base text-red-600">{{ problem }}</p>

    <!-- 날짜별 묶음 -->
    <section
      v-for="day in days"
      :key="day.key"
      class="mb-4 overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-900/5"
    >
      <h2 class="m-0 flex items-baseline gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-base font-semibold text-slate-700">
        {{ day.title }}
        <span class="text-sm font-normal text-slate-400">{{ day.items.length }}건</span>
      </h2>
      <ul class="m-0 list-none divide-y divide-slate-100 p-0">
        <li
          v-for="row in day.items"
          :key="row.id"
          class="grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1 px-4 py-3 sm:grid-cols-[4.5rem_11rem_12rem_1fr] sm:items-center"
        >
          <time class="font-mono text-sm text-slate-500" :datetime="row.when">{{ row.time }}</time>
          <span class="text-sm font-semibold text-slate-800">{{ row.who }}</span>
          <span class="col-start-2 sm:col-start-auto">
            <span class="inline-block rounded-full border px-2.5 py-0.5 text-xs font-bold" :class="row.kind.toneClass" :title="row.kind.group">
              {{ row.kind.label }}
            </span>
          </span>
          <span class="col-start-2 min-w-0 break-all text-sm text-slate-600 sm:col-start-auto">
            <strong v-if="row.target" class="mr-1.5 font-medium text-slate-800">{{ row.target }}</strong>{{ row.note }}
          </span>
        </li>
      </ul>
    </section>

    <p v-if="!isLoading && !rows.length && !problem" class="m-0 rounded-xl bg-white px-4 py-12 text-center text-base text-slate-400 shadow-sm ring-1 ring-slate-900/5">
      남은 작업 기록이 없습니다.
    </p>

    <div v-if="rows.length < total" class="mt-2 text-center">
      <button
        type="button"
        class="cursor-pointer rounded-lg border border-slate-200 bg-white px-5 py-2 text-base text-slate-600 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-40"
        :disabled="isLoading"
        @click="loadMore"
      >{{ isLoading ? '불러오는 중…' : `${Math.min(PAGE_SIZE, total - rows.length)}건 더 보기` }}</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { Download } from 'lucide-vue-next'
import GuideFold from '../common/GuideFold.vue'
import { listActivity } from '../../api/selectionDesk.js'
import { ACTIVITY_GROUPS, describeActivity } from '../../data/activityCatalog.js'

const GUIDE = {
  title: '도움말 — 작업 기록',
  intro: '관리자와 선생님이 시스템에서 한 주요 작업이 자동으로 쌓이는 곳입니다. 여기서는 고치거나 지울 수 없습니다.',
  items: [
    '차수 접수·마감, 점수 계산, 추천 확정, 명단 가져오기, 비밀번호 변경 같은 작업이 남습니다.',
    '작업 종류를 고르면 그 작업만 봅니다. 최근 기록부터 보이고, 아래 \'더 보기\'로 이어서 불러옵니다.',
    '\'엑셀로 내려받기\'는 지금 고른 조건의 기록 전체를 파일로 받습니다. 학생 이름이 들어 있으니 다 쓰면 지워 주세요.',
  ],
}

const PAGE_SIZE = 50
const EXPORT_PAGE = 500
const EXPORT_LIMIT = 20000

const pick = ref('') // '' 또는 'CODE1,CODE2'
const raw = ref([])
const total = ref(0)
const isLoading = ref(false)
const exporting = ref(false)
const problem = ref('')

const filter = () => (pick.value ? { actions: pick.value.split(',') } : {})
const errorText = (e) => e?.message || String(e || '') || '기록을 불러오지 못했습니다.'

// ── 한 줄 정리 ──
const two = (n) => String(n).padStart(2, '0')
const WEEK = ['일', '월', '화', '수', '목', '금', '토']
const dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`

// 기록에 따로 적힌 설명이 없을 때, 남은 값으로 짧은 설명을 만든다
const NOTE_PARTS = [
  ['inserted', (v) => `${v}건 추가`],
  ['updated', (v) => `${v}건 고침`],
  ['rows', (v) => `${v}줄`],
  ['calculated', (v) => `${v}명 계산`],
  ['sealed_units', (v) => `모집단위 ${v}개 자동 확정`],
  ['hand_units', (v) => (v > 0 ? `직접 처리할 모집단위 ${v}개` : '')],
  ['student_type', (v) => (v === 'enrolled' ? '재학생' : '졸업생')],
  ['auto', (v) => (v ? '지원 변경으로 자동 해제' : '직접 해제')],
  ['source', (v) => String(v)],
]
function noteOf(log) {
  if (log.details_text && log.details_text !== '-') return log.details_text
  const d = log.detail && typeof log.detail === 'object' ? log.detail : {}
  const bits = NOTE_PARTS.filter(([k]) => d[k] != null).map(([k, f]) => f(d[k])).filter(Boolean)
  return bits.join(', ')
}

function tidy(log) {
  const when = log.at || log.created_at || ''
  const d = when ? new Date(when) : null
  const target = log.target_name && log.target_name !== '-' ? log.target_name : ''
  return {
    id: log.id,
    when,
    date: d,
    time: d ? `${two(d.getHours())}:${two(d.getMinutes())}` : '',
    who: log.actor_name || '시스템',
    kind: describeActivity(log.action),
    target,
    note: noteOf(log),
  }
}

const rows = computed(() => raw.value.map(tidy))

const days = computed(() => {
  const out = []
  for (const r of rows.value) {
    const key = r.date ? dayKey(r.date) : '날짜 없음'
    let bucket = out[out.length - 1]
    if (!bucket || bucket.key !== key) {
      const title = r.date ? `${r.date.getMonth() + 1}월 ${r.date.getDate()}일 (${WEEK[r.date.getDay()]}) · ${r.date.getFullYear()}` : key
      bucket = { key, title, items: [] }
      out.push(bucket)
    }
    bucket.items.push(r)
  }
  return out
})

// ── 불러오기 ──
async function fetchPage(page, perPage) {
  return listActivity({ page, per_page: perPage, ...filter() })
}

async function reload() {
  isLoading.value = true
  problem.value = ''
  try {
    const res = await fetchPage(1, PAGE_SIZE)
    raw.value = res.rows || []
    total.value = res.total || 0
  } catch (e) {
    raw.value = []
    total.value = 0
    problem.value = errorText(e)
  } finally {
    isLoading.value = false
  }
}

async function loadMore() {
  if (isLoading.value) return
  isLoading.value = true
  try {
    // 쪽 번호는 지금까지 받은 개수로 계산 (그사이 새 기록이 생기면 몇 줄 겹칠 수 있어 id 로 거름)
    const nextPage = Math.floor(raw.value.length / PAGE_SIZE) + 1
    const res = await fetchPage(nextPage, PAGE_SIZE)
    const seen = new Set(raw.value.map((r) => r.id))
    raw.value = raw.value.concat((res.rows || []).filter((r) => !seen.has(r.id)))
    total.value = res.total || total.value
  } catch (e) {
    problem.value = errorText(e)
  } finally {
    isLoading.value = false
  }
}

watch(pick, reload)
onMounted(reload)

// ── 엑셀 내려받기: 지금 고른 조건의 기록 전체 ──
async function exportExcel() {
  exporting.value = true
  problem.value = ''
  try {
    const all = []
    for (let page = 1; all.length < Math.min(total.value, EXPORT_LIMIT); page++) {
      const res = await fetchPage(page, EXPORT_PAGE)
      const got = res.rows || []
      all.push(...got)
      if (got.length < EXPORT_PAGE) break
    }
    const sheetRows = all.map(tidy).map((r) => ({
      날짜: r.date ? dayKey(r.date) : '',
      시각: r.time,
      한사람: r.who,
      분류: r.kind.group,
      작업: r.kind.label,
      대상: r.target,
      내용: r.note,
    }))
    const XLSX = await import('xlsx')
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(sheetRows), '작업기록')
    XLSX.writeFile(book, `작업기록_${dayKey(new Date()).replaceAll('-', '')}.xlsx`)
  } catch (e) {
    problem.value = `파일을 만들지 못했습니다: ${errorText(e)}`
  } finally {
    exporting.value = false
  }
}
</script>
