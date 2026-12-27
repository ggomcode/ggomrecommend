<template>
  <div class="space-y-6">
    <!-- Top Action & Filter Bar (Screen only) -->
    <div class="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4 no-print">
      <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <!-- Title -->
        <div>
          <div class="flex-wrap items-center gap-2 flex">
            <span class="text-xl">📈</span>
            <h2 class="text-base sm:text-lg font-black text-slate-900 m-0">
              대학별 대입 합불 산점도 (Scatter Plot)
            </h2>
            <span class="px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
              {{ chartYearBadgeLabel }}
            </span>
          </div>
        </div>

        <!-- Print & Mode Controls -->
        <div class="flex-wrap items-center gap-2 flex">
          <!-- View Mode Toggle: Paginated (20 per page) vs All Scroll -->
          <div class="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              @click="viewMode = 'paginated'"
              :class="viewMode === 'paginated' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'"
              class="px-3 py-1.5 rounded-lg border-none cursor-pointer transition-all"
            >
              📄 20개씩 분할 (페이지)
            </button>
            <button
              type="button"
              @click="viewMode = 'all'"
              :class="viewMode === 'all' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'"
              class="px-3 py-1.5 rounded-lg border-none cursor-pointer transition-all"
            >
              📜 전체 {{ filteredUnivNames.length || 174 }}개 대학 연속
            </button>
          </div>

          <!-- 내신 등급제 변환 버튼 (2027 이하: 내신 5등급제 변환 / 2028 이상: 내신 9등급제 변환) -->
          <button
            type="button"
            @click="toggleGradeSystemConversion"
            :class="isGradeSystemConverted
              ? 'bg-violet-600 text-white border-violet-600 shadow-xs hover:bg-violet-700'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'"
            class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-all"
          >
            <span>{{ gradeToggleButtonLabel }}</span>
          </button>

          <!-- 최근 5개년 누적 버튼 -->
          <button
            type="button"
            @click="toggleMultiYearCumulative"
            :disabled="isLoadingMultiYear"
            :class="isAllFiveYearsMode
              ? 'bg-blue-600 text-white border-blue-600 shadow-xs hover:bg-blue-700'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'"
            class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-all disabled:opacity-60 disabled:cursor-wait"
          >
            <span v-if="isLoadingMultiYear" class="inline-block w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin"></span>
            <span>{{ isLoadingMultiYear ? '5개년 불러오는 중...' : '최근 5개년 누적' }}</span>
          </button>

          <!-- Print / PDF Button -->
          <button
            v-if="auth.isAdmin"
            type="button"
            @click="triggerPrint"
            class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-all shadow-xs cursor-pointer border-none"
            :title="`A4 가로 방향 ${totalPages}페이지 전체 인쇄 또는 PDF 저장`"
          >
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
            <span>A4 가로 {{ totalPages }}페이지 인쇄 / PDF</span>
          </button>
        </div>
      </div>

      <!-- Filters & Search Bar -->
      <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
        <div class="flex-wrap items-center gap-2 flex">
          <!-- Search University -->
          <div class="relative w-48 sm:w-60">
            <input
              v-model="univSearchQuery"
              type="text"
              placeholder="대학명 검색 (예: 강남대, 가천대...)"
              class="w-full bg-slate-50 border border-slate-200 rounded-xl text-xs pl-8 pr-3 py-2 text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
            <div class="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
            </div>
            <button
              v-if="univSearchQuery"
              @click="univSearchQuery = ''"
              class="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-600 bg-transparent border-none cursor-pointer"
            >
              ✕
            </button>
          </div>

          <!-- Admission Type Filter -->
          <select
            v-model="filterAdmissionType"
            class="min-w-30 sm:min-w-34 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 px-3 py-2 focus:outline-none"
          >
            <option value="ALL">전형 전체</option>
            <option value="교과">학생부교과</option>
            <option value="종합">학생부종합</option>
            <option value="실기">실기/실적</option>
            <option value="논술">논술</option>
          </select>

          <!-- Result Filter: Pass vs Stage 1 vs Fail -->
          <select
            v-model="filterResult"
            class="bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 px-3 py-2 focus:outline-none"
          >
            <option value="ALL">합불 전체</option>
            <option value="PASS">최종 합격만 (●)</option>
            <option value="STAGE1">1차합격·최종 미확인만 (초록 ▲)</option>
            <option value="FAIL">불합격만 (✕)</option>
            <option value="WAIT_PASS">예비 후 최종합격 (보라 ●)</option>
            <option value="WAIT_FAIL">예비 후 불합격 (보라 ✕)</option>
            <option value="WAIT_PENDING">예비·최종 미확인 (보라 ▲)</option>
            <option value="WAIT_S1_PASS">1차합격·예비 후 최종합격 (남색 ●)</option>
            <option value="WAIT_S1_FAIL">1차합격·예비 후 불합격 (남색 ✕)</option>
          </select>

          <!-- 최종 결과가 아직 없는 지원을 ▲로 표시 (1차 합격 초록 · 예비 보라, 최종 결과가 있으면 그 결과대로) -->
          <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer transition-colors shadow-2xs select-none">
            <input
              type="checkbox"
              v-model="showStage1Pass"
              class="rounded text-emerald-600 focus:ring-emerald-500 w-3.5 h-3.5 cursor-pointer"
            />
            <span class="inline-flex items-center gap-1 font-bold text-emerald-600">
              <span class="text-xs">▲</span> 표시
            </span>
            <span>(최종 결과 미확인)</span>
          </label>

          <!-- Reset Filter -->
          <button
            v-if="hasActiveFilters"
            @click="resetScatterFilters"
            class="px-2.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded-xl transition-colors border border-rose-200 bg-white cursor-pointer"
          >
            필터 초기화
          </button>
        </div>

        <!-- Legend and Count Info -->
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <div class="flex items-center gap-2 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200 text-slate-700">
            <span class="inline-flex items-center gap-1 font-bold text-blue-700" title="1차 단계도 예비 번호도 없이 바로 합격 또는 등록">
              <span class="w-3 h-3 rounded-full bg-blue-600 inline-block"></span> 최초합격 {{ totalDirectPassCount }}건
            </span>
            <span class="text-slate-300">|</span>
            <span class="inline-flex items-center gap-1 font-bold text-emerald-700" title="1차 합격 후 최종 합격">
              <span class="w-3 h-3 rounded-full bg-emerald-600 inline-block"></span> 1차후 합격 {{ totalStage1FinalPassCount }}건
            </span>
            <span class="text-slate-300">|</span>
            <span 
              class="inline-flex items-center gap-1 font-bold transition-opacity"
              :class="showStage1Pass ? 'text-emerald-700' : 'text-slate-500'"
              title="1차 합격 후 최종 합격·불합격이 아직 입력되지 않은 지원 (예비 번호를 받은 경우 포함). '▲ 표시' 체크를 풀면 산점도에서 숨김"
            >
              <span class="text-emerald-600 text-xs font-black">▲</span> 1차합격·최종 미확인 {{ totalStage1PassCount }}건
            </span>
            <span class="text-slate-300">|</span>
            <span class="inline-flex items-center gap-1 font-bold text-rose-600" title="최종 불합격">
              <span class="text-rose-500 font-black text-sm">✕</span> 불합격 {{ totalFailCount }}건
            </span>
            <span class="text-slate-300">|</span>
            <span class="inline-flex items-center gap-1 font-bold" style="color:#6d28d9" title="예비 번호를 받은 뒤 최종 합격 (충원합격 등)">
              <span class="w-3 h-3 rounded-full inline-block" style="background:#6d28d9"></span> 예비후 합격 {{ totalWaitPassCount }}건
            </span>
            <span class="inline-flex items-center gap-1 font-bold" style="color:#6d28d9" title="예비 번호를 받은 뒤 최종 불합격">
              <span class="font-black text-sm">✕</span> 예비후 불합격 {{ totalWaitFailCount }}건
            </span>
            <span
              class="inline-flex items-center gap-1 font-bold transition-opacity"
              :class="showStage1Pass ? 'text-violet-700' : 'text-slate-500'"
              title="예비 번호만 받고 최종 합격·불합격이 아직 입력되지 않은 지원. '▲ 표시' 체크를 풀면 산점도에서 숨김"
            >
              <span class="font-black text-xs">▲</span> 예비·최종 미확인 {{ totalWaitPendingCount }}건
            </span>
            <span class="inline-flex items-center gap-1 font-bold" style="color:#312e81" title="1차 합격 후 예비 번호를 받고 최종 합격">
              <span class="w-3 h-3 rounded-full inline-block" style="background:#312e81"></span> 1차·예비후 합격 {{ totalWaitS1PassCount }}건
            </span>
            <span class="inline-flex items-center gap-1 font-bold" style="color:#312e81" title="1차 합격 후 예비 번호를 받고 최종 불합격">
              <span class="font-black text-sm">✕</span> 1차·예비후 불합격 {{ totalWaitS1FailCount }}건
            </span>
            <span class="text-slate-300">|</span>
            <span class="text-slate-500">총 {{ totalPlotItemsCount }}건 ({{ filteredUnivNames.length }}개교)</span>
          </div>

          <!-- 연도 선택 및 색상 농도 범례 (디폴트: 현재 대입학년도만 표시) -->
          <div
            class="flex flex-wrap items-center gap-1.5 bg-blue-50/70 px-3 py-1 rounded-xl border border-blue-200/80 text-11 font-bold text-slate-700"
            title="연도를 클릭해 표시할 대입 연도를 선택하세요 (멀티 선택 시 최근 연도일수록 진하게 표시됩니다)"
          >
            <span class="text-slate-600 mr-0.5">연도:</span>
            <button
              v-for="yrItem in multiYearLegendItems"
              :key="yrItem.year"
              type="button"
              :disabled="isLoadingMultiYear || (yrItem.hasDataKnown && !yrItem.hasData)"
              @click="togglePlotYear(yrItem)"
              :class="[
                'inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-11 font-bold transition-all',
                yrItem.hasDataKnown && !yrItem.hasData
                  ? 'border-transparent text-slate-400 line-through opacity-50 cursor-not-allowed bg-transparent'
                  : (yrItem.isSelected
                      ? 'bg-white border-blue-400 text-slate-900 shadow-2xs cursor-pointer'
                      : 'bg-transparent border-transparent text-slate-500 hover:bg-white/70 hover:text-slate-800 cursor-pointer')
              ]"
              :title="yrItem.hasDataKnown && !yrItem.hasData
                ? `${yrItem.year}대입 데이터가 없습니다`
                : (yrItem.isSelected ? `${yrItem.year}대입 표시 해제` : `${yrItem.year}대입 추가 표시`)"
            >
              <span
                class="w-2.5 h-2.5 rounded-full inline-block transition-opacity"
                :class="yrItem.isSelected ? 'opacity-100' : 'opacity-40'"
                :style="{ backgroundColor: yrItem.color }"
              ></span>
              <span>{{ yrItem.year }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Pagination Bar (When viewMode === 'paginated') -->
      <div v-if="viewMode === 'paginated' && !univSearchQuery" class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            @click="prevPage"
            :disabled="currentPage === 1"
            class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            ◀ 이전
          </button>
          
          <div class="flex items-center gap-1 overflow-x-auto py-0.5">
            <button
              v-for="p in totalPages"
              :key="p"
              type="button"
              @click="currentPage = p"
              :class="[
                'w-8 h-8 rounded-lg text-xs font-black transition-colors cursor-pointer border',
                currentPage === p
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              ]"
            >
              {{ p }}
            </button>
          </div>

          <button
            type="button"
            @click="nextPage"
            :disabled="currentPage === totalPages"
            class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            다음 ▶
          </button>
        </div>

        <div class="text-xs text-slate-500 font-medium">
          현재 페이지: <strong class="text-indigo-700 font-bold">{{ currentPage }}</strong> / {{ totalPages }} 페이지
          <span class="text-slate-400 ml-1">({{ currentDisplayUnivRange }})</span>
        </div>
      </div>
    </div>

    <!-- Empty State Warning if no data -->
    <div v-if="filteredUnivNames.length === 0" class="bg-white rounded-3xl p-12 text-center border border-slate-200/80 shadow-xs">
      <div class="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-3xl mx-auto mb-4">
        📊
      </div>
      <h3 class="text-base font-bold text-slate-800 m-0">표시할 대학별 산점도 데이터가 없습니다</h3>
      <p class="text-xs text-slate-500 mt-1">
        선택하신 조건 또는 검색어에 해당하는 대입 지원 결과가 없거나, 구글 시트에서 아직 데이터를 불러오지 못했습니다.
      </p>
    </div>

    <!-- Screen Scatter Container (Paginated Mode or All Mode) -->
    <div v-else class="space-y-8 screen-scatter-wrap">
      <!-- In Paginated Mode, render just the currentPage chunk -->
      <template v-if="viewMode === 'paginated'">
        <div class="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm print-scatter-page">
          <!-- Page Header -->
          <div class="relative flex flex-col sm:flex-row sm:items-center sm:justify-center gap-2 pb-4 border-b border-slate-200 mb-4">
            <h1 class="text-xl sm:text-2xl font-black text-slate-900 tracking-tight m-0 text-center">
              {{ chartYearBadgeLabel }} {{ displaySchoolName }} 대입 합불 산점도({{ currentPage }})
            </h1>
            <div class="sm:absolute sm:right-0 sm:top-1/2 sm:-translate-y-1/2 flex gap-1.5 no-print self-end sm:self-auto">
              <button
                v-for="z in ZOOM_MODES"
                :key="z"
                type="button"
                @click="togglePageZoom(currentPage, z)"
                :class="pageZoomOf(currentPage) === z
                  ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 shadow-2xs'"
                class="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-all"
                :title="pageZoomOf(currentPage) === z ? '전체 등급(1~9 / 1~5)으로 복원' : `${zoomRangeLabel(z)} 구간만 100% 폭으로 확대 보기`"
              >
                <span>🔍</span>
                <span>{{ zoomButtonLabel(z) }}{{ pageZoomOf(currentPage) === z ? ' 중' : '' }} ({{ zoomRangeLabel(z) }})</span>
              </button>
            </div>
          </div>

          <!-- Scatter Chart Grid for this Page -->
          <ScatterPlotGrid 
            :universities="currentPageUnivs"
            :applications="currentFilteredApplications"
            :isPrivacyMasked="isPrivacyMasked"
            :showStage1Pass="showStage1Pass"
            :targetGradeSystem="activeGradeSystem"
            :zoomTopTier="pageZoomOf(currentPage)"
            :baseAcademicYear="String(selectedAcademicYear)"
            :isMultiYearCumulative="isMultiYearCumulative"
            @point-hover="handlePointHover"
            @univ-hover="handleUnivHover"
          />
        </div>
      </template>

      <!-- In All Mode, render all pages sequentially -->
      <template v-else>
        <div
          v-for="(pageUnivs, pageIdx) in chunkedAllPages"
          :key="pageIdx"
          class="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm print-scatter-page"
        >
          <!-- Page Header -->
          <div class="relative flex flex-col sm:flex-row sm:items-center sm:justify-center gap-2 pb-4 border-b border-slate-200 mb-4">
            <h1 class="text-xl sm:text-2xl font-black text-slate-900 tracking-tight m-0 text-center">
              {{ chartYearBadgeLabel }} {{ displaySchoolName }} 대입 합불 산점도({{ pageIdx + 1 }})
            </h1>
            <div class="sm:absolute sm:right-0 sm:top-1/2 sm:-translate-y-1/2 flex gap-1.5 no-print self-end sm:self-auto">
              <button
                v-for="z in ZOOM_MODES"
                :key="z"
                type="button"
                @click="togglePageZoom(pageIdx + 1, z)"
                :class="pageZoomOf(pageIdx + 1) === z
                  ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 shadow-2xs'"
                class="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-all"
                :title="pageZoomOf(pageIdx + 1) === z ? '전체 등급(1~9 / 1~5)으로 복원' : `${zoomRangeLabel(z)} 구간만 100% 폭으로 확대 보기`"
              >
                <span>🔍</span>
                <span>{{ zoomButtonLabel(z) }}{{ pageZoomOf(pageIdx + 1) === z ? ' 중' : '' }} ({{ zoomRangeLabel(z) }})</span>
              </button>
            </div>
          </div>

          <!-- Scatter Chart Grid for this Page -->
          <ScatterPlotGrid 
            :universities="pageUnivs"
            :applications="currentFilteredApplications"
            :isPrivacyMasked="isPrivacyMasked"
            :showStage1Pass="showStage1Pass"
            :targetGradeSystem="activeGradeSystem"
            :zoomTopTier="pageZoomOf(pageIdx + 1)"
            :baseAcademicYear="String(selectedAcademicYear)"
            :isMultiYearCumulative="isMultiYearCumulative"
            @point-hover="handlePointHover"
            @univ-hover="handleUnivHover"
          />
        </div>
      </template>
    </div>

    <!-- Print ONLY Container: Renders ALL pages sequentially with page-break-after: always for flawless A4 Landscape output -->
    <div class="print-only-container hidden">
      <div 
        v-for="(pageUnivs, pIdx) in chunkedAllPages" 
        :key="pIdx" 
        class="print-page-a4-landscape"
      >
        <div class="print-page-header">
          <h1 class="print-page-title">
            {{ chartYearBadgeLabel }} {{ displaySchoolName }} 대입 합불 산점도({{ pIdx + 1 }})
            <span v-if="pageZoomOf(pIdx + 1)" class="text-xs font-bold text-indigo-700 ml-1.5">[{{ zoomButtonLabel(pageZoomOf(pIdx + 1)) }}: {{ zoomRangeLabel(pageZoomOf(pIdx + 1)) }}]</span>
          </h1>
        </div>

        <ScatterPlotGrid 
          :universities="pageUnivs"
          :applications="currentFilteredApplications"
          :isPrintMode="true"
          :isPrivacyMasked="true"
          :showStage1Pass="showStage1Pass"
          :targetGradeSystem="activeGradeSystem"
          :zoomTopTier="pageZoomOf(pIdx + 1)"
          :baseAcademicYear="String(selectedAcademicYear)"
          :isMultiYearCumulative="isMultiYearCumulative"
        />
      </div>
    </div>

    <!-- Floating Interactive Tooltip (on mouseover point) -->
    <Teleport to="body">
      <div
        v-if="hoveredPoint"
        :style="{ top: `${hoveredPoint.clientY + 12}px`, left: `${hoveredPoint.clientX + 12}px` }"
        class="fixed z-50 pointer-events-none bg-slate-900 text-white rounded-xl p-3 shadow-2xl text-xs space-y-1.5 border border-slate-700 max-w-xs animate-in fade-in duration-100"
      >
        <div class="flex items-center justify-between gap-2 border-b border-slate-700/80 pb-1.5">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="font-black text-sm text-amber-300 truncate">{{ hoveredPoint.univName }}</span>
            <span
              v-if="hoveredPoint.academicYear"
              class="px-1.5 py-0.5 rounded text-10 font-bold bg-slate-800 text-slate-300 border border-slate-700 shrink-0"
            >
              {{ hoveredPoint.academicYear }}
            </span>
          </div>
          <span 
            :class="[
              'px-1.5 py-0.5 rounded text-10 font-black shrink-0',
              (hoveredPoint.markerType === 'wait_pass' || hoveredPoint.markerType === 'wait_fail' || hoveredPoint.markerType === 'wait_pending')
                ? 'bg-violet-600 text-white'
                : (hoveredPoint.markerType === 'wait_s1_pass' || hoveredPoint.markerType === 'wait_s1_fail')
                ? 'bg-indigo-900 text-white'
                : hoveredPoint.markerType === 'pass_stage1'
                ? 'bg-emerald-600 text-white'
                : (hoveredPoint.isPass ? 'bg-blue-500 text-white' : (hoveredPoint.isStage1Pass ? 'bg-emerald-600 text-white' : 'bg-rose-500 text-white'))
            ]"
          >
            {{ hoveredPoint.resultBadge || hoveredPoint.resultText }}
          </span>
        </div>
        <div class="space-y-0.5 text-slate-300 text-11">
          <div><strong class="text-white">모집단위:</strong> {{ hoveredPoint.dept || '-' }}</div>
          <div><strong class="text-white">전형명:</strong> {{ hoveredPoint.admissionMajorType }} {{ hoveredPoint.admissionDetailType ? `(${hoveredPoint.admissionDetailType})` : '' }}</div>
          <div><strong class="text-white">학생:</strong> {{ hoveredPoint.studentName }} ({{ hoveredPoint.classNum }}반 {{ hoveredPoint.studentNum }}번)</div>
          <div>
            <strong class="text-white">내신등급:</strong>
            <span class="font-bold text-amber-300 text-xs ml-1">{{ hoveredPoint.grade }}등급</span>
            <span v-if="hoveredPoint.wasConverted" class="text-10 text-slate-400 ml-1">
              ({{ hoveredPoint.targetSystem }}등급제 환산 · 원내신 {{ hoveredPoint.rawGrade }}등급)
            </span>
          </div>
          <div v-if="hoveredPoint.stage1">
            <strong class="text-white">1단계:</strong> 
            <span :class="hoveredPoint.stage1.includes('합격') ? 'text-amber-300 font-bold' : 'text-slate-300'">
              {{ hoveredPoint.stage1 }}
            </span>
          </div>
          <div v-if="hoveredPoint.finalStage">
            <strong class="text-white">최종단계:</strong> 
            <span :class="(hoveredPoint.markerType === 'wait_pass' || hoveredPoint.markerType === 'wait_fail') ? 'text-violet-300 font-bold' : ((hoveredPoint.markerType === 'wait_s1_pass' || hoveredPoint.markerType === 'wait_s1_fail') ? 'text-indigo-300 font-bold' : (hoveredPoint.markerType === 'pass_stage1' ? 'text-emerald-300 font-bold' : (hoveredPoint.isPass ? 'text-blue-300 font-bold' : 'text-rose-300')))">
              {{ hoveredPoint.finalStage }}
            </span>
          </div>
          <div v-if="hoveredPoint.registerStatus">
            <strong class="text-white">등록여부:</strong> 
            <span :class="hoveredPoint.registerStatus === 'Y' ? 'text-emerald-400 font-bold' : 'text-slate-400'">
              {{ hoveredPoint.registerStatus === 'Y' ? '최종 등록' : '미등록' }}
            </span>
          </div>
          <div v-if="hoveredPoint.candidateRank" class="text-sky-300">
            <strong>후보순위:</strong> {{ hoveredPoint.candidateRank }}
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Floating Interactive Tooltip (on mouseover university name) -->
    <Teleport to="body">
      <div
        v-if="hoveredUnivData && hoveredUnivData.stats"
        :style="univTooltipStyle"
        class="fixed z-50 pointer-events-none bg-slate-950/95 backdrop-blur-md text-white rounded-2xl p-4 shadow-2xl border border-slate-700/80 w-77.5 text-xs space-y-3 transition-opacity duration-150 animate-in fade-in select-none"
      >
        <!-- Top: University Name & Academic Year -->
        <div class="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-base shrink-0">🏛️</span>
            <span class="font-black text-sm text-amber-300 truncate">
              {{ hoveredUnivData.univName }}
            </span>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <span v-if="hoveredUnivData.stats.appliedFilterType" class="px-1.5 py-0.5 rounded text-10 font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30">
              {{ hoveredUnivData.stats.appliedFilterType }}
            </span>
            <span class="px-2 py-0.5 rounded-full text-10 font-extrabold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
              {{ chartYearBadgeLabel }}
            </span>
          </div>
        </div>

        <!-- Metric 1: 전체 최종 합격률 (최종합격 / 지원자) -->
        <div class="bg-slate-900/90 rounded-xl p-3 border border-slate-800 space-y-1.5">
          <div class="flex justify-between items-center">
            <span class="text-11 font-bold text-slate-300 flex items-center gap-1.5">
              <span class="w-2 h-2 rounded-full bg-blue-500 inline-block shrink-0"></span>
              <span>1. 전체 최종 합격률 (합불 입력 대비)</span>
            </span>
            <span class="text-base font-black text-blue-400 font-mono">
              {{ hoveredUnivData.stats.finalPassRate }}
            </span>
          </div>

          <div class="flex items-center justify-between text-11 text-slate-400">
            <span>최종합격 / 합불 입력:</span>
            <span class="font-bold text-white font-mono">
              <strong class="text-blue-400 font-black">{{ hoveredUnivData.stats.finalPassCount }}</strong>건 / {{ hoveredUnivData.stats.enteredCount ?? hoveredUnivData.stats.totalApplyCount }}건
            </span>
          </div>
          <div class="flex items-center justify-between text-11 text-slate-400">
            <span>입력률 (전체 지원 {{ hoveredUnivData.stats.totalApplyCount }}건):</span>
            <span class="font-bold text-amber-300 font-mono">{{ hoveredUnivData.stats.inputRate ?? '-' }}</span>
          </div>

          <!-- Progress Bar -->
          <div class="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div 
              class="bg-blue-500 h-full rounded-full transition-all duration-300"
              :style="{ width: hoveredUnivData.stats.finalPassRate !== '-' ? hoveredUnivData.stats.finalPassRate : '0%' }"
            ></div>
          </div>

          <div v-if="hoveredUnivData.stats.registeredCount > 0" class="text-10 text-slate-400 flex items-center justify-between pt-0.5">
            <span>실제 등록 인원:</span>
            <span class="font-bold text-emerald-400 font-mono">{{ hoveredUnivData.stats.registeredCount }}건 최종등록</span>
          </div>
        </div>

        <!-- Metric 2: 1차 합격자 중 최종 합격률 (최종합격 / 1차합격) -->
        <div class="bg-slate-900/90 rounded-xl p-3 border border-slate-800 space-y-1.5">
          <div class="flex justify-between items-center">
            <span class="text-11 font-bold text-slate-300 flex items-center gap-1.5">
              <span class="text-emerald-400 text-xs font-bold leading-none shrink-0">▲</span>
              <span>2. 1차 합격자 중 최종 합격률</span>
            </span>
            <span class="text-base font-black text-emerald-400 font-mono">
              {{ hoveredUnivData.stats.stage1ToFinalPassRate }}
            </span>
          </div>

          <template v-if="hoveredUnivData.stats.hasStage1Track">
            <div class="flex items-center justify-between text-11 text-slate-400">
              <span>최종합격 / 1차합격:</span>
              <span class="font-bold text-white font-mono">
                <strong class="text-emerald-400 font-black">{{ hoveredUnivData.stats.stage1FinalPassCount }}</strong>건 / {{ hoveredUnivData.stats.stage1PassCount }}건
              </span>
            </div>

            <!-- Progress Bar -->
            <div class="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
              <div 
                class="bg-emerald-500 h-full rounded-full transition-all duration-300"
                :style="{ width: (hoveredUnivData.stats.stage1ToFinalPassRate !== '-' && !hoveredUnivData.stats.stage1ToFinalPassRate.includes('없음')) ? hoveredUnivData.stats.stage1ToFinalPassRate : '0%' }"
              ></div>
            </div>

            <!-- Funnel Step Indicator (더 좋은 방법: 1단계 서류 통과율 요약) -->
            <div class="mt-1 pt-1.5 border-t border-slate-800/80 flex items-center justify-between text-10 text-slate-400">
              <span>💡 단계별 전형 1차(서류) 통과율:</span>
              <span class="font-bold text-slate-200 font-mono">
                {{ hoveredUnivData.stats.stage1PassCount }}건 / {{ hoveredUnivData.stats.stage1ApplyCount }}건 ({{ hoveredUnivData.stats.stage1PassRate }})
              </span>
            </div>
          </template>

          <template v-else>
            <div class="text-11 text-slate-400 italic py-1 text-center bg-slate-900/50 rounded-lg">
              1단계 선발 전형 없음 (일괄 합산 전형 위주)
            </div>
          </template>
        </div>

        <!-- Metric 3: 합격자 내신 등급 통계 (보조 지표) -->
        <div v-if="hoveredUnivData.stats.avgPassGrade" class="bg-indigo-950/40 rounded-xl p-2.5 border border-indigo-900/60 flex items-center justify-between text-11">
          <span class="text-indigo-300 font-bold">최종합격자 평균 내신:</span>
          <span class="font-black text-amber-300 font-mono">
            {{ hoveredUnivData.stats.avgPassGrade }}등급
            <span class="text-10 font-normal text-slate-400 ml-1">({{ hoveredUnivData.stats.minPassGrade }} ~ {{ hoveredUnivData.stats.maxPassGrade }})</span>
          </span>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { usePrintPage } from '../../../utils/printPage'
