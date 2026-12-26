<template>
  <section class="p-5 rounded-3xl bg-white border border-slate-200 shadow-sm space-y-5">
    <!-- 스마트폰이 아닐 때 -->
    <div v-if="!isPhone" class="space-y-2">
      <p class="text-lg font-black m-0">스마트폰에서 접속해 주세요</p>
      <p class="text-sm text-slate-600 m-0 leading-relaxed">
        합불 입력은 보안을 위해 <strong>스마트폰</strong>에서만 할 수 있습니다.
        노트북·컴퓨터에서는 들어갈 수 없습니다.
      </p>
    </div>

    <template v-else>
      <div class="mb-6 px-3 py-2.5 rounded-xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-800 leading-relaxed">
        <p class="font-bold m-0">📱 이 화면은 <strong>본인의 스마트폰</strong>에서만 이용할 수 있습니다. (노트북·컴퓨터 접속 불가)</p>
        <p class="m-0 mt-1">브라우저는 <strong>종류마다 1개씩, 모두 2개까지만</strong> 등록됩니다. (예: 카카오톡 1개 + 크롬 1개) 다른 학생의 스마트폰에서 사용하면 <strong>본인 스마트폰에서의 사용이 제한</strong>됩니다.</p>
      </div>

      <!-- 1. 학번 입력 (Secret 링크 화면) -->
      <div v-if="step === 'code'" class="space-y-4">
        <div>
          <p class="text-lg font-black m-0">본인 확인</p>
          <p class="text-sm text-slate-600 m-0 mt-1.5 leading-relaxed">{{ fixedCode ? '이름을 입력하세요.' : '재학생·졸업생을 고른 뒤 학번과 이름을 입력하세요. 졸업생은 고3이었던 해와 학번을 나눠서 입력합니다.' }}</p>
        </div>
        <!-- 재학생 / 졸업생 탭 (졸업생 탭을 눌렀을 때만 졸업생으로 처리) -->
        <div v-if="!fixedCode" class="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100">
          <button v-for="t in KIND_TABS" :key="t.key" type="button" @click="setKind(t.key)" :disabled="busy"
            class="py-2.5 rounded-xl text-sm font-bold border-none cursor-pointer"
            :class="kind === t.key ? 'bg-white text-indigo-700 shadow-sm' : 'bg-transparent text-slate-500'">{{ t.label }}</button>
        </div>
        <form @submit.prevent="submitCode" class="space-y-4" autocomplete="off">
          <!-- 졸업생: 고3이었던 해(학년도) 먼저 -->
          <div v-if="isGraduate">
            <label for="sp-year" class="block text-sm font-bold text-slate-700 mb-1.5">① 고3이었던 해 (4자리)</label>
            <input
              id="sp-year" v-model="gradYearInput" type="text" inputmode="numeric" autocomplete="off" maxlength="4"
              placeholder="예: 2025" :disabled="busy"
              class="w-full px-4 py-3.5 rounded-2xl border border-slate-300 text-lg font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div class="text-xs text-slate-500 m-0 mt-1 leading-relaxed space-y-0.5">
              <p class="m-0"><strong>고3으로 학교를 다닌 해</strong>가 몇 년인지 쓰세요. <strong>졸업한 해가 아닙니다.</strong></p>
              <p class="m-0">예) 2025년 3월에 고3이 되어 2026년 1월에 졸업 → <strong>2025</strong> (2025학년도 고3)</p>
            </div>
            <p v-if="gradYearDigits.length === 4 && !gradYearValid" class="text-xs font-bold text-rose-600 m-0 mt-1">고3이었던 해를 다시 확인해 주세요. (예: 2025)</p>
          </div>
          <div>
            <label for="sp-code" class="block text-sm font-bold text-slate-700 mb-1.5">{{ isGraduate ? '② 고3 때 학번 (5자리)' : '학번 (5자리)' }}</label>
            <input
              id="sp-code" v-model="codeInput" type="text" inputmode="numeric" autocomplete="off" maxlength="5"
              placeholder="예: 31301" :disabled="busy" :readonly="!!fixedCode"
              class="w-full px-4 py-3.5 rounded-2xl border border-slate-300 text-lg font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <p class="text-xs text-slate-500 m-0 mt-1">3학년 + 반 2자리 + 번호 2자리 (3학년 13반 1번 → 31301)</p>
          </div>
          <!-- 이름 (재학생·졸업생 모두) -->
          <div>
            <label for="sp-name" class="block text-sm font-bold text-slate-700 mb-1.5">{{ isGraduate ? '③ 이름' : '이름' }}</label>
            <input
              id="sp-name" v-model="nameInput" type="text" autocomplete="off" maxlength="20"
              placeholder="예: 홍길동" :disabled="busy"
              class="w-full px-4 py-3.5 rounded-2xl border border-slate-300 text-lg font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <p class="text-xs text-slate-500 m-0 mt-1">본인 이름을 그대로 입력하세요.</p>
          </div>
          <p v-if="isGraduate" class="text-xs text-slate-600 m-0 p-3 rounded-2xl bg-slate-50 border border-slate-200 leading-relaxed">
            졸업생은 휴대전화 대신 <strong>이름</strong>과 <strong>지원한 학과 문제</strong>로 본인 확인을 합니다. 처음에 패턴을 만들고, 다음부터는 학년도·학번·이름과 패턴으로 들어옵니다.
          </p>
          <p v-if="message" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-2xl bg-rose-50 border border-rose-200">{{ message }}</p>
          <button type="submit" :disabled="busy || !codeReady"
            class="w-full py-4 rounded-2xl bg-indigo-600 text-white text-base font-bold disabled:bg-slate-300 cursor-pointer border-none">
            {{ busy ? '확인 중...' : '다음' }}
          </button>
        </form>
      </div>

      <!-- 2. 처음 설정: 연락처 -->
      <div v-else-if="step === 'phone'" class="space-y-4">
        <div>
          <p class="text-lg font-black m-0">처음 한 번만 본인 확인</p>
          <p class="text-sm text-slate-600 m-0 mt-1.5 leading-relaxed">
            학번 <strong>{{ codeLabel }}</strong> · 학생 본인 휴대전화 번호 <strong>전체</strong>를 입력하세요.
            그다음 지원한 대학의 학과를 고르는 문제가 나옵니다.
          </p>
        </div>
        <form @submit.prevent="submitPhone" class="space-y-4" autocomplete="off">
          <input
            v-model="phoneInput" type="tel" inputmode="numeric" autocomplete="off" maxlength="13"
            placeholder="01012345678" :disabled="busy"
            class="w-full px-4 py-3.5 rounded-2xl border border-slate-300 text-lg font-bold tracking-wider focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <p v-if="message" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-2xl bg-rose-50 border border-rose-200">{{ message }}</p>
          <button type="submit" :disabled="busy || phoneDigits.length < 10"
            class="w-full py-4 rounded-2xl bg-indigo-600 text-white text-base font-bold disabled:bg-slate-300 cursor-pointer border-none">
            {{ busy ? '확인 중...' : '확인' }}
          </button>
        </form>
        <ul class="text-xs text-slate-500 leading-relaxed m-0 pl-4 space-y-0.5">
          <li>5번 틀리면 15분 동안 잠깁니다.</li>
          <li>입력한 전화번호는 저장되지 않습니다.</li>
        </ul>
        <button type="button" @click="resetToCode" class="text-xs text-slate-500 underline bg-transparent border-none cursor-pointer p-0">학번·이름 다시 입력</button>
      </div>

      <!-- 3. 퀴즈 -->
      <div v-else-if="step === 'quiz'" class="space-y-4">
        <div>
          <p class="text-lg font-black m-0">내가 지원한 학과(학부)는?</p>
          <p class="text-sm text-slate-600 m-0 mt-1.5 leading-relaxed">
            대학마다 <strong>내가 지원한 학과</strong>를 하나씩 고르세요. ({{ questions.length }}문제)
          </p>
        </div>
        <div v-for="(q, qi) in questions" :key="qi" class="space-y-2">
          <p class="text-sm font-black text-slate-800 m-0">{{ qi + 1 }}. {{ q.univ }}</p>
          <label
            v-for="opt in q.options" :key="opt"
            class="flex items-center gap-3 px-4 py-3 rounded-2xl border text-sm font-bold cursor-pointer"
            :class="answers[qi] === opt ? 'border-indigo-500 bg-indigo-50 text-indigo-900' : 'border-slate-200 bg-white text-slate-700'"
          >
            <input type="radio" :name="'q' + qi" :value="opt" v-model="answers[qi]" class="accent-indigo-600" />
            <span>{{ opt }}</span>
          </label>
        </div>
        <p v-if="message" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-2xl bg-rose-50 border border-rose-200">{{ message }}</p>
        <button type="button" :disabled="!allAnswered || busy" @click="submitQuiz"
          class="w-full py-4 rounded-2xl bg-indigo-600 text-white text-base font-bold disabled:bg-slate-300 cursor-pointer border-none">{{ busy ? '확인 중...' : '다음' }}</button>
      </div>

      <!-- 4. 패턴 만들기 -->
      <div v-else-if="step === 'create'" class="space-y-4">
        <div>
          <p class="text-lg font-black m-0">{{ firstPattern ? '같은 패턴을 한 번 더 그려 주세요' : '나만의 패턴을 만드세요' }}</p>
          <p class="text-sm text-slate-600 m-0 mt-1.5 leading-relaxed">
            점 <strong>4개 이상</strong>을 손가락으로 이어서 그립니다. 앞으로 이 패턴으로 들어옵니다.
          </p>
        </div>
        <div class="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-sm text-amber-900 leading-relaxed">
          <p class="m-0 font-black">⚠ 패턴을 꼭 기억해 두세요!</p>
          <p class="m-0 mt-1">잊어버리면 스스로 찾을 수 없고, <strong>담임 선생님께 초기화를 요청</strong>해야 합니다. 다른 사람이 알지 못하게 하고, 기억하기 쉬운 모양으로 정하세요.</p>
        </div>
        <div class="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-sm text-rose-900 leading-relaxed">
          <p class="m-0 font-black">⚠ 지금 쓰는 이 브라우저({{ browserLabel }})가 등록됩니다</p>
          <p class="m-0 mt-1">앞으로 <strong>이 브라우저로만</strong> 접속하세요. 브라우저는 종류마다 1개씩, 모두 2개까지만 등록되고 <strong>3번째부터는 등록할 수 없습니다.</strong> 다른 브라우저로는 들어가지 못할 수 있으니 처음 등록한 브라우저를 계속 사용하세요.</p>
        </div>
        <PatternPad :disabled="busy" :error="padError" @complete="onCreate" />
        <p v-if="message" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-2xl bg-rose-50 border border-rose-200">{{ message }}</p>
        <button v-if="firstPattern" type="button" @click="firstPattern = ''; message = ''"
          class="text-xs text-slate-500 underline bg-transparent border-none cursor-pointer p-0">처음부터 다시 그리기</button>
      </div>

      <!-- 5-a. 로그인: 전화번호 -->
      <div v-else-if="step === 'login_phone'" class="space-y-4">
        <div>
          <p class="text-lg font-black m-0">본인 확인</p>
          <p class="text-sm text-slate-600 m-0 mt-1.5 leading-relaxed">
            학번 <strong>{{ codeLabel }}</strong> · 학생 본인 휴대전화 번호 <strong>전체</strong>를 입력하세요. 다음 화면에서 패턴을 그립니다.
          </p>
        </div>
        <form @submit.prevent="submitLoginPhone" class="space-y-4" autocomplete="off">
          <input
            v-model="phoneInput" type="tel" inputmode="numeric" autocomplete="off" maxlength="13"
            placeholder="01012345678" :disabled="busy"
            class="w-full px-4 py-3.5 rounded-2xl border border-slate-300 text-lg font-bold tracking-wider focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <p v-if="message" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-2xl bg-rose-50 border border-rose-200">{{ message }}</p>
          <!-- 카카오톡 브라우저가 등록 정보를 잃어버려 막힌 경우: 다른 브라우저로 접속 안내 + 링크 복사 -->
          <div v-if="kakaoHelp" class="text-xs text-amber-950 m-0 p-3 rounded-2xl bg-amber-50 border-2 border-amber-300 leading-relaxed space-y-2">
            <p class="m-0 font-black text-sm">⚠ 카카오톡 대신 주로 쓰는 다른 브라우저로 접속하세요</p>
            <p class="m-0">카카오톡 안의 브라우저는 등록 정보를 잃어버리는 경우가 있어, 같은 휴대폰이어도 다시 들어가지 못할 수 있습니다.
              아래 <strong>[링크 복사]</strong>를 누른 뒤 <strong>사파리·크롬·삼성인터넷</strong> 등 평소 쓰는 브라우저의 주소창에 붙여 넣어 접속하세요.
              (카카오톡 화면 오른쪽 아래 메뉴의 '다른 브라우저로 열기'도 됩니다)</p>
            <button type="button" @click="copyLink" class="w-full py-2.5 rounded-xl bg-amber-500 text-white text-sm font-black border-none cursor-pointer">{{ linkCopied ? '복사했습니다 ✓ 다른 브라우저에 붙여 넣으세요' : '링크 복사' }}</button>
          </div>
          <button type="submit" :disabled="busy || phoneDigits.length < 10"
            class="w-full py-4 rounded-2xl bg-indigo-600 text-white text-base font-bold disabled:bg-slate-300 cursor-pointer border-none">다음</button>
        </form>
        <button type="button" @click="resetToCode" class="text-xs text-slate-500 underline bg-transparent border-none cursor-pointer p-0">학번·이름 다시 입력</button>
      </div>

      <!-- 5-b. 로그인: 패턴 -->
      <div v-else-if="step === 'login'" class="space-y-4">
        <div>
          <p class="text-lg font-black m-0">패턴을 그려 주세요</p>
          <p class="text-sm text-slate-600 m-0 mt-1.5 leading-relaxed">
            학번 <strong>{{ codeLabel }}</strong>
            <span v-if="state === 'new_device'"><br />이 브라우저는 처음입니다. 정보가 맞으면 등록됩니다. (브라우저 종류마다 1개, 모두 2개까지)</span>
          </p>
        </div>
        <p v-if="state === 'new_device'" class="text-xs font-bold text-amber-900 m-0 p-3 rounded-2xl bg-amber-50 border border-amber-300 leading-relaxed">
          ⚠ 지금 쓰는 브라우저({{ browserLabel }})는 아직 등록되지 않았습니다. <strong>처음 등록할 때 사용한 브라우저로 접속</strong>해 주세요. 이미 2개가 등록되었거나 같은 종류가 등록되어 있으면 이 브라우저로는 들어갈 수 없습니다.
        </p>
        <PatternPad :disabled="busy" :error="padError" @complete="onLogin" />
        <p v-if="message" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-2xl bg-rose-50 border border-rose-200">{{ message }}</p>
        <!-- 카카오톡 브라우저가 등록 정보를 잃어버려 막힌 경우: 다른 브라우저로 접속 안내 + 링크 복사 -->
        <div v-if="kakaoHelp" class="text-xs text-amber-950 m-0 p-3 rounded-2xl bg-amber-50 border-2 border-amber-300 leading-relaxed space-y-2">
          <p class="m-0 font-black text-sm">⚠ 카카오톡 대신 주로 쓰는 다른 브라우저로 접속하세요</p>
          <p class="m-0">카카오톡 안의 브라우저는 등록 정보를 잃어버리는 경우가 있어, 같은 휴대폰이어도 다시 들어가지 못할 수 있습니다.
            아래 <strong>[링크 복사]</strong>를 누른 뒤 <strong>사파리·크롬·삼성인터넷</strong> 등 평소 쓰는 브라우저의 주소창에 붙여 넣어 접속하세요.
            (카카오톡 화면 오른쪽 아래 메뉴의 '다른 브라우저로 열기'도 됩니다)</p>
          <button type="button" @click="copyLink" class="w-full py-2.5 rounded-xl bg-amber-500 text-white text-sm font-black border-none cursor-pointer">{{ linkCopied ? '복사했습니다 ✓ 다른 브라우저에 붙여 넣으세요' : '링크 복사' }}</button>
        </div>
        <p class="text-xs text-slate-500 m-0 leading-relaxed">
          패턴을 잊었다면 담임 선생님께 초기화를 요청하세요. 5번 틀리면 15분 동안 잠깁니다.
        </p>
        <button type="button" @click="resetToCode" class="text-xs text-slate-500 underline bg-transparent border-none cursor-pointer p-0">학번·이름 다시 입력</button>
      </div>
    </template>
  </section>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import PatternPad from './PatternPad.vue'
