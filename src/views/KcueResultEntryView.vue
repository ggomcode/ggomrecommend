<template>
  <!-- 학생용 대입 합불 입력 (Secret 링크 전용 · 스마트폰 세로 화면 기준) -->
  <div class="min-h-dvh bg-slate-50 text-slate-900">
    <header class="bg-white border-b border-slate-200 sticky top-0 z-20">
      <div class="max-w-md mx-auto px-4 py-3 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-11 font-bold text-indigo-600 m-0 truncate">{{ schoolName }}</p>
          <h1 class="text-lg font-black m-0 truncate">대입 합불 입력</h1>
        </div>
        <button
          v-if="sessionReady"
          type="button"
          @click="leave"
          class="shrink-0 px-3 py-2 rounded-xl text-xs font-bold text-slate-600 border border-slate-200 bg-white cursor-pointer"
        >나가기</button>
      </div>
      <div v-if="sessionReady && studentCode" class="max-w-md mx-auto px-4 pb-2.5 text-xs text-slate-600">
        학번 <span class="font-bold text-slate-900">{{ /^[0-9]{9}$/.test(studentCode) ? `${studentCode.slice(0, 4)}학년도 고3 · ${studentCode.slice(4)}` : studentCode }}</span>
        <span class="text-slate-400"> · 확인됨</span>
      </div>
    </header>

    <main class="max-w-md mx-auto px-4 py-5 space-y-4 pb-24">
      <!-- 본인 확인 (처음: 연락처 + 지원 대학 퀴즈 + 패턴 설정 / 이후: 패턴) -->
      <template v-if="!sessionReady">
        <p v-if="verifyError" class="text-sm font-bold text-amber-800 m-0 p-3 rounded-2xl bg-amber-50 border border-amber-200">{{ verifyError }}</p>
        <StudentPatternAuth @verified="onVerified" />
      </template>

      <!-- 로딩 -->
      <div v-else-if="isLoading" class="py-20 text-center text-sm text-slate-500">
        <div class="w-9 h-9 mx-auto mb-3 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div>
        지원 내역을 불러오는 중입니다...
      </div>

      <!-- 오류 -->
      <div v-else-if="loadFailure" class="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
        {{ loadFailure }}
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
import { ref, onMounted, onUnmounted } from 'vue'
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

const verifyError = ref('')
const sessionReady = ref(false)
const studentCode = ref('')
const isLoading = ref(false)
const loadFailure = ref('')
const apps = ref([])
const minChecks = ref({})   // 지원 건별 수능최저 판정 (참고)

async function onVerified(code) {
  verifyError.value = ''
  studentCode.value = code
  sessionReady.value = true
  touch()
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
      endSession('본인 확인 시간이 지났습니다. 다시 확인해 주세요.')
      return
    }
    loadFailure.value = e.message || '불러오지 못했습니다.'
  } finally {
    isLoading.value = false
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
  verifyError.value = message
}

async function leave() {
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
