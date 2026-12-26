<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" @click.self="emit('close')">
      <section ref="panel" tabindex="-1" class="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl outline-none" @keydown.esc="emit('close')">
        <header class="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div>
            <p class="m-0 flex gap-1.5 text-xs font-bold">
              <span class="rounded px-2 py-0.5" :class="form.term_type === '정시' ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-100 text-indigo-800'">{{ form.term_type || '수시' }}</span>
              <span class="rounded bg-blue-100 px-2 py-0.5 text-blue-800">{{ form.region || '지역 없음' }}</span>
            </p>
            <h3 class="m-0 mt-1 text-lg font-bold text-slate-900">{{ isNew ? `새 ${form.term_type} 대학` : form.univ_name }}</h3>
            <p v-if="form.track_name" class="m-0 text-xs font-semibold text-blue-600">{{ form.track_name }}</p>
          </div>
          <button type="button" class="cursor-pointer rounded-md p-1 text-slate-400 hover:bg-slate-200" title="닫기 (ESC)" @click="emit('close')"><X :size="20" /></button>
        </header>

        <!-- 보기 -->
        <div v-if="!editing" class="flex-1 overflow-y-auto p-6">
          <dl class="m-0 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div v-for="f in VIEW_FIELDS" :key="f.key">
              <dt class="text-xs text-slate-500">{{ f.label }}</dt>
              <dd class="m-0 font-semibold text-slate-800">{{ f.show ? f.show(form, enrolledCount) : form[f.key] || f.empty }}</dd>
            </div>
          </dl>
          <div class="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
            <p class="m-0 text-xs font-bold text-amber-900">수능최저학력기준</p>
            <p class="m-0 mt-1 whitespace-pre-line font-semibold text-amber-950">{{ form.csat_min || '없음' }}</p>
          </div>
        </div>

        <!-- 고치기 / 새로 넣기 -->
        <form v-else id="track-form" class="flex-1 overflow-y-auto p-6" @submit.prevent="save">
          <div class="grid gap-3 sm:grid-cols-2">
            <label v-for="f in EDIT_FIELDS" :key="f.key" class="flex flex-col gap-1 text-xs font-bold text-slate-600">
              {{ f.label }}<span v-if="f.required" class="sr-only">(필수)</span>
              <select v-if="f.options" v-model="form[f.key]" class="rounded-lg border border-slate-300 bg-white py-2 pl-2 pr-8 text-sm font-semibold text-slate-800">
                <option v-for="o in f.options" :key="o.value" :value="o.value">{{ o.label }}</option>
              </select>
              <input v-else v-model="form[f.key]" type="text" :required="f.required" :placeholder="f.placeholder" class="rounded-lg border border-slate-300 p-2 text-sm font-normal text-slate-800" />
            </label>
          </div>
          <label class="mt-3 flex flex-col gap-1 text-xs font-bold text-slate-600">
            수능최저학력기준
            <textarea v-model="form.csat_min" rows="2" class="rounded-lg border border-slate-300 p-2 text-sm font-normal text-slate-800"></textarea>
          </label>
        </form>

        <footer class="flex items-center gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3">
          <template v-if="!editing">
            <button type="button" class="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700" @click="emit('close')">닫기</button>
            <button type="button" class="ml-auto flex cursor-pointer items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700" @click="editing = true"><Pencil :size="13" /> 요강 고치기</button>
          </template>
          <template v-else>
            <button v-if="!isNew" type="button" class="flex cursor-pointer items-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50" :disabled="busy" @click="remove"><Trash2 :size="13" /> 이 항목 지우기</button>
            <button type="button" class="ml-auto cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-600" @click="isNew ? emit('close') : (editing = false)">취소</button>
            <button type="submit" form="track-form" class="cursor-pointer rounded-lg bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50" :disabled="busy">
              {{ busy ? '저장 중…' : isNew ? '추가' : '저장' }}
            </button>
          </template>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, onMounted, nextTick } from 'vue'
