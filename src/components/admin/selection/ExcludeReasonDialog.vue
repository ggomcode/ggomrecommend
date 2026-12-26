<template>
  <PanelDialog title="미선발 처리" tone="warn" @close="emit('close')">
    <p class="m-0 mb-4 text-sm text-slate-600">
      <strong class="text-slate-900">{{ target.name }}</strong> 학생을 이번 추천 선발에서 미선발 처리합니다.
    </p>
    <label class="flex flex-col gap-1.5 text-sm font-medium text-slate-600">
      <span>미선발 사유 <span class="text-red-500">*</span></span>
      <input
        ref="input"
        v-model="reason"
        type="text"
        placeholder="선발하지 않는 까닭을 적어 주세요"
        class="rounded-lg border border-amber-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-300"
        @keyup.enter="submit"
      />
    </label>
    <template #footer>
      <button type="button" class="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm text-slate-600" @click="emit('close')">취소</button>
      <button
        type="button"
        class="cursor-pointer rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
        :disabled="!reason.trim() || busy"
        @click="submit"
      >{{ busy ? '처리 중…' : '미선발 확정' }}</button>
    </template>
  </PanelDialog>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import PanelDialog from '../../common/PanelDialog.vue'

const given = defineProps({
  target: { type: Object, required: true },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'confirm'])

const reason = ref('')
const input = ref(null)
onMounted(() => input.value?.focus())

function submit() {
  const text = reason.value.trim()
  if (text && !given.busy) emit('confirm', text)
}
</script>
