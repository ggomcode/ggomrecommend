<template>
  <div class="min-h-screen bg-slate-50 text-slate-900 flex justify-center px-4 py-8">
    <section class="w-full max-w-md space-y-4">
      <header class="text-center space-y-1">
        <div class="text-3xl">💬</div>
        <h1 class="text-xl font-black m-0 break-keep">{{ pageTitle }}</h1>
        <p class="text-xs text-slate-500 m-0">본인 확인을 마치면 우리 학년 카톡방 링크와 QR이 보입니다.</p>
      </header>

      <!-- 스마트폰 전용 -->
      <div v-if="!mobile" class="p-5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-sm leading-relaxed">
        <p class="font-black m-0 mb-1">📱 스마트폰에서만 열 수 있습니다</p>
        이 링크를 <strong>본인 스마트폰</strong>에서 열어 주세요. (카카오톡으로 받은 링크를 그대로 누르면 됩니다)
      </div>

      <template v-else>
        <!-- 1. 본인 확인 -->
        <form v-if="step === 'id'" @submit.prevent="submitId" class="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-3" autocomplete="off">
          <p class="text-base font-black m-0">본인 확인</p>
          <label class="block text-xs font-bold text-slate-600">이름
            <input v-model="name" type="text" maxlength="20" :disabled="busy" placeholder="홍길동"
              class="mt-1 w-full px-4 py-3 rounded-xl border border-slate-300 text-base font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </label>
          <label class="block text-xs font-bold text-slate-600">학번
            <input v-model="code" type="text" inputmode="numeric" maxlength="10" :disabled="busy" placeholder="10101"
              class="mt-1 w-full px-4 py-3 rounded-xl border border-slate-300 text-base font-bold tracking-wider focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </label>
          <label class="block text-xs font-bold text-slate-600">본인 휴대전화 번호 (전체)
            <input v-model="phone" type="tel" inputmode="numeric" maxlength="13" :disabled="busy" placeholder="01012345678"
              class="mt-1 w-full px-4 py-3 rounded-xl border border-slate-300 text-base font-bold tracking-wider focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </label>
          <p v-if="message" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-xl bg-rose-50 border border-rose-200">{{ message }}</p>
          <button type="submit" :disabled="busy || !canSubmitId"
            class="w-full py-3.5 rounded-xl bg-indigo-600 text-white text-base font-bold disabled:bg-slate-300 border-none cursor-pointer">
            {{ busy ? '확인 중…' : '다음' }}
          </button>
          <p class="text-11 text-slate-400 m-0 leading-relaxed">학생 명단에 등록된 이름·학번·전화번호로 확인합니다. 맞지 않으면 담임 선생님께 문의하세요.</p>
        </form>

        <!-- 2-a. 처음: 패턴 등록 (두 번 그리기) -->
        <div v-else-if="step === 'enroll'" class="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-3">
          <p class="text-base font-black m-0">{{ firstSeq ? '한 번 더 똑같이 그려 주세요' : '나만의 패턴을 정해 주세요' }}</p>
          <p class="text-xs text-slate-600 m-0 leading-relaxed">
            처음 한 번만 정합니다. 다음부터는 이름·학번·전화번호 확인 뒤 이 패턴을 그리면 됩니다. (점 4개 이상)
          </p>
          <PatternPad :disabled="busy" :error="padError" @complete="onEnrollDraw" />
          <p v-if="message" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-xl bg-rose-50 border border-rose-200">{{ message }}</p>
          <button type="button" @click="restart" class="text-xs text-slate-500 underline bg-transparent border-none cursor-pointer p-0">처음부터 다시</button>
        </div>

        <!-- 2-b. 다음부터: 패턴 -->
        <div v-else-if="step === 'login'" class="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-3">
          <p class="text-base font-black m-0">패턴을 그려 주세요</p>
          <PatternPad :disabled="busy" :error="padError" @complete="onLoginDraw" />
          <p v-if="message" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-xl bg-rose-50 border border-rose-200">{{ message }}</p>
          <p class="text-xs text-slate-500 m-0">패턴을 잊었다면 선생님께 초기화를 요청하세요. 5번 틀리면 15분 동안 잠깁니다.</p>
          <button type="button" @click="restart" class="text-xs text-slate-500 underline bg-transparent border-none cursor-pointer p-0">처음부터 다시</button>
        </div>

        <!-- 3. 우리 학년 카톡방 -->
        <div v-else-if="step === 'room' && room" class="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-4 text-center">
          <p class="text-lg font-black m-0">{{ room.grade }}학년 오픈 카톡방</p>

          <img v-if="room.qr_data" :src="room.qr_data" alt="카톡방 QR" class="w-56 h-56 mx-auto object-contain rounded-xl border border-slate-200 bg-white" />

          <div v-if="room.join_code" class="p-3 rounded-xl bg-amber-50 border border-amber-300">
            <p class="text-xs font-bold text-amber-900 m-0">참여 코드</p>
            <p class="text-3xl font-black tracking-[0.3em] text-amber-950 m-0 mt-1 select-all">{{ room.join_code }}</p>
            <p class="text-11 text-amber-800 m-0 mt-1">카톡방에 들어갈 때 이 코드를 입력하세요.</p>
          </div>

          <a v-if="room.url" :href="room.url" target="_blank" rel="noopener"
            class="block w-full py-3.5 rounded-xl bg-yellow-400 text-slate-900 text-base font-black no-underline">
            카카오톡 카톡방 열기
          </a>
          <button v-if="room.url" type="button" @click="copyLink"
            class="w-full py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-700 cursor-pointer">
            {{ justCopied ? '링크를 복사했습니다 ✓' : '카톡방 링크 복사' }}
          </button>

          <p class="text-11 text-slate-500 m-0 leading-relaxed">
            이 링크와 코드는 <strong>우리 학년 학생만</strong> 쓰는 것입니다. 다른 사람에게 보내지 마세요.
          </p>
        </div>

        <!-- 방이 아직 없음 / 링크 닫힘 -->
        <div v-else-if="step === 'stop'" class="p-5 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-3 text-center">
          <p class="text-sm font-bold text-slate-700 m-0 leading-relaxed">{{ message }}</p>
          <button type="button" @click="restart" class="text-xs text-slate-500 underline bg-transparent border-none cursor-pointer p-0">처음으로</button>
        </div>
      </template>
    </section>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import PatternPad from '../components/kcueResult/PatternPad.vue'
