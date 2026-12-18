<template>
  <div class="py-8 px-4 sm:px-10 max-w-4xl">
    <!-- 페이지 헤더 -->
    <div class="mb-6">
      <p class="text-xs font-semibold mb-1 text-slate-500" style="color: #64748b; margin: 0 0 4px;">관리자</p>
      <h1 class="text-2xl font-bold text-slate-800" style="color: #1e293b; margin: 0;">시스템 설정</h1>
    </div>

    <div class="flex flex-col gap-6">
      <!-- 0. 학교 이름 설정 -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
          <span class="w-1 h-3 bg-blue-600 rounded-full"></span>
          학교 이름 설정
        </h2>
        <p class="text-xs text-slate-400 mb-4">
          시스템 헤더 및 메인 타이틀 상단에 표시될 학교 이름을 지정합니다.
        </p>
        <form @submit.prevent="saveSchoolName" class="flex gap-3 w-full">
          <input
            v-model="inputSchoolName"
            type="text"
            placeholder="예: 우리고 또는 우리고등학교"
            class="flex-1 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-400 text-slate-800 dark:text-white"
          />
          <button
            type="submit"
            :disabled="schoolNameLoading"
            class="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 border-none rounded-lg px-5 py-2.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            {{ schoolNameLoading ? "저장 중…" : "학교 이름 저장" }}
          </button>
        </form>
      </div>

      <!-- 0-2. 로그인 화면 시스템 명칭 설정 -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <div class="flex items-center justify-between gap-3 mb-2">
          <h2 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2 m-0">
            <span class="w-1 h-3 bg-blue-600 rounded-full"></span>
            로그인 화면 시스템 명칭 설정
          </h2>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
            대문 타이틀 연동
          </span>
        </div>
        <p class="text-xs text-slate-400 mb-3">
          처음 로그인 화면 중앙에 표시될 통합 시스템 명칭을 지정합니다. (기존의 길게 나열되던 개별 시스템명 대신 통일된 명칭으로 표시됩니다.)
        </p>

        <!-- 추천 이름 퀵 버튼들 -->
        <div class="flex flex-wrap items-center gap-1.5 mb-3">
          <span class="text-xs font-bold text-slate-500 mr-1">💡 추천 이름:</span>
          <button
            v-for="name in recommendedNames"
            :key="name"
            type="button"
            @click="applyRecommendedName(name)"
            class="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
            :class="{ 'bg-blue-600 text-white font-bold border-blue-600 hover:bg-blue-600 hover:text-white': inputLoginSystemName === name }"
          >
            {{ name }}
          </button>
        </div>

        <form @submit.prevent="handleSaveLoginSystemName" class="flex gap-3 w-full">
          <input
            v-model="inputLoginSystemName"
            type="text"
            required
            placeholder="예: 3학년 포털"
            class="flex-1 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-400 text-slate-800 dark:text-white font-semibold"
          />
          <button
            type="submit"
            :disabled="loginSystemNameLoading"
            class="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 border-none rounded-lg px-5 py-2.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            {{ loginSystemNameLoading ? '저장 중…' : '시스템 명칭 저장' }}
          </button>
        </form>

        <div class="mt-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
          <span class="font-bold text-blue-600">미리보기:</span>
          <span class="font-extrabold text-blue-700">[{{ inputSchoolName || '우리고등학교' }}]</span>
          <span class="font-black text-slate-900 dark:text-white text-sm">{{ inputLoginSystemName || '시스템 명칭 미설정' }}</span>
        </div>
      </div>

      <!-- 1. 학급 수 설정 (디폴트 11반) -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
          <span class="w-1 h-3 bg-blue-600 rounded-full"></span>
          3학년 학급 수 설정 (기본 11반)
        </h2>
        <p class="text-xs text-slate-400 mb-4">교사 화면의 '조회 학급 선택' 드롭다운에 표시될 3학년 학급 수(반 개수)를 지정합니다.</p>

        <form @submit.prevent="saveClassCount" class="flex gap-3 w-full">
          <div class="flex items-center gap-2 flex-1">
            <input
              v-model.number="classCount"
              type="number"
              min="1"
              max="30"
              required
              class="w-full text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-400 text-slate-800 dark:text-white"
            />
            <span class="text-sm text-slate-600 dark:text-slate-300 font-bold whitespace-nowrap">반</span>
          </div>
          <button
            type="submit"
            :disabled="classCountLoading"
            class="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 border-none rounded-lg px-5 py-2.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            {{ classCountLoading ? '저장 중…' : '학급 수 변경' }}
          </button>
        </form>
      </div>

      <!-- 1-2. 정보공시 재학생 수 설정 -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
          <span class="w-1 h-3 bg-blue-600 rounded-full"></span>
          정보공시 재학생 수 (% 인원제한 환산 기준)
        </h2>
        <p class="text-xs text-slate-400 mb-4">
          4월 1일 기준 학교 재학생 수(정보공시 자료)를 입력합니다.
          대학별 인원제한이 <strong>3%</strong>, <strong>11%</strong>처럼 퍼센트로 표시된 경우, 이 인원을 기준으로 계산합니다.<br>
          예: 재학생 수 325명, 인원제한 3% → 325 × 3% = 9.75 → <strong>10명</strong> (소수점 올림)
        </p>

        <form @submit.prevent="saveDisclosureCount" class="flex gap-3 w-full">
          <div class="flex items-center gap-2 flex-1">
            <input
              v-model.number="disclosureCount"
              type="number"
              min="1"
              max="9999"
              placeholder="예: 325"
              class="w-full text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-400 text-slate-800 dark:text-white"
            />
            <span class="text-sm text-slate-600 dark:text-slate-300 font-bold whitespace-nowrap">명</span>
          </div>
          <button
            type="submit"
            :disabled="disclosureCountLoading"
            class="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 border-none rounded-lg px-5 py-2.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            {{ disclosureCountLoading ? '저장 중…' : '저장' }}
          </button>
        </form>
        <p v-if="disclosureCount" class="text-xs text-slate-500 mt-2">
          현재 설정: <strong class="text-blue-600">{{ disclosureCount }}명</strong>
        </p>
        <p v-else class="text-xs text-amber-600 mt-2">
          ⚠️ 미설정 상태입니다. % 인원제한이 있는 경우 무제한으로 처리됩니다.
        </p>

        <!-- % 인원 동기화 버튼 -->
        <div class="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p class="text-xs text-slate-500 m-0 flex-1">
            재학생 수를 저장한 후, 아래 버튼으로 <strong>대학별 % 인원을 실제 명수로 재계산</strong>하여
            대학 설정 탭과 결과 보고서에 <strong>10명 (3%)</strong> 형식으로 표시됩니다.
          </p>
          <button
            type="button"
            :disabled="syncLoading || !disclosureCount"
            @click="doSyncPercentQuotas"
            class="text-xs font-bold text-white border-none rounded-lg px-5 py-2.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            :class="syncLoading || !disclosureCount ? 'bg-slate-300 cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-700'"
          >
            {{ syncLoading ? '재계산 중…' : '🔄 % 인원 재계산 동기화' }}
          </button>
        </div>
        <p v-if="syncResult" class="text-xs mt-2 whitespace-pre-line" :class="syncResult.startsWith('❌') ? 'text-red-600' : 'text-emerald-700'">{{ syncResult }}</p>
      </div>


      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
          <span class="w-1 h-3 bg-blue-600 rounded-full"></span>
          학생 회원가입 설정
        </h2>
        <p class="text-xs text-slate-400 mb-4">학생들이 가입할 때 인증을 위해 필요한 가입코드(registration code)를 지정합니다.</p>

        <form @submit.prevent="saveRegCode" class="flex gap-3 w-full">
          <input
            v-model="regCode"
            type="text"
            required
            placeholder="가입코드 입력"
            class="flex-1 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-400 text-slate-800 dark:text-white"
          />
          <button
            type="submit"
            :disabled="regCodeLoading"
            class="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 border-none rounded-lg px-5 py-2.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
          >
            {{ regCodeLoading ? '변경 중…' : '변경 적용' }}
          </button>
        </form>
      </div>

      <!-- 3-3. 수시 원서 접수 마감일 설정 (포기원 제출 마감 기준) -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
          <span class="w-1 h-3 bg-blue-600 rounded-full"></span>
          📅 수시 원서 접수 마감일 설정 (추천 포기원 제출 마감 기준)
        </h2>
        <p class="text-xs text-slate-400 mb-4">
          학생들이 학교장추천전형 포기 신청서(포기원)를 제출할 수 있는 <strong>수시 원서 접수 마감일(마지막 날)</strong>을 지정합니다.<br>
          설정한 마감일 자정(23:59:59)까지 학생 화면에서 추천 포기 신청 버튼이 활성화됩니다.
        </p>

        <form @submit.prevent="saveSusiApplyPeriod" class="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center w-full justify-between">
          <div class="flex items-center gap-2">
            <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">접수 시작일:</span>
            <input
              v-model="susiApplyStartDate"
              type="date"
              required
              class="text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-400 text-slate-800 dark:text-white"
            />
          </div>

          <span class="text-slate-400 font-bold text-center hidden sm:inline">~</span>

          <div class="flex items-center gap-2">
            <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">접수 마감일:</span>
            <input
              v-model="susiApplyEndDate"
              type="date"
              required
              class="text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-400 text-slate-800 dark:text-white"
            />
          </div>

          <button
            type="submit"
            :disabled="susiPeriodLoading"
            class="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 border-none rounded-lg px-5 py-2.5 cursor-pointer transition-colors whitespace-nowrap sm:ml-auto shrink-0"
          >
            {{ susiPeriodLoading ? '저장 중…' : '기간 저장' }}
          </button>
        </form>

        <p v-if="susiApplyEndDate" class="text-xs text-slate-500 mt-3">
          현재 설정 마감일: <strong class="text-blue-600 dark:text-blue-400">{{ susiApplyStartDate ? `${susiApplyStartDate} ~ ` : '' }}{{ susiApplyEndDate }}</strong>
          <span v-if="susiPeriodStatus === 'ACTIVE'" class="ml-2 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            🟢 원서접수 진행 중 (마감 전)
          </span>
          <span v-else-if="susiPeriodStatus === 'WAITING'" class="ml-2 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
            ⏳ 시작 전 (대기 중)
          </span>
          <span v-else class="ml-2 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
            🔒 원서접수 마감 (접수 종료)
          </span>
        </p>
        <p v-else class="text-xs text-amber-600 mt-3">
          ⚠️ 수시 원서 접수 마감일이 설정되지 않았습니다. (미설정 시 수시접수가 상시 가능합니다)
        </p>
      </div>

      <!-- 3-4. 정시 원서 접수 일정 설정 (농어촌 추천 시스템 재오픈 기준) -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
          <span class="w-1 h-3 bg-emerald-600 rounded-full"></span>
          📅 정시 원서 접수 일정 설정 (농어촌 추천 시스템 재오픈 기준)
        </h2>
        <p class="text-xs text-slate-400 mb-4">
          정시 원서 접수 기간을 설정합니다. 설정된 <strong>정시 접수 시작일 15일 전부터 마감일까지</strong> 농어촌 추천 시스템이 자동으로 재오픈됩니다.
        </p>

        <form @submit.prevent="saveJungsiApplyPeriod" class="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center w-full justify-between">
          <div class="flex items-center gap-2">
            <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">정시 시작일:</span>
            <input
              v-model="jungsiApplyStartDate"
              type="date"
              class="text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-400 text-slate-800 dark:text-white"
            />
          </div>

          <span class="text-slate-400 font-bold text-center hidden sm:inline">~</span>

          <div class="flex items-center gap-2">
            <span class="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">정시 마감일:</span>
            <input
              v-model="jungsiApplyEndDate"
              type="date"
              class="text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-400 text-slate-800 dark:text-white"
            />
          </div>

          <button
            type="submit"
            :disabled="jungsiPeriodLoading"
            class="text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 border-none rounded-lg px-5 py-2.5 cursor-pointer transition-colors whitespace-nowrap sm:ml-auto shrink-0"
          >
            {{ jungsiPeriodLoading ? '저장 중…' : '기간 저장' }}
          </button>
        </form>

        <p v-if="jungsiApplyStartDate && jungsiApplyEndDate" class="text-xs text-slate-500 mt-3">
          현재 정시 일정: <strong class="text-emerald-600 dark:text-emerald-400">{{ jungsiApplyStartDate }} ~ {{ jungsiApplyEndDate }}</strong>
          <span class="ml-2 text-slate-400 text-[11px]">
            (시작일 15일 전인 {{ calculate15DaysBefore(jungsiApplyStartDate) }}부터 자동 오픈)
          </span>
        </p>
      </div>

      <!-- 3-5. 구글 스프레드시트 DB 연동 설정 -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
          <span class="w-1 h-3 bg-emerald-600 rounded-full"></span>
          구글 스프레드시트 DB 연동 설정
        </h2>
        <p class="text-xs text-slate-400 mb-4">
          구글 스프레드시트의 <strong>시트 ID</strong>(URL 중 <code>/d/<b>[시트ID]</b>/edit</code> 부분)를 등록하면, 엑셀 파일 없이도 구글 시트 데이터로 DB를 실시간 구성/동기화할 수 있습니다.<br>
          ※ 구글 시트 공유 설정이 <strong>'링크가 있는 모든 사용자에게 공개 (웹에 게시 또는 링크 보기 가능)'</strong>로 되어 있어야 합니다.
        </p>

        <div class="space-y-4">
          <!-- 1. 학교장 추천 전형 구글 시트 ID -->
          <div class="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200/80 dark:border-slate-700 space-y-3">
            <label class="block text-xs font-bold text-slate-800 dark:text-slate-200">
              1) 학교장 추천자 선발 전형 구글 시트 ID 
            </label>
            <div class="flex gap-2">
              <input
                v-model="googleSheetPrincipalId"
                type="text"
                :placeholder="hasGoogleSheetPrincipalId ? '저장된 ID (마스킹됨)' : 'ID 입력 (예: 1BxiMVs...)'"
                class="flex-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-400 text-slate-800 dark:text-white"
              />
              <button
                type="button"
                v-if="hasGoogleSheetPrincipalId || realGoogleSheetPrincipalId"
                @click="toggleShowPrincipalId"
                class="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                {{ showPrincipalId ? '숨김' : '보기' }}
              </button>
              <button
                @click="saveGoogleSheetPrincipalId"
                :disabled="googleSheetPrincipalLoading"
                class="text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg px-3.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                {{ googleSheetPrincipalLoading ? '저장 중…' : 'ID 저장' }}
              </button>
              <button
                @click="syncGoogleSheetPrincipal"
                :disabled="syncPrincipalLoading || (!googleSheetPrincipalId.trim() && !realGoogleSheetPrincipalId)"
                class="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 border-none rounded-lg px-4 cursor-pointer transition-colors whitespace-nowrap flex items-center gap-1"
              >
                <span>🔄</span>
                <span>{{ syncPrincipalLoading ? '동기화 중…' : '학교장 전형 DB 동기화' }}</span>
              </button>
            </div>
            <div class="pt-2 border-t border-slate-200/60 dark:border-slate-800">
              <TrackXlsxUploadPanel kind="principal" />
            </div>
          </div>

          <!-- 2. 농어촌 및 기회균형 구글 시트 ID -->
          <div class="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200/80 dark:border-slate-700 space-y-3">
            <label class="block text-xs font-bold text-slate-800 dark:text-slate-200">
              2) 농어촌 및 기회균형 전형 구글 시트 ID 
            </label>
            <div class="flex gap-2">
              <input
                v-model="googleSheetRuralId"
                type="text"
                :placeholder="hasGoogleSheetRuralId ? '저장된 ID (마스킹됨)' : 'ID 입력 (예: 1CyiNWs...)'"
                class="flex-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-400 text-slate-800 dark:text-white"
              />
              <button
                type="button"
                v-if="hasGoogleSheetRuralId || realGoogleSheetRuralId"
                @click="toggleShowRuralId"
                class="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                {{ showRuralId ? '숨김' : '보기' }}
              </button>
              <button
                @click="saveGoogleSheetRuralId"
                :disabled="googleSheetRuralLoading"
                class="text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg px-3.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                {{ googleSheetRuralLoading ? '저장 중…' : 'ID 저장' }}
              </button>
              <button
                @click="syncGoogleSheetRural"
                :disabled="syncRuralLoading || (!googleSheetRuralId.trim() && !realGoogleSheetRuralId)"
                class="text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 border-none rounded-lg px-4 cursor-pointer transition-colors whitespace-nowrap flex items-center gap-1"
              >
                <span>🔄</span>
                <span>{{ syncRuralLoading ? '동기화 중…' : '농어촌 전형 DB 동기화' }}</span>
              </button>
            </div>
            <div class="pt-2 border-t border-slate-200/60 dark:border-slate-800">
              <TrackXlsxUploadPanel kind="rural" />
            </div>
          </div>

          <!-- 3. 대교협 수시 지원 및 모의고사 성적 구글 시트 ID (꼼스탯 통계) -->
          <div class="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200/80 dark:border-slate-700 space-y-3">
            <div class="flex items-center justify-between">
              <label class="block text-xs font-bold text-slate-800 dark:text-slate-200">
                3) 대교협 수시 지원 및 모의고사 성적 구글 시트 ID (수시 및 모의고사 통계 분석 시스템)
              </label>
              <a
                v-if="realGoogleSheetKcueId"
                :href="`https://docs.google.com/spreadsheets/d/${realGoogleSheetKcueId}/edit`"
                target="_blank"
                class="text-xs text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 font-semibold flex items-center gap-1 hover:underline"
              >
                <span>🔗 시트 바로 열기</span>
              </a>
            </div>
            <p class="text-[11px] text-slate-500 m-0 leading-relaxed">
              시트 ID 또는 전체 URL을 입력하면 자동으로 ID만 추출하여 안전하게 저장됩니다. (등록 시 교사/관리자 포털의 통계 메뉴가 활성화됩니다)
            </p>
            
            <!-- 통합 시트 탭 구조 안내 -->
            <div class="p-2.5 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/60 text-[11px] text-indigo-900 dark:text-indigo-200 space-y-1">
              <div class="font-bold flex items-center gap-1">
                <span>📑</span>
                <span>단일 구글 시트 탭(Tab) 통합 관리 시스템</span>
              </div>
              <p class="m-0 text-slate-600 dark:text-slate-300 leading-normal">
                대입학년도마다 별도의 시트 파일을 만들지 않고 <strong>본 구글 시트 1개</strong> 안에 시트 탭(
                <code class="px-1 py-0.2 bg-white dark:bg-slate-800 rounded font-mono font-bold text-indigo-600 dark:text-indigo-300">2027수시</code>, 
                <code class="px-1 py-0.2 bg-white dark:bg-slate-800 rounded font-mono font-bold text-indigo-600 dark:text-indigo-300">2027모의결과</code>, 
                <code class="px-1 py-0.2 bg-white dark:bg-slate-800 rounded font-mono font-bold text-indigo-600 dark:text-indigo-300">2027모의가채점</code>, 
                <code class="px-1 py-0.2 bg-white dark:bg-slate-800 rounded font-mono font-bold text-indigo-600 dark:text-indigo-300">2026수시</code>, 
                <code class="px-1 py-0.2 bg-white dark:bg-slate-800 rounded font-mono font-bold text-emerald-600 dark:text-emerald-300">2027통계</code> 등)을 추가하여 모든 학년도와 모의고사 자료를 하나로 통합 관리합니다.
              </p>
            </div>

            <KcueXlsxUploadPanel />

            <!-- 모의결과·가채점·등급컷·수능최저·충족률·전송자료 (구글 시트 대신 xlsx) -->
            <KcueSheetFilesPanel />

            <div class="flex gap-2">
              <input
                v-model="googleSheetKcueId"
                type="text"
                :placeholder="hasGoogleSheetKcueId ? '저장된 ID (마스킹됨)' : 'ID 또는 전체 시트 URL 입력 (예: 1hkgi-WKdbh...)'"
                class="flex-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-400 text-slate-800 dark:text-white"
              />
              <button
                type="button"
                v-if="hasGoogleSheetKcueId || realGoogleSheetKcueId"
                @click="toggleShowKcueId"
                class="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                {{ showKcueId ? '숨김' : '보기' }}
              </button>
              <button
                @click="saveGoogleSheetKcueId"
                :disabled="googleSheetKcueLoading"
                class="text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 border-none rounded-lg px-4 cursor-pointer transition-colors whitespace-nowrap"
              >
                {{ googleSheetKcueLoading ? '저장 중…' : 'ID 저장' }}
              </button>
            </div>
            <p class="text-[11px] text-amber-700 dark:text-amber-400 m-0 leading-relaxed">
              ⚠️ <strong>시트 ID 구분 필수:</strong> 배포용 암호화 시트 ID(<code>1U5Vnx...</code>)가 아니라, <strong>원본 대교협/모의고사 성적 시트 ID(<code>1hkgi-WKdbh_cIK1Ctzv3BBxqKLe50DCKAT8cmT9wbWg</code>)</strong>를 등록하셔야 모의고사 성적 원자료가 올바른 원본 시트의 [2027모의결과] 탭에 적재됩니다.
            </p>

            <!-- 수시 통계 데이터 출처 (구글 시트 / Supabase) -->
            <div class="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span class="text-[11.5px] font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1">
                  <span>🗄️</span>
                  <span>수시 통계 데이터 출처</span>
                </span>
                <div class="inline-flex p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                  <button
                    v-for="opt in [{ v: 'sheet', t: '구글 시트 (기존)' }, { v: 'supabase', t: 'Supabase (합불 입력 반영)' }]"
                    :key="opt.v"
                    type="button"
                    :disabled="kcueStatSourceSaving"
                    @click="changeKcueStatSource(opt.v)"
                    :class="[
                      'px-3 py-1.5 rounded-md text-[11px] font-bold transition-all cursor-pointer',
                      kcueStatSource === opt.v ? 'bg-white dark:bg-slate-700 text-rose-700 dark:text-rose-300 shadow-sm' : 'text-slate-500'
                    ]"
                  >{{ opt.t }}</button>
                </div>
              </div>
              <p class="text-[11px] text-slate-500 m-0 leading-relaxed">
                <strong>Supabase</strong>를 고르면 꼼스탯의 수시 통계(올해·지난 학년도)를 Supabase에서 읽습니다. 학생·교사가 입력한 합불, 전문대·졸업생 지원이 반영되며
                Secret 링크(학교 관리자·합격자 간단 통계)에도 적용됩니다. Supabase에서 읽지 못하면 자동으로 구글 시트를 사용합니다.
                모의고사·수능최저 등 나머지 자료는 계속 구글 시트에서 읽습니다.
              </p>
            </div>

            <!-- 모의고사 성적 실시간 쓰기 연동용 GAS Web App URL (선택사항) -->
            <div class="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span class="text-[11.5px] font-bold text-indigo-700 dark:text-indigo-400 flex items-center gap-1">
                  <span>⚡</span>
                  <span>모의고사 성적 원격 자동 적재용 Web App URL (선택사항)</span>
                </span>
                <div class="flex items-center gap-2">
                  <a
                    v-if="realGoogleSheetKcueGasUrl"
                    :href="realGoogleSheetKcueGasUrl"
                    target="_blank"
                    class="text-[11px] text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 font-semibold flex items-center gap-1 hover:underline"
                  >
                    <span>🔗 웹앱 응답 확인</span>
                  </a>
                  <span class="text-[10px] text-slate-400">등록 시 1클릭 원격 자동 저장 활성화</span>
                </div>
              </div>
              <p class="text-[10.5px] text-slate-500 m-0 leading-relaxed">
                원본 구글 시트의 [확장 프로그램] ➔ [Apps Script]에서 웹 앱으로 배포한 URL(<code>https://script.google.com/macros/s/.../exec</code>)을 입력하고 저장하세요.
              </p>
              <div class="flex gap-2">
                <input
                  v-model="googleSheetKcueGasUrl"
                  type="text"
                  @focus="handleKcueGasFocus"
                  @blur="handleKcueGasBlur"
                  :placeholder="hasGoogleSheetKcueGasUrl ? '저장된 Web App URL (클릭하여 새로 입력)' : 'https://script.google.com/macros/s/.../exec'"
                  class="flex-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 text-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  v-if="hasGoogleSheetKcueGasUrl"
                  @click="toggleShowKcueGasUrl"
                  class="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  :title="showKcueGasUrl ? 'URL 마스킹' : '전체 URL 보기'"
                >
                  {{ showKcueGasUrl ? '🙈 숨김' : '👁️ 전체보기' }}
                </button>
                <button
                  @click="saveGoogleSheetKcueGasUrl"
                  :disabled="googleSheetKcueGasLoading"
                  class="text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 border-none rounded-lg px-4 cursor-pointer transition-colors whitespace-nowrap shadow-2xs"
                >
                  {{ googleSheetKcueGasLoading ? '저장 중…' : 'URL 저장' }}
                </button>
              </div>
            </div>
          </div>

          <!-- 4. 2027 대입 일정 구글 스프레드시트 ID (로그인 화면 캘린더 연동) -->
          <div class="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200/80 dark:border-slate-700 space-y-3">
            <div class="flex items-center justify-between">
              <label class="block text-xs font-bold text-slate-800 dark:text-slate-200">
                4) 2027 대입 일정 구글 스프레드시트 ID (로그인 화면 캘린더 연동) <span class="text-rose-500 font-extrabold">*필수</span>
              </label>
              <a
                v-if="realAdmissionSheetId"
                :href="`https://docs.google.com/spreadsheets/d/${realAdmissionSheetId}/edit`"
                target="_blank"
                class="text-xs text-blue-600 hover:text-blue-800 dark:text-blue-400 font-semibold flex items-center gap-1 hover:underline"
              >
                <span>🔗 시트 바로 열기</span>
              </a>
            </div>
            <p class="text-[11px] text-slate-500 m-0">
              주요일정·원서접수마감·4년제일정·전문대일정(A열: 대입학년도 2027 등) 및 학사일정(A열: 학사년도 2026 등) 총 5개 시트 탭이 포함된 구글 시트 ID 또는 전체 URL을 등록합니다.
            </p>
            <div class="flex gap-2">
              <input
                v-model="admissionSheetIdInput"
                type="text"
                :placeholder="hasAdmissionSheetId ? '저장된 ID (마스킹됨)' : 'ID 또는 전체 시트 URL 입력 (필수)'"
                class="flex-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-400 text-slate-800 dark:text-white"
              />
              <button
                type="button"
                v-if="hasAdmissionSheetId || realAdmissionSheetId"
                @click="toggleShowAdmissionSheetId"
                class="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                {{ showAdmissionSheetId ? '숨김' : '보기' }}
              </button>
              <button
                @click="handleSaveAdmissionSheetId"
                :disabled="admissionSheetLoading"
                class="text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 border-none rounded-lg px-4 cursor-pointer transition-colors whitespace-nowrap"
              >
                {{ admissionSheetLoading ? '저장 중…' : 'ID 저장' }}
              </button>
              <button
                @click="handleRefreshAdmissionData"
                :disabled="admissionRefreshLoading"
                class="text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg px-3.5 cursor-pointer transition-colors whitespace-nowrap flex items-center gap-1"
              >
                <span>🔄</span>
                <span>{{ admissionRefreshLoading ? '동기화 중…' : '캘린더 즉시 갱신' }}</span>
              </button>
            </div>
          </div>

          <!-- 5. 학년 출석관리 구글 스프레드시트 ID -->
          <div class="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200/80 dark:border-slate-700 space-y-3">
            <div class="flex items-center justify-between">
              <label class="block text-xs font-bold text-slate-800 dark:text-slate-200">
                5) 학년 출석관리 구글 스프레드시트 ID (고3 선택과목 · 원적학급 출석부) <span class="text-rose-500 font-extrabold">*필수</span>
              </label>
              <a
                v-if="realGoogleSheetRollbookId"
                :href="`https://docs.google.com/spreadsheets/d/${realGoogleSheetRollbookId}/edit`"
                target="_blank"
                class="text-xs text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 font-semibold flex items-center gap-1 hover:underline"
              >
                <span>🔗 시트 바로 열기</span>
              </a>
            </div>
            <p class="text-[11px] text-slate-500 m-0 leading-relaxed">
              출석관리 구글 시트 ID 또는 전체 URL을 입력하면 자동으로 ID만 추출하여 안전하게 저장됩니다.
            </p>
            <div class="flex gap-2">
              <input
                v-model="googleSheetRollbookId"
                type="text"
                :placeholder="hasGoogleSheetRollbookId ? '저장된 ID (마스킹됨)' : 'ID 또는 전체 시트 URL 입력 (필수)'"
                class="flex-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-400 text-slate-800 dark:text-white"
              />
              <button
                type="button"
                v-if="hasGoogleSheetRollbookId || realGoogleSheetRollbookId"
                @click="toggleShowRollbookId"
                class="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                {{ showRollbookId ? '숨김' : '보기' }}
              </button>
              <button
                @click="saveGoogleSheetRollbookId"
                :disabled="googleSheetRollbookLoading"
                class="text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 border-none rounded-lg px-4 cursor-pointer transition-colors whitespace-nowrap"
              >
                {{ googleSheetRollbookLoading ? '저장 중…' : 'ID 저장' }}
              </button>
            </div>

            <!-- 시트 실시간 쓰기 연동용 GAS Web App URL (선택사항) -->
            <div class="pt-2 border-t border-slate-200/60 dark:border-slate-800 space-y-1.5">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-1">
                <span class="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                  <span>⚡</span>
                  <span>실시간 시트 쓰기 연동용 GAS Web App URL (선택사항)</span>
                </span>
                <div class="flex items-center gap-2">
                  <a
                    v-if="realGoogleSheetRollbookGasUrl"
                    :href="realGoogleSheetRollbookGasUrl"
                    target="_blank"
                    class="text-[11px] text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 font-semibold flex items-center gap-1 hover:underline"
                  >
                    <span>🔗 웹앱 응답 확인</span>
                  </a>
                  <span class="text-[10px] text-slate-400">구글 시트 '출결기록' 탭에 실시간 저장이 필요할 때 입력</span>
                </div>
              </div>
              <div class="flex gap-2">
                <input
                  v-model="googleSheetRollbookGasUrl"
                  type="text"
                  @focus="handleRollbookGasFocus"
                  @blur="handleRollbookGasBlur"
                  :placeholder="hasGoogleSheetRollbookGasUrl ? '저장된 Web App URL (클릭하여 새로 입력)' : 'https://script.google.com/macros/s/.../exec'"
                  class="flex-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 text-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  v-if="hasGoogleSheetRollbookGasUrl"
                  @click="toggleShowRollbookGasUrl"
                  class="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  :title="showRollbookGasUrl ? 'URL 마스킹' : '전체 URL 보기'"
                >
                  {{ showRollbookGasUrl ? '🙈 숨김' : '👁️ 전체보기' }}
                </button>
                <button
                  @click="saveGoogleSheetRollbookGasUrl"
                  :disabled="googleSheetRollbookGasLoading"
                  class="text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg px-3.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  {{ googleSheetRollbookGasLoading ? '저장 중…' : 'URL 저장' }}
                </button>
              </div>
            </div>

            <!-- 결석계 PDF·서명 이미지 저장용 구글 드라이브 폴더 (학교별) -->
            <div class="pt-2 border-t border-slate-200/60 dark:border-slate-800 space-y-1.5">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-1">
                <span class="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                  <span>📁</span>
                  <span>결석계·서명 저장 구글 드라이브 폴더 ID</span>
                </span>
                <span class="text-[10px] text-slate-400">폴더 ID 또는 폴더 주소를 붙여넣으세요 (GAS 실행 계정이 쓰기 가능한 폴더)</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label v-for="f in [
                    { key: 'folder', title: '결석계 PDF 저장 폴더' },
                    { key: 'parent', title: '학부모 서명 이미지 폴더' },
                    { key: 'student', title: '학생 서명 이미지 폴더' }
                  ]" :key="f.key" class="flex flex-col gap-1 min-w-0">
                  <span class="text-[11px] font-semibold text-slate-600 dark:text-slate-400">{{ f.title }}</span>
                  <input v-model="rollbookDriveFolders[f.key]" type="text" :placeholder="`${f.title} ID 또는 주소`"
                    class="text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 text-slate-800 dark:text-white" />
                </label>
              </div>
              <div class="flex justify-end">
                <button
                  @click="saveRollbookDriveFolders"
                  :disabled="rollbookDriveFoldersLoading"
                  class="text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg px-3.5 py-1.5 cursor-pointer transition-colors whitespace-nowrap"
                >
                  {{ rollbookDriveFoldersLoading ? '저장 중…' : '폴더 저장' }}
                </button>
              </div>
            </div>

            <!-- 연간 학교장허가 교외체험학습 허용일수 설정 -->
            <div class="pt-3 border-t border-slate-200/60 dark:border-slate-800 space-y-1.5">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span class="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                  <span>🎒</span>
                  <span>연간 교외체험학습 허용일수 (출석 통계 기준)</span>
                </span>
                <span class="text-[10px] text-slate-400">학교 규정에 맞게 0.5일 단위로 지정 가능 (기본값: 20일)</span>
              </div>
              <div class="flex items-center gap-2">
                <input
                  v-model="experienceLimitDaysInput"
                  type="number"
                  min="1"
                  max="365"
                  step="0.5"
                  class="w-28 text-xs font-bold font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 text-slate-800 dark:text-white text-right"
                />
                <span class="text-xs font-semibold text-slate-600 dark:text-slate-300">일 / 학년도</span>
                <button
                  type="button"
                  @click="saveRollbookExperienceLimitDays"
                  :disabled="experienceLimitLoading"
                  class="text-xs font-bold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-50 border-none rounded-lg px-3.5 py-2 cursor-pointer transition-colors whitespace-nowrap ml-auto"
                >
                  {{ experienceLimitLoading ? '저장 중…' : '허용일수 저장' }}
                </button>
              </div>
            </div>

            <!-- 연간 학사일정 일수(수업일수) 설정 -->
            <div class="pt-3 border-t border-slate-200/60 dark:border-slate-800 space-y-1.5">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span class="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                  <span>📅</span>
                  <span>연간 학사일정 일수 (수업일수 · 유급 기준)</span>
                </span>
                <span class="text-[10px] text-slate-400">1/3 초과 결석 유급 기준 계산 (예: 190일 → 63일 허용, 64일 유급)</span>
              </div>
              <div class="flex items-center flex-wrap gap-2">
                <input
                  v-model="academicDaysInput"
                  type="number"
                  min="1"
                  max="365"
                  step="1"
                  class="w-28 text-xs font-bold font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 text-slate-800 dark:text-white text-right"
                />
                <span class="text-xs font-semibold text-slate-600 dark:text-slate-300">일 / 학년도</span>
                <span class="text-[11px] font-bold px-2 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200">
                  허용 {{ Math.floor((Number(academicDaysInput) || 190) / 3) }}일 · 유급 {{ Math.floor((Number(academicDaysInput) || 190) / 3) + 1 }}일↑
                </span>
                <button
                  type="button"
                  @click="saveRollbookAcademicDays"
                  :disabled="academicDaysLoading"
                  class="text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 border-none rounded-lg px-3.5 py-2 cursor-pointer transition-colors whitespace-nowrap ml-auto"
                >
                  {{ academicDaysLoading ? '저장 중…' : '학사일수 저장' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 3-6. 성적 분석용 AI 연동 설정 (Google Gemini API) -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <div class="flex items-center justify-between gap-2 mb-2">
          <h2 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2 m-0">
            <span class="w-1 h-3 bg-purple-600 rounded-full"></span>
            <span>✨ 성적 분석용 AI 연동 설정 (Gemini API)</span>
          </h2>
          <span v-if="hasGeminiKey" class="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
            <span>✓</span>
            <span>API 연동됨</span>
          </span>
          <span v-else class="text-[11px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-full">
            미연동 (동적 알고리즘 모드)
          </span>
        </div>
        <p class="text-xs text-slate-400 mb-4 leading-relaxed">
          전국연합학력평가 및 모의평가 성적 분석, 학년별 학력 비교 심층 진단을 수행할 <strong>Google Gemini API Key</strong>를 설정합니다.<br>
          ※ Google AI Studio(<a href="https://aistudio.google.com/" target="_blank" class="text-indigo-500 hover:underline">aistudio.google.com</a>)에서 무료 API 키를 발급받아 입력하시면 즉시 연동됩니다.
        </p>

        <form @submit.prevent="handleSaveGeminiKey" class="space-y-3">
          <div class="flex flex-col lg:flex-row gap-2.5 w-full">
            <input
              v-model="geminiKeyInput"
              :type="showGeminiKey ? 'text' : 'password'"
              :placeholder="hasGeminiKey ? '저장된 API Key (클릭하여 새로 입력 가능)' : 'AIzaSy... (Gemini API Key 입력)'"
              class="flex-1 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-purple-400 text-slate-800 dark:text-white"
            />
            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                v-if="hasGeminiKey"
                @click="showGeminiKey = !showGeminiKey"
                class="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                {{ showGeminiKey ? '숨김' : '보기' }}
              </button>
              <button
                type="submit"
                :disabled="geminiLoading"
                class="text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 disabled:opacity-50 border-none rounded-lg px-4 py-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                {{ geminiLoading ? '저장 중…' : 'API Key 저장' }}
              </button>
              <button
                type="button"
                @click="handleFetchGeminiModels(false)"
                :disabled="isFetchingModels || (!hasGeminiKey && !geminiKeyInput.trim())"
                class="text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-lg px-3 py-2 cursor-pointer transition-colors whitespace-nowrap flex items-center gap-1"
                title="API 키로 사용 가능한 최신 Gemini 모델 목록을 자동 검색하여 드롭다운을 갱신합니다."
              >
                <span v-if="isFetchingModels" class="animate-spin text-xs">🔄</span>
                <span v-else>🔍</span>
                <span>{{ isFetchingModels ? '모델 검색 중…' : '모델선택' }}</span>
              </button>
              <select
                v-model="selectedGeminiModel"
                @change="handleGeminiModelChange"
                class="text-xs font-semibold bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded-lg pl-3 pr-8 py-2 min-w-67.5 text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-400 cursor-pointer shadow-2xs"
                title="사용할 Gemini AI 모델을 선택합니다."
              >
                <option v-for="m in geminiAvailableModels" :key="m.id" :value="m.id">
                  {{ m.label }}
                </option>
              </select>
              <button
                type="button"
                @click="handleTestGeminiKey"
                :disabled="geminiTestLoading"
                class="text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-lg px-3 py-2 cursor-pointer transition-colors whitespace-nowrap flex items-center gap-1"
              >
                <span>{{ geminiTestLoading ? '테스트 중…' : '⚡ 연결 테스트' }}</span>
              </button>
              <button
                type="button"
                v-if="hasGeminiKey"
                @click="handleDeleteGeminiKey"
                :disabled="geminiLoading"
                class="text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg px-3 py-2 cursor-pointer transition-colors whitespace-nowrap"
                title="API Key 삭제"
              >
                삭제
              </button>
            </div>
          </div>
          <div v-if="geminiTestResult" class="text-xs mt-1 font-semibold flex items-center gap-1.5" :class="geminiTestResult.success ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'">
            <span>{{ geminiTestResult.success ? '✓' : '⚠️' }}</span>
            <span>{{ geminiTestResult.message }}</span>
          </div>
        </form>
      </div>

      <!-- 3-7. 대입통계시스템 전체 AI 심층 분석 일괄 생성·갱신 (Gemini AI Engine) -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
          <h2 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2 m-0">
            <span class="w-1 h-3 bg-linear-to-b from-purple-600 to-indigo-600 rounded-full"></span>
            <span>✨ 대입통계시스템 전체 AI 심층 분석 일괄 생성·갱신</span>
          </h2>
          <div class="flex items-center gap-2">
            <span v-if="comprehensiveAiReportState?.analyzedAt && aiIncompleteSectionLabels.length > 0" class="text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-800 flex items-center gap-1" :title="'이번 사이클 남은 주제: ' + aiIncompleteSectionLabels.join(', ') + ' (버튼을 누르면 이어서 진행)'">
              <span>⏸️</span>
              <span>사이클 진행 중 {{ COMPREHENSIVE_AI_SECTIONS.length - aiIncompleteSectionLabels.length }}/{{ COMPREHENSIVE_AI_SECTIONS.length }} · {{ aiIncompleteSectionLabels[0] }}부터 이어서 ({{ comprehensiveAiReportState.analyzedAt }} 갱신)</span>
            </span>
            <span v-else-if="comprehensiveAiReportState?.analyzedAt" class="text-[11px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/40 px-2.5 py-0.5 rounded-full border border-purple-200 dark:border-purple-800 flex items-center gap-1">
              <span>✨</span>
              <span>AI 분석 완료 ({{ comprehensiveAiReportState.analyzedAt }} 갱신)</span>
            </span>
            <span v-else class="text-[11px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-full" title="저장된 AI 분석이 없어, 각 화면에는 실제 데이터로 자동 계산한 진단 문구가 표시되고 있습니다.">
              AI 분석 미생성 (자동 진단 문구 표시 중)
            </span>
          </div>
        </div>
        <p class="text-xs text-slate-400 mb-4 leading-relaxed">
          Google Gemini AI 엔진을 통해 대입통계시스템 전체의 <strong>수시 지원 및 합격 빅데이터, 5개 주요 대학 그룹(SKY/중경외시/수도권/지거국/특수목적대), 내신 1~9등급대별 합격 패턴, 고3 vs 저학년(고1·고2) 학력 비교 진단, 5대 대입 성공 전략</strong>을 일괄 심층 분석하여 Supabase DB에 영구 저장합니다.<br>
          ※ 여기서 실행하면 대입 통계, 대학 그룹별 분석, 성적대별 경향, 학년별 성적비교, 학부모 상담 등 <strong>시스템 전체 화면에 일괄 자동 적용</strong>됩니다.
        </p>

        <!-- 분석 대상 대입 학년도 선택 & 실행 버튼 영역 -->
        <div class="bg-slate-50 dark:bg-slate-900/60 rounded-xl p-4 border border-slate-200 dark:border-slate-700 space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <label class="text-xs font-bold text-slate-700 dark:text-slate-300 shrink-0">분석 대상 학년도:</label>
              <select
                v-model="aiTargetAcademicYear"
                @change="handleAiTargetYearChange"
                class="text-xs font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg pl-3 pr-8 py-2 min-w-37.5 text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-400 cursor-pointer shadow-2xs"
              >
                <option v-for="yr in aiAvailableYears" :key="yr" :value="yr">
                  {{ yr }}학년도 대입
                </option>
              </select>
              <span class="text-[11px] text-slate-400 font-mono">
                (선택 모델: <code>{{ selectedGeminiModel || 'gemini-3.8-flash' }}</code>)
              </span>
            </div>

            <div class="flex items-center gap-2">
              <button
                type="button"
                @click="handleGenerateAllStatAiReport"
                :disabled="isGeneratingAllAi || !hasGeminiKey"
                class="text-xs font-bold text-white bg-linear-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 disabled:opacity-50 border-none rounded-lg px-4 py-2 cursor-pointer transition-all shadow-sm flex items-center gap-1.5 whitespace-nowrap"
                :title="!hasGeminiKey ? '위에서 Gemini API Key를 먼저 저장해 주세요.' : '선택 학년도 전체 대입 통계 AI 심층 분석 일괄 생성'"
              >
                <span v-if="isGeneratingAllAi" class="animate-spin text-sm">🔄</span>
                <span v-else>✨</span>
                <span>{{ isGeneratingAllAi ? (allAiProgressMessage || '전체 통계 AI 심층 분석 중… (6개 주제를 하나씩 생성·저장)') : (aiIncompleteSectionLabels.length > 0 ? `▶ ${aiIncompleteSectionLabels[0]}부터 이어서 진행` : (comprehensiveAiReportState ? '✨ 전체 대입통계 AI 분석 재갱신' : '✨ 전체 대입통계 AI 심층 분석 실행 및 DB 저장')) }}</span>
              </button>
            </div>
          </div>

          <!-- 현재 저장된 리포트 요약 프리뷰 -->
          <div v-if="comprehensiveAiReportState?.overallSummary" class="pt-3 border-t border-slate-200 dark:border-slate-700 text-xs">
            <div class="flex items-center justify-between font-bold text-slate-700 dark:text-slate-300 mb-1">
              <span class="flex items-center gap-1.5">
                <span>📋</span>
                <span>{{ aiTargetAcademicYear }}학년도 AI 종합 총평 미리보기</span>
              </span>
              <span class="text-[10px] text-slate-400 font-mono">
                모델: {{ comprehensiveAiReportState.model || selectedGeminiModel || 'gemini-3.8-flash' }}
              </span>
            </div>
            <p class="text-xs text-slate-600 dark:text-slate-400 leading-relaxed m-0 bg-white dark:bg-slate-800 p-3 rounded-lg border border-slate-200/80 dark:border-slate-700">
              {{ comprehensiveAiReportState.overallSummary }}
            </p>
          </div>
        </div>
      </div>

      <!-- 4. 전형요소 등록 후 세부 수정 허용 (테스트/수정 모드) -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
        <div class="flex items-center justify-between gap-4">
          <div>
            <h2 class="text-base font-bold text-slate-800 dark:text-white mb-1 flex items-center gap-2">
              <span class="w-1 h-3 bg-blue-600 rounded-full"></span>
              전형요소 등록 후 세부 수정 허용 (테스트/수정 모드)
            </h2>
            <p class="text-xs text-slate-400">
              전형요소를 생성한 후에도 이름, 만점 배점, 산출 방식, 탐색 방향 등 세부 옵션을 자유롭게 수정할 수 있도록 허용합니다. (테스트 기간 권장)
            </p>
          </div>
          <button
            type="button"
            @click="toggleAllowAreaEdit"
            :disabled="areaEditLoading"
            class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none"
            :class="allowAreaEdit ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'"
          >
            <span
              class="pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out"
              :class="allowAreaEdit ? 'translate-x-5' : 'translate-x-0'"
            />
          </button>
        </div>
      </div>

      <!-- 4-2. 포털 대문 서비스 모듈 관리 (박스 형태 카드 모음) -->
      <div class="bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 rounded-2xl p-6 shadow-sm">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-4 border-b border-slate-100 dark:border-slate-700">
          <div>
            <h2 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <span class="w-1.5 h-4 bg-indigo-600 rounded-full"></span>
              포털 대문 서비스 모듈 관리 (ggomsuite 통합 관리)
            </h2>
            <p class="text-xs text-slate-400 mt-1">
              각 기능의 포털 대문(카드) 노출 여부와 서비스별 운영 기간(시작일시~종료일시)을 박스 카드로 한눈에 관리합니다.
            </p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              :disabled="saveModulesLoading"
              @click="handleSaveSuiteModules"
              class="text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-4 py-2 rounded-lg transition-colors cursor-pointer border-none shadow-xs flex items-center gap-1.5"
            >
              <span>{{ saveModulesLoading ? '저장 중…' : '💾 대문 설정 및 일정 저장' }}</span>
            </button>
          </div>
        </div>

        <!-- 드래그앤드롭 안내 -->
        <div class="mb-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/40 px-3.5 py-2 rounded-xl border border-slate-200/70 dark:border-slate-800">
          <span class="flex items-center gap-1.5 font-medium">
            <GripVertical :size="14" class="text-indigo-500" />
            <span><strong>순서 변경:</strong> 카드를 마우스로 드래그앤드롭하여 원하는 순서로 재배치할 수 있으며, 대문 화면에 동일한 순서로 즉시 반영됩니다.</span>
          </span>
          <span class="text-[11px] text-slate-400 font-semibold shrink-0 ml-2">총 {{ suiteModules.length }}개 모듈</span>
        </div>

        <!-- 모듈 박스 카드 그리드 (2열 드래그앤드롭) -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            v-for="(m, index) in suiteModules"
            :key="m.id"
            draggable="true"
            @dragstart="onModuleDragStart($event, index)"
            @dragover="onModuleDragOver($event, index)"
            @dragleave="onModuleDragLeave($event, index)"
            @drop="onModuleDrop($event, index)"
            @dragend="onModuleDragEnd"
            :class="[
              'rounded-xl border p-4.5 flex flex-col justify-between transition-all duration-200 shadow-2xs select-none cursor-grab active:cursor-grabbing',
              draggedModuleIndex === index ? 'opacity-35 scale-[0.98] border-indigo-400 ring-2 ring-indigo-200 dark:ring-indigo-900' : '',
              dragOverModuleIndex === index && draggedModuleIndex !== index ? 'border-indigo-500 ring-2 ring-indigo-400 bg-indigo-50/30 dark:bg-indigo-950/20' : '',
              m.isEnabled
                ? 'bg-white dark:bg-slate-800/90 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                : 'bg-slate-50/70 dark:bg-slate-900/40 border-slate-200/60 opacity-60'
            ]"
          >
            <div>
              <!-- 상단 헤더: 드래그 핸들 + 순서 배지 + 카테고리 + 아이콘 + 타이틀 + 토글 -->
              <div class="flex items-center justify-between gap-2 mb-3">
                <div class="flex items-center gap-2 min-w-0">
                  <div
                    class="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 p-0.5 rounded transition-colors"
                    title="드래그하여 순서 변경"
                  >
                    <GripVertical :size="16" />
                  </div>
                  <div
                    class="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm shrink-0"
                    :class="getModuleThemeClasses(m).iconBox"
                  >
                    <component :is="iconMap[m.id] || Grid" :size="17" />
                  </div>
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <span class="text-[10px] font-black px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                        #{{ index + 1 }}
                      </span>
                      <span class="text-[10px] font-bold px-1.5 py-0.5 rounded" :class="getModuleThemeClasses(m).categoryBadge">
                        {{ m.category }}
                      </span>
                    </div>
                    <h3 class="text-sm font-bold text-slate-900 dark:text-white m-0 leading-tight mt-0.5 truncate">
                      {{ m.name }}
                    </h3>
                  </div>
                </div>

                <!-- 대문 노출 토글 스위치 -->
                <div class="flex items-center gap-1.5 shrink-0">
                  <span class="text-[11px] font-bold" :class="m.isEnabled ? 'text-indigo-600' : 'text-slate-400'">
                    {{ m.isEnabled ? '노출' : '숨김' }}
                  </span>
                  <button
                    type="button"
                    @click="toggleModuleEnabled(m)"
                    class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none"
                    :class="m.isEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'"
                  >
                    <span
                      class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out"
                      :class="m.isEnabled ? 'translate-x-4' : 'translate-x-0'"
                    />
                  </button>
                </div>
              </div>

              <!-- 서비스 설명 -->
              <p class="text-xs text-slate-500 dark:text-slate-400 mb-3 line-clamp-2 leading-relaxed">
                {{ m.description }}
              </p>

              <!-- 대상 사용자 그룹 선택 (5개 그룹: 학생, 졸업생, 학부모, 교사, 관리자) -->
              <div class="mb-3 p-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-900/30 border border-slate-100 dark:border-slate-800">
                <div class="text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>👥 대문 표시 대상 그룹:</span>
                  <span class="text-[10px] text-slate-400 font-normal">선택된 그룹에만 노출</span>
                </div>
                <div class="flex flex-wrap items-center gap-1.5">
                  <button
                    v-for="grp in targetGroupOptions"
                    :key="grp.key"
                    type="button"
                    :disabled="grp.disabled"
                    @click="toggleModuleGroup(m, grp.key)"
                    :title="grp.disabled ? (grp.tooltip || '준비 중') : ''"
                    class="text-[11px] px-2 py-0.5 rounded-md font-semibold transition-all border flex items-center gap-1 cursor-pointer"
                    :class="[
                      grp.disabled
                        ? 'opacity-40 cursor-not-allowed bg-slate-100 text-slate-400 border-slate-200 select-none'
                        : (m.targetRoles && m.targetRoles.includes(grp.key)
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-bold shadow-2xs'
                            : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-700')
                    ]"
                  >
                    <span v-if="m.targetRoles && m.targetRoles.includes(grp.key) && !grp.disabled" class="text-indigo-600">✓</span>
                    <span>{{ grp.label }}</span>
                    <span v-if="grp.disabled" class="text-[9px] bg-slate-200 text-slate-500 px-1 rounded font-normal">준비중</span>
                  </button>
                </div>
              </div>

              <!-- 일정 스케줄 설정 박스 -->
              <div class="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800 space-y-2.5">
                <div class="flex items-center justify-between">
                  <label class="flex items-center gap-1.5 cursor-pointer select-none text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <input type="checkbox" v-model="m.alwaysOpen" class="rounded text-indigo-600" />
                    <span>상시 운영 (기간 제한 없음)</span>
                  </label>
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border" :class="getModuleStatusInfo(m).badgeClass">
                    {{ getModuleStatusInfo(m).label }}
                  </span>
                </div>

                <!-- 시작일시 / 종료일시 (상시 운영이 아닐 때만 노출) -->
                <div v-if="!m.alwaysOpen" class="space-y-1.5 pt-2 border-t border-slate-200/60 dark:border-slate-800">
                  <div class="flex items-center gap-2">
                    <span class="text-[11px] font-medium text-slate-500 w-12 shrink-0">시작일시:</span>
                    <input
                      type="datetime-local"
                      v-model="m.startAt"
                      class="flex-1 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-1.5 focus:outline-none focus:ring-1 focus:ring-indigo-400"
                    />
                  </div>
                  <div class="flex items-center gap-2">
                    <span class="text-[11px] font-medium text-slate-500 w-12 shrink-0">종료일시:</span>
                    <input
                      type="datetime-local"
                      v-model="m.endAt"
                      class="flex-1 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md p-1.5 focus:outline-none focus:ring-1 focus:ring-indigo-400"
                    />
                  </div>
                </div>
              </div>

              <!-- ☕ 꼼스카 전용: 스터디카페 이름 (비워 두면 '꼼스카') -->
              <div
                v-if="m.id === 'sca'"
                class="mt-3 p-3 rounded-xl border bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800"
              >
                <div class="flex items-center justify-between mb-1.5">
                  <span class="text-xs font-bold text-amber-900 dark:text-amber-200">☕ 스터디카페 이름</span>
                  <span v-if="scaCafeNameSaving" class="text-[10px] text-amber-700">저장 중…</span>
                  <span v-else-if="scaCafeNameSaved" class="text-[10px] font-bold text-emerald-600">✓ 저장됨</span>
                </div>
                <input
                  type="text"
                  :value="m.extraConfig?.cafeName || ''"
                  :placeholder="`비워 두면 '${DEFAULT_SCA_CAFE_NAME}'로 표시됩니다 (예: 청람재)`"
                  maxlength="20"
                  draggable="false"
                  @keydown.enter="$event.target.blur()"
                  @blur="saveScaCafeName(m, $event.target.value)"
                  class="w-full text-sm font-semibold bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-700 rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-amber-400"
                />
                <p class="text-[10px] text-amber-800/80 dark:text-amber-300/80 mt-1.5 leading-relaxed">
                  대문 제목, 꼼스카 화면 상단, 서약서·감독 명부에 표시됩니다. 입력 후 Enter 또는 다른 곳을 클릭하면 저장됩니다.
                </p>

                <!-- 로그인 화면 아래 대문 노출 토글 (기본: 숨김) -->
                <div class="mt-3 pt-2.5 border-t border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <div class="text-xs font-bold text-amber-900 dark:text-amber-200">🔐 로그인 화면 아래 대문</div>
                    <div class="text-[10px] text-amber-800/80 dark:text-amber-300/80 leading-snug">
                      로그인 카드 아래에 '{{ m.extraConfig?.cafeName || DEFAULT_SCA_CAFE_NAME }}' 바로가기를 표시합니다.
                    </div>
                  </div>
                  <div class="flex items-center gap-1.5 shrink-0">
                    <span class="text-[11px] font-bold" :class="m.extraConfig?.showOnLoginPage ? 'text-amber-700' : 'text-slate-400'">
                      {{ m.extraConfig?.showOnLoginPage ? '노출' : '숨김' }}
                    </span>
                    <button
                      type="button"
                      @click="toggleScaLoginGate(m)"
                      class="relative w-9 h-5 rounded-full transition-colors border-none cursor-pointer shrink-0"
                      :class="m.extraConfig?.showOnLoginPage ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'"
                      :title="m.extraConfig?.showOnLoginPage ? '로그인 화면에서 숨기기' : '로그인 화면에 노출하기'"
                    >
                      <span
                        class="absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                        :class="m.extraConfig?.showOnLoginPage ? 'translate-x-4' : 'translate-x-0'"
                      ></span>
                    </button>
                  </div>
                </div>
              </div>

              <!-- 🔑 학교 관리자 Secret 접속경로 (비밀번호 없는 임시 게스트 열람) -->
              <div
                v-if="m.id !== 'sca'"
                class="mt-3 p-3 rounded-xl border transition-all"
                :class="m.secretAccessEnabled
                  ? (isSecretExpired(m) 
                      ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800 ring-1 ring-rose-300/40 shadow-xs'
                      : 'bg-amber-50/80 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800 ring-1 ring-amber-300/40 shadow-xs')
                  : 'bg-slate-50 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800'"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span class="text-sm">🔑</span>
                    <span class="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                      {{ m.id === 'kcue_result' ? '학생 합불 입력 Secret 접속경로' : '학교 관리자 Secret 접속경로' }}
                    </span>
                    <span class="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold shrink-0">
                      ID: {{ MODULE_CODE_MAP[m.id] || m.id }}
                    </span>
                    <span
                      class="text-[10px] font-extrabold px-1.5 py-0.2 rounded-full border shrink-0"
                      :class="m.secretAccessEnabled
                        ? (isSecretExpired(m)
                            ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/50 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-900/50 dark:text-amber-300')
                        : 'bg-slate-100 text-slate-500 border-slate-300 dark:bg-slate-800 dark:text-slate-400'"
                    >
                      {{ m.secretAccessEnabled ? (isSecretExpired(m) ? '⚠️ 만료됨' : `🔓 열림 (${getSecretDdayLabel(m)})`) : '🔒 닫힘 (차단)' }}
                    </span>
                  </div>

                  <!-- 토글 스위치 -->
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      @click.stop="toggleSecretAccess(m)"
                      class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none"
                      :class="m.secretAccessEnabled ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'"
                      :title="m.secretAccessEnabled ? 'Secret 접속경로 닫기' : 'Secret 접속경로 열기'"
                    >
                      <span
                        class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out"
                        :class="m.secretAccessEnabled ? 'translate-x-4' : 'translate-x-0'"
                      />
                    </button>
                  </div>
                </div>

                <!-- 열림 상태일 때: 유효 날짜 지정, 전용 Secret URL 및 복사 버튼 -->
                <div v-if="m.secretAccessEnabled" class="mt-2.5 pt-2 border-t border-amber-200/80 dark:border-amber-800/50 space-y-2">
                  <!-- 만료일자 설정 & 빠른 프리셋 버튼 -->
                  <div class="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-amber-100/60 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-800/60 text-xs">
                    <div class="flex items-center gap-1.5 text-amber-950 dark:text-amber-100 font-semibold">
                      <span>📅</span>
                      <span>접속 유효 만료일:</span>
                      <input
                        type="date"
                        :min="todayIsoDate"
                        :value="m.secretAccessExpireDate || todayIsoDate"
                        @change="handleSecretExpireDateChange(m, $event.target.value)"
                        class="px-2 py-0.5 text-xs font-bold font-mono rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-2xs focus:outline-none focus:ring-1 focus:ring-amber-500 cursor-pointer"
                      />
                      <span class="text-[11px] font-normal text-amber-800 dark:text-amber-300">23:59까지</span>
                    </div>

                    <!-- 퀵 프리셋 버튼 -->
                    <div class="flex items-center gap-1 shrink-0">
                      <span class="text-[10px] text-amber-800 dark:text-amber-300 mr-0.5">빠른 지정:</span>
                      <button
                        type="button"
                        @click.stop="setPresetExpireDate(m, 0)"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-amber-300 dark:border-amber-700 hover:bg-amber-200 bg-white dark:bg-slate-800 text-amber-900 dark:text-amber-200 transition-colors cursor-pointer"
                        :class="{ 'bg-amber-600! text-white! border-amber-700!': m.secretAccessExpireDate === todayIsoDate }"
                      >
                        오늘까지
                      </button>
                      <button
                        type="button"
                        @click.stop="setPresetExpireDate(m, 1)"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-amber-300 dark:border-amber-700 hover:bg-amber-200 bg-white dark:bg-slate-800 text-amber-900 dark:text-amber-200 transition-colors cursor-pointer"
                        :class="{ 'bg-amber-600! text-white! border-amber-700!': m.secretAccessExpireDate === getNextDayIsoDate(1) }"
                      >
                        내일(+1일)
                      </button>
                      <button
                        type="button"
                        @click.stop="setPresetExpireDate(m, 2)"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-amber-300 dark:border-amber-700 hover:bg-amber-200 bg-white dark:bg-slate-800 text-amber-900 dark:text-amber-200 transition-colors cursor-pointer"
                        :class="{ 'bg-amber-600! text-white! border-amber-700!': m.secretAccessExpireDate === getNextDayIsoDate(2) }"
                      >
                        모레(+2일)
                      </button>
                      <button
                        type="button"
                        @click.stop="setPresetExpireDate(m, 6)"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-amber-300 dark:border-amber-700 hover:bg-amber-200 bg-white dark:bg-slate-800 text-amber-900 dark:text-amber-200 transition-colors cursor-pointer"
                        :class="{ 'bg-amber-600! text-white! border-amber-700!': m.secretAccessExpireDate === getNextDayIsoDate(6) }"
                      >
                        7일간
                      </button>
                    </div>
                  </div>

                  <!-- 만료 경고 배너 (만료된 경우) -->
                  <div v-if="isSecretExpired(m)" class="p-2 rounded bg-rose-100 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-[11px] text-rose-900 dark:text-rose-200 flex items-center justify-between gap-2">
                    <div class="flex items-center gap-1.5">
                      <span>⚠️</span>
                      <strong>설정된 유효 만료일({{ m.secretAccessExpireDate }})이 경과하여 접속이 차단되었습니다.</strong>
                    </div>
                    <button
                      type="button"
                      @click.stop="setPresetExpireDate(m, 1)"
                      class="px-2 py-0.5 text-[10px] font-bold rounded bg-rose-600 hover:bg-rose-700 text-white cursor-pointer border-none"
                    >
                      내일까지로 연장
                    </button>
                  </div>

                  <!-- URL 입력창 & 복사 버튼 -->
                  <div class="flex items-center gap-1.5">
                    <input
                      type="text"
                      readonly
                      :value="moduleSecretUrls[m.id] || '암호화 링크 생성 중...'"
                      class="flex-1 text-[11px] font-mono bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded px-2 py-1 text-slate-800 dark:text-slate-200 select-all focus:outline-none"
                    />
                    <button
                      type="button"
                      @click.stop="copySecretUrl(m)"
                      class="shrink-0 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white transition-colors cursor-pointer border-none shadow-2xs flex items-center gap-1"
                    >
                      <span>📋</span>
                      <span>URL 복사</span>
                    </button>
                  </div>

                  <div class="flex items-center justify-between text-[10px] text-amber-900 dark:text-amber-200/90 leading-relaxed">
                    <span v-if="m.id === 'kcue_result'">💡 <strong>{{ m.secretAccessExpireDate || '지정일' }} 23:59까지</strong> 열리는 학생용 링크입니다. 링크에는 아무 정보도 없고, 학생이 <strong>학번 + 본인 전화번호 전체</strong>를 입력해 서버 확인을 통과해야 자기 지원 내역만 보입니다.</span>
                    <span v-else>💡 <strong>{{ m.secretAccessExpireDate || '지정일' }} 23:59까지 유효한 AES 암호화 토큰</strong>이 적용된 링크입니다 (성명 마스킹 <code>**동</code> 영구 보호).</span>
                    <span v-if="m.secretAccessDate" class="text-amber-700 font-mono font-semibold">발급: {{ m.secretAccessDate }}</span>
                  </div>
                </div>

                <div v-else class="mt-1">
                  <p class="text-[10px] text-slate-400 m-0 leading-relaxed">
                    {{ m.id === 'kcue_result' ? '현재 학생용 링크가 닫혀 있습니다. 합격 발표 기간에 토글을 켜고 기간을 정한 뒤 링크를 학생들에게 보내면, 학생이 스마트폰에서 학번과 전화번호로 본인 확인 후 합불을 입력합니다.' : '현재 게스트 접속이 차단되어 있습니다. 학교 관리자에게 임시 열람을 제공할 때 토글을 켜면 원하는 유효 날짜를 정해 안전한 AES 암호화 링크를 생성할 수 있습니다.' }}
                  </p>
                </div>
              </div>

              <!-- 👩‍🏫 교과교사 Secret 접속경로 (학년 출석관리 모듈 전용: 로그인 없이 학기/학년도 내내 고정 접속) -->
              <div
                v-if="m.id === 'rollbook'"
                class="mt-2.5 p-3 rounded-xl border transition-all"
                :class="m.teacherSecretAccessEnabled
                  ? (isTeacherSecretExpired(m)
                      ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800 ring-1 ring-rose-300/40 shadow-xs'
                      : 'bg-teal-50/80 dark:bg-teal-950/20 border-teal-300 dark:border-teal-800 ring-1 ring-teal-300/40 shadow-xs')
                  : 'bg-slate-50 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800'"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span class="text-sm">👩‍🏫</span>
                    <span class="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                      교과교사 Secret 접속경로
                    </span>
                    <span class="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold shrink-0">
                      ID: {{ MODULE_CODE_MAP['rollbook_teacher'] || 'rt' }}
                    </span>
                    <span
                      class="text-[10px] font-extrabold px-1.5 py-0.2 rounded-full border shrink-0"
                      :class="m.teacherSecretAccessEnabled
                        ? (isTeacherSecretExpired(m)
                            ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/50 dark:text-rose-300'
                            : 'bg-teal-100 text-teal-900 border-teal-300 dark:bg-teal-900/50 dark:text-teal-300')
                        : 'bg-slate-100 text-slate-500 border-slate-300 dark:bg-slate-800 dark:text-slate-400'"
                    >
                      {{ m.teacherSecretAccessEnabled ? (isTeacherSecretExpired(m) ? '⚠️ 만료됨' : `🔓 열림 (${m.teacherSecretAccessExpireDate === '2099-12-31' ? '상시 고정' : getTeacherSecretDdayLabel(m)})`) : '🔒 닫힘 (차단)' }}
                    </span>
                  </div>

                  <!-- 토글 스위치 -->
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      @click.stop="toggleTeacherSecretAccess(m)"
                      class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none"
                      :class="m.teacherSecretAccessEnabled ? 'bg-teal-600' : 'bg-slate-300 dark:bg-slate-700'"
                      :title="m.teacherSecretAccessEnabled ? '교과교사 Secret 접속경로 닫기' : '교과교사 Secret 접속경로 열기'"
                    >
                      <span
                        class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out"
                        :class="m.teacherSecretAccessEnabled ? 'translate-x-4' : 'translate-x-0'"
                      />
                    </button>
                  </div>
                </div>

                <div v-if="m.teacherSecretAccessEnabled" class="mt-2.5 pt-2 border-t border-teal-200/80 dark:border-teal-800/50 space-y-2">
                  <div class="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-teal-100/60 dark:bg-teal-950/40 border border-teal-200/90 dark:border-teal-800/60 text-xs">
                    <div class="flex items-center gap-1.5 text-teal-950 dark:text-teal-100 font-semibold">
                      <span>📅</span>
                      <span>접속 유효 만료일:</span>
                      <input
                        type="date"
                        :min="todayIsoDate"
                        :value="m.teacherSecretAccessExpireDate || '2099-12-31'"
                        @change="handleTeacherSecretExpireDateChange(m, $event.target.value)"
                        class="px-2 py-0.5 text-xs font-bold font-mono rounded border border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-2xs focus:outline-none focus:ring-1 focus:ring-teal-500 cursor-pointer"
                      />
                      <span class="text-[11px] font-normal text-teal-800 dark:text-teal-300">23:59까지</span>
                    </div>

                    <div class="flex items-center gap-1 shrink-0">
                      <span class="text-[10px] text-teal-800 dark:text-teal-300 mr-0.5">빠른 지정:</span>
                      <button
                        type="button"
                        @click.stop="handleTeacherSecretExpireDateChange(m, '2099-12-31')"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-teal-300 dark:border-teal-700 hover:bg-teal-200 bg-white dark:bg-slate-800 text-teal-900 dark:text-teal-200 transition-colors cursor-pointer"
                        :class="{ 'bg-teal-600! text-white! border-teal-700!': m.teacherSecretAccessExpireDate === '2099-12-31' }"
                      >
                        학기/학년도 고정
                      </button>
                      <button
                        type="button"
                        @click.stop="setPresetTeacherExpireDate(m, 30)"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-teal-300 dark:border-teal-700 hover:bg-teal-200 bg-white dark:bg-slate-800 text-teal-900 dark:text-teal-200 transition-colors cursor-pointer"
                        :class="{ 'bg-teal-600! text-white! border-teal-700!': m.teacherSecretAccessExpireDate === getNextDayIsoDate(30) }"
                      >
                        30일간
                      </button>
                    </div>
                  </div>

                  <div v-if="isTeacherSecretExpired(m)" class="p-2 rounded bg-rose-100 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-[11px] text-rose-900 dark:text-rose-200 flex items-center justify-between gap-2">
                    <div class="flex items-center gap-1.5">
                      <span>⚠️</span>
                      <strong>설정된 유효 만료일({{ m.teacherSecretAccessExpireDate }})이 경과하여 접속이 차단되었습니다.</strong>
                    </div>
                    <button
                      type="button"
                      @click.stop="handleTeacherSecretExpireDateChange(m, '2099-12-31')"
                      class="px-2 py-0.5 text-[10px] font-bold rounded bg-rose-600 hover:bg-rose-700 text-white cursor-pointer border-none"
                    >
                      상시 고정으로 복구
                    </button>
                  </div>

                  <div class="flex items-center gap-1.5">
                    <input
                      type="text"
                      readonly
                      :value="moduleSecretUrls['rollbook_teacher'] || '암호화 링크 생성 중...'"
                      class="flex-1 text-[11px] font-mono bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 rounded px-2 py-1 text-slate-800 dark:text-slate-200 select-all focus:outline-none"
                    />
                    <button
                      type="button"
                      @click.stop="copyTeacherSecretUrl(m)"
                      class="shrink-0 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-teal-600 hover:bg-teal-700 text-white transition-colors cursor-pointer border-none shadow-2xs flex items-center gap-1"
                    >
                      <span>📋</span>
                      <span>URL 복사</span>
                    </button>
                  </div>

                  <div class="flex items-center justify-between text-[10px] text-teal-900 dark:text-teal-200/90 leading-relaxed">
                    <span>💡 교과교사가 별도 로그인 없이 출석부 열람 및 출결 체크·사유 입력을 수행할 수 있는 전용 링크입니다.</span>
                    <span v-if="m.teacherSecretAccessDate" class="text-teal-700 font-mono font-semibold">발급: {{ m.teacherSecretAccessDate }}</span>
                  </div>
                </div>

                <div v-else class="mt-1">
                  <p class="text-[10px] text-slate-400 m-0 leading-relaxed">
                    현재 교과교사 게스트 접속이 차단되어 있습니다. 토글을 켜면 교과교사가 별도 로그인 없이 출석부를 열람·체크할 수 있는 고정 링크가 생성됩니다.
                  </p>
                </div>
              </div>

              <!-- 🏆 합격자 간단 통계 Secret 접속경로 (수시 지원 통계 분석 모듈 전용: 상단 KPI + 현황표만 노출) -->
              <div
                v-if="m.id === 'stat'"
                class="mt-2.5 p-3 rounded-xl border transition-all"
                :class="m.simpleSecretAccessEnabled
                  ? (isSimpleSecretExpired(m)
                      ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800 ring-1 ring-rose-300/40 shadow-xs'
                      : 'bg-indigo-50/80 dark:bg-indigo-950/20 border-indigo-300 dark:border-indigo-800 ring-1 ring-indigo-300/40 shadow-xs')
                  : 'bg-slate-50 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800'"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span class="text-sm">🏆</span>
                    <span class="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                      합격자 간단 통계 Secret 접속경로
                    </span>
                    <span class="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold shrink-0">
                      ID: {{ MODULE_CODE_MAP['stat_simple'] || 'ss' }}
                    </span>
                    <span
                      class="text-[10px] font-extrabold px-1.5 py-0.2 rounded-full border shrink-0"
                      :class="m.simpleSecretAccessEnabled
                        ? (isSimpleSecretExpired(m)
                            ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-900/50 dark:text-rose-300'
                            : 'bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-900/50 dark:text-indigo-300')
                        : 'bg-slate-100 text-slate-500 border-slate-300 dark:bg-slate-800 dark:text-slate-400'"
                    >
                      {{ m.simpleSecretAccessEnabled ? (isSimpleSecretExpired(m) ? '⚠️ 만료됨' : `🔓 열림 (${getSimpleSecretDdayLabel(m)})`) : '🔒 닫힘 (차단)' }}
                    </span>
                  </div>

                  <!-- 토글 스위치 -->
                  <div class="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      @click.stop="toggleSimpleSecretAccess(m)"
                      class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none"
                      :class="m.simpleSecretAccessEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'"
                      :title="m.simpleSecretAccessEnabled ? '합격자 간단 통계 Secret 접속경로 닫기' : '합격자 간단 통계 Secret 접속경로 열기'"
                    >
                      <span
                        class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out"
                        :class="m.simpleSecretAccessEnabled ? 'translate-x-4' : 'translate-x-0'"
                      />
                    </button>
                  </div>
                </div>

                <!-- 열림 상태일 때: 유효 날짜 지정, 전용 Secret URL 및 복사 버튼 -->
                <div v-if="m.simpleSecretAccessEnabled" class="mt-2.5 pt-2 border-t border-indigo-200/80 dark:border-indigo-800/50 space-y-2">
                  <!-- 만료일자 설정 & 빠른 프리셋 버튼 -->
                  <div class="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-indigo-100/60 dark:bg-indigo-950/40 border border-indigo-200/90 dark:border-indigo-800/60 text-xs">
                    <div class="flex items-center gap-1.5 text-indigo-950 dark:text-indigo-100 font-semibold">
                      <span>📅</span>
                      <span>접속 유효 만료일:</span>
                      <input
                        type="date"
                        :min="todayIsoDate"
                        :value="m.simpleSecretAccessExpireDate || todayIsoDate"
                        @change="handleSimpleSecretExpireDateChange(m, $event.target.value)"
                        class="px-2 py-0.5 text-xs font-bold font-mono rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-2xs focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                      />
                      <span class="text-[11px] font-normal text-indigo-800 dark:text-indigo-300">23:59까지</span>
                    </div>

                    <!-- 퀵 프리셋 버튼 -->
                    <div class="flex items-center gap-1 shrink-0">
                      <span class="text-[10px] text-indigo-800 dark:text-indigo-300 mr-0.5">빠른 지정:</span>
                      <button
                        type="button"
                        @click.stop="setPresetSimpleExpireDate(m, 0)"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-indigo-300 dark:border-indigo-700 hover:bg-indigo-200 bg-white dark:bg-slate-800 text-indigo-900 dark:text-indigo-200 transition-colors cursor-pointer"
                        :class="{ 'bg-indigo-600! text-white! border-indigo-700!': m.simpleSecretAccessExpireDate === todayIsoDate }"
                      >
                        오늘까지
                      </button>
                      <button
                        type="button"
                        @click.stop="setPresetSimpleExpireDate(m, 1)"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-indigo-300 dark:border-indigo-700 hover:bg-indigo-200 bg-white dark:bg-slate-800 text-indigo-900 dark:text-indigo-200 transition-colors cursor-pointer"
                        :class="{ 'bg-indigo-600! text-white! border-indigo-700!': m.simpleSecretAccessExpireDate === getNextDayIsoDate(1) }"
                      >
                        내일(+1일)
                      </button>
                      <button
                        type="button"
                        @click.stop="setPresetSimpleExpireDate(m, 2)"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-indigo-300 dark:border-indigo-700 hover:bg-indigo-200 bg-white dark:bg-slate-800 text-indigo-900 dark:text-indigo-200 transition-colors cursor-pointer"
                        :class="{ 'bg-indigo-600! text-white! border-indigo-700!': m.simpleSecretAccessExpireDate === getNextDayIsoDate(2) }"
                      >
                        모레(+2일)
                      </button>
                      <button
                        type="button"
                        @click.stop="setPresetSimpleExpireDate(m, 6)"
                        class="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-indigo-300 dark:border-indigo-700 hover:bg-indigo-200 bg-white dark:bg-slate-800 text-indigo-900 dark:text-indigo-200 transition-colors cursor-pointer"
                        :class="{ 'bg-indigo-600! text-white! border-indigo-700!': m.simpleSecretAccessExpireDate === getNextDayIsoDate(6) }"
                      >
                        7일간
                      </button>
                    </div>
                  </div>

                  <!-- 만료 경고 배너 (만료된 경우) -->
                  <div v-if="isSimpleSecretExpired(m)" class="p-2 rounded bg-rose-100 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-[11px] text-rose-900 dark:text-rose-200 flex items-center justify-between gap-2">
                    <div class="flex items-center gap-1.5">
                      <span>⚠️</span>
                      <strong>설정된 유효 만료일({{ m.simpleSecretAccessExpireDate }})이 경과하여 접속이 차단되었습니다.</strong>
                    </div>
                    <button
                      type="button"
                      @click.stop="setPresetSimpleExpireDate(m, 1)"
                      class="px-2 py-0.5 text-[10px] font-bold rounded bg-rose-600 hover:bg-rose-700 text-white cursor-pointer border-none"
                    >
                      내일까지로 연장
                    </button>
                  </div>

                  <!-- URL 입력창 & 복사 버튼 -->
                  <div class="flex items-center gap-1.5">
                    <input
                      type="text"
                      readonly
                      :value="moduleSecretUrls['stat_simple'] || '암호화 링크 생성 중...'"
                      class="flex-1 text-[11px] font-mono bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-800 rounded px-2 py-1 text-slate-800 dark:text-slate-200 select-all focus:outline-none"
                    />
                    <button
                      type="button"
                      @click.stop="copySimpleSecretUrl(m)"
                      class="shrink-0 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors cursor-pointer border-none shadow-2xs flex items-center gap-1"
                    >
                      <span>📋</span>
                      <span>URL 복사</span>
                    </button>
                  </div>

                  <div class="flex items-center justify-between text-[10px] text-indigo-900 dark:text-indigo-200/90 leading-relaxed">
                    <span>💡 메뉴·필터 없이 <strong>상단 7대 KPI 카드 + 주요 대학 및 권역별 합격 인원 현황표</strong>만 단독 표시됩니다 (성명 마스킹 <code>**동</code> 적용).</span>
                    <span v-if="m.simpleSecretAccessDate" class="text-indigo-700 font-mono font-semibold">발급: {{ m.simpleSecretAccessDate }}</span>
                  </div>
                </div>

                <div v-else class="mt-1">
                  <p class="text-[10px] text-slate-400 m-0 leading-relaxed">
                    현재 합격자 간단 통계 게스트 접속이 차단되어 있습니다. 토글을 켜면 사이드바/메뉴 없이 KPI와 대학별 합격 인원 현황표만 열람할 수 있는 전용 링크가 생성됩니다.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 5. 데이터 초기화 설정 -->
      <div class="bg-white dark:bg-slate-800 border border-red-200 dark:border-red-950/40 rounded-xl p-6 shadow-sm">
        <h2 class="text-base font-bold text-rose-600 dark:text-rose-400 mb-2 flex items-center gap-2">
          <span class="w-1 h-3 bg-rose-600 rounded-full"></span>
          ⚠️ 시스템 데이터 초기화 관리
        </h2>
        <p class="text-xs text-slate-400 mb-6">
          선택한 범위에 따라 데이터베이스 정보를 초기화합니다. 작업 완료 후에는 되돌릴 수 없으므로 신중히 진행해 주세요.
        </p>

        <div class="flex flex-col sm:flex-row gap-4">
          <!-- 지원 현황만 초기화 -->
          <div class="flex-1 border border-slate-100 dark:border-slate-700/60 rounded-lg p-4 bg-slate-50/50 dark:bg-slate-900/10 flex flex-col justify-between">
            <div>
              <h3 class="text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">지원 현황만 초기화</h3>
              <p class="text-[11px] text-slate-400 mb-4 leading-relaxed">
                학생들이 제출한 모든 지원 희망원 정보(추천 신청서, 업로드된 학생/보호자 서명 및 포기원 요청 등)만 깨끗이 삭제합니다. 대학 설정, 학생 기본 명부 등은 유지됩니다.
              </p>
            </div>
            <button
              type="button"
              :disabled="resetAppLoading"
              @click="resetApplicationsOnly"
              class="w-full text-xs font-bold text-rose-600 hover:text-white bg-white hover:bg-rose-600 border border-rose-200 hover:border-rose-600 rounded-lg py-2.5 cursor-pointer transition-colors shadow-sm disabled:opacity-50"
            >
              {{ resetAppLoading ? '초기화 진행 중…' : '지원의사 현황 초기화' }}
            </button>
          </div>

          <!-- 전체 데이터 초기화 -->
          <div class="flex-1 border border-red-100 dark:border-red-950/40 rounded-lg p-4 bg-red-50/10 dark:bg-red-950/5 flex flex-col justify-between">
            <div>
              <h3 class="text-xs font-bold text-red-700 dark:text-red-300 mb-1">모든 설정 및 정보 초기화</h3>
              <p class="text-[11px] text-slate-400 mb-4 leading-relaxed">
                지원 현황(희망원)을 포함하여 등록된 전체 대학 설정, 지역 추천 정원 요강, 정보공시 재학생 수, 학생 명부 데이터베이스를 공장 출하 상태로 완전히 초기화합니다.
              </p>
            </div>
            <button
              type="button"
              :disabled="resetAllLoading"
              @click="resetAllSystemData"
              class="w-full text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 border-none rounded-lg py-2.5 cursor-pointer transition-colors shadow-sm disabled:opacity-50"
            >
              {{ resetAllLoading ? '전체 초기화 진행 중…' : '모든 데이터 전체 초기화' }}
            </button>
          </div>
        </div>
        <p class="text-[11px] text-slate-500 mt-4 mb-0 leading-relaxed">
          ※ 초기화 버튼을 누르면 지우기 전에 현재 자료를 아래 '학년도 보관함'에 자동으로 보관합니다. 보관에 실패하면 초기화는 진행되지 않습니다.
        </p>
      </div>

      <!-- 6. 학년도 보관함 (학교장추천) -->
      <YearArchivePanel module="principal" />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { supabase } from '../../utils/supabaseClient'
import { fetchSchoolName, setSchoolNameConfig } from '../../utils/schoolConfig'
import { getDisclosureCount, setDisclosureCount, syncRegionalToUniversities, syncPrincipalUnivsFromGoogleSheet } from '../../api/admin.js'
import { syncRuralTracksFromGoogleSheet } from '../../api/ruralApi.js'
import TrackXlsxUploadPanel from './TrackXlsxUploadPanel.vue'
import { 
  getGeminiApiKey, 
  saveGeminiApiKey, 
  testGeminiApiKey, 
  fetchComprehensiveAiReport, 
  generateComprehensiveAiStatReport,
  COMPREHENSIVE_AI_SECTIONS,
  getSelectedGeminiModel,
  saveSelectedGeminiModel,
  fetchAvailableGeminiModels
} from '../../api/geminiApi.js'
import { getCurrentAcademicYear, compileComprehensiveStatPayload, loadComprehensiveAiReport } from '../../stat/composables/useStatData.js'
import { getKcueSheetId, extractSheetId, saveKcueSheetId, KCUE_SHEET_KEY, verifyStatSheetPassword, getStatSessionPassword, setStatSessionPassword, getKcueStatSource, saveKcueStatSource } from '../../api/statApi.js'
import { getAdmissionSheetId, saveAdmissionSheetId, fetchAdmissionCalendarData } from '../../services/admissionCalendarService.js'
import { dialog } from '../common/dialog.js'
import { archiveBeforeReset, getDefaultArchiveYear } from '../../api/yearArchiveApi.js'
import YearArchivePanel from '../common/YearArchivePanel.vue'
import KcueXlsxUploadPanel from './KcueXlsxUploadPanel.vue'
import KcueSheetFilesPanel from './KcueSheetFilesPanel.vue'
import { useAuthStore } from '../../stores/auth'
import { clearAllApplicationStorage, clearAllRuralStorage } from '../../utils/storageUtils'
import {
  fetchLoginSystemName,
  saveLoginSystemName,
  fetchSuiteModules,
  saveSuiteModules,
  getModuleStatus,
  getModuleSecretUrl,
  getOrGenerateModuleSecretUrl,
  generateSecretAccessToken,
  verifySecretAccessToken,
  saveSealedStatSheetPassword,
  fetchSealedStatSheetPassword,
  getTodayDateString,
  getTodayIsoDate,
  getNextDayIsoDate,
  parseExpireDateToTimestamp,
  getIsoDateFromTimestamp,
  MODULE_CODE_MAP,
  RECOMMENDED_SYSTEM_NAMES,
  SUITE_TARGET_GROUPS,
  DEFAULT_SCA_CAFE_NAME,
  syncKcueGuestLinks
} from '../../api/suiteModulesApi.js'
import {
  GraduationCap,
  ShieldCheck,
  ClipboardList,
  School,
  BookOpen,
  BarChart3,
  GripVertical,
  Grid,
  Coffee,
  Trophy
} from 'lucide-vue-next'

const auth = useAuthStore()

const googleSheetPrincipalId = ref('')
const realGoogleSheetPrincipalId = ref('')
const googleSheetPrincipalLoading = ref(false)
const syncPrincipalLoading = ref(false)

const googleSheetRuralId = ref('')
const realGoogleSheetRuralId = ref('')
const googleSheetRuralLoading = ref(false)
const syncRuralLoading = ref(false)

function maskGoogleSheetId(id) {
  if (!id) return ''
  const str = String(id).trim()
  if (!str) return ''
  if (str.includes('•')) return str
  if (str.length <= 8) {
    return str.slice(0, 2) + '••••••••' + str.slice(-2)
  }
  return str.slice(0, 4) + '••••••••••••••••' + str.slice(-4)
}

/**
 * 구글 Apps Script Web App 배포 URL 전용 마스킹
 * 실제 Web App ID의 앞 4글자 및 뒷 4글자를 노출하여 올바른 등록 여부 확인 지원
 */
function maskGasUrl(url) {
  if (!url) return ''
  const str = String(url).trim()
  if (!str) return ''
  if (str.includes('•')) return str

  // https://script.google.com/macros/s/{DEPLOYMENT_ID}/exec
  const match = str.match(/^(https?:\/\/script\.google\.com\/macros\/s\/)([^\/\?]+)(\/exec.*)?$/i)
  if (match) {
    const prefix = match[1]
    const id = match[2]
    const suffix = match[3] || '/exec'
    const idHead = id.slice(0, 4)
    const idTail = id.length > 8 ? id.slice(-4) : ''
    return `${prefix}${idHead}••••••••${idTail}${suffix}`
  }

  // 배포 ID만 직접 입력된 경우
  if (!str.startsWith('http')) {
    if (str.length <= 8) return str.slice(0, 4) + '••••'
    return str.slice(0, 4) + '••••••••' + str.slice(-4)
  }

  return str.slice(0, 10) + '••••••••' + str.slice(-6)
}

const inputSchoolName = ref('')
const schoolNameLoading = ref(false)

const resetAppLoading = ref(false)
const resetAllLoading = ref(false)

const classCount = ref(11)
const classCountLoading = ref(false)

const disclosureCount = ref(null)
const disclosureCountLoading = ref(false)
const syncLoading = ref(false)
const syncResult = ref('')

const regCode = ref('')
const regCodeLoading = ref(false)

const openaiKey = ref('')
const openaiLoading = ref(false)
const hasOpenAIKey = ref(false)

const geminiKeyInput = ref('')
const hasGeminiKey = ref(false)
const geminiLoading = ref(false)
const geminiTestLoading = ref(false)
const geminiTestResult = ref(null)
const showGeminiKey = ref(false)

const selectedGeminiModel = ref('gemini-3.8-flash')
watch(selectedGeminiModel, async (newVal) => {
  if (newVal && !newVal.includes('gemini-2.0')) {
    await saveSelectedGeminiModel(newVal).catch(() => {})
  }
})
const geminiAvailableModels = ref([
  { role: 'main_1', isDefault: true, id: 'gemini-3.8-flash', version: '3.8', label: 'Gemini 3.8 Flash (최신 / 기본 권장)' },
  { role: 'main_2', isDefault: false, id: 'gemini-3.7-flash', version: '3.7', label: 'Gemini 3.7 Flash (직전)' },
  { role: 'lite', isDefault: false, id: 'gemini-3.5-flash-lite', version: '3.5', label: 'Gemini 3.5 Flash Lite (경량)' }
])
const isFetchingModels = ref(false)

const aiTargetAcademicYear = ref(getCurrentAcademicYear())
// 현재 대입 학년도부터 4개 (2027.3.1 이후에는 2028부터)
const aiAvailableYears = ref(Array.from({ length: 4 }, (_, i) => String(Number(getCurrentAcademicYear()) - i)))
const comprehensiveAiReportState = ref(null)
// 주제별 생성 중 아직 만들어지지 않은 주제 이름 (예전 한 번에 생성한 리포트는 sectionMeta 가 없으므로 완료로 봄)
const aiIncompleteSectionLabels = computed(() => {
  const r = comprehensiveAiReportState.value
  if (!r?.sectionMeta) return []
  return (r.incompleteSections || [])
    .map(id => COMPREHENSIVE_AI_SECTIONS.find(s => s.id === id)?.label)
    .filter(Boolean)
})
const isGeneratingAllAi = ref(false)
const allAiProgressMessage = ref('')

const hasGoogleSheetPrincipalId = ref(false)
const showPrincipalId = ref(false)
const hasGoogleSheetRuralId = ref(false)
const showRuralId = ref(false)
const googleSheetKcueId = ref('')
const realGoogleSheetKcueId = ref('')
const googleSheetKcueLoading = ref(false)
const hasGoogleSheetKcueId = ref(false)
const showKcueId = ref(false)

const googleSheetKcueGasUrl = ref('')
const realGoogleSheetKcueGasUrl = ref('')
const hasGoogleSheetKcueGasUrl = ref(false)
const googleSheetKcueGasLoading = ref(false)
const showKcueGasUrl = ref(false)

const admissionSheetIdInput = ref('')
const realAdmissionSheetId = ref('')
const hasAdmissionSheetId = ref(false)
const showAdmissionSheetId = ref(false)
const admissionSheetLoading = ref(false)
const admissionRefreshLoading = ref(false)

const googleSheetRollbookId = ref('')
const realGoogleSheetRollbookId = ref('')
const hasGoogleSheetRollbookId = ref(false)
const showRollbookId = ref(false)
const googleSheetRollbookLoading = ref(false)

const googleSheetRollbookGasUrl = ref('')
const realGoogleSheetRollbookGasUrl = ref('')
const hasGoogleSheetRollbookGasUrl = ref(false)
const googleSheetRollbookGasLoading = ref(false)
const showRollbookGasUrl = ref(false)

const experienceLimitDaysInput = ref('20')
const experienceLimitLoading = ref(false)
// 출석부 결석계·서명 저장용 구글 드라이브 폴더 (학교별 config)
const rollbookDriveFolders = ref({ folder: '', parent: '', student: '' })
const rollbookDriveFoldersLoading = ref(false)
const ROLLBOOK_DRIVE_FOLDER_KEYS = {
  folder: 'rollbook_drive_folder_id',
  parent: 'rollbook_drive_parent_folder_id',
  student: 'rollbook_drive_student_folder_id'
}
function extractDriveFolderId(input) {
  const s = String(input || '').trim()
  const m = s.match(/\/folders\/([a-zA-Z0-9-_]+)/) || s.match(/[?&]id=([a-zA-Z0-9-_]+)/)
  return m ? m[1] : s
}
async function saveRollbookDriveFolders() {
  rollbookDriveFoldersLoading.value = true
  try {
    const rows = Object.entries(ROLLBOOK_DRIVE_FOLDER_KEYS).map(([field, key]) => {
      const id = extractDriveFolderId(rollbookDriveFolders.value[field])
      rollbookDriveFolders.value[field] = id
      return { key, value: id }
    })
    if (supabase) {
      const { error } = await supabase.from('config').upsert(rows, { onConflict: 'key' })
      if (error) throw error
    }
    alert('출석부 드라이브 폴더 ID가 저장되었습니다.')
  } catch (e) {
    console.error(e)
    alert('드라이브 폴더 ID 저장 중 오류가 발생했습니다: ' + e.message)
  } finally {
    rollbookDriveFoldersLoading.value = false
  }
}
const academicDaysInput = ref('190')
const academicDaysLoading = ref(false)

const allowAreaEdit = ref(false)
const areaEditLoading = ref(false)

const enableRuralSystem = ref(false)
const ruralSystemLoading = ref(false)

const enableExamIntentSystem = ref(localStorage.getItem('pcm_enable_exam_intent_system') !== 'false')
const examIntentSystemLoading = ref(false)

const enableJuniorCollegeSystem = ref(localStorage.getItem('pcm_enable_junior_college_system') !== 'false')
const juniorCollegeSystemLoading = ref(false)

// ── ggomsuite 로그인 명칭 및 모듈 관리 상태 ───────────────────────────
const inputLoginSystemName = ref('')
const loginSystemNameLoading = ref(false)
const recommendedNames = RECOMMENDED_SYSTEM_NAMES
const targetGroupOptions = SUITE_TARGET_GROUPS

async function toggleModuleEnabled(m) {
  m.isEnabled = !m.isEnabled
  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
  } catch {}

  if (m.id === 'rural') enableRuralSystem.value = m.isEnabled
  if (m.id === 'exam_intent') enableExamIntentSystem.value = m.isEnabled
  if (m.id === 'junior_college') enableJuniorCollegeSystem.value = m.isEnabled

  try {
    await saveSuiteModules(suiteModules.value)
  } catch (err) {
    console.error('Failed to auto-save module enabled state:', err)
  }
}

// ── 꼼스카: 스터디카페 이름 저장 (비워 두면 '꼼스카'로 표시) ──────────
const scaCafeNameSaving = ref(false)
const scaCafeNameSaved = ref(false)
async function saveScaCafeName(m, rawValue) {
  const value = String(rawValue || '').trim()
  if (!m.extraConfig) m.extraConfig = {}
  if ((m.extraConfig.cafeName || '') === value) return
  m.extraConfig = { ...m.extraConfig, cafeName: value }
  scaCafeNameSaving.value = true
  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
    localStorage.setItem('pcm_sca_cafe_name', value || DEFAULT_SCA_CAFE_NAME)
    await saveSuiteModules(suiteModules.value)
    scaCafeNameSaved.value = true
    setTimeout(() => { scaCafeNameSaved.value = false }, 2000)
  } catch (err) {
    console.error('Failed to save sca cafe name:', err)
  } finally {
    scaCafeNameSaving.value = false
  }
}

