<template>
  <div class="py-8 px-4 sm:px-10 max-w-5xl mx-auto space-y-6">
    <!-- 머리 -->
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-base mb-0.5 text-slate-400">통합 시스템 설정</p>
        <h1 class="text-2xl font-semibold text-slate-800 m-0">학년 카톡방 관리</h1>
        <p class="text-xs text-slate-500 mt-1 mb-0 leading-relaxed">
          학년마다 오픈 카톡방 링크·QR·참여 코드를 등록합니다. 학생은 Secret 링크(스마트폰)에서
          <strong>이름·학번·전화번호 확인 + 패턴</strong>을 통과해야 <strong>본인 학년</strong> 카톡방만 봅니다. 학생 명단은 [학생 관리]를 그대로 씁니다.
        </p>
      </div>
      <div class="flex items-center gap-2 text-xs">
        <span class="px-2.5 py-1 rounded-full font-bold border"
          :class="linkOpen ? 'bg-amber-50 text-amber-800 border-amber-300' : 'bg-slate-100 text-slate-500 border-slate-200'">
          학생용 Secret 링크: {{ linkOpen ? '열림' : '닫힘' }}
        </span>
        <button type="button" @click="goModules" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-700 cursor-pointer">
          링크 열기·복사 (모듈 관리) →
        </button>
      </div>
    </div>

    <p v-if="loadFailure" class="text-sm font-bold text-rose-600 m-0 p-3 rounded-xl bg-rose-50 border border-rose-200">{{ loadFailure }}</p>

    <!-- 학년별 방 -->
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div v-for="r in rooms" :key="r.grade" class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <div class="flex justify-between items-center">
          <h2 class="text-base font-black text-slate-900 m-0">{{ r.grade }}학년</h2>
          <span class="text-10 font-bold px-2 py-0.5 rounded-full"
            :class="(r.url || r.qr_data) ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'">
            {{ (r.url || r.qr_data) ? '등록됨' : '미등록' }}
          </span>
        </div>

        <label class="block text-11 font-bold text-slate-600">카톡방 링크
          <input v-model="r.url" type="url" placeholder="https://open.kakao.com/o/…"
            class="mt-1 w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-400" />
        </label>

        <div>
          <div class="text-11 font-bold text-slate-600 mb-1">참여 코드 <span class="font-normal text-slate-400">(선택)</span></div>
          <div class="flex gap-1.5">
            <input v-model="r.join_code" type="text" maxlength="20" placeholder="없으면 비움"
              class="flex-1 min-w-0 text-sm font-bold tracking-widest border border-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-400" />
            <button type="button" @click="r.join_code = randomJoinCode()"
              class="shrink-0 text-11 font-bold px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 cursor-pointer">랜덤 코드</button>
          </div>
          <p class="text-10 text-slate-400 m-0 mt-1 leading-relaxed">카카오톡에서 방장이 설정한 참여 코드와 <strong>똑같이</strong> 입력하세요.</p>
        </div>

        <div>
          <div class="text-11 font-bold text-slate-600 mb-1">QR 그림</div>
          <div class="items-center gap-2 flex">
            <img v-if="r.qr_data" :src="r.qr_data" alt="QR" class="w-20 h-20 object-contain rounded-lg border border-slate-200 bg-white" />
            <div v-else class="w-20 h-20 rounded-lg border border-dashed border-slate-300 flex items-center justify-center text-10 text-slate-400">없음</div>
            <div class="flex gap-1.5 flex-col">
              <label class="text-11 font-bold px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white cursor-pointer text-center">
                그림 올리기
                <input type="file" accept="image/*" class="hidden" @change="onQrFile(r, $event)" />
              </label>
              <button v-if="r.qr_data" type="button" @click="r.qr_data = ''"
                class="text-11 font-bold px-2.5 py-1 rounded-lg border border-rose-200 bg-white text-rose-600 cursor-pointer">그림 지우기</button>
            </div>
          </div>
        </div>

        <button type="button" @click="copyGradeLink(r.grade)" :disabled="!linkOpen"
          :title="linkOpen ? '' : '모듈 관리에서 Secret 링크를 먼저 열어 주세요'"
          class="w-full py-2 rounded-lg border border-yellow-400 bg-yellow-50 text-yellow-900 text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
          {{ r.grade }}학년 학생용 링크 복사
        </button>

        <button type="button" @click="saveRoom(r)" :disabled="savingGrade === r.grade"
          class="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold border-none cursor-pointer disabled:opacity-50">
          {{ savingGrade === r.grade ? '저장 중…' : `${r.grade}학년 저장` }}
        </button>
        <p v-if="r.updated_at" class="text-10 text-slate-400 m-0 text-right">마지막 저장 {{ fmt(r.updated_at) }}</p>
      </div>
    </div>

    <!-- 패턴 등록 학생 / 초기화 -->
    <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-base font-black text-slate-900 m-0">패턴 등록 학생 · 초기화</h2>
        <form @submit.prevent="loadAuth" class="flex items-center gap-1.5">
          <input v-model="q" type="text" inputmode="numeric" placeholder="학번 앞자리 (예: 3, 301)"
            class="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 w-44 focus:outline-none focus:ring-2 focus:ring-indigo-400" />
          <button type="submit" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-slate-800 text-white border-none cursor-pointer">검색</button>
        </form>
      </div>
      <p class="text-11 text-slate-500 m-0">패턴을 잊었거나 다른 사람이 먼저 등록한 경우 [초기화]하면, 학생이 다시 들어와 새 패턴을 정합니다. 진급해도 패턴은 그대로입니다.</p>

      <div v-if="authLoading" class="text-xs text-slate-400 py-4 text-center">불러오는 중…</div>
      <div v-else-if="!authList.length" class="text-xs text-slate-400 py-4 text-center">패턴을 등록한 학생이 없습니다.</div>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-xs">
          <thead>
            <tr class="text-left text-slate-500 border-b border-slate-200">
              <th class="py-2 px-2">학번</th><th class="py-2 px-2">이름</th><th class="py-2 px-2">등록</th><th class="py-2 px-2">마지막 사용</th><th class="py-2 px-2">상태</th><th class="py-2 px-2"></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in authList" :key="s.student_id" class="border-b border-slate-100">
              <td class="py-1.5 px-2 font-mono">{{ s.student_code }}</td>
              <td class="py-1.5 px-2 font-bold">{{ s.plainName }}</td>
              <td class="py-1.5 px-2 text-slate-500">{{ fmt(s.created_at) }}</td>
              <td class="py-1.5 px-2 text-slate-500">{{ fmt(s.last_used_at) }}</td>
              <td class="py-1.5 px-2"><span v-if="s.locked" class="text-rose-600 font-bold">잠김</span><span v-else class="text-slate-400">-</span></td>
              <td class="py-1.5 px-2 text-right">
                <button type="button" @click="resetAuth(s)" class="px-2 py-0.5 rounded-lg border border-rose-200 text-rose-600 font-bold bg-white cursor-pointer">초기화</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { popup } from '../common/popup.js'
