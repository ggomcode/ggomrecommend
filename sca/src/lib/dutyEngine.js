// ────────────────────────────────────────────────────────────────
// 청람재 감독 자동 배정 엔진 (ggomlunch 배정 원칙을 옮겨 옴)
//  감독 칸 = 날짜 × 학습 공간 × 세션 묶음. 하루 인원 설정에 따라 칸을 '덩이'로 묶어 덩이마다 1명
//  (buildDutyUnits 참고. 감독 횟수는 덩이 = 감독한 날 수로 셈)
//  1. 대상: 그날 재직(학기별 시작·종료일, '휴직' 제외) + 감독 비희망 제외
//  2. 불가 요일: 절대 배정 안 함 / 한 사람은 하루 1칸까지
//  3. 공평: 모두 같은 횟수, 차이 최대 1회. 남는 1회는 우선순위(1·2순위 기준)로 결정
//     '연간 누적 공평'이면 이미 한 감독(서명했으면 실제 서명자)까지 합쳐서 맞춤
//  4. 날짜 순서대로 채우며, 같은 조건이면 아래 순서로 고름
//     ① 최소 간격(며칠 안에 또 하지 않기) ② [부서 묶음] 그날 이미 뽑힌 사람과 같은 부서
//     ③ 희망 요일 + [부서 묶음] 지금 차례인 부서(바로 다음 부서까지는 같은 조건으로 보아 희망 요일을 살림)
//     ④ 요일 다변화(같은 요일 쏠림 방지) ⑤ 목표까지 남은 횟수가 많은 사람 ⑥ 지금까지 적게 한 사람 ⑦ 우선순위
//     ※ 부서 묶음을 켜면 희망 요일과 부서 이어 배정이 서로 당기므로 희망 요일 반영률이 다소 낮아짐
//  5. 목표를 다 채워 사람이 모자라면 목표를 넘겨서라도 채움(적게 한 사람부터)
// ────────────────────────────────────────────────────────────────
export const PRIORITY_OPTIONS = [
    { id: 'young', label: '나이 어린 순' },
    { id: 'old', label: '나이 많은 순' },
    { id: 'name', label: '이름 가나다순' },
    { id: 'name_desc', label: '이름 역순' },
    { id: 'seq', label: '명단 순번 순' },
];

export const DEFAULT_DUTY_SETTINGS = {
    excludeGroups: [],        // 감독을 넣지 않을 묶음: ['<zone_id>:<group_key>']
    includeSpecial: true,     // 단독 특별 세션에도 감독 배정
    priority1: 'young',
    priority2: 'name',
    deptGrouping: true,       // 같은 날은 같은 부서끼리, 같은 부서를 이어서
    minInterval: 3,           // 최소 간격(일)
    diversify: true,          // 요일 다변화
    carryOver: true,          // 연간 누적 공평 (이미 한 감독 포함)
    dutyScope: 'zone',        // 'zone' 학습 공간별로 따로 | 'all' 모든 공간을 함께 (공간이 2곳 이상일 때)
    perZone: {},              // 공간별 하루 인원: { zoneId: n } (0 또는 없음 = 세션 묶음마다 1명)
    allCount: 1,              // 'all' 일 때 하루 인원 (모든 공간을 n명이 나눠 총괄)
};

/**
 * 감독 칸(날짜 × 공간 × 세션 묶음)을 '한 사람이 맡을 덩이'로 묶습니다.
 *  · 하루 n명이면 그날 칸을 시간순으로 n덩이로 나눔 (앞 덩이가 1칸씩 더 많게)
 *  · n 이 0(묶음마다 1명)이거나 그날 칸 수보다 크면 칸마다 1덩이
 * @returns [{ slot_date, semester, zone_id, core_start, core_end, group_name, unit_key, slots: [칸...] }]
 */
