<template>
  <div class="scatter-grid-wrapper select-none" :class="{ 'is-print-mode': isPrintMode }">
    <!-- Top Grade Axis (정수 눈금 + 각 등급 비율 병기: 1(4%) ~ 9(4%) / 1(10%) ~ 5(10%)) -->
    <div class="grid-header-row flex items-end">
      <!-- Left corner (above university names) -->
      <div class="univ-col-header shrink-0"></div>

      <!-- Right axis area (aligned with inner 10px padded plot track) -->
      <div class="plot-header-area flex-1">
        <div class="relative w-full h-full">
          <div
            v-for="(band, bIdx) in activeGradeBands"
            :key="`tick-${targetGradeSystem}-${zoomTopTier}-${band.grade}`"
            class="axis-num-label"
            :class="{
              'axis-num-first': bIdx === 0,
              'axis-num-last': bIdx === activeGradeBands.length - 1
            }"
            :style="{ left: `${band.tickPct}%` }"
          >
            <span>{{ band.label }}</span><span v-if="band.ratioText" class="axis-tick-ratio">({{ band.ratioText }})</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Main Chart Grid Box -->
    <div class="chart-outer-box flex">
      <!-- Left Column: 20 University Names -->
      <div class="univ-names-column shrink-0 flex flex-col">
        <div
          v-for="(univ, idx) in paddedUniversities"
          :key="idx"
          class="univ-row-label flex items-center justify-end"
          :class="{ 'has-border-bottom': idx < 19 }"
        >
          <div 
            v-if="univ" 
            class="univ-name-wrap"
            :class="{ 'cursor-pointer hover:bg-slate-100/90 rounded px-1 -mr-1 transition-colors': !isPrintMode }"
            @mouseenter="handleUnivMouseEnter(univ, $event)"
            @mousemove="handleUnivMouseMove(univ, $event)"
            @mouseleave="handleUnivMouseLeave"
          >
            <span
              :class="[
                'univ-badge-text',
                isHighlighted(univ) ? 'highlighted-univ' : 'normal-univ'
              ]"
            >
              {{ univ }}
            </span>
          </div>
        </div>
      </div>

      <!-- Right Column: 20 Chart Rows with Grid Lines & Markers -->
      <div class="chart-canvas-column flex-1 relative flex flex-col">
        <!-- Background Vertical Grid Lines (등급 눈금 실선 + .5 경계 점선, 좌우 10px 여백 트랙 기준) -->
        <div class="grid-lines-overlay absolute pointer-events-none">
          <div
            v-for="pct in activeGradeDividers"
            :key="`vline-${targetGradeSystem}-${pct}`"
            class="v-line"
            :style="{ left: `${pct}%` }"
          ></div>
          <div
            v-for="mid in activeGradeMidpoints"
            :key="`half-${targetGradeSystem}-${mid}`"
            class="v-line-half"
            :style="{ left: `${mid}%` }"
          ></div>
        </div>

        <!-- 20 University Data Rows -->
        <div
          v-for="(univ, idx) in paddedUniversities"
          :key="idx"
          class="univ-plot-row relative flex items-center"
          :class="{ 'has-border-bottom': idx < 19 }"
        >
          <div class="relative w-full h-full">
            <!-- Plot Points for this University -->
            <template v-if="univ && rowPointsMap[univ]">
              <div
                v-for="pt in rowPointsMap[univ]"
                :key="pt.id"
                class="marker-item"
                :class="[
                  isPassLikeMarker(pt.markerType) ? 'pass-marker' : (pt.markerType === 'stage1' ? 'stage1-marker' : 'fail-marker'),
                  !isPrintMode ? 'cursor-pointer hover:z-40' : ''
                ]"
                :style="{
                  left: `calc(${pt.leftPct}% + ${pt.pixelOffset}px)`,
                  zIndex: pt.zIndex
                }"
                @mouseenter="handleMouseEnter(pt, $event)"
                @mouseleave="handleMouseLeave"
              >
                <!-- 예비 번호를 받은 뒤: 최종합격 ○ / 불합격 ✕ — 보라(바로 지원) · 남색(1차 합격 후) -->
                <span
                  v-if="pt.markerType === 'wait_pass' || pt.markerType === 'wait_s1_pass'"
                  class="wait-ring"
                  :class="pt.markerType === 'wait_s1_pass' ? 'wait-ring-s1' : 'wait-ring-p'"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >○</span>
                <span
                  v-else-if="pt.markerType === 'wait_fail' || pt.markerType === 'wait_s1_fail'"
                  class="cross-symbol"
                  :class="pt.markerType === 'wait_s1_fail' ? 'wait-cross-s1' : 'wait-cross-p'"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >✕</span>
                <!-- Final Pass: Blue Dot ● (Direct) / Emerald Green Dot ● (After Stage 1 Pass) -->
                <span
                  v-else-if="pt.markerType === 'pass' || pt.markerType === 'pass_stage1'"
                  class="dot-symbol"
                  :class="pt.markerType === 'pass_stage1' ? 'pass-stage1-dot' : 'pass-dot'"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >●</span>
                <!-- 1차 합격 후 최종 불합격: 초록 ✕ / 1차 합격 후 최종 결과 미기재: 초록 ▲ -->
                <span
                  v-else-if="pt.markerType === 'stage1' && pt.stage1FinalFail"
                  class="cross-symbol stage1-cross"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >✕</span>
                <span
                  v-else-if="pt.markerType === 'stage1'"
                  class="triangle-symbol stage1-triangle"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >▲</span>
                <!-- Fail: Red/Coral Cross ✕ -->
                <span
                  v-else
                  class="cross-symbol"
                  :style="pt.customColor ? { color: pt.customColor } : undefined"
                >✕</span>
              </div>
            </template>
          </div>
          <!-- 상위권 확대 시 축 범위 밖 초과 건수 안내 -->
          <span
            v-if="zoomTopTier && univ && rowOverflowMap[univ]"
            class="overflow-hint-badge"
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

