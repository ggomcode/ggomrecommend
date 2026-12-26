<template>
  <!-- 한 모집단위의 지원자 표. 단추를 누르면 act(종류, 줄) 로 알린다 -->
  <section class="mb-6">
    <div class="mb-2.5 flex flex-wrap items-center gap-3">
      <h4 class="m-0 text-base font-semibold text-slate-900">{{ group.key }}</h4>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">
        <span :class="unitSeat.over ? 'font-bold text-amber-700' : 'text-emerald-700'">
          모집단위 지원 {{ group.rows.length }}명<template v-if="unitSeat.quota != null"> / 정원 {{ unitSeat.quota }}명</template>
          <span :class="SEAT_TONE[unitSeat.state] || 'font-normal text-slate-500'">({{ unitSeat.note }})</span>
        </span>
        <span class="text-slate-300" aria-hidden="true">|</span>
        <span :class="univSeat.over ? 'font-bold text-indigo-800' : 'text-indigo-700'">
          대학 전체 지원 {{ group.univApplied }}명<template v-if="univSeat.quota != null"> / 정원 {{ univSeat.quota }}명</template>
          <span :class="SEAT_TONE[univSeat.state] || 'font-normal text-slate-500'">({{ univSeat.note }})</span>
        </span>
        <span class="text-slate-300" aria-hidden="true">|</span>
        <span :class="group.gradAllowed ? 'text-blue-600' : 'text-rose-600'">
          졸업생 {{ group.gradAllowed ? '지원 허용' : '제한 (재학생 전용)' }}
        </span>
      </div>
      <button
        v-if="autoButton"
        type="button"
        class="cursor-pointer rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-sm font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-40"
        :disabled="autoBusy"
        @click="emit('auto', group)"
      >{{ group.college }} 순위대로 확정</button>
    </div>

    <div class="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
      <table class="w-full min-w-250 table-fixed border-collapse text-sm">
        <colgroup>
          <col class="w-9" /><col class="w-16" /><col class="w-36" /><col class="w-28" /><col class="w-20" />
          <col class="w-44" /><col class="w-28" /><col class="w-32" /><col class="w-28" /><col class="w-32" /><col class="w-22" />
        </colgroup>
        <thead class="border-b border-slate-200 bg-slate-50 text-slate-600">
          <tr>
            <th class="px-2 py-3"><span class="sr-only">펼치기</span></th>
            <th class="px-3 py-3 text-center font-semibold">순위</th>
            <th class="px-3 py-3 text-left font-semibold">학번</th>
            <th class="px-3 py-3 text-left font-semibold">이름</th>
            <th class="px-3 py-3 text-left font-semibold">구분</th>
            <th class="px-3 py-3 text-left font-semibold">지원 학과</th>
            <th class="px-3 py-3 text-left font-semibold">총점</th>
            <th class="px-3 py-3 text-center font-semibold">추천</th>
            <th class="px-3 py-3 text-center font-semibold">포기</th>
            <th class="px-3 py-3 text-center font-semibold">미선발</th>
            <th class="px-3 py-3 text-center font-semibold">관리</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="r in group.rows" :key="rowKey(r)">
            <tr class="border-b border-slate-100 align-middle" :class="ROW_TONE[rowTone(r, status, tied.has(rowKey(r)))]">
              <td class="px-2 py-3 text-center">
                <button
                  v-if="hasDetail(r)"
                  type="button"
                  class="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-100"
                  :aria-expanded="open.has(rowKey(r))"
                  title="차수 정보"
                  @click="toggle(r)"
                >
                  <ChevronRight :size="15" class="transition-transform" :class="open.has(rowKey(r)) ? 'rotate-90' : ''" />
                </button>
              </td>
              <td class="px-3 py-3 text-center text-slate-600">{{ rankCell(r, group.trackSeats) }}</td>
              <td class="truncate px-3 py-3 text-slate-600">
                <template v-if="!isGrad(r) && r.grade">{{ r.grade }}학년 {{ r.class_no }}반 {{ r.seq_no }}번</template>
                <span v-else class="font-mono font-semibold text-amber-700">[졸업생] {{ r.student_code || r.name }}</span>
              </td>
              <td class="truncate px-3 py-3 font-medium text-slate-900">
                <span v-if="abandonOnly" class="mr-1 inline-block rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-10 font-bold text-rose-700">
                  {{ phrase(r, 'abandon', '포기', { pre: '사전 포기' }) }}
                </span>
                <span v-else-if="showsAppliedTag(r, multi, roundId)" class="mr-1 inline-block rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-10 font-bold text-indigo-700">
                  {{ phrase(r, 'applied', '지원', { pre: '사전 접수' }) }}
                </span>
                {{ r.name }}
              </td>
              <td class="px-3 py-3 font-medium" :class="isGrad(r) ? 'text-slate-400' : 'text-green-600'">{{ isGrad(r) ? '졸업생' : '재학생' }}</td>
              <td class="truncate px-3 py-3 text-slate-600">{{ r.department_name }}</td>
              <td class="px-3 py-3 font-semibold text-slate-900">{{ scoreCell(r, group.trackSeats) }}</td>

              <!-- 추천 -->
              <td class="px-3 py-3 text-center">
                <div class="flex gap-1 items-center flex-col">
                  <span v-if="r.abandoned" class="font-semibold text-red-500">{{ phrase(r, 'abandon', '포기됨', { pre: '사전 포기됨', multi }) }}</span>
                  <span v-else-if="hasAbandonRequest(r)" class="font-semibold text-rose-500">{{ phrase(r, 'abandon', '포기신청', { pre: '사전 포기신청', multi, plain: '포기 신청중' }) }}</span>
                  <template v-else-if="!!r.recommended">
                    <span class="font-semibold text-green-600">{{ phrase(r, 'recommend', '추천 확정됨', { pre: '사전 추천 확정됨', multi }) }}</span>
                    <button v-if="status === 'review'" type="button" :class="BTN.lineRed" @click="emit('act', 'unrecommend', r)">추천 취소</button>
                  </template>
                  <button v-else-if="status === 'review' && !r.excluded" type="button" :class="BTN.green" :disabled="busy" @click="emit('act', 'recommend', r)">추천 확정</button>
                  <span v-else-if="status === 'review'" class="text-slate-300">-</span>
                  <span v-else-if="status === 'sealed'" class="font-semibold text-red-500">{{ phrase(r, 'applied', '미선발', { pre: '사전 미선발', multi }) }}</span>
                  <span v-else class="text-slate-300">-</span>
                </div>
              </td>

              <!-- 포기 -->
              <td class="px-3 py-3 text-center">
                <button v-if="r.abandoned" type="button" :class="BTN.softRose" title="포기원 서류 인쇄" @click="emit('act', 'print', r)">포기원 인쇄</button>
                <button v-else-if="hasAbandonRequest(r)" type="button" :class="BTN.rose" @click="emit('act', 'approve', r)">포기 승인</button>
                <button v-else-if="r.recommended" type="button" :class="BTN.lineRed" @click="emit('act', 'abandon', r)">포기하기</button>
                <span v-else class="text-slate-300">-</span>
              </td>

              <!-- 미선발 -->
              <td class="px-3 py-3 text-center">
                <div class="flex gap-1 items-center flex-col">
                  <template v-if="!!r.excluded">
                    <span class="font-semibold text-amber-600" :title="r.exclude_note">{{ phrase(r, 'applied', '미선발', { multi }) }}</span>
                    <button v-if="status === 'review'" type="button" :class="BTN.lineAmber" :disabled="busy" @click="emit('act', 'unexclude', r)">미선발 해제</button>
                  </template>
                  <button v-else-if="status === 'review'" type="button" :class="BTN.lineAmber" @click="emit('act', 'exclude', r)">미선발 처리</button>
                  <span v-else class="text-slate-300">-</span>
                </div>
              </td>

              <td class="px-2 py-3 text-center">
                <button type="button" :class="BTN.softRose" title="이 지원 신청을 완전히 지웁니다" @click="emit('act', 'remove', r)">
                  <Trash2 :size="12" class="inline" /> 삭제
                </button>
              </td>
            </tr>

            <!-- 차수 정보 -->
            <tr v-if="open.has(rowKey(r)) && hasDetail(r)" class="border-b border-slate-100 bg-slate-50">
              <td colspan="11" class="px-9 py-3">
                <div class="flex flex-wrap items-center gap-2 text-xs">
                  <span class="font-bold text-slate-700">차수 정보</span>
                  <span class="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">
                    지원: {{ phrase(r, 'applied', '지원', { pre: '사전 접수' }) }}
                  </span>
                  <span v-if="r.recommended" class="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                    선발: {{ phrase(r, 'recommend', '추천 확정됨', { pre: '사전 추천 확정됨' }) }}
                  </span>
                  <span v-else-if="r.abandoned" class="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                    포기: {{ phrase(r, 'abandon', '포기 처리됨', { pre: '사전 포기 처리됨' }) }}
                  </span>
                  <span v-else-if="r.excluded" class="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-700">
                    미선발: {{ phrase(r, 'applied', '제외', { pre: '사전 제외' }) }} ({{ r.exclude_note || '사유 없음' }})
                  </span>
                  <span v-else-if="status === 'sealed'" class="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                    선발 결과: {{ phrase(r, 'applied', '미선발', { pre: '사전 미선발' }) }}
                  </span>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { ChevronRight, Trash2 } from 'lucide-vue-next'
