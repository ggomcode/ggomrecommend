<template>
  <div class="bg-white border-b border-slate-200/80 py-2 sm:py-2.5 no-print shadow-2xs">
    <div class="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-3">
      <!-- Filter Selectors: 한 줄에 깔끔하게 배치되는 5대 컴팩트 드롭다운 -->
      <div class="flex flex-wrap lg:flex-nowrap items-center gap-1.5 sm:gap-2 min-w-0">
        <!-- 1-a. 5개년 추이 분석: 학급 대신 대상(재학생 / 재학생+졸업생 / 졸업생) -->
        <div v-if="multiYearMode && !hide.includes('class')" class="relative" title="5개년 추이 분석 대상">
          <select
            v-model="multiYearClass"
            class="stat-filter-select appearance-none bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 pl-2.5 pr-6 py-1.5 hover:bg-slate-100 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors cursor-pointer shadow-2xs"
            style="min-width: 130px;"
          >
            <option value="ENROLLED">재학생</option>
            <option value="ALL">재학생+졸업생</option>
            <option value="졸업생">🎓 졸업생</option>
          </select>
          <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-1.5 text-slate-400">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
          </div>
        </div>
        <!-- 1. Class Selector -->
        <div v-else-if="!hide.includes('class')" class="relative">
          <select 
            v-model="selectedClass" 
            class="stat-filter-select appearance-none bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 pl-2.5 pr-6 py-1.5 hover:bg-slate-100 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors cursor-pointer shadow-2xs"
            title="학급 선택"
          >
            <option value="ALL">재학생+졸업생</option>
            <option value="ENROLLED">재학생 전체 (1~11반)</option>
            <option v-for="c in 11" :key="c" :value="c">{{ c }}반</option>
            <option value="졸업생">🎓 졸업생</option>
          </select>
          <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-1.5 text-slate-400">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
          </div>
        </div>

        <!-- 2. Field Selector -->
        <div class="relative">
          <select 
            v-model="selectedField" 
            class="stat-filter-select appearance-none bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 pl-2.5 pr-6 py-1.5 hover:bg-slate-100 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors cursor-pointer shadow-2xs"
            title="계열 선택"
          >
            <option value="ALL">전체 계열</option>
            <option value="인문">인문계열</option>
            <option value="자연">자연계열</option>
            <option value="예체능">예체능계열</option>
          </select>
          <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-1.5 text-slate-400">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
          </div>
        </div>

        <!-- 3. Admission Type Selector -->
        <div v-if="!hide.includes('type')" class="relative">
          <select 
            v-model="selectedType" 
            class="stat-filter-select appearance-none bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 pl-2.5 pr-6 py-1.5 hover:bg-slate-100 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors cursor-pointer shadow-2xs"
            title="전형유형 선택"
          >
            <option value="ALL">전체 전형</option>
            <option value="교과">학생부교과</option>
            <option value="종합">학생부종합</option>
            <option value="실기">실기/실적</option>
            <option value="논술">논술위주</option>
          </select>
          <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-1.5 text-slate-400">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
          </div>
        </div>

        <!-- 4. Major Type Selector -->
        <div class="relative">
          <select 
            v-model="selectedMajorType" 
            class="stat-filter-select appearance-none bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 pl-2.5 pr-6 py-1.5 hover:bg-slate-100 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors cursor-pointer shadow-2xs"
            title="세부전형(전형명(대)) 선택"
          >
            <option value="ALL">전체 세부전형</option>
            <optgroup label="💡 핵심 분석 그룹">
              <option value="일반학생">일반학생 (693건)</option>
              <option value="GROUP_RURAL">🌾 농어촌 (기회균형·고른기회 포함)</option>
              <option value="GROUP_OPP_NON_RURAL">🤝 농어촌 외 기회균형 및 고른기회</option>
              <option value="GROUP_REC">🏫 지역균형 / 학교장추천</option>
            </optgroup>
            <optgroup label="📋 J열 개별 전형명(대)">
              <option value="일반학생">일반학생</option>
              <option value="지역균형선발">지역균형선발</option>
              <option value="제1호_농어촌학생">제1호_농어촌학생</option>
              <option value="학생부교과우수자">학생부교과우수자</option>
              <option value="학생부종합우수자">학생부종합우수자</option>
              <option value="기회균형 선발 대상자(통합)">기회균형 선발 대상자(통합)</option>
              <option value="특별전형(정원내)">특별전형(정원내)</option>
              <option value="특별전형(정원외)">특별전형(정원외)</option>
              <option value="사회배려대상자(사회기여, 봉사, 다문화 등)">사회배려대상자</option>
              <option value="고른기회 대상자(통합)">고른기회 대상자(통합)</option>
              <option value="계약학과(채용조건형)">계약학과(채용조건형)</option>
              <option value="제1호_기초생활수급자, 차상위계층, 한부모가족 지원대상자">기초생활·차상위·한부모</option>
              <option value="기타">기타</option>
            </optgroup>
          </select>
          <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-1.5 text-slate-400">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
          </div>
        </div>

        <!-- 5. Region Selector -->
        <div class="relative">
          <select 
            v-model="selectedRegion" 
            class="stat-filter-select appearance-none bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 pl-2.5 pr-6 py-1.5 hover:bg-slate-100 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors cursor-pointer shadow-2xs"
            title="지역 선택"
          >
            <option value="ALL">전국 (전체)</option>
            <option value="METRO">수도권</option>
            <option value="NON_METRO">비수도권</option>
            <option value="경기">경기</option>
            <option value="서울">서울</option>
            <option value="충남">충남</option>
            <option value="강원">강원</option>
            <option value="충북">충북</option>
            <option value="대전">대전</option>
            <option value="인천">인천</option>
            <option value="전북">전북</option>
          </select>
          <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-1.5 text-slate-400">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
          </div>
        </div>

        <!-- Reset Button -->
        <button 
          v-if="hasActiveFilter" 
          @click="resetFilters" 
          class="inline-flex items-center gap-1 px-2 py-1 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors cursor-pointer border border-indigo-200"
          title="모든 필터 초기화"
        >
          <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
          <span>초기화</span>
        </button>
      </div>

      <!-- Search & Status Summary (우측 컴팩트 정렬) -->
      <div class="flex items-center justify-between lg:justify-end gap-2.5 shrink-0">
        <!-- Live Count Badge -->
        <div class="text-xs font-medium text-slate-500 whitespace-nowrap">
          <span class="hidden sm:inline text-slate-400">선택: </span>
          <span class="font-bold text-indigo-600">{{ filteredApplications.length }}</span>
          <span class="text-slate-400">/{{ scopeApplicationCount > 0 ? scopeApplicationCount.toLocaleString() : '-' }}건</span>
          <span class="text-slate-400 text-11 ml-0.5">({{ currentStats.totalStudents }}명)</span>
        </div>

        <!-- Search Input -->
        <div class="relative w-40 sm:w-52">
          <input 
            v-model="searchKeyword" 
            type="text" 
            placeholder="학생명, 대학명, 학과..." 
            class="w-full bg-slate-50 border border-slate-200 rounded-lg text-xs pl-7 pr-6 py-1.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-colors shadow-2xs"
          />
          <div class="absolute inset-y-0 left-0 pl-2 flex items-center pointer-events-none text-slate-400">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
          </div>
          <button 
            v-if="searchKeyword" 
            @click="searchKeyword = ''" 
            class="absolute inset-y-0 right-0 pr-1.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer border-none bg-transparent"
          >
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useData } from '../composables/useStatData'