// ── 꼼스카: 로그인 화면 아래 대문 노출 토글 (기본 숨김) ────────────────
async function toggleScaLoginGate(m) {
  const next = !(m.extraConfig?.showOnLoginPage === true)
  m.extraConfig = { ...(m.extraConfig || {}), showOnLoginPage: next }
  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
    await saveSuiteModules(suiteModules.value)
  } catch (err) {
    console.error('Failed to save sca login gate toggle:', err)
  }
}

async function toggleModuleGroup(m, groupKey) {
  if (!m.targetRoles) m.targetRoles = []
  const idx = m.targetRoles.indexOf(groupKey)
  if (idx > -1) {
    m.targetRoles.splice(idx, 1)
  } else {
    m.targetRoles.push(groupKey)
  }
  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
    await saveSuiteModules(suiteModules.value)
  } catch (err) {
    console.error('Failed to auto-save group toggle:', err)
  }
}

const moduleSecretUrls = ref({})
const todayIsoDate = computed(() => getTodayIsoDate())

function isSecretExpired(m) {
  if (!m || !m.secretAccessEnabled) return false
  if (m.secretAccessExpiresAt) {
    return Date.now() > Number(m.secretAccessExpiresAt)
  }
  if (m.secretAccessExpireDate) {
    const ts = parseExpireDateToTimestamp(m.secretAccessExpireDate)
    return Date.now() > ts
  }
  return false
}

