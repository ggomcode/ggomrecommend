<template>
  <div class="flex h-full min-h-0 flex-col px-4 py-4 sm:px-10">
    <header class="mb-3 flex shrink-0 flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="m-0 text-2xl font-semibold text-slate-800">대학 설정</h1>
        <p class="m-0 text-sm text-slate-500">학교장추천으로 지원할 수 있는 대학·전형 모집요강입니다.</p>
      </div>
      <div class="items-center gap-2 flex">
        <div class="flex rounded-lg border border-slate-200 bg-white p-0.5" role="radiogroup" aria-label="구분">
          <button
            v-for="t in TERMS"
            :key="t"
            type="button"
            role="radio"
            :aria-checked="term === t"
            class="cursor-pointer rounded-md px-4 py-1.5 text-sm font-bold"
            :class="term === t ? (t === '정시' ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white') : 'text-slate-600 hover:bg-slate-100'"
            @click="term = t"
          >{{ t }}</button>
        </div>
        <span v-if="term !== runningTerm" class="text-xs font-semibold text-amber-700">지금 운영: {{ runningTerm }} (바꾸기는 [학교장 추천 선발])</span>
      </div>
    </header>

    <details class="mb-3 shrink-0 rounded-xl border border-blue-200 bg-blue-50 p-3">
      <summary class="cursor-pointer text-sm font-bold text-blue-900">
        {{ term }} 모집요강 엑셀 올리기 · 내려받기 · 되돌리기
        <span class="text-xs font-semibold text-blue-600">— 그 대입 연도의 {{ term }} 자료만 바뀝니다</span>
      </summary>
      <div class="mt-3 rounded-lg border border-blue-100 bg-white p-3">
        <TrackXlsxUploadPanel kind="principal" :term="term" @changed="reload" />
      </div>
    </details>

    <div class="mb-3 flex shrink-0 flex-wrap items-center gap-3">
      <label class="relative">
        <Search :size="15" class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input v-model="keyword" type="search" placeholder="대학명·전형명·지역 찾기" class="w-64 rounded-lg border border-slate-300 bg-white py-1.5 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400" />
      </label>
      <span class="text-sm text-slate-500">{{ shown.length }}건</span>
      <div class="ml-auto flex gap-2">
        <button type="button" class="flex cursor-pointer items-center gap-1 rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-bold text-white hover:bg-blue-700" @click="opened = { form: blankForm(term), isNew: true }">
          <Plus :size="15" /> {{ term }} 대학 추가
        </button>
        <button v-if="all.length" type="button" class="flex cursor-pointer items-center gap-1 rounded-lg border border-green-300 bg-green-50 px-3.5 py-1.5 text-sm font-medium text-green-700 hover:bg-green-100 disabled:opacity-50" :disabled="exporting" @click="backup">
          <Download :size="15" /> {{ exporting ? '만드는 중…' : '지금 자료 백업 (엑셀)' }}
        </button>
      </div>
    </div>

    <p v-if="error" class="mb-2 shrink-0 text-sm text-red-500">{{ error }}</p>

    <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
      <p v-if="isLoading" class="py-16 text-center text-slate-400">모집요강을 불러오는 중…</p>
      <div v-else-if="!shown.length" class="px-5 py-14 text-center">
        <p class="m-0 text-lg font-bold text-slate-800">{{ keyword.trim() ? '찾는 대학이 없습니다' : `등록된 ${term} 학교장추천 모집요강이 없습니다` }}</p>
        <p v-if="!keyword.trim()" class="m-0 mt-1 text-sm text-slate-500">위의 [{{ term }} 모집요강 엑셀 올리기]로 한꺼번에 올리거나, [{{ term }} 대학 추가]로 한 곳씩 넣으세요.</p>
      </div>
      <div v-else class="min-h-0 flex-1 overflow-auto">
        <table class="w-full min-w-250 border-separate border-spacing-0 text-left text-sm">
          <thead class="sticky top-0 z-10 bg-slate-50 text-xs text-slate-500">
            <tr>
              <th v-for="c in COLUMNS" :key="c" class="border-b-2 border-slate-200 px-3 py-2.5 font-semibold">{{ c }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in shown" :key="r.id || r.seq_no" class="align-top hover:bg-slate-50">
              <td class="border-b border-slate-100 px-3 py-2.5 text-center text-slate-400 tabular-nums">{{ r.seq_no }}</td>
              <td class="border-b border-slate-100 px-3 py-2.5 text-slate-600">{{ r.region }}</td>
              <td class="border-b border-slate-100 px-3 py-2.5">
                <button type="button" class="cursor-pointer text-left font-bold text-blue-600 hover:underline" @click="opened = { form: toEditForm(r), isNew: false }">{{ r.univ_name }}</button>
                <p class="m-0 flex items-center gap-1.5 text-xs">
                  <span v-if="trackKind(r)" class="rounded-full border px-1.5 font-bold" :class="KIND_TONE[trackKind(r)] || KIND_TONE.etc">{{ trackKind(r) }}</span>
                  <span class="font-medium text-blue-700">{{ r.track_name }}</span>
                </p>
              </td>
              <td class="border-b border-slate-100 px-3 py-2.5 text-slate-600">{{ quotaLimitText(r.quota_limit, enrolledCount) }}</td>
              <td class="whitespace-pre-line break-keep border-b border-slate-100 px-3 py-2.5 text-slate-600">{{ r.grad_condition || '-' }}</td>
              <td class="whitespace-pre-line break-keep border-b border-slate-100 px-3 py-2.5 font-medium text-slate-800">{{ r.csat_min || '-' }}</td>
              <td class="whitespace-pre-line break-keep border-b border-slate-100 px-3 py-2.5 text-slate-600">{{ r.target_students || '-' }}</td>
              <td class="whitespace-pre-line break-keep border-b border-slate-100 px-3 py-2.5 text-slate-500">{{ r.remarks || '-' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <TrackDetailDialog
      v-if="opened"
      :key="opened.form.id || 'new'"
      :initial="opened.form"
      :is-new="opened.isNew"
      :enrolled-count="enrolledCount"
      @close="opened = null"
      @saved="afterSave"
      @removed="afterRemove"
    />
  </div>
</template>

<script setup>
import { saveFile } from '../../utils/saveFile.js'
import { ref, computed, onMounted } from 'vue'
import { Search, Plus, Download } from 'lucide-vue-next'
import { getRegionalRecommendations, exportRegionalRecommendations, getDisclosureCount } from '../../api/selectionDesk.js'
import { getPrincipalTerm } from '../../utils/principalTerm'
import TrackXlsxUploadPanel from './TrackXlsxUploadPanel.vue'
import TrackDetailDialog from './univ/TrackDetailDialog.vue'
import { quotaLimitText, trackKind, filterTracks, toEditForm, blankForm } from './univ/trackListRules.js'

const TERMS = ['수시', '정시']
const COLUMNS = ['No', '지역', '대학 · 전형', '인원제한', '졸업년도 조건', '수능최저학력기준', '본교 지원 가능', '사전마감']
const KIND_TONE = { 교과: 'border-blue-200 bg-blue-100 text-blue-800', 종합: 'border-purple-200 bg-purple-100 text-purple-800', etc: 'border-slate-200 bg-slate-100 text-slate-700' }

const term = ref('수시')
const runningTerm = ref('수시')
const all = ref([])
const isLoading = ref(false)
const error = ref('')
const keyword = ref('')
const exporting = ref(false)
const enrolledCount = ref(null) // 정보공시 재학생 수 (인원제한 % 를 사람 수로)
const opened = ref(null) // { form, isNew }

const shown = computed(() => filterTracks(all.value, term.value, keyword.value))

async function reload() {
  isLoading.value = true
  try {
    all.value = await getRegionalRecommendations()
  } catch (e) {
    error.value = e.message || '모집요강을 불러오지 못했습니다.'
  } finally {
    isLoading.value = false
  }
}

async function afterSave(savedTerm) {
  term.value = savedTerm
  await reload()
  if (opened.value?.isNew) opened.value = null
}
async function afterRemove() {
  opened.value = null
  await reload()
}

async function backup() {
  exporting.value = true
  error.value = ''
  try {
    const blob = await exportRegionalRecommendations()
    saveFile(blob, `학교장추천전형요강_백업_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.xlsx`)
  } catch (e) {
    error.value = e.message || '백업 파일을 만들지 못했습니다.'
  } finally {
    exporting.value = false
  }
}

onMounted(async () => {
  getPrincipalTerm().then((t) => { runningTerm.value = t; term.value = t }).catch(() => {})
  reload()
  try { enrolledCount.value = await getDisclosureCount() } catch { /* 모르면 % 그대로 */ }
})
</script>