import {
  studentAuthState,
  studentEnrollBegin,
  studentQuizCheck,
  studentPhoneCheck,
  studentEnrollFinish,
  studentPatternLogin,
} from '../../api/kcueResultApi'

const given = defineProps({
  fixedCode: { type: String, default: '' }   // 앱에 로그인한 학생: 학번 고정
})
const emit = defineEmits(['verified'])

const step = ref('code')          // code | phone | quiz | create | login
const state = ref('')             // enroll | pattern | new_device
const codeInput = ref('')
const phoneInput = ref('')
const code = ref('')
const busy = ref(false)
const message = ref('')
const padError = ref(false)

const quizId = ref('')
const questions = ref([])
const answers = ref([])
const firstPattern = ref('')

// 재학생(5자리) / 졸업생(9자리: 고3 학년도 4 + 학번 5). 졸업생 탭을 눌렀을 때만 졸업생
const KIND_TABS = [{ key: 'enrolled', label: '재학생' }, { key: 'graduate', label: '🎓 졸업생' }]
const kind = ref('enrolled')
const isGraduate = computed(() => kind.value === 'graduate')
const gradYearInput = ref('')
const nameInput = ref('')
const nameTrim = computed(() => String(nameInput.value || '').replace(/\s/g, ''))
function setKind(k) {
  if (kind.value === k) return
  kind.value = k
  codeInput.value = ''
  gradYearInput.value = ''
  nameInput.value = ''
  message.value = ''
}