import { decryptText } from '../../utils/cryptoUtils'
import { fetchSuiteModules, getOrGenerateModuleSecretUrl } from '../../api/suiteModulesApi.js'
import {
  gocAdminRooms, gocAdminRoomSave, gocAdminAuthList, gocAdminAuthReset, qrFileToDataUrl, randomJoinCode
} from '../../api/gradeOpenchatApi'

const nav = useRouter()
const rooms = ref([1, 2, 3].map(grade => ({ grade, url: '', join_code: '', qr_data: '', updated_at: null })))
const savingGrade = ref(null)
const loadFailure = ref('')
const linkOpen = ref(false)
const moduleRef = ref(null)

// 학년별 링크: 공용 Secret 링크 끝에 &g=학년 → 학생 화면 제목에 '○○학교 3학년'이 나오고 다른 학년은 막힘
async function copyGradeLink(grade) {
  const m = moduleRef.value
  if (!m?.secretAccessEnabled || !m.secretAccessToken) {
    await popup.tell({ title: '링크 닫힘', message: '[모듈 관리]에서 학년별 오픈 카톡방 Secret 링크를 먼저 열어 주세요.', tone: 'plain' })
    return
  }
  const before = m.secretAccessToken
  const base = await getOrGenerateModuleSecretUrl({ ...m })
  if (!base || !base.includes(before)) {
    await popup.tell({ title: '링크 확인 필요', message: '저장된 Secret 링크가 만료되었거나 바뀌었습니다. [모듈 관리]에서 링크를 다시 열어 주세요.', tone: 'plain' })
    return
  }
  const url = `${base}&g=${grade}`
  try {
    await navigator.clipboard.writeText(url)
    await popup.tell({ title: `${grade}학년 링크 복사 완료`, message: `${grade}학년 학생용 링크를 복사했습니다.\n\n${url}\n\n* 학생 화면 제목에 '${grade}학년 오픈 카톡방 안내'가 나옵니다.\n* 다른 학년 학생은 이 링크로 들어갈 수 없습니다.` })
  } catch (e) {
    window.prompt('아래 링크를 복사(Ctrl+C)하세요:', url)
  }
}
const q = ref('')
const authList = ref([])
const authLoading = ref(false)

