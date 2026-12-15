<template>
  <div v-if="isOpen" class="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
    <div class="bg-white rounded-3xl shadow-2xl max-w-2xl w-full flex flex-col overflow-hidden border border-slate-200">
      
      <!-- Modal Header -->
      <div class="px-6 py-4 bg-linear-to-r from-indigo-900 via-blue-900 to-slate-900 text-white flex items-center justify-between shrink-0">
        <div class="flex items-center space-x-2.5">
          <span class="text-2xl">⚡</span>
          <div>
            <h3 class="text-sm sm:text-base font-bold m-0 text-white flex items-center gap-2">
              <span>{{ classLabel }} 학생 일괄 AI 심층 상담 리포트 생성기</span>
            </h3>
            <p class="text-[11px] text-blue-200 m-0">상담 주간 전 사전 일괄 생성으로 0초 즉각 열람 보장</p>
          </div>
        </div>
        <button
          type="button"
          @click="handleClose"
          :disabled="isProcessing"
          class="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-white/10 transition-colors cursor-pointer border-none bg-transparent disabled:opacity-40"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      </div>

      <!-- Modal Body -->
      <div class="p-6 space-y-4 text-xs text-slate-700">
        <!-- Target Info & Options Banner -->
        <div class="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 space-y-2.5">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span class="font-bold text-indigo-950">분석 대상 학급:</span>
              <strong class="text-indigo-700 ml-1 font-mono text-sm">{{ classLabel }}</strong>
              <span class="text-slate-500 ml-1.5">(총 {{ students.length }}명)</span>
            </div>
            <div class="flex items-center gap-2">
              <label class="flex items-center gap-1.5 cursor-pointer font-bold text-slate-700">
                <input
                  type="checkbox"
                  v-model="skipExisting"
                  :disabled="isProcessing"
                  class="rounded accent-indigo-600"
                />
                <span title="새 사이클을 시작할 때 적용됩니다. 멈춘 사이클을 이어갈 때는 그 사이클 방식 그대로 진행합니다.">이미 분석된 학생은 건너뛰기</span>
              </label>
            </div>
          </div>
          <div class="text-[11px] text-slate-600 leading-relaxed">
            ※ Google Gemini 무료 티어 호출 한도(15 RPM)를 안전하게 준수하기 위해 <strong>학생당 약 3.5초 간격으로 순차 진행</strong>됩니다.
            완료된 리포트는 학생마다 바로 DB에 저장되며, 호출 한도가 다 되면 그 학생에서 멈췄다가 <strong>다음에 누를 때 그 학생부터 이어서</strong> 진행합니다.
          </div>
          <div v-if="pendingCycleInfo && !isProcessing" class="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
            ⏸️ 지난번 사이클이 중간에 멈춰 있습니다: {{ pendingCycleInfo.total - pendingCycleInfo.remaining }}/{{ pendingCycleInfo.total }}명 완료 · {{ pendingCycleInfo.firstName }} 학생부터 {{ pendingCycleInfo.remaining }}명 남음
          </div>
        </div>

        <!-- Progress Bar (When processing or completed) -->
        <div v-if="hasStarted" class="space-y-2 p-4 rounded-2xl bg-slate-50 border border-slate-200">
          <div class="flex items-center justify-between text-xs">
            <span class="font-bold text-slate-800">
              {{ isProcessing ? `[진행 중] ${currentStatusText}` : (isComplete ? `🎉 ${currentStatusText || '일괄 분석 완료!'}` : '일시 중단됨') }}
            </span>
            <span class="font-mono font-bold text-indigo-700">
              {{ stats.processed }} / {{ stats.total }} ({{ progressPercent }}%)
            </span>
          </div>

          <!-- Bar -->
          <div class="w-full h-3 bg-slate-200 rounded-full overflow-hidden">
            <div
              class="h-full bg-linear-to-r from-indigo-500 to-blue-600 transition-all duration-300"
              :style="{ width: `${progressPercent}%` }"
            ></div>
          </div>

          <!-- Counter Pills -->
          <div class="grid grid-cols-4 gap-2 text-center text-[11px] pt-1 font-bold">
            <div class="p-1.5 rounded-lg bg-white border border-slate-200">
              <span class="text-slate-400 block text-[10px]">총 대상</span>
              <span class="font-mono text-slate-800">{{ stats.total }}명</span>
            </div>
            <div class="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
              <span class="text-emerald-600 block text-[10px]">성공 생성</span>
              <span class="font-mono">{{ stats.success }}명</span>
            </div>
            <div class="p-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800">
              <span class="text-blue-600 block text-[10px]">기분석 건너뜀</span>
              <span class="font-mono">{{ stats.skipped }}명</span>
            </div>
            <div class="p-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">
              <span class="text-rose-600 block text-[10px]">실패</span>
              <span class="font-mono">{{ stats.failed }}명</span>
            </div>
          </div>
          <div v-if="stopNotice && !isProcessing" class="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 whitespace-pre-line">
            {{ stopNotice }}
          </div>
        </div>

        <!-- Student Progress Log List -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-[11px] text-slate-500 font-bold px-1">
            <span>학생별 진행 상태 목록</span>
            <span>{{ studentStatusList.length }}명</span>
          </div>
          <div class="max-h-48 overflow-y-auto space-y-1 p-2 bg-slate-50 rounded-xl border border-slate-200 text-xs">
            <div
              v-for="(st, idx) in studentStatusList"
              :key="st.key"
              class="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-100"
            >
              <div class="flex items-center gap-2">
                <span class="font-mono text-slate-400 text-[10px] w-6">{{ idx + 1 }}.</span>
                <span class="font-bold text-slate-800">{{ st.name }}</span>
                <span class="text-[11px] text-slate-400 font-mono">({{ st.classStr }})</span>
                <span class="text-[10px] text-blue-700 font-mono">내신 {{ st.gpa.toFixed(2) }}</span>
              </div>
              <div>
                <span
                  :class="[
                    'px-2 py-0.5 rounded text-[10px] font-bold',
                    st.status === 'SUCCESS' ? 'bg-emerald-100 text-emerald-800' :
                    st.status === 'SKIPPED' ? 'bg-blue-100 text-blue-800' :
                    st.status === 'PROCESSING' ? 'bg-amber-100 text-amber-800 animate-pulse' :
                    st.status === 'FAILED' ? 'bg-rose-100 text-rose-800' :
                    'bg-slate-100 text-slate-500'
                  ]"
                >
                  {{ st.statusText }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Modal Footer Action Buttons -->
      <div class="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
        <button
          type="button"
          @click="handleClose"
          :disabled="isProcessing"
          class="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer border border-slate-300 disabled:opacity-40"
        >
          닫기
        </button>

        <div class="flex items-center gap-2">
          <button
            v-if="isProcessing"
            type="button"
            @click="pauseBatch"
            class="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white transition-all cursor-pointer shadow-xs border-none flex items-center gap-1.5"
          >
            <span>⏸️</span>
            <span>일시 중단</span>
          </button>

          <button
            v-else-if="!isComplete"
            type="button"
            @click="startBatch"
            class="px-5 py-2.5 rounded-xl text-xs font-bold bg-linear-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white transition-all cursor-pointer shadow-md border-none flex items-center gap-1.5"
          >
            <span>⚡</span>
            <span>{{ pendingCycleInfo ? `이어서 분석 (${pendingCycleInfo.remaining}명 남음)` : '일괄 분석 시작' }}</span>
          </button>

          <button
            v-else
            type="button"
            @click="handleClose"
            class="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition-all cursor-pointer shadow-md border-none flex items-center gap-1.5"
          >
            <span>✅</span>
            <span>완료 및 닫기</span>
          </button>
        </div>
      </div>

    </div>
  </div>
</template>

<script setup>
import { ref, computed, reactive, watch } from 'vue'
import {
  getGeminiApiKey,
  saveStudentAiCounsel,
  generateStudentIndividualAiCounsel,
  fetchStudentCounselTimestamps,
  loadStudentCounselCycle,
  saveStudentCounselCycle,
  classifyGeminiFailure,
  geminiStopReasonText
} from '../../../api/geminiApi.js'
import { maskName } from '../../../utils/maskUtils'
import { dialog } from '../../../components/common/dialog.js'

const props = defineProps({
  isOpen: { type: Boolean, default: false },
  classLabel: { type: String, default: '해당 학급' },
  students: { type: Array, default: () => [] },
  academicYear: { type: String, default: '2027' },
  allApplications: { type: Array, default: () => [] },
  getStudentMockExams: { type: Function, required: true }
})

const emit = defineEmits(['close', 'student-analyzed', 'batch-complete'])

const skipExisting = ref(true)
const isProcessing = ref(false)
const shouldStop = ref(false)
const hasStarted = ref(false)
const isComplete = ref(false)
const currentStatusText = ref('')
const stopNotice = ref('')
// 지난번 중간에 멈춘 사이클 정보 { remaining, total, firstName }
const pendingCycleInfo = ref(null)

const stats = reactive({
  total: 0,
  processed: 0,
  success: 0,
  skipped: 0,
  failed: 0
})

const studentStatusList = ref([])

// 모달이 열릴 때 상태 초기화
watch(() => props.isOpen, (open) => {
  if (open) {
    stats.total = props.students.length
    stats.processed = 0
    stats.success = 0
    stats.skipped = 0
    stats.failed = 0
    hasStarted.value = false
    isComplete.value = false
    shouldStop.value = false
    currentStatusText.value = ''

    studentStatusList.value = props.students.map(s => {
      const classStr = s.isGraduate ? '졸업생' : `${s.classNum}반 ${s.studentNum}번`
      return {
        key: s.key,
        name: maskName(s.name),
        classStr,
        gpa: s.gpa || 0,
        raw: s,
        status: 'PENDING',
        statusText: '대기 중'
      }
    })
    stopNotice.value = ''
    refreshPendingCycleInfo()
  }
})

const progressPercent = computed(() => {
  if (!stats.total) return 0
  return Math.min(100, Math.round((stats.processed / stats.total) * 100))
})

function handleClose() {
  if (isProcessing.value) return
  emit('close')
}

function pauseBatch() {
  shouldStop.value = true
  currentStatusText.value = '일시 중단 요청됨...'
}

/**
 * 특정 학생의 비식별화 페이로드 빌드
 */
function buildPayloadForStudent(student) {
  const apps = props.allApplications.filter(a => a.studentKey === student.key)
  const studentExams = props.getStudentMockExams(student.key) || []

  const cleanedExams = studentExams.map(ex => ({
    examName: ex.examName || `${ex.monthOrder || ''}월 학평`,
    korGrade: ex.korGrade ?? null,
    korPercentile: ex.korPercentile ?? null,
    mathGrade: ex.mathGrade ?? null,
    mathPercentile: ex.mathPercentile ?? null,
    engGrade: ex.engGrade ?? null,
    histGrade: ex.histGrade ?? null,
    inq1Subject: ex.inquiry1 || null,
    inq1Grade: ex.inq1Grade ?? null,
    inq1Percentile: ex.inq1Percentile ?? null,
    inq2Subject: ex.inquiry2 || null,
    inq2Grade: ex.inq2Grade ?? null,
    inq2Percentile: ex.inq2Percentile ?? null
  }))

  const cleanedApps = apps.slice(0, 6).map((app, idx) => ({
    choiceOrder: idx + 1,
    univName: app.univName || '',
    dept: app.dept || '',
    admissionType: app.admissionType || '',
    trackName: app.admissionDetailType || app.admissionMajorType || '',
    csatMinCriteria: app.minScoreReq || '',
    isRuralTrack: Boolean(app.isRural),
    isOpportunityTrack: Boolean(app.isOpportunity),
    result: app.finalStage || app.stage1 || ''
  }))

  const isRuralEligible = Boolean(student.isRural)
  const isOppEligible = Boolean(apps.some(a => a.isOpportunity))
  const studentType = student.isGraduate ? '졸업생(N수)' : `${student.classNum || 3}학년 재학생`

  return {
    academicYear: props.academicYear || '2027',
    studentType,
    gpa: {
      allSubject: Number((student.gpa || 3.0).toFixed(2)),
      korGrade: student.korGrade || 5,
      mathGrade: student.mathGrade || 5,
      engGrade: student.engGrade || 5,
      tamguGrade: student.socGrade || student.sciGrade || 5
    },
    specialQualifications: {
      isRuralEligible,
      isOpportunityEligible: isOppEligible
    },
    applications: cleanedApps,
    mockExams: cleanedExams
  }
}

/**
 * 일괄 생성 '사이클' 방식
 *  - 한 사이클 = 대상 학생 전원을 한 번씩 생성. 학생 한 명 끝날 때마다 바로 저장.
 *  - 호출 한도 소진·서버 지연·API 키 오류면 그 학생에서 바로 멈춤 → 다음에 누르면 그 학생부터 자동으로 이어감
 *  - 이어서 진행해 사이클을 완성하면, 1번 학생부터 다시 할지 물어봄
 *  (사이클 상태에는 시작 시각과 방식만 저장하고, 남은 학생은 각 리포트의 생성 시각으로 계산)
 */
function remainingKeysOf(tsMap, cycle) {
  return studentStatusList.value
    .filter(st => {
      if (!tsMap.has(st.key)) return true
      return cycle.mode === 'all' && tsMap.get(st.key) < cycle.startedAtMs
    })
    .map(st => st.key)
}

async function refreshPendingCycleInfo() {
  pendingCycleInfo.value = null
  try {
    const yr = props.academicYear || '2027'
    const cycle = await loadStudentCounselCycle(yr, props.classLabel)
    if (!cycle) return
    const tsMap = await fetchStudentCounselTimestamps(yr, studentStatusList.value.map(s => s.key))
    const remaining = remainingKeysOf(tsMap, cycle)
    if (remaining.length > 0) {
      const first = studentStatusList.value.find(s => s.key === remaining[0])
      pendingCycleInfo.value = { remaining: remaining.length, total: studentStatusList.value.length, firstName: first?.name || '' }
    }
  } catch {}
}

async function runCycle(apiKey, yr, cycle, remainingKeys) {
  const list = studentStatusList.value
  const remainingSet = new Set(remainingKeys)

  for (const st of list) {
    if (remainingSet.has(st.key)) {
      st.status = 'PENDING'
      st.statusText = '대기 중'
    } else {
      st.status = 'SKIPPED'
      st.statusText = cycle.mode === 'missing' ? '기분석 건너뜀' : '이번 사이클 완료'
    }
  }
  stats.total = list.length
  stats.skipped = list.length - remainingSet.size
  stats.processed = stats.skipped
  stats.success = 0
  stats.failed = 0

  const targets = list.filter(st => remainingSet.has(st.key))
  for (let i = 0; i < targets.length; i++) {
    const item = targets[i]
    if (shouldStop.value) {
      stopNotice.value = `일시 중단했습니다. 다음에 [이어서 분석]을 누르면 ${item.name} 학생부터 이어서 진행합니다.`
      return { completed: false }
    }

    item.status = 'PROCESSING'
    item.statusText = '분석 진행 중...'
    currentStatusText.value = `${item.name} (${item.classStr}) 심층 분석 중...`

    try {
      const payload = buildPayloadForStudent(item.raw)
      const res = await generateStudentIndividualAiCounsel(apiKey, yr, payload, (msg) => {
        item.statusText = msg.length > 25 ? msg.substring(0, 23) + '..' : msg
      })
      if (!res.success || !res.data) throw new Error('AI 응답 데이터 구조 오류')

      // DB 및 localStorage 저장 (교사 메모는 저장 함수가 그대로 유지)
      await saveStudentAiCounsel(yr, item.key, res.data)
      item.status = 'SUCCESS'
      item.statusText = '생성 완료'
      stats.success++
      stats.processed++
      emit('student-analyzed', { studentKey: item.key, reportData: res.data })

      // 분당 호출 한도 준수를 위한 3.5초 대기
      if (i < targets.length - 1 && !shouldStop.value) {
        currentStatusText.value = `${item.name} 완료 (다음 학생 대기 중...)`
        await new Promise(r => setTimeout(r, 3500))
      }
    } catch (err) {
      console.warn(`[BatchAI] ${item.name} 분석 실패:`, err)
      const kind = classifyGeminiFailure(err)
      item.status = 'FAILED'
      if (kind !== 'other') {
        // 한도 소진 등은 뒤 학생도 똑같이 실패하므로 여기서 멈춤
        item.statusText = kind === 'quota' ? '중단 (한도 소진)' : kind === 'busy' ? '중단 (서버 지연)' : '중단 (API 키)'
        stopNotice.value = `${item.name} 학생에서 멈췄습니다. ${geminiStopReasonText(kind)}\n다음에 [이어서 분석]을 누르면 ${item.name} 학생부터 이어서 진행합니다. (이미 끝난 ${stats.success + stats.skipped}명은 그대로 저장되어 있습니다.)`
        return { completed: false }
      }
      // 이 학생만의 문제(응답 형식 오류 등)는 건너뛰고 계속 → 사이클에 남아 다음에 다시 시도
      item.statusText = '실패 (다음에 재시도)'
      stats.failed++
      stats.processed++
      await new Promise(r => setTimeout(r, 2000))
    }
  }

  if (stats.failed > 0) {
    stopNotice.value = `실패한 ${stats.failed}명은 사이클에 남아 있습니다. 다음에 [이어서 분석]을 누르면 이 학생들만 다시 시도합니다.`
    return { completed: false }
  }
  return { completed: true }
}

async function startBatch() {
  const apiKey = await getGeminiApiKey()
  if (!apiKey) {
    alert('Google Gemini API Key가 등록되지 않았습니다. 관리자 [환경 설정] > [Gemini AI 환경 설정]에서 키를 등록해 주세요.')
    return
  }

  const yr = props.academicYear || '2027'
  const scope = props.classLabel
  const allKeys = studentStatusList.value.map(s => s.key)

  isProcessing.value = true
  shouldStop.value = false
  hasStarted.value = true
  isComplete.value = false
  stopNotice.value = ''
  currentStatusText.value = '학생별 분석 기록 확인 중...'

  try {
    const tsMap = await fetchStudentCounselTimestamps(yr, allKeys)
    let cycle = await loadStudentCounselCycle(yr, scope)
    let remaining = cycle ? remainingKeysOf(tsMap, cycle) : []
    // 지난 사이클이 중간에 멈춘 상태면 묻지 않고 이어서
    const resumedWithPriorDone = !!cycle && remaining.length > 0 && remaining.length < allKeys.length

    if (!cycle || remaining.length === 0) {
      cycle = { startedAtMs: Date.now(), mode: skipExisting.value ? 'missing' : 'all' }
      remaining = remainingKeysOf(tsMap, cycle)
      if (remaining.length === 0) {
        currentStatusText.value = '모든 학생이 이미 분석되어 있습니다. 전체를 새로 만들려면 [이미 분석된 학생은 건너뛰기] 체크를 해제하세요.'
        isComplete.value = true
        return
      }
      await saveStudentCounselCycle(yr, scope, cycle)
    } else {
      const first = studentStatusList.value.find(s => s.key === remaining[0])
      currentStatusText.value = `지난번 멈춘 ${first?.name || ''} 학생부터 이어서 진행합니다 (${remaining.length}명 남음)...`
    }

    let result = await runCycle(apiKey, yr, cycle, remaining)

    if (result.completed) {
      await saveStudentCounselCycle(yr, scope, null)
      if (resumedWithPriorDone) {
        const again = await dialog.confirm({
          title: '✨ 1사이클 완성',
          message: `지난번 멈춘 지점부터 이어서 진행해 ${props.classLabel} ${allKeys.length}명의 AI 상담 리포트가 모두 채워졌습니다.\n\n호출 한도가 남아 있다면 1번 학생부터 다시 진행해 전원을 최신 내용으로 새로 만들까요?\n(중간에 한도가 다 되면 거기서 멈추고, 다음에 누를 때 그 학생부터 이어집니다. 기존 리포트는 새로 만들어질 때까지 그대로 유지됩니다.)`,
          confirmText: '1번 학생부터 다시',
          cancelText: '여기서 마치기'
        })
        if (again) {
          cycle = { startedAtMs: Date.now(), mode: 'all' }
          await saveStudentCounselCycle(yr, scope, cycle)
          result = await runCycle(apiKey, yr, cycle, allKeys)
          if (result.completed) await saveStudentCounselCycle(yr, scope, null)
        }
      }
    }

    if (result.completed) {
      isComplete.value = true
      currentStatusText.value = `전체 ${stats.total}명 사이클 완료 (이번 생성 ${stats.success}명, 이전 완료·건너뜀 ${stats.skipped}명)`
      emit('batch-complete', {
        successCount: stats.success,
        skippedCount: stats.skipped,
        failCount: stats.failed
      })
    } else {
      currentStatusText.value = '중단됨 — 다음에 이어서 진행할 수 있습니다.'
    }
  } catch (err) {
    console.error('[BatchAI] 일괄 분석 오류:', err)
    stopNotice.value = err?.message || '일괄 분석 중 오류가 발생했습니다.'
  } finally {
    isProcessing.value = false
    await refreshPendingCycleInfo()
  }
}
</script>