const studentNoDigits = computed(() => String(codeInput.value || '').replace(/\D/g, ''))
const gradYearDigits = computed(() => String(gradYearInput.value || '').replace(/\D/g, ''))
// 고3이었던 해: 2000년 ~ 올해
const gradYearValid = computed(() => {
  const y = Number(gradYearDigits.value)
  return gradYearDigits.value.length === 4 && y >= 2000 && y <= new Date().getFullYear()
})
// 서버로 보내는 학번: 재학생 5자리 / 졸업생 9자리(고3 학년도 4 + 학번 5, 예: 2025 + 30101 → 202530101)
const codeDigits = computed(() => (isGraduate.value ? gradYearDigits.value + studentNoDigits.value : studentNoDigits.value))
const codeReady = computed(() => studentNoDigits.value.length === 5 && nameTrim.value.length >= 2 && (!isGraduate.value || gradYearValid.value))
// 이름은 재학생·졸업생 모두 서버로 보냄 (서버에서 확인)
const gradName = () => nameTrim.value
// 화면 표시용: 졸업생은 '2025학년도 고3 · 30101'
const codeLabel = computed(() => {
  const c = String(code.value || '')
  return /^[0-9]{9}$/.test(c) ? `${c.slice(0, 4)}학년도 고3 · ${c.slice(4)}` : c
})
const phoneDigits = computed(() => String(phoneInput.value || '').replace(/\D/g, ''))
const allAnswered = computed(() => questions.value.length === 0 || questions.value.every((_, i) => !!answers.value[i]))