function getSecretDdayLabel(m) {
  if (isSecretExpired(m)) return '만료됨'
  const expDate = m?.secretAccessExpireDate || todayIsoDate.value
  const today = todayIsoDate.value
  if (expDate === today) return 'D-Day (오늘까지)'

  try {
    const t1 = new Date(today + 'T00:00:00+09:00').getTime()
    const t2 = new Date(expDate + 'T00:00:00+09:00').getTime()
    const diffDays = Math.round((t2 - t1) / (24 * 60 * 60 * 1000))
    if (diffDays === 1) return 'D-1 (내일까지)'
    if (diffDays > 1) return `D-${diffDays} (~${expDate})`
  } catch (e) {}
  return '만료됨'
}

async function ensureVerifiedStatPasswordForSecretLink(interactive = true) {
  const sheetId = await getKcueSheetId()
  if (!sheetId) return ''
  const existingPw = getStatSessionPassword()
  const check = await verifyStatSheetPassword(sheetId, existingPw)
  if (!check.isEncrypted) return ''
  if (check.success && existingPw) {
    saveSealedStatSheetPassword(existingPw).catch(() => {})
    return existingPw
  }

  const sealedPw = await fetchSealedStatSheetPassword()
  if (sealedPw) {
    const sealedCheck = await verifyStatSheetPassword(sheetId, sealedPw)
    if (sealedCheck.success) {
      setStatSessionPassword(sealedPw)
      return sealedPw
    }
  }
  if (!interactive) return ''

  const inputPw = window.prompt('시크릿 링크에 복호화 키를 포함하려면 대교협 구글 시트 암호화 비밀번호를 입력해 주세요:')
  if (!inputPw || !inputPw.trim()) return null
  const cleanPw = inputPw.trim()
  const verifyInput = await verifyStatSheetPassword(sheetId, cleanPw)
  if (!verifyInput.success) {
    await dialog.alert({
      title: '비밀번호 불일치',
      level: 'error',
      message: verifyInput.message || '시트 암호화 비밀번호가 일치하지 않습니다.'
    })
    return null
  }
  setStatSessionPassword(cleanPw)
  saveSealedStatSheetPassword(cleanPw).catch(() => {})
  return cleanPw
}

