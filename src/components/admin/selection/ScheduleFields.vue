<template>
  <!-- 한 차수의 세 기간(접수 · 협의 · 공지) 입력칸. schedule 객체를 바로 고친다 -->
  <div class="grid gap-3 lg:grid-cols-3">
    <div v-for="p in PERIODS" :key="p.kind" role="group" :aria-label="p.title" class="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
      <div class="mb-2 flex items-center justify-between gap-2">
        <span class="text-xs font-bold text-slate-700">{{ p.title }}</span>
        <button
          type="button"
          class="flex cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-10 font-semibold"
          :class="TONE[p.tone].chip"
          title="시작 09:00, 끝 18:00 으로 맞춤"
          @click="snapToOfficeHours(schedule, p.kind, todayInSeoul())"
        >
          <Clock :size="11" /> 09~18시
        </button>
      </div>
      <label v-for="edge in edgesOf(p)" :key="edge.field" class="mt-1 flex items-center gap-2">
        <span class="w-8 shrink-0 text-11 font-bold text-slate-400">{{ edge.word }}</span>
        <input
          v-model="schedule[edge.field]"
          type="datetime-local"
          class="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
          @change="copyStartDate(schedule, p.kind)"
        />
      </label>
      <p class="m-0 mt-2 break-all text-11 font-bold" :class="TONE[p.tone].text">
        {{ formatKoreanDateTimePeriod(schedule[`${p.kind}_start`], schedule[`${p.kind}_end`]) }}
      </p>
    </div>
  </div>
</template>

<script setup>
import { Clock } from 'lucide-vue-next'
import { PERIODS, copyStartDate, snapToOfficeHours, todayInSeoul } from './roundBoard.js'
import { formatKoreanDateTimePeriod } from '../../../utils/roundSchedule.js'

defineProps({ schedule: { type: Object, required: true } })

const TONE = {
  blue: { chip: 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100', text: 'text-blue-600' },
  indigo: { chip: 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100', text: 'text-indigo-600' },
  purple: { chip: 'border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100', text: 'text-purple-600' },
}

const edgesOf = (p) => [
  { field: `${p.kind}_start`, word: '시작' },
  { field: `${p.kind}_end`, word: p.endWord },
]
</script>
