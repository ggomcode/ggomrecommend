<template>
  <PanelDialog title="추천 포기 처리" subtitle="포기원 PDF 를 등록하고 자리를 바로 돌려줍니다." tone="danger" @close="emit('close')">
    <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
      <dt class="text-slate-400">학생</dt><dd class="m-0 text-right font-bold text-slate-800">{{ target.name }}</dd>
      <dt class="text-slate-400">대학</dt><dd class="m-0 text-right font-bold text-slate-800">{{ target.univ_name }}</dd>
      <dt class="text-slate-400">전형</dt><dd class="m-0 text-right font-bold text-slate-800">{{ target.track_name }}</dd>
    </dl>

    <div class="mt-4 flex items-center justify-between">
      <label for="abandon-pdf" class="text-xs font-bold text-slate-500">포기원 PDF (없어도 처리할 수 있음)</label>
      <a :href="FORM_URL" download class="text-xs font-bold text-blue-600 hover:underline">포기원 양식 (HWP)</a>
    </div>
    <input
      id="abandon-pdf"
      type="file"
      accept=".pdf"
      class="mt-1 w-full text-xs text-slate-500 file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-blue-50 file:px-2 file:py-1 file:text-xs file:font-semibold file:text-blue-700 hover:file:bg-blue-100"
      @change="pickFile"
    />

    <p v-if="reading" class="m-0 mt-3 flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 p-2 text-xs font-semibold text-blue-700">
      <span class="inline-block size-3.5 animate-spin rounded-full border-2 border-blue-600/20 border-t-blue-600"></span>
      AI 가 서류 내용과 서명을 확인하는 중…
    </p>
    <p v-else-if="warning" class="m-0 mt-3 whitespace-pre-line rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs leading-relaxed text-amber-800">
      <strong>AI 판독 경고 (서류가 맞지 않을 수 있음)</strong><br />{{ warning }}
    </p>
    <p v-else-if="file && isChecked" class="m-0 mt-3 rounded-lg border border-emerald-100 bg-emerald-50 p-2 text-xs font-semibold text-emerald-700">
      AI 판독 결과 이 학생의 서명이 있는 포기원으로 확인되었습니다.
    </p>

    <template #footer>
      <button type="button" class="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm text-slate-600" @click="emit('close')">취소</button>
      <button
        type="button"
        class="cursor-pointer rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
        :disabled="busy || reading"
        @click="submit"
      >{{ busy ? '처리 중…' : file ? '포기원 제출 및 확정' : '포기 확정' }}</button>
    </template>
  </PanelDialog>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import PanelDialog from '../../common/PanelDialog.vue'
import { popup } from '../../common/popup.js'
import { supabase } from '../../../utils/supabaseClient.js'
import { convertPdfToImages, analyzeDocumentWithAI } from '../../../utils/ocrParser.js'
import { ocrMismatches } from './roundBoard.js'
import { uploadAbandonPdf, abandonAndPromote } from './abandonFlow.js'

const props = defineProps({ target: { type: Object, required: true } })
const emit = defineEmits(['close', 'done'])

const FORM_URL = `${import.meta.env.BASE_URL || '/'}data/${encodeURIComponent('2027학년도 학교장추천전형 지원 포기원_양식.hwp')}`

const file = ref(null)
const reading = ref(false)
const isChecked = ref(false)
const warning = ref('')
const busy = ref(false)
const aiKey = ref('')

onMounted(async () => {
  if (!supabase) return
  try {
    const { data } = await supabase.from('config').select('value').eq('key', 'openai_api_key').maybeSingle()
    aiKey.value = data?.value || ''
  } catch { /* 키가 없으면 판독 없이 진행 */ }
})

async function pickFile(e) {
  const picked = e.target.files[0]
  warning.value = ''
  isChecked.value = false
  if (!picked || picked.type !== 'application/pdf') {
    file.value = null
    e.target.value = ''
    await popup.tell({ title: '오류', message: 'PDF 형식의 포기원 스캔 파일만 선택 가능합니다.', tone: 'fail' })
    return
  }
  file.value = picked
  if (aiKey.value) await readWithAi(picked)
}

async function readWithAi(picked) {
  reading.value = true
  try {
    const analysis = await analyzeDocumentWithAI(await convertPdfToImages(picked), aiKey.value)
    warning.value = ocrMismatches(analysis, props.target).join('\n')
    isChecked.value = true
  } catch (e) {
    console.error('포기원 판독 실패:', e)
  } finally {
    reading.value = false
  }
}

function confirmText() {
  if (!file.value) {
    return '포기원 PDF 가 등록되지 않았습니다.\n(서류 없이 직권으로 포기 처리합니다.)\n\n이 지원자의 학교장추천 선정을 포기 처리할까요?'
  }
  if (warning.value) return `AI 판독 경고가 있습니다:\n${warning.value}\n\n이 파일로 포기 처리를 진행할까요?`
  return '이 지원자의 학교장추천 선정을 포기 처리할까요? 정원 자리는 바로 돌아갑니다.'
}

async function submit() {
  if (busy.value) return
  const ok = await popup.ask({ title: '지원 포기 확정', message: confirmText(), yes: '포기 확정', tone: 'destructive' })
  if (!ok) return
  busy.value = true
  try {
    const docUrl = file.value ? await uploadAbandonPdf(file.value, props.target) : null
    emit('done', await abandonAndPromote(props.target, docUrl))
  } catch (e) {
    await popup.tell({ title: '오류', message: e.message || '포기 처리 도중 오류가 발생했습니다.', tone: 'fail' })
  } finally {
    busy.value = false
  }
}
</script>
