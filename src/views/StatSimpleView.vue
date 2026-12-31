<template>
  <div class="min-h-screen w-full" style="background: #eeecea;">
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <!-- 1. 데이터 로딩 중 -->
      <div v-if="isLoadingYearData || !hasLoadedYearData" class="flex flex-col items-center justify-center py-24 text-center">
        <div class="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p class="text-sm font-bold text-slate-700 m-0">
          {{ selectedAcademicYear }}대입 합격자 통계를 불러오는 중입니다...
        </p>
      </div>

      <!-- 2. 데이터 없음 / 오류 -->
      <div v-else-if="!applications || applications.length === 0" class="flex flex-col items-center justify-center py-20 text-center bg-white rounded-3xl border border-slate-200 p-8 shadow-xs">
        <div class="text-3xl mb-3">📂</div>
        <h3 class="text-base font-bold text-slate-800 m-0">
          {{ selectedAcademicYear }}대입 수시 지원 데이터가 아직 등록되지 않았습니다
        </h3>
        <p class="text-xs text-slate-500 mt-2 max-w-md m-0">
          {{ yearDataError || `'${selectedAcademicYear}수시' 시트에 데이터가 없거나 불러올 수 없습니다.` }}
        </p>
        <button
          type="button"
          @click="reloadCurrentYear"
          class="mt-4 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg border-none shadow-xs cursor-pointer transition-colors"
        >
          🔄 다시 불러오기
        </button>
      </div>

      <!-- 3. 합격자 간단 통계 (상단 7대 KPI + 주요 대학 및 권역별 합격 인원 현황표) -->
      <template v-else>
        <!-- 대상 고르기: 재학생+졸업생(기본) / 재학생 -->
        <div class="flex justify-end">
          <div class="relative">
            <select
              v-model="selectedClass"
              title="대상 선택"
              class="appearance-none bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 pl-2.5 pr-7 py-1.5 hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 cursor-pointer shadow-2xs"
              style="min-width: 8.5rem;"
            >
              <option value="ALL">재학생+졸업생</option>
              <option value="ENROLLED">재학생</option>
            </select>
            <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-1.5 text-slate-400">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
            </div>
          </div>
        </div>
        <StatOverviewKpiGrid />
        <UnivPassCountTableWidget />
      </template>
    </div>
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import { usePrintPage } from '../utils/printPage'
import StatOverviewKpiGrid from '../stat/components/StatOverviewKpiGrid.vue'
import UnivPassCountTableWidget from '../stat/components/UnivPassCountTableWidget.vue'
import { useStatData } from '../stat/composables/useStatData'

const {
  selectedAcademicYear,
  applications,
  isLoadingYearData,
  hasLoadedYearData,
  yearDataError,
  reloadCurrentYear,
  ensureStatDataInitialized,
  selectedClass
} = useStatData()

onMounted(() => {
  // 간단 통계는 재학생+졸업생 / 재학생 두 가지만: 기본은 재학생+졸업생
  selectedClass.value = 'ALL'
  ensureStatDataInitialized()
})

// 인쇄 용지: 이 화면이 떠 있는 동안만 (utils/printPage.js 설명 참고)
usePrintPage('A4 portrait', '15mm')
</script>

<style scoped>
@media print {
  .max-w-7xl {
    max-width: 100% !important;
    width: 100% !important;
    padding: 0 !important;
    margin: 0 !important;
  }
}
</style>