// hide: 이 탭이 같은 드롭다운을 자체로 갖고 있어 위쪽에서 숨길 항목 ('class' 학급, 'type' 전형)
//  → 탭 안의 드롭다운이 같은 공통 값(selectedClass / selectedType)을 바꾸므로 기능은 그대로
// multiYearMode: 5개년 추이 분석 — 학급 칸 대신 대상(재학생 / 재학생+졸업생 / 졸업생) 칸 (공통 학급 값은 그대로 → 다른 탭으로 가면 원래 선택)
defineProps({ hide: { type: Array, default: () => [] }, multiYearMode: { type: Boolean, default: false } })

const { 
  applications,
  selectedClass, 
  defaultClass,
  multiYearClass,
  selectedField, 
  selectedType, 
  selectedMajorType,
  selectedRegion, 
  searchKeyword, 
  filteredApplications,
  scopeApplicationCount,
  currentStats,
  resetFilters 
} = useData()

const hasActiveFilter = computed(() => {
  return selectedClass.value !== defaultClass.value ||   // 탭 기본값('대입 통계'=재학생+졸업생, 그 밖=재학생 전체)과 다르면 필터가 걸린 것
    selectedField.value !== 'ALL' ||
    selectedType.value !== 'ALL' ||
    selectedMajorType.value !== 'ALL' ||
    selectedRegion.value !== 'ALL' ||
    searchKeyword.value.trim().length > 0
})
</script>