import { useLoginStore } from '../../../stores/loginStore.js'
import { useData } from '../../composables/useStatData'
import { isResultEntered } from '../../utils/passRate'
import { schoolName } from '../../../utils/schoolConfig'
import ScatterPlotGrid from './ScatterPlotGrid.vue'
import {
  getDefaultGradeSystemForYear,
  resolveScatterPointPosition,
  MULTI_YEAR_COLOR_PALETTES
} from '../../utils/gradeSystemConverter'

const auth = useLoginStore()

const { 
  applications, 
  selectedAcademicYear,
  selectedScope,
  loadPeriodData,
  isPrivacyMasked,
  selectedType,
  matchesTopFilters,
  selectedClass,
  selectedField,
  selectedMajorType,
  selectedRegion,
  searchKeyword
} = useData()

const displaySchoolName = computed(() => {
  return (schoolName.value && schoolName.value !== '우리학교') ? schoolName.value : '우리고등학교'
})

// View Mode: 'paginated' (20 per page) vs 'all' (continuous view)
const viewMode = ref('paginated')
const currentPage = ref(1)
const itemsPerPage = 20

// Search and Filters
const univSearchQuery = ref('')
// 전형 필터 = 위쪽 공통 필터의 '전형'(selectedType)과 같은 값 (이 탭에서는 위쪽 전형 칸을 숨김)
const filterAdmissionType = selectedType // ALL, 교과, 종합, 실기, 논술
const filterResult = ref('ALL') // ALL, PASS, STAGE1, FAIL
const showStage1Pass = ref(true) // 최종 결과 미확인 ▲ 표시 (1차 합격 초록 · 예비 보라, 끄면 숨김, 기본 켬)

