<template>
  <PanelDialog title="마감할 수 없습니다" tone="danger" width="max-w-2xl" @close="emit('close')">
    <p class="m-0 text-sm leading-relaxed text-slate-600">
      아래 지원자는 추천도 미선발도 정해지지 않았습니다.<br />
      한 명씩 추천 확정이나 미선발 처리를 한 뒤 다시 마감하세요.
    </p>
    <p class="m-0 mb-3 mt-1 text-sm font-semibold text-slate-900">모두 {{ list.length }}명</p>
    <div class="max-h-96 overflow-auto rounded-lg border border-slate-200">
      <table class="w-full min-w-max border-collapse text-sm">
        <thead class="sticky top-0 bg-slate-50 text-left text-slate-600">
          <tr>
            <th v-for="h in HEADS" :key="h" class="border-b border-slate-200 px-4 py-2.5 font-semibold">{{ h }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in list" :key="`${u.student_code}-${u.univ_name}-${u.track_name}`" class="border-b border-slate-100">
            <td class="px-4 py-2 text-slate-600">{{ u.grade }}학년 {{ u.class_no }}반</td>
            <td class="px-4 py-2 font-mono text-slate-600">{{ u.student_code }}</td>
            <td class="px-4 py-2 font-medium text-slate-900">{{ u.student_name }}</td>
            <td class="px-4 py-2 text-slate-900">{{ u.univ_name }}</td>
            <td class="px-4 py-2 text-slate-600">{{ u.track_name }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <template #footer>
      <button type="button" class="cursor-pointer rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700" @click="emit('close')">닫기</button>
    </template>
  </PanelDialog>
</template>

<script setup>
import PanelDialog from '../../common/PanelDialog.vue'

defineProps({ list: { type: Array, required: true } })
const emit = defineEmits(['close'])

const HEADS = ['학년/반', '학번', '이름', '대학', '모집단위']
</script>
