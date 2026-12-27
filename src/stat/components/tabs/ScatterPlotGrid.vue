<template>
  <div class="select-none" :class="[ui.wrapper, { 'is-print-mode': isPrintMode }]">
    <!-- Top Grade Axis (정수 눈금 + 각 등급 비율 병기: 1(4%) ~ 9(4%) / 1(10%) ~ 5(10%)) -->
    <div class="flex items-end" :class="ui.gridHeaderRow">
      <!-- Left corner (above university names) -->
      <div class="shrink-0" :class="ui.univColHeader"></div>

      <!-- Right axis area (aligned with inner 10px padded plot track) -->
      <div class="flex-1" :class="ui.plotHeaderArea">
        <div class="relative w-full h-full">
          <div
            v-for="(band, bIdx) in activeGradeBands"
            :key="`tick-${targetGradeSystem}-${zoomTopTier}-${band.grade}`"
            :class="ui.axisNumLabel(bIdx === 0, bIdx === activeGradeBands.length - 1)"
            :style="{ left: `${band.tickPct}%` }"
          >
            <span>{{ band.label }}</span><span v-if="band.ratioText" :class="ui.axisTickRatio">({{ band.ratioText }})</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Main Chart Grid Box -->
    <div class="flex" :class="ui.chartOuterBox">
      <!-- Left Column: 20 University Names -->
      <div class="shrink-0 flex flex-col" :class="ui.univNamesColumn">
        <div
          v-for="(univ, idx) in paddedUniversities"
          :key="idx"
          class="flex items-center justify-end"
          :class="ui.univRowLabel(idx < 19)"
        >
          <div 
            v-if="univ" 
            :class="[ui.univNameWrap, { 'cursor-pointer hover:bg-slate-100/90 rounded px-1 -mr-1 transition-colors': !isPrintMode }]"
            @mouseenter="handleUnivMouseEnter(univ, $event)"
            @mousemove="handleUnivMouseMove(univ, $event)"
            @mouseleave="handleUnivMouseLeave"
          >
            <span
              :class="ui.univBadge(isHighlighted(univ))"
            >
              {{ univ }}
            </span>
          </div>
        </div>
      </div>

      <!-- Right Column: 20 Chart Rows with Grid Lines & Markers -->
      <div class="flex-1 relative flex flex-col" :class="ui.chartCanvasColumn">
        <!-- Background Vertical Grid Lines (등급 눈금 실선 + .5 경계 점선, 좌우 10px 여백 트랙 기준) -->
        <div class="absolute pointer-events-none inset-0">
          <div
            v-for="pct in activeGradeDividers"
            :key="`vline-${targetGradeSystem}-${pct}`"
            :class="ui.vLine"
            :style="{ left: `${pct}%` }"
          ></div>
          <div
            v-for="mid in activeGradeMidpoints"
            :key="`half-${targetGradeSystem}-${mid}`"
            :class="ui.vLineHalf"
            :style="{ left: `${mid}%` }"
          ></div>
        </div>

        <!-- 20 University Data Rows -->
        <div
          v-for="(univ, idx) in paddedUniversities"
          :key="idx"
          class="relative flex items-center"
          :class="ui.univPlotRow(idx < 19)"
        >
          <div class="relative w-full h-full">
            <!-- Plot Points for this University -->
            <template v-if="univ && rowPointsMap[univ]">
              <div
                v-for="pt in rowPointsMap[univ]"
                :key="pt.id"
                :class="[
                  ui.markerItem,
                  isPassLikeMarker(pt.markerType) ? 'z-3' : (pt.markerType === 'stage1' ? 'z-2' : 'z-1'),
                  !isPrintMode ? 'cursor-pointer hover:z-40' : ''
                ]"
                :style="{
                  left: `calc(${pt.leftPct}% + ${pt.pixelOffset}px)`,
                  zIndex: pt.zIndex
                }"
                @mouseenter="handleMouseEnter(pt, $event)"
                @mouseleave="handleMouseLeave"
              >
                <!-- 예비 번호를 받은 뒤: 최종합격 ● / 불합격 ✕ — 보라(바로 지원) · 남색(1차 합격 후) -->
                <span
                  v-if="pt.markerType === 'wait_pass' || pt.markerType === 'wait_s1_pass'"
                  :class="ui.waitDot(pt.markerType === 'wait_s1_pass')"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >●</span>
                <span
                  v-else-if="pt.markerType === 'wait_fail' || pt.markerType === 'wait_s1_fail'"
                  :class="ui.cross(pt.markerType === 'wait_s1_fail' ? 'waitS1' : 'waitP')"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >✕</span>
                <!-- Final Pass: Blue Dot ● (Direct) / Emerald Green Dot ● (After Stage 1 Pass) -->
                <span
                  v-else-if="pt.markerType === 'pass' || pt.markerType === 'pass_stage1'"
                  :class="ui.dot(pt.markerType === 'pass_stage1')"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >●</span>
                <!-- 최종 결과 미확인: 1차 합격 후 초록 ▲ / 예비 번호만 받은 경우 보라 ▲ -->
                <span
                  v-else-if="pt.markerType === 'wait_pending'"
                  :class="ui.waitTriangle"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >▲</span>
                <span
                  v-else-if="pt.markerType === 'stage1'"
                  :class="ui.triangle"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >▲</span>
                <!-- Fail: Red/Coral Cross ✕ -->
                <span
                  v-else
                  :class="ui.cross()"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >✕</span>
              </div>
            </template>
          </div>
          <!-- 확대 시 축 범위 밖 건수 안내 -->
          <span
            v-if="zoomTopTier && univ && rowOverflowMap[univ]"
            :class="ui.overflowHintBadge"
          >
            {{ zoomOverflowLabel }} +{{ rowOverflowMap[univ] }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { maskName } from '../../composables/useStatData'
import {
  getScatterAxisConfig,
  resolveScatterPointPosition,
  getMultiYearMarkerColor
} from '../../utils/gradeSystemConverter'

// ── 화면 모양 (Tailwind) ──
//  · print: = 인쇄할 때, in-[.is-print-mode]: = 인쇄 미리보기 모드(isPrintMode) 안
const ROW_H = 'h-6.75 box-border in-[.is-print-mode]:h-[8mm]! print:h-[8mm]!'
const ROW_LINE = 'border-b border-slate-200 print:border-slate-300!'
const SYMBOL = 'leading-none text-shadow-[0_0_1px_rgba(255,255,255,0.9)] print:[print-color-adjust:exact]'
const ui = {
  wrapper: 'w-full font-chart',
  gridHeaderRow: 'h-6 mb-0.5',
  univColHeader: 'w-43.75',
  plotHeaderArea: 'h-full overflow-visible box-border',
  // 마지막 눈금은 오른쪽 끝, 첫 눈금은 왼쪽 끝에 맞춤 (하나뿐이면 마지막 규칙)
  axisNumLabel: (first, last) => `absolute bottom-0.5 inline-flex items-baseline whitespace-nowrap text-11 font-extrabold text-slate-800 leading-none ${last ? '-translate-x-full' : first ? 'translate-x-0' : '-translate-x-1/2'}`,
  axisTickRatio: 'text-9 font-semibold text-slate-500 ml-px',
  chartOuterBox: 'border border-slate-300 bg-white print:border-slate-400!',
  univNamesColumn: 'w-43.75 border-r border-slate-300 bg-white print:border-slate-400!',
  univRowLabel: (line) => `pr-2 ${ROW_H}${line ? ` ${ROW_LINE}` : ''}`,
  univNameWrap: 'group flex justify-end max-w-full overflow-hidden text-ellipsis whitespace-nowrap',
  univBadge: (hl) => `text-10.5 leading-[1.2] whitespace-nowrap group-hover:underline group-hover:underline-offset-2 ${hl
    ? 'bg-rose-100 text-rose-800 font-bold py-[1.5px] px-1.25 rounded-sm tracking-[-0.2px] print:bg-rose-100! print:[print-color-adjust:exact]'
    : 'text-slate-700 font-medium'}`,
  chartCanvasColumn: 'bg-white overflow-hidden',
  univPlotRow: (line) => `relative ${ROW_H}${line ? ` ${ROW_LINE}` : ''}`,
  overflowHintBadge: 'absolute right-1 top-1/2 -translate-y-1/2 z-2 pointer-events-none text-9 font-semibold leading-[1.1] py-px px-1 rounded-sm bg-slate-100/88 text-slate-500 border border-slate-200 whitespace-nowrap',
  // 세로 눈금선: 정수 등급 실선, .5 경계 점선
  vLine: 'absolute top-0 bottom-0 w-px bg-slate-200 translate-x-[-0.5px] print:bg-slate-300!',
  vLineHalf: 'absolute top-0 bottom-0 w-px border-l border-dotted border-slate-100 translate-x-[-0.5px] print:border-slate-200!',
  markerItem: 'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center transition-transform duration-100 select-none',
  // 표시: ● 최초합격(파랑, 1차 합격 후 초록) / ● 예비 후 합격(보라, 1차 합격 후 남색) / ▲ 결과 미확인(1차 합격 초록, 예비 보라) / ✕ 불합격
  dot: (stage1) => `text-13 ${SYMBOL} ${stage1 ? 'text-emerald-600 print:text-emerald-700' : 'text-blue-600 print:text-blue-700'}`,
  waitDot: (s1) => `text-13 ${SYMBOL} ${s1 ? 'text-indigo-900' : 'text-violet-600 print:text-violet-700'}`,
  triangle: `text-11 ${SYMBOL} text-emerald-600 print:text-emerald-700`,
  waitTriangle: `text-11 ${SYMBOL} text-violet-600 print:text-violet-700`,
  cross: (kind) => `text-11 font-extrabold ${SYMBOL} ${
    kind === 'stage1' ? 'text-emerald-600' : kind === 'waitS1' ? 'text-indigo-900' : kind === 'waitP' ? 'text-violet-600 print:text-violet-700' : 'text-rose-600 print:text-rose-700'}`,
}

// 합격 계열 표시(●)인지
const isPassLikeMarker = (t) => t === 'pass' || t === 'pass_stage1' || t === 'wait_pass' || t === 'wait_s1_pass'

const given = defineProps({
  universities: {
    type: Array,
    default: () => []
  },
  applications: {
    type: Array,
    default: () => []
  },
  isPrintMode: {
    type: Boolean,
    default: false
  },
  isPrivacyMasked: {
    type: Boolean,
    default: false
  },
  showStage1Pass: {
    type: Boolean,
    default: false
  },
  targetGradeSystem: {
    type: String,
    default: '9'
  },
  baseAcademicYear: {
    type: String,
    default: '2027'
  },
  isMultiYearCumulative: {
    type: Boolean,
    default: false
  },
  // false·''(전체) | true·'top'(상위권) | 'low'(하위권)
  //  String 을 Boolean 앞에 둔다: 반대면 Vue 가 '' 를 true 로 바꿔 상위권 확대가 됨
  zoomTopTier: {
    type: [String, Boolean],
    default: false
  }
})

const emit = defineEmits(['point-hover', 'univ-hover'])

const axisConfig = computed(() => getScatterAxisConfig(given.targetGradeSystem, given.zoomTopTier))
const activeGradeBands = computed(() => axisConfig.value.bands)
const activeGradeDividers = computed(() => axisConfig.value.dividers)
const activeGradeMidpoints = computed(() => axisConfig.value.midpoints)
const zoomLimitPct = computed(() => axisConfig.value.limitPct)
const zoomFromPct = computed(() => axisConfig.value.fromPct || 0)
const zoomOverflowLabel = computed(() => axisConfig.value.overflowLabel)

// Always pad universities to exactly 20 rows to keep identical page proportions
const paddedUniversities = computed(() => {
  const list = [...given.universities]
  while (list.length < 20) {
    list.push(null)
  }
  return list
})

// Highlight target universities (as identified in the official PDF)
const HIGHLIGHT_SET = new Set([
  '가천대학교(성남)',
  '강남대학교(용인)',
  '건국대학교(서울)',
  '경기대학교(수원)',
  '경희대학교(국제)',
  '경희대학교(서울)',
  '고려대학교(서울)',
  '국립공주대학교(공주)',
  '국립한국교통대학교(의왕)',
  '단국대학교(죽전)',
  '동국대학교(서울)',
  '명지대학교(용인)',
  '백석대학교(천안)',
  '서강대학교(서울)',
  '서울대학교(서울)',
  '서울시립대학교(서울)',
  '성균관대학교(서울)',
  '성균관대학교(수원)',
  '세종대학교(서울)',
  '수원대학교(수원)',
  '숙명여자대학교(서울)',
  '숭실대학교(서울)',
  '아주대학교(수원)',
  '연세대학교(서울)',
  '용인대학교(용인)',
  '이화여자대학교(서울)',
  '전남대학교(광주)',
  '전주교육대학교(전주)',
  '중앙대학교(서울)',
  '청주교육대학교(청주)',
  '춘천교육대학교(춘천)',
  '한경국립대학교(안성)',
  '한국공학대학교(시흥)',
  '한국에너지공과대학교',
  '한국외국어대학교(용인) - 글로벌캠퍼스',
  '한국외국어대학교(용인)',
  '한양대학교(ERICA)',
  '한양대학교(서울)',
  '홍익대학교(서울)',
  '홍익대학교(세종)'
])

function isHighlighted(univName) {
  if (!univName) return false
  if (HIGHLIGHT_SET.has(univName)) return true
  // Fuzzy match for minor naming differences
  for (const target of HIGHLIGHT_SET) {
    if (univName.startsWith(target) || target.startsWith(univName)) {
      return true
    }
  }
  return false
}

// Compute points (and zoom-excluded overflow counts) for each university
const scatterLayoutData = computed(() => {
  const map = {}
  const overflowMap = {}
  if (!given.applications || given.applications.length === 0) return { map, overflowMap }

  const activeUnivSet = new Set(given.universities.filter(Boolean))
  const limitPct = zoomLimitPct.value
  const fromPct = zoomFromPct.value

  for (const app of given.applications) {
    const uName = (app.univName || '').trim()
    if (!activeUnivSet.has(uName)) continue

    // 합불이 입력되지 않은 지원은 합격/불합격 점으로 찍지 않음 (미입력을 불합격으로 보이지 않게)
    if (app.hasResult === false) continue
    const rawGrade = app.allSubjectGrade || app.score9Grade || app.mainSubjectGrade
    if (rawGrade == null || isNaN(rawGrade)) continue
    const appYear = String(app.academicYear || given.baseAcademicYear || '2027')
    const pos = resolveScatterPointPosition(rawGrade, appYear, given.targetGradeSystem)
    if (!pos) continue

    if (given.zoomTopTier && (pos.leftPct > limitPct + 0.0001 || pos.leftPct < fromPct - 0.0001)) {
      overflowMap[uName] = (overflowMap[uName] || 0) + 1
      continue
    }

    const scaledLeftPct = given.zoomTopTier
      ? Number((((pos.leftPct - fromPct) / (limitPct - fromPct)) * 100).toFixed(4))
      : pos.leftPct

    // Determine Stage 1 Pass & Final Pass / Fail
    const s1 = String(app.stage1 || '').trim()
    const isStage1Passed = (s1.includes('합격') || s1.includes('통과')) && !s1.includes('불합')

    const finalRes = String(app.finalStage || '').trim()
    const isFinalPass = (finalRes.includes('합격') || finalRes.includes('충원') || finalRes.includes('최초') || app.registerStatus === 'Y') && !finalRes.includes('불합')

    // 예비 번호(후보 번호)를 받은 지원: 값이 있고 '후보순위없음'이 아니면 예비 번호가 있는 것
    const waitRank = String(app.candidateRank || '').trim()
    const hasWaitNumber = waitRank !== '' && !waitRank.includes('없음')
    const isFinalFail = finalRes.includes('불합')

    let markerType = 'fail'
    let isPass = false
    let isStage1Pass = false
    let resultText = ''
    let resultBadge = ''

    if (hasWaitNumber && (isFinalPass || isFinalFail)) {
      markerType = isFinalPass
        ? (isStage1Passed ? 'wait_s1_pass' : 'wait_pass')
        : (isStage1Passed ? 'wait_s1_fail' : 'wait_fail')
      isPass = isFinalPass
      isStage1Pass = isStage1Passed
      resultText = finalRes || (isFinalPass ? '최종합격' : '불합격')
      resultBadge = (isStage1Passed ? '1차합격·' : '') + (isFinalPass ? '예비 후 최종합격' : '예비 후 불합격')
    } else if (isFinalPass) {
      markerType = isStage1Passed ? 'pass_stage1' : 'pass'
      isPass = true
      resultText = app.registerStatus === 'Y' ? '최종합격(등록)' : (finalRes || '최종합격')
      resultBadge = isStage1Passed ? '1차후 최종합격' : '최초합격'
    } else if (isStage1Passed && !isFinalFail) {
      // 1차 합격 후 최종 결과 미확인 (예비 번호를 받은 경우 포함): 초록 ▲ (표시를 끄면 찍지 않음)
      if (!given.showStage1Pass) continue
      isStage1Pass = true
      markerType = 'stage1'
      resultText = finalRes
        ? `1차합격 후 ${finalRes}`
        : (hasWaitNumber ? `1차합격 · 예비 ${waitRank} (최종결과 미확인)` : '1차합격 (최종결과 미확인)')
      resultBadge = '1차합격 · 최종 미확인'
    } else if (hasWaitNumber && !isStage1Passed && !isFinalFail) {
      // 예비 번호만 받고 최종 결과 미확인: 보라 ▲ (표시를 끄면 찍지 않음)
      if (!given.showStage1Pass) continue
      markerType = 'wait_pending'
      resultText = `예비 ${waitRank} (최종결과 미확인)`
      resultBadge = '예비 · 최종 미확인'
    } else if (isStage1Passed) {
      // 1차 합격 후 최종 불합격: 최종 결과대로 불합격 ✕
      isStage1Pass = true
      markerType = 'fail'
      resultText = `1차합격 후 ${finalRes}`
      resultBadge = '1차합격 후 불합격'
    } else {
      markerType = 'fail'
      resultText = finalRes || s1 || '불합격'
      resultBadge = '불합격'
    }

    if (!map[uName]) map[uName] = []

    const customColor = given.isMultiYearCumulative
      ? getMultiYearMarkerColor(markerType, given.baseAcademicYear, appYear)
      : null
    const yearDiff = Math.max(0, Math.min(4, Number(given.baseAcademicYear) - Number(appYear)))
    const basePriority = isPassLikeMarker(markerType) ? 30 : ((markerType === 'stage1' || markerType === 'wait_pending' || markerType === 'wait_fail' || markerType === 'wait_s1_fail') ? 20 : 10)
    const zIndex = basePriority + (4 - yearDiff)

    map[uName].push({
      id: `${appYear}_${app.id || ''}_${uName}_${pos.rawGrade}_${map[uName].length}`,
      univName: uName,
      academicYear: appYear,
      grade: pos.displayGrade,
      rawGrade: pos.rawGrade,
      sourceSystem: pos.sourceSystem,
      targetSystem: pos.targetSystem,
      wasConverted: pos.wasConverted,
      percentile: pos.percentile,
      leftPct: scaledLeftPct,
      customColor,
      zIndex,
      isPass,
      isStage1Pass,
      markerType,
      resultText,
      resultBadge,
      stage1: s1,
      finalStage: finalRes,
      dept: app.dept,
      admissionMajorType: app.admissionMajorType,
      admissionDetailType: app.admissionDetailType,
      studentName: app.name,
      classNum: app.classNum,
      studentNum: app.studentNum,
      registerStatus: app.registerStatus,
      candidateRank: app.candidateRank,
      pixelOffset: 0
    })
  }

  // Calculate micro-offset for identical / very close points on the same university row
  for (const uName of Object.keys(map)) {
    const list = map[uName]
    // Sort primarily by axis position, secondarily by marker precedence (pass/pass_stage1 -> stage1 -> fail), then newer year first
    const markerOrder = { pass: 1, pass_stage1: 2, wait_pass: 2, wait_s1_pass: 2, stage1: 3, wait_pending: 3, wait_fail: 3, wait_s1_fail: 3, fail: 4 }
    list.sort((a, b) =>
      a.leftPct - b.leftPct ||
      ((markerOrder[a.markerType] || 3) - (markerOrder[b.markerType] || 3)) ||
      (Number(b.academicYear) - Number(a.academicYear))
    )

    // Cluster points within 0.25% horizontal diff (equivalent to ~0.02 grade on 9-grade axis)
    const clusters = []
    let currentCluster = []

    for (let i = 0; i < list.length; i++) {
      const pt = list[i]
      if (currentCluster.length === 0) {
        currentCluster.push(pt)
      } else {
        const prev = currentCluster[currentCluster.length - 1]
        if (Math.abs(pt.leftPct - prev.leftPct) <= 0.25) {
          currentCluster.push(pt)
        } else {
          clusters.push(currentCluster)
          currentCluster = [pt]
        }
      }
    }
    if (currentCluster.length > 0) clusters.push(currentCluster)

    // Apply symmetrical offsets: [0], [-3, 3], [-5, 0, 5], etc.
    for (const cluster of clusters) {
      if (cluster.length === 1) {
        cluster[0].pixelOffset = 0
      } else {
        const n = cluster.length
        const step = 4 // 4px spacing between identical grade markers
        const start = -((n - 1) * step) / 2
        for (let j = 0; j < n; j++) {
          cluster[j].pixelOffset = start + j * step
        }
      }
    }
  }

  return { map, overflowMap }
})

const rowPointsMap = computed(() => scatterLayoutData.value.map)
const rowOverflowMap = computed(() => scatterLayoutData.value.overflowMap)

function handleMouseEnter(pt, event) {
  if (given.isPrintMode) return
  emit('point-hover', {
    ...pt,
    studentName: maskName(pt.studentName),
    clientX: event.clientX,
    clientY: event.clientY
  })
}

function handleMouseLeave() {
  if (given.isPrintMode) return
  emit('point-hover', null)
}

function handleUnivMouseEnter(univ, event) {
  if (given.isPrintMode || !univ) return
  emit('univ-hover', {
    univName: univ,
    clientX: event.clientX,
    clientY: event.clientY
  })
}

function handleUnivMouseMove(univ, event) {
  if (given.isPrintMode || !univ) return
  emit('univ-hover', {
    univName: univ,
    clientX: event.clientX,
    clientY: event.clientY
  })
}

function handleUnivMouseLeave() {
  if (given.isPrintMode) return
  emit('univ-hover', null)
}
</script>