// 지금 쓰는 브라우저 종류 (학생에게 보여 주는 안내용. 서버의 종류 구분과 같은 기준)
const browserLabel = computed(() => {
  const u = (typeof navigator !== 'undefined' && navigator.userAgent) || ''
  if (/KAKAOTALK/i.test(u)) return '카카오톡'
  if (u.includes('NAVER(') || u.includes('NAVER/') || u.includes('NaverApp')) return '네이버앱'
  if (/Instagram|FBAN|FBAV|FB_IAB|DaumApps/i.test(u) || u.includes('Line/')) return '기타 앱'
  if (/SamsungBrowser/i.test(u)) return '삼성인터넷'
  if (u.includes('Whale/')) return '웨일'
  if (/EdgA|EdgiOS/i.test(u) || u.includes('Edg/')) return '엣지'
  if (/CriOS/i.test(u) || u.includes('Chrome/')) return '크롬'
  if (/FxiOS|Firefox/i.test(u)) return '파이어폭스'
  if (u.includes('Safari/')) return '사파리'
  return '이 브라우저'
})

// 스마트폰(터치 화면)에서만 허용
const isPhone = computed(() => {
  try {
    return (navigator.maxTouchPoints || 0) > 0 && window.matchMedia('(pointer: coarse)').matches
  } catch (e) {
    return false
  }
})

