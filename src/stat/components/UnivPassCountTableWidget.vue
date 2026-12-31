<template>
  <div class="univ-pass-count-widget relative bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/90 shadow-xs transition-all duration-300 print:p-0 print:border-none print:shadow-none print:m-0">
    <!-- 전형 골라 보기 버튼을 누른 뒤 표가 다시 그려질 때까지 로딩 원반 -->
    <div
      v-if="isFiltering"
      class="absolute inset-0 z-20 flex items-start justify-center pt-40 rounded-3xl bg-white/60 print:hidden"
      role="status"
      aria-live="polite"
    >
      <div class="flex flex-col items-center gap-2">
        <div class="w-10 h-10 rounded-full border-4 border-indigo-200 border-t-indigo-600 animate-spin"></div>
        <span class="text-xs font-bold text-indigo-700">합격 현황을 다시 집계하는 중…</span>
      </div>
    </div>
    <!-- 화면 전용 상단 헤더 & 인쇄 버튼 (인쇄 시 완전 숨김) -->
    <div class="pb-4 mb-4 border-b border-slate-100 print:hidden">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-11 font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200/80 mb-1">
            <span>🏛️</span>
            <span>주요 대학 합격 실적 현황</span>
            <span class="text-indigo-300">|</span>
            <span class="text-slate-500 font-semibold">{{ selectedAcademicYear }}대입 집계</span>
          </div>
          <h3 class="text-base sm:text-lg font-black text-slate-900 tracking-tight m-0">
            주요 대학 및 권역별 합격 건수 현황표
          </h3>
        </div>

        <!-- Quick Metrics & Print Button -->
        <div class="flex items-center gap-2 self-start sm:self-center shrink-0">
          <div class="flex flex-col items-end">
            <div class="bg-indigo-50/70 border border-indigo-200/80 px-3 py-1.5 rounded-xl text-right">
              <span class="text-10 text-slate-500 font-medium block">총 합격 건수 (중복포함)</span>
              <span class="text-xs sm:text-sm font-black text-indigo-700 font-mono">
                {{ totalPassedAppsCount }}건
                <span class="text-10 font-semibold text-slate-500">(실인원 {{ totalUniquePassedStudents }}명)</span>
              </span>
            </div>
            <span v-if="sheetSyncedAt" class="text-10 text-slate-400 font-mono mt-1 pr-0.5">
              ({{ sheetSyncedAt }} 현재)
            </span>
          </div>

          <button
            v-if="canPrint"
            type="button"
            @click="handlePrint"
            class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 hover:border-slate-300 transition-all cursor-pointer shadow-2xs"
            title="현황표 A4 인쇄 / PDF 저장"
          >
            <Printer class="w-3.5 h-3.5 text-slate-600" />
            <span>현황표 인쇄</span>
          </button>
        </div>
      </div>

      <!-- 전형 골라 보기: 아무것도 안 누르면 전체, 여러 개 누르면 그중 하나라도 해당 -->
      <div v-if="!simpleMode" class="mt-3 rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2.5">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-11 font-bold text-slate-500">전형 골라 보기</span>
          <button
            v-for="f in TRACK_FILTERS"
            :key="f.key"
            type="button"
            @click="toggleTrackFilter(f.key)"
            :aria-pressed="trackFilters.includes(f.key)"
            :title="f.title"
            :class="[
              'px-2.5 py-1 rounded-lg text-11 font-bold border transition-colors cursor-pointer',
              trackFilters.includes(f.key) ? f.onClass : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
            ]"
          >
            {{ trackFilters.includes(f.key) ? '✓ ' : '' }}{{ f.label }}
          </button>
          <span class="text-10 text-slate-400">{{ appliedTrackFilters.length ? trackFilterLabel + ' 합격만 표시 중' : '전체 전형' }}</span>
        </div>
        <!-- 버튼 기준 안내 -->
        <ul class="m-0 mt-2 pl-0 list-none grid gap-x-4 gap-y-0.5 sm:grid-cols-3 text-10 leading-relaxed text-slate-500">
          <li><b class="text-blue-700">학추</b>: 학교장추천·지역균형 등 학교의 추천을 받아 지원하는 전형</li>
          <li><b class="text-emerald-700">농어촌</b>: 농어촌학생 + 고른기회·기회균형 전형 (저소득층 대상 사회배려·수급자 전형 포함)</li>
          <li><b class="text-slate-700">학추+농어촌 제외</b>: 위 두 가지에 해당하지 않는 일반 전형</li>
        </ul>
      </div>
    </div>

    <!-- 🖨️ 인쇄 전용 공식 헤더 (화면에서는 숨김, 인쇄 시에만 제목 + 기본 정보 깔끔하게 출력) -->
    <div class="hidden print:block mb-3 border-b-2 border-black pb-2">
      <div class="flex items-center justify-between text-11 font-mono text-slate-700 mb-1">
        <span class="font-bold text-black">{{ displaySchoolName }} 대입 진학 지도 시스템</span>
        <span>기준: {{ selectedAcademicYear }}대입 최종 합격 실적{{ appliedTrackFilters.length ? ` (${trackFilterLabel} 전형만)` : '' }}</span>
      </div>
      <div class="flex items-baseline justify-between mt-1">
        <h2 class="text-sm font-black text-black tracking-tight m-0">
          주요 대학 및 권역별 합격 건수 현황표
        </h2>
        <span class="text-xs font-mono font-bold text-black">
          총 합격 건수: {{ totalPassedAppsCount }}건 (실인원 {{ totalUniquePassedStudents }}명)<template v-if="sheetSyncedAt"> · ({{ sheetSyncedAt }} 현재)</template>
        </span>
      </div>
    </div>

    <!-- 1. 주요 대학 및 특수목적대 (32개 라인) -->
    <div class="mb-5 print:mb-4">
      <div class="flex items-center justify-between mb-2">
        <div class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-indigo-600 print:hidden"></span>
          <h4 class="text-xs font-bold text-slate-700 m-0 print:text-xs print:font-black">
            주요 대학 및 특수목적대 (32개)
          </h4>
          <span class="text-10 text-slate-400 font-semibold" title="연세대(원주)·중앙대(안성)·한국외대(글로벌)·건국대(글로컬)·동국대(경주)·홍익대(세종)·단국대(천안)·고려대(세종)은 '그 밖의 대학(권역별)'에 셉니다. 한양대(에리카)는 따로 칸이 있습니다.">
            · 본교 기준 (분교 캠퍼스는 권역별 집계)
          </span>
        </div>
        <span class="text-11 text-slate-400 font-mono print:hidden">
          합격 {{ majorGroupPassedApplyCount }}건 (실인원 {{ majorGroupPassedStudentCount }}명)
        </span>
      </div>

      <!-- Responsive fluid table grid (화면 폭에 따라 유동적 배치 & 인쇄용 최적화) -->
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-1.5 print:grid-cols-6 print:gap-0 print:bg-white pc-grid">
        <div
          v-for="target in visibleMajorTargets"
          :key="target.id"
          @click="openCategoryDetail(target)"
          :class="[
            'group rounded-xl transition-all duration-150 flex flex-col justify-between overflow-hidden select-none',
            'print:rounded-none print:bg-white pc-cell',
            statsMap[target.id]?.studentCount > 0
              ? 'bg-white border-2 border-indigo-300 hover:border-indigo-500 hover:shadow-xs cursor-pointer'
              : statsMap[target.id]?.totalApplyCount > 0
                ? 'bg-slate-50/70 border border-slate-200/70 opacity-85 cursor-pointer hover:border-slate-400'
                : 'bg-slate-50/70 border border-slate-200/70 cursor-default opacity-85'
          ]"
        >
          <!-- Cell Top: University Name -->
          <div
            :class="[
              'px-2 py-1.5 text-center text-11 font-bold truncate border-b transition-colors',
              'print:text-black pc-name print:py-1 print:text-9.5 print:whitespace-normal print:overflow-visible print:wrap-break-word print:leading-tight',
              target.id === 'MED'
                ? 'bg-rose-50 text-rose-800 border-rose-200 font-black'
                : statsMap[target.id]?.studentCount > 0
                  ? 'bg-indigo-50/60 text-slate-800 border-indigo-100 group-hover:bg-indigo-100/70'
                  : 'bg-slate-100/80 text-slate-600 border-slate-200'
            ]"
            :title="target.name"
          >
            {{ target.name }}
          </div>

          <!-- Cell Bottom: Pass Count (합격 건수 기준) -->
          <div class="p-2 sm:p-2.5 text-center flex flex-col items-center justify-center bg-white print:p-1.5">
            <div
              :class="[
                'font-mono text-sm sm:text-base font-black tracking-tight leading-none',
                'print:text-blue-700! print:text-xs',
                target.id === 'MED' && statsMap[target.id]?.applyCount > 0
                  ? 'text-rose-600'
                  : statsMap[target.id]?.applyCount > 0
                    ? 'text-indigo-700'
                    : 'text-slate-400 font-semibold text-xs sm:text-sm'
              ]"
            >
              {{ statsMap[target.id]?.applyCount || 0 }}건
            </div>

            <!-- Total application count & unique student count badge -->
            <div
              v-if="!simpleMode && statsMap[target.id]?.totalApplyCount > 0"
              class="text-9.5 font-mono text-slate-400 mt-0.5 print:text-8 print:text-slate-600 truncate max-w-full"
            >
              <template v-if="statsMap[target.id]?.studentCount > 0 && statsMap[target.id]?.applyCount !== statsMap[target.id]?.studentCount">
                지원 {{ statsMap[target.id]?.totalApplyCount }}건 · 실 {{ statsMap[target.id]?.studentCount }}명
              </template>
              <template v-else>
                지원 {{ statsMap[target.id]?.totalApplyCount }}건
              </template>
            </div>
            <div
              v-else-if="!simpleMode"
              class="text-9.5 font-mono text-slate-300 mt-0.5 print:hidden"
            >
              -
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 2. 그 밖의 대학 (지역별 묶음) -->
    <div class="pt-2 border-t border-slate-100 print:border-t print:border-black print:pt-2">
      <div class="flex items-center justify-between mb-2">
        <div class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-emerald-600 print:hidden"></span>
          <h4 class="text-xs font-bold text-slate-700 m-0 print:text-xs print:font-black">
            그 밖의 대학 (권역별 집계)
          </h4>
        </div>
        <span class="text-11 text-slate-400 font-mono print:hidden">
          합격 {{ regionalGroupPassedApplyCount }}건 (실인원 {{ regionalGroupPassedStudentCount }}명)
        </span>
      </div>

      <!-- Regional fluid table grid -->
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-1.5 print:grid-cols-6 print:gap-0 print:bg-white pc-grid">
        <div
          v-for="target in visibleRegionalTargets"
          :key="target.id"
          @click="openCategoryDetail(target)"
          :class="[
            'group rounded-xl transition-all duration-150 flex flex-col justify-between overflow-hidden select-none',
            'print:rounded-none print:bg-white pc-cell',
            statsMap[target.id]?.studentCount > 0
              ? 'bg-white border-2 border-emerald-300 hover:border-emerald-500 hover:shadow-xs cursor-pointer'
              : statsMap[target.id]?.totalApplyCount > 0
                ? 'bg-slate-50/70 border border-slate-200/70 opacity-85 cursor-pointer hover:border-slate-400'
                : 'bg-slate-50/70 border border-slate-200/70 cursor-default opacity-85'
          ]"
        >
          <!-- Regional Cell Top -->
          <div
            :class="[
              'px-2 py-1.5 text-center text-11 font-bold truncate border-b transition-colors',
              'print:text-black pc-name print:py-1 print:text-9.5 print:whitespace-normal print:overflow-visible print:wrap-break-word print:leading-tight',
              statsMap[target.id]?.studentCount > 0
                ? 'bg-emerald-50/60 text-slate-800 border-emerald-100 group-hover:bg-emerald-100/70'
                : 'bg-slate-100/80 text-slate-600 border-slate-200'
            ]"
            :title="target.name"
          >
            {{ target.name }}
          </div>

          <!-- Regional Cell Bottom -->
          <div class="p-2 sm:p-2.5 text-center flex flex-col items-center justify-center bg-white print:p-1.5">
            <div
              :class="[
                'font-mono text-sm sm:text-base font-black tracking-tight leading-none',
                'print:text-blue-700! print:text-xs',
                statsMap[target.id]?.applyCount > 0
                  ? 'text-emerald-700'
                  : 'text-slate-400 font-semibold text-xs sm:text-sm'
              ]"
            >
              {{ statsMap[target.id]?.applyCount || 0 }}건
            </div>

            <div
              v-if="!simpleMode && statsMap[target.id]?.totalApplyCount > 0"
              class="text-9.5 font-mono text-slate-400 mt-0.5 print:text-8 print:text-slate-600 truncate max-w-full"
            >
              <template v-if="statsMap[target.id]?.studentCount > 0 && statsMap[target.id]?.applyCount !== statsMap[target.id]?.studentCount">
                지원 {{ statsMap[target.id]?.totalApplyCount }}건 · 실 {{ statsMap[target.id]?.studentCount }}명
              </template>
              <template v-else>
                지원 {{ statsMap[target.id]?.totalApplyCount }}건
              </template>
            </div>
            <div
              v-else-if="!simpleMode"
              class="text-9.5 font-mono text-slate-300 mt-0.5 print:hidden"
            >
              -
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Print Footer note -->
    <div class="hidden print:flex print:mt-3 print:pt-2 print:border-t print:border-black text-9 text-slate-500 font-mono justify-between">
      <span>* 의치한약수 계열은 전공 기준 집계로 타 대학 합격 인원과 일부 중복 집계될 수 있습니다.</span>
      <span>출력일시: {{ printDateTime }}</span>
    </div>

    <!-- Click-to-view Detail Modal (Teleport to body) -->
    <Teleport to="body">
      <div
        v-if="selectedCategoryModal"
        class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs print:hidden"
        @click.self="selectedCategoryModal = null"
      >
        <div class="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-100 max-h-vh-85 flex flex-col overflow-hidden">
          <!-- Modal Header -->
          <div class="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80 mb-1.5">
                <span>{{ selectedCategoryModal.isRegional ? '🗺️ 권역별 집계' : '🏛️ 대학별 집계' }}</span>
                <span>•</span>
                <span>{{ selectedAcademicYear }}대입</span>
              </div>
              <h3 class="text-xl font-black text-slate-900 m-0 flex items-center gap-2">
                <span>{{ selectedCategoryModal.name }}</span>
                <span class="text-sm font-black text-indigo-600 font-mono bg-indigo-50 px-2.5 py-0.5 rounded-lg border border-indigo-100">
                  합격 {{ selectedCategoryModal.apps.length }}건<template v-if="!simpleMode"> / 지원 {{ selectedCategoryModal.totalApplyCount }}건</template> (실인원 {{ selectedCategoryModal.studentCount }}명)
                </span>
              </h3>
            </div>
            <button
              type="button"
              @click="selectedCategoryModal = null"
              class="p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
            >
              ✕
            </button>
          </div>

          <!-- Modal Body: Student & Application List -->
          <div class="overflow-y-auto flex-1 py-4 pr-1">
            <template v-for="sec in modalSections" :key="sec.key">
            <div v-if="sec.apps.length > 0" class="space-y-2" :class="sec.key === 'other' ? 'mt-4' : ''">
              <p class="m-0 text-11 font-bold" :class="sec.key === 'pass' ? 'text-indigo-700' : 'text-slate-500'">{{ sec.title }} {{ sec.apps.length }}건</p>
              <div
                v-for="(app, idx) in sec.apps"
                :key="idx"
                class="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 hover:bg-white hover:border-indigo-300 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div class="flex items-center gap-2 mb-1">
                    <span class="font-mono font-bold text-slate-700 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                      {{ maskStudentGradeClass(app) }}
                    </span>
                    <span class="font-bold text-slate-900">
                      {{ maskName(app.name) || '학생' }}
                    </span>
                    <span class="text-slate-400 font-mono text-11">
                      내신 {{ maskGpa(app.allSubjectGrade || app.mainSubjectGrade) }}등급
                    </span>
                  </div>
                  <div class="text-slate-600 flex items-center gap-1.5 flex-wrap">
                    <span class="font-semibold text-indigo-900">{{ app.univName }}</span>
                    <span class="text-slate-300">•</span>
                    <span class="font-medium text-slate-800">{{ app.dept || '-' }}</span>
                    <span class="text-slate-300">•</span>
                    <span class="text-slate-500">{{ app.admissionType || app.admissionMajorType || '-' }}</span>
                    <!-- 세부 전형명 (예: 지역균형선발, 농어촌학생, 기회균형 …) -->
                    <template v-if="detailTrackName(app)">
                      <span class="text-slate-300">•</span>
                      <span class="font-semibold text-slate-700">{{ detailTrackName(app) }}</span>
                    </template>
                    <span
                      v-for="tag in trackTags(app)"
                      :key="tag.label"
                      :class="['px-1.5 py-0.5 rounded text-10 font-bold border', tag.cls]"
                    >{{ tag.label }}</span>
                  </div>
                </div>

                <div class="flex items-center gap-2 self-start sm:self-center shrink-0">
                  <span
                    v-if="sec.key === 'pass'"
                    :class="[
                      'px-2 py-0.5 rounded-md font-bold text-11',
                      String(app.finalStage).includes('최초')
                        ? 'bg-blue-100 text-blue-800'
                        : 'bg-amber-100 text-amber-800'
                    ]"
                  >
                    {{ app.finalStage || '합격' }}
                  </span>
                  <span v-else class="px-2 py-0.5 rounded-md font-bold text-11 bg-slate-200 text-slate-600">
                    {{ otherResultLabel(app) }}
                  </span>
                  <span
                    v-if="app.registerStatus === 'Y'"
                    class="px-2 py-0.5 rounded-md font-bold text-11 bg-emerald-100 text-emerald-800"
                  >
                    등록 완료
                  </span>
                </div>
              </div>
            </div>
            </template>
            <div v-if="!selectedCategoryModal.allApps.length" class="text-center py-8 text-xs text-slate-400">
              해당 대학/권역에 지원한 학생 데이터가 없습니다.
            </div>
          </div>

          <!-- Modal Footer -->
          <div class="pt-3 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              @click="selectedCategoryModal = null"
              class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
            >
              닫기
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, nextTick } from 'vue'
import { usePrintPage, usePrintScope } from '../../utils/printPage'
import { useRoute } from 'vue-router'
import { Printer } from 'lucide-vue-next'
import { useData, maskName, maskStudentGradeClass, maskGpa } from '../composables/useStatData'
import { isPass, getStudentKey, MAJOR_TARGETS, REGIONAL_TARGETS, matchesAnyMajorTarget } from '../utils/univPassTargets'
import { useLoginStore } from '../../stores/loginStore.js'
import { isStatSimpleSecretContext } from '../../utils/maskUtils'
import { schoolName } from '../../utils/schoolConfig'

