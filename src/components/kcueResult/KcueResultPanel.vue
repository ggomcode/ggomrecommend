<template>
  <div class="space-y-4">
    <!-- 1. 4년제 / 전문대 선택 -->
    <div class="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-2xl">
      <button
        v-for="t in typeTabs"
        :key="t.key"
        type="button"
        @click="selectType(t.key)"
        :class="[
          'py-3 rounded-xl text-sm font-bold transition-all cursor-pointer',
          kind === t.key ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'
        ]"
      >
        <div>{{ t.label }}</div>
        <div class="text-[11px] font-semibold mt-0.5" :class="kind === t.key ? 'text-indigo-500' : 'text-slate-400'">
          {{ t.total }}건 · 입력 {{ t.done }}건
        </div>
      </button>
    </div>

    <!-- 2. 대학 + 전형 한 줄 드롭다운 -->
    <div v-if="kindApps.length > 0">
      <label class="block text-xs font-bold text-slate-600 mb-1.5">지원한 대학 · 전형 선택</label>
      <select
        v-model="selectedKey"
        @change="onSelect"
        class="w-full px-3 py-3 rounded-xl border border-slate-300 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        <option value="">— 선택하세요 —</option>
        <option v-for="a in kindApps" :key="a.app_key" :value="a.app_key">
          {{ optionText(a) }}
        </option>
      </select>
      <p class="text-[11px] text-slate-500 mt-1.5">✅ 표시는 이미 합불이 입력된 지원입니다.</p>
    </div>
    <div v-else class="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-500 text-center">
      {{ kind === 'college' ? '전문대' : '4년제' }} 지원 기록이 없습니다.
    </div>

    <!-- 3. 모집단위 확인 (학생: 후보가 여럿인 건만) -->
    <div v-if="current && step === 'match'" class="p-4 rounded-2xl border-2 border-amber-300 bg-amber-50 space-y-3">
      <div>
        <p class="text-sm font-bold text-amber-900 m-0">모집단위를 확인해 주세요</p>
        <p class="text-xs text-amber-800 m-0 mt-1 leading-relaxed">
          <strong>{{ current.univ }}</strong> 지원 기록({{ current.eval_unit }}<span v-if="current.exam_no">, 수험번호 {{ current.exam_no }}</span>)이
          담임 선생님이 입력한 내용 중 어느 것인지 골라 주세요.
        </p>
      </div>
      <label
        v-for="c in current.candidates || []"
        :key="c.sig"
        class="flex items-start gap-2.5 p-3 rounded-xl bg-white border cursor-pointer"
        :class="matchChoice === c.sig ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-200'"
      >
        <input type="radio" :value="c.sig" v-model="matchChoice" class="mt-0.5" />
        <span class="text-sm text-slate-800">{{ c.dept || '(모집단위 없음)' }} <span class="text-slate-500">· {{ c.track }}</span></span>
      </label>
      <label
        class="flex items-start gap-2.5 p-3 rounded-xl bg-white border cursor-pointer"
        :class="matchChoice === NONE ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-200'"
      >
        <input type="radio" :value="NONE" v-model="matchChoice" class="mt-0.5" />
        <span class="text-sm text-slate-800">목록에 없어요</span>
      </label>
      <div class="flex gap-2">
        <button type="button" @click="resetSelection" class="flex-1 py-3 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-600 cursor-pointer">취소</button>
        <button
          type="button"
          :disabled="!matchChoice || busy"
          @click="saveMatch"
          class="flex-1 py-3 rounded-xl bg-indigo-600 text-white text-sm font-bold disabled:bg-slate-300 cursor-pointer"
        >확인</button>
      </div>
    </div>

    <!-- 4. 합불 입력 폼 -->
    <div v-if="current && step === 'form'" class="p-4 rounded-2xl border border-slate-200 bg-white shadow-sm space-y-4">
      <div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <span :class="['px-2 py-0.5 rounded-md text-[11px] font-bold', current.is_college ? 'bg-teal-100 text-teal-800' : 'bg-indigo-100 text-indigo-800']">
            {{ current.is_college ? '전문대' : '4년제' }}
          </span>
          <span v-if="isReentry" class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-800">다시 입력</span>
        </div>
        <p class="text-base font-bold text-slate-900 m-0 mt-1.5">{{ current.univ }}</p>
        <p class="text-sm text-slate-600 m-0">{{ [current.track, current.dept].filter(Boolean).join(' · ') || current.eval_unit }}</p>
        <p v-if="current.exam_no" class="text-xs text-slate-500 m-0 mt-0.5">수험번호 {{ current.exam_no }}</p>
      </div>

      <!-- 수능최저 (참고) -->
      <div v-if="currentMin.state !== 'none'" class="p-3 rounded-xl border text-xs" :class="MIN_CHECK_STYLE[currentMin.state]">
        <p class="font-bold m-0">수능최저 (참고): {{ currentMin.label }}<span v-if="currentMin.exam" class="font-semibold"> · {{ currentMin.exam }} 기준</span></p>
        <p v-if="currentMin.detail" class="m-0 mt-1 leading-relaxed">{{ currentMin.detail }}</p>
        <p class="m-0 mt-1 text-[11px] opacity-80">기준: {{ currentMin.req }}<br />시스템이 판단한 참고용이라 실제와 다를 수 있습니다.</p>
      </div>

      <!-- 교사용: 담임 입력과의 연결 -->
      <div v-if="mode === 'staff' && current.origin === 'transfer' && (current.candidates || []).length > 0" class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-bold text-slate-700 m-0">담임 입력('2027수시') 연결</p>
          <span class="text-[11px] font-bold" :class="matchStatusClass(current.match_status)">{{ matchStatusText(current.match_status) }}</span>
        </div>
        <select v-model="staffMatchChoice" class="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs">
          <option v-for="c in current.candidates" :key="c.sig" :value="c.sig">{{ c.dept || '(모집단위 없음)' }} · {{ c.track }}</option>
          <option :value="NONE">연결 안 함 (전송 기록만 사용)</option>
        </select>
        <button
          type="button"
          :disabled="busy || staffMatchChoice === currentSigOrNone"
          @click="saveStaffMatch"
          class="w-full py-2 rounded-lg bg-slate-700 text-white text-xs font-bold disabled:bg-slate-300 cursor-pointer"
        >연결 저장</button>
      </div>

      <!-- 1단계 (단계별 전형으로 판단된 경우만) -->
      <div v-if="showStage1">
        <p class="text-xs font-bold text-slate-700 mb-1.5">1단계 결과</p>
        <div class="grid grid-cols-2 gap-1.5">
          <button v-for="o in stage1Choices" :key="o.v" type="button" @click="setStage1(o.v)" :class="choiceClass(form.stage1 === o.v)">{{ o.t }}</button>
        </div>
      </div>
      <button
        v-else
        type="button"
        @click="stage1Manual = true"
        class="text-[11px] text-slate-400 underline bg-transparent border-none p-0 cursor-pointer"
      >1단계가 있는 전형이면 눌러서 1단계 결과 입력</button>

      <!-- 최초 발표: 최초 합격 / 예비 합격 (1단계 불합격이면 숨김) -->
      <div v-if="form.stage1 !== '불합격'">
        <p class="text-xs font-bold text-slate-700 mb-1.5">최초 발표 <span class="font-normal text-slate-400">(해당될 때만 선택)</span></p>
        <div class="grid grid-cols-2 gap-1.5">
          <button type="button" @click="setInitial('first')" :class="choiceClass(initial === 'first')">최초 합격</button>
          <button type="button" @click="setInitial('wait')" :class="choiceClass(initial === 'wait')">예비 합격</button>
        </div>
        <input
          v-if="initial === 'wait'"
          v-model="form.wait_rank"
          type="text"
          maxlength="20"
          placeholder="예비 번호 (예: 12, A-12)"
          class="mt-2 w-full px-3 py-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      <!-- 최종 결과 -->
      <div>
        <p class="text-xs font-bold text-slate-700 mb-1.5">최종 결과</p>
        <div class="grid grid-cols-3 gap-1.5">
          <button
            v-for="o in finalUiChoices"
            :key="o.v"
            type="button"
            :disabled="finalLocked && finalUi !== o.v"
            @click="setFinalUi(o.v)"
            :class="[choiceClass(finalUi === o.v), finalLocked && finalUi !== o.v ? 'opacity-40 cursor-not-allowed' : '']"
          >{{ o.t }}</button>
        </div>
        <p v-if="initial === 'first'" class="text-[11px] text-indigo-600 mt-1.5 m-0">최초 합격이므로 최종 결과는 '합격'으로 고정됩니다.</p>
        <p v-else-if="form.stage1 === '불합격'" class="text-[11px] text-rose-600 mt-1.5 m-0">1단계 불합격이므로 최종 결과는 '불합격'으로 고정됩니다.</p>
        <p v-else-if="initial === 'wait' && finalUi === '합격'" class="text-[11px] text-slate-500 mt-1.5 m-0">예비 번호로 합격 → 충원(추가) 합격으로 저장됩니다.</p>
      </div>

      <!-- 불합격 사유 (1단계 불합격이 아닌 불합격) -->
      <div v-if="finalUi === '불합격' && form.stage1 !== '불합격'">
        <p class="text-xs font-bold text-slate-700 mb-1.5">불합격 사유</p>
        <div class="grid grid-cols-2 gap-1.5">
          <button v-for="o in failChoices" :key="o.v" type="button" @click="form.fail_reason = o.v" :class="choiceClass(form.fail_reason === o.v)">{{ o.t }}</button>
        </div>
      </div>

      <!-- 등록 -->
      <div v-if="finalUi === '합격'">
        <p class="text-xs font-bold text-slate-700 mb-1.5">등록 여부</p>
        <div class="grid grid-cols-2 gap-1.5">
          <button type="button" @click="form.register = 'Y'" :class="choiceClass(form.register === 'Y')">등록함</button>
          <button type="button" @click="form.register = ''" :class="choiceClass(form.register === '')">등록 안 함 / 미정</button>
        </div>
      </div>

      <p v-if="passAgainstMin" class="text-xs font-bold text-white m-0 p-2.5 rounded-xl bg-rose-600">
        ⚠ 시스템 판단으로는 수능최저 미충족입니다. 합격이 맞는지 한 번 더 확인하세요.
      </p>

      <p v-if="formError" class="text-xs font-bold text-rose-600 m-0 p-2.5 rounded-xl bg-rose-50 border border-rose-200">{{ formError }}</p>

      <div class="flex gap-2 pt-1">
        <button type="button" @click="resetSelection" class="flex-1 py-3 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-600 cursor-pointer">취소</button>
        <button
          type="button"
          :disabled="busy"
          @click="submit"
          class="flex-2 py-3 rounded-xl bg-indigo-600 text-white text-sm font-bold disabled:bg-slate-300 cursor-pointer"
        >{{ busy ? '저장 중...' : (isReentry ? '다시 저장' : '저장') }}</button>
      </div>
    </div>

    <!-- 5. 지원 목록 (입력 여부 표시) -->
    <div v-if="kindApps.length > 0" class="space-y-2">
      <p class="text-xs font-bold text-slate-500 m-0">{{ kind === 'college' ? '전문대' : '4년제' }} 지원 목록</p>
      <button
        v-for="a in kindApps"
        :key="a.app_key"
        type="button"
        @click="pickFromList(a)"
        :class="[
          'w-full text-left p-3 rounded-xl border transition-all cursor-pointer',
          a.app_key === selectedKey ? 'border-indigo-500 ring-2 ring-indigo-100 bg-indigo-50/40' :
            (hasEntered(a.effective) ? TONE_CARD[resultStatus(a.effective).tone] : 'border-slate-200 bg-white')
        ]"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-bold text-slate-900 m-0 truncate">{{ a.univ }}</p>
            <p class="text-xs text-slate-600 m-0 truncate">{{ [a.track, a.dept].filter(Boolean).join(' · ') || a.eval_unit }}</p>
            <p v-if="a.exam_no" class="text-[11px] text-slate-400 m-0">수험번호 {{ a.exam_no }}</p>
            <p v-if="a.origin === 'susi_only'" class="text-[11px] text-amber-700 m-0">담임 입력 · 전송기록 없음 (실제 미지원 의심 · 통계 제외)</p>
            <span v-if="minOf(a).state !== 'none'" class="inline-block mt-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border" :class="MIN_CHECK_STYLE[minOf(a).state]">{{ minOf(a).label }} (참고)</span>
          </div>
          <span v-if="hasEntered(a.effective)" class="shrink-0 px-2 py-1 rounded-lg text-[12px] font-extrabold" :class="TONE_BADGE[resultStatus(a.effective).tone]">{{ resultStatus(a.effective).label }}</span>
          <span v-else class="shrink-0 px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-500">미입력</span>
        </div>
        <p v-if="hasEntered(a.effective)" class="text-xs text-slate-700 m-0 mt-1.5">
          <template v-if="summarizeExtra(effectiveToValues(a.effective))">{{ summarizeExtra(effectiveToValues(a.effective)) }} · </template>
          <span class="text-[11px] text-slate-500">최근 입력 {{ entryByText(a.effective) }}</span>
        </p>
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { dialog } from '../common/dialog'
import {
  RESULT_FIELDS,
  SOURCE_LABELS,
  emptyResult,
  effectiveToValues,
  hasEntered,
  latestEntry,
  formatDateTime,
  summarizeValues,
  summarizeExtra,
  resultStatus
} from '../../api/kcueResultApi'

