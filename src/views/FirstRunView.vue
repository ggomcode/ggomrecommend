<template>
  <main class="grid min-h-screen place-items-center bg-stone-200 p-6">
    <form class="w-full max-w-2xl rounded-2xl bg-white p-8 shadow-xl" @submit.prevent="submit">
      <header class="mb-6 flex items-center gap-3 border-b border-slate-100 pb-5">
        <div class="grid size-12 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600">
          <KeyRound :size="24" />
        </div>
        <div class="min-w-0">
          <p class="m-0 text-sm font-semibold text-blue-600">처음 설정</p>
          <h1 class="portal-title-font m-0 truncate text-xl font-bold text-slate-900">{{ systemName || '시스템 시작하기' }}</h1>
        </div>
      </header>

      <p class="m-0 mb-5 text-base leading-relaxed text-slate-600">
        이 시스템은 3학년 진학 지도와 대입 전형 업무를 돕는 학교용 도구입니다.
        처음 한 번만 관리자와 교사 계정의 비밀번호를 정하면 바로 쓸 수 있습니다.
      </p>

      <!-- 계정별 비밀번호 입력 -->
      <div class="grid gap-4 sm:grid-cols-2">
        <fieldset v-for="acc in accounts" :key="acc.id" class="m-0 rounded-xl border border-slate-200 p-4">
          <legend class="px-1 text-sm font-bold text-slate-700">{{ acc.label }} · <code class="font-mono text-slate-500">{{ acc.id }}</code></legend>
          <label class="mt-1 block text-sm text-slate-500" :for="`pw-${acc.id}`">비밀번호 (8자 이상)</label>
          <input
            :id="`pw-${acc.id}`"
            v-model="acc.pw"
            type="password" autocomplete="new-password"
            minlength="8"
            required
            :class="FIELD"
          />
          <label class="mt-3 block text-sm text-slate-500" :for="`pw2-${acc.id}`">한 번 더 입력</label>
          <input
            :id="`pw2-${acc.id}`"
            v-model="acc.pw2"
            type="password" autocomplete="new-password"
            required
            :class="[FIELD, mismatch(acc) ? 'border-red-300 focus:ring-red-300' : '']"
          />
          <p v-if="mismatch(acc)" class="m-0 mt-1 text-sm text-red-500">두 칸이 서로 다릅니다.</p>
        </fieldset>
      </div>

      <!-- 사용 책임 확인 -->
      <label class="mt-6 flex cursor-pointer items-start gap-3 rounded-xl bg-slate-50 p-4 text-base text-slate-600">
        <input v-model="accepted" type="checkbox" class="mt-1 size-4.5 shrink-0 cursor-pointer accent-blue-600" />
        <span>이 시스템이 내놓는 결과의 활용과 운영 책임은 사용하는 학교에 있으며, 개발자는 그 결과에 책임지지 않는다는 데 동의합니다.</span>
      </label>

      <button
        type="submit"
        :disabled="!ready || busy"
        class="mt-5 w-full cursor-pointer rounded-xl border-0 bg-blue-600 py-3 text-base font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
      >{{ busy ? '계정을 만드는 중…' : '설정 완료하고 시작' }}</button>

      <p v-if="failMessage" class="m-0 mt-4 text-center text-base text-red-500">{{ failMessage }}</p>
    </form>
  </main>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { KeyRound } from 'lucide-vue-next'
import { useLoginStore } from '../stores/loginStore.js'
import { supabase } from '../utils/supabaseClient'
import { fetchSchoolName } from '../utils/schoolConfig'
import { fetchLoginSystemName, loginSystemName } from '../api/suiteModulesApi.js'

const FIELD = 'mt-1 box-border w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-blue-400'
const MIN_LENGTH = 8

const nav = useRouter()
const auth = useLoginStore()
const systemName = computed(() => loginSystemName.value || '')

// 아이디는 고정: 관리자 admin, 교사 teacher
const accounts = reactive([
  { id: 'admin', label: '관리자', pw: '', pw2: '' },
  { id: 'teacher', label: '교사', pw: '', pw2: '' },
])
const accepted = ref(false)
const busy = ref(false)
const failMessage = ref('')

const mismatch = (acc) => acc.pw2 !== '' && acc.pw !== acc.pw2
const ready = computed(() => accepted.value && accounts.every((a) => a.pw.length >= MIN_LENGTH && a.pw === a.pw2))

onMounted(() => {
  fetchSchoolName()
  fetchLoginSystemName()
})

async function submit() {
  if (!ready.value || busy.value) return
  const [admin, teacher] = accounts
  busy.value = true
  failMessage.value = ''
  try {
    // 관리자 계정을 만들고 로그인한 뒤, 그 권한으로 교사 계정을 만든다
    await auth.signInAdmin(admin.id, admin.pw)
    const { error } = await supabase.rpc('create_unified_teacher_account', { p_password: teacher.pw })
    if (error) throw error
    nav.push('/admin')
  } catch (e) {
    failMessage.value = e?.message || '설정하지 못했습니다. 잠시 뒤 다시 해 주세요.'
  } finally {
    busy.value = false
  }
}
</script>