async function refreshModuleSecretUrls() {
  for (const m of suiteModules.value) {
    if (m.secretAccessEnabled) {
      moduleSecretUrls.value[m.id] = await getOrGenerateModuleSecretUrl(m)
    }
    if (m.id === 'stat' && m.simpleSecretAccessEnabled) {
      const proxyMod = {
        id: 'stat_simple',
        secretAccessExpireDate: m.simpleSecretAccessExpireDate,
        secretAccessToken: m.simpleSecretAccessToken
      }
      moduleSecretUrls.value['stat_simple'] = await getOrGenerateModuleSecretUrl(proxyMod)
      m.simpleSecretAccessToken = proxyMod.secretAccessToken
    }
    if (m.id === 'rollbook' && m.teacherSecretAccessEnabled) {
      const proxyMod = {
        id: 'rollbook_teacher',
        secretAccessExpireDate: m.teacherSecretAccessExpireDate || '2099-12-31',
        secretAccessToken: m.teacherSecretAccessToken
      }
      moduleSecretUrls.value['rollbook_teacher'] = await getOrGenerateModuleSecretUrl(proxyMod)
      m.teacherSecretAccessToken = proxyMod.secretAccessToken
    }
  }
  // 기존에 발급된 통계 Secret 링크도 서버에 등록 (링크 주소는 그대로)
  syncKcueGuestLinks(suiteModules.value).catch(() => {})
}

