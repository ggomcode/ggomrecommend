// 현황판: 학급(또는 졸업생) 학생 명단에 그 차수의 지원 내역을 붙인다
import { listStudentsPage, listApplicationsRaw } from '../../../api/selectionDesk.js'

/** 졸업생 담당 학급(0학년 0반)인지 */
export const isGraduateClass = (c) => Boolean(c?.isGraduated) || (Number(c?.grade) === 0 && Number(c?.class_no) === 0)

/** 번호 → 학번 순 */
export function bySeat(a, b) {
  return (Number(a.seq_no) || 0) - (Number(b.seq_no) || 0) || String(a.student_code || '').localeCompare(String(b.student_code || ''))
}

function groupByStudent(apps) {
  const map = new Map()
  for (const app of apps) {
    if (!map.has(app.student_id)) map.set(app.student_id, [])
    map.get(app.student_id).push(app)
  }
  return map
}

// 지원서는 있는데 명단에 없는 학생(명단 갱신 전 지원 등)도 빠뜨리지 않도록, 지원서 정보로 한 줄 만든다
function studentFromApp(app, apps) {
  return {
    id: app.student_id,
    student_code: app.student_code || '',
    name: app.name || '이름 없음',
    grade: app.grade,
    class_no: app.class_no,
    seq_no: app.seq_no,
    is_enrolled: app.is_enrolled,
    gpa_overall: app.gpa_overall,
    apps,
  }
}

const belongsTo = (app, cls, graduate) => (graduate
  ? !app.is_enrolled || !app.grade || Number(app.grade) === 0
  : Number(app.grade) === Number(cls.grade) && Number(app.class_no) === Number(cls.class_no))

/**
 * 한 학급의 학생 + 지원 내역
 * @param cls { grade, class_no } (졸업생 학급이면 0/0)
 * @param roundRef 차수 id 또는 누적 차수 id 목록
 */
export async function loadClassRoster(cls, roundRef) {
  const graduate = isGraduateClass(cls)
  const query = graduate
    ? { page: 1, per_page: 300, is_enrolled: 0 }
    : { page: 1, per_page: 300, is_enrolled: 1, grade: cls.grade, class_no: cls.class_no }
  const [studentPage, apps] = await Promise.all([listStudentsPage(query), roundRef ? listApplicationsRaw(roundRef) : []])
  const byStudent = groupByStudent(apps || [])
  const list = (studentPage?.rows || []).map((s) => ({ ...s, apps: byStudent.get(s.id) || [] }))
  const seen = new Set(list.map((s) => s.id))
  for (const app of apps || []) {
    if (seen.has(app.student_id) || !belongsTo(app, cls, graduate)) continue
    seen.add(app.student_id)
    list.push(studentFromApp(app, byStudent.get(app.student_id) || [app]))
  }
  return list.sort(bySeat)
}

/** 모든 학급 + 졸업생을 한 번에 (일괄 인쇄용) */
export async function loadAllClassRosters(classes, graduateRow, roundRef) {
  const [studentPage, apps] = await Promise.all([listStudentsPage({ page: 1, per_page: 2000 }), roundRef ? listApplicationsRaw(roundRef) : []])
  const byStudent = groupByStudent(apps || [])
  const everyone = (studentPage?.rows || []).map((s) => ({ ...s, apps: byStudent.get(s.id) || [] }))
  const out = classes.map((c) => ({
    className: `${c.grade}학년 ${c.class_no}반`,
    teacherName: c.teacher_name || '',
    students: everyone.filter((s) => s.is_enrolled && Number(s.grade) === Number(c.grade) && Number(s.class_no) === Number(c.class_no)).sort(bySeat),
  }))
  if (graduateRow) {
    out.push({
      className: '졸업생',
      teacherName: graduateRow.teacher_name || '관리자',
      students: everyone.filter((s) => !s.is_enrolled || Number(s.grade) === 0 || Number(s.class_no) === 0).sort(bySeat),
    })
  }
  return out
}