// 합격 계열 표시(●·○)인지
const isPassLikeMarker = (t) => t === 'pass' || t === 'pass_stage1' || t === 'wait_pass' || t === 'wait_s1_pass'

const props = defineProps({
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
  zoomTopTier: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['point-hover', 'univ-hover'])

const axisConfig = computed(() => getScatterAxisConfig(props.targetGradeSystem, props.zoomTopTier))
const activeGradeBands = computed(() => axisConfig.value.bands)
const activeGradeDividers = computed(() => axisConfig.value.dividers)
const activeGradeMidpoints = computed(() => axisConfig.value.midpoints)
const zoomLimitPct = computed(() => axisConfig.value.limitPct)
const zoomOverflowLabel = computed(() => axisConfig.value.overflowLabel)

// Always pad universities to exactly 20 rows to keep identical page proportions
const paddedUniversities = computed(() => {
  const list = [...props.universities]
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
  if (!props.applications || props.applications.length === 0) return { map, overflowMap }

  const activeUnivSet = new Set(props.universities.filter(Boolean))
  const limitPct = zoomLimitPct.value

  for (const app of props.applications) {
    const uName = (app.univName || '').trim()
    if (!activeUnivSet.has(uName)) continue

    // 합불이 입력되지 않은 지원은 합격/불합격 점으로 찍지 않음 (미입력을 불합격으로 보이지 않게)
    if (app.hasResult === false) continue
    const rawGrade = app.allSubjectGrade || app.score9Grade || app.mainSubjectGrade
    if (rawGrade == null || isNaN(rawGrade)) continue
    const appYear = String(app.academicYear || props.baseAcademicYear || '2027')
    const pos = resolveScatterPointPosition(rawGrade, appYear, props.targetGradeSystem)
    if (!pos) continue

    if (props.zoomTopTier && pos.leftPct > limitPct + 0.0001) {
      overflowMap[uName] = (overflowMap[uName] || 0) + 1
      continue
    }

    const scaledLeftPct = props.zoomTopTier
      ? Number(((pos.leftPct / limitPct) * 100).toFixed(4))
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
      resultBadge = isStage1Passed ? '1차후 최종합격' : '최종합격'
    } else if (isStage1Passed) {
      isStage1Pass = true
      markerType = props.showStage1Pass ? 'stage1' : 'fail'
      resultText = finalRes ? `1차합격 후 ${finalRes}` : '1차합격 (최종결과 미기재)'
      resultBadge = finalRes.includes('불합') ? '1차합격 후 불합격' : '1차합격'
    } else {
      markerType = 'fail'
      resultText = finalRes || s1 || '불합격'
      resultBadge = '불합격'
    }

    if (!map[uName]) map[uName] = []

    const customColor = props.isMultiYearCumulative
      ? getMultiYearMarkerColor(markerType, props.baseAcademicYear, appYear)
      : null
    const yearDiff = Math.max(0, Math.min(4, Number(props.baseAcademicYear) - Number(appYear)))
    const basePriority = isPassLikeMarker(markerType) ? 30 : ((markerType === 'stage1' || markerType === 'wait_fail' || markerType === 'wait_s1_fail') ? 20 : 10)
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
      stage1FinalFail: isStage1Pass && finalRes.includes('불합'),   // 1차 합격 후 최종 불합격 → 초록 ✕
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
    const markerOrder = { pass: 1, pass_stage1: 2, wait_pass: 2, wait_s1_pass: 2, stage1: 3, wait_fail: 3, wait_s1_fail: 3, fail: 4 }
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
  if (props.isPrintMode) return
  emit('point-hover', {
    ...pt,
    studentName: maskName(pt.studentName),
    clientX: event.clientX,
    clientY: event.clientY
  })
}

function handleMouseLeave() {
  if (props.isPrintMode) return
  emit('point-hover', null)
}

function handleUnivMouseEnter(univ, event) {
  if (props.isPrintMode || !univ) return
  emit('univ-hover', {
    univName: univ,
    clientX: event.clientX,
    clientY: event.clientY
  })
}

function handleUnivMouseMove(univ, event) {
  if (props.isPrintMode || !univ) return
  emit('univ-hover', {
    univName: univ,
    clientX: event.clientX,
    clientY: event.clientY
  })
}

function handleUnivMouseLeave() {
  if (props.isPrintMode) return
  emit('univ-hover', null)
}
</script>

<style scoped>
.scatter-grid-wrapper {
  width: 100%;
  font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Pretendard", sans-serif;
}

/* Header Row with Tick Numbers + Grade Ratio */
.grid-header-row {
  height: 24px;
  margin-bottom: 2px;
}

.univ-col-header {
  width: 175px;
}

.plot-header-area {
  height: 100%;
  overflow: visible;
  box-sizing: border-box;
}

.axis-num-label {
  position: absolute;
  bottom: 2px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: baseline;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 800;
  color: #1e293b;
  line-height: 1;
}

.axis-tick-ratio {
  font-size: 9px;
  font-weight: 600;
  color: #64748b;
  margin-left: 1px;
}

.axis-num-label.axis-num-first {
  transform: translateX(0%);
}

.axis-num-label.axis-num-last {
  transform: translateX(-100%);
}

/* Outer Chart Box */
.chart-outer-box {
  border: 1px solid #cbd5e1;
  background-color: #ffffff;
}

/* University Names Column */
.univ-names-column {
  width: 175px;
  border-right: 1px solid #cbd5e1;
  background-color: #ffffff;
}

.univ-row-label {
  height: 27px;
  padding-right: 8px;
  box-sizing: border-box;
}

.has-border-bottom {
  border-bottom: 1px solid #e2e8f0;
}

.univ-name-wrap {
  display: flex;
  justify-content: flex-end;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.univ-name-wrap:hover .univ-badge-text {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.univ-badge-text {
  font-size: 10.5px;
  line-height: 1.2;
  white-space: nowrap;
}

.normal-univ {
  color: #334155;
  font-weight: 500;
}

.highlighted-univ {
  background-color: #ffe4e6;
  color: #9f1239;
  font-weight: 700;
  padding: 1.5px 5px;
  border-radius: 4px;
  letter-spacing: -0.2px;
}

/* Canvas Area */
.chart-canvas-column {
  background-color: #ffffff;
  overflow: hidden;
}

.grid-lines-overlay {
  inset: 0;
}

.univ-plot-row {
  height: 27px;
  position: relative;
  box-sizing: border-box;
}

.overflow-hint-badge {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2;
  pointer-events: none;
  font-size: 9px;
  font-weight: 600;
  line-height: 1.1;
  padding: 1px 4px;
  border-radius: 4px;
  background-color: rgba(241, 245, 249, 0.88);
  color: #64748b;
  border: 1px solid #e2e8f0;
  white-space: nowrap;
}

/* Vertical Grid Lines */
.v-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background-color: #e2e8f0;
  transform: translateX(-0.5px);
}

.v-line-half {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  border-left: 1px dotted #f1f5f9;
  transform: translateX(-0.5px);
}

/* Plot Markers */
.marker-item {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.1s ease;
  user-select: none;
}

.pass-marker {
  z-index: 3;
}

.stage1-marker {
  z-index: 2;
}

.fail-marker {
  z-index: 1;
}

/* Dots: Blue Filled Circle ● */
.dot-symbol {
  font-size: 13px;
  line-height: 1;
  text-shadow: 0 0 1px rgba(255, 255, 255, 0.9);
}

.pass-dot {
  color: #2563eb;
}

/* 예비 번호 후 최종합격 ○: 보라(바로 지원) / 남색(1차 합격 후) */
.wait-ring {
  font-size: 14px;
  font-weight: 900;
  line-height: 1;
  text-shadow: 0 0 1px rgba(255, 255, 255, 0.9);
}
.wait-ring-p { color: #7c3aed; }
.wait-ring-s1 { color: #312e81; }
/* 예비 번호 후 불합격 ✕ */
.cross-symbol.wait-cross-p { color: #7c3aed; }
.cross-symbol.wait-cross-s1 { color: #312e81; }

.pass-stage1-dot {
  color: #059669;
}

/* Stage 1 Triangle: Emerald Green Filled Triangle ▲ */
.triangle-symbol {
  font-size: 11px;
  line-height: 1;
  text-shadow: 0 0 1px rgba(255, 255, 255, 0.9);
}

.stage1-triangle {
  color: #059669;
}

/* 1차 합격 후 최종 불합격: 초록 ✕ */
.cross-symbol.stage1-cross {
  color: #059669;
}

/* Fail Cross: Red ✕ */
.cross-symbol {
  font-size: 11px;
  font-weight: 800;
  color: #e11d48;
  line-height: 1;
  text-shadow: 0 0 1px rgba(255, 255, 255, 0.9);
}

/* Print Exact Rendering */
.is-print-mode .univ-row-label,
.is-print-mode .univ-plot-row {
  height: 8.0mm !important;
}

@media print {
  .univ-row-label,
  .univ-plot-row {
    height: 8.0mm !important;
  }
  .chart-outer-box {
    border: 1px solid #94a3b8 !important;
  }
  .univ-names-column {
    border-right: 1px solid #94a3b8 !important;
  }
  .has-border-bottom {
    border-bottom: 1px solid #cbd5e1 !important;
  }
  .v-line {
    background-color: #cbd5e1 !important;
  }
  .v-line-half {
    border-left: 1px dotted #e2e8f0 !important;
  }
  .highlighted-univ {
    background-color: #ffe4e6 !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .wait-ring-p, .cross-symbol.wait-cross-p {
    color: #6d28d9;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .wait-ring-s1, .cross-symbol.wait-cross-s1 {
    color: #312e81;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .pass-dot {
    color: #1d4ed8;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .pass-stage1-dot {
    color: #047857;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .stage1-triangle {
    color: #047857;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .cross-symbol {
    color: #be123c;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
}
</style>
