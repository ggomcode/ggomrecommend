<template>
  <!-- 학생용 대입 합불 입력 (Secret 링크 전용 · 스마트폰 세로 화면 기준) -->
  <div class="min-h-dvh bg-slate-50 text-slate-900">
    <header class="bg-white border-b border-slate-200 sticky top-0 z-20">
      <div class="max-w-md mx-auto px-4 py-3 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-[11px] font-bold text-indigo-600 m-0 truncate">{{ schoolName }}</p>
          <h1 class="text-lg font-black m-0 truncate">대입 합불 입력</h1>
        </div>
        <button
          v-if="sessionReady"
          type="button"
          @click="logout"
          class="shrink-0 px-3 py-2 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 bg-white cursor-pointer"
        >나가기</button>
      </div>
      <div v-if="sessionReady && studentCode" class="max-w-md mx-auto px-4 pb-2.5 text-xs text-slate-600">
        학번 <span class="font-bold text-slate-900">{{ studentCode }}</span>
        <span class="text-slate-400"> · 확인됨</span>
      </div>
    </header>

    <main class="max-w-md mx-auto px-4 py-5 space-y-4 pb-24">
      <!-- 본인 확인 -->
      <section v-if="!sessionReady" class="p-5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-5">
        <div>
          <p class="text-lg font-black m-0">본인 확인</p>
          <p class="text-sm text-slate-600 m-0 mt-1.5 leading-relaxed">
            학번과 학생 본인 휴대전화 번호 <strong>전체</strong>를 입력하세요.
          </p>
        </div>

        <form @submit.prevent="verify" class="space-y-4" autocomplete="off">
          <div>
            <label for="kr-code" class="block text-sm font-bold text-slate-700 mb-1.5">학번 (5자리)</label>
            <input
              id="kr-code"
              v-model="codeInput"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              maxlength="5"
              placeholder="예: 30406"
              :disabled="verifying"
              class="w-full px-4 py-3.5 rounded-2xl border border-slate-300 text-lg font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <p class="text-xs text-slate-500 m-0 mt-1">3학년 + 반 2자리 + 번호 2자리 (3학년 4반 6번 → 30406)</p>
          </div>
          <div>
            <label for="kr-phone" class="block text-sm font-bold text-slate-700 mb-1.5">휴대전화 번호</label>
            <input
              id="kr-phone"
              v-model="phoneInput"
              type="tel"
              inputmode="numeric"
              autocomplete="off"
              maxlength="13"
              placeholder="010-0000-0000"
              :disabled="verifying"
              class="w-full px-4 py-3.5 rounded-2xl border border-slate-300 text-lg font-bold tracking-wider focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <p v-if="verifyError" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-2xl bg-rose-50 border border-rose-200">{{ verifyError }}</p>

          <button
            type="submit"
            :disabled="verifying || codeDigits.length !== 5 || phoneDigits.length < 10"
            class="w-full py-4 rounded-2xl bg-indigo-600 text-white text-base font-bold disabled:bg-slate-300 cursor-pointer border-none"
          >{{ verifying ? '확인 중...' : '확인' }}</button>
        </form>

        <ul class="text-xs text-slate-500 leading-relaxed m-0 pl-4 space-y-0.5">
          <li>5번 틀리면 15분 동안 잠깁니다.</li>
          <li>졸업생의 결과는 선생님이 입력합니다.</li>
          <li>입력한 전화번호는 저장되지 않습니다.</li>
        </ul>
      </section>

      <!-- 로딩 -->
      <div v-else-if="loading" class="py-20 text-center text-sm text-slate-500">
        <div class="w-9 h-9 mx-auto mb-3 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div>
        지원 내역을 불러오는 중입니다...
      </div>

      <!-- 오류 -->
      <div v-else-if="loadError" class="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
        {{ loadError }}
        <button @click="load" class="block mt-3 px-4 py-2.5 rounded-xl bg-white border border-rose-200 text-sm font-bold cursor-pointer">다시 시도</button>
      </div>

      <!-- 지원 내역 없음 -->
      <div v-else-if="apps.length === 0" class="p-5 rounded-2xl bg-white border border-slate-200 text-sm text-slate-700 leading-relaxed">
        아직 확인된 지원 내역이 없습니다.<br />
        원서를 접수했는데 보이지 않으면 담임 선생님께 알려 주세요.
      </div>

      <!-- 입력 -->
      <template v-else>
        <div class="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-100 text-sm text-indigo-900 leading-relaxed">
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
import { ref, computed, onMounted, onUnmounted } from 'vue'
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

const codeInput = ref('')
const phoneInput = ref('')
const verifying = ref(false)
const verifyError = ref('')
const sessionReady = ref(false)
const studentCode = ref('')
const loading = ref(false)
const loadError = ref('')
const apps = ref([])
const minChecks = ref({})   // 지원 건별 수능최저 판정 (참고)

const codeDigits = computed(() => String(codeInput.value || '').replace(/\D/g, ''))
const phoneDigits = computed(() => String(phoneInput.value || '').replace(/\D/g, ''))

async function verify() {
  verifyError.value = ''
  verifying.value = true
  try {
    const res = await studentLogin(codeDigits.value, phoneDigits.value)
    if (!res.ok) {
      verifyError.value = res.message || '확인하지 못했습니다.'
      return
    }
    phoneInput.value = ''
    studentCode.value = codeDigits.value
    sessionReady.value = true
    touch()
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
      endSession('본인 확인 시간이 지났습니다. 다시 확인해 주세요.')
      return
    }
    loadError.value = e.message || '불러오지 못했습니다.'
  } finally {
    loading.value = false
  }
}

async function onChanged(evt) {
  if (evt?.sessionExpired) {
    endSession('본인 확인 시간이 지났습니다. 다시 확인해 주세요.')
    return
  }
  await load()
}

function endSession(message = '') {
  clearStudentSession()
  sessionReady.value = false
  studentCode.value = ''
  apps.value = []
  codeInput.value = ''
  phoneInput.value = ''
  verifyError.value = message
}

async function logout() {
  await studentLogout()
  endSession('')
}

// ── 함께 쓰는 휴대폰 대비: 10분 동안 아무 조작이 없으면 자동으로 나가기 ──
const IDLE_LIMIT_MS = 10 * 60 * 1000
let lastActive = Date.now()
let idleTimer = null
function touch() { lastActive = Date.now() }
function checkIdle() {
  if (sessionReady.value && Date.now() - lastActive > IDLE_LIMIT_MS) {
    studentLogout().catch(() => {})
    endSession('10분 동안 사용하지 않아 자동으로 나갔습니다. 다시 확인해 주세요.')
  }
}
const ACTIVITY_EVENTS = ['touchstart', 'mousedown', 'keydown', 'scroll']

onMounted(async () => {
  fetchSchoolName().catch(() => {})
  ACTIVITY_EVENTS.forEach(ev => window.addEventListener(ev, touch, { passive: true }))
  document.addEventListener('visibilitychange', checkIdle)
  idleTimer = setInterval(checkIdle, 15000)

  // 같은 탭에서 이미 본인 확인을 했다면 이어서 (세션은 서버에서 12시간 유효, 탭을 닫으면 사라짐)
  const s = getStudentSession()
  if (s) {
    studentCode.value = s.student_code || ''
    sessionReady.value = true
    await load()
  }
})

onUnmounted(() => {
  ACTIVITY_EVENTS.forEach(ev => window.removeEventListener(ev, touch))
  document.removeEventListener('visibilitychange', checkIdle)
  if (idleTimer) clearInterval(idleTimer)
})
</script>