function isSimpleSecretExpired(m) {
  if (!m || !m.simpleSecretAccessEnabled) return false
  return isSecretExpired({
    secretAccessEnabled: m.simpleSecretAccessEnabled,
    secretAccessExpiresAt: m.simpleSecretAccessExpiresAt,
    secretAccessExpireDate: m.simpleSecretAccessExpireDate
  })
}

function getSimpleSecretDdayLabel(m) {
  return getSecretDdayLabel({
    secretAccessEnabled: m.simpleSecretAccessEnabled,
    secretAccessExpiresAt: m.simpleSecretAccessExpiresAt,
    secretAccessExpireDate: m.simpleSecretAccessExpireDate
  })
}

async function handleSimpleSecretExpireDateChange(m, newDateStr) {
  if (!newDateStr) return
  const clean = String(newDateStr).trim()
  const statPw = await ensureVerifiedStatPasswordForSecretLink(true)
  if (statPw === null) return

  m.simpleSecretAccessExpireDate = clean
  m.simpleSecretAccessExpiresAt = parseExpireDateToTimestamp(clean)
  m.simpleSecretAccessDate = getTodayDateString()
  m.simpleSecretAccessToken = await generateSecretAccessToken('stat_simple', m.simpleSecretAccessDate, m.simpleSecretAccessExpiresAt, statPw)

  const proxyMod = {
    id: 'stat_simple',
    secretAccessExpireDate: clean,
    secretAccessExpiresAt: m.simpleSecretAccessExpiresAt,
    secretAccessDate: m.simpleSecretAccessDate,
    secretAccessToken: m.simpleSecretAccessToken
  }
  moduleSecretUrls.value['stat_simple'] = await getOrGenerateModuleSecretUrl(proxyMod, clean)
  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
    await saveSuiteModules(suiteModules.value)
  } catch (err) {
    console.error('Failed to save simple secret expire date change:', err)
  }
}

async function setPresetSimpleExpireDate(m, days) {
  await handleSimpleSecretExpireDateChange(m, getNextDayIsoDate(days))
}

async function copySimpleSecretUrl(m) {
  const statPw = await ensureVerifiedStatPasswordForSecretLink(true)
  if (statPw === null) return

  const check = m.simpleSecretAccessToken
    ? await verifySecretAccessToken(m.simpleSecretAccessToken, 'stat_simple')
    : { valid: false }
  if (!check.valid || (statPw && check.statPassword !== statPw)) {
    const expStr = m.simpleSecretAccessExpireDate || getNextDayIsoDate(1)
    m.simpleSecretAccessExpireDate = expStr
    m.simpleSecretAccessExpiresAt = parseExpireDateToTimestamp(expStr)
    m.simpleSecretAccessDate = getTodayDateString()
    m.simpleSecretAccessToken = await generateSecretAccessToken('stat_simple', m.simpleSecretAccessDate, m.simpleSecretAccessExpiresAt, statPw)
    moduleSecretUrls.value['stat_simple'] = await getOrGenerateModuleSecretUrl({
      id: 'stat_simple',
      secretAccessExpireDate: expStr,
      secretAccessToken: m.simpleSecretAccessToken
    }, expStr)
    try {
      localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
      await saveSuiteModules(suiteModules.value)
    } catch (err) {
      console.error('Failed to persist upgraded simple secret token:', err)
    }
  }

  const url = moduleSecretUrls.value['stat_simple'] || await getOrGenerateModuleSecretUrl({
    id: 'stat_simple',
    secretAccessExpireDate: m.simpleSecretAccessExpireDate,
    secretAccessToken: m.simpleSecretAccessToken
  })
  const dday = getSimpleSecretDdayLabel(m)
  const expStr = m.simpleSecretAccessExpireDate || todayIsoDate.value
  try {
    await navigator.clipboard.writeText(url)
    dialog.alert({
      title: '합격자 간단 통계 Secret URL 복사 완료',
      message: `합격자 간단 통계 전용 Secret 접속 링크가 클립보드에 복사되었습니다.\n\n[Secret 접속 URL]\n${url}\n\n* 모듈 ID: ${MODULE_CODE_MAP['stat_simple'] || 'ss'}\n* 유효 만료일: ${expStr} 23:59까지 (${dday})\n* 사이드바/메뉴 없이 상단 7대 KPI 카드와 주요 대학 및 권역별 합격 인원 현황표만 표시됩니다.`
    })
  } catch (e) {
    window.prompt('아래 Secret 접속 URL을 복사(Ctrl+C)하세요:', url)
  }
}

async function toggleSimpleSecretAccess(m) {
  const nextEnabled = !m.simpleSecretAccessEnabled
  let statPw = ''
  if (nextEnabled) {
    statPw = await ensureVerifiedStatPasswordForSecretLink(true)
    if (statPw === null) return
  }
  m.simpleSecretAccessEnabled = nextEnabled
  if (m.simpleSecretAccessEnabled) {
    if (!m.simpleSecretAccessExpireDate || m.simpleSecretAccessExpireDate < todayIsoDate.value) {
      m.simpleSecretAccessExpireDate = getNextDayIsoDate(1)
    }
    const expiresAt = parseExpireDateToTimestamp(m.simpleSecretAccessExpireDate)
    m.simpleSecretAccessExpiresAt = expiresAt
    m.simpleSecretAccessDate = getTodayDateString()
    m.simpleSecretAccessToken = await generateSecretAccessToken('stat_simple', m.simpleSecretAccessDate, expiresAt, statPw)
    moduleSecretUrls.value['stat_simple'] = await getOrGenerateModuleSecretUrl({
      id: 'stat_simple',
      secretAccessExpireDate: m.simpleSecretAccessExpireDate,
      secretAccessToken: m.simpleSecretAccessToken
    }, m.simpleSecretAccessExpireDate)
  } else {
    m.simpleSecretAccessToken = null
    m.simpleSecretAccessExpiresAt = null
    delete moduleSecretUrls.value['stat_simple']
  }

  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
    await saveSuiteModules(suiteModules.value)
    if (m.simpleSecretAccessEnabled) {
      const expStr = m.simpleSecretAccessExpireDate || todayIsoDate.value
      dialog.alert({
        title: '합격자 간단 통계 Secret 접속 활성화',
        message: `'합격자 간단 통계' 전용 Secret 접속 통로가 열렸습니다.\n\n[모듈 식별 ID: ${MODULE_CODE_MAP['stat_simple'] || 'ss'}]\n유효 만료일: ${expStr} 23:59까지 (${getSimpleSecretDdayLabel(m)})\n\n[URL 복사] 버튼을 눌러 링크를 전달하시면, 메뉴나 다른 통계 없이 상단 KPI 카드와 대학별 합격 인원 현황표만 깔끔하게 열람할 수 있습니다.`
      })
    }
  } catch (err) {
    console.error('Failed to toggle simple secret access:', err)
  }
}

function isTeacherSecretExpired(m) {
  if (!m || !m.teacherSecretAccessEnabled) return false
  return isSecretExpired({
    secretAccessEnabled: m.teacherSecretAccessEnabled,
    secretAccessExpiresAt: m.teacherSecretAccessExpiresAt,
    secretAccessExpireDate: m.teacherSecretAccessExpireDate
  })
}

function getTeacherSecretDdayLabel(m) {
  return getSecretDdayLabel({
    secretAccessEnabled: m.teacherSecretAccessEnabled,
    secretAccessExpiresAt: m.teacherSecretAccessExpiresAt,
    secretAccessExpireDate: m.teacherSecretAccessExpireDate
  })
}

async function handleTeacherSecretExpireDateChange(m, newDateStr) {
  if (!newDateStr) return
  const clean = String(newDateStr).trim()
  m.teacherSecretAccessExpireDate = clean
  m.teacherSecretAccessExpiresAt = parseExpireDateToTimestamp(clean)
  m.teacherSecretAccessDate = getTodayDateString()
  m.teacherSecretAccessToken = await generateSecretAccessToken('rollbook_teacher', m.teacherSecretAccessDate, m.teacherSecretAccessExpiresAt)
  moduleSecretUrls.value['rollbook_teacher'] = await getOrGenerateModuleSecretUrl({
    id: 'rollbook_teacher',
    secretAccessExpireDate: clean,
    secretAccessToken: m.teacherSecretAccessToken
  }, clean)
  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
    await saveSuiteModules(suiteModules.value)
  } catch (err) {
    console.error('Failed to save teacher secret expire date change:', err)
  }
}

async function setPresetTeacherExpireDate(m, days) {
  const newDate = getNextDayIsoDate(days)
  await handleTeacherSecretExpireDateChange(m, newDate)
}

async function copyTeacherSecretUrl(m) {
  const url = moduleSecretUrls.value['rollbook_teacher'] || await getOrGenerateModuleSecretUrl({
    id: 'rollbook_teacher',
    secretAccessExpireDate: m.teacherSecretAccessExpireDate || '2099-12-31',
    secretAccessToken: m.teacherSecretAccessToken
  })
  const expStr = m.teacherSecretAccessExpireDate || '2099-12-31'
  const expLabel = expStr === '2099-12-31' ? '학기/학년도 상시 고정' : `${expStr} 23:59까지 (${getTeacherSecretDdayLabel(m)})`
  try {
    await navigator.clipboard.writeText(url)
    dialog.alert({
      title: '교과교사 Secret 접속 URL 복사 완료',
      message: `교과교사용 선택교과 출석부 Secret 접속 링크가 클립보드에 복사되었습니다.\n\n[Secret 접속 URL]\n${url}\n\n* 모듈 ID: ${MODULE_CODE_MAP['rollbook_teacher'] || 'rt'}\n* 유효 기간: ${expLabel}\n* 링크 소지자는 별도 로그인 없이 출석부 열람 및 출결 체크가 가능합니다.`
    })
  } catch (e) {
    window.prompt('아래 교과교사 Secret 접속 URL을 복사(Ctrl+C)하세요:', url)
  }
}