import { gocCheck, gocEnroll, gocLogin, isSmartphone } from '../api/gradeOpenchatApi'

const route = useRoute()
// 학년별 링크(?g=3)면 그 학년 이름을 제목에 표시하고, 다른 학년 학생은 들여보내지 않음
const linkGrade = computed(() => {
  const g = Number(route.query?.g)
  return [1, 2, 3].includes(g) ? g : null
})
const checkedGrade = ref(null)
const pageTitle = computed(() => {
  const g = linkGrade.value || checkedGrade.value
  return g ? `${g}학년 오픈 카톡방 안내` : '학년별 오픈 카톡방 안내'
})

const mobile = ref(true)
const step = ref('id')          // id → enroll | login → room | stop
const name = ref('')
const code = ref('')
const phone = ref('')
const busy = ref(false)
const message = ref('')
const padError = ref(false)
const firstSeq = ref('')
const room = ref(null)
const justCopied = ref(false)

const phoneDigits = computed(() => phone.value.replace(/\D/g, ''))
const canSubmitId = computed(() => name.value.trim() && code.value.trim() && phoneDigits.value.length >= 10)

function flashError() {
  padError.value = true
  setTimeout(() => { padError.value = false }, 700)
}

function clearSecrets() {
  phone.value = ''
  firstSeq.value = ''
}

function restart() {
  checkedGrade.value = null
  step.value = 'id'
  message.value = ''
  room.value = null
  clearSecrets()
}