const fmt = s => (s ? new Date(s).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-')

function goModules() {
  nav.push({ query: { tab: 'modules' } })
}

async function loadRooms() {
  loadFailure.value = ''
  try {
    const list = await gocAdminRooms()
    rooms.value = [1, 2, 3].map(grade => {
      const r = list.find(x => Number(x.grade) === grade) || {}
      return { grade, url: r.url || '', join_code: r.join_code || '', qr_data: r.qr_data || '', updated_at: r.updated_at || null }
    })
  } catch (e) {
    loadFailure.value = e.message
  }
}

async function onQrFile(r, ev) {
  const f = ev.target.files && ev.target.files[0]
  ev.target.value = ''
  if (!f) return
  try {
    r.qr_data = await qrFileToDataUrl(f)
  } catch (e) {
    await popup.tell({ title: 'QR 그림', message: e.message, tone: 'plain' })
  }
}

async function saveRoom(r) {
  const url = String(r.url || '').trim()
  if (url && !/^https?:\/\//i.test(url)) {
    await popup.tell({ title: '확인', message: '링크는 https:// 로 시작해야 합니다. (예: https://open.kakao.com/o/…)', tone: 'plain' })
    return
  }
  savingGrade.value = r.grade
  try {
    await gocAdminRoomSave(r.grade, { url, join_code: r.join_code, qr_data: r.qr_data })
    await loadRooms()
    await popup.tell({ title: '저장 완료', message: `${r.grade}학년 카톡방 정보를 저장했습니다.` })
  } catch (e) {
    await popup.tell({ title: '저장 실패', message: e.message, tone: 'fail' })
  } finally {
    savingGrade.value = null
  }
}

async function loadAuth() {
  authLoading.value = true
  try {
    const list = await gocAdminAuthList(q.value)
    authList.value = await Promise.all(list.map(async s => {
      let plainName = s.name || ''
      if (plainName.startsWith('enc:')) {
        try { plainName = await decryptText(plainName) } catch { plainName = '(이름 확인 불가)' }
      }
      return { ...s, plainName }
    }))
  } catch (e) {
    loadFailure.value = e.message
    authList.value = []
  } finally {
    authLoading.value = false
  }
}

async function resetAuth(s) {
  const ok = await popup.ask({
    title: '패턴 초기화',
    message: `${s.student_code} ${s.plainName} 학생의 카톡방 패턴을 초기화할까요?\n학생이 다시 들어오면 새 패턴을 정합니다.`,
    yes: '초기화',
    tone: 'destructive'
  })
  if (!ok) return
  try {
    await gocAdminAuthReset(s.student_id)
    await loadAuth()
  } catch (e) {
    await popup.tell({ title: '초기화 실패', message: e.message, tone: 'fail' })
  }
}

onMounted(async () => {
  fetchSuiteModules().then(list => {
    const m = list.find(x => x.id === 'grade_openchat')
    moduleRef.value = m || null
    linkOpen.value = !!m?.secretAccessEnabled
  }).catch(() => {})
  await loadRooms()
  loadAuth()
})
</script>