async function toggleTeacherSecretAccess(m) {
  const nextEnabled = !m.teacherSecretAccessEnabled
  m.teacherSecretAccessEnabled = nextEnabled
  if (m.teacherSecretAccessEnabled) {
    if (!m.teacherSecretAccessExpireDate || m.teacherSecretAccessExpireDate < todayIsoDate.value) {
      m.teacherSecretAccessExpireDate = '2099-12-31'
    }
    const expiresAt = parseExpireDateToTimestamp(m.teacherSecretAccessExpireDate)
    m.teacherSecretAccessExpiresAt = expiresAt
    m.teacherSecretAccessDate = getTodayDateString()
    m.teacherSecretAccessToken = await generateSecretAccessToken('rollbook_teacher', m.teacherSecretAccessDate, expiresAt)
    moduleSecretUrls.value['rollbook_teacher'] = await getOrGenerateModuleSecretUrl({
      id: 'rollbook_teacher',
      secretAccessExpireDate: m.teacherSecretAccessExpireDate,
      secretAccessToken: m.teacherSecretAccessToken
    }, m.teacherSecretAccessExpireDate)
  } else {
    m.teacherSecretAccessToken = null
    m.teacherSecretAccessExpiresAt = null
    delete moduleSecretUrls.value['rollbook_teacher']
  }

  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
    await saveSuiteModules(suiteModules.value)
    if (m.teacherSecretAccessEnabled) {
      const expStr = m.teacherSecretAccessExpireDate || '2099-12-31'
      const expLabel = expStr === '2099-12-31' ? '학기/학년도 상시 고정' : `${expStr} 23:59까지 (${getTeacherSecretDdayLabel(m)})`
      dialog.alert({
        title: '교과교사 Secret 접속 활성화',
        message: `학년 출석관리 '교과교사 전용 Secret 접속 통로'가 열렸습니다.\n\n[모듈 식별 ID: ${MODULE_CODE_MAP['rollbook_teacher'] || 'rt'}]\n유효 기간: ${expLabel}\n\n[URL 복사] 버튼을 눌러 교과교사에게 전달하시면 로그인 없이 출석부 열람 및 출결 체크가 가능합니다.`
      })
    }
  } catch (err) {
    console.error('Failed to toggle teacher secret access:', err)
  }
}

async function handleSecretExpireDateChange(m, newDateStr) {
  if (!newDateStr) return
  const clean = String(newDateStr).trim()
  let statPw = ''
  if (m.id === 'stat') {
    statPw = await ensureVerifiedStatPasswordForSecretLink(true)
    if (statPw === null) return
  }
  m.secretAccessExpireDate = clean
  const expiresAt = parseExpireDateToTimestamp(clean)
  m.secretAccessExpiresAt = expiresAt
  if (m.id === 'stat') {
    m.secretAccessDate = getTodayDateString()
    m.secretAccessToken = await generateSecretAccessToken(m.id, m.secretAccessDate, expiresAt, statPw)
  }

  // 새 토큰 및 URL 즉시 재발급
  moduleSecretUrls.value[m.id] = await getOrGenerateModuleSecretUrl(m, clean)
  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
    await saveSuiteModules(suiteModules.value)
  } catch (err) {
    console.error('Failed to save secret expire date change:', err)
  }
}

async function setPresetExpireDate(m, days) {
  const newDate = getNextDayIsoDate(days)
  await handleSecretExpireDateChange(m, newDate)
}

async function copySecretUrl(m) {
  if (m.id === 'stat') {
    const statPw = await ensureVerifiedStatPasswordForSecretLink(true)
    if (statPw === null) return
    const check = m.secretAccessToken
      ? await verifySecretAccessToken(m.secretAccessToken, m.id)
      : { valid: false }
    if (!check.valid || (statPw && check.statPassword !== statPw)) {
      const expStr = m.secretAccessExpireDate || getNextDayIsoDate(1)
      m.secretAccessExpireDate = expStr
      m.secretAccessExpiresAt = parseExpireDateToTimestamp(expStr)
      m.secretAccessDate = getTodayDateString()
      m.secretAccessToken = await generateSecretAccessToken(m.id, m.secretAccessDate, m.secretAccessExpiresAt, statPw)
      moduleSecretUrls.value[m.id] = await getOrGenerateModuleSecretUrl(m, expStr)
      try {
        localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
        await saveSuiteModules(suiteModules.value)
      } catch (err) {
        console.error('Failed to persist upgraded secret token:', err)
      }
    }
  }
  const url = moduleSecretUrls.value[m.id] || await getOrGenerateModuleSecretUrl(m)
  const dday = getSecretDdayLabel(m)
  const expStr = m.secretAccessExpireDate || todayIsoDate.value
  try {
    await navigator.clipboard.writeText(url)
    if (m.id === 'kcue_result') {
      dialog.alert({
        title: '학생용 합불 입력 링크 복사 완료',
        message: `학생용 대입 합불 입력 링크가 클립보드에 복사되었습니다.\n\n${url}\n\n* 유효 만료일: ${expStr} 23:59까지 (${dday})\n* 학생은 스마트폰에서 링크를 열고 학번 + 본인 휴대전화 번호 전체로 본인 확인 후 자기 지원 건만 입력합니다.\n* 5번 틀리면 15분 잠금 · 10분 미사용 시 자동 나가기\n* 토글을 끄면 링크가 즉시 막힙니다.`
      })
      return
    }
    dialog.alert({
      title: 'Secret 접속 URL 복사 완료',
      message: `학교 관리자 전용 Secret 접속 링크가 클립보드에 복사되었습니다.\n\n[Secret 접속 URL]\n${url}\n\n* 모듈 ID: ${MODULE_CODE_MAP[m.id] || m.id}\n* 유효 만료일: ${expStr} 23:59까지 (${dday})\n* AES-256-GCM 암호화 토큰이 적용되어 링크 소지자만 지정 기간 동안 비밀번호 없이 열람 가능합니다.\n* 기간이 경과하면 자동으로 접속이 차단되며, 토글을 꺼서 즉시 비활성화할 수도 있습니다.`
    })
  } catch (e) {
    window.prompt('아래 Secret 접속 URL을 복사(Ctrl+C)하세요:', url)
  }
}

async function toggleSecretAccess(m) {
  const nextEnabled = !m.secretAccessEnabled
  let statPw = ''
  if (nextEnabled && m.id === 'stat') {
    statPw = await ensureVerifiedStatPasswordForSecretLink(true)
    if (statPw === null) return
  }
  m.secretAccessEnabled = nextEnabled
  if (m.secretAccessEnabled) {
    // 기존에 만료일이 없거나 이미 지난 날짜라면 기본 설정 (rollbook은 학기/학년도 고정용 장기 만료)
    if (!m.secretAccessExpireDate || m.secretAccessExpireDate < todayIsoDate.value) {
      m.secretAccessExpireDate = m.id === 'rollbook' ? '2099-12-31' : (m.id === 'kcue_result' ? getNextDayIsoDate(13) : getNextDayIsoDate(1))
    }
    const expiresAt = parseExpireDateToTimestamp(m.secretAccessExpireDate)
    m.secretAccessExpiresAt = expiresAt
    m.secretAccessDate = getTodayDateString()
    const token = await generateSecretAccessToken(m.id, m.secretAccessDate, expiresAt, statPw)
    m.secretAccessToken = token
    moduleSecretUrls.value[m.id] = await getOrGenerateModuleSecretUrl(m, m.secretAccessExpireDate)
  } else {
    m.secretAccessToken = null
    m.secretAccessExpiresAt = null
    delete moduleSecretUrls.value[m.id]
  }

  try {
    localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
    await saveSuiteModules(suiteModules.value)
    if (m.secretAccessEnabled && m.id === 'kcue_result') {
      const expStr = m.secretAccessExpireDate || todayIsoDate.value
      dialog.alert({
        title: '학생용 합불 입력 링크 열림',
        message: `학생용 대입 합불 입력 링크가 열렸습니다.\n\n유효 만료일: ${expStr} 23:59까지 (${getSecretDdayLabel(m)})\n\n[URL 복사]로 링크를 학생들에게 보내 주세요. 학생은 학번과 본인 휴대전화 번호 전체로 본인 확인을 한 뒤 자기 지원 건의 합불만 입력할 수 있습니다.\n\n* 기간은 아래 만료일에서 언제든 바꿀 수 있습니다.\n* 토글을 끄면 즉시 막힙니다.`
      })
    } else if (m.secretAccessEnabled) {
      const expStr = m.secretAccessExpireDate || todayIsoDate.value
      dialog.alert({
        title: 'Secret 접속 통로 활성화',
        message: `'${m.name}' 모듈의 학교 관리자 Secret 접속 통로가 열렸습니다.\n\n[모듈 식별 ID: ${MODULE_CODE_MAP[m.id] || m.id}]\n유효 만료일: ${expStr} 23:59까지 (${getSecretDdayLabel(m)})\n\n[URL 복사] 버튼을 눌러 링크를 학교 관리자(교장·교감·부장 등)에게 전달하시면, 비밀번호 없이 지정 기간 동안 즉시 열람하실 수 있습니다.\n\n* 학생 개인정보 보호를 위한 성명 마스킹(**동) 영구 적용\n* 지정 만료일자 자정(23:59:59)이 지나면 링크 자동 만료\n* 하단의 유효 만료일자 또는 빠른 설정 버튼으로 기간을 언제든 연장/변경 가능`
      })
    }
  } catch (err) {
    console.error('Failed to toggle secret access:', err)
  }
}
const draggedModuleIndex = ref(null)
const dragOverModuleIndex = ref(null)

function onModuleDragStart(e, idx) {
  draggedModuleIndex.value = idx
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', String(idx))
}

function onModuleDragOver(e, idx) {
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  if (dragOverModuleIndex.value !== idx) {
    dragOverModuleIndex.value = idx
  }
}

function onModuleDragLeave(e, idx) {
  if (dragOverModuleIndex.value === idx) {
    dragOverModuleIndex.value = null
  }
}

function onModuleDrop(e, targetIdx) {
  e.preventDefault()
  const fromIdx = draggedModuleIndex.value !== null
    ? draggedModuleIndex.value
    : parseInt(e.dataTransfer.getData('text/plain'), 10)

  if (fromIdx !== null && !isNaN(fromIdx) && fromIdx !== targetIdx) {
    const item = suiteModules.value.splice(fromIdx, 1)[0]
    suiteModules.value.splice(targetIdx, 0, item)
    suiteModules.value.forEach((m, idx) => {
      m.sortOrder = idx + 1
    })
    try {
      localStorage.setItem('suite_modules_cache', JSON.stringify(suiteModules.value))
      saveSuiteModules(suiteModules.value)
    } catch {}
  }
  draggedModuleIndex.value = null
  dragOverModuleIndex.value = null
}

function onModuleDragEnd() {
  draggedModuleIndex.value = null
  dragOverModuleIndex.value = null
}

const suiteModules = ref([])
const saveModulesLoading = ref(false)

const iconMap = {
  principal: GraduationCap,
  rural: ShieldCheck,
  exam_intent: ClipboardList,
  junior_college: School,
  rollbook: BookOpen,
  stat: BarChart3,
  sca: Coffee,
  kcue_result: Trophy
}