const TONE_CARD = {
  pass: 'border-emerald-300 bg-emerald-50',
  wait: 'border-amber-200 bg-amber-50/60',
  fail: 'border-rose-200 bg-rose-50/60'
}
const TONE_BADGE = {
  pass: 'bg-emerald-600 text-white',
  wait: 'bg-amber-100 text-amber-800',
  fail: 'bg-rose-100 text-rose-700'
}
import { minWarnOnPass, MIN_CHECK_STYLE } from '../../stat/utils/minScoreCheck'

const props = defineProps({
  apps: { type: Array, default: () => [] },
  mode: { type: String, default: 'student' }, // 'student' | 'staff'
  submitFn: { type: Function, required: true }, // (appKey, vals, confirm) => { status, existing?, effective? }
  matchFn: { type: Function, required: true }, // (appKey, sigOrNull) => any
  minChecks: { type: Object, default: () => ({}) } // { app_key: 수능최저 판정(참고) } — lib/minScoreCheck
})
const NO_MIN = { state: 'none', label: '', detail: '', exam: '', req: '' }
const minOf = (a) => (a && props.minChecks?.[a.app_key]) || NO_MIN
const currentMin = computed(() => minOf(current.value))
// 최저 미충족인데 최초·충원(최종) 합격으로 입력 (1단계 합격만은 경고 안 함)
const passAgainstMin = computed(() => minWarnOnPass(currentMin.value) && finalUi.value === '합격')
const emit = defineEmits(['changed'])

