<template>
  <PanelDialog title="관리자 비밀번호 바꾸기" @close="emit('close')">
    <form id="admin-pw-form" class="flex flex-col gap-3" @submit.prevent="submit">
      <label v-for="f in FIELDS" :key="f.key" class="flex flex-col gap-1 text-sm font-medium text-slate-600">
        {{ f.label }}
        <input
          v-model="form[f.key]"
          type="password"
          :autocomplete="f.auto"
          class="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-400"
        />
      </label>
      <p v-if="problem" class="m-0 text-xs text-red-600" role="alert">{{ problem }}</p>
    </form>
    <template #footer>
      <button type="button" class="cursor-pointer rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm text-slate-600" @click="emit('close')">취소</button>
      <button type="submit" form="admin-pw-form" class="cursor-pointer rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50" :disabled="isSaving">
        {{ isSaving ? '바꾸는 중…' : '바꾸기' }}
      </button>
    </template>
  </PanelDialog>
</template>

<script setup>
import { reactive, ref } from 'vue'
import PanelDialog from '../../common/PanelDialog.vue'
import { popup } from '../../common/popup.js'
import { setAdminPassword } from '../../../api/selectionDesk.js'
import { passwordProblem } from './passwordRules.js'

const emit = defineEmits(['close'])

const FIELDS = [
  { key: 'current', label: '지금 비밀번호', auto: 'current-password' },
  { key: 'next', label: '새 비밀번호 (8자 이상)', auto: 'new-password' },
  { key: 'again', label: '새 비밀번호 한 번 더', auto: 'new-password' },
]
const form = reactive({ current: '', next: '', again: '' })
const problem = ref('')
const isSaving = ref(false)

async function submit() {
  problem.value = passwordProblem(form)
  if (problem.value || isSaving.value) return
  isSaving.value = true
  try {
    await setAdminPassword(form.current, form.next)
    emit('close')
    await popup.tell({ title: '완료', message: '비밀번호를 바꿨습니다.', tone: 'plain' })
  } catch (e) {
    problem.value = e.message || '비밀번호를 바꾸지 못했습니다.'
  } finally {
    isSaving.value = false
  }
}
</script>