import { checkIsGraduate } from '../../../utils/ruralGraduationHelper.js'
import { hasAbandonRequest } from '../../../utils/abandonDoc.js'
import { rowKey, rowTone, rankCell, scoreCell, seatLine, roundPhrase, showsAppliedTag } from './roundBoard.js'

const given = defineProps({
  group: { type: Object, required: true },
  status: { type: String, default: '' },      // 차수 DB 상태 (review 일 때만 조작)
  roundId: { type: Number, default: null },   // 줄에 차수가 없을 때 쓸 차수
  multi: { type: Boolean, default: false },   // 이 구분의 선발이 여러 차수인지
  tied: { type: Set, required: true },
  abandonOnly: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  autoButton: { type: Boolean, default: false },
  autoBusy: { type: Boolean, default: false },
})
const emit = defineEmits(['act', 'auto'])

const isGrad = checkIsGraduate
const phrase = (r, when, word, opts) => roundPhrase(r, when, given.roundId, word, opts)
const hasDetail = (r) => given.multi || r.round === 0 || r.round_id === 0

const unitSeat = computed(() => seatLine(given.group.rows.length, given.group.trackSeats))
const univSeat = computed(() => seatLine(given.group.univApplied, given.group.collegeSeats))

const open = ref(new Set())
function toggle(r) {
  const next = new Set(open.value)
  const k = rowKey(r)
  if (next.has(k)) next.delete(k)
  else next.add(k)
  open.value = next
}

const SEAT_TONE = { left: 'font-bold text-emerald-600', full: 'font-normal text-slate-500', over: 'font-bold text-rose-600' }
const ROW_TONE = { lost: 'bg-red-50', won: 'bg-green-50', tie: 'bg-amber-50', '': 'hover:bg-slate-50' }
const BASE = 'cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1 text-sm disabled:opacity-40'
const BTN = {
  green: `${BASE} bg-green-600 font-semibold text-white hover:bg-green-700`,
  rose: `${BASE} bg-rose-600 font-semibold text-white hover:bg-rose-700`,
  lineRed: `${BASE} border border-red-300 bg-white text-red-500 hover:bg-red-50`,
  lineAmber: `${BASE} border border-amber-300 bg-white text-amber-800 hover:bg-amber-50`,
  softRose: `${BASE} border border-rose-300 bg-rose-50 text-xs font-semibold text-rose-600 hover:bg-rose-100`,
}
</script>