// 내신 등급제 변환 (2027 이하: 디폴트 9등급 + '내신 5등급제 변환' / 2028 이상: 디폴트 5등급 + '내신 9등급제 변환')
const isGradeSystemConverted = ref(false)
const defaultGradeSystem = computed(() => getDefaultGradeSystemForYear(selectedAcademicYear.value))
const activeGradeSystem = computed(() => {
  if (!isGradeSystemConverted.value) return defaultGradeSystem.value
  return defaultGradeSystem.value === '9' ? '5' : '9'
})
const gradeToggleButtonLabel = computed(() => {
  return activeGradeSystem.value === '9' ? '내신 5등급제 변환' : '내신 9등급제 변환'
})

function toggleGradeSystemConversion() {
  isGradeSystemConverted.value = !isGradeSystemConverted.value
  currentPage.value = 1
}

// 페이지별 확대 상태: '' (전체) | 'top' 상위권 (9등급제 1~5등급[0%~50%], 5등급제 1~3등급[0%~50%])
//                    | 'low' 하위권 (9등급제 5~9등급[50%~100%], 5등급제 3~5등급[50%~100%])
const ZOOM_MODES = ['top', 'low']
const pageZoomMap = ref({})
const zoomRangeLabel = (mode) => {
  const five = activeGradeSystem.value === '5'
  if (mode === 'low') return five ? '3~5등급' : '5~9등급'
  return five ? '1~3등급' : '1~5등급'
}
const zoomButtonLabel = (mode) => (mode === 'low' ? '하위권 확대' : '상위권 확대')