const NONE = '__none__'

const kind = ref('univ') // 'univ' | 'college'
const selectedKey = ref('')
const step = ref('') // '' | 'match' | 'form'
const isReentry = ref(false)
const matchChoice = ref('')
const staffMatchChoice = ref('')
const form = ref(emptyResult())
const formError = ref('')
const busy = ref(false)

const univApps = computed(() => props.apps.filter(a => !a.is_college))
const collegeApps = computed(() => props.apps.filter(a => a.is_college))
const kindApps = computed(() => (kind.value === 'college' ? collegeApps.value : univApps.value))

const typeTabs = computed(() => [
  { key: 'univ', label: '4년제', total: univApps.value.length, done: univApps.value.filter(a => hasEntered(a.effective)).length },
  { key: 'college', label: '전문대', total: collegeApps.value.length, done: collegeApps.value.filter(a => hasEntered(a.effective)).length }
])

const current = computed(() => props.apps.find(a => a.app_key === selectedKey.value) || null)
const currentSigOrNone = computed(() => (current.value?.match_override ? (current.value.match_override.sig || NONE) : (current.value?.susi_sig || NONE)))

// 처음 열 때 4년제가 없으면 전문대 탭으로
watch(
  () => props.apps,
  () => {
    if (univApps.value.length === 0 && collegeApps.value.length > 0) kind.value = 'college'
    if (selectedKey.value && !current.value) resetSelection()
  },
  { immediate: true }
)