// 카카오톡 브라우저 때문에 막혔을 때 안내 + 지금 링크(Secret 링크) 복사
const kakaoHelp = ref(false)
const linkCopied = ref(false)
async function copyLink() {
  const url = window.location.href
  let ok = false
  try { await navigator.clipboard.writeText(url); ok = true } catch (e) { /* 아래 방법으로 */ }
  if (!ok) {
    try {
      const ta = document.createElement('textarea')
      ta.value = url
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      ta.setSelectionRange(0, url.length)
      ok = document.execCommand('copy')
      document.body.removeChild(ta)
    } catch (e) { ok = false }
  }
  if (!ok) { window.prompt('아래 링크를 길게 눌러 복사하세요', url); return }
  linkCopied.value = true
  setTimeout(() => { linkCopied.value = false }, 4000)
}

function flashError() {
  padError.value = true
  setTimeout(() => { padError.value = false }, 700)
}

async function checkState(c) {
  busy.value = true
  message.value = ''
  try {
    const res = await studentAuthState(c, gradName())
    if (res?.error) { message.value = res.message || '확인하지 못했습니다.'; step.value = 'code'; return }
    code.value = c
    state.value = res.state
    if (isGraduate.value) {
      // 졸업생: 전화번호 없이 바로 퀴즈(처음) 또는 패턴(이후)
      if (res.state === 'enroll') { busy.value = false; await submitPhone(); return }
      step.value = 'login'
    } else {
      step.value = res.state === 'enroll' ? 'phone' : 'login_phone'
    }
  } catch (e) {
    message.value = e.message || '확인 중 오류가 발생했습니다.'
    if (!given.fixedCode) step.value = 'code'
  } finally {
    busy.value = false
  }
}