function pageZoomOf(pageNum) {
  return pageZoomMap.value[pageNum] || ''
}

function togglePageZoom(pageNum, mode = 'top') {
  pageZoomMap.value = {
    ...pageZoomMap.value,
    [pageNum]: pageZoomMap.value[pageNum] === mode ? '' : mode
  }
}

// 최근 5개년 누적 & 표시 연도 선택 (디폴트는 현재 대입학년도만 표시)
const isLoadingMultiYear = ref(false)
const multiYearCache = ref({}) // { `${baseYear}_${scope}`: { years: string[], loadedYears: string[], apps: any[] } }
const selectedPlotYears = ref([String(selectedAcademicYear.value || '2027')])

const targetFiveYears = computed(() => {
  const base = Number(selectedAcademicYear.value || 2027)
  return [0, 1, 2, 3, 4].map(offset => String(base - offset))
})

const selectedYearSet = computed(() => new Set(selectedPlotYears.value))

const isMultiYearCumulative = computed(() => {
  const baseYear = String(selectedAcademicYear.value || '2027')
  return selectedPlotYears.value.length > 1 ||
    (selectedPlotYears.value.length === 1 && selectedPlotYears.value[0] !== baseYear)
})

const isAllFiveYearsMode = computed(() => {
  if (!currentMultiYearEntry.value) return false
  const loaded = currentMultiYearEntry.value.loadedYears || []
  const available = targetFiveYears.value.filter(y => loaded.includes(y))
  const target = available.length > 0 ? available : targetFiveYears.value
  return target.length > 0 && target.every(y => selectedYearSet.value.has(y)) && selectedPlotYears.value.length === target.length
})

async function fetchAppsForYearAndScope(yr, scope) {
  if (scope === 'ALL') {
    const [susi, jungsi] = await Promise.all([
      loadPeriodData(yr, '수시').catch(() => []),
      loadPeriodData(yr, '정시').catch(() => [])
    ])
    return [...(susi || []), ...(jungsi || [])]
  }
  if (scope.startsWith('JUNGSI')) {
    return await loadPeriodData(yr, '정시').catch(() => [])
  }
  return await loadPeriodData(yr, '수시').catch(() => [])
}

async function ensureMultiYearLoaded(force = false) {
  const baseYear = String(selectedAcademicYear.value || '2027')
  const scope = String(selectedScope.value || 'SUSI_ALL')
  const key = `${baseYear}_${scope}`
  if (!force && multiYearCache.value[key]) {
    return multiYearCache.value[key]
  }

  isLoadingMultiYear.value = true
  try {
    const years = targetFiveYears.value
    const pastYears = years.slice(1)
    const pastResults = await Promise.all(
      pastYears.map(yr => fetchAppsForYearAndScope(yr, scope))
    )

    const merged = []
    const loadedYears = []

    const baseApps = applications.value || []
    if (baseApps.length > 0) loadedYears.push(baseYear)
    for (const app of baseApps) {
      merged.push({ ...app, academicYear: baseYear })
    }

    pastYears.forEach((yr, idx) => {
      const list = pastResults[idx] || []
      if (list.length > 0) loadedYears.push(yr)
      for (const app of list) {
        merged.push({ ...app, academicYear: yr })
      }
    })

    multiYearCache.value[key] = {
      years,
      loadedYears,
      apps: merged
    }
    return multiYearCache.value[key]
  } finally {
    isLoadingMultiYear.value = false
  }
}

