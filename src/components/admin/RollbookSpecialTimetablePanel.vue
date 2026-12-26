<template>
  <div class="p-3 rounded-xl border border-slate-200 bg-white space-y-3 text-xs">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <p class="text-sm font-bold text-slate-900 m-0">🧩 특수학급 시간표 관리</p>
        <p class="text-11 text-slate-500 m-0 mt-0.5 leading-relaxed">
          특수학생이 특수학급(전환1·전환2 등)에서 따로 수업하는 요일·교시(조회·종례 포함)를 넣습니다. 특수지만 원적학급·선택교과를 그대로 듣는 시간은 수업 장소를 <b>'정규수업'</b>으로 넣으면 '특' 표시 없이 일반 학생처럼 나옵니다. 출석부의 '특수 학생 표시'를 켜면
          원적학급 출석부는 그 교시에 <b>'전1'</b>처럼 장소를, 선택과목 출석부는 <b>'전환1(국어)'</b>처럼 장소와 과목을 표시합니다 (출석으로 봄).
          학년도·학기별로 따로 넣습니다. 창체(자율·동아리·봉사·진로, 보통 수요일 5·6교시) 시간은 따로 넣지 않으면 원적학급(일반 학생처럼)으로 봅니다. 학사일정(휴업·시험·행사·요일 바꿈)이 우선이며, 요일을 바꾼 날은 바뀐 요일의 시간표를 따릅니다.
        </p>
      </div>
      <label class="font-bold text-slate-600">학년도
        <select v-model.number="year" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 font-bold" @change="load">
          <option v-for="y in years" :key="y" :value="y">{{ y }}학년도</option>
        </select>
        <select v-model.number="sem" class="ml-1 px-2 py-1.5 rounded-lg border border-slate-300 font-bold">
          <option :value="1">1학기</option>
          <option :value="2">2학기</option>
        </select>
        <span class="block text-10 font-normal text-slate-400 mt-0.5 text-right">{{ semRange.start }} ~ {{ semRange.end }}</span>
      </label>
    </div>

    <p v-if="msg" class="m-0 font-bold" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>

    <!-- 입력 -->
    <div class="p-2.5 rounded-lg border border-indigo-200 bg-indigo-50/40 flex flex-wrap items-end gap-2">
      <label class="font-bold text-slate-600">특수학생
        <select v-model="form.student_id" class="mt-1 block px-2 py-1.5 rounded-lg border border-slate-300 min-w-40">
          <option value="">고르세요</option>
          <option v-for="s in specialStudents" :key="s.student_id" :value="s.student_id">{{ s.student_id }} {{ s.name }}</option>
        </select>
      </label>
      <label class="font-bold text-slate-600">요일
        <select v-model="form.day" class="mt-1 block px-2 py-1.5 rounded-lg border border-slate-300">
          <option v-for="d in DAYS" :key="d" :value="d">{{ d }}</option>
        </select>
      </label>
      <label class="font-bold text-slate-600">{{ form.id ? '교시' : '교시 (부터)' }}
        <select v-model="form.period" class="mt-1 block px-2 py-1.5 rounded-lg border border-slate-300">
          <option v-for="p in periodsOf(form.day)" :key="p" :value="String(p)">{{ periodLabel(p) }}</option>
        </select>
      </label>
      <label v-if="!form.id" class="font-bold text-slate-600">(까지)
        <select v-model="form.periodEnd" class="mt-1 block px-2 py-1.5 rounded-lg border border-slate-300">
          <option v-for="p in endOptions" :key="p" :value="String(p)">{{ periodLabel(p) }}</option>
        </select>
      </label>
      <label class="font-bold text-slate-600">수업 장소
        <select v-model="form.placeSel" class="mt-1 block px-2 py-1.5 rounded-lg border border-slate-300">
          <option v-for="pl in PLACES" :key="pl" :value="pl">{{ pl }}</option>
          <option value="__custom">직접 입력</option>
          <option value="정규수업">정규수업 (원적학급·선택교과 그대로)</option>
        </select>
      </label>
      <input v-if="form.placeSel === '__custom'" v-model="form.placeCustom" placeholder="장소" maxlength="10" class="px-2 py-1.5 rounded-lg border border-slate-300 w-24" />
      <label v-if="!isRegular" class="font-bold text-slate-600">특수교과
        <select v-model="form.subjectSel" class="mt-1 block px-2 py-1.5 rounded-lg border border-slate-300">
          <option v-for="sj in SUBJECTS" :key="sj" :value="sj">{{ sj }}</option>
          <option value="__custom">직접 입력</option>
        </select>
      </label>
      <input v-if="!isRegular && form.subjectSel === '__custom'" v-model="form.subjectCustom" placeholder="과목" maxlength="20" class="px-2 py-1.5 rounded-lg border border-slate-300 w-28" />
      <button type="button" :disabled="busy" @click="save" class="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold disabled:opacity-40">
        {{ form.id ? '고친 내용 저장' : '추가' }}
      </button>
      <button v-if="form.id" type="button" @click="resetForm" class="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold">취소</button>
      <button type="button" :disabled="busy || !form.student_id" @click="fillRegular"
        title="이 학생의 이번 학기 빈 칸(조회·모든 교시·종례)을 모두 '정규수업'으로 채웁니다. 이미 넣은 칸은 그대로 둡니다."
        class="ml-auto px-3 py-1.5 rounded-lg border border-emerald-400 bg-emerald-50 text-emerald-800 font-bold disabled:opacity-40">
        {{ progress || '빈 칸 전체 정규수업으로' }}
      </button>
      <span class="w-full text-11 text-slate-500">
        <template v-if="isRegular && form.student_id && isChangcheSlot(form.student_id, form.day, form.period)">창체: 수요일 5·6교시는 원적학급 창체 활동(자율·동아리·봉사·진로)으로 출석부에 나옵니다. 시간표에는 '창체'로 표시합니다.</template>
        <template v-else-if="isRegular">정규수업: 이 시간은 '특' 표시 없이 다른 학생처럼 출석부에 나옵니다 (특수지만 일반 교과 이수).</template>
        <template v-else>미리보기: 원적학급 <b>{{ preview.short }}</b> · 선택과목 <b>{{ preview.long }}</b></template>
      </span>
    </div>
    <p v-if="!specialStudents.length && !busy" class="m-0 text-amber-700 font-bold">
      {{ year }}학년도 특수교육대상 학생이 없습니다. '출결특기사항(개인별)'에서 종류 '특수교육대상'으로 먼저 넣어 주세요.
    </p>

    <!-- 장소별 시간표 (교시 × 요일, 셀: <과목> + 학번 이름) -->
    <div v-if="placeList.length" class="space-y-1.5 p-2.5 rounded-lg border border-slate-200 bg-slate-50/50">
      <div class="flex-wrap items-center gap-2 flex">
        <p class="m-0 text-sm font-bold text-slate-900">🏫 특수학급 장소별 시간표 <span class="text-11 font-normal text-slate-500">({{ year }}학년도 {{ sem }}학기)</span></p>
        <label class="font-bold text-slate-600">장소
          <select v-model="placeFilter" class="ml-1 px-2 py-1 rounded-lg border border-slate-300 font-bold">
            <option value="">전체</option>
            <option v-for="pl in placeList" :key="pl" :value="pl">{{ pl }}</option>
          </select>
        </label>
      </div>
      <div ref="placeWrap" class="overflow-x-auto">
        <table class="w-full border-collapse text-center table-fixed bg-white">
          <thead class="bg-slate-100 text-slate-700">
            <tr>
              <th class="px-1 py-1 border border-slate-300 w-14" :rowspan="placeCols.length > 1 ? 2 : 1">교시</th>
              <th v-for="d in DAYS" :key="d" class="px-1 py-1 border border-slate-300" :colspan="placeCols.length">{{ d }}</th>
            </tr>
            <tr v-if="placeCols.length > 1">
              <template v-for="d in DAYS" :key="d">
                <th v-for="pl in placeCols" :key="d + pl" class="px-1 py-1 border border-slate-300 font-normal text-10">{{ pl }}</th>
              </template>
            </tr>
          </thead>
          <tbody>
            <tr v-for="pr in ROWS" :key="pr">
              <td class="px-1 py-1 border border-slate-300 font-bold text-slate-500">{{ periodLabel(pr) }}</td>
              <template v-for="d in DAYS" :key="d">
                <td v-for="pl in placeCols" :key="d + pl" class="px-0.5 py-1 border border-slate-300 align-top overflow-hidden" style="white-space:normal;"
                  :class="[!periodsOf(d).includes(pr) ? 'bg-slate-100' : (placeCell(d, pr, pl).length ? (pl === '정규수업' ? 'bg-emerald-50/70' : 'bg-indigo-50/60') : ''), placeCell(d, pr, pl).length ? 'cursor-pointer hover:ring-2 hover:ring-inset hover:ring-indigo-300' : '']"
                  :title="placeCell(d, pr, pl).length ? '눌러서 고치거나 지우기' : ''"
                  @click="placeCell(d, pr, pl).length && openCell(placeEntries(d, pr, pl), d, pr)">
                  <div v-for="g in placeCell(d, pr, pl)" :key="g.subject" class="mb-1 last:mb-0">
                    <div class="font-bold leading-tight" :style="{ fontSize: cellFont.subj + 'px', whiteSpace: 'nowrap', letterSpacing: '-0.03em' }" :class="pl === '정규수업' ? 'text-emerald-700' : 'text-indigo-800'">&lt;{{ g.subject || '과목 없음' }}&gt;</div>
                    <div v-for="st in g.students" :key="st.id" class="text-slate-700 leading-tight" :style="{ fontSize: cellFont.st + 'px', whiteSpace: 'nowrap', letterSpacing: '-0.03em' }">{{ st.id }} {{ st.name }}</div>
                  </div>
                </td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 학생별 주간표 -->
    <div v-if="shownStudents.length" class="flex flex-wrap items-center gap-2 pt-1">
      <p class="m-0 text-sm font-bold text-slate-900">👤 학생별 시간표 <span class="text-11 font-normal text-slate-500">({{ year }}학년도 {{ sem }}학기)</span></p>
      <button type="button" @click="printStudents(shownStudents)" class="ml-auto px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-50">🖨️ 전체 학생 인쇄</button>
    </div>
    <div v-for="s in shownStudents" :key="s.student_id" class="space-y-1">
      <div class="flex-wrap items-center gap-2 flex">
        <p class="m-0 font-bold text-slate-800">{{ s.student_id }} {{ s.name }} <span class="text-11 font-normal text-slate-500">· {{ year }}학년도 {{ sem }}학기</span></p>
        <button type="button" @click="printStudents([s])" class="ml-auto px-2 py-1 rounded border border-slate-300 bg-white font-bold text-slate-600 hover:bg-slate-50">🖨️ 인쇄</button>
      </div>
      <p class="m-0 text-11 text-slate-600">
        <template v-if="hoursOf(s.student_id).credit">
          <b class="text-emerald-700">수업 시수 주 {{ hoursOf(s.student_id).credit.total }}시간</b> (본인 시간표 과목 기준:
          <template v-for="(h, i) in hoursOf(s.student_id).credit.bySubject" :key="h.subject">{{ i ? ' · ' : '' }}{{ h.subject }} {{ h.hours }}</template>)
          <span v-if="hoursOf(s.student_id).credit.missingTimetable" class="text-amber-700"> · 시간표가 빈 교시 {{ hoursOf(s.student_id).credit.missingTimetable }}개</span>
        </template>
        <span v-else class="text-amber-700">개인별 시간표를 찾지 못해 과목별 시수를 셀 수 없습니다 (학년 출석관리 출석부를 먼저 열어 주세요)</span>
      </p>
      <p class="m-0 text-11 text-slate-600">
        <template v-if="hoursOf(s.student_id).total">
          그중 특수학급에서 수업한 시간 <b class="text-indigo-800">주 {{ hoursOf(s.student_id).total }}시간</b>
          <template v-if="hoursOf(s.student_id).credit"> → 시수는 그 시간의 시간표 과목으로 셈 (<template v-for="(h, i) in hoursOf(s.student_id).credit.special.bySubject" :key="h.subject">{{ i ? ' · ' : '' }}{{ h.subject }} {{ h.hours }}</template>)</template>
          · 특수학급 수업 내용: <template v-for="(h, i) in hoursOf(s.student_id).bySubject" :key="'c' + h.subject">{{ i ? ' · ' : '' }}{{ h.subject }} {{ h.hours }}</template>
        </template>
        <template v-else>특수학급에서 수업한 시간 없음</template>
        <span v-if="hoursOf(s.student_id).empty" class="text-amber-700"> · 특수학급 시간표에 아직 안 넣은 교시 {{ hoursOf(s.student_id).empty }}개 (출석부에 '특')</span>
        <span v-if="hoursOf(s.student_id).sessions" class="text-slate-400"> · 조회·종례 특수학급 {{ hoursOf(s.student_id).sessions }}회</span>
      </p>
      <table class="w-full border-collapse text-center table-fixed">
        <thead class="bg-slate-50 text-slate-600">
          <tr>
            <th class="px-1 py-1 border border-slate-200 w-14">교시</th>
            <th v-for="d in DAYS" :key="d" class="px-1 py-1 border border-slate-200">{{ d }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in ROWS" :key="p">
            <td class="px-1 py-1 border border-slate-200 font-bold text-slate-500">{{ periodLabel(p) }}</td>
            <td v-for="d in DAYS" :key="d" class="px-1 py-1 border border-slate-200"
              :class="!periodsOf(d).includes(p) ? 'bg-slate-100' : (slotOf(s.student_id, d, p) ? (slotOf(s.student_id, d, p).sub_type === '정규수업' ? 'bg-emerald-50' : 'bg-indigo-50') : '')">
              <template v-if="!periodsOf(d).includes(p)"><span class="text-slate-300">-</span></template>
              <div v-else-if="slotOf(s.student_id, d, p)" class="cursor-pointer rounded hover:ring-2 hover:ring-indigo-300" title="눌러서 고치거나 지우기"
                @click="openCell([slotOf(s.student_id, d, p)], d, p)">
                <span class="font-bold" :class="slotOf(s.student_id, d, p).sub_type === '정규수업' ? 'text-emerald-700' : 'text-indigo-800'">{{ slotOf(s.student_id, d, p).sub_type === '정규수업' ? regularLabel(s.student_id, d, p) : slotOf(s.student_id, d, p).sub_type }}</span>
                <span class="text-slate-600"> {{ slotOf(s.student_id, d, p).memo }}</span>
              </div>
              <button v-else type="button" class="text-10 text-slate-300 hover:text-indigo-600" @click="quickFill(s.student_id, d, p)">＋</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 칸 고치기·지우기 -->
    <div v-if="cellModal.open" class="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" @click.self="cellModal.open = false">
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-2xl p-4 space-y-3 max-h-[85vh] overflow-y-auto">
        <div class="flex justify-between items-center">
          <p class="m-0 text-sm font-bold text-slate-900">{{ cellModal.day }}요일 {{ periodLabel(String(cellModal.period)) }} · {{ year }}학년도 {{ sem }}학기</p>
          <button type="button" class="text-slate-400 hover:text-slate-700 text-lg leading-none" @click="cellModal.open = false">✕</button>
        </div>
        <div v-for="r in cellModal.rows" :key="r.id" class="p-2 rounded-lg border border-slate-200 flex flex-wrap items-end gap-2">
          <p class="m-0 w-full font-bold text-slate-800">{{ r.student_id }} {{ r.name }}</p>
          <label class="font-bold text-slate-600">수업 장소
            <select v-model="r.placeSel" class="mt-1 block px-2 py-1.5 rounded-lg border border-slate-300">
              <option v-for="pl in PLACES" :key="pl" :value="pl">{{ pl }}</option>
              <option value="__custom">직접 입력</option>
              <option value="정규수업">{{ isChangcheSlot(r.student_id, cellModal.day, cellModal.period) ? '정규수업 (창체 · 원적학급)' : '정규수업 (원적학급·선택교과 그대로)' }}</option>
            </select>
          </label>
          <input v-if="r.placeSel === '__custom'" v-model="r.placeCustom" placeholder="장소" maxlength="10" class="px-2 py-1.5 rounded-lg border border-slate-300 w-24" />
          <template v-if="r.placeSel !== '정규수업'">
            <label class="font-bold text-slate-600">특수교과
              <select v-model="r.subjectSel" class="mt-1 block px-2 py-1.5 rounded-lg border border-slate-300">
                <option v-for="sj in SUBJECTS" :key="sj" :value="sj">{{ sj }}</option>
                <option value="__custom">직접 입력</option>
              </select>
            </label>
            <input v-if="r.subjectSel === '__custom'" v-model="r.subjectCustom" placeholder="과목" maxlength="20" class="px-2 py-1.5 rounded-lg border border-slate-300 w-28" />
          </template>
          <span class="ml-auto flex gap-1.5">
            <button type="button" :disabled="busy" @click="saveCellRow(r)" class="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold disabled:opacity-40">저장</button>
            <button type="button" :disabled="busy" @click="deleteCellRow(r)" class="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 font-bold hover:bg-rose-50 disabled:opacity-40">삭제</button>
          </span>
        </div>
        <p v-if="cellModal.msg" class="m-0 font-bold" :class="cellModal.err ? 'text-rose-600' : 'text-emerald-700'">{{ cellModal.msg }}</p>
        <div class="flex justify-end">
          <button type="button" class="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold" @click="cellModal.open = false">닫기</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
// 학년 출석관리 > 환경설정 > 특수학급 시간표 관리 (개인별 특기사항 kind '특수시간표', 서버 ggom_scratch/rollbook_special_timetable.sql)
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { listNotes, saveNote, deleteNote } from '../../api/rollbookRosterApi'
import { getCurrentAcademicYear } from '../../utils/academicYear.js'
import { AcademicConfig, RollbookModel } from '../../rollbook/models'

const DAYS = ['월', '화', '수', '목', '금']
const PLACES = ['전환1', '전환2']
const SUBJECTS = ['국어', '영어', '수학', '바리스타', '제과제빵', '이미지메이킹', '컴퓨터', '특수']   // 과목명이 분명하지 않으면 '특수'
const KIND = '특수시간표'
// 교시: 조회 · 그 요일의 교시(출석부 기준) · 종례
const perDay = () => AcademicConfig.periodsPerDay || { '월': 6, '화': 7, '수': 6, '목': 7, '금': 6 }
const periodsOf = (d) => ['조', ...Array.from({ length: perDay()[d] || 7 }, (_, i) => String(i + 1)), '종']
const ROWS = ['조', '1', '2', '3', '4', '5', '6', '7', '종']
const periodLabel = (p) => (p === '조' ? '조회' : p === '종' ? '종례' : `${p}교시`)

const curYear = Number(getCurrentAcademicYear()) - 1
const years = Array.from({ length: 4 }, (_, i) => curYear + 1 - i)
const year = ref(Number(window.appInstance?.state?.selectedAcademicYear) || curYear)
const sem = ref(new Date().getMonth() >= 7 || new Date().getMonth() <= 1 ? 2 : 1)   // 8월~2월이면 2학기
const progress = ref('')
const notes = ref([])
const busy = ref(false)
const msg = ref('')
const msgErr = ref(false)
const say = (t, err = false) => { msg.value = t; msgErr.value = err }

const blankForm = (sid = '') => ({ id: null, student_id: sid, day: '월', period: '1', periodEnd: '1', placeSel: '전환1', placeCustom: '', subjectSel: '국어', subjectCustom: '' })
const form = ref(blankForm())
const resetForm = () => { form.value = blankForm(form.value.student_id) }
// 교시 범위: (부터) ~ (까지). (까지)는 (부터) 이후 교시만 고를 수 있음
const endOptions = computed(() => {
  const list = periodsOf(form.value.day)
  const i = list.indexOf(String(form.value.period))
  return i < 0 ? list : list.slice(i)
})
watch(() => [form.value.day, form.value.period], () => {
  if (!endOptions.value.includes(String(form.value.periodEnd))) form.value.periodEnd = String(form.value.period)
})
const rangePeriods = (f) => {
  if (f.id) return [String(f.period)]
  const list = periodsOf(f.day)
  const a = list.indexOf(String(f.period)); const b = list.indexOf(String(f.periodEnd))
  return a < 0 ? [String(f.period)] : list.slice(a, Math.max(a, b) + 1)
}

// 특수교육대상(그 학년도 특기사항 '특수') 학생
const specialStudents = computed(() => {
  const by = new Map()
  for (const n of notes.value) {
    if (n.kind !== '특수') continue
    if (!by.has(n.student_id)) by.set(n.student_id, { student_id: n.student_id, name: n.student_name || nameFromApp(n.student_id) })
  }
  return [...by.values()].sort((a, b) => a.student_id.localeCompare(b.student_id))
})
const studentOf = (sid) => (window.appInstance?.state?.allStudents || []).find((s) => String(s.studentId) === String(sid)) || null
const nameFromApp = (sid) => (window.appInstance?.state?.allStudents || []).find((s) => String(s.studentId) === String(sid))?.name || ''
// 학기 기간: 학사일정의 2학기 시작일로 나눔 (없으면 8/16). 1학기 = 3/1 ~ 2학기 전날, 2학기 = 2학기 시작 ~ 2월 말
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const semRange = computed(() => {
  const y = Number(year.value)
  let split = `${y}-08-16`
  try {
    const b = RollbookModel.resolveSemesterBounds(y, RollbookModel.activeHolidaysMap || window.appInstance?.state?.holidaysMap)
    if (b?.sem2Start && b.sem2Start.startsWith(String(y))) split = b.sem2Start
  } catch (e) { /* 기본값 */ }
  const prev = new Date(`${split}T00:00:00`); prev.setDate(prev.getDate() - 1)
  return sem.value === 1
    ? { start: `${y}-03-01`, end: ymd(prev) }
    : { start: split, end: ymd(new Date(y + 1, 2, 0)) }
})
// 이 학기에 걸리는 항목 (기간이 없는 항목은 두 학기 모두)
const inSem = (n) => (!n.start_date || n.start_date <= semRange.value.end) && (!n.end_date || n.end_date >= semRange.value.start)
const slots = computed(() => notes.value.filter((n) => n.kind === KIND && inSem(n)))
const shownStudents = computed(() => {
  const ids = new Set(slots.value.map((n) => n.student_id))
  if (form.value.student_id) ids.add(form.value.student_id)
  return specialStudents.value.filter((s) => ids.has(s.student_id))
    .concat([...ids].filter((id) => !specialStudents.value.some((s) => s.student_id === id)).map((id) => ({ student_id: id, name: nameFromApp(id) })))
})
const slotOf = (sid, d, p) => slots.value.find((n) => n.student_id === sid && String(n.weekdays) === d && String(n.time_text) === String(p))

const isRegular = computed(() => form.value.placeSel === '정규수업')
const placeOf = (f) => (f.placeSel === '__custom' ? f.placeCustom.trim() : f.placeSel)
const subjectOf = (f) => (f.subjectSel === '__custom' ? f.subjectCustom.trim() : f.subjectSel)
const preview = computed(() => {
  const pl = placeOf(form.value) || '장소'
  const sj = subjectOf(form.value)
  const m = pl.match(/^전환\s*(\d+)/)
  return { short: m ? `전${m[1]}` : pl.slice(0, 2), long: sj ? `${pl}(${sj.slice(0, 2)})` : pl }
})

// 정규수업 칸의 이름: 조회·종례는 '조회'·'종례', 창체 시간(수 5·6교시)이면 '창체', 아니면 '정규수업'
//  (창체의 실제 활동(자·동·봉·진)은 출석부가 학사일정·시간표로 표시하고, 여기서는 원적학급 활동으로만 봄)
function isChangcheSlot(sid, d, pr) {
  if (!/^\d+$/.test(String(pr))) return false
  // 창체 = 수요일 5·6교시만 (다른 교시의 '진로' 등은 일반 교과)
  return d === '수' && (String(pr) === '5' || String(pr) === '6')
}
const regularLabel = (sid, d, pr) => (String(pr) === '조' ? '조회' : String(pr) === '종' ? '종례' : isChangcheSlot(sid, d, pr) ? '창체' : '정규수업')

// ── 장소별 시간표 ──
const placeFilter = ref('')
const placeList = computed(() => {
  const set = new Set(slots.value.map((n) => String(n.sub_type || '').trim()).filter((x) => x && x !== '정규수업'))
  const fixed = PLACES.filter((x) => set.has(x))
  const hasRegular = slots.value.some((n) => n.sub_type === '정규수업')
  return [...fixed, ...[...set].filter((x) => !PLACES.includes(x)).sort((a, b) => a.localeCompare(b, 'ko')), ...(hasRegular ? ['정규수업'] : [])]
})
// 칸 너비에 맞춰 글자 크기 자동 조절 (장소가 많아 칸이 좁아지면 작게)
const placeWrap = ref(null)
const wrapWidth = ref(0)
let wrapObs = null
onMounted(() => {
  if (typeof ResizeObserver === 'undefined') return
  wrapObs = new ResizeObserver((es) => { wrapWidth.value = es[0]?.contentRect?.width || 0 })
  watch(placeWrap, (el, old) => { if (old) wrapObs.unobserve(old); if (el) wrapObs.observe(el) }, { immediate: true })
})
onBeforeUnmount(() => wrapObs?.disconnect())
const cellFont = computed(() => {
  const cols = DAYS.length * Math.max(1, placeCols.value.length)
  const colW = wrapWidth.value ? (wrapWidth.value - 56) / cols - 6 : 60   // 교시 칸·여백 빼고
  // "30109 김서진" ≈ 글자 크기의 6.3배 너비, "<정규수업>" (굵게) ≈ 6.5배
  const fit = (em, max) => Math.max(6, Math.min(max, Math.floor((colW / em) * 2) / 2))
  return { st: fit(6.3, 12), subj: fit(6.5, 12) }
})
const placeCols = computed(() => (placeFilter.value && placeList.value.includes(placeFilter.value) ? [placeFilter.value] : placeList.value))
/** 그 요일·교시·장소의 수업: [{ subject, students: [{id, name}] }] */
function placeCell(d, pr, pl) {
  const by = new Map()
  for (const n of slots.value) {
    if (String(n.weekdays) !== d || String(n.time_text) !== String(pr) || String(n.sub_type || '').trim() !== pl) continue
    const subj = n.sub_type === '정규수업' ? regularLabel(n.student_id, d, pr) : String(n.memo || '').trim()
    if (!by.has(subj)) by.set(subj, [])
    by.get(subj).push({ id: n.student_id, name: n.student_name || nameFromApp(n.student_id) })
  }
  return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ko'))
    .map(([subject, students]) => ({ subject, students: students.sort((a, b) => a.id.localeCompare(b.id)) }))
}

// ── 학생별 시수 (교시만 셈, 조회·종례는 따로) ──
function hoursOf(sid) {
  const mine = slots.value.filter((n) => n.student_id === sid)
  const isPeriod = (n) => /^\d+$/.test(String(n.time_text))
  const special = mine.filter((n) => isPeriod(n) && n.sub_type !== '정규수업')
  const by = new Map()
  special.forEach((n) => { const k = String(n.memo || '').trim() || '과목 없음'; by.set(k, (by.get(k) || 0) + 1) })
  return {
    total: special.length,
    regular: mine.filter((n) => isPeriod(n) && n.sub_type === '정규수업').length,
    // 아직 안 넣은 교시 (조회·종례 제외)
    empty: DAYS.reduce((acc, d) => acc + periodsOf(d).filter((pr) => /^\d+$/.test(pr) && !slotOf(sid, d, pr)).length, 0),
    sessions: mine.filter((n) => !isPeriod(n) && n.sub_type !== '정규수업').length,
    bySubject: [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([subject, hours]) => ({ subject, hours })),
    // 수업 시수: 본인 시간표 과목 기준 (특수학급 수업도 그 시간의 시간표 과목으로)
    credit: studentOf(sid)?.timetable ? RollbookModel.countWeeklyCreditHours(studentOf(sid), mine, perDay()) : null,
  }
}

// ── 학생별 시간표 인쇄 (A4 한 장에 한 학생) ──
const escH = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
function printStudents(list) {
  const pages = list.map((st) => {
    const h = hoursOf(st.student_id)
    const fmtList = (arr) => arr.map((x) => escH(x.subject) + ' ' + x.hours).join(' · ')
    const creditLine = h.credit
      ? '수업 시수 <b>주 ' + h.credit.total + '시간</b> (본인 시간표 과목 기준: ' + fmtList(h.credit.bySubject) + ')'
      : '수업 시수: 개인별 시간표를 찾지 못함'
    const spLine = (h.credit && h.total) ? ' → 시수는 그 시간의 시간표 과목으로 셈 (' + fmtList(h.credit.special.bySubject) + ')' : ''
    const rows = ROWS.map((pr) => `<tr><th>${periodLabel(pr)}</th>${DAYS.map((d) => {
      if (!periodsOf(d).includes(pr)) return '<td class="off"></td>'
      const n = slotOf(st.student_id, d, pr)
      if (!n) return '<td></td>'
      if (n.sub_type === '정규수업') return '<td class="reg">' + regularLabel(st.student_id, d, pr) + '</td>'
      return `<td class="sp"><b>${escH(n.memo || '')}</b><br><span>${escH(n.sub_type)}</span></td>`
    }).join('')}</tr>`).join('')
    const subj = h.bySubject.map((x) => `${escH(x.subject)} ${x.hours}시간`).join(' · ') || '없음'
    return `<section class="page">
      <h1>${year.value}학년도 ${sem.value}학기 특수학급 시간표</h1>
      <p class="who">${escH(st.student_id)} ${escH(st.name)}</p>
      <table><thead><tr><th>교시</th>${DAYS.map((d) => `<th>${d}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
      <p class="sum">${creditLine}</p>
      <p class="sum">그중 특수학급에서 수업한 시간 <b>주 ${h.total}시간</b>${spLine} · 특수학급 수업 내용: ${subj}${h.sessions ? ` · 조회·종례 특수학급 ${h.sessions}회` : ''}</p>
      <p class="range">특수학급에서 다른 과목을 들은 시간도 그 시간에 본인 시간표에 있는 과목을 들은 것으로 셉니다.</p>
      <p class="range">적용 기간: ${semRange.value.start} ~ ${semRange.value.end}</p>
    </section>`
  }).join('')
  const w = window.open('', '_blank')
  if (!w) { say('팝업이 막혀 인쇄 창을 열지 못했습니다. 브라우저에서 이 사이트의 팝업을 허용해 주세요.', true); return }
  w.document.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>특수학급 시간표</title><style>
    @page { size: A4 portrait; margin: 14mm; }
    body { font-family: 'Malgun Gothic', sans-serif; color: #111; }
    .page { page-break-after: always; } .page:last-child { page-break-after: auto; }
    h1 { font-size: 18px; margin: 0 0 4px; } .who { font-size: 16px; font-weight: 700; margin: 0 0 10px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th, td { border: 1px solid #333; height: 52px; text-align: center; vertical-align: middle; font-size: 13px; padding: 2px; }
    thead th { height: 28px; background: #eee; } tbody th { width: 60px; background: #f6f6f6; }
    td.sp { background: #e8ecff; } td.sp span { font-size: 11px; color: #333; }
    td.reg { color: #555; font-size: 11px; } td.off { background: #ddd; }
    .sum { font-size: 13px; margin: 10px 0 2px; } .range { font-size: 11px; color: #555; margin: 0; }
  </style></head><body>${pages}<script>window.onload = () => { window.print() }<\/script></body></html>`)
  w.document.close()
}

async function load() {
  busy.value = true
  try {
    notes.value = (await listNotes(year.value)) || []
  } catch (e) {
    notes.value = []
    say(e.message, true)
  } finally {
    busy.value = false
  }
}
onMounted(load)

function quickFill(sid, d, p) {
  form.value = { ...blankForm(sid), day: d, period: String(p), periodEnd: String(p) }
}
function edit(n) {
  const pl = n.sub_type || ''
  const sj = n.memo || ''
  form.value = {
    id: n.id, student_id: n.student_id, day: n.weekdays, period: String(n.time_text), periodEnd: String(n.time_text),
    placeSel: (PLACES.includes(pl) || pl === '정규수업') ? pl : '__custom', placeCustom: (PLACES.includes(pl) || pl === '정규수업') ? '' : pl,
    subjectSel: SUBJECTS.includes(sj) ? sj : '__custom', subjectCustom: SUBJECTS.includes(sj) ? '' : sj,
  }
}

async function save() {
  const f = form.value
  say('')
  if (!f.student_id) { say('특수학생을 고르세요.', true); return }
  const place = placeOf(f)
  const regular = place === '정규수업'
  const subject = regular ? '' : subjectOf(f)
  if (!place) { say('수업 장소를 입력하세요.', true); return }
  if (!regular && !subject) { say('특수교과를 입력하세요.', true); return }
  const periods = rangePeriods(f)
  if (f.id) {
    const dup = slotOf(f.student_id, f.day, f.period)
    if (dup && dup.id !== f.id) { say(`${f.day}요일 ${periodLabel(String(f.period))}는 이미 들어 있습니다. 그 칸을 [고치기]로 바꾸세요.`, true); return }
  } else {
    // 이미 들어 있는 칸은 새 내용으로 바꿈 (먼저 확인)
    const taken = periods.filter((p) => slotOf(f.student_id, f.day, p))
    if (taken.length && !window.confirm(`${f.day}요일 ${taken.map((p) => periodLabel(p)).join(', ')}는 이미 들어 있습니다.\n새 내용(${regular ? '정규수업' : place + ' · ' + subject})으로 바꿀까요?`)) return
  }
  busy.value = true
  const label = periods.length > 1 ? `${periodLabel(periods[0])}~${periodLabel(periods[periods.length - 1])}` : periodLabel(periods[0])
  try {
    const name = specialStudents.value.find((s) => s.student_id === f.student_id)?.name || nameFromApp(f.student_id)
    for (const p of periods) {
      const id = f.id || slotOf(f.student_id, f.day, p)?.id || null
      await saveNote({
        id, school_year: year.value, student_id: f.student_id, student_name: name, kind: KIND,
        sub_type: place, memo: subject, weekdays: f.day, time_text: String(p), start_date: semRange.value.start, end_date: semRange.value.end, lunch: '',
      })
    }
    say(`${f.student_id} ${name} · ${f.day} ${label} 저장했습니다. 출석부는 새로고침하면 반영됩니다.`)
    const keep = f.student_id
    await load()
    form.value = blankForm(keep)
  } catch (e) {
    say(/check constraint|kind_check/.test(String(e.message)) ? '서버에 특수학급 시간표 기능이 아직 없습니다. rollbook_special_timetable.sql 을 실행해 주세요.' : e.message, true)
  } finally {
    busy.value = false
  }
}

// 이 학생의 이번 학기 빈 칸(조회·모든 교시·종례)을 정규수업으로
async function fillRegular() {
  const sid = form.value.student_id
  if (!sid) return
  const todo = []
  for (const d of DAYS) for (const p of periodsOf(d)) if (!slotOf(sid, d, p)) todo.push({ d, p })
  if (!todo.length) { say('빈 칸이 없습니다.'); return }
  const name = specialStudents.value.find((x) => x.student_id === sid)?.name || nameFromApp(sid)
  if (!window.confirm(`${sid} ${name}의 ${year.value}학년도 ${sem.value}학기 빈 칸 ${todo.length}개를 모두 '정규수업'으로 넣을까요?\n(이미 넣은 특수학급 수업은 그대로 둡니다)`)) return
  busy.value = true
  say('')
  let done = 0
  try {
    for (const t of todo) {
      progress.value = `넣는 중… ${++done}/${todo.length}`
      await saveNote({
        id: null, school_year: year.value, student_id: sid, student_name: name, kind: KIND,
        sub_type: '정규수업', memo: '', weekdays: t.d, time_text: String(t.p),
        start_date: semRange.value.start, end_date: semRange.value.end, lunch: '',
      })
    }
    say(`${sid} ${name} · ${sem.value}학기 빈 칸 ${todo.length}개를 정규수업으로 넣었습니다. 특수학급 수업 시간만 [고치기]로 바꾸세요.`)
  } catch (e) {
    say(`${done - 1}개까지 넣고 멈췄습니다: ${e.message}`, true)
  } finally {
    progress.value = ''
    busy.value = false
    await load()
  }
}

// ── 칸 고치기·지우기 모달 ──
const cellModal = ref({ open: false, day: '', period: '', rows: [], msg: '', err: false })
const toRow = (n) => {
  const pl = String(n.sub_type || ''); const sj = String(n.memo || '')
  const fixedPl = PLACES.includes(pl) || pl === '정규수업'
  return { id: n.id, note: n, student_id: n.student_id, name: n.student_name || nameFromApp(n.student_id),
    placeSel: fixedPl ? pl : '__custom', placeCustom: fixedPl ? '' : pl,
    subjectSel: !sj || SUBJECTS.includes(sj) ? (sj || SUBJECTS[0]) : '__custom', subjectCustom: !sj || SUBJECTS.includes(sj) ? '' : sj }
}
function openCell(list, d, p) {
  cellModal.value = { open: true, day: d, period: String(p), rows: (list || []).filter(Boolean).map(toRow), msg: '', err: false }
}
// 장소별 시간표 한 칸의 항목들 (placeCell 과 같은 조건)
const placeEntries = (d, pr, pl) => slots.value.filter((n) => String(n.weekdays) === d && String(n.time_text) === String(pr) && String(n.sub_type || '').trim() === pl)
async function saveCellRow(r) {
  const place = r.placeSel === '__custom' ? r.placeCustom.trim() : r.placeSel
  const regular = place === '정규수업'
  const subject = regular ? '' : (r.subjectSel === '__custom' ? r.subjectCustom.trim() : r.subjectSel)
  if (!place) { cellModal.value.msg = '수업 장소를 입력하세요.'; cellModal.value.err = true; return }
  if (!regular && !subject) { cellModal.value.msg = '특수교과를 입력하세요.'; cellModal.value.err = true; return }
  busy.value = true
  try {
    const n = r.note
    await saveNote({ id: n.id, school_year: year.value, student_id: n.student_id, student_name: r.name, kind: KIND,
      sub_type: place, memo: subject, weekdays: n.weekdays, time_text: String(n.time_text),
      start_date: n.start_date || semRange.value.start, end_date: n.end_date || semRange.value.end, lunch: '' })
    await load()
    const fresh = notes.value.find((x) => x.id === n.id)
    if (fresh) Object.assign(r, toRow(fresh))
    cellModal.value.msg = r.student_id + ' ' + r.name + ' 저장했습니다.'; cellModal.value.err = false
  } catch (e) {
    cellModal.value.msg = e.message; cellModal.value.err = true
  } finally {
    busy.value = false
  }
}
async function deleteCellRow(r) {
  if (!window.confirm(r.student_id + ' ' + r.name + ' · ' + cellModal.value.day + ' ' + periodLabel(cellModal.value.period) + ' 항목을 지울까요?')) return
  busy.value = true
  try {
    await deleteNote(r.id)
    await load()
    cellModal.value.rows = cellModal.value.rows.filter((x) => x.id !== r.id)
    cellModal.value.msg = '지웠습니다.'; cellModal.value.err = false
    if (!cellModal.value.rows.length) cellModal.value.open = false
  } catch (e) {
    cellModal.value.msg = e.message; cellModal.value.err = true
  } finally {
    busy.value = false
  }
}

async function remove(n) {
  if (!window.confirm(`${n.student_id} · ${n.weekdays} ${periodLabel(String(n.time_text))} (${n.sub_type} ${n.memo || ''})를 지울까요?`)) return
  busy.value = true
  try {
    await deleteNote(n.id)
    await load()
    say('지웠습니다.')
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}
</script>