const route = useRoute()
const auth = useLoginStore()
// 합격자 간단 통계(Secret 링크): 합격이 있는 칸만, 지원 건수·불합격은 숨김
const simpleMode = computed(() => route.path === '/stat-simple' || isStatSimpleSecretContext())
const canPrint = computed(() => auth.isAdmin && !auth.isGuest && !route.query?.sec && route.path !== '/stat-simple')

const displaySchoolName = computed(() => (schoolName.value && schoolName.value !== '우리학교') ? schoolName.value : '우리고등학교')

const { filteredApplications: baseApplications, selectedAcademicYear, sheetSyncedAt } = useData()

// 전형 골라 보기 (이 표 안에서만): 학추 = 학교장추천·지역균형, 농어촌 = 농어촌·고른기회·기회균형
//  농어촌은 언제나 고른기회·기회균형(사회배려·수급자 포함)까지 묶음
//  아무것도 안 누르면 전체. 여러 개 누르면 그중 하나라도 해당하는 지원
const isRecTrack = (a) => !!a.isRecommendation
const isRuralTrack = (a) => !!(a.isRural || a.isOpportunity)
const TRACK_FILTERS = [
  { key: 'rec', label: '학추', title: '학교장추천·지역균형 등 추천 전형', onClass: 'bg-blue-600 text-white border-blue-600', test: isRecTrack },
  { key: 'rural', label: '농어촌', title: '농어촌·고른기회·기회균형 전형', onClass: 'bg-emerald-600 text-white border-emerald-600', test: isRuralTrack },
  { key: 'other', label: '학추+농어촌 제외', title: '학추·농어촌(고른기회·기회균형 포함)이 아닌 일반 전형', onClass: 'bg-slate-700 text-white border-slate-700', test: (a) => !isRecTrack(a) && !isRuralTrack(a) },
]
const trackFilters = ref([]) // 버튼 눌림 상태
const appliedTrackFilters = ref([]) // 표 집계에 실제로 쓰는 값 (로딩 원반을 먼저 보인 뒤 바꿈)
const isFiltering = ref(false)
let filterJob = 0
const waitPaint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
async function toggleTrackFilter(key) {
  if (trackFilters.value.includes(key)) {
    trackFilters.value = trackFilters.value.filter((k) => k !== key)
  } else if (key === 'other') {
    trackFilters.value = ['other'] // '학추+농어촌 제외'를 누르면 학추·농어촌은 풀림
  } else {
    trackFilters.value = [...trackFilters.value.filter((k) => k !== 'other'), key] // 학추·농어촌을 누르면 '제외'는 풀림
  }
  const job = ++filterJob
  isFiltering.value = true
  await nextTick()
  await waitPaint() // 원반이 화면에 그려진 뒤 집계 시작
  if (job !== filterJob) return
  appliedTrackFilters.value = [...trackFilters.value]
  await nextTick()
  await waitPaint() // 표가 다 그려진 뒤 원반 숨김
  if (job === filterJob) isFiltering.value = false
}
// 모달: 세부 전형명 (전형유형과 같으면 생략)
function detailTrackName(app) {
  const name = (app.admissionDetailType || app.admissionMajorType || '').trim()
  return name && name !== (app.admissionType || '').trim() ? name : ''
}
// 모달: 학추 / 농어촌(고른기회·기회균형 포함) 표시
function trackTags(app) {
  const tags = []
  if (isRecTrack(app)) tags.push({ label: '학추', cls: 'bg-blue-50 text-blue-700 border-blue-200' })
  if (isRuralTrack(app)) tags.push({ label: '농어촌', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' })
  return tags
}
const trackFilterLabel = computed(() => TRACK_FILTERS.filter((f) => appliedTrackFilters.value.includes(f.key)).map((f) => f.label).join('·'))
const filteredApplications = computed(() => {
  const list = baseApplications.value || []
  if (!appliedTrackFilters.value.length) return list
  const tests = TRACK_FILTERS.filter((f) => appliedTrackFilters.value.includes(f.key)).map((f) => f.test)
  return list.filter((a) => tests.some((t) => t(a)))
})

// 합격 판정·주요 대학·권역 규칙은 utils/univPassTargets.js (공식 인쇄 보고서와 같이 씀)

// -------------------------------------------------------------
// 5. 통계 산출 (단일 학생 기준 고유 인원 수 & 지원 건수)
// -------------------------------------------------------------
const allPassedApps = computed(() => {
  return (filteredApplications.value || []).filter(isPass)
})

const totalUniquePassedStudents = computed(() => {
  const studentKeys = new Set(allPassedApps.value.map(getStudentKey))
  return studentKeys.size
})

const totalPassedAppsCount = computed(() => {
  return allPassedApps.value.length
})

const statsMap = computed(() => {
  const map = {}
  const allApps = filteredApplications.value || []
  const passed = allPassedApps.value

  // 주요 32개 항목 매칭
  MAJOR_TARGETS.forEach(target => {
    const totalMatchedApps = allApps.filter(target.matcher)
    const matchedApps = passed.filter(target.matcher)
    const studentKeys = new Set(matchedApps.map(getStudentKey))
    map[target.id] = {
      id: target.id,
      name: target.name,
      studentCount: studentKeys.size,
      applyCount: matchedApps.length,
      totalApplyCount: totalMatchedApps.length,
      apps: matchedApps,
      allApps: totalMatchedApps
    }
  })

  // 그 밖의 대학 권역별 매칭
  REGIONAL_TARGETS.forEach(target => {
    const totalMatchedApps = allApps.filter(target.matcher)
    const matchedApps = passed.filter(target.matcher)
    const studentKeys = new Set(matchedApps.map(getStudentKey))
    map[target.id] = {
      id: target.id,
      name: target.name,
      studentCount: studentKeys.size,
      applyCount: matchedApps.length,
      totalApplyCount: totalMatchedApps.length,
      apps: matchedApps,
      allApps: totalMatchedApps
    }
  })

  return map
})

const majorGroupPassedStudentCount = computed(() => {
  // 32개 항목(의치한약수 포함)의 순수 합격 학생 수
  const majorPassedApps = allPassedApps.value.filter(matchesAnyMajorTarget)
  return new Set(majorPassedApps.map(getStudentKey)).size
})

const majorGroupPassedApplyCount = computed(() => {
  return allPassedApps.value.filter(matchesAnyMajorTarget).length
})

const regionalGroupPassedStudentCount = computed(() => {
  const regionalApps = allPassedApps.value.filter(a => !matchesAnyMajorTarget(a))
  return new Set(regionalApps.map(getStudentKey)).size
})

const regionalGroupPassedApplyCount = computed(() => {
  return allPassedApps.value.filter(a => !matchesAnyMajorTarget(a)).length
})

// -------------------------------------------------------------
// 6. 클릭 상세 모달 상태
// -------------------------------------------------------------
const selectedCategoryModal = ref(null)
const visibleMajorTargets = computed(() => simpleMode.value ? MAJOR_TARGETS.filter(t => statsMap.value[t.id]?.applyCount > 0) : MAJOR_TARGETS)
const visibleRegionalTargets = computed(() => simpleMode.value ? REGIONAL_TARGETS.filter(t => statsMap.value[t.id]?.applyCount > 0) : REGIONAL_TARGETS)
// 모달 목록: 합격 → 그 밖의 지원(불합격·발표 전 등)
const modalSections = computed(() => {
  const m = selectedCategoryModal.value
  if (!m) return []
  const passSet = new Set(m.apps)
  if (simpleMode.value) return [{ key: 'pass', title: '합격', apps: m.apps }]
  return [
    { key: 'pass', title: '합격', apps: m.apps },
    { key: 'other', title: m.apps.length ? '그 밖의 지원' : '지원', apps: (m.allApps || []).filter(a => !passSet.has(a)) }
  ]
})
function otherResultLabel(app) {
  const f = String(app.finalStage || '').trim()
  if (f) return f
  const s1 = String(app.stage1 || '').trim()
  if (s1.includes('불합')) return '1단계 불합격'
  if (s1 === '합격') return '1단계 합격'
  return '발표 전'
}

function openCategoryDetail(target) {
  const stat = statsMap.value[target.id]
  if (!stat || !stat.totalApplyCount) return   // 합격이 없어도 지원이 있으면 지원자를 보여 줌
  if (simpleMode.value && !stat.applyCount) return
  selectedCategoryModal.value = {
    ...stat,
    isRegional: target.isRegional || false
  }
}

// -------------------------------------------------------------
// 7. 인쇄 핸들러
// -------------------------------------------------------------
const printDateTime = computed(() => {
  const now = new Date()
  return `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
})

function handlePrint() {
  window.print()
}

// 인쇄 용지: 이 화면이 떠 있는 동안만 (utils/printPage.js 설명 참고)
usePrintPage('A4 portrait', '15mm', { level: 1 })
usePrintScope('univ-pass-count-print')
</script>

<style scoped>
@media print {
  /* Hide interactive web chrome during print
     (전역 규칙은 html.univ-pass-count-print 아래: 이 표가 떠 있는 동안만. usePrintScope) */
  :global(html.univ-pass-count-print body) {
    background: #fff !important;
    color: #000 !important;
    font-size: 10pt !important;
  }
  :global(html.univ-pass-count-print nav),
  :global(html.univ-pass-count-print header),
  :global(html.univ-pass-count-print aside),
  :global(html.univ-pass-count-print .no-print) {
    display: none !important;
  }
  .univ-pass-count-widget {
    padding: 0 !important;
    border: none !important;
    box-shadow: none !important;
    background: transparent !important;
    width: 100% !important;
    max-width: 100% !important;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  /* 합격 현황표: 배경색 없이 선만, 대학 이름 칸만 아주 옅은 회색 */
  .pc-grid {
    background: #fff !important;
    border-top: 1px solid #000 !important;
    border-left: 1px solid #000 !important;
  }
  .pc-cell {
    background: #fff !important;
    opacity: 1 !important;
    border: 0 !important;
    border-right: 1px solid #000 !important;
    border-bottom: 1px solid #000 !important;
  }
  .pc-cell > div {
    background: #fff !important;
  }
  .pc-cell > .pc-name {
    background: #f4f4f4 !important;
    color: #000 !important;
    border-bottom: 1px solid #000 !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
}
</style>