import { X, Pencil, Trash2 } from 'lucide-vue-next'
import { createRegionalRecommendation, updateRegionalRecommendation, deleteSingleRegionalRecommendation, syncRegionalToUniversities } from '../../../api/selectionDesk.js'
import { normTerm } from '../../../utils/principalTerm'
import { popup } from '../../common/popup.js'
import { quotaLimitText } from './trackListRules.js'

const given = defineProps({
  /** toEditForm / blankForm 결과 (창 안에서 고쳐도 원본은 그대로) */
  initial: { type: Object, required: true },
  isNew: { type: Boolean, default: false },
  enrolledCount: { type: Number, default: null },
})
/** saved(term): 저장·추가 끝 — 그 구분으로 목록을 바꿔 보여 준다 / removed / close */
const emit = defineEmits(['close', 'saved', 'removed'])

const VIEW_FIELDS = [
  { key: 'track_category', label: '전형유형', empty: '미지정' },
  { key: 'recruitment_quota', label: '모집정원', empty: '-' },
  { key: 'quota_limit', label: '인원제한', show: (f, n) => quotaLimitText(f.quota_limit, n) || '없음' },
  { key: 'grad_condition', label: '졸업년도 조건', empty: '제한없음' },
  { key: 'target_students', label: '본교지원가능여부', empty: '-' },
  { key: 'remarks', label: '사전마감여부', empty: '-' },
]
const EDIT_FIELDS = [
  { key: 'term_type', label: '구분', options: [{ value: '수시', label: '수시' }, { value: '정시', label: '정시' }] },
  { key: 'region', label: '지역' },
  { key: 'univ_name', label: '대학명', required: true },
  { key: 'track_name', label: '전형명', required: true },
  { key: 'track_category', label: '전형유형', options: [{ value: '교과', label: '교과 (학생부교과)' }, { value: '종합', label: '종합 (학생부종합)' }, { value: '기타', label: '기타' }] },
  { key: 'recruitment_quota', label: '모집정원', placeholder: '예: 261' },
  { key: 'quota_limit', label: '인원제한', placeholder: '예: 5, 3%, 없음' },
  { key: 'grad_condition', label: '졸업년도 조건' },
  { key: 'target_students', label: '본교지원가능여부' },
  { key: 'remarks', label: '사전마감여부' },
]

const panel = ref(null)
const form = ref({ ...given.initial })
const editing = ref(given.isNew)
const busy = ref(false)

async function save() {
  const f = form.value
  if (!String(f.univ_name || '').trim() || !String(f.track_name || '').trim()) {
    await popup.tell({ title: '입력 확인', message: '대학명과 전형명은 꼭 넣어 주세요.' })
    return
  }
  busy.value = true
  try {
    if (given.isNew) {
      const res = await createRegionalRecommendation(f)
      emit('saved', normTerm(f.term_type))
      await popup.tell({
        title: '추가했습니다',
        message: `[${normTerm(f.term_type)}] ${res?.row?.univ_name || f.univ_name} (${f.track_name})${res?.sync ? '' : '\n※ 추천 대학 목록 맞추기는 실패했습니다. 잠시 뒤 다시 저장해 보세요.'}`,
      })
    } else {
      await updateRegionalRecommendation(f.id, f)
      await syncRegionalToUniversities()
      emit('saved', normTerm(f.term_type))
      editing.value = false
      await popup.tell({ title: '고쳤습니다', message: `${f.univ_name} (${f.track_name}) 정보를 저장했습니다.` })
    }
  } catch (e) {
    await popup.tell({ title: given.isNew ? '추가하지 못했습니다' : '저장하지 못했습니다', message: e.message || '저장 중 오류가 났습니다.', tone: 'fail' })
  } finally {
    busy.value = false
  }
}

async function remove() {
  const f = form.value
  const ok = await popup.ask({ title: '항목 지우기', message: `${f.univ_name} (${f.track_name}) 항목을 지울까요?`, yes: '지우기', tone: 'destructive' })
  if (!ok) return
  busy.value = true
  try {
    await deleteSingleRegionalRecommendation(f.id)
    emit('removed')
  } catch (e) {
    await popup.tell({ title: '지우지 못했습니다', message: e.message || '지우는 중 오류가 났습니다.', tone: 'fail' })
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  await nextTick()
  panel.value?.focus()
})
</script>
