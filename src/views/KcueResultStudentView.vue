<template>
  <div class="min-h-screen bg-slate-50">
    <!-- 헤더 -->
    <header class="bg-white border-b border-slate-200 sticky top-0 z-20">
      <div class="max-w-xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-11 font-bold text-indigo-600 m-0 truncate">{{ schoolName }}</p>
          <h1 class="text-base font-black text-slate-900 m-0 truncate">대입 합불 입력</h1>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button @click="$router.push('/select-system')" class="px-3 py-2 rounded-lg text-xs font-bold text-slate-600 border border-slate-200 bg-white cursor-pointer">🏠 포털</button>
          <button @click="handleLogout" class="px-3 py-2 rounded-lg text-xs font-bold text-slate-600 border border-slate-200 bg-white cursor-pointer">로그아웃</button>
        </div>
      </div>
      <div class="max-w-xl mx-auto px-4 pb-2.5 text-xs text-slate-600">
        <span class="font-bold text-slate-900">{{ auth.studentName }}</span>
        <span class="ml-1.5">{{ auth.grade || 3 }}학년 {{ auth.classNo }}반 {{ auth.seqNo }}번 ({{ auth.studentCode }})</span>
      </div>
    </header>

    <main class="max-w-xl mx-auto px-4 py-5 space-y-4">
      <!-- 졸업생 -->
      <div v-if="!auth.isEnrolled" class="p-5 rounded-2xl bg-white border border-slate-200 text-sm text-slate-700 leading-relaxed">
        졸업생의 합격 결과는 선생님이 입력합니다. 결과를 알려주실 때는 진학 담당 선생님께 연락해 주세요.
      </div>

      <!-- 본인 확인 (처음: 연락처 + 지원 대학 퀴즈 + 패턴 설정 / 이후: 패턴) -->
      <StudentPatternAuth v-else-if="!sessionReady" :fixed-code="String(auth.studentCode || '')" @verified="onVerified" />

      <!-- 로딩 -->
      <div v-else-if="isLoading" class="py-16 text-center text-sm text-slate-500">
        <div class="w-8 h-8 mx-auto mb-3 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div>
        지원 내역을 불러오는 중입니다...
      </div>

      <!-- 오류 -->
      <div v-else-if="loadFailure" class="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
        {{ loadFailure }}
        <button @click="load" class="block mt-3 px-4 py-2 rounded-lg bg-white border border-rose-200 text-xs font-bold cursor-pointer">다시 시도</button>
      </div>

      <!-- 지원 내역 없음 -->
      <div v-else-if="apps.length === 0" class="p-5 rounded-2xl bg-white border border-slate-200 text-sm text-slate-700 leading-relaxed">
        아직 확인된 지원 내역이 없습니다.<br />
        원서를 접수했는데 보이지 않으면 담임 선생님께 알려 주세요.
      </div>

      <!-- 입력 -->
      <template v-else>
        <div class="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-900 leading-relaxed">
          발표가 나면 결과를 입력해 주세요.
          <p class="m-0 mt-2 font-bold">✏️ 입력한 뒤에도 <u>언제든지 고칠 수 있습니다.</u></p>
          <ul class="m-0 mt-1 pl-4 space-y-0.5">
            <li>예비 합격이 <strong>최종 합격</strong>으로 바뀌었을 때</li>
            <li>실수로 합격을 불합격으로(또는 반대로) 잘못 입력했을 때</li>
            <li>등록 여부나 예비 번호가 바뀌었을 때</li>
          </ul>
          <p class="m-0 mt-1">고치려면 아래에서 <strong>같은 지원을 다시 골라</strong> 새로 입력하세요. <strong>가장 나중에 입력한 내용</strong>이 반영됩니다.</p>
        </div>
        <KcueResultPanel
          :apps="apps"
          mode="student"
          :submit-fn="studentSubmitResult"
          :match-fn="studentConfirmMatch"
          :min-checks="minChecks"
          @changed="onChanged"
        />
      </template>
    </main>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useLoginStore } from '../stores/loginStore.js'
import { schoolName, fetchSchoolName } from '../utils/schoolConfig'
import KcueResultPanel from '../components/kcueResult/KcueResultPanel.vue'
import StudentPatternAuth from '../components/kcueResult/StudentPatternAuth.vue'
import {
  getStudentSession,
  clearStudentSession,
  studentLogout,
  studentFetchApps,
  studentConfirmMatch,
  studentSubmitResult,
  studentMinCheck,
} from '../api/kcueResultApi'
import { buildMinChecksFromPayload } from '../stat/utils/minScoreCheck'

const nav = useRouter()
const auth = useLoginStore()

const sessionReady = ref(false)
const isLoading = ref(false)
const loadFailure = ref('')
const apps = ref([])
const minChecks = ref({})   // 지원 건별 수능최저 판정 (참고)

async function onVerified() {
  sessionReady.value = true
  await load()
}

async function load() {
  isLoading.value = true
  loadFailure.value = ''
  try {
    const data = await studentFetchApps()
    apps.value = Array.isArray(data?.apps) ? data.apps : []
    // 수능최저 참고 (서버에 없으면 조용히 건너뜀)
    studentMinCheck().then((p) => { minChecks.value = buildMinChecksFromPayload(p) }).catch(() => {})
  } catch (e) {
    if (e.sessionExpired) {
      clearStudentSession()
      sessionReady.value = false
      return
    }
    loadFailure.value = e.message || '불러오지 못했습니다.'
  } finally {
    isLoading.value = false
  }
}

async function onChanged(evt) {
  if (evt?.sessionExpired) {
    clearStudentSession()
    sessionReady.value = false
    return
  }
  await load()
}

async function handleLogout() {
  await studentLogout()
  await auth.logout()
  nav.push('/login')
}

onMounted(async () => {
  fetchSchoolName().catch(() => {})
  if (!auth.isEnrolled) return
  if (getStudentSession(auth.studentCode)) {
    sessionReady.value = true
    await load()
    return
  }
})
</script>
