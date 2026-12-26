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
        <span class="text-10 font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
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
          class="text-11 font-semibold px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-700 border border-slate-200 transition-colors cursor-pointer"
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

    <!-- 대입 일정 · 학사일정 (로그인 화면 캘린더 · 출석부) -->
    <div class="bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700 rounded-xl p-6 shadow-sm space-y-3">
      <h2 class="text-base font-bold text-slate-800 dark:text-white mb-2 flex items-center gap-2">
        <span class="w-1 h-3 bg-emerald-600 rounded-full"></span>
        대입 일정 · 학사일정 (로그인 화면 캘린더 · 출석부)
      </h2>
      <AdmissionSchedulePanel />
      <SchoolEventsPanel />
    </div>
  </div>
</template>

<script setup>
// 관리자 > 학교 설정: 학교 이름 · 로그인 화면 시스템 명칭 · 학교별 기능 · 학생 가입코드
import { ref, onMounted } from 'vue'
import AdmissionSchedulePanel from './AdmissionSchedulePanel.vue'
import SchoolEventsPanel from './SchoolEventsPanel.vue'
import { supabase } from '../../utils/supabaseClient'
import { fetchSchoolName, setSchoolNameConfig } from '../../utils/schoolConfig'
import { fetchLoginSystemName, saveLoginSystemName, RECOMMENDED_SYSTEM_NAMES } from '../../api/suiteModulesApi.js'
import { popup } from '../common/popup.js'

const inputSchoolName = ref('')
const schoolNameLoading = ref(false)

const inputLoginSystemName = ref('')
const loginSystemNameLoading = ref(false)
const recommendedNames = RECOMMENDED_SYSTEM_NAMES

const regCode = ref('')
const regCodeLoading = ref(false)

const showHsAdmissionTab = ref(false)
const hsAdmissionLoading = ref(false)

async function load() {
  inputSchoolName.value = await fetchSchoolName()
  inputLoginSystemName.value = await fetchLoginSystemName()
  if (!supabase) return
  try {
    const { data } = await supabase.from('config').select('key, value').in('key', ['registration_code', 'stat_show_hs_admission_tab'])
    for (const r of data || []) {
      if (r.key === 'stat_show_hs_admission_tab') showHsAdmissionTab.value = String(r.value ?? '').trim() === 'true'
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
    await popup.tell({
      title: '시스템 명칭 저장 완료',
      message: `로그인 화면 시스템 명칭이 '${inputLoginSystemName.value}'(으)로 저장되었습니다.`
    })
  } catch (e) {
    await popup.tell({ title: '저장 실패', message: e.message || '저장 중 오류가 발생했습니다.', tone: 'fail' })
  } finally {
    loginSystemNameLoading.value = false
  }
}

async function toggleHsAdmissionTab(on) {
  if (!supabase) return
  hsAdmissionLoading.value = true
  try {
    const { error } = await supabase.from('config').upsert({ key: 'stat_show_hs_admission_tab', value: on ? 'true' : 'false' })
    if (error) throw error
    showHsAdmissionTab.value = on
    localStorage.setItem('ggs_show_hs_admission_tab', on ? 'true' : 'false')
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