async function toggleMultiYearCumulative() {
  const baseYear = String(selectedAcademicYear.value || '2027')
  if (!isAllFiveYearsMode.value) {
    const entry = await ensureMultiYearLoaded()
    const available = (entry?.loadedYears && entry.loadedYears.length > 0)
      ? targetFiveYears.value.filter(y => entry.loadedYears.includes(y))
      : [...targetFiveYears.value]
    selectedPlotYears.value = available.length > 0 ? available : [baseYear]
    currentPage.value = 1
  } else {
    selectedPlotYears.value = [baseYear]
    currentPage.value = 1
  }
}

async function togglePlotYear(yrItem) {
  if (!yrItem || isLoadingMultiYear.value) return
  if (yrItem.hasDataKnown && !yrItem.hasData) return

  const baseYear = String(selectedAcademicYear.value || '2027')
  const yr = String(yrItem.year)
  const current = [...selectedPlotYears.value]
  const exists = current.includes(yr)

  if (exists) {
    if (current.length <= 1) return
    selectedPlotYears.value = current.filter(y => y !== yr)
    currentPage.value = 1
    return
  }

  if (yr !== baseYear && !currentMultiYearEntry.value) {
    const entry = await ensureMultiYearLoaded()
    if (entry && !entry.loadedYears.includes(yr)) {
      return
    }
  }

  selectedPlotYears.value = targetFiveYears.value.filter(y => y === yr || current.includes(y))
  currentPage.value = 1
}

watch(selectedAcademicYear, (newYear) => {
  isGradeSystemConverted.value = false
  selectedPlotYears.value = [String(newYear || '2027')]
  currentPage.value = 1
})

watch(selectedScope, () => {
  currentPage.value = 1
  if (isMultiYearCumulative.value) {
    ensureMultiYearLoaded()
  }
})

watch(applications, () => {
  // 현재 연도 원자료가 새로고침된 경우 누적 캐시 무효화
  multiYearCache.value = {}
  if (isMultiYearCumulative.value) {
    ensureMultiYearLoaded(true)
  }
})

const currentMultiYearEntry = computed(() => {
  const key = `${selectedAcademicYear.value}_${selectedScope.value}`
  return multiYearCache.value[key] || null
})

// 위쪽 공통 필터(학급·계열·전형·세부전형·지역·검색)를 지난 학년도 자료에도 같은 규칙으로 적용
const scatterSourceApplications = computed(() => {
  const baseYear = String(selectedAcademicYear.value || '2027')
  const activeSet = selectedYearSet.value
  const needsPastYears = Array.from(activeSet).some(y => y !== baseYear)

  if (needsPastYears && currentMultiYearEntry.value?.apps?.length) {
    return currentMultiYearEntry.value.apps.filter(app => activeSet.has(String(app.academicYear || baseYear)) && matchesTopFilters(app))
  }
  if (!activeSet.has(baseYear)) {
    return []
  }
  return (applications.value || []).filter(matchesTopFilters).map(app => ({ ...app, academicYear: baseYear }))
})

const multiYearLegendItems = computed(() => {
  const entry = currentMultiYearEntry.value
  const loadedSet = entry ? new Set(entry.loadedYears || []) : null
  const activeSet = selectedYearSet.value
  return targetFiveYears.value.map((yr, idx) => ({
    year: yr,
    color: MULTI_YEAR_COLOR_PALETTES.pass[idx] || MULTI_YEAR_COLOR_PALETTES.pass[4],
    hasDataKnown: !!entry,
    hasData: loadedSet ? loadedSet.has(yr) : true,
    isSelected: activeSet.has(yr)
  }))
})

const chartYearBadgeLabel = computed(() => {
  const years = [...selectedPlotYears.value].sort((a, b) => Number(a) - Number(b))
  if (years.length === 0) {
    return `${selectedAcademicYear.value}대입`
  }
  if (years.length === 1) {
    return `${years[0]}대입`
  }
  if (isAllFiveYearsMode.value) {
    const oldest = targetFiveYears.value[targetFiveYears.value.length - 1]
    const newest = targetFiveYears.value[0]
    return `${oldest}~${newest}대입 5개년 누적`
  }
  return `${years.join('·')}대입 (${years.length}개년)`
})

// Helper: Determine Pass, Stage 1 Pass, and Fail status
function evaluateResult(app) {
  const s1 = String(app.stage1 || '').trim()
  const isStage1Passed = (s1.includes('합격') || s1.includes('통과')) && !s1.includes('불합')

  const finalRes = String(app.finalStage || '').trim()
  const isFinalPass = (finalRes.includes('합격') || finalRes.includes('충원') || finalRes.includes('최초') || app.registerStatus === 'Y') && !finalRes.includes('불합')

  const isFinalFail = finalRes.includes('불합')
  // 1차 합격 후 최종 합격·불합격이 아직 없는 상태 (초록 ▲)
  const isStage1Pending = isStage1Passed && !isFinalPass && !isFinalFail

  // 예비 번호를 받은 뒤 결과 (후보순위가 있고 '후보순위없음'이 아님 + 최종 합격 또는 불합격이 확정된 경우)
  const rank = String(app.candidateRank || '').trim()
  const hasWaitNumber = rank !== '' && !rank.includes('없음')
  let waitCategory = null
  if (hasWaitNumber && (isFinalPass || isFinalFail)) {
    waitCategory = isFinalPass
      ? (isStage1Passed ? 'WAIT_S1_PASS' : 'WAIT_PASS')
      : (isStage1Passed ? 'WAIT_S1_FAIL' : 'WAIT_FAIL')
  }
  // 예비 번호만 받고 최종 결과가 아직 없는 상태 (보라 ▲)
  const isWaitPending = hasWaitNumber && !isStage1Passed && !isFinalPass && !isFinalFail

  return {
    waitCategory,
    isFinalPass,
    isStage1Pending,
    isWaitPending,
    isStage1Passed,
    isFail: !isFinalPass && !isStage1Pending && !isWaitPending
  }
}