function showResult(res) {
  if (res?.ok) {
    room.value = res
    step.value = 'room'
    message.value = ''
    clearSecrets()
    return true
  }
  if (res?.error === 'no_room' || res?.error === 'closed') {
    message.value = res.message
    step.value = 'stop'
    clearSecrets()
    return true
  }
  return false
}

async function submitId() {
  if (busy.value || !canSubmitId.value) return
  busy.value = true
  message.value = ''
  try {
    const res = await gocCheck(code.value, name.value, phoneDigits.value)
    if (res?.error) {
      if (res.error === 'closed') { message.value = res.message; step.value = 'stop'; return }
      message.value = res.message || '확인하지 못했습니다.'
      return
    }
    if (linkGrade.value && Number(res.grade) !== linkGrade.value) {
      message.value = `이 링크는 ${linkGrade.value}학년용입니다. 본인 학년(${res.grade}학년) 안내 링크로 들어와 주세요.`
      return
    }
    checkedGrade.value = Number(res.grade) || null
    document.title = pageTitle.value
    firstSeq.value = ''
    step.value = res.state === 'pattern' ? 'login' : 'enroll'
  } catch (e) {
    message.value = e.message || '확인 중 오류가 발생했습니다.'
  } finally {
    busy.value = false
  }
}

async function onEnrollDraw(seq) {
  if (busy.value) return
  message.value = ''
  if (seq.length < 4) { message.value = '점을 4개 이상 이어 주세요.'; flashError(); return }
  if (!firstSeq.value) { firstSeq.value = seq; return }
  if (seq !== firstSeq.value) {
    firstSeq.value = ''
    message.value = '처음 그린 패턴과 다릅니다. 처음부터 다시 그려 주세요.'
    flashError()
    return
  }
  busy.value = true
  try {
    const res = await gocEnroll(code.value, name.value, phoneDigits.value, seq)
    if (showResult(res)) return
    message.value = res?.message || '저장하지 못했습니다.'
    firstSeq.value = ''
    flashError()
    if (res?.error === 'exists' || res?.error === 'mismatch') step.value = 'id'
  } catch (e) {
    message.value = e.message || '저장 중 오류가 발생했습니다.'
  } finally {
    busy.value = false
  }
}

async function onLoginDraw(seq) {
  if (busy.value) return
  message.value = ''
  if (seq.length < 4) { message.value = '점을 4개 이상 이어 주세요.'; flashError(); return }
  busy.value = true
  try {
    const res = await gocLogin(code.value, name.value, phoneDigits.value, seq)
    if (showResult(res)) return
    message.value = res?.message || '확인하지 못했습니다.'
    flashError()
    if (res?.error === 'mismatch' || res?.error === 'no_pattern' || res?.error === 'locked') {
      step.value = 'id'
      phone.value = ''
    }
  } catch (e) {
    message.value = e.message || '확인 중 오류가 발생했습니다.'
  } finally {
    busy.value = false
  }
}

async function copyLink() {
  const url = room.value?.url || ''
  if (!url) return
  let ok = false
  try { await navigator.clipboard.writeText(url); ok = true } catch (e) { /* 아래 방법 */ }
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
  justCopied.value = true
  setTimeout(() => { justCopied.value = false }, 3000)
}

// 10분 동안 아무것도 안 하면 처음 화면으로 (보이던 링크·QR 지움)
let idleTimer = null
function resetIdle() {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => { if (step.value !== 'id') restart() }, 10 * 60 * 1000)
}

onMounted(() => {
  mobile.value = isSmartphone()
  document.title = pageTitle.value
  window.addEventListener('pointerdown', resetIdle)
  window.addEventListener('keydown', resetIdle)
  resetIdle()
})
onBeforeUnmount(() => {
  clearTimeout(idleTimer)
  window.removeEventListener('pointerdown', resetIdle)
  window.removeEventListener('keydown', resetIdle)
})
</script>
