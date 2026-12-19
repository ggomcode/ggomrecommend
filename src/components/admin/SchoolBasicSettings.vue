<template>
  <div class="flex flex-col gap-6 mb-6">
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

    <!-- 3학년 학급 수 (학년도별 표에서 자동) -->
    <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
      <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
        <span class="w-1 h-3 bg-blue-600 rounded-full"></span>
        3학년 학급 수
      </h2>
      <p class="text-xs text-slate-400 mb-3">교사 화면의 '조회 학급 선택' 드롭다운에 표시될 3학년 반 개수입니다. 아래 '학년도별 학급 수 · 학생 수' 표의 지금 학년도 3학년 값을 그대로 씁니다.</p>
      <p v-if="seniorClassCount" class="text-sm text-slate-700 dark:text-slate-200 m-0">
        {{ seniorSchoolYear }}학년도 3학년: <strong class="text-blue-600">{{ seniorClassCount }}반</strong> <span class="text-xs text-slate-400">(자동)</span>
      </p>
      <p v-else class="text-xs text-amber-600 m-0">
        ⚠️ {{ seniorSchoolYear }}학년도 3학년 학급 수가 아직 없습니다. 아래 표에 입력하세요. (입력 전에는 예전 값 {{ legacyClassCount }}반을 씁니다)
      </p>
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

    <!-- 학교별 기능 켜기·끄기 -->
    <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm">
      <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
        <span class="w-1 h-3 bg-blue-600 rounded-full"></span>
        학교별 기능
      </h2>
      <p class="text-xs text-slate-400 mb-3">우리 학교에서 쓰는 기능만 켭니다.</p>
      <label class="flex items-start gap-2.5 cursor-pointer">
        <input type="checkbox" class="mt-0.5 w-4 h-4 accent-blue-600" :checked="showHsAdmissionTab" :disabled="hsAdmissionLoading" @change="toggleHsAdmissionTab($event.target.checked)" />
        <span class="text-sm text-slate-700 dark:text-slate-200">
          <b>대입 통계 › '고입 설명회 특화' 탭 표시</b>
          <span class="block text-xs text-slate-400 mt-0.5">중3 학부모 대상 고입 설명회용 화면입니다. 내용이 학교 실정(농어촌 자격 등)에 맞는 학교만 켜세요.</span>
        </span>
        <span v-if="hsAdmissionLoading" class="text-xs text-slate-400 ml-auto">저장 중…</span>
      </label>
    </div>

    <!-- 학생 회원가입 설정 -->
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
  </div>
</template>

<script setup>
// 관리자 > 학교 설정: 학교 이름 · 로그인 화면 시스템 명칭 · 3학년 학급 수(자동) · 정보공시 재학생 수 · 학생 가입코드
//  (예전 '환경 설정' 탭에서 옮겨 옴)
import { ref, onMounted } from 'vue'
import { supabase } from '../../utils/supabaseClient'
import { fetchSchoolName, setSchoolNameConfig } from '../../utils/schoolConfig'
import { getDisclosureCount, setDisclosureCount, syncRegionalToUniversities } from '../../api/admin.js'
import { fetchLoginSystemName, saveLoginSystemName, RECOMMENDED_SYSTEM_NAMES } from '../../api/suiteModulesApi.js'
import { dialog } from '../common/dialog.js'

defineProps({
    seniorSchoolYear: { type: Number, required: true },
    seniorClassCount: { type: Number, default: null },
  })

const inputSchoolName = ref('')
const schoolNameLoading = ref(false)

const inputLoginSystemName = ref('')
const loginSystemNameLoading = ref(false)
const recommendedNames = RECOMMENDED_SYSTEM_NAMES

const legacyClassCount = ref(11)

const disclosureCount = ref(null)
const disclosureCountLoading = ref(false)
const syncLoading = ref(false)
const syncResult = ref('')

const regCode = ref('')
const regCodeLoading = ref(false)

const showHsAdmissionTab = ref(false)
const hsAdmissionLoading = ref(false)

async function load() {
  inputSchoolName.value = await fetchSchoolName()
  inputLoginSystemName.value = await fetchLoginSystemName()
  disclosureCount.value = await getDisclosureCount()
  if (!supabase) return
  try {
    const { data } = await supabase.from('config').select('key, value').in('key', ['class_count', 'registration_code', 'stat_show_hs_admission_tab'])
    for (const r of data || []) {
      if (r.key === 'stat_show_hs_admission_tab') showHsAdmissionTab.value = String(r.value ?? '').trim() === 'true'
      if (r.key === 'class_count') legacyClassCount.value = Number(r.value) || 11
      if (r.key === 'registration_code') regCode.value = r.value != null ? String(r.value).trim() : ''
    }
  } catch (e) {
    console.error('school settings load:', e)
  }
}
onMounted(load)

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
    await dialog.alert({ title: '저장 실패', message: e.message || '저장 중 오류가 발생했습니다.', level: 'error' })
  } finally {
    loginSystemNameLoading.value = false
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

async function toggleHsAdmissionTab(on) {
  if (!supabase) return
  hsAdmissionLoading.value = true
  try {
    const { error } = await supabase.from('config').upsert({ key: 'stat_show_hs_admission_tab', value: on ? 'true' : 'false' })
    if (error) throw error
    showHsAdmissionTab.value = on
    localStorage.setItem('pcm_show_hs_admission_tab', on ? 'true' : 'false')
  } catch (e) {
    console.error(e)
    alert('저장 도중 오류가 발생했습니다: ' + (e.message || e))
  } finally {
    hsAdmissionLoading.value = false
  }
}

async function saveRegCode() {
  if (!supabase) return
  regCodeLoading.value = true
  try {
    const { error } = await supabase.from('config').upsert({ key: 'registration_code', value: regCode.value })
    if (error) throw error
    alert('학생 가입코드가 변경되었습니다.')
  } catch (e) {
    console.error(e)
    alert('가입코드 변경 도중 오류가 발생했습니다.')
  } finally {
    regCodeLoading.value = false
  }
}
</script>