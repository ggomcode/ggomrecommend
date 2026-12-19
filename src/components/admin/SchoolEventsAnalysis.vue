<template>
  <div class="text-xs space-y-1.5">
    <p class="m-0 text-slate-500">기간 {{ dot(a.firstDate) }} ~ {{ dot(a.lastDate) }}</p>
    <div class="flex flex-wrap gap-1">
      <span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">휴일 {{ a.holidays.length }}일 (평일 {{ a.weekdayHolidayCount }}일)</span>
      <span class="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 font-bold">행사 {{ a.events.length }}종</span>
      <span class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-900 font-bold">정기시험 {{ examDayCount }}일</span>
      <span class="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-bold">수업 없는 교시 {{ a.cancelPeriods }}개 ({{ a.cancelDays }}일)</span>
      <span class="px-1.5 py-0.5 rounded bg-violet-100 text-violet-900 font-bold">시간표 바뀐 날 {{ a.swapDays.length }}일</span>
      <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold">원적 수업 {{ a.wonjeokPeriods }}교시 ({{ a.wonjeokDays }}일)</span>
      <span class="px-1.5 py-0.5 rounded bg-orange-100 text-orange-900 font-bold">급식 없는 날 {{ a.noLunchDays.length }}일</span>
    </div>
    <p class="m-0">
      <b>창체</b>
      <span v-for="c in a.changche" :key="c.name" class="ml-2">{{ c.name }} {{ c.periods }}교시<span class="text-slate-400">({{ c.days }}일)</span></span>
    </p>
    <details>
      <summary class="cursor-pointer font-bold text-slate-600">휴일 목록</summary>
      <p class="m-0 pl-3 leading-relaxed">
        <span v-for="h in a.holidays" :key="h.date" class="mr-2 whitespace-nowrap">{{ md(h.date) }}({{ dow(h.date) }}) {{ h.name }}</span>
      </p>
    </details>
    <details>
      <summary class="cursor-pointer font-bold text-slate-600">행사·시험 목록</summary>
      <ul class="m-0 pl-4">
        <li v-for="e in a.events" :key="e.name">
          <b>{{ e.name }}</b>
          <span class="text-slate-400"> {{ e.grades.includes('전체') ? '' : `[${e.grades.join('·')}학년] ` }}</span>
          {{ e.dates.map(md).join(', ') }}
        </li>
      </ul>
    </details>
    <details v-if="a.swapDays.length">
      <summary class="cursor-pointer font-bold text-slate-600">시간표 바뀐 날</summary>
      <p class="m-0 pl-3 leading-relaxed">
        <span v-for="s in a.swapDays" :key="s.date" class="mr-2 whitespace-nowrap">{{ md(s.date) }}({{ dow(s.date) }}) {{ s.label }}</span>
      </p>
    </details>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { toDot, dowOf } from '../../api/scheduleApi'

const props = defineProps({ a: { type: Object, required: true } })
const dot = (d) => toDot(d || '')
const md = (d) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`
const dow = dowOf
const examDayCount = computed(() => new Set(props.a.exams.flatMap((e) => e.dates)).size)
</script>
