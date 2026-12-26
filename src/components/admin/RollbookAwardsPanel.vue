<template>
  <div class="space-y-4 text-xs">
    <div>
      <h2 class="text-lg font-black text-slate-900 m-0">🏅 개근·정근상 대상조회 ({{ baseYear }}학년도 3학년)</h2>
      <p class="text-11 text-slate-500 m-0 mt-1 leading-relaxed">
        1·2학년은 NEIS 출결상황(마감 자료), 3학년은 <b>학년 출석관리 기록으로 오늘까지</b> 계산합니다.
        '3학년 최종 자료'로 올린 반은 3학년도 NEIS 값을 씁니다.
        결석·지각·조퇴·결과는 <b>질병·미인정·기타만</b> 셉니다 (출석인정은 세지 않음).
      </p>
      <p v-if="readonly" class="text-11 text-amber-700 m-0 mt-1 font-bold">보기 전용입니다. 자료 올리기·기준 변경은 관리 계정에서 할 수 있습니다.</p>
    </div>

    <p v-if="msg" class="m-0 font-bold" :class="msgErr ? 'text-rose-600' : 'text-emerald-700'">{{ msg }}</p>

    <!-- 1. 수상 기준 -->
    <section class="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
      <p class="m-0 text-sm font-bold text-slate-900">① 수상 기준 <span class="text-11 font-normal text-slate-500">(학교마다 다르므로 산정할 항목을 체크하고 횟수를 정하세요)</span></p>
      <table class="w-full border-collapse">
        <thead class="bg-slate-50 text-slate-600">
          <tr>
            <th class="px-2 py-1.5 border border-slate-200 w-12">산정</th>
            <th class="px-2 py-1.5 border border-slate-200">수상명</th>
            <th class="px-2 py-1.5 border border-slate-200">범위</th>
            <th class="px-2 py-1.5 border border-slate-200">결석 허용</th>
            <th class="px-2 py-1.5 border border-slate-200">지각+조퇴+결과 합 허용</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in rules.awards" :key="a.key">
            <td class="px-2 py-1 border border-slate-200 text-center"><input v-model="a.enabled" type="checkbox" class="w-4 h-4" :disabled="readonly" /></td>
            <td class="px-2 py-1 border border-slate-200"><input v-model="a.label" type="text" :disabled="readonly" class="w-28 px-1.5 py-1 rounded border border-slate-300 font-bold" /></td>
            <td class="px-2 py-1 border border-slate-200 text-center">
              <select v-model="a.scope" :disabled="readonly" class="px-1.5 py-1 rounded border border-slate-300">
                <option value="three_years">3개년 (1~3학년)</option>
                <option value="this_year">3학년 1년</option>
              </select>
            </td>
            <td class="px-2 py-1 border border-slate-200 text-center"><input v-model.number="a.max_absence" type="number" min="0" :disabled="readonly" class="w-16 px-1.5 py-1 rounded border border-slate-300 text-center" /> 회 이하</td>
            <td class="px-2 py-1 border border-slate-200 text-center"><input v-model.number="a.max_les" type="number" min="0" :disabled="readonly" class="w-16 px-1.5 py-1 rounded border border-slate-300 text-center" /> 회 이하</td>
          </tr>
        </tbody>
      </table>
      <div class="flex-wrap items-center gap-2 flex">
        <label class="flex items-center gap-1.5 font-bold text-slate-700">
          <input v-model="rules.exclude_perfect_from_good" type="checkbox" class="w-4 h-4" :disabled="readonly" />
          개근 대상자는 같은 범위의 정근에서 빼기
        </label>
        <button v-if="!readonly" type="button" :disabled="busy" @click="saveRules" class="ml-auto px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold disabled:opacity-40">기준 저장</button>
      </div>
      <p class="m-0 text-11 text-slate-500">기본값: 3년 개근 = 3개년간 결석·지각·조퇴·결과 없음 / 3년 정근 = 3개년간 결석 없음 + 지각·조퇴·결과 합 2회 이하</p>
    </section>

    <!-- 2. NEIS 자료 올리기 -->
    <section class="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
      <p class="m-0 text-sm font-bold text-slate-900">② NEIS 출결상황 자료</p>
      <p class="m-0 text-11 text-slate-500 leading-relaxed">
        NEIS → 학교생활기록부 → 학생부 항목별 조회 → 학급 선택 → 조회 → <b>출결상황</b> → 출결상황 → 저장 → XLS.
        여러 반 파일을 한꺼번에 골라도 됩니다. 반마다 그 반 자료가 통째로 바뀝니다.
      </p>
      <div v-if="!readonly" class="flex flex-wrap items-center gap-2">
        <label class="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold cursor-pointer" :class="busy ? 'opacity-40 pointer-events-none' : ''">
          파일 고르기 (여러 개)
          <input type="file" accept=".xlsx,.xls" multiple class="hidden" @change="onFiles" />
        </label>
        <label class="flex items-center gap-1.5 font-bold text-rose-700">
          <input v-model="isFinal" type="checkbox" class="w-4 h-4" />
          (졸업일까지 반영된) 3학년 최종 자료 업로드
        </label>
        <span class="text-11 text-slate-500">체크하면 3학년도 학년 출석관리 대신 이 NEIS 값으로 판단합니다.</span>
      </div>

      <div v-if="pending.length" class="p-2 rounded-lg border border-indigo-200 bg-indigo-50/40 space-y-1">
        <p v-for="p in pending" :key="p.fileName" class="m-0" :class="p.error ? 'text-rose-700 font-bold' : 'text-slate-700'">
          {{ p.error ? '⛔' : '✓' }} {{ p.fileName }} —
          <template v-if="p.error">{{ p.error }}</template>
          <template v-else>{{ p.curGrade }}학년 {{ p.classNo }}반 · 학생 {{ p.students }}명 · 3학년 수업일수 <b>{{ p.days3 ?? '-' }}일</b> → <b>{{ p.closing.label }}</b> <span class="text-slate-400">(파일 받은 날 {{ p.downloadDate }})</span>{{ isFinal ? ' · 3학년 최종 자료' : '' }}<span v-if="p.closing.cumText" class="block text-10 text-slate-400">학사일정 누계: {{ p.closing.cumText }}</span></template>
        </p>
        <div class="flex gap-1.5 pt-1">
          <button type="button" :disabled="busy || !pending.some(p => !p.error)" @click="uploadPending" class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold disabled:opacity-40">
            {{ busy ? (progress || '올리는 중…') : `올리기 (${pending.filter(p => !p.error).length}개 반)` }}
          </button>
          <button type="button" :disabled="busy" @click="pending = []" class="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-bold">취소</button>
        </div>
      </div>

      <table class="w-full border-collapse">
        <thead class="bg-slate-50 text-slate-600">
          <tr>
            <th class="px-2 py-1.5 border border-slate-200">반</th><th class="px-2 py-1.5 border border-slate-200">학생 수</th>
            <th class="px-2 py-1.5 border border-slate-200">NEIS 마감 (3학년 수업일수 기준)</th><th class="px-2 py-1.5 border border-slate-200">3학년 자료</th>
            <th v-if="!readonly" class="px-2 py-1.5 border border-slate-200"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!classStatus.length"><td :colspan="readonly ? 4 : 5" class="px-2 py-4 text-center text-slate-400 border border-slate-200">{{ isLoading ? '불러오는 중…' : '아직 올린 자료가 없습니다.' }}</td></tr>
          <tr v-for="c in classStatus" :key="c.classNo">
            <td class="px-2 py-1 border border-slate-200 text-center font-bold">{{ c.classNo }}반</td>
            <td class="px-2 py-1 border border-slate-200 text-center">{{ c.students }}명</td>
            <td class="px-2 py-1 border border-slate-200 text-center" :title="c.closing.detail">{{ c.closing.label }}</td>
            <td class="px-2 py-1 border border-slate-200 text-center">
              <span v-if="c.isFinal" class="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">최종 (NEIS)</span>
              <span v-else class="text-slate-500">학년 출석관리로 계산</span>
            </td>
            <td v-if="!readonly" class="px-2 py-1 border border-slate-200 text-center">
              <button type="button" :disabled="busy" @click="removeClass(c.classNo)" class="text-slate-400 underline hover:text-rose-600">학급 자료 DB삭제</button>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- 학급별·전체 통계 -->
    <section v-if="students.length" class="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
      <p class="m-0 text-sm font-bold text-slate-900">📊 학급별·전체 통계 <span class="text-11 font-normal text-slate-500">(반을 누르면 아래 대상 학생이 그 반으로 걸러집니다)</span></p>
      <div class="max-w-full overflow-x-auto">
        <table class="w-full border-collapse text-center">
          <thead class="bg-slate-50 text-slate-600">
            <tr>
              <th class="px-2 py-1.5 border border-slate-200">반</th>
              <th class="px-2 py-1.5 border border-slate-200">학생 수</th>
              <th v-for="a in enabledAwards" :key="a.key" class="px-2 py-1.5 border border-slate-200">{{ a.label }}</th>
              <th class="px-2 py-1.5 border border-slate-200">수상 학생 합계</th>
              <th class="px-2 py-1.5 border border-slate-200">수상 비율</th>
              <th class="px-2 py-1.5 border border-slate-200">자료 부족</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in classStats" :key="r.classNo" class="cursor-pointer hover:bg-indigo-50"
              :class="classFilter === String(r.classNo) ? 'bg-indigo-50 font-bold' : ''"
              @click="classFilter = classFilter === String(r.classNo) ? '' : String(r.classNo)">
              <td class="px-2 py-1 border border-slate-200 font-bold">{{ r.classNo }}반</td>
              <td class="px-2 py-1 border border-slate-200">{{ r.students }}</td>
              <td v-for="a in enabledAwards" :key="a.key" class="px-2 py-1 border border-slate-200" :class="r.counts[a.key] ? 'text-emerald-700 font-bold' : 'text-slate-300'">{{ r.counts[a.key] }}</td>
              <td class="px-2 py-1 border border-slate-200 font-bold">{{ r.awarded }}</td>
              <td class="px-2 py-1 border border-slate-200">{{ r.rate }}%</td>
              <td class="px-2 py-1 border border-slate-200" :class="r.incomplete ? 'text-amber-700 font-bold' : 'text-slate-300'">{{ r.incomplete }}</td>
            </tr>
          </tbody>
          <tfoot class="bg-slate-100 font-black text-slate-900">
            <tr>
              <td class="px-2 py-1.5 border border-slate-200">전체</td>
              <td class="px-2 py-1.5 border border-slate-200">{{ totalStats.students }}</td>
              <td v-for="a in enabledAwards" :key="a.key" class="px-2 py-1.5 border border-slate-200 text-emerald-800">{{ totalStats.counts[a.key] }}</td>
              <td class="px-2 py-1.5 border border-slate-200">{{ totalStats.awarded }}</td>
              <td class="px-2 py-1.5 border border-slate-200">{{ totalStats.rate }}%</td>
              <td class="px-2 py-1.5 border border-slate-200">{{ totalStats.incomplete }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>

    <!-- 3. 결과 -->
    <section class="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
      <div class="flex-wrap items-center gap-2 flex">
        <p class="m-0 text-sm font-bold text-slate-900">③ 대상 학생</p>
        <select v-model="classFilter" class="px-2 py-1 rounded-lg border border-slate-300">
          <option value="">전체 반</option>
          <option v-for="c in classStatus" :key="c.classNo" :value="String(c.classNo)">{{ c.classNo }}반</option>
        </select>
        <select v-model="awardFilter" class="px-2 py-1 rounded-lg border border-slate-300">
          <option value="">대상자만 (모든 수상)</option>
          <option v-for="a in enabledAwards" :key="a.key" :value="a.key">{{ a.label }}</option>
          <option value="check">⚠ 확인 필요 학생 ({{ checkCount }}명)</option>
          <option value="all">전체 학생</option>
        </select>
        <span class="text-11 text-slate-500">
          <template v-for="a in enabledAwards" :key="a.key">{{ a.label }} <b>{{ countOf(a.key) }}</b>명 · </template>
          {{ neisClosingText }}<template v-if="liveInfo"> · {{ liveInfo }}</template>
        </span>
        <button type="button" :disabled="!shown.length" @click="exportXlsx" class="ml-auto px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 disabled:opacity-40">엑셀로 받기</button>
      </div>
      <div class="overflow-x-auto max-h-140 border border-slate-200 rounded-lg">
        <table class="w-full border-collapse">
          <thead class="bg-slate-100 text-slate-700 sticky top-0 z-10">
            <tr>
              <th class="px-2 py-1.5 border border-slate-200" rowspan="2">반</th>
              <th class="px-2 py-1.5 border border-slate-200" rowspan="2">번호</th>
              <th class="px-2 py-1.5 border border-slate-200" rowspan="2">이름</th>
              <th v-for="g in [1, 2, 3]" :key="g" class="px-2 py-1.5 border border-slate-200" colspan="2">{{ g }}학년</th>
              <th class="px-2 py-1.5 border border-slate-200" colspan="2">3개년 합</th>
              <th class="px-2 py-1.5 border border-slate-200" rowspan="2">수상구분</th>
              <th class="px-2 py-1.5 border border-slate-200" rowspan="2">비고</th>
            </tr>
            <tr>
              <template v-for="g in 4" :key="g"><th class="px-2 py-1 border border-slate-200 font-normal">결석</th><th class="px-2 py-1 border border-slate-200 font-normal">지각·조퇴·결과</th></template>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!shown.length"><td colspan="13" class="px-2 py-6 text-center text-slate-400">{{ isLoading ? '불러오는 중…' : '해당하는 학생이 없습니다.' }}</td></tr>
            <tr v-for="s in shown" :key="s.key" :class="s.awards.length ? 'bg-emerald-50/50' : ''">
              <td class="px-2 py-1 border border-slate-200 text-center">{{ s.classNo }}</td>
              <td class="px-2 py-1 border border-slate-200 text-center">{{ s.studentNo }}</td>
              <td class="px-2 py-1 border border-slate-200 font-bold whitespace-nowrap text-center">{{ s.name }}</td>
              <template v-for="g in ['g1', 'g2', 'g3']" :key="g">
                <td class="px-2 py-1 border border-slate-200 text-center" :class="cellCls(s[g]?.absence)">{{ s[g] ? s[g].absence : '-' }}</td>
                <td class="px-2 py-1 border border-slate-200 text-center" :class="cellCls(s[g]?.les)">{{ s[g] ? s[g].les : '-' }}</td>
              </template>
              <td class="px-2 py-1 border border-slate-200 text-center font-bold">{{ s.total ? s.total.absence : '-' }}</td>
              <td class="px-2 py-1 border border-slate-200 text-center font-bold">{{ s.total ? s.total.les : '-' }}</td>
              <td class="px-2 py-1 border border-slate-200 whitespace-nowrap text-center">
                <span v-for="k in s.awards" :key="k" class="mx-0.5 px-1.5 py-0.5 rounded font-bold" :class="badgeCls(k)">{{ labelOf(k) }}</span>
              </td>
              <td class="px-2 py-1 border border-slate-200 whitespace-nowrap text-11 text-slate-500">
                <span v-if="s.g3" :title="s.g3Source">3학년 {{ s.g3Note }}</span>
                <span v-if="!s.complete" class="block text-amber-700 font-bold">자료 부족 ({{ s.missing }})</span>
                <span v-for="c in s.checks" :key="c" class="block text-rose-700 font-bold">⚠ 확인: {{ c }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="m-0 text-11 text-slate-500">비고: 3학년 출결이 반영된 날짜. 학생의 3학년 수업일수로 학사일정상 마감일을 계산하고, 마감일 뒤에 학년 출석관리에 그 반 기록이 있으면 그 날짜(오늘까지)까지의 출석부 기록을 더합니다.</p>
    </section>
  </div>
</template>

<script setup>
// 학년 출석관리 > 부가 기능 > 개근·정근상 대상조회 (서버 ggom_scratch/rollbook_neis_attendance_awards.sql)
import { ref, computed, onMounted, watch } from 'vue'
import * as XLSX from 'xlsx'
import { parseNeisAttendanceAoa, academicYearOf, tallyOf } from '../../rollbook/neisAttendanceParser'
import { RollbookModel } from '../../rollbook/models'
import {
  listNeisAttendance, replaceNeisAttendance, deleteNeisAttendance, getAwardRules, saveAwardRules, DEFAULT_AWARD_RULES, judgeAwards,
} from '../../api/rollbookAwardsApi'

defineProps({ readonly: { type: Boolean, default: false } })

const app = () => window.appInstance || null
const baseYear = ref(Number(app()?.state?.selectedAcademicYear) || academicYearOf(localDate(new Date())) || new Date().getFullYear())
const rules = ref(JSON.parse(JSON.stringify(DEFAULT_AWARD_RULES)))
const neisRows = ref([])
const liveInfo = ref('')
const isLoading = ref(false)
const busy = ref(false)
const progress = ref('')
const msg = ref('')
const msgErr = ref(false)
const isFinal = ref(false)
const pending = ref([])
const classFilter = ref('')
const awardFilter = ref('')

const say = (t, err = false) => { msg.value = t; msgErr.value = err }

// ── NEIS 3학년 마감 시점: 3학년 수업일수 N일 = 학사일정에서 3월 1일부터 N번째 수업일 ──
//  (파일을 받은 날은 마감 시점과 다름 — 반마다 담임이 마감한 달이 다를 수 있음)
const commonDays = (rows) => {
  const cnt = new Map()
  for (const r of rows || []) if (r.school_days != null) cnt.set(r.school_days, (cnt.get(r.school_days) || 0) + 1)
  return [...cnt.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}
/** 학년도 ay 의 3학년 수업일 목록
 *  · 학기 기간 안(1학기 개학식~여름방학식, 2학기 개학식~졸업식)만 셈 — 방학은 하루하루 휴일로 적혀 있지 않을 수 있어서
 *  · 그 안의 평일 중 학사일정의 공휴일·휴업일 제외 */
function schoolDaysOf(ay) {
  const a = app()
  const hm = a?.state?.holidaysMap
  if (!hm) return null
  let b = null
  try { b = RollbookModel.resolveSemesterBounds(ay, hm) } catch (e) { b = null }
  const ranges = b ? [[b.sem1Start, b.sem1End], [b.sem2Start, b.sem2End]] : [[`${ay}-03-01`, `${ay + 1}-02-28`]]
  const inTerm = (ds) => ranges.some(([s0, e0]) => s0 && e0 && ds >= s0 && ds <= e0)
  const list = []
  const d = new Date(`${ay}-03-01T00:00:00`)
  const end = new Date(`${ay + 1}-02-28T00:00:00`)
  while (d <= end) {
    const ds = localDate(d)
    const dow = d.getDay()
    if (dow !== 0 && dow !== 6 && inTerm(ds) && !RollbookModel.isNonSchoolHoliday(hm, ds, '3')) list.push(ds)
    d.setDate(d.getDate() + 1)
  }
  list.terms = b
  return list
}
/** 수업일수 → { date: N번째 수업일, label, detail } */
function closingOf(ay, days) {
  if (!days) return { date: null, label: '수업일수 없음', detail: '' }
  const list = schoolDaysOf(Number(ay))
  if (!list) return { date: null, label: `${days}일 (학사일정 미확인)`, detail: '학년 출석관리의 학사일정을 아직 불러오지 못했습니다. 출석부 화면을 한 번 연 뒤 다시 보세요.' }
  if (days > list.length) return { date: null, label: `${days}일 (학사일정 ${list.length}일보다 많음)`, detail: '학사일정의 수업일수보다 많습니다. 학사일정을 확인하세요.' }
  const date = list[days - 1]
  const [y, m, dd] = date.split('-').map(Number)
  const sameMonth = list.filter((x) => x.slice(0, 7) === date.slice(0, 7))
  const monthEnd = sameMonth[sameMonth.length - 1] === date
  const label = monthEnd ? `${m}월 말까지 마감 (${m}/${dd})` : `${m}월 ${dd}일까지 (월 중간)`
  const nextIdx = days < list.length ? list[days] : null
  // 달마다 누계 (확인용): 3월 ~ ○월 말까지 수업일수
  const cum = []
  let n = 0
  for (const ds of list) { n++; const k = ds.slice(0, 7); if (!cum.length || cum[cum.length - 1].k !== k) cum.push({ k, n }); else cum[cum.length - 1].n = n }
  const cumText = cum.map((x) => `${Number(x.k.slice(5))}월말 ${x.n}`).join(' · ')
  const t = list.terms
  const termText = t ? `학기: ${t.sem1Start}~${t.sem1End}, ${t.sem2Start}~${t.sem2End}` : ''
  return {
    date, label,
    detail: `3학년 수업일수 ${days}일 = 학사일정상 ${y}년 ${m}월 ${dd}일까지의 수업일` + (monthEnd ? ' (그 달 마지막 수업일)' : ` · 다음 수업일 ${nextIdx || '-'} — 월 마감이 아니면 학사일정이나 NEIS 수업일수를 확인하세요`)
      + `\n[학사일정 누계] ${cumText}\n${termText}`,
    cumText,
  }
}
function localDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ── 불러오기 ──
async function load() {
  isLoading.value = true
  try {
    const [r, list] = await Promise.all([getAwardRules().catch(() => null), listNeisAttendance(baseYear.value, 3)])
    if (r?.awards) rules.value = r
    neisRows.value = list || []
  } catch (e) {
    say(e.message, true)
  } finally {
    isLoading.value = false
  }
}
onMounted(load)

// ── 3학년 ──
//  · NEIS 3학년 값 = 학생의 3학년 수업일수로 계산한 마감일까지 (학사일정상 N번째 수업일)
//  · 마감일 뒤에 학년 출석관리에서 그 반 학생에게 기록한 날이 있으면, 그 반의 마지막 기록일(오늘 이후 제외)까지
//    학년 출석관리 기록을 더함 (질병·미인정·기타만, 출석인정 제외)
//  · '3학년 최종 자료'로 올린 반은 NEIS 값만
const extra = ref(new Map())   // 'class-no' → { closing, end, add: {absence, les} | null }
const addDay = (ds) => { const d = new Date(`${ds}T00:00:00`); d.setDate(d.getDate() + 1); return localDate(d) }
async function computeLive() {
  const a = app()
  const rows3 = neisRows.value.filter((r) => r.grade === 3)
  const map = new Map()
  if (!rows3.length) { extra.value = map; liveInfo.value = ''; return }
  const today = localDate(new Date())
  // 학생별 마감일
  for (const r of rows3) {
    const c = r.is_final ? null : closingOf(baseYear.value, r.school_days)
    map.set(`${r.class_no}-${r.student_no}`, { closing: c?.date || null, end: c?.date || null, add: null, final: !!r.is_final })
  }
  if (!a?.state?.allStudents?.length) { extra.value = map; liveInfo.value = '학년 출석관리 자료를 불러오지 못해 NEIS 값만 씁니다'; return }
  try {
    liveInfo.value = '학년 출석관리 기록 확인 중…'
    const ay = baseYear.value
    const firstClosing = [...map.values()].map((x) => x.closing).filter(Boolean).sort()[0] || `${ay}-03-01`
    if (a.isDateRangeLoaded && !a.isDateRangeLoaded(firstClosing, today)) await a.ensureDateRangeLoaded(firstClosing, today)
    // 반별 마지막 기록일 (오늘까지만)
    const lastRec = new Map()
    for (const rec of a.state.attendanceOverrides?.values?.() || []) {
      const d = String(rec?.date || '')
      const ban = Number(rec?.ban)
      if (!d || !ban || d > today) continue
      if (!lastRec.has(ban) || lastRec.get(ban) < d) lastRec.set(ban, d)
    }
    // 반·기간이 같은 학생끼리 한 번에 계산
    const real = (x) => (x?.ill || 0) + (x?.unrec || 0) + (x?.etc || 0)
    // 특수·순회·위탁·파스는 수업 장소가 다를 뿐 결석이 아님 → 출석부의 '특·순·위탁·파' 표시는 빼고 셈
    //  (학적변동·정기출결·출석정지 등 출결특기사항은 그대로)
    const PLACE_KINDS = ['특수', '순회', '위탁', '파스', '특수시간표']
    const calcStudents = a.state.allStudents.map((st) => (Array.isArray(st.notes)
      ? { ...st, notes: st.notes.filter((n) => !PLACE_KINDS.includes(n.kind)) }
      : { ...st, pRemark: String(st.pRemark || '').replace(/특수|순회|위탁|파스|패스/g, '') }))
    const rosterByClassNo = new Map(a.state.allStudents.map((st) => [`${Number(st.ban)}-${Number(st.num)}`, st]))
    const cache = new Map()
    for (const [key, v] of map) {
      if (v.final || !v.closing) continue
      const cls = Number(key.split('-')[0])
      const last = lastRec.get(cls)
      if (!last || last <= v.closing) continue
      v.end = last
      const rk = `${cls}|${v.closing}|${last}`
      if (!cache.has(rk)) {
        const rep = RollbookModel.calculateNeisSummary(calcStudents, [cls], addDay(v.closing), last,
          a.state.attendanceOverrides, false, a.state.holidaysMap)
        const m = new Map()
        for (const st of rep.studentsData || []) m.set(Number(st.num), { absence: real(st.absence), les: real(st.late) + real(st.earlyLeave) + real(st.classSkipped), pendingDays: st.pendingDays || 0, details: st.details || [], rosterName: st.name })
        cache.set(rk, m)
      }
      v.add = cache.get(rk).get(Number(key.split('-')[1])) || { absence: 0, les: 0, missingInRoster: true }
    }
    // NEIS 번호와 출석부 번호가 같은 학생인지 (이름 비교)
    for (const r of rows3) {
      const v = map.get(`${r.class_no}-${r.student_no}`)
      const st = rosterByClassNo.get(`${Number(r.class_no)}-${Number(r.student_no)}`)
      if (v && !v.final && v.add) v.nameMismatch = !st ? '출석부에 같은 번호 학생 없음' : (String(st.name || '').trim() !== String(r.name || '').trim() ? `출석부 ${r.class_no}반 ${r.student_no}번은 ${st.name}` : '')
    }
    extra.value = map
    liveInfo.value = ''
  } catch (e) {
    extra.value = map
    liveInfo.value = '학년 출석관리 확인 실패 (NEIS 값만 씀)'
  }
}
watch(neisRows, () => { computeLive() })

const mmdd = (ds) => (ds ? `${Number(ds.slice(5, 7))}/${Number(ds.slice(8, 10))}` : '')

// ── 학생별 합치기 ──
const students = computed(() => {
  const by = new Map()
  for (const r of neisRows.value) {
    const key = `${r.class_no}-${r.student_no}`
    if (!by.has(key)) by.set(key, { key, classNo: r.class_no, studentNo: r.student_no, name: r.name, rows: {} })
    by.get(key).rows[r.grade] = r
  }
  return [...by.values()].map((s) => {
    const g1 = tallyOf(s.rows[1])
    const g2 = tallyOf(s.rows[2])
    let g3 = null
    let g3Note = ''
    let g3Source = ''
    let g3End = null
    const n3 = s.rows[3]
    if (n3) {
      const base = tallyOf(n3)
      const x = extra.value.get(s.key)
      if (n3.is_final) {
        g3 = base; g3Note = '졸업일까지 (NEIS 최종)'; g3Source = 'NEIS 3학년 최종 자료'
      } else if (x?.add) {
        g3 = { ...base, absence: base.absence + x.add.absence, les: base.les + x.add.les }
        g3End = x.end
        g3Note = `~${mmdd(x.end)} 반영 (NEIS ~${mmdd(x.closing)} + 출석부)`
        g3Source = `NEIS ${x.closing}까지 + 학년 출석관리 ${addDay(x.closing)}~${x.end}` + (x.add.details?.length ? ` (${x.add.details.join(', ')})` : '')
      } else {
        g3 = base
        g3End = x?.closing || null
        g3Note = x?.closing ? `~${mmdd(x.closing)} 반영` : '반영일 확인 불가 (학사일정 없음)'
        g3Source = x?.closing ? `NEIS ${x.closing}까지 (수업일수 ${n3.school_days}일)` : 'NEIS'
      }
    }
    // 확인 필요: 출석부 번호·이름이 다름, 미입력 교시가 있는 날 (수상 판단이 틀릴 수 있음)
    const x3 = extra.value.get(s.key)
    const checks = []
    if (x3?.nameMismatch) checks.push(`번호·이름 다름 (${x3.nameMismatch})`)
    if (x3?.add?.pendingDays) checks.push(`출석부 구분 미입력 ${x3.add.pendingDays}일`)
    const complete = !!(g1 && g2 && g3)
    const total = complete ? { absence: g1.absence + g2.absence + g3.absence, les: g1.les + g2.les + g3.les } : null
    const missing = [!g1 && '1학년', !g2 && '2학년', !g3 && '3학년'].filter(Boolean).join('·')
    return { ...s, checks, g1, g2, g3, g3Note, g3Source, g3End, final: !!n3?.is_final, missing, complete, total, awards: judgeAwards({ g1, g2, g3 }, rules.value) }
  }).sort((a, b) => a.classNo - b.classNo || a.studentNo - b.studentNo)
})

// 3학년 반영일: 전체 반이면 가장 이른 날 ~ 가장 늦은 날, 한 반이면 그 반
const neisClosingText = computed(() => {
  const list = students.value.filter((x) => !classFilter.value || String(x.classNo) === classFilter.value)
  if (list.length && list.every((x) => x.final)) return '3학년 반영: 졸업일까지 (NEIS 최종)'
  const dates = list.map((x) => x.g3End).filter(Boolean).sort()
  if (!dates.length) return ''
  const first = dates[0]; const last = dates[dates.length - 1]
  const who = classFilter.value ? `${classFilter.value}반 ` : ''
  if (first === last) return `3학년 반영: ${who}${ay3()}-03-01 ~ ${first}`
  return `3학년 반영: ${who}${ay3()}-03-01 ~ ${first}(가장 이른 ${classFilter.value ? '학생' : '반'}) ~ ${last}`
})
const ay3 = () => baseYear.value
// 학급별·전체 통계
const statOf = (list, classNo = null) => {
  const counts = {}
  enabledAwards.value.forEach((a) => { counts[a.key] = list.filter((x) => x.awards.includes(a.key)).length })
  const awarded = list.filter((x) => x.awards.length).length
  return { classNo, students: list.length, counts, awarded, rate: list.length ? Math.round((awarded / list.length) * 1000) / 10 : 0,
    incomplete: list.filter((x) => !x.complete).length }
}
const classStats = computed(() => {
  const by = new Map()
  students.value.forEach((x) => { if (!by.has(x.classNo)) by.set(x.classNo, []); by.get(x.classNo).push(x) })
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([c, list]) => statOf(list, c))
})
const totalStats = computed(() => statOf(students.value))
const enabledAwards = computed(() => (rules.value.awards || []).filter((a) => a.enabled))
const labelOf = (k) => (rules.value.awards || []).find((a) => a.key === k)?.label || k
// 개근 = 진한 초록, 정근 = 연한 초록
const badgeCls = (k) => (String(k).startsWith('good') ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-emerald-600 text-white')
const checkCount = computed(() => students.value.filter((s) => s.checks.length).length)
const countOf = (k) => students.value.filter((s) => s.awards.includes(k)).length
const shown = computed(() => students.value.filter((s) => {
  if (classFilter.value && String(s.classNo) !== classFilter.value) return false
  if (awardFilter.value === 'all') return true
  if (awardFilter.value === 'check') return s.checks.length > 0
  if (awardFilter.value) return s.awards.includes(awardFilter.value)
  return s.awards.length > 0
}))
const cellCls = (v) => (v == null ? 'text-slate-300' : v === 0 ? 'text-slate-400' : 'text-rose-700 font-bold')

const classStatus = computed(() => {
  const by = new Map()
  for (const r of neisRows.value) {
    if (!by.has(r.class_no)) by.set(r.class_no, { classNo: r.class_no, nums: new Set(), fileName: r.file_name, isFinal: false, g3: [] })
    const c = by.get(r.class_no)
    c.nums.add(r.student_no)
    if (r.grade === 3) c.g3.push(r)
    if (r.grade === 3 && r.is_final) c.isFinal = true
  }
  return [...by.values()].map((c) => ({ ...c, students: c.nums.size, closing: closingOf(baseYear.value, commonDays(c.g3)) }))
    .sort((a, b) => a.classNo - b.classNo)
})

// ── 기준 저장 ──
async function saveRules() {
  busy.value = true
  try {
    rules.value.awards.forEach((a) => { a.max_absence = Math.max(0, Number(a.max_absence) || 0); a.max_les = Math.max(0, Number(a.max_les) || 0) })
    await saveAwardRules(rules.value)
    say('수상 기준을 저장했습니다.')
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

// ── NEIS 파일 ──
async function onFiles(ev) {
  const files = [...(ev.target.files || [])]
  ev.target.value = ''
  say('')
  const out = []
  for (const f of files) {
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' })
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: false })
      const r = parseNeisAttendanceAoa(aoa)
      const by = academicYearOf(r.asOf)
      const days3 = commonDays(r.rows.filter((x) => x.grade === 3))
      const closing = closingOf(by, days3)
      let error = ''
      if (r.wrongReport) error = r.warnings[0]
      else if (!r.classNo) error = "파일에서 '○학년 ○반'을 찾지 못했습니다."
      else if (!r.asOf) error = '파일 기준일을 찾지 못했습니다.'
      else if (r.curGrade !== 3) error = `${r.curGrade}학년 파일입니다. 지금은 3학년 파일만 올립니다.`
      else if (by !== baseYear.value) error = `${by}학년도 파일입니다. 지금 출석부는 ${baseYear.value}학년도입니다.`
      else if (!r.rows.length) error = '학생 출결 줄이 없습니다.'
      out.push({ fileName: f.name, ...r, baseYear: by, days3, closing, downloadDate: r.asOf, error })
    } catch (e) {
      out.push({ fileName: f.name, error: e.message || '파일을 읽지 못했습니다.' })
    }
  }
  // 같은 반 파일이 여럿이면 마지막 것만
  const byClass = new Map()
  out.forEach((p) => byClass.set(p.error ? `e-${p.fileName}` : `c-${p.classNo}`, p))
  pending.value = [...byClass.values()].sort((a, b) => (a.classNo || 99) - (b.classNo || 99))
}

async function uploadPending() {
  const list = pending.value.filter((p) => !p.error)
  if (isFinal.value && !window.confirm(`${list.length}개 반을 '(졸업일까지 반영된) 3학년 최종 자료'로 올립니다.\n이 반들의 3학년은 학년 출석관리 대신 NEIS 값으로 판단합니다. 계속할까요?`)) return
  busy.value = true
  try {
    let i = 0
    for (const p of list) {
      progress.value = `올리는 중… ${++i}/${list.length}`
      await replaceNeisAttendance({ baseYear: p.baseYear, curGrade: p.curGrade, classNo: p.classNo, rows: p.rows, isFinal: isFinal.value, fileName: p.fileName, asOf: p.closing.date || null })
    }
    pending.value = []
    say(`${list.length}개 반 자료를 올렸습니다.`)
    neisRows.value = (await listNeisAttendance(baseYear.value, 3)) || []
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
    progress.value = ''
  }
}

async function removeClass(classNo) {
  if (!window.confirm(`${classNo}반 NEIS 출결 자료를 DB에서 삭제할까요?\n(다시 올리면 채워집니다)`)) return
  busy.value = true
  try {
    await deleteNeisAttendance(baseYear.value, 3, classNo)
    neisRows.value = (await listNeisAttendance(baseYear.value, 3)) || []
    say(`${classNo}반 자료를 DB에서 삭제했습니다.`)
  } catch (e) {
    say(e.message, true)
  } finally {
    busy.value = false
  }
}

function exportXlsx() {
  const head = ['반', '번호', '이름', '1학년 결석', '1학년 지각·조퇴·결과', '2학년 결석', '2학년 지각·조퇴·결과', '3학년 결석', '3학년 지각·조퇴·결과', '3학년 자료', '3개년 결석', '3개년 지각·조퇴·결과', '수상구분', '확인 필요']
  const rows = shown.value.map((s) => [
    s.classNo, s.studentNo, s.name,
    s.g1?.absence ?? '', s.g1?.les ?? '', s.g2?.absence ?? '', s.g2?.les ?? '', s.g3?.absence ?? '', s.g3?.les ?? '', s.g3Source,
    s.total?.absence ?? '', s.total?.les ?? '', s.awards.map(labelOf).join(', ') || (s.complete ? '' : '자료 부족'),
    s.checks.join(' / '),
  ])
  const ws = XLSX.utils.aoa_to_sheet([head, ...rows])
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '개근정근')
  const sHead = ['반', '학생 수', ...enabledAwards.value.map((a) => a.label), '수상 학생 합계', '수상 비율(%)', '자료 부족']
  const sRow = (r, label) => [label, r.students, ...enabledAwards.value.map((a) => r.counts[a.key]), r.awarded, r.rate, r.incomplete]
  const ss = XLSX.utils.aoa_to_sheet([sHead, ...classStats.value.map((r) => sRow(r, `${r.classNo}반`)), sRow(totalStats.value, '전체')])
  XLSX.utils.book_append_sheet(wb, ss, '학급별 통계')
  XLSX.writeFile(wb, `개근정근_대상_${baseYear.value}.xlsx`)
}
</script>
