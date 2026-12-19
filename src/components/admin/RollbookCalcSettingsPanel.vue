<template>
  <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-3">
    <div>
      <p class="text-sm font-bold text-slate-900 dark:text-white m-0">⚙️ 출석부 계산 기준</p>
      <p class="text-[11px] text-slate-500 m-0 mt-0.5 leading-relaxed">
        교외체험학습 잔여일수·유급 기준·결석계 문구에 쓰입니다. 저장한 뒤 사이드바의 '🔄 새로고침'을 누르면 출석부에 반영됩니다.
        휴일·행사는 관리자 환경설정 &gt; 학사일정에서 관리합니다.
      </p>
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

    <!-- 결석계 본문의 학업성적관리규정 조항 -->
    <div class="pt-3 border-t border-slate-200/60 dark:border-slate-800 space-y-1.5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <span class="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
          <span>📝</span>
          <span>결석계 근거 조항 (학업성적관리규정)</span>
        </span>
        <span class="text-[10px] text-slate-400">비우면 조항 번호 없이 '학업성적관리규정'만 씁니다</span>
      </div>
      <div class="flex items-center flex-wrap gap-2">
        <span class="text-xs text-slate-600 dark:text-slate-300">학업성적관리규정</span>
        <input
          v-model="absenceRuleArticlesInput"
          type="text"
          maxlength="60"
          placeholder="예: 24조 및 25조"
          class="w-44 text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-2 focus:outline-none focus:ring-2 focus:ring-indigo-400 text-slate-800 dark:text-white"
        />
        <span class="text-xs text-slate-600 dark:text-slate-300">에 의거</span>
        <button
          type="button"
          @click="saveRollbookAbsenceRuleArticles"
          :disabled="absenceRuleArticlesLoading"
          class="text-xs font-bold text-white bg-slate-700 hover:bg-slate-800 disabled:opacity-50 border-none rounded-lg px-3.5 py-2 cursor-pointer transition-colors whitespace-nowrap ml-auto"
        >
          {{ absenceRuleArticlesLoading ? '저장 중…' : '조항 저장' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
// 학년 출석관리 > 환경설정: 출석부 계산 기준 (예전 관리자 환경설정 '5) 학년 출석관리')
//  · config: rollbook_experience_limit_days / rollbook_academic_days / rollbook_absence_rule_articles
import { ref, onMounted } from 'vue'
import { supabase } from '../../utils/supabaseClient.js'

const experienceLimitDaysInput = ref('20')
const experienceLimitLoading = ref(false)
const academicDaysInput = ref('190')
const academicDaysLoading = ref(false)
const absenceRuleArticlesInput = ref('')
const absenceRuleArticlesLoading = ref(false)

async function load() {
  const keys = ['rollbook_experience_limit_days', 'rollbook_academic_days', 'rollbook_absence_rule_articles']
  const configMap = {}
  try {
    if (supabase) {
      const { data, error } = await supabase.from('config').select('key, value').in('key', keys)
      if (error) throw error
      ;(data || []).forEach(r => { configMap[r.key] = r.value })
    }
  } catch (e) {
    console.error('Error loading rollbook settings:', e)
  }
  const dbExpLimit = configMap['rollbook_experience_limit_days'] || localStorage.getItem('pcm_rollbook_experience_limit_days') || '20'
  experienceLimitDaysInput.value = String(Number(dbExpLimit) > 0 ? Number(dbExpLimit) : 20)
  localStorage.setItem('pcm_rollbook_experience_limit_days', experienceLimitDaysInput.value)

  const dbAcademicDays = configMap['rollbook_academic_days'] || localStorage.getItem('pcm_rollbook_academic_days') || '190'
  academicDaysInput.value = String(Number(dbAcademicDays) > 0 ? Math.round(Number(dbAcademicDays)) : 190)
  localStorage.setItem('pcm_rollbook_academic_days', academicDaysInput.value)

  absenceRuleArticlesInput.value = configMap['rollbook_absence_rule_articles'] || ''
}
onMounted(load)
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

async function saveRollbookAbsenceRuleArticles() {
  absenceRuleArticlesLoading.value = true
  try {
    const v = String(absenceRuleArticlesInput.value || '').replace(/\s+/g, ' ').trim()
    if (supabase) {
      const { error } = await supabase.from('config').upsert({ key: 'rollbook_absence_rule_articles', value: v }, { onConflict: 'key' })
      if (error) throw error
    }
    localStorage.setItem('pcm_rollbook_absence_rule_articles', v)
    absenceRuleArticlesInput.value = v
    alert(v ? `결석계 근거 조항이 '학업성적관리규정 ${v}'(으)로 저장되었습니다.` : '결석계 근거 조항을 비웠습니다. (학업성적관리규정만 표시)')
  } catch (e) {
    console.error(e)
    alert('결석계 근거 조항 저장 중 오류가 발생했습니다: ' + e.message)
  } finally {
    absenceRuleArticlesLoading.value = false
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
</script>
