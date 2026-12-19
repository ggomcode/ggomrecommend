<template>
  <div class="p-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 space-y-1 text-xs">
    <p class="m-0 font-bold text-slate-700 dark:text-slate-200">{{ title }}</p>
    <p class="m-0" :class="r.basis === 'enrolled' ? 'text-emerald-700' : 'text-amber-700'">
      출석부 명단: <b>{{ r.basisReason || '명단 없음' }}</b> ({{ r.roster.length }}명)
    </p>
    <p v-if="ok" class="m-0 text-emerald-700 font-bold">✓ 두 명단이 학번·이름 모두 맞습니다.</p>
    <div v-if="r.nameDiff.length">
      <p class="m-0 font-bold text-rose-700">이름이 다름 {{ r.nameDiff.length }}명 (오타 확인 — 출석부는 {{ r.basis === 'enrolled' ? '재학생 명단' : '시간표' }} 이름을 씀)</p>
      <p class="m-0 pl-3"><span v-for="x in r.nameDiff" :key="x.student_id" class="mr-3 whitespace-nowrap">{{ x.student_id }} 명단 '{{ x.enrolledName }}' / 시간표 '{{ x.timetableName }}'</span></p>
    </div>
    <div v-if="r.idMoved.length">
      <p class="m-0 font-bold text-rose-700">이름은 같은데 학번이 다름 {{ r.idMoved.length }}건 (반 이동·학번 오타 확인)</p>
      <p class="m-0 pl-3"><span v-for="(x, i) in r.idMoved" :key="i" class="mr-3 whitespace-nowrap">{{ x.name }}: 명단 {{ x.enrolledId }} / 시간표 {{ x.timetableId }}</span></p>
    </div>
    <div v-if="r.onlyEnrolled.length">
      <p class="m-0 font-bold text-amber-700">재학생 명단에만 있음 {{ r.onlyEnrolled.length }}명 (시간표 없음 → 출석부 이동수업 칸이 비어 보임)</p>
      <p class="m-0 pl-3"><span v-for="x in r.onlyEnrolled.slice(0, 60)" :key="x.student_id" class="mr-2 whitespace-nowrap">{{ x.student_id }} {{ x.name }}</span><span v-if="r.onlyEnrolled.length > 60">…</span></p>
    </div>
    <div v-if="r.onlyTimetable.length">
      <p class="m-0 font-bold text-amber-700">시간표에만 있음 {{ r.onlyTimetable.length }}명 ({{ r.basis === 'enrolled' ? '재학생 명단에 없어 출석부에 안 나옴 — 학적변동이면 특기사항에 적으세요' : '시간표 기준이라 출석부에 나옴' }})</p>
      <p class="m-0 pl-3"><span v-for="x in r.onlyTimetable.slice(0, 60)" :key="x.student_id" class="mr-2 whitespace-nowrap">{{ x.student_id }} {{ x.name }}</span><span v-if="r.onlyTimetable.length > 60">…</span></p>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
const props = defineProps({ r: { type: Object, required: true }, title: { type: String, default: '명단 점검' } })
const ok = computed(() => !props.r.nameDiff.length && !props.r.idMoved.length && !props.r.onlyEnrolled.length && !props.r.onlyTimetable.length && props.r.roster.length > 0)
</script>