function getModuleThemeClasses(m) {
  switch (m.id) {
    case 'principal':
      return { iconBox: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400', categoryBadge: 'bg-blue-50 text-blue-700' }
    case 'rural':
      return { iconBox: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400', categoryBadge: 'bg-emerald-50 text-emerald-700' }
    case 'exam_intent':
      return { iconBox: 'bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-400', categoryBadge: 'bg-violet-50 text-violet-700' }
    case 'junior_college':
      return { iconBox: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400', categoryBadge: 'bg-indigo-50 text-indigo-700' }
    case 'rollbook':
      return { iconBox: 'bg-teal-50 text-teal-600 dark:bg-teal-900/30 dark:text-teal-400', categoryBadge: 'bg-teal-50 text-teal-700' }
    case 'stat':
      return { iconBox: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300', categoryBadge: 'bg-slate-100 text-slate-700' }
    case 'sca':
      return { iconBox: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400', categoryBadge: 'bg-amber-50 text-amber-700' }
    case 'kcue_result':
      return { iconBox: 'bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400', categoryBadge: 'bg-rose-50 text-rose-700' }
    default:
      return { iconBox: 'bg-slate-100 text-slate-700', categoryBadge: 'bg-slate-100 text-slate-700' }
  }
}

function getModuleStatusInfo(m) {
  const status = getModuleStatus(m)
  let badgeClass = 'bg-slate-100 text-slate-600 border-slate-200'
  if (!m.isEnabled) {
    badgeClass = 'bg-slate-100 text-slate-500 border-slate-200'
  } else if (status.code === 'ALWAYS_OPEN' || status.code === 'RUNNING') {
    badgeClass = 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold'
  } else if (status.code === 'BEFORE') {
    badgeClass = 'bg-amber-50 text-amber-700 border-amber-200 font-bold'
  } else if (status.code === 'ENDED') {
    badgeClass = 'bg-rose-50 text-rose-700 border-rose-200 font-bold'
  }
  return { ...status, badgeClass }
}

function applyRecommendedName(name) {
  inputLoginSystemName.value = name
}

async function handleSaveLoginSystemName() {
  loginSystemNameLoading.value = true
  try {
    await saveLoginSystemName(inputLoginSystemName.value)
    await dialog.alert({
      title: '시스템 명칭 저장 완료',
      message: `로그인 화면 시스템 명칭이 '${inputLoginSystemName.value}'(으)로 저장되었습니다.`
    })
  } catch (e) {
    await dialog.alert({
      title: '저장 실패',
      message: e.message || '저장 중 오류가 발생했습니다.',
      level: 'error'
    })
  } finally {
    loginSystemNameLoading.value = false
  }
}

async function handleSaveSuiteModules() {
  suiteModules.value.forEach((m, idx) => {
    m.sortOrder = idx + 1
  })
  saveModulesLoading.value = true
  try {
    const res = await saveSuiteModules(suiteModules.value)
    const rural = suiteModules.value.find(m => m.id === 'rural')
    if (rural) enableRuralSystem.value = rural.isEnabled
    const examIntent = suiteModules.value.find(m => m.id === 'exam_intent')
    if (examIntent) enableExamIntentSystem.value = examIntent.isEnabled
    const jc = suiteModules.value.find(m => m.id === 'junior_college')
    if (jc) enableJuniorCollegeSystem.value = jc.isEnabled

    await dialog.alert({
      title: '대문 설정 및 일정 저장 완료',
      message: '각 기능의 대문 노출 여부 및 운영 일정이 저장되었습니다.' + (res.dbSaved ? '\n(DB system_modules 테이블에 반영됨)' : '')
    })
  } catch (e) {
    await dialog.alert({
      title: '저장 실패',
      message: e.message || '저장 중 오류가 발생했습니다.',
      level: 'error'
    })
  } finally {
    saveModulesLoading.value = false
  }
}



const susiApplyStartDate = ref('')
const susiApplyEndDate = ref('')
const susiPeriodLoading = ref(false)

const jungsiApplyStartDate = ref('')
const jungsiApplyEndDate = ref('')
const jungsiPeriodLoading = ref(false)

function calculate15DaysBefore(dateStr) {
  if (!dateStr) return ''
  const d = new Date(`${dateStr}T00:00:00`)
  if (isNaN(d.getTime())) return ''
  d.setDate(d.getDate() - 15)
  return d.toISOString().split('T')[0]
}

function getStatusText(startDate, endDate) {
  if (!startDate || !endDate) return '미설정'
  const today = new Date().toISOString().split('T')[0]
  if (today < startDate) return '⏳ 시작 전 (대기 중)'
  if (today > endDate) return '🔴 기간 마감'
  return '🟢 원서접수 진행 중 (마감 전)'
}

const susiPeriodStatus = computed(() => {
  if (!susiApplyStartDate.value || !susiApplyEndDate.value) return 'UNSET'
  const today = new Date().toISOString().split('T')[0]
  if (today < susiApplyStartDate.value) return 'WAITING'
  if (today > susiApplyEndDate.value) return 'ENDED'
  return 'ACTIVE'
})

const isSusiPeriodActive = computed(() => susiPeriodStatus.value === 'ACTIVE')

// ── 수시 통계 데이터 출처 (구글 시트 / Supabase) ──
const kcueStatSource = ref('sheet')
const kcueStatSourceSaving = ref(false)

async function changeKcueStatSource(v) {
  if (kcueStatSource.value === v || kcueStatSourceSaving.value) return
  if (v === 'supabase') {
    const ok = await dialog.confirm({
      title: '수시 통계를 Supabase에서 읽기',
      message: '꼼스탯 수시 통계와 Secret 링크가 Supabase 자료(합불 입력 반영, 전문대·졸업생 포함)를 사용합니다.\n\n읽지 못하면 자동으로 구글 시트를 사용하며, 언제든 다시 바꿀 수 있습니다.\n\n바꾸시겠습니까?',
      confirmText: 'Supabase 사용',
      cancelText: '취소'
    })
    if (!ok) return
  }
  kcueStatSourceSaving.value = true
  try {
    kcueStatSource.value = await saveKcueStatSource(v)
    // 통계 Secret 링크도 서버에 등록해 둔다
    syncKcueGuestLinks(suiteModules.value).catch(() => {})
  } catch (e) {
    await dialog.alert({ title: '저장 실패', message: e.message || String(e), level: 'error' })
  } finally {
    kcueStatSourceSaving.value = false
  }
}

async function loadConfig() {
  inputSchoolName.value = await fetchSchoolName()
  inputLoginSystemName.value = await fetchLoginSystemName()
  suiteModules.value = await fetchSuiteModules()
  await refreshModuleSecretUrls()
  getKcueStatSource(true).then(v => { kcueStatSource.value = v }).catch(() => {})
  const localEdit = localStorage.getItem('pcm_allow_area_edit') === 'true'
  allowAreaEdit.value = localEdit
  disclosureCount.value = await getDisclosureCount()

  if (!supabase) return
  try {
    const { data: rows, error } = await supabase
      .from('config')
      .select('key, value')

    if (error) {
      console.error('Error fetching config batch:', error)
    }

    const configMap = {}
    if (rows && Array.isArray(rows)) {
      rows.forEach(r => {
        if (r && r.key) {
          const k = String(r.key).trim().toLowerCase()
          configMap[k] = r.value !== null && r.value !== undefined ? String(r.value).trim() : ''
        }
      })
    }

    if (configMap['class_count']) {
      classCount.value = Number(configMap['class_count']) || 11
    }
    if (configMap['registration_code']) {
      regCode.value = configMap['registration_code']
    }

    const dbOpenAIKey = configMap['openai_api_key'] || ''
    const envOpenAIKey = import.meta.env.VITE_OPENAI_API_KEY
    hasOpenAIKey.value = !!(dbOpenAIKey || (envOpenAIKey && String(envOpenAIKey).trim()))
    openaiKey.value = ''

    const dbGeminiKey = configMap['gemini_api_key'] || localStorage.getItem('pcm_gemini_api_key') || import.meta.env.VITE_GEMINI_API_KEY || ''
    hasGeminiKey.value = !!(dbGeminiKey && String(dbGeminiKey).trim())
    geminiKeyInput.value = ''
    loadComprehensiveReportForTargetYear()

    let savedModel = configMap['gemini_selected_model'] || localStorage.getItem('pcm_gemini_selected_model') || ''
    if (savedModel && savedModel.includes('gemini-2.0')) {
      savedModel = 'gemini-3.8-flash'
      saveSelectedGeminiModel('gemini-3.8-flash').catch(() => {})
    }
    if (savedModel) {
      selectedGeminiModel.value = savedModel
      if (!geminiAvailableModels.value.some(m => m.id === savedModel)) {
        geminiAvailableModels.value.unshift({
          role: 'saved',
          isDefault: true,
          id: savedModel,
          version: savedModel.replace(/[^0-9.]/g, '') || '',
          label: `${savedModel} (저장된 모델)`
        })
      }
    }
    if (hasGeminiKey.value) {
      handleFetchGeminiModels(true).catch(() => {})
    }



    const dbPrincipalId = configMap['google_sheet_principal_id'] || ''
    realGoogleSheetPrincipalId.value = dbPrincipalId
    hasGoogleSheetPrincipalId.value = !!dbPrincipalId
    googleSheetPrincipalId.value = dbPrincipalId ? maskGoogleSheetId(dbPrincipalId) : ''

    const dbRuralId = configMap['google_sheet_rural_id'] || ''
    realGoogleSheetRuralId.value = dbRuralId
    hasGoogleSheetRuralId.value = !!dbRuralId
    googleSheetRuralId.value = dbRuralId ? maskGoogleSheetId(dbRuralId) : ''
    if (dbRuralId) {
      localStorage.setItem('pcm_google_sheet_rural_id', dbRuralId)
    } else {
      localStorage.removeItem('pcm_google_sheet_rural_id')
    }

    const dbKcueId = configMap[KCUE_SHEET_KEY] || ''
    realGoogleSheetKcueId.value = dbKcueId
    hasGoogleSheetKcueId.value = !!dbKcueId
    googleSheetKcueId.value = dbKcueId ? maskGoogleSheetId(dbKcueId) : ''

    const dbKcueGasUrl = configMap['google_sheet_kcue_gas_url'] || localStorage.getItem('pcm_google_sheet_kcue_gas_url') || localStorage.getItem('ggom_master_gas_webapp_url') || ''
    realGoogleSheetKcueGasUrl.value = dbKcueGasUrl
    hasGoogleSheetKcueGasUrl.value = !!dbKcueGasUrl
    googleSheetKcueGasUrl.value = dbKcueGasUrl ? maskGasUrl(dbKcueGasUrl) : ''

    const dbAdmissionId = await getAdmissionSheetId(false)
    realAdmissionSheetId.value = dbAdmissionId
    hasAdmissionSheetId.value = !!dbAdmissionId
    admissionSheetIdInput.value = dbAdmissionId ? maskGoogleSheetId(dbAdmissionId) : ''

    const dbRollbookId = configMap['google_sheet_rollbook_id'] || localStorage.getItem('pcm_google_sheet_rollbook_id') || ''
    realGoogleSheetRollbookId.value = dbRollbookId
    hasGoogleSheetRollbookId.value = !!dbRollbookId
    googleSheetRollbookId.value = dbRollbookId ? maskGoogleSheetId(dbRollbookId) : ''
    if (dbRollbookId) {
      localStorage.setItem('pcm_google_sheet_rollbook_id', dbRollbookId)
    } else {
      localStorage.removeItem('pcm_google_sheet_rollbook_id')
    }

    const dbRollbookGasUrl = configMap['google_sheet_rollbook_gas_url'] || localStorage.getItem('ggom_gas_webapp_url') || ''
    realGoogleSheetRollbookGasUrl.value = dbRollbookGasUrl
    hasGoogleSheetRollbookGasUrl.value = !!dbRollbookGasUrl
    googleSheetRollbookGasUrl.value = dbRollbookGasUrl ? maskGasUrl(dbRollbookGasUrl) : ''

    rollbookDriveFolders.value = {
      folder: configMap['rollbook_drive_folder_id'] || '',
      parent: configMap['rollbook_drive_parent_folder_id'] || '',
      student: configMap['rollbook_drive_student_folder_id'] || ''
    }

    const dbExpLimit = configMap['rollbook_experience_limit_days'] || localStorage.getItem('pcm_rollbook_experience_limit_days') || '20'
    experienceLimitDaysInput.value = String(Number(dbExpLimit) > 0 ? Number(dbExpLimit) : 20)
    localStorage.setItem('pcm_rollbook_experience_limit_days', experienceLimitDaysInput.value)

    const dbAcademicDays = configMap['rollbook_academic_days'] || localStorage.getItem('pcm_rollbook_academic_days') || '190'
    academicDaysInput.value = String(Number(dbAcademicDays) > 0 ? Math.round(Number(dbAcademicDays)) : 190)
    localStorage.setItem('pcm_rollbook_academic_days', academicDaysInput.value)

    if (configMap['allow_area_edit']) {
      allowAreaEdit.value = configMap['allow_area_edit'] === 'true'
      localStorage.setItem('pcm_allow_area_edit', configMap['allow_area_edit'])
    }
    if (configMap['enable_rural_system']) {
      enableRuralSystem.value = configMap['enable_rural_system'] === 'true'
      localStorage.setItem('pcm_enable_rural_system', configMap['enable_rural_system'])
    }
    if (configMap['enable_exam_intent_system'] !== undefined) {
      enableExamIntentSystem.value = configMap['enable_exam_intent_system'] !== 'false'
      localStorage.setItem('pcm_enable_exam_intent_system', String(enableExamIntentSystem.value))
    } else {
      enableExamIntentSystem.value = true
      localStorage.setItem('pcm_enable_exam_intent_system', 'true')
    }

    if (configMap['enable_junior_college_system'] !== undefined) {
      enableJuniorCollegeSystem.value = configMap['enable_junior_college_system'] !== 'false'
      localStorage.setItem('pcm_enable_junior_college_system', String(enableJuniorCollegeSystem.value))
    } else {
      enableJuniorCollegeSystem.value = true
      localStorage.setItem('pcm_enable_junior_college_system', 'true')
    }

    susiApplyStartDate.value = configMap['susi_apply_start_date'] || ''
    susiApplyEndDate.value = configMap['susi_apply_end_date'] || ''
    jungsiApplyStartDate.value = configMap['jungsi_apply_start_date'] || ''
    jungsiApplyEndDate.value = configMap['jungsi_apply_end_date'] || ''
  } catch (e) {
    console.error('Error loading config:', e)
  }
}

function toggleShowPrincipalId() {
  showPrincipalId.value = !showPrincipalId.value
  if (showPrincipalId.value) {
    googleSheetPrincipalId.value = realGoogleSheetPrincipalId.value
  } else {
    googleSheetPrincipalId.value = maskGoogleSheetId(realGoogleSheetPrincipalId.value)
  }
}

async function saveGoogleSheetPrincipalId() {
  googleSheetPrincipalLoading.value = true
  try {
    if (supabase) {
      const inputVal = googleSheetPrincipalId.value.trim()
      let targetVal = inputVal
      if (inputVal.includes('•')) {
        targetVal = realGoogleSheetPrincipalId.value
      } else {
        realGoogleSheetPrincipalId.value = inputVal
      }

      const { error } = await supabase.from('config').upsert({ key: 'google_sheet_principal_id', value: targetVal }, { onConflict: 'key' })
      if (error) throw error

      hasGoogleSheetPrincipalId.value = !!targetVal
      googleSheetPrincipalId.value = targetVal ? (showPrincipalId.value ? targetVal : maskGoogleSheetId(targetVal)) : ''
      alert('학교장 추천전형 구글 스프레드시트 ID가 저장되었습니다.')
    }
  } catch (e) {
    console.error(e)
    alert('구글 시트 ID 저장 중 오류가 발생했습니다.')
  } finally {
    googleSheetPrincipalLoading.value = false
  }
}

function toggleShowRuralId() {
  showRuralId.value = !showRuralId.value
  if (showRuralId.value) {
    googleSheetRuralId.value = realGoogleSheetRuralId.value
  } else {
    googleSheetRuralId.value = maskGoogleSheetId(realGoogleSheetRuralId.value)
  }
}

async function saveGoogleSheetRuralId() {
  googleSheetRuralLoading.value = true
  try {
    if (supabase) {
      const inputVal = googleSheetRuralId.value.trim()
      let targetVal = inputVal
      if (inputVal.includes('•')) {
        targetVal = realGoogleSheetRuralId.value
      } else {
        realGoogleSheetRuralId.value = inputVal
      }

      const { error } = await supabase.from('config').upsert({ key: 'google_sheet_rural_id', value: targetVal }, { onConflict: 'key' })
      if (error) throw error

      if (targetVal) {
        localStorage.setItem('pcm_google_sheet_rural_id', targetVal)
      } else {
        localStorage.removeItem('pcm_google_sheet_rural_id')
      }

      hasGoogleSheetRuralId.value = !!targetVal
      googleSheetRuralId.value = targetVal ? (showRuralId.value ? targetVal : maskGoogleSheetId(targetVal)) : ''
      alert('농어촌 전형 구글 스프레드시트 ID가 저장되었습니다.')
    }
  } catch (e) {
    console.error(e)
    alert('구글 시트 ID 저장 중 오류가 발생했습니다.')
  } finally {
    googleSheetRuralLoading.value = false
  }
}

async function syncGoogleSheetPrincipal() {
  const inputVal = googleSheetPrincipalId.value.trim()
  let targetId = inputVal
  if (inputVal.includes('•') || !inputVal) {
    targetId = realGoogleSheetPrincipalId.value
  }

  if (!targetId) {
    alert('구글 스프레드시트 ID를 먼저 입력하고 저장해 주세요.')
    return
  }
  syncPrincipalLoading.value = true
  try {
    const res = await syncPrincipalUnivsFromGoogleSheet(targetId)
    alert(`학교장 추천전형 DB 동기화 완료! (총 ${res.count}건 파싱 및 업데이트됨)`)
  } catch (e) {
    console.error('Failed to sync principal sheet:', e)
    alert(`구글 시트 동기화 실패: ${e.message}`)
  } finally {
    syncPrincipalLoading.value = false
  }
}

function toggleShowKcueId() {
  showKcueId.value = !showKcueId.value
  if (showKcueId.value) {
    googleSheetKcueId.value = realGoogleSheetKcueId.value
  } else {
    googleSheetKcueId.value = maskGoogleSheetId(realGoogleSheetKcueId.value)
  }
}

async function saveGoogleSheetKcueId() {
  googleSheetKcueLoading.value = true
  try {
    const inputVal = googleSheetKcueId.value.trim()
    let targetVal = inputVal
    if (inputVal.includes('•')) {
      targetVal = realGoogleSheetKcueId.value
    } else {
      targetVal = extractSheetId(inputVal)
      realGoogleSheetKcueId.value = targetVal
    }

    await saveKcueSheetId(targetVal)

    hasGoogleSheetKcueId.value = !!targetVal
    googleSheetKcueId.value = targetVal ? (showKcueId.value ? targetVal : maskGoogleSheetId(targetVal)) : ''
    alert(targetVal ? '대교협 수시 지원 원자료 구글 스프레드시트 ID가 저장되었습니다.' : '대교협 시트 ID가 삭제되었습니다.')
  } catch (e) {
    console.error(e)
    alert('대교협 시트 ID 저장 중 오류가 발생했습니다.')
  } finally {
    googleSheetKcueLoading.value = false
  }
}

async function saveGoogleSheetKcueGasUrl() {
  googleSheetKcueGasLoading.value = true
  try {
    const inputVal = googleSheetKcueGasUrl.value.trim()
    let targetVal = inputVal
    if (inputVal.includes('•')) {
      targetVal = realGoogleSheetKcueGasUrl.value
    } else {
      realGoogleSheetKcueGasUrl.value = targetVal
    }

    if (supabase) {
      const { error } = await supabase.from('config').upsert({ key: 'google_sheet_kcue_gas_url', value: targetVal }, { onConflict: 'key' })
      if (error) throw error
    }

    if (targetVal) {
      localStorage.setItem('pcm_google_sheet_kcue_gas_url', targetVal)
      localStorage.setItem('ggom_master_gas_webapp_url', targetVal)
    } else {
      localStorage.removeItem('pcm_google_sheet_kcue_gas_url')
      localStorage.removeItem('ggom_master_gas_webapp_url')
    }

    hasGoogleSheetKcueGasUrl.value = !!targetVal
    googleSheetKcueGasUrl.value = targetVal ? (showKcueGasUrl.value ? targetVal : maskGasUrl(targetVal)) : ''
    alert(targetVal ? '대교협 및 모의고사 구글 시트 Web App URL이 저장되었습니다.' : 'Web App URL이 삭제되었습니다.')
  } catch (e) {
    console.error(e)
    alert('Web App URL 저장 중 오류가 발생했습니다: ' + e.message)
  } finally {
    googleSheetKcueGasLoading.value = false
  }
}

function toggleShowKcueGasUrl() {
  showKcueGasUrl.value = !showKcueGasUrl.value
  if (showKcueGasUrl.value) {
    googleSheetKcueGasUrl.value = realGoogleSheetKcueGasUrl.value
  } else {
    googleSheetKcueGasUrl.value = maskGasUrl(realGoogleSheetKcueGasUrl.value)
  }
}

function handleKcueGasFocus() {
  if (googleSheetKcueGasUrl.value.includes('•')) {
    googleSheetKcueGasUrl.value = realGoogleSheetKcueGasUrl.value
  }
}

function handleKcueGasBlur() {
  if (!showKcueGasUrl.value && googleSheetKcueGasUrl.value === realGoogleSheetKcueGasUrl.value) {
    googleSheetKcueGasUrl.value = maskGasUrl(realGoogleSheetKcueGasUrl.value)
  } else if (!googleSheetKcueGasUrl.value && realGoogleSheetKcueGasUrl.value) {
    googleSheetKcueGasUrl.value = maskGasUrl(realGoogleSheetKcueGasUrl.value)
  }
}

function toggleShowAdmissionSheetId() {
  showAdmissionSheetId.value = !showAdmissionSheetId.value
  if (showAdmissionSheetId.value) {
    admissionSheetIdInput.value = realAdmissionSheetId.value
  } else {
    admissionSheetIdInput.value = maskGoogleSheetId(realAdmissionSheetId.value)
  }
}

async function handleSaveAdmissionSheetId() {
  admissionSheetLoading.value = true
  try {
    const inputVal = admissionSheetIdInput.value.trim()
    let targetVal = inputVal
    if (inputVal.includes('•')) {
      targetVal = realAdmissionSheetId.value
    } else {
      targetVal = extractSheetId(inputVal)
      realAdmissionSheetId.value = targetVal
    }

    if (!targetVal) {
      alert('2027 대입 일정 구글 스프레드시트 ID는 필수 입력 항목입니다. 시트 ID 또는 URL을 입력해 주세요.')
      admissionSheetLoading.value = false
      return
    }

    await saveAdmissionSheetId(targetVal)
    hasAdmissionSheetId.value = !!targetVal
    admissionSheetIdInput.value = targetVal ? (showAdmissionSheetId.value ? targetVal : maskGoogleSheetId(targetVal)) : ''
    alert('2027 대입 일정 구글 스프레드시트 ID가 저장되었습니다.')
  } catch (e) {
    console.error(e)
    alert('대입 일정 시트 ID 저장 중 오류가 발생했습니다.')
  } finally {
    admissionSheetLoading.value = false
  }
}

async function handleRefreshAdmissionData() {
  admissionRefreshLoading.value = true
  try {
    await fetchAdmissionCalendarData({ forceRefresh: true })
    alert('2027 대입 일정 시트 데이터가 성공적으로 갱신되었습니다!')
  } catch (e) {
    console.error(e)
    alert(`동기화 실패: ${e.message}`)
  } finally {
    admissionRefreshLoading.value = false
  }
}

function toggleShowRollbookId() {
  showRollbookId.value = !showRollbookId.value
  if (showRollbookId.value) {
    googleSheetRollbookId.value = realGoogleSheetRollbookId.value
  } else {
    googleSheetRollbookId.value = maskGoogleSheetId(realGoogleSheetRollbookId.value)
  }
}

async function saveGoogleSheetRollbookId() {
  googleSheetRollbookLoading.value = true
  try {
    const inputVal = googleSheetRollbookId.value.trim()
    let targetVal = inputVal
    if (inputVal.includes('•')) {
      targetVal = realGoogleSheetRollbookId.value
    } else {
      targetVal = extractSheetId(inputVal)
      realGoogleSheetRollbookId.value = targetVal
    }

    if (!targetVal) {
      alert('학년 출석관리 구글 스프레드시트 ID는 필수 입력 항목입니다. 시트 ID 또는 URL을 입력해 주세요.')
      googleSheetRollbookLoading.value = false
      return
    }

    if (supabase) {
      const { error } = await supabase.from('config').upsert({ key: 'google_sheet_rollbook_id', value: targetVal }, { onConflict: 'key' })
      if (error) throw error
    }

    if (targetVal) {
      localStorage.setItem('pcm_google_sheet_rollbook_id', targetVal)
    } else {
      localStorage.removeItem('pcm_google_sheet_rollbook_id')
    }

    hasGoogleSheetRollbookId.value = !!targetVal
    googleSheetRollbookId.value = targetVal ? (showRollbookId.value ? targetVal : maskGoogleSheetId(targetVal)) : ''
    alert('학년 출석관리 구글 스프레드시트 ID가 저장되었습니다.')
  } catch (e) {
    console.error(e)
    alert('출석관리 구글 시트 ID 저장 중 오류가 발생했습니다: ' + e.message)
  } finally {
    googleSheetRollbookLoading.value = false
  }
}

async function saveRollbookExperienceLimitDays() {
  experienceLimitLoading.value = true
  try {
    const val = Number(experienceLimitDaysInput.value)
    if (isNaN(val) || val < 1 || val > 365) {
      alert('연간 허용일수는 1일 이상 365일 이하의 숫자로 입력해 주세요. (0.5일 단위 가능)')
      experienceLimitLoading.value = false
      return
    }
    const strVal = String(val)
    if (supabase) {
      const { error } = await supabase.from('config').upsert({ key: 'rollbook_experience_limit_days', value: strVal }, { onConflict: 'key' })
      if (error) throw error
    }
    localStorage.setItem('pcm_rollbook_experience_limit_days', strVal)
    experienceLimitDaysInput.value = strVal
    alert(`연간 교외체험학습 허용일수가 ${strVal}일로 저장되었습니다.`)
  } catch (e) {
    console.error(e)
    alert('교외체험학습 허용일수 저장 중 오류가 발생했습니다: ' + e.message)
  } finally {
    experienceLimitLoading.value = false
  }
}

async function saveRollbookAcademicDays() {
  academicDaysLoading.value = true
  try {
    const val = Math.round(Number(academicDaysInput.value))
    if (isNaN(val) || val < 1 || val > 365) {
      alert('연간 학사일정 일수는 1일 이상 365일 이하의 정수로 입력해 주세요.')
      academicDaysLoading.value = false
      return
    }
    const strVal = String(val)
    if (supabase) {
      const { error } = await supabase.from('config').upsert({ key: 'rollbook_academic_days', value: strVal }, { onConflict: 'key' })
      if (error) throw error
    }
    localStorage.setItem('pcm_rollbook_academic_days', strVal)
    academicDaysInput.value = strVal
    const allowed = Math.floor(val / 3)
    alert(`연간 학사일정 일수가 ${strVal}일로 저장되었습니다.\n(미인정 결석 허용: ${allowed}일, 유급 기준: ${allowed + 1}일 이상)`)
  } catch (e) {
    console.error(e)
    alert('연간 학사일정 일수 저장 중 오류가 발생했습니다: ' + e.message)
  } finally {
    academicDaysLoading.value = false
  }
}

async function saveGoogleSheetRollbookGasUrl() {
  googleSheetRollbookGasLoading.value = true
  try {
    const inputVal = googleSheetRollbookGasUrl.value.trim()
    let targetVal = inputVal
    if (inputVal.includes('•')) {
      targetVal = realGoogleSheetRollbookGasUrl.value
    } else {
      realGoogleSheetRollbookGasUrl.value = targetVal
    }

    if (supabase) {
      const { error } = await supabase.from('config').upsert({ key: 'google_sheet_rollbook_gas_url', value: targetVal }, { onConflict: 'key' })
      if (error) throw error
    }

    if (targetVal) {
      localStorage.setItem('ggom_gas_webapp_url', targetVal)
    } else {
      localStorage.removeItem('ggom_gas_webapp_url')
    }

    hasGoogleSheetRollbookGasUrl.value = !!targetVal
    googleSheetRollbookGasUrl.value = targetVal ? (showRollbookGasUrl.value ? targetVal : maskGasUrl(targetVal)) : ''
    alert(targetVal ? '학년 출석관리 GAS Web App URL이 저장되었습니다.' : '출석관리 GAS URL이 삭제되었습니다.')
  } catch (e) {
    console.error(e)
    alert('출석관리 GAS URL 저장 중 오류가 발생했습니다: ' + e.message)
  } finally {
    googleSheetRollbookGasLoading.value = false
  }
}

function toggleShowRollbookGasUrl() {
  showRollbookGasUrl.value = !showRollbookGasUrl.value
  if (showRollbookGasUrl.value) {
    googleSheetRollbookGasUrl.value = realGoogleSheetRollbookGasUrl.value
  } else {
    googleSheetRollbookGasUrl.value = maskGasUrl(realGoogleSheetRollbookGasUrl.value)
  }
}

function handleRollbookGasFocus() {
  if (googleSheetRollbookGasUrl.value.includes('•')) {
    googleSheetRollbookGasUrl.value = realGoogleSheetRollbookGasUrl.value
  }
}

function handleRollbookGasBlur() {
  if (!showRollbookGasUrl.value && googleSheetRollbookGasUrl.value === realGoogleSheetRollbookGasUrl.value) {
    googleSheetRollbookGasUrl.value = maskGasUrl(realGoogleSheetRollbookGasUrl.value)
  } else if (!googleSheetRollbookGasUrl.value && realGoogleSheetRollbookGasUrl.value) {
    googleSheetRollbookGasUrl.value = maskGasUrl(realGoogleSheetRollbookGasUrl.value)
  }
}

async function syncGoogleSheetRural() {
  const inputVal = googleSheetRuralId.value.trim()
  let targetId = inputVal
  if (inputVal.includes('•') || !inputVal) {
    targetId = realGoogleSheetRuralId.value
  }

  if (!targetId) {
    alert('구글 스프레드시트 ID를 먼저 입력하고 저장해 주세요.')
    return
  }
  syncRuralLoading.value = true
  try {
    const inserted = await syncRuralTracksFromGoogleSheet(targetId)
    alert(`농어촌 및 기회균형 전형 DB 동기화 완료! (총 ${inserted.length}개 전형 저장됨)`)
  } catch (e) {
    console.error('Failed to sync rural sheet:', e)
    alert(`구글 시트 동기화 실패: ${e.message}`)
  } finally {
    syncRuralLoading.value = false
  }
}

async function saveJungsiApplyPeriod() {
  if (jungsiApplyStartDate.value && jungsiApplyEndDate.value && jungsiApplyStartDate.value > jungsiApplyEndDate.value) {
    alert('정시 시작일은 마감일보다 이전이어야 합니다.')
    return
  }
  jungsiPeriodLoading.value = true
  try {
    if (supabase) {
      const { error: err1 } = await supabase.from('config').upsert({ key: 'jungsi_apply_start_date', value: jungsiApplyStartDate.value }, { onConflict: 'key' })
      const { error: err2 } = await supabase.from('config').upsert({ key: 'jungsi_apply_end_date', value: jungsiApplyEndDate.value }, { onConflict: 'key' })
      if (err1) throw err1
      if (err2) throw err2
      alert('정시 원서 접수 일정이 저장되었습니다.')
    }
  } catch (e) {
    console.error(e)
    alert('정시 일정 저장 중 오류가 발생했습니다.')
  } finally {
    jungsiPeriodLoading.value = false
  }
}

async function saveSusiApplyPeriod() {
  if (susiApplyStartDate.value && susiApplyEndDate.value && susiApplyStartDate.value > susiApplyEndDate.value) {
    alert('시작일은 종료일보다 이전이어야 합니다.')
    return
  }
  susiPeriodLoading.value = true
  try {
    if (supabase) {
      const { error: err1 } = await supabase.from('config').upsert({ key: 'susi_apply_start_date', value: susiApplyStartDate.value }, { onConflict: 'key' })
      const { error: err2 } = await supabase.from('config').upsert({ key: 'susi_apply_end_date', value: susiApplyEndDate.value }, { onConflict: 'key' })
      if (err1) throw err1
      if (err2) throw err2
      alert('수시 원서 접수 기간이 설정되었습니다.')
    }
  } catch (e) {
    console.error(e)
    alert('기간 저장 중 오류가 발생했습니다.')
  } finally {
    susiPeriodLoading.value = false
  }
}

async function toggleAllowAreaEdit() {
  allowAreaEdit.value = !allowAreaEdit.value
  areaEditLoading.value = true
  localStorage.setItem('pcm_allow_area_edit', String(allowAreaEdit.value))
  if (supabase) {
    try {
      await supabase
        .from('config')
        .upsert({ key: 'allow_area_edit', value: String(allowAreaEdit.value) }, { onConflict: 'key' })
    } catch (e) {
      console.error(e)
    } finally {
      areaEditLoading.value = false
    }
  } else {
    areaEditLoading.value = false
  }
}

async function toggleEnableRuralSystem() {
  enableRuralSystem.value = !enableRuralSystem.value
  ruralSystemLoading.value = true
  localStorage.setItem('pcm_enable_rural_system', String(enableRuralSystem.value))
  if (supabase) {
    try {
      const { error } = await supabase
        .from('config')
        .upsert({ key: 'enable_rural_system', value: String(enableRuralSystem.value) }, { onConflict: 'key' })
      if (error) throw error
      alert(`농어촌 전형 시스템이 ${enableRuralSystem.value ? '활성화' : '비활성화'}되었습니다. 전체 화면을 새로고침하고 로그아웃합니다.`)
      await auth.logout()
      const baseUrl = import.meta.env.BASE_URL || '/'
      const targetPath = baseUrl.endsWith('/') ? `${baseUrl}login` : `${baseUrl}/login`
      window.location.href = targetPath
    } catch (e) {
      console.error(e)
      alert('농어촌 시스템 설정 저장 중 오류가 발생했습니다.')
    } finally {
      ruralSystemLoading.value = false
    }
  } else {
    ruralSystemLoading.value = false
  }
}

async function toggleEnableExamIntentSystem() {
  enableExamIntentSystem.value = !enableExamIntentSystem.value
  examIntentSystemLoading.value = true
  localStorage.setItem('pcm_enable_exam_intent_system', String(enableExamIntentSystem.value))
  if (supabase) {
    try {
      const { error } = await supabase
        .from('config')
        .upsert({ key: 'enable_exam_intent_system', value: String(enableExamIntentSystem.value) }, { onConflict: 'key' })
      if (error) throw error
      alert(`수능응시 · 수시/정시 원서접수계획 등록 시스템이 ${enableExamIntentSystem.value ? '활성화' : '비활성화'}되었습니다.`)
    } catch (e) {
      console.error(e)
      alert('설정 저장 중 오류가 발생했습니다.')
    } finally {
      examIntentSystemLoading.value = false
    }
  } else {
    examIntentSystemLoading.value = false
  }
}

async function toggleEnableJuniorCollegeSystem() {
  enableJuniorCollegeSystem.value = !enableJuniorCollegeSystem.value
  juniorCollegeSystemLoading.value = true
  localStorage.setItem('pcm_enable_junior_college_system', String(enableJuniorCollegeSystem.value))
  if (supabase) {
    try {
      const { error } = await supabase
        .from('config')
        .upsert({ key: 'enable_junior_college_system', value: String(enableJuniorCollegeSystem.value) }, { onConflict: 'key' })
      if (error) throw error
      alert(`전문대학 학교장 추천 시스템이 ${enableJuniorCollegeSystem.value ? '활성화' : '비활성화'}되었습니다.`)
    } catch (e) {
      console.error(e)
      alert('설정 저장 중 오류가 발생했습니다.')
    } finally {
      juniorCollegeSystemLoading.value = false
    }
  } else {
    juniorCollegeSystemLoading.value = false
  }
}

async function saveSchoolName() {
  schoolNameLoading.value = true
  try {
    const finalName = await setSchoolNameConfig(inputSchoolName.value)
    inputSchoolName.value = finalName
    alert('학교 이름이 \'' + finalName + '\'(으)로 설정되었습니다.')
  } catch (e) {
    console.error(e)
    alert('학교 이름 저장 도중 오류가 발생했습니다.')
  } finally {
    schoolNameLoading.value = false
  }
}

async function saveClassCount() {
  if (!supabase) return
  classCountLoading.value = true
  try {
    const { error } = await supabase
      .from('config')
      .upsert({ key: 'class_count', value: String(classCount.value) })

    if (error) throw error
    localStorage.setItem('pcm_class_count', String(classCount.value))
    alert('3학년 학급 수가 ' + classCount.value + '반으로 변경되었습니다.')
  } catch (e) {
    console.error(e)
    alert('학급 수 변경 도중 오류가 발생했습니다.')
  } finally {
    classCountLoading.value = false
  }
}

async function saveDisclosureCount() {
  if (!disclosureCount.value || disclosureCount.value < 1) {
    dialog.alert('재학생 수를 1명 이상으로 입력해 주세요.')
    return
  }
  disclosureCountLoading.value = true
  try {
    await setDisclosureCount(disclosureCount.value)
    syncResult.value = ''
    dialog.alert(`정보공시 재학생 수가 ${disclosureCount.value}명으로 저장되었습니다.`)
  } catch (e) {
    console.error('saveDisclosureCount error:', e)
    dialog.alert(`저장 도중 오류가 발생했습니다: ${e.message || e}`)
  } finally {
    disclosureCountLoading.value = false
  }
}

async function doSyncPercentQuotas() {
  if (!disclosureCount.value || disclosureCount.value < 1) {
    alert('먼저 정보공시 재학생 수를 저장해 주세요.')
    return
  }
  syncLoading.value = true
  syncResult.value = ''
  try {
    const res = await syncRegionalToUniversities()
    const updated = res.updatedCount || 0
    const created = res.count || 0
    if (updated > 0 || created > 0) {
      syncResult.value = '✅ 완료: 신규 ' + created + '건 등록, 기존 ' + updated + '건 업데이트.\n대학 설정 탭과 결과 보고서를 새로고침하면 적용됩니다.'
    } else {
      syncResult.value = '업데이트할 항목이 없습니다. (엑셀 데이터가 없거나 이미 최신 상태)'
    }
    if (res.percentWarnings && res.percentWarnings.length > 0) {
      syncResult.value += '\n⚠️ 처리 안된 항목:\n' + res.percentWarnings.join('\n')
    }
  } catch (e) {
    syncResult.value = '❌ 오류: ' + (e.message || '동기화 중 오류 발생')
  } finally {
    syncLoading.value = false
  }
}
async function saveRegCode() {
  if (!supabase) return
  regCodeLoading.value = true
  try {
    const { error } = await supabase
      .from('config')
      .upsert({ key: 'registration_code', value: regCode.value })

    if (error) throw error
    alert('학생 가입코드가 변경되었습니다.')
  } catch (e) {
    console.error(e)
    alert('가입코드 변경 도중 오류가 발생했습니다.')
  } finally {
    regCodeLoading.value = false
  }
}

async function saveOpenAIKey() {
  if (!supabase) return
  openaiLoading.value = true
  try {
    const val = openaiKey.value.trim()
    const { error } = await supabase
      .from('config')
      .upsert({ key: 'openai_api_key', value: val }, { onConflict: 'key' })

    if (error) throw error
    hasOpenAIKey.value = !!val
    openaiKey.value = ''
    alert('OpenAI API Key가 저장되었습니다.')
  } catch (e) {
    console.error(e)
    alert('OpenAI Key 저장 도중 오류가 발생했습니다.')
  } finally {
    openaiLoading.value = false
  }
}

async function handleSaveGeminiKey() {
  geminiLoading.value = true
  geminiTestResult.value = null
  try {
    const val = geminiKeyInput.value.trim()
    await saveGeminiApiKey(val)
    hasGeminiKey.value = !!val
    geminiKeyInput.value = ''
    loadComprehensiveReportForTargetYear()
    alert(val ? 'Google Gemini API Key가 저장되었습니다.' : 'Gemini API Key가 삭제되었습니다.')
  } catch (e) {
    console.error(e)
    alert('Gemini API Key 저장 중 오류가 발생했습니다: ' + (e.message || ''))
  } finally {
    geminiLoading.value = false
  }
}

async function loadComprehensiveReportForTargetYear() {
  try {
    const report = await fetchComprehensiveAiReport(aiTargetAcademicYear.value)
    comprehensiveAiReportState.value = report
  } catch (e) {
    comprehensiveAiReportState.value = null
  }
}

function handleAiTargetYearChange() {
  loadComprehensiveReportForTargetYear()
}

async function handleGenerateAllStatAiReport() {
  const key = await getGeminiApiKey()
  if (!key) {
    alert('Google Gemini API Key가 등록되어 있지 않습니다. 위 카드에서 API Key를 먼저 저장해 주세요.')
    return
  }

  const yr = aiTargetAcademicYear.value
  const labelOf = (id) => COMPREHENSIVE_AI_SECTIONS.find(s => s.id === id)?.label || id
  const numOf = (id) => COMPREHENSIVE_AI_SECTIONS.findIndex(s => s.id === id) + 1
  const total = COMPREHENSIVE_AI_SECTIONS.length

  // 지난 사이클이 중간에 멈췄다면(예: 4번에서 한도 소진) 묻지 않고 그 주제부터 이어서 진행
  const existing = await fetchComprehensiveAiReport(yr).catch(() => null)
  const pending = existing?.sectionMeta
    ? (existing.incompleteSections || []).filter(id => COMPREHENSIVE_AI_SECTIONS.some(s => s.id === id))
    : []
  const isResume = pending.length > 0 && pending.length < total

  const stopReasonText = (f) => {
    if (f.kind === 'quota') return 'Gemini 호출 한도를 모두 사용했습니다. 한도는 보통 매일 한국시간 오후 4~5시쯤 회복됩니다.'
    if (f.kind === 'busy') return 'Google 서버가 바쁘거나 응답이 늦습니다. 몇 분 뒤 다시 시도해 주세요.'
    if (f.kind === 'key') return 'API Key에 문제가 있습니다. 위 카드에서 API Key를 확인해 주세요.'
    return '아래 오류 내용을 확인해 주세요.'
  }

  isGeneratingAllAi.value = true
  allAiProgressMessage.value = isResume ? `${numOf(pending[0])}번 ${labelOf(pending[0])}부터 이어서 진행합니다...` : ''
  try {
    const payload = await compileComprehensiveStatPayload(yr)
    const runOnce = (onlySections, existingReport) => generateComprehensiveAiStatReport(
      key, yr, payload, (msg) => { allAiProgressMessage.value = msg }, { onlySections, existingReport }
    )

    let res = await runOnce(isResume ? pending : null, existing)
    let ranFull = !isResume
    comprehensiveAiReportState.value = res.report

    // 이어서 진행해 한 사이클을 완성했으면: 한도가 남아 있을 수 있으니 1번부터 다시 할지 묻기
    if (res.cycleComplete && isResume) {
      await loadComprehensiveAiReport(yr, true)
      const again = await dialog.confirm({
        title: '✨ 1사이클 완성',
        message: `중단됐던 ${numOf(pending[0])}번 ${labelOf(pending[0])}부터 ${total}번까지 이어서 생성해 ${total}개 주제가 모두 채워졌습니다.\n\n호출 한도가 남아 있다면 1번(종합 총평)부터 다시 진행해 전체를 최신 내용으로 새로 만들까요?\n(중간에 한도가 다 되면 거기서 멈추고, 다음에 누를 때 그 주제부터 이어집니다. 기존 내용은 새로 만들어질 때까지 그대로 유지됩니다.)`,
        confirmText: '1번부터 다시 진행',
        cancelText: '여기서 마치기'
      })
      if (again) {
        ranFull = true
        allAiProgressMessage.value = '1번 종합 총평부터 다시 진행합니다...'
        res = await runOnce(null, res.report)
        comprehensiveAiReportState.value = res.report
      } else {
        return
      }
    }

    await loadComprehensiveAiReport(yr, true)

    if (res.cycleComplete) {
      await dialog.alert({
        title: '✨ 대입통계 전체 AI 심층 분석 완료',
        message: `${yr}학년도 AI 심층 분석 ${ranFull ? `${total}개 주제가 모두` : '남은 주제가'} 생성되어 DB에 저장되었습니다.\n\n'대입 통계 시스템'의 각 탭(대학 그룹별 분석, 성적대별 경향, 학년별 성적비교, 학부모 상담 등)에 바로 반영됩니다.`
      })
    } else {
      const f = res.failure
      const doneText = res.done.length > 0
        ? `이번에 완료·저장된 주제: ${res.done.map(id => `${numOf(id)}번 ${labelOf(id)}`).join(', ')}\n\n`
        : ''
      await dialog.alert({
        title: `AI 심층 분석 중단 (${numOf(f.id)}번 ${f.label}에서 멈춤)`,
        message: `${doneText}${stopReasonText(f)}\n\n다음에 이 버튼을 누르면 ${numOf(f.id)}번 ${f.label}부터 ${total}번까지 자동으로 이어서 진행합니다. 아직 생성되지 않은 주제는 기존 내용 또는 자동 진단 문구가 그대로 표시됩니다.\n\n[오류 내용]\n${f.message}`,
        level: 'error'
      })
    }
  } catch (err) {
    console.error('전체 AI 분석 실패:', err)
    await dialog.alert({
      title: 'AI 심층 분석 생성 실패',
      message: err.message || 'Gemini API 호출 중 오류가 발생했습니다.',
      level: 'error'
    })
  } finally {
    isGeneratingAllAi.value = false
    allAiProgressMessage.value = ''
  }
}

async function handleFetchGeminiModels(isAutoFallback = false) {
  const key = geminiKeyInput.value.trim() || await getGeminiApiKey()
  if (!key) {
    if (!isAutoFallback) {
      alert('API Key를 먼저 입력하시거나 저장해 주세요.')
    }
    return
  }

  isFetchingModels.value = true
  try {
    const res = await fetchAvailableGeminiModels(key)
    if (res && res.models && res.models.length > 0) {
      geminiAvailableModels.value = res.models
      // 사용자가 직접 '모델선택'을 눌렀거나, 현재 선택된 모델이 검색 목록에 없으면 최신 기본 권장 모델로 자동 설정
      if (!isAutoFallback || !res.models.some(m => m.id === selectedGeminiModel.value)) {
        if (res.defaultModel) {
          selectedGeminiModel.value = res.defaultModel
          await saveSelectedGeminiModel(res.defaultModel).catch(() => {})
        }
      }
      if (!isAutoFallback) {
        const defaultModelObj = res.models.find(m => m.id === res.defaultModel)
        geminiTestResult.value = {
          success: true,
          message: `사용 가능한 Gemini 모델 ${res.models.length}개를 검색했습니다. (기본 권장: ${defaultModelObj?.label || selectedGeminiModel.value})`
        }
      }
    }
  } catch (err) {
    console.error('Gemini 모델 목록 검색 실패:', err)
    if (!isAutoFallback) {
      geminiTestResult.value = {
        success: false,
        message: `모델 검색 실패: ${err.message || '사용 가능한 모델 목록을 가져올 수 없습니다.'}`
      }
    }
  } finally {
    isFetchingModels.value = false
  }
}

async function handleGeminiModelChange() {
  if (selectedGeminiModel.value) {
    await saveSelectedGeminiModel(selectedGeminiModel.value).catch(e => console.warn(e))
    console.log('[SettingsTab] Gemini 모델 변경 즉시 저장 완료:', selectedGeminiModel.value)
  }
}

async function handleTestGeminiKey() {
  geminiTestLoading.value = true
  geminiTestResult.value = null
  try {
    const targetKey = geminiKeyInput.value.trim() || undefined
    const chosenModel = selectedGeminiModel.value || 'gemini-3.8-flash'
    const res = await testGeminiApiKey(targetKey, chosenModel)
    if (res.success) {
      await saveSelectedGeminiModel(chosenModel)
      geminiTestResult.value = {
        success: true,
        message: `연결 성공! Google Gemini API (${chosenModel}) 정상 응답을 확인하여 기본 모델로 저장되었습니다.`
      }
    } else {
      geminiTestResult.value = {
        success: false,
        message: `연결 실패: ${res.error}`
      }
      // 연결 테스트 실패 시, 사용 가능한 모델을 다시 검색해서 드롭다운 자동 갱신
      handleFetchGeminiModels(true)
    }
  } catch (e) {
    geminiTestResult.value = {
      success: false,
      message: `테스트 오류: ${e.message || '네트워크 오류'}`
    }
    // 연결 테스트 실패 시, 사용 가능한 모델을 다시 검색해서 드롭다운 자동 갱신
    handleFetchGeminiModels(true)
  } finally {
    geminiTestLoading.value = false
  }
}

async function handleDeleteGeminiKey() {
  if (!confirm('저장된 Google Gemini API Key를 삭제하시겠습니까? 삭제 시 실시간 AI 심층 분석 대신 동적 알고리즘 진단 모드가 동작합니다.')) {
    return
  }
  geminiLoading.value = true
  geminiTestResult.value = null
  try {
    await saveGeminiApiKey('')
    hasGeminiKey.value = false
    geminiKeyInput.value = ''
    loadComprehensiveReportForTargetYear()
    alert('Gemini API Key가 삭제되었습니다.')
  } catch (e) {
    console.error(e)
    alert('삭제 오류: ' + (e.message || ''))
  } finally {
    geminiLoading.value = false
  }
}



async function resetApplicationsOnly() {
  if (!supabase) return
  if (!(await dialog.confirm({
    title: '⚠️ 지원 현황 초기화 경고',
    message: `학생들이 제출한 모든 대입 학교장추천 희망서와 서명, 추천 확정 및 포기원 데이터가 영구 삭제됩니다. 계속하시겠습니까?\n\n※ 삭제 전에 현재 자료를 ${getDefaultArchiveYear()}학년도 보관함에 자동 보관합니다. (스토리지의 서명·스캔 이미지 파일은 보관되지 않습니다)`,
    confirmText: '지원 현황만 초기화',
    level: 'danger',
    dangerNotice: '이 작업은 취소할 수 없습니다. 모든 학급의 학생 신청 목록 및 스토리지 서명/문서 파일이 완전 삭제됩니다.',
    finalConfirmText: '확인 및 삭제'
  }))) return

  resetAppLoading.value = true
  try {
    // 0. 학년도 보관함에 먼저 보관 (실패하면 예외 → 아무것도 지우지 않고 중단)
    await archiveBeforeReset(['principal'], '학교장추천 지원의사 현황 초기화')

    // 1. Supabase Storage 서명 및 보관 문서 파일 일괄 전면 삭제
    await clearAllApplicationStorage()

    // 2. DB applications 레코드 삭제
    const { error: appErr } = await supabase
      .from('applications')
      .delete()
      .gt('created_at', '1970-01-01')

    if (appErr) throw appErr

    try {
      const { data: rList1 } = await supabase.from('timeline_rounds').select('id')
      if (rList1 && rList1.length > 0) {
        for (const r of rList1) {
          try { await supabase.from('timeline_rounds').update({ status: 'DRAFT' }).eq('id', r.id) } catch {}
        }
      }
    } catch {}

    try {
      const userRes = await supabase.auth.getUser()
      if (userRes?.data?.user) {
        await supabase.from('audit_logs').insert({
          actor_id: userRes.data.user.id,
          action: 'RESET_APPLICATIONS_ONLY',
          details: { message: '교사용/학생용 지원 현황 데이터 및 서명/문서 스토리지 파일 일괄 삭제 초기화' }
        })
      }
    } catch {}

    alert('학생들의 지원 현황 및 서명 파일이 성공적으로 초기화되었습니다.')
  } catch (e) {
    console.error(e)
    alert(e.message || '지원 현황 초기화 작업 중 오류가 발생했습니다.')
  } finally {
    resetAppLoading.value = false
  }
}

async function resetAllSystemData() {
  if (!supabase) return
  if (!(await dialog.confirm({
    title: '🚨 시스템 전체 초기화 경고',
    message: `지원 현황을 포함한 대학 목록, 지역 정원 요강, 정보공시 재학생 설정 및 학생 마스터 DB, 서명 스토리지 파일 등 모든 데이터가 완전히 소멸됩니다. 정말로 공장 초기화를 진행하시겠습니까?\n\n※ 삭제 전에 학교장추천·농어촌 자료를 ${getDefaultArchiveYear()}학년도 보관함에 자동 보관합니다. (스토리지의 서명·스캔 이미지 파일은 보관되지 않습니다)`,
    confirmText: '모든 데이터 초기화',
    level: 'danger',
    dangerNotice: '모든 데이터베이스 테이블과 서명 스토리지 파일이 완전히 초기화됩니다. 이 작업은 즉각 반영되며 절대 취소할 수 없습니다.',
    finalConfirmText: '공장 초기화 최종 확정'
  }))) return

  resetAllLoading.value = true
  try {
    // 0. 학년도 보관함에 먼저 보관 (실패하면 예외 → 아무것도 지우지 않고 중단)
    await archiveBeforeReset(['principal', 'rural'], '시스템 전체 초기화')

    // 1. 모든 Storage 버킷 (signatures, documents, rural_signatures) 파일 전면 삭제
    await clearAllApplicationStorage()
    await clearAllRuralStorage()

    // 2. 모든 DB 테이블 데이터 삭제
    await supabase.from('applications').delete().not('id', 'is', null)
    await supabase.from('universities').delete().not('id', 'is', null)
    await supabase.from('regional_recommendations').delete().not('id', 'is', null)
    await supabase.from('enrolled_students').delete().not('id', 'is', null)
    await supabase.from('config').update({ value: null }).neq('key', 'openai_api_key')
    try {
      const { data: rList2 } = await supabase.from('timeline_rounds').select('id')
      if (rList2 && rList2.length > 0) {
        for (const r of rList2) {
          try { await supabase.from('timeline_rounds').update({ status: 'DRAFT' }).eq('id', r.id) } catch {}
        }
      }
    } catch {}
    await supabase.from('audit_logs').delete().not('id', 'is', null)

    try {
      const userRes = await supabase.auth.getUser()
      if (userRes?.data?.user) {
        await supabase.from('audit_logs').insert({
          actor_id: userRes.data.user.id,
          action: 'RESET_ALL_SYSTEM_DATA',
          details: { message: '시스템 전체 데이터 공장 초기화 완료' }
        })
      }
    } catch {}

    disclosureCount.value = null
    classCount.value = 11
    inputSchoolName.value = '우리고등학교'
    
    alert('시스템의 모든 설정 및 데이터베이스 초기화가 완료되었습니다.')
    window.location.reload()
  } catch (e) {
    console.error(e)
    alert(e.message || '시스템 데이터 전체 초기화 작업 중 오류가 발생했습니다.')
  } finally {
    resetAllLoading.value = false
  }
}

onMounted(() => {
  loadConfig()
})
</script>