/*
 * 화면 ↔ 원본 시트('YYYY수시') 열 값 대응
 *  1단계        : 합격 / 불합격                       (단계별 전형만)
 *  최종단계      : 최초 합격 → '합격' / 예비 합격 후 합격 → '충원합격' / '불합격' / 발표 전 → ''
 *  불합격사유    : 1단계 불합격 → '1단계 불합격' / '불합격' / '미응시'
 *  최초후보순위  : 예비 번호 있음 → '직접입력' + 번호(Z열) / 예비 없이 불합격 → '후보순위없음' / 합격·발표 전 → ''
 *  등록여부      : 'Y' / ''
 */
const stage1Choices = [
  { v: '합격', t: '합격' },
  { v: '불합격', t: '불합격' }
]
const finalUiChoices = [
  { v: '', t: '발표 전' },
  { v: '합격', t: '합격' },
  { v: '불합격', t: '불합격' }
]
const failChoices = [
  { v: '불합격', t: '불합격' },
  { v: '미응시', t: '미응시' }
]

// 1단계 표시: 서버가 단계별 전형으로 판단했거나, 이미 값이 있거나, 직접 열었을 때
// (서버 SQL 적용 전이라 has_stage1 이 아예 없으면 예전처럼 항상 표시)
const stage1Manual = ref(false)
const showStage1 = computed(() => {
  const a = current.value
  if (!a) return false
  return a.has_stage1 === undefined || !!a.has_stage1 || form.value.stage1 !== '' || stage1Manual.value
})

