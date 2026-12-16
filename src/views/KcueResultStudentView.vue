<template>
  <div class="min-h-screen bg-slate-50">
    <!-- 헤더 -->
    <header class="bg-white border-b border-slate-200 sticky top-0 z-20">
      <div class="max-w-xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-[11px] font-bold text-indigo-600 m-0 truncate">{{ schoolName }}</p>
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

      <!-- 본인 확인 (서버 인증) -->
      <div v-else-if="!sessionReady" class="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-4">
        <div>
          <p class="text-base font-bold text-slate-900 m-0">본인 확인</p>
          <p class="text-xs text-slate-600 m-0 mt-1 leading-relaxed">
            합격 결과는 중요한 정보라서 한 번 더 확인합니다.<br />
            학생 본인 휴대전화 번호 <strong>전체</strong>를 입력하세요.
          </p>
        </div>
        <form @submit.prevent="verify" class="space-y-3">
          <input
            v-model="phone"
            type="tel"
            inputmode="numeric"
            autocomplete="tel"
            placeholder="010-0000-0000"
            maxlength="13"
            class="w-full px-3 py-3 rounded-xl border border-slate-300 text-base focus:outline-none focus:ring-2 focus:ring-indigo-500"
            :disabled="verifying"
          />
          <p v-if="verifyError" class="text-xs font-bold text-rose-600 m-0 p-2.5 rounded-xl bg-rose-50 border border-rose-200">{{ verifyError }}</p>
          <button
            type="submit"
            :disabled="verifying || phoneDigits.length < 10"
            class="w-full py-3 rounded-xl bg-indigo-600 text-white text-sm font-bold disabled:bg-slate-300 cursor-pointer"
          >{{ verifying ? '확인 중...' : '확인' }}</button>
        </form>
      </div>

      <!-- 로딩 -->
      <div v-else-if="loading" class="py-16 text-center text-sm text-slate-500">
        <div class="w-8 h-8 mx-auto mb-3 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div>
        지원 내역을 불러오는 중입니다...
      </div>

      <!-- 오류 -->
      <div v-else-if="loadError" class="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
        {{ loadError }}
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
          발표가 나면 결과를 입력해 주세요. 잘못 입력했으면 같은 지원을 다시 골라 고칠 수 있고,
          <strong>가장 나중에 입력한 내용</strong>이 반영됩니다.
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
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { schoolName, fetchSchoolName } from '../utils/schoolConfig'
import KcueResultPanel from '../components/kcueResult/KcueResultPanel.vue'
import {
  getStudentSession,
  clearStudentSession,
  studentLogin,
  studentLogout,
  studentFetchApps,
  studentConfirmMatch,
  studentSubmitResult,
  studentMinCheck,
} from '../api/kcueResultApi'
import { buildMinChecksFromPayload } from '../stat/utils/minScoreCheck'

const router = useRouter()
const auth = useAuthStore()

const sessionReady = ref(false)
const phone = ref('')
const verifying = ref(false)
const verifyError = ref('')
const loading = ref(false)
const loadError = ref('')
const apps = ref([])
const minChecks = ref({})   // 지원 건별 수능최저 판정 (참고)

const phoneDigits = computed(() => String(phone.value || '').replace(/\D/g, ''))

async function verify() {
  verifyError.value = ''
  verifying.value = true
  try {
    const res = await studentLogin(auth.studentCode, phoneDigits.value)
    if (!res.ok) {
      verifyError.value = res.message || '확인하지 못했습니다.'
      return
    }
    phone.value = ''
    sessionReady.value = true
    await load()
  } catch (e) {
    verifyError.value = e.message || '확인 중 오류가 발생했습니다.'
  } finally {
    verifying.value = false
  }
}

async function load() {
  loading.value = true
  loadError.value = ''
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
    loadError.value = e.message || '불러오지 못했습니다.'
  } finally {
    loading.value = false
  }
}

async function onChanged(evt) {
  if (evt?.sessionExpired) {
    clearStudentSession()
    sessionReady.value = false
    verifyError.value = '본인 확인 시간이 지났습니다. 다시 확인해 주세요.'
    return
  }
  await load()
}

async function handleLogout() {
  await studentLogout()
  await auth.logout()
  router.push('/login')
}

onMounted(async () => {
  fetchSchoolName().catch(() => {})
  if (!auth.isEnrolled) return
  if (getStudentSession(auth.studentCode)) {
    sessionReady.value = true
    await load()
    return
  }
  // 앱 로그인 때 전화번호 전체를 입력했다면 그대로 본인 확인 시도 (끝 4자리였다면 직접 입력 요청)
  const saved = String(auth.studentPhone || '').replace(/\D/g, '')
  if (saved.length >= 10) {
    verifying.value = true
    try {
      const res = await studentLogin(auth.studentCode, saved)
      if (res.ok) {
        sessionReady.value = true
        await load()
      }
    } catch (e) {
      // 수동 입력으로 진행
    } finally {
      verifying.value = false
    }
  }
})
</script>
