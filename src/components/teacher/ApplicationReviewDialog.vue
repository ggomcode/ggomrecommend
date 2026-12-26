<template>
  <PanelDialog :title="`${studentName} — 지원 정보`" subtitle="신청 내용을 확인하고 추천 상태를 정합니다." width="max-w-lg" @close="emit('close')">
    <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
      <dt class="font-semibold text-slate-400">지원 차수</dt>
      <dd class="m-0 text-right"><span class="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-bold text-indigo-700">{{ appliedRoundText(app) }}</span></dd>
      <template v-for="f in FACTS" :key="f.label">
        <dt class="font-semibold text-slate-400">{{ f.label }}</dt>
        <dd class="m-0 text-right font-bold" :class="f.cls">{{ f.value(app) }}</dd>
      </template>
    </dl>

    <section class="mt-4 rounded-xl border p-4 text-xs" :class="STATE_TONE[state]">
      <p class="m-0 font-bold">{{ message.title }}</p>
      <p class="m-0 mt-1 leading-relaxed">{{ message.body }}</p>
      <div v-if="state === 'abandoned' || state === 'requested'" class="mt-2 flex flex-wrap items-center justify-end gap-3">
        <a v-if="docLink" :href="docLink" target="_blank" rel="noopener" class="font-bold text-rose-600 underline">포기원 서류 보기</a>
        <button type="button" class="cursor-pointer rounded-lg border border-rose-300 bg-rose-100 px-2.5 py-1 font-bold text-rose-700 hover:bg-rose-200" @click="printAbandonmentForm({ ...app, name: studentName })">
          포기원 인쇄
        </button>
      </div>
    </section>

    <section v-if="panels.choose" class="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <h4 class="m-0 text-xs font-bold text-slate-800">추천 여부</h4>
      <p class="m-0 mt-0.5 text-10 leading-normal text-slate-500">추천을 고르면 대학별 추천 인원 안에서 순위(대학 환산점수 먼저, 석차등급이 낮을수록 위)로 추천 대상이 정해집니다.</p>
      <div class="mt-3 grid grid-cols-2 gap-3">
        <button
          v-for="c in CHOICES"
          :key="c.id"
          type="button"
          class="cursor-pointer rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors disabled:opacity-50"
          :class="choice === c.id ? c.on : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'"
          :disabled="busy"
          @click="setRecommend(c.id === 'recommend')"
        >{{ c.label }}</button>
      </div>
    </section>

    <section v-if="panels.abandon" class="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 p-4">
      <div>
        <h4 class="m-0 text-xs font-bold text-slate-700">추천 포기 처리</h4>
        <p class="m-0 mt-0.5 text-10 leading-normal text-slate-400">학생이 추천을 포기하면 포기원 스캔 파일(PDF)을 꼭 올리고 처리해 자리를 돌려주세요.</p>
      </div>
      <div class="flex justify-between items-center">
        <label for="review-pdf" class="text-10 font-bold text-slate-500">포기원 PDF</label>
        <a :href="FORM_URL" download class="text-10 font-bold text-blue-600 hover:underline">포기원 양식 (HWP)</a>
      </div>
      <input
        id="review-pdf"
        type="file"
        accept=".pdf"
        class="w-full text-xs text-slate-500 file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-blue-50 file:px-2 file:py-1 file:text-xs file:font-semibold file:text-blue-700 hover:file:bg-blue-100"
        @change="pickFile"
      />
      <p v-if="reading" class="m-0 flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 p-2 text-10 font-semibold text-blue-700">
        <span class="inline-block size-3.5 animate-spin rounded-full border-2 border-blue-600/20 border-t-blue-600"></span>
        AI 가 서류 내용과 서명을 확인하는 중…
      </p>
      <p v-else-if="warning" class="m-0 whitespace-pre-line rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-10 leading-relaxed text-amber-800">
        <strong>AI 판독 경고 (서류가 맞지 않을 수 있음)</strong><br />{{ warning }}
      </p>
      <p v-else-if="file && isChecked" class="m-0 rounded-lg border border-emerald-100 bg-emerald-50 p-2 text-10 font-semibold text-emerald-700">
        AI 판독 결과 이 학생의 서명이 있는 포기원으로 확인되었습니다.
      </p>
      <button
        type="button"
        class="w-full cursor-pointer rounded-lg bg-rose-600 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-40"
        :disabled="!file || busy || reading"
        @click="abandon"
      >{{ busy ? '처리 중…' : '포기원 제출하고 자리 돌려주기' }}</button>
    </section>

    <template #footer>
      <button
        v-if="panels.remove"
        type="button"
        class="mr-auto cursor-pointer rounded-lg border border-rose-100 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-600 hover:bg-rose-100 disabled:opacity-50"
        :disabled="busy"
        @click="remove"
      >지원 내역 지우기</button>
      <button type="button" class="cursor-pointer rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-500 hover:bg-slate-100" @click="emit('close')">닫기</button>
    </template>
  </PanelDialog>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import PanelDialog from '../common/PanelDialog.vue'