const hasActiveFilters = computed(() => {
  return univSearchQuery.value.trim() !== '' ||
    filterAdmissionType.value !== 'ALL' ||
    filterResult.value !== 'ALL' ||
    !showStage1Pass.value
})

function resetScatterFilters() {
  univSearchQuery.value = ''
  filterAdmissionType.value = 'ALL'
  filterResult.value = 'ALL'
  showStage1Pass.value = true
  pageZoomMap.value = {}
  currentPage.value = 1
}

// 위쪽 공통 필터가 바뀌면 첫 쪽부터
watch([selectedClass, selectedField, selectedType, selectedMajorType, selectedRegion, searchKeyword], () => { currentPage.value = 1 })

// 1. Gather all unique university names from current source applications
const allUniversityNames = computed(() => {
  const set = new Set()
  scatterSourceApplications.value.forEach(app => {
    if (app.univName && app.univName.trim()) {
      set.add(app.univName.trim())
    }
  })
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ko'))
})

// 2. Filter university list based on search and filters
const filteredUnivNames = computed(() => {
  let list = allUniversityNames.value

  if (univSearchQuery.value.trim()) {
    const q = univSearchQuery.value.trim().toLowerCase()
    list = list.filter(u => u.toLowerCase().includes(q))
  }

  // If type or result filter is active, only show universities that have matching applications
  if (filterAdmissionType.value !== 'ALL' || filterResult.value !== 'ALL') {
    const univHasMatch = new Set()
    for (const app of scatterSourceApplications.value) {
      const uName = (app.univName || '').trim()
      if (!uName) continue
      if (filterAdmissionType.value !== 'ALL') {
        if (!app.admissionType || !app.admissionType.includes(filterAdmissionType.value)) continue
      }
      if (filterResult.value !== 'ALL') {
        const res = evaluateResult(app)
        if (filterResult.value === 'PASS' && !res.isFinalPass) continue
        if (filterResult.value === 'STAGE1' && !res.isStage1Pending) continue
        if (filterResult.value === 'FAIL' && !res.isFail) continue
        if (filterResult.value === 'WAIT_PENDING' ? !res.isWaitPending : (filterResult.value.startsWith('WAIT_') && res.waitCategory !== filterResult.value)) continue
      }
      univHasMatch.add(uName)
    }
    list = list.filter(u => univHasMatch.has(u))
  }

  return list
})

// Pagination Calculations
const totalPages = computed(() => {
  return Math.ceil(filteredUnivNames.value.length / itemsPerPage) || 1
})

const currentPageUnivs = computed(() => {
  const start = (currentPage.value - 1) * itemsPerPage
  return filteredUnivNames.value.slice(start, start + itemsPerPage)
})

const chunkedAllPages = computed(() => {
  const chunks = []
  for (let i = 0; i < filteredUnivNames.value.length; i += itemsPerPage) {
    chunks.push(filteredUnivNames.value.slice(i, i + itemsPerPage))
  }
  return chunks.length > 0 ? chunks : [[]]
})

const currentDisplayUnivRange = computed(() => {
  if (currentPageUnivs.value.length === 0) return ''
  const first = currentPageUnivs.value[0]
  const last = currentPageUnivs.value[currentPageUnivs.value.length - 1]
  return `${first} ~ ${last}`
})

function prevPage() {
  if (currentPage.value > 1) currentPage.value--
}

function nextPage() {
  if (currentPage.value < totalPages.value) currentPage.value++
}

// Summary Statistics for current filtered view
const currentFilteredApplications = computed(() => {
  const allowedUnivs = new Set(filteredUnivNames.value)
  return scatterSourceApplications.value.filter(app => {
    const uName = (app.univName || '').trim()
    if (!allowedUnivs.has(uName)) return false
    if (filterAdmissionType.value !== 'ALL') {
      if (!app.admissionType || !app.admissionType.includes(filterAdmissionType.value)) return false
    }
    if (filterResult.value !== 'ALL') {
      const res = evaluateResult(app)
      if (filterResult.value === 'PASS' && !res.isFinalPass) return false
      if (filterResult.value === 'STAGE1' && !res.isStage1Pending) return false
      if (filterResult.value === 'FAIL' && !res.isFail) return false
      if (filterResult.value === 'WAIT_PENDING' ? !res.isWaitPending : (filterResult.value.startsWith('WAIT_') && res.waitCategory !== filterResult.value)) return false
    }
    return true
  })
})

const totalPlotItemsCount = computed(() => currentFilteredApplications.value.length)

const totalDirectPassCount = computed(() => {
  return currentFilteredApplications.value.filter(app => {
    const r = evaluateResult(app)
    return r.isFinalPass && !r.isStage1Passed && !r.waitCategory
  }).length
})

const totalStage1FinalPassCount = computed(() => {
  return currentFilteredApplications.value.filter(app => {
    const r = evaluateResult(app)
    return r.isFinalPass && r.isStage1Passed && !r.waitCategory
  }).length
})

const totalStage1PassCount = computed(() => {
  return currentFilteredApplications.value.filter(app => { const r = evaluateResult(app); return r.isStage1Pending && !r.waitCategory }).length
})

const totalFailCount = computed(() => {
  return currentFilteredApplications.value.filter(app => { const r = evaluateResult(app); return r.isFail && !r.waitCategory }).length
})

// 예비 번호를 받은 뒤 결과 4종 (보라 ●/✕ · 남색 ●/✕)
const waitCount = (cat) => currentFilteredApplications.value.filter(app => evaluateResult(app).waitCategory === cat).length
const totalWaitPassCount = computed(() => waitCount('WAIT_PASS'))
const totalWaitFailCount = computed(() => waitCount('WAIT_FAIL'))
const totalWaitPendingCount = computed(() => currentFilteredApplications.value.filter(app => evaluateResult(app).isWaitPending).length)
const totalWaitS1PassCount = computed(() => waitCount('WAIT_S1_PASS'))
const totalWaitS1FailCount = computed(() => waitCount('WAIT_S1_FAIL'))

// Tooltip Management
const hoveredPoint = ref(null)

function handlePointHover(pointData) {
  hoveredPoint.value = pointData
}