// 최초 발표: 'first' 최초 합격 / 'wait' 예비 합격 / '' 선택 안 함
const initial = ref('')
// 최종 결과 (화면): '' 발표 전 / '합격' / '불합격'
const finalUi = ref('')
const finalLocked = computed(() => initial.value === 'first' || form.value.stage1 === '불합격')

function deriveUiFromForm() {
  const v = form.value
  initial.value = v.final === '합격' ? 'first'
    : (v.wait_type === '직접입력' || v.final === '충원합격') ? 'wait' : ''
  finalUi.value = (v.final === '합격' || v.final === '충원합격') ? '합격' : (v.final === '불합격' ? '불합격' : '')
  if (v.final === '불합격' && v.fail_reason !== '미응시' && v.fail_reason !== '1단계 불합격') form.value.fail_reason = '불합격'
}

function choiceClass(active) {
  return [
    'py-2.5 px-2 rounded-xl text-sm font-bold border transition-all cursor-pointer',
    active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-300'
  ]
}

function optionText(a) {
  const mark = hasEntered(a.effective) ? `✅[${resultStatus(a.effective).label}] ` : ''
  const segs = [a.univ, a.track, a.dept && a.dept !== a.track ? a.dept : ''].filter(Boolean).join(' · ')
  let s = mark + segs
  if (a.exam_no) s += ` [${a.exam_no}]`
  if (a.origin === 'susi_only') s += ' (담임 입력 · 전송기록 없음)'
  if (a.needs_confirm) s += ' (모집단위 확인 필요)'
  return s
}

function entryByText(eff) {
  const e = latestEntry(eff)
  if (!e) return ''
  return `${e.by || SOURCE_LABELS[e.src] || ''} ${formatDateTime(e.at)}`.trim()
}

function matchStatusText(s) {
  return {
    auto: '자동 연결', check: '확인 필요', ambiguous: '후보 여럿', manual: '교사 확정',
    student: '학생 확정', transfer_only: '연결 없음', susi_only: '담임 입력만', graduate: '졸업생'
  }[s] || s
}
function matchStatusClass(s) {
  if (s === 'check' || s === 'ambiguous') return 'text-amber-700'
  if (s === 'manual' || s === 'student' || s === 'auto') return 'text-emerald-700'
  return 'text-slate-500'
}