import { popup } from '../common/popup.js'
import { supabase } from '../../utils/supabaseClient.js'
import { abandonDocUrl } from '../../utils/abandonDoc.js'
import { printAbandonmentForm } from '../../utils/printTemplates.js'
import { convertPdfToImages, analyzeDocumentWithAI } from '../../utils/ocrParser.js'
import { homeroomRecordAbandon, homeroomRemoveApplication, homeroomSetRecommend } from '../../api/homeroomDesk.js'
import { ocrMismatches } from '../admin/selection/roundBoard.js'
import { uploadAbandonPdf, abandonAndPromote } from '../admin/selection/abandonFlow.js'
import { reviewState, appliedRoundText, scoreText, stateMessage, choiceOf, panelsFor } from './applicationReview.js'

const given = defineProps({
  /** 지원 한 건 (applicationReview.js 가 읽는 모양) */
  app: Object,
  studentName: { type: String, default: '' },
})
// changed: 바뀐 것이 있으니 목록을 다시 읽으라는 신호
const emit = defineEmits(['close', 'changed'])

const FORM_URL = `${import.meta.env.BASE_URL || '/'}data/${encodeURIComponent('2027학년도 학교장추천전형 지원 포기원_양식.hwp')}`
const FACTS = [
  { label: '지원 대학', value: (a) => a.univ_name, cls: 'text-slate-800' },
  { label: '지원 전형', value: (a) => a.track_name, cls: 'text-slate-800' },
  { label: '지원 학과', value: (a) => a.department_name, cls: 'text-slate-800' },
  { label: '성적', value: scoreText, cls: 'text-blue-600' },
]
const STATE_TONE = {
  abandoned: 'border-rose-200 bg-rose-50 text-rose-800',
  requested: 'border-dashed border-rose-200 bg-rose-50 text-rose-800',
  excluded: 'border-amber-200 bg-amber-50 text-amber-900',
  recommended: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  waiting: 'border-slate-200 bg-slate-50 text-slate-700',
}
const CHOICES = [
  { id: 'recommend', label: '추천 대상으로', on: 'border-emerald-600 bg-emerald-600 text-white shadow-sm' },
  { id: 'wait', label: '대기로 돌리기', on: 'border-slate-700 bg-slate-700 text-white shadow-sm' },
]

const state = computed(() => reviewState(given.app))
const message = computed(() => stateMessage(given.app))
const choice = computed(() => choiceOf(given.app))
const panels = computed(() => panelsFor(given.app))
const docLink = computed(() => (state.value === 'abandoned' ? given.app.abandoned_doc_url : abandonDocUrl(given.app)) || '')

const busy = ref(false)
const file = ref(null)
const reading = ref(false)
const isChecked = ref(false)
const warning = ref('')
const aiKey = ref('')

onMounted(async () => {
  if (!supabase) return
  try {
    const { data } = await supabase.from('config').select('value').eq('key', 'openai_api_key').maybeSingle()
    aiKey.value = data?.value || ''
  } catch { /* 키가 없으면 판독 없이 진행 */ }
})

const ids = () => [given.app.student_id, given.app.track_id, given.app.round_id]
const fail = (message) => popup.tell({ title: '오류', message, tone: 'fail' })

/** 실행 → 목록 새로 읽기 신호 → 닫기 */
async function act(run, failText) {
  busy.value = true
  try {
    const note = await run()
    emit('changed')
    emit('close')
    if (note) await popup.tell({ title: '완료', message: note, tone: 'plain' })
  } catch (e) {
    console.error(e)
    await fail(e.message || failText)
  } finally {
    busy.value = false
  }
}

const setRecommend = (yes) => act(async () => { await homeroomSetRecommend(...ids(), yes) }, '추천 상태를 바꾸지 못했습니다.')

async function pickFile(e) {
  const picked = e.target.files[0]
  warning.value = ''
  isChecked.value = false
  if (!picked || picked.type !== 'application/pdf') {
    file.value = null
    e.target.value = ''
    await fail('PDF 형식의 포기원 스캔 파일만 고를 수 있습니다.')
    return
  }
  file.value = picked
  if (!aiKey.value) return
  reading.value = true
  try {
    const analysis = await analyzeDocumentWithAI(await convertPdfToImages(picked), aiKey.value)
    warning.value = ocrMismatches(analysis, { name: given.studentName, student_code: given.app.student_code }).join('\n')
    isChecked.value = true
  } catch (err) {
    console.error('포기원 판독 실패:', err)
  } finally {
    reading.value = false
  }
}

async function abandon() {
  if (!file.value) return
  const message = warning.value
    ? `AI 판독 경고가 있습니다:\n${warning.value}\n\n이 파일로 포기 처리를 진행할까요?`
    : '이 지원자의 학교장추천 선정을 포기 처리할까요? 포기원은 보관되고 정원 자리는 바로 돌아갑니다.'
  if (!(await popup.ask({ title: '추천 포기', message, yes: '포기 처리', tone: 'destructive' }))) return
  await act(async () => {
    const url = await uploadAbandonPdf(file.value, given.app)
    return '포기 처리를 마쳤습니다.' + await abandonAndPromote(given.app, url, homeroomRecordAbandon)
  }, '포기 처리 도중 오류가 발생했습니다.')
}

async function remove() {
  const ok = await popup.ask({ title: '지원 내역 지우기', message: '이 지원 신청을 완전히 지울까요?', yes: '지우기', tone: 'destructive' })
  if (!ok) return
  await act(async () => {
    await homeroomRemoveApplication(...ids())
    return '지웠습니다.'
  }, '지우는 중 오류가 발생했습니다.')
}
</script>
