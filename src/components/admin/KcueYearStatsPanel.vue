<template>
  <div class="bg-white rounded-xl border border-slate-200/90 p-4 shadow-2xs space-y-3">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <p class="text-sm font-bold text-slate-900 m-0">📊 학년도별 3학년 학급 수 · 학생 수 (대입 통계 기준)</p>
        <p class="text-[11px] text-slate-500 m-0 mt-0.5 leading-relaxed">
          대입 통계의 '전체 재학생', 지원율, 1인당 지원 건 등의 분모로 씁니다. (예전 구글 시트 '기본통계' 탭 대신)
          학년도는 <b>대입 학년도</b>입니다. 예: 2026년 3학년 → 2027학년도
        </p>
      </div>
      <button type="button" @click="addYear" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50">＋ 학년도 추가</button>
    </div>

    <p v-if="loadError" class="text-xs font-bold text-rose-600 m-0">{{ loadError }}</p>

    <div v-else class="overflow-x-auto">
      <table class="w-full text-xs border-collapse min-w-105">
        <thead class="bg-slate-50 text-slate-600">
          <tr>
            <th class="px-2 py-1.5 border border-slate-200 font-bold w-28">대입 학년도</th>
            <th class="px-2 py-1.5 border border-slate-200 font-bold">3학년 학급 수</th>
            <th class="px-2 py-1.5 border border-slate-200 font-bold">3학년 학생 수</th>
            <th class="px-2 py-1.5 border border-slate-200 font-bold w-40">저장</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!rows.length">
            <td colspan="4" class="px-2 py-4 text-center text-slate-400 border border-slate-200">{{ loading ? '불러오는 중…' : '등록된 학년도가 없습니다. [＋ 학년도 추가]를 누르세요.' }}</td>
          </tr>
          <tr v-for="r in rows" :key="r.key">
            <td class="px-2 py-1 border border-slate-200 text-center">
              <input v-if="r.isNew" v-model="r.year" type="text" inputmode="numeric" maxlength="4" placeholder="예: 2028"
                class="w-20 px-1.5 py-1 rounded border border-slate-300 text-center font-mono" />
              <b v-else>{{ r.year }}학년도</b>
            </td>
            <td class="px-2 py-1 border border-slate-200 text-center">
              <input v-model="r.classCount" type="number" min="0" max="100" placeholder="예: 11"
                class="w-20 px-1.5 py-1 rounded border border-slate-300 text-center" @keydown.enter="save(r)" />
              <span class="ml-1 text-slate-400">개</span>
            </td>
            <td class="px-2 py-1 border border-slate-200 text-center">
              <input v-model="r.studentCount" type="number" min="0" max="5000" placeholder="예: 334"
                class="w-24 px-1.5 py-1 rounded border border-slate-300 text-center" @keydown.enter="save(r)" />
              <span class="ml-1 text-slate-400">명</span>
            </td>
            <td class="px-2 py-1 border border-slate-200 text-center whitespace-nowrap">
              <button type="button" :disabled="busy === r.key || !isDirty(r)" @click="save(r)"
                class="px-2.5 py-1 rounded bg-blue-600 text-white font-bold disabled:opacity-40">{{ busy === r.key ? '저장 중…' : '저장' }}</button>
              <span v-if="savedKey === r.key" class="ml-1.5 text-emerald-600 font-bold">✓</span>
              <span v-if="r.error" class="block text-[10px] text-rose-600">{{ r.error }}</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p class="text-[10px] text-slate-400 m-0 mt-1">학급 수·학생 수를 모두 비우고 저장하면 그 학년도가 목록에서 지워집니다.</p>
    </div>
  </div>
</template>

<script setup>
// 관리자 환경설정 > 학급 현황 설정: 학년도별 3학년 학급 수·학생 수 (구글 시트 '기본통계' 탭 대체, 서버 phase21)
import { ref, onMounted } from 'vue'
import { getSchoolYearStats, saveSchoolYearStats } from '../../api/kcueSchoolApi'

const rows = ref([])
const loading = ref(false)
const loadError = ref('')
const busy = ref('')
const savedKey = ref('')
let seq = 0

const toRow = (s) => ({
  key: `y${s.year}`, year: String(s.year), isNew: false,
  classCount: s.class_count ?? '', studentCount: s.student_count ?? '',
  orig: { classCount: s.class_count ?? '', studentCount: s.student_count ?? '' }, error: '',
})
const isDirty = (r) => r.isNew || String(r.classCount) !== String(r.orig.classCount) || String(r.studentCount) !== String(r.orig.studentCount)

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    rows.value = ((await getSchoolYearStats()) || []).map(toRow).reverse()   // 최근 학년도가 위로
  } catch (e) {
    loadError.value = e.message
  } finally {
    loading.value = false
  }
}
onMounted(load)

function addYear() {
  const years = rows.value.map((r) => Number(r.year)).filter(Boolean)
  const next = years.length ? Math.max(...years) + 1 : new Date().getFullYear() + 1
  rows.value.unshift({ key: `n${++seq}`, year: String(next), isNew: true, classCount: '', studentCount: '', orig: { classCount: '', studentCount: '' }, error: '' })
}

async function save(r) {
  r.error = ''
  if (!/^\d{4}$/.test(String(r.year))) { r.error = '학년도를 4자리로 입력하세요.'; return }
  if (r.isNew && rows.value.some((x) => x !== r && !x.isNew && x.year === String(r.year))) { r.error = '이미 있는 학년도입니다.'; return }
  busy.value = r.key
  try {
    const list = await saveSchoolYearStats(r.year, r.classCount, r.studentCount)
    const keepNew = rows.value.filter((x) => x.isNew && x !== r)
    rows.value = [...keepNew, ...(list || []).map(toRow).reverse()]
    savedKey.value = `y${r.year}`
    setTimeout(() => { savedKey.value = '' }, 2000)
  } catch (e) {
    r.error = e.message
  } finally {
    busy.value = ''
  }
}
</script>