function submitCode() {
  if (codeReady.value) checkState(codeDigits.value)
}

function resetToCode() {
  step.value = 'code'
  message.value = ''
  phoneInput.value = ''
  firstPattern.value = ''
}

async function submitPhone() {
  message.value = ''
  busy.value = true
  try {
    const res = await studentEnrollBegin(code.value, isGraduate.value ? '' : phoneDigits.value, gradName())
    if (res?.error) {
      message.value = res.message || '확인하지 못했습니다.'
      if (isGraduate.value) { step.value = 'code'; if (res.error === 'already') step.value = 'login'; return }
      if (res.error === 'already') await checkState(code.value)
      return
    }
    phoneInput.value = ''
    quizId.value = res.quiz_id
    questions.value = Array.isArray(res.questions) ? res.questions : []
    answers.value = questions.value.map(() => '')
    firstPattern.value = ''
    step.value = questions.value.length ? 'quiz' : 'create'
  } catch (e) {
    message.value = e.message || '확인 중 오류가 발생했습니다.'
    if (isGraduate.value) step.value = 'code'
  } finally {
    busy.value = false
  }
}

// 퀴즈 답을 바로 서버에서 확인: 틀리면 그 자리에서 본인 확인을 멈추고 처음 화면으로
async function submitQuiz() {
  message.value = ''
  busy.value = true
  try {
    const res = await studentQuizCheck(quizId.value, answers.value)
    if (res?.error) {
      message.value = res.message || '본인 확인에 실패했습니다.'
      quizId.value = ''
      questions.value = []
      answers.value = []
      step.value = given.fixedCode && !isGraduate.value ? 'phone' : 'code'
      return
    }
    step.value = 'create'
  } catch (e) {
    message.value = e.message || '확인 중 오류가 발생했습니다.'
  } finally {
    busy.value = false
  }
}

