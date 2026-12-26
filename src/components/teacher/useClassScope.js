// 담임 화면의 "조회 학급" 범위: 전체 / 3학년(전체반·N반) / 졸업생
// 고른 값은 auth 스토어와 localStorage 에 둔다. api/homeroomDesk.js 가 같은 localStorage 키를 읽는다.
import { ref, computed, watch } from 'vue'
import { supabase } from '../../utils/supabaseClient'
import { getCurrentClassCounts } from '../../api/schoolClassesApi'

const KEY_GRADE = 'teacher_selected_grade'
const KEY_CLASS = 'teacher_selected_class'
const KEY_COUNT = 'ggs_class_count'
const FALLBACK_COUNT = 11

/** 저장값 → 'all' | 0 | 3 | null */
function readGrade(v) {
  if (v === 'all') return 'all'
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return null
  return Number(v)
}

export function useClassScope(auth) {
  const grade = ref(readGrade(localStorage.getItem(KEY_GRADE)) ?? readGrade(auth.grade) ?? 'all')
  const storedClass = localStorage.getItem(KEY_CLASS)
  const classNo = ref(storedClass !== null && storedClass !== '' ? Number(storedClass) : (auth.classNo ?? 0))

  const classCount = ref(Number(localStorage.getItem(KEY_COUNT)) || FALLBACK_COUNT)
  const countFromSettings = ref(false) // 학교 설정의 지금 학년도 학급 수를 받았는지
  const seenClassNos = ref([]) // 재학생 명단에 실제로 있는 3학년 반

  /** 3학년일 때 고를 수 있는 반 */
  const classChoices = computed(() => {
    if (grade.value !== 3) return []
    const seen = countFromSettings.value ? seenClassNos.value.filter((n) => n <= classCount.value) : seenClassNos.value
    return seen.length ? seen : Array.from({ length: classCount.value }, (_, i) => i + 1)
  })

  const scopeKey = computed(() => `${grade.value}-${classNo.value}`)
  const scopeLabel = computed(() => {
    if (grade.value === 'all') return '전체 학급 조회'
    if (grade.value === 0) return '졸업생 학급 담임'
    if (grade.value == null) return '학급 미선택'
    return classNo.value ? `${grade.value}학년 ${classNo.value}반 담임` : `${grade.value}학년 전체 학급`
  })

  function setGrade(v) {
    grade.value = readGrade(v) ?? 'all'
    classNo.value = 0
  }

  watch([grade, classNo], ([g, c]) => {
    auth.grade = g
    auth.classNo = c
    localStorage.setItem(KEY_GRADE, String(g))
    localStorage.setItem(KEY_CLASS, String(c))
  }, { immediate: true })

  async function loadClassChoices() {
    if (!supabase) return
    try {
      const { data: cfg } = await supabase.from('config').select('value').eq('key', 'class_count').maybeSingle()
      if (Number(cfg?.value)) {
        classCount.value = Number(cfg.value)
        localStorage.setItem(KEY_COUNT, String(cfg.value))
      }
    } catch { /* 저장된 값 사용 */ }
    try {
      const counts = await getCurrentClassCounts()
      if (counts?.[3]) {
        classCount.value = counts[3]
        countFromSettings.value = true
        localStorage.setItem(KEY_COUNT, String(counts[3]))
      }
    } catch { /* 학년도별 학급 수가 아직 없으면 위 값 */ }
    try {
      const { data, error } = await supabase.from('enrolled_students').select('grade, class_no').eq('is_enrolled', true)
      if (error) throw error
      const nos = new Set((data || []).filter((s) => Number(s.grade) === 3 && s.class_no).map((s) => Number(s.class_no)))
      seenClassNos.value = [...nos].sort((a, b) => a - b)
    } catch (e) {
      console.error('학급 목록 불러오기 실패:', e)
    }
  }

  return { grade, classNo, classChoices, scopeKey, scopeLabel, setGrade, loadClassChoices }
}