function existingMessage(eff) {
  const vals = effectiveToValues(eff)
  const lines = []
  const summary = summarizeValues(vals)
  if (summary) lines.push(`• ${summary}`)
  for (const f of RESULT_FIELDS) {
    if (f.key === 'wait_rank') continue
    const v = vals[f.key]
    if (!v) continue
    const shown = f.key === 'wait_type' && v === '직접입력' ? `${vals.wait_rank}번` : (f.key === 'register' && v === 'Y' ? '등록함' : v)
    lines.push(`   - ${f.label}: ${shown}`)
  }
  const e = latestEntry(eff)
  if (e) lines.push(`\n마지막 입력: ${e.by || SOURCE_LABELS[e.src] || ''} (${formatDateTime(e.at)})`)
  return lines.join('\n')
}

function selectType(k) {
  if (kind.value === k) return
  kind.value = k
  resetSelection()
}

function resetSelection() {
  selectedKey.value = ''
  step.value = ''
  isReentry.value = false
  matchChoice.value = ''
  formError.value = ''
  form.value = emptyResult()
  initial.value = ''
  finalUi.value = ''
  stage1Manual.value = false
}

function pickFromList(a) {
  selectedKey.value = a.app_key
  onSelect()
}

async function onSelect() {
  const a = current.value
  step.value = ''
  formError.value = ''
  if (!a) return resetSelection()
  const key = a.app_key

  // 이미 입력된 건: 기존 내용을 보여주고 다시 입력할지 확인
  if (hasEntered(a.effective)) {
    const ok = await dialog.confirm({
      title: '이미 입력된 지원입니다',
      message: `${a.univ} ${[a.track, a.dept].filter(Boolean).join(' · ')}${a.exam_no ? `\n수험번호 ${a.exam_no}` : ''}\n\n현재 입력된 내용\n${existingMessage(a.effective)}\n\n정말 다시 입력하시겠습니까?`,
      confirmText: '다시 입력',
      cancelText: '취소',
      level: 'warn'
    })
    if (selectedKey.value !== key) return
    if (!ok) return resetSelection()
    isReentry.value = true
    form.value = effectiveToValues(a.effective)
  } else {
    isReentry.value = false
    form.value = emptyResult()
  }
  stage1Manual.value = false
  deriveUiFromForm()

  staffMatchChoice.value = currentSigOrNone.value
  step.value = props.mode === 'student' && a.needs_confirm ? 'match' : 'form'
}

async function saveMatch() {
  const a = current.value
  if (!a || !matchChoice.value) return
  busy.value = true
  try {
    const sig = matchChoice.value === NONE ? null : matchChoice.value
    await props.matchFn(a.app_key, sig)
    const c = (a.candidates || []).find(x => x.sig === sig)
    a.needs_confirm = false
    a.match_override = { sig, source: props.mode }
    if (c) {
      a.track = c.track || a.track
      a.dept = c.dept || a.dept
    }
    step.value = 'form'
  } catch (e) {
    await dialog.alert({ title: '저장 실패', message: e.message, level: 'error' })
    if (e.sessionExpired) emit('changed', { sessionExpired: true })
  } finally {
    busy.value = false
  }
}

async function saveStaffMatch() {
  const a = current.value
  if (!a) return
  busy.value = true
  try {
    const sig = staffMatchChoice.value === NONE ? null : staffMatchChoice.value
    await props.matchFn(a.app_key, sig)
    a.match_override = { sig, source: 'staff' }
    a.match_status = 'manual'
    await dialog.alert({ title: '연결 저장', message: '저장했습니다. 1분 안에 통계에 반영됩니다.' })
  } catch (e) {
    await dialog.alert({ title: '저장 실패', message: e.message, level: 'error' })
  } finally {
    busy.value = false
  }
}

function setStage1(v) {
  // 같은 버튼을 다시 누르면 선택 해제
  form.value.stage1 = form.value.stage1 === v ? '' : v
  if (form.value.stage1 === '불합격') {
    initial.value = ''
    form.value.wait_rank = ''
    finalUi.value = '불합격'
  } else if (v === '불합격' && finalUi.value === '불합격') {
    // 1단계 불합격을 해제하면 최종 결과도 풀어 줌
    finalUi.value = ''
  }
}

function setInitial(v) {
  // 같은 버튼을 다시 누르면 선택 해제
  initial.value = initial.value === v ? '' : v
  if (initial.value === 'first') {
    finalUi.value = '합격'       // 최초 합격 → 최종 합격 고정
    form.value.wait_rank = ''
  } else if (v === 'first') {
    finalUi.value = ''           // 최초 합격 해제 → 최종 결과 고정 해제
  }
  if (initial.value !== 'wait') form.value.wait_rank = ''
}