// 로그인 1단계: 전화번호를 서버에서 바로 확인 (맞아야 패턴 화면으로). 마지막 로그인 때 전화번호와 패턴을 서버가 다시 한꺼번에 확인함
async function submitLoginPhone() {
  if (phoneDigits.value.length < 10 || busy.value) return
  message.value = ''
  busy.value = true
  try {
    // 전화번호가 틀리면 패턴 화면으로 넘어가지 않음
    const res = await studentPhoneCheck(code.value, phoneDigits.value)
    if (res?.error) {
      message.value = res.message || '전화번호가 올바르지 않습니다.'
      phoneInput.value = ''
      return
    }
    step.value = 'login'
  } catch (e) {
    message.value = e.message || '확인 중 오류가 발생했습니다.'
  } finally {
    busy.value = false
  }
}

async function onCreate(seq) {
  message.value = ''
  if (seq.length < 4) {
    message.value = '점을 4개 이상 이어 주세요.'
    flashError()
    return
  }
  if (!firstPattern.value) {
    firstPattern.value = seq
    return
  }
  if (firstPattern.value !== seq) {
    message.value = '처음 그린 패턴과 다릅니다. 처음부터 다시 그려 주세요.'
    firstPattern.value = ''
    flashError()
    return
  }
  busy.value = true
  try {
    const res = await studentEnrollFinish(quizId.value, answers.value, seq)
    if (!res.ok) {
      message.value = res.message || '저장하지 못했습니다.'
      flashError()
      // 퀴즈를 틀렸거나 시간이 지나면 처음(연락처 확인)부터
      firstPattern.value = ''
      step.value = isGraduate.value ? 'code' : 'phone'
      return
    }
    emit('verified', code.value)
  } catch (e) {
    message.value = e.message || '저장 중 오류가 발생했습니다.'
    firstPattern.value = ''
  } finally {
    busy.value = false
  }
}

async function onLogin(seq) {
  if (busy.value) return
  message.value = ''
  if (seq.length < 4) {
    message.value = '점을 4개 이상 이어 주세요.'
    flashError()
    return
  }
  busy.value = true
  try {
    const res = await studentPatternLogin(code.value, seq, isGraduate.value ? '' : phoneDigits.value, gradName())
    if (!res.ok) {
      // 틀리면 이번 시도를 끝내고 전화번호 입력부터 다시 (어느 쪽이 틀렸는지는 알려 주지 않음)
      message.value = res.message || '확인하지 못했습니다.'
      kakaoHelp.value = res.error === 'device_limit' && (res.kind === '카카오톡' || browserLabel.value === '카카오톡')
      flashError()
      phoneInput.value = ''
      if (!isGraduate.value) step.value = 'login_phone'
      return
    }
    phoneInput.value = ''
    kakaoHelp.value = false
    emit('verified', code.value)
  } catch (e) {
    message.value = e.message || '확인 중 오류가 발생했습니다.'
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  if (given.fixedCode) codeInput.value = String(given.fixedCode)
})
</script>