export function buildDutyUnits(slots, settings, multiZone) {
    const s = { ...DEFAULT_DUTY_SETTINGS, ...settings };
    const all = multiZone && s.dutyScope === 'all';
    const buckets = new Map();
    slots.forEach((sl) => {
        const k = `${sl.slot_date}|${all ? '*' : sl.zone_id}`;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(sl);
    });
    const units = [];
    buckets.forEach((list, k) => {
        list.sort((a, b) => String(a.core_start).localeCompare(String(b.core_start)) || a.zone_id - b.zone_id);
        const want = all ? Number(s.allCount) || 1 : Number(s.perZone?.[list[0].zone_id]) || 0;
        const n = want > 0 ? Math.min(want, list.length) : list.length;
        const base = Math.floor(list.length / n), extra = list.length % n;
        let i = 0;
        for (let c = 0; c < n; c++) {
            const part = list.slice(i, i + base + (c < extra ? 1 : 0));
            i += part.length;
            units.push({
                slot_date: part[0].slot_date,
                semester: part[0].semester,
                zone_id: part[0].zone_id,
                core_start: part[0].core_start,
                core_end: part[part.length - 1].core_end,
                group_name: part.map((p) => p.group_name).join('·'),
                unit_key: `${k}|${c}`,
                slots: part,
            });
        }
    });
    return units.sort((a, b) => a.slot_date.localeCompare(b.slot_date) || String(a.core_start).localeCompare(String(b.core_start)) || a.zone_id - b.zone_id);
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
export const weekdayOf = (dateStr) => WEEK[new Date(`${dateStr}T00:00:00`).getDay()];
const dayNum = (dateStr) => Math.round(Date.parse(`${dateStr}T00:00:00Z`) / 86400000);

// 학기: 운영 기간 기준, 방학이면 3~8월 = 1학기, 9~2월 = 2학기 규칙 적용
export function teacherActiveOn(t, dateStr, semester) {
    if (t.opt_out) return false;
    const mon = Number(dateStr.slice(5, 7));
    const sem = semester || (mon >= 3 && mon <= 8 ? 1 : 2);
    if (sem === 1 ? t.s1_leave : t.s2_leave) return false;
    const start = sem === 1 ? t.s1_start : t.s2_start;
    const end = sem === 1 ? t.s1_end : t.s2_end;
    if (start && dateStr < start) return false;
    if (end && dateStr > end) return false;
    return true;
}

export function makeComparator(teachers, p1, p2) {
    const years = teachers.map((t) => t.birth_year).filter(Boolean).sort((a, b) => a - b);
    const median = years.length ? years[Math.floor(years.length / 2)] : 1985;
    const by = (rule) => (a, b) => {
        const ya = a.birth_year || median, yb = b.birth_year || median;
        if (rule === 'young') return yb - ya;
        if (rule === 'old') return ya - yb;
        if (rule === 'name') return (a.name || '').localeCompare(b.name || '', 'ko');
        if (rule === 'name_desc') return (b.name || '').localeCompare(a.name || '', 'ko');
        if (rule === 'seq') return (a.seq ?? 9999) - (b.seq ?? 9999);
        return 0;
    };
    const c1 = by(p1), c2 = by(p2), c3 = by('name');
    return (a, b) => c1(a, b) || c2(a, b) || c3(a, b);
}

/**
 * @param slots    감독 덩이 (buildDutyUnits 결과, 이미 정해진 덩이는 빼고): [{slot_date, zone_id, group_name, core_start, core_end, semester, slots}]
 * @param teachers 감독 배정 후보
 * @param existing 이미 한(또는 고정된) 감독 횟수: { teacherId: n }
 * @param busyDays 이미 고정된 칸이 있는 날: { 'YYYY-MM-DD': Set(teacherId) }
 */
export function runDutyAssignment({ slots, teachers, settings, existing = {}, busyDays = {} }) {
    const s = { ...DEFAULT_DUTY_SETTINGS, ...settings };
    const sorted = [...slots].sort((a, b) => a.slot_date.localeCompare(b.slot_date) || String(a.core_start).localeCompare(String(b.core_start)) || a.zone_id - b.zone_id);
    const eligible = teachers.filter((t) => sorted.some((sl) => teacherActiveOn(t, sl.slot_date, sl.semester)));
    const warnings = [];
    if (!eligible.length) return { assignments: [], unfilled: sorted, stats: [], warnings: ['배정할 수 있는 교사가 없습니다. 명단의 재직·휴직·비희망을 확인하세요.'] };

    const cmp = makeComparator(eligible, s.priority1, s.priority2);
    const ranked = [...eligible].sort(cmp);
    const rank = new Map(ranked.map((t, i) => [t.id, i]));

    // 목표 횟수
    const ex = (id) => (s.carryOver ? existing[id] || 0 : 0);
    const total = sorted.length + eligible.reduce((sum, t) => sum + ex(t.id), 0);
    const base = Math.floor(total / eligible.length);
    const extra = total % eligible.length;
    const target = {};
    ranked.forEach((t, i) => { target[t.id] = Math.max(0, base + (i < extra ? 1 : 0) - ex(t.id)); });

    // 부서 순서 (부서 없음은 맨 뒤)
    const deptOf = (t) => t.department || '(부서 없음)';
    const depts = [...new Set(ranked.map(deptOf))].sort((a, b) => (a === '(부서 없음)') - (b === '(부서 없음)') || a.localeCompare(b, 'ko'));
    const deptIdx = new Map(depts.map((d, i) => [d, i]));
    let pointer = 0;

    const count = {}, last = {}, wdCount = {}, prefHit = {};
    eligible.forEach((t) => { count[t.id] = 0; wdCount[t.id] = {}; prefHit[t.id] = 0; });
    const assignments = [];
    const unfilled = [];
    const picked = {};   // 날짜 → Set(teacherId)
    const pickedDept = {}; // 날짜 → Set(dept)

    const advancePointer = () => {
        if (!s.deptGrouping) return;
        for (let k = 0; k < depts.length; k++) {
            const d = depts[pointer];
            if (ranked.some((t) => deptOf(t) === d && count[t.id] < target[t.id])) return;
            pointer = (pointer + 1) % depts.length;
        }
    };
    advancePointer();

    for (const sl of sorted) {
        const date = sl.slot_date;
        const wd = weekdayOf(date);
        const today = picked[date] || new Set();
        const busy = busyDays[date] || new Set();
        const dayDepts = pickedDept[date] || new Set();
        const pool = eligible.filter((t) => teacherActiveOn(t, date, sl.semester)
            && !(t.unavailable_days || []).includes(wd)
            && !today.has(t.id) && !busy.has(t.id));
        let cand = pool.filter((t) => count[t.id] < target[t.id]);
        let relaxed = false;
        if (!cand.length) { cand = pool; relaxed = true; }
        if (!cand.length) { unfilled.push(sl); continue; }

        const key = (t) => {
            const gap = last[t.id] != null ? dayNum(date) - last[t.id] : 999;
            const cooldown = s.minInterval > 1 && gap < s.minInterval ? s.minInterval - gap : 0;
            const sameDayDept = s.deptGrouping && dayDepts.size ? (dayDepts.has(deptOf(t)) ? 0 : 1) : 0;
            const deptDist = s.deptGrouping ? Math.min(2, (deptIdx.get(deptOf(t)) - pointer + depts.length) % depts.length) : 0;
            const prefs = t.preferred_days || [];
            const pref = prefs.includes(wd) ? 0 : prefs.length ? 2 : 1;
            const div = s.diversify ? wdCount[t.id][wd] || 0 : 0;
            const deficit = -((target[t.id] || 0) - count[t.id]);
            return relaxed
                ? [cooldown, count[t.id], sameDayDept, pref, rank.get(t.id)]
                : [cooldown, sameDayDept, Math.max(0, deptDist - 1) + pref, deptDist, div, deficit, count[t.id], rank.get(t.id)];
        };
        const scored = cand.map((t) => ({ t, k: key(t) }));
        scored.sort((a, b) => { for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return a.k[i] - b.k[i]; return 0; });
        const t = scored[0].t;

        assignments.push({ ...sl, teacher_id: t.id, teacher_name: t.name, department: t.department, over_target: relaxed });
        count[t.id] += 1;
        last[t.id] = dayNum(date);
        wdCount[t.id][wd] = (wdCount[t.id][wd] || 0) + 1;
        if ((t.preferred_days || []).includes(wd)) prefHit[t.id] += 1;
        today.add(t.id); picked[date] = today;
        dayDepts.add(deptOf(t)); pickedDept[date] = dayDepts;
        advancePointer();
    }

    const stats = ranked.map((t) => ({
        id: t.id, name: t.name, department: t.department,
        existing: existing[t.id] || 0, assigned: count[t.id], total: (existing[t.id] || 0) + count[t.id],
        target: target[t.id], preferredHit: prefHit[t.id], hasPreference: (t.preferred_days || []).length > 0,
    }));
    const totals = stats.map((x) => (s.carryOver ? x.total : x.assigned));
    const spread = totals.length ? Math.max(...totals) - Math.min(...totals) : 0;
    if (spread > 1) warnings.push(`횟수 차이가 ${spread}회입니다. (재직 기간이 짧거나 불가 요일이 많은 교사가 있으면 생길 수 있습니다)`);
    if (unfilled.length) warnings.push(`배정할 수 있는 교사가 없어 비어 있는 칸이 ${unfilled.length}개 있습니다. (그날 모두 불가 요일·휴직 등)`);
    const over = assignments.filter((a) => a.over_target).length;
    if (over) warnings.push(`사람이 모자라 목표 횟수를 넘겨 채운 칸이 ${over}개 있습니다.`);
    return { assignments, unfilled, stats, warnings, eligibleCount: eligible.length };
}