// University Hover Tooltip Management
const hoveredUnivData = ref(null)

function getUnivAdmissionStats(univName) {
  if (!univName) return null
  const uName = univName.trim()

  // 해당 대학의 지원 건 (전형 필터가 적용되어 있다면 해당 전형 기준)
  const univApps = scatterSourceApplications.value.filter(app => {
    if ((app.univName || '').trim() !== uName) return false
    if (filterAdmissionType.value !== 'ALL') {
      if (!app.admissionType || !app.admissionType.includes(filterAdmissionType.value)) return false
    }
    return true
  })

  const totalApplyCount = univApps.length

  if (totalApplyCount === 0) {
    return {
      univName: uName,
      totalApplyCount: 0,
      finalPassCount: 0,
      finalPassRate: '0.0%',
      registeredCount: 0,
      hasStage1Track: false,
      stage1ApplyCount: 0,
      stage1PassCount: 0,
      stage1FinalPassCount: 0,
      stage1PassRate: '-',
      stage1ToFinalPassRate: '-',
      avgPassGrade: null,
      minPassGrade: null,
      maxPassGrade: null,
      appliedFilterType: filterAdmissionType.value !== 'ALL' ? filterAdmissionType.value : null
    }
  }

  let finalPassCount = 0
  let registeredCount = 0
  let stage1ApplyCount = 0
  let stage1PassCount = 0
  let stage1FinalPassCount = 0
  const passGrades = []

  for (const app of univApps) {
    const res = evaluateResult(app)

    if (res.isFinalPass) {
      finalPassCount++
      if (app.registerStatus === 'Y') {
        registeredCount++
      }
      const rawGrade = app.allSubjectGrade || app.score9Grade || app.mainSubjectGrade
      if (rawGrade != null && !isNaN(rawGrade)) {
        const appYear = String(app.academicYear || selectedAcademicYear.value || '2027')
        const pos = resolveScatterPointPosition(rawGrade, appYear, activeGradeSystem.value)
        if (pos) passGrades.push(pos.displayGrade)
      }
    }

    // 1단계 전형 여부 판정 (stage1 결과가 입력되어 있거나 1차 합격한 경우)
    const s1 = String(app.stage1 || '').trim()
    const hasS1 = (s1 !== '' && s1 !== '-' && s1 !== '해당없음') || res.isStage1Passed
    if (hasS1) {
      stage1ApplyCount++
    }

    if (res.isStage1Passed) {
      stage1PassCount++
      if (res.isFinalPass) {
        stage1FinalPassCount++
      }
    }
  }

  // 지표 1: 전체 최종 합격률 = 최종합격 / 합불이 입력된 지원 (미입력 제외)
  const enteredCount = univApps.filter(isResultEntered).length
  const finalPassRate = enteredCount > 0
    ? ((finalPassCount / enteredCount) * 100).toFixed(1) + '%'
    : '0.0%'
  const inputRate = totalApplyCount > 0
    ? ((enteredCount / totalApplyCount) * 100).toFixed(0) + '%'
    : '0%'

  // 지표 2: 1차 합격자 중 최종 합격자 비율 = 최종합격 / 1차합격
  const stage1ToFinalPassRate = stage1PassCount > 0
    ? ((stage1FinalPassCount / stage1PassCount) * 100).toFixed(1) + '%'
    : (stage1ApplyCount > 0 ? '0.0%' : '해당 전형 없음')

  // 지표 2 보조: 단계별 전형 1차(서류) 통과율 = 1차합격 / 1단계 지원자
  const stage1PassRate = stage1ApplyCount > 0
    ? ((stage1PassCount / stage1ApplyCount) * 100).toFixed(1) + '%'
    : '-'

  // 내신 평균 및 범위
  let avgPassGrade = null
  let minPassGrade = null
  let maxPassGrade = null
  if (passGrades.length > 0) {
    const sum = passGrades.reduce((acc, v) => acc + v, 0)
    avgPassGrade = (sum / passGrades.length).toFixed(2)
    minPassGrade = Math.min(...passGrades).toFixed(2)
    maxPassGrade = Math.max(...passGrades).toFixed(2)
  }

  return {
    univName: uName,
    totalApplyCount,
    finalPassCount,
    finalPassRate,
    enteredCount,
    inputRate,
    registeredCount,
    hasStage1Track: stage1ApplyCount > 0 || stage1PassCount > 0,
    stage1ApplyCount,
    stage1PassCount,
    stage1FinalPassCount,
    stage1PassRate,
    stage1ToFinalPassRate,
    avgPassGrade,
    minPassGrade,
    maxPassGrade,
    appliedFilterType: filterAdmissionType.value !== 'ALL' ? filterAdmissionType.value : null
  }
}

function handleUnivHover(data) {
  if (!data) {
    hoveredUnivData.value = null
    return
  }
  const stats = getUnivAdmissionStats(data.univName)
  hoveredUnivData.value = {
    ...data,
    stats
  }
}

const univTooltipStyle = computed(() => {
  if (!hoveredUnivData.value) return {}
  const x = hoveredUnivData.value.clientX + 16
  const y = hoveredUnivData.value.clientY - 20

  const tooltipWidth = 320
  const tooltipHeight = 280
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1200
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800

  let left = x
  let top = y

  if (x + tooltipWidth > viewportWidth - 20) {
    left = hoveredUnivData.value.clientX - tooltipWidth - 16
  }
  if (y + tooltipHeight > viewportHeight - 20) {
    top = Math.max(10, viewportHeight - tooltipHeight - 20)
  }

  return {
    left: `${Math.max(10, left)}px`,
    top: `${Math.max(10, top)}px`
  }
})

function triggerPrint() {
  window.print()
}

// 인쇄 용지: 이 화면이 떠 있는 동안만 (utils/printPage.js 설명 참고)
usePrintPage('A4 landscape', '15mm', { level: 1 })
</script>

<style scoped>
/* Print Styles for A4 Landscape */
@media print {

  .no-print {
    display: none !important;
  }

  .screen-scatter-wrap {
    display: none !important;
  }

  .print-only-container {
    display: block !important;
  }

  .print-page-a4-landscape {
    page-break-after: always;
    break-after: page;
    page-break-inside: avoid;
    break-inside: avoid;
    width: 100%;
    height: 180mm !important;
    max-height: 180mm !important;
    box-sizing: border-box !important;
    overflow: hidden !important;
    display: flex !important;
    flex-direction: column !important;
    justify-content: flex-start !important;
    padding: 0 !important;
    margin: 0 !important;
  }

  .print-page-header {
    text-align: center;
    margin-bottom: 2mm !important;
    flex-shrink: 0 !important;
  }

  .print-page-title {
    font-size: 15pt !important;
    font-weight: 900 !important;
    color: #111827 !important;
    margin: 0 !important;
    letter-spacing: -0.5px !important;
    line-height: 1.2 !important;
  }
}
</style>