function setFinalUi(v) {
  if (finalLocked.value) return
  // 예비 없이 '합격'을 누르면 최초 합격으로 봄
  if (v === '합격' && initial.value === '') initial.value = 'first'
  finalUi.value = v
  if (v === '불합격' && form.value.fail_reason !== '미응시') form.value.fail_reason = '불합격'
}

/** 화면 선택 → 원본 시트와 같은 값으로 변환 */
function cleanedValues() {
  const v = { ...form.value }
  const rank = String(v.wait_rank || '').replace(/[\r\n\t]/g, '').trim().slice(0, 20)   // 글자·기호도 그대로
  v.wait_type = ''
  v.wait_rank = ''

  if (v.stage1 === '불합격') {
    v.final = '불합격'
    v.fail_reason = '1단계 불합격'
    v.wait_type = '후보순위없음'
    v.register = ''
    return v
  }

  if (initial.value === 'first') {
    v.final = '합격'
  } else if (finalUi.value === '합격') {
    v.final = initial.value === 'wait' ? '충원합격' : '합격'
  } else if (finalUi.value === '불합격') {
    v.final = '불합격'
  } else {
    v.final = ''
  }

  if (initial.value === 'wait' && rank) {
    v.wait_type = '직접입력'
    v.wait_rank = rank
  } else if (v.final === '불합격') {
    v.wait_type = '후보순위없음'
  }

  v.fail_reason = v.final === '불합격' ? (v.fail_reason === '미응시' ? '미응시' : '불합격') : ''
  if (v.final !== '합격' && v.final !== '충원합격') v.register = ''
  return v
}

async function submit() {
  const a = current.value
  if (!a) return
  formError.value = ''
  if (initial.value === 'wait' && form.value.stage1 !== '불합격' && !String(form.value.wait_rank || '').trim()) {
    formError.value = '예비 합격을 골랐다면 예비 번호를 입력하세요.'
    return
  }
  const vals = cleanedValues()
  if (!Object.values(vals).some(x => x !== '')) {
    formError.value = '입력한 내용이 없습니다. 결과를 하나 이상 선택하세요.'
    return
  }
  if (vals.wait_type === '직접입력' && !vals.wait_rank) {
    formError.value = '예비 번호를 입력하세요.'
    return
  }
  if (passAgainstMin.value) {
    const ok = await dialog.confirm({
      title: '수능최저 미충족으로 보입니다',
      message: `시스템 판단(참고용)으로는 이 전형의 수능최저를 충족하지 못했습니다.\n${currentMin.value.detail || ''}\n\n그래도 '합격'으로 저장할까요?`,
      confirmText: '합격으로 저장',
      cancelText: '다시 확인',
      level: 'warn'
    })
    if (!ok) return
  }

  busy.value = true
  try {
    let res = await props.submitFn(a.app_key, vals, isReentry.value)
    if (res?.status === 'confirm_required') {
      // 화면을 연 뒤 다른 사람이 먼저 입력한 경우
      const ok = await dialog.confirm({
        title: '방금 다른 입력이 있었습니다',
        message: `이 지원에 이미 입력된 내용이 있습니다.\n\n${existingMessage(res.existing)}\n\n지금 입력한 내용으로 바꾸시겠습니까?`,
        confirmText: '바꾸기',
        cancelText: '취소',
        level: 'warn'
      })
      if (!ok) return
      res = await props.submitFn(a.app_key, vals, true)
    }
    if (res?.status === 'saved') {
      a.effective = res.effective
      await dialog.alert({ title: '저장 완료', message: `${a.univ}\n${summarizeValues(vals) || '입력 내용'}\n\n저장했습니다.` })
      resetSelection()
      emit('changed', {})
    }
  } catch (e) {
    if (e.sessionExpired) {
      emit('changed', { sessionExpired: true })
      return
    }
    formError.value = e.message || '저장 중 오류가 발생했습니다.'
  } finally {
    busy.value = false
  }
}
</script>
