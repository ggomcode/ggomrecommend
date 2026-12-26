/**
 * Data Model & Business Logic for ggomrollbook
 */

// ──── Academic Year Configuration ────────────────────────────────────────────
// Change these values each year to reconfigure the system.
export const AcademicConfig = {
  semesterStartDate: new Date(2026, 8, 21), // 2학기 시작 월요일 (Month 0-indexed: 8 = September)
  startWeekNum: 6,                          // 시작 주차
  endWeekNum: 21,                           // 종료 주차 (졸업식 포함)
  graduationDate: '2027-01-06',             // 졸업식 날짜
  passStartDate: '2026-09-22',              // 파스(PASS) 운영 시작일 (화)
  passEndDate: '2026-11-17',                // 파스(PASS) 운영 종료일 (화)
  allRooms: ['3-1','3-2','3-3','3-4','3-5','3-6','3-7','3-8','3-9','3-10','3-11','3-12'],
  allBans: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  periodsPerDay: { '월': 6, '화': 7, '수': 6, '목': 7, '금': 6 },
  getPeriodsForDay(dayOfWeek) {
    const max = this.periodsPerDay[dayOfWeek] || 6;
    const arr = [];
    for (let p = 1; p <= max; p++) arr.push(p);
    return arr;
  },
  getDayOfWeek(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + 'T00:00:00');
    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    return dayNames[d.getDay()] || '';
  },
  // 급식 미운영 키워드 (fullDayEvent에 포함 시 급식 제외)
  noLunchKeywords: ['추석', '공휴일', '한글날', '수능', '휴업', '성탄절', '신정', '대체공휴일', '정기시험'],
  // 급식 운영 행사 (fullDayEvent이지만 급식 운영 — 여기 포함되면 급식 카운트)
  lunchServedKeywords: ['전국연합', '앨범촬영', '가온제'],
  // 비등교 공휴일·휴업일 키워드 (교과수업만 없는 행사일인 전국연합·앨범촬영·가온제·정기시험 등과 구분)
  nonSchoolHolidayKeywords: [
    '공휴일', '대체공휴일', '임시공휴일', '임시휴일', '개교기념',
    '휴업', '재량휴업', '방학', '추석', '설날', '신정', '삼일절', '3·1절', '3.1절',
    '어린이날', '석가탄신', '부처님오신날', '현충일', '광복절', '개천절', '한글날',
    '성탄절', '크리스마스', '선거', '수능', '휴일'
  ]
};

export const STANDARD_ATTENDANCE_REASONS = [
  { label: '생리통 (출석인정)', value: '생리통', defaultStatus: '인(생리)' },
  { label: '학교장허가 교외체험학습 (출석인정)', value: '학교장허가 교외체험학습', defaultStatus: '인(체험)' },
  { label: '법정전염병 · 독감 등 (출석인정)', value: '법정전염병', defaultStatus: '인(전염병)' },
  { label: '경조사 (출석인정)', value: '경조사', defaultStatus: '인(경조사)' },
  { label: '감기/몸살 (질병)', value: '감기/몸살', defaultStatus: '병' },
  { label: '두통/복통 (질병)', value: '두통/복통', defaultStatus: '병' },
  { label: '병원 진료 (질병)', value: '병원 진료', defaultStatus: '병' },
  { label: '개인 사정 (미인정/기타)', value: '개인 사정', defaultStatus: '' }
];

// ──── HTML Escape Utility ────────────────────────────────────────────────────
const _escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/[&<>"']/g, c => _escMap[c]);
}

// ──── Subject Abbreviation -> Full Name Map ───────────────────────────────────
const SUBJECT_FULL_NAME_MAP = {
  '경수': '경제수학',
  '고전': '고전읽기',
  '공학': '공학일반',
  '교육': '교육학',
  '동사': '동아시아사',
  '세사': '세계사',
  '세지': '세계지리',
  '한지': '한국지리',
  '한사': '한국사',
  '정법': '정치와법',
  '윤사': '윤리와사상',
  '물리Ⅰ': '물리학Ⅰ',
  '물리Ⅱ': '물리학Ⅱ',
  '화학Ⅰ': '화학Ⅰ',
  '화학Ⅱ': '화학Ⅱ',
  '생명Ⅰ': '생명과학Ⅰ',
  '생명Ⅱ': '생명과학Ⅱ',
  '지구Ⅰ': '지구과학Ⅰ',
  '지구Ⅱ': '지구과학Ⅱ',
  '생과': '생활과과학',
  '융과': '융합과학',
  '생윤': '생활과윤리',
  '사문': '사회문화',
  '사탐': '사회문제탐구',
  '여지': '여행지리',
  '실경': '실용경제',
  '미감': '미술감상과비평',
  '음감': '음악감상과비평',
  '미적': '미적분',
  '확통': '확률과통계',
  '기하': '기하',
  '화작': '화법과작문',
  '언매': '언어와매체',
  '영독': '영어독해와작문',
  '영회': '영어회화',
  '진영': '진로영어',
  '인공': '인공지능기초',
  '식영': '식품과영양',
  '일회Ⅰ': '일본어회화Ⅰ',
  '일회Ⅱ': '일본어회화Ⅱ',
  '중회Ⅰ': '중국어회화Ⅰ',
  '중회Ⅱ': '중국어회화Ⅱ',
  '체전': '체육전공실기기초',
  '스생': '스포츠생활',
  '진로': '진로와직업',
  '창체': '창의적 체험활동'
};

const isOrderedSubsequence = (shortStr, fullStr) => {
  const s = String(shortStr || '').replace(/\s+/g, '');
  const f = String(fullStr || '').replace(/\s+/g, '');
  if (!s || !f || s.length > f.length) return false;
  let si = 0;
  for (let fi = 0; fi < f.length && si < s.length; fi++) {
    if (f[fi] === s[si]) si++;
  }
  return si === s.length;
};

export const RollbookModel = {
  expandSubjectFullName(rawSubj, electiveSubjects = []) {
    const clean = String(rawSubj || '').trim();
    if (!clean || clean === '-') return clean;
    const compact = clean.replace(/\s+/g, '');
    if (SUBJECT_FULL_NAME_MAP[compact]) return SUBJECT_FULL_NAME_MAP[compact];
    if (Array.isArray(electiveSubjects) && electiveSubjects.length > 0) {
      if (electiveSubjects.includes(compact)) return compact;
      const matches = electiveSubjects.filter(full => {
        const fc = String(full || '').replace(/\s+/g, '').trim();
        return fc.length > compact.length && fc.startsWith(compact[0]) && isOrderedSubsequence(compact, fc);
      });
      if (matches.length === 1) return matches[0];
    }
    return clean;
  },

  resolveHomeroomTeacherName(roomKey, homeroomTeachers = null) {
    const cleanRoom = String(roomKey || '').trim();
    if (!cleanRoom) return '담임';
    const raw = homeroomTeachers && (
      typeof homeroomTeachers.get === 'function'
        ? homeroomTeachers.get(cleanRoom)
        : homeroomTeachers[cleanRoom]
    );
    const clean = String(raw || '').trim();
    const isPlaceholder = !clean || clean === '담임교사' || clean === '미배정' || clean === '관리자' || /^\d+학년\s*\d+반\s*담임$/.test(clean);
    return isPlaceholder ? `${cleanRoom}담임` : clean;
  },

  /**
   * Parse student and timetable data from '출결사항' (or '취합') CSV
   */
  parseAttendanceData(csvRows) {
    if (!csvRows || csvRows.length < 4) return [];

    // Dynamically detect timetable column positions from header rows (Row index 1 or 2)
    const slotColMap = {}; // e.g. '월1' -> 34, '화7' -> 70, '목7' -> 109
    for (let hIdx = 0; hIdx <= 2; hIdx++) {
      const headerRow = csvRows[hIdx];
      if (!headerRow) continue;
      for (let c = 0; c < headerRow.length; c++) {
        const val = (headerRow[c] || '').trim();
        const m = val.match(/^([월화수목금])([1-7])$/);
        if (m) {
          const key = `${m[1]}${m[2]}`;
          if (slotColMap[key] === undefined) {
            slotColMap[key] = c;
          }
        }
      }
    }

    // Supabase 명단에서 만든 행이면 끝 칸에 출결특기사항(개인별) JSON ('__notes__' 머리)
    let notesCol = -1;
    for (let hIdx = 0; hIdx <= 2 && notesCol === -1; hIdx++) {
      notesCol = (csvRows[hIdx] || []).findIndex(v => String(v || '').trim() === '__notes__');
    }

    // Fallback timetable column layout if headers are missing or not matched:
    // 월1~6 (34~51), 화1~7 (52~72), 수1~6 (73~90), 목1~7 (91~111), 금1~6 (112~129)
    const fallbackDayPrefixes = [
      { day: '월', startCol: 34, maxPeriod: 6 },
      { day: '화', startCol: 52, maxPeriod: 7 },
      { day: '수', startCol: 73, maxPeriod: 6 },
      { day: '목', startCol: 91, maxPeriod: 7 },
      { day: '금', startCol: 112, maxPeriod: 6 }
    ];

    const students = [];
    // Data starts at row index 3 (0-indexed)
    for (let r = 3; r < csvRows.length; r++) {
      const row = csvRows[r];
      if (!row || row.length < 35) continue;

      const ban = (row[0] || '').trim();
      const num = (row[1] || '').trim();
      const rawName = (row[2] || '').trim();
      const gender = (row[3] || '').trim();
      const enrollmentChangeDate = this.parseCsvDateString(row[4]);

      // Col 15 is Column P ('비고')
      const pRemark = (row[15] || '').trim();
      const hasWithdrawalRemark = /자퇴|전출|유예/.test(pRemark);

      if (!ban || (!rawName && !num)) continue;
      if (!rawName && !hasWithdrawalRemark && !enrollmentChangeDate) continue;

      const isPlaceholderName = !rawName;
      const name = rawName || (pRemark ? `(${pRemark})` : '(학적변동)');

      // Weekly recurring attendance (Cols 16 to 30)
      const weeklyAtt = {
        '월': { type: (row[16] || '').trim(), time: (row[17] || '').trim(), lunch: (row[18] || '').trim() },
        '화': { type: (row[19] || '').trim(), time: (row[20] || '').trim(), lunch: (row[21] || '').trim() },
        '수': { type: (row[22] || '').trim(), time: (row[23] || '').trim(), lunch: (row[24] || '').trim() },
        '목': { type: (row[25] || '').trim(), time: (row[26] || '').trim(), lunch: (row[27] || '').trim() },
        '금': { type: (row[28] || '').trim(), time: (row[29] || '').trim(), lunch: (row[30] || '').trim() }
      };

      const studentId = (row[32] || '').trim() || `${ban}${num.padStart(2, '0')}`;
      const electiveSubjects = [];
      for (let ec = 5; ec <= 14; ec++) {
        const ev = (row[ec] || '').trim();
        if (ev && ev !== '-' && !electiveSubjects.includes(ev)) {
          electiveSubjects.push(ev);
        }
      }

      // Detect timetable column positions dynamically from header row
      // (Row index 2 contains '월1', '월2', ..., '화7', ..., '목7', etc.)
      const timetable = {};
      const days = ['월', '화', '수', '목', '금'];
      days.forEach(day => {
        const maxPeriod = AcademicConfig.periodsPerDay[day] || 6;
        for (let p = 1; p <= maxPeriod; p++) {
          const key = `${day}${p}`;
          let c = slotColMap[key];
          if (c === undefined) {
            // Fallback calculation: 월(34~51, 6개), 화(52~72, 7개), 수(73~90, 6개), 목(91~111, 7개), 금(112~129, 6개)
            const fallbackDay = fallbackDayPrefixes.find(f => f.day === day);
            if (fallbackDay && p <= fallbackDay.maxPeriod) {
              c = fallbackDay.startCol + (p - 1) * 3;
            }
          }

          if (c !== undefined && c < row.length) {
            let subj = (row[c] || '').trim();
            let teacher = (row[c + 1] || '').trim();
            let room = (row[c + 2] || '').trim();
            room = this.normalizeRoom(room, subj);
            const fullSubj = this.expandSubjectFullName(subj, electiveSubjects);
            timetable[key] = { subj, fullSubj, teacher, room };
          } else {
            timetable[key] = { subj: '', fullSubj: '', teacher: '', room: '-' };
          }
        }
      });

      let notes;
      if (notesCol !== -1) {
        try {
          const parsed = JSON.parse(row[notesCol] || '[]');
          notes = Array.isArray(parsed) ? parsed : [];
        } catch {
          notes = [];
        }
      }

      students.push({
        ban: parseInt(ban, 10),
        num: parseInt(num, 10),
        name,
        isPlaceholderName,
        gender,
        pRemark,
        enrollmentChangeDate,
        studentId,
        electiveSubjects,
        weeklyAtt,
        timetable,
        ...(notes ? { notes } : {})
      });
    }

    // Sort students by studentId by default
    students.sort((a, b) => a.studentId.localeCompare(b.studentId));
    return students;
  },

  /**
   * Room name normalization (handles data noise like missing room or subject name in room col)
   */
  normalizeRoom(room, subj) {
    if (!room || room === '-') return '-';
    // Match standard room like 3-1, 3-12
    const m = room.match(/3-\d+/);
    if (m) return m[0];
    return room;
  },

  /**
   * 학년별 행사/휴일 버킷 조회 (없으면 루트 holidaysMap 반환)
   */
  _getGradeCalendarBucket(holidaysMap, grade = null) {
    if (!holidaysMap) return null;
    const gStr = grade ? String(grade).trim() : '';
    return (gStr && holidaysMap.byGrade && holidaysMap.byGrade[gStr]) ? holidaysMap.byGrade[gStr] : holidaysMap;
  },

  /**
   * '행사및휴일' 중 실제 비등교 공휴일·휴업일 여부 판정
   * - 휴일 컬럼 분리 시트(hasExplicitHolidayCol): nonSchoolHolidays[dateStr] 존재 여부로 정확 판정
   * - 구형 2컬럼 시트 호환: fullDayEvents 키워드 기반 판정
   * - grade 지정 시 byGrade[grade] 우선 참조
   */
  isNonSchoolHoliday(holidaysMap, dateStr, grade = null) {
    if (!holidaysMap || !dateStr) return false;
    const bucket = this._getGradeCalendarBucket(holidaysMap, grade);
    if (holidaysMap.hasExplicitHolidayCol) {
      return Boolean(bucket.nonSchoolHolidays && String(bucket.nonSchoolHolidays[dateStr] || '').trim());
    }
    if (bucket.nonSchoolHolidays && String(bucket.nonSchoolHolidays[dateStr] || '').trim()) {
      return true;
    }
    const ev = bucket.fullDayEvents ? String(bucket.fullDayEvents[dateStr] || '').trim() : '';
    if (!ev) return false;
    const norm = ev.replace(/\s+/g, '');
    return AcademicConfig.nonSchoolHolidayKeywords.some(kw => norm.includes(kw));
  },

  /**
   * 창체 영역명('자율'|'동아리'|'봉사'|'진로' 등)을 1글자 약어('자'|'동'|'봉'|'진')로 변환
   */
  getChangcheShortMark(text) {
    const clean = String(text || '').replace(/\s+/g, '').trim();
    if (!clean) return '';
    if (/자율|자치/.test(clean)) return '자';
    if (/동아리/.test(clean)) return '동';
    if (/봉사/.test(clean)) return '봉';
    if (/진로/.test(clean)) return '진';
    return '';
  },

  /**
   * 특정 날짜·교시의 행사/휴일/수업없음(X)/창체 규칙 조회
   */
  getPeriodClassRule(holidaysMap, dateStr, periodOrSession, grade = null) {
    const isHoliday = this.isNonSchoolHoliday(holidaysMap, dateStr, grade);
    const bucket = this._getGradeCalendarBucket(holidaysMap, grade);
    const fdRule = (bucket?.fullDayClassRules && dateStr) ? (bucket.fullDayClassRules[dateStr] || null) : null;
    const pNum = typeof periodOrSession === 'number'
      ? periodOrSession
      : (/^[1-7]$/.test(String(periodOrSession || '').trim()) ? parseInt(periodOrSession, 10) : null);
    const pOverride = (pNum && bucket?.periodOverrides && dateStr)
      ? (bucket.periodOverrides[`${dateStr}.${pNum}교시`] || null)
      : null;

    const isCancelled = isHoliday || !!(pNum && (
      (pOverride && pOverride.type === 'cancelled') ||
      (!pOverride && fdRule && fdRule.mode === 'cancelled')
    ));

    const cancelLabel = isHoliday
      ? ((bucket?.nonSchoolHolidays?.[dateStr]) || (bucket?.fullDayEvents?.[dateStr]) || '휴일')
      : (isCancelled ? (pOverride?.eventName || pOverride?.value || fdRule?.eventName || fdRule?.value || '수업 없음') : '');

    const changcheCategory = isCancelled
      ? ''
      : ((pOverride ? pOverride.changcheCategory : fdRule?.changcheCategory) || '');

    return {
      isHoliday,
      isCancelled,
      cancelLabel,
      pNum,
      pOverride,
      fdRule,
      changcheCategory,
      changcheMark: this.getChangcheShortMark(changcheCategory)
    };
  },

  // ── 특수학급 시간표 (개인별 특기사항 kind '특수시간표': weekdays=요일, time_text=교시, sub_type=수업장소, memo=특수교과) ──
  /** 지금 출석부가 쓰는 학사일정 (app.js 가 넣어 둠) */
  activeHolidaysMap: null,

  /** 그날 그 교시에 실제로 쓰는 시간표 칸 ('월2' 등). 시험·행사·원적학급 수업·휴업이면 null (학사일정 우선) */
  getEffectiveScheduleKey(holidaysMap, dateStr, dayOfWeek, periodNum, grade = null) {
    // 조회('조')·종례('종'): 휴일이면 없음, 요일을 바꾼 날은 바뀐 요일
    if (periodNum === '조' || periodNum === '종') {
      if (!dayOfWeek) return null
      if (!holidaysMap || !dateStr) return `${dayOfWeek}${periodNum}`
      if (this.isNonSchoolHoliday(holidaysMap, dateStr, grade)) return null
      const fr = this.getPeriodClassRule(holidaysMap, dateStr, 1, grade).fdRule
      return (fr && fr.mode === 'swap_day' && fr.value) ? `${fr.value}${periodNum}` : `${dayOfWeek}${periodNum}`
    }
    const p = Number(periodNum)
    if (!p || !dayOfWeek) return null
    if (!holidaysMap || !dateStr) return `${dayOfWeek}${p}`
    const rule = this.getPeriodClassRule(holidaysMap, dateStr, p, grade)
    if (rule.isCancelled) return null
    const o = rule.pOverride
    if (o) {
      if (o.type === 'swap' && o.value) return String(o.value)
      if (o.type === 'normal') return `${dayOfWeek}${p}`
      return null   // 시험·행사·원적학급 수업
    }
    const f = rule.fdRule
    if (!f || f.mode === 'normal') return `${dayOfWeek}${p}`
    if (f.mode === 'swap_day' && f.value) return `${f.value}${p}`
    return null
  },

  /**
   * 주당 수업 시수 (고교학점제 시수 셈에도 씀)
   *  · 학생 본인의 개인별 시간표 과목으로 셈. 특수학급에서 다른 과목(바리스타·국어 등)을 들었어도
   *    그 시간은 시간표에 있는 본인 과목(예: 문학)을 들은 것으로 셈 — 특수학급은 '장소'일 뿐
   *  · 조회·종례는 수업 시수가 아님
   * @param student 출석부 학생 (timetable: { '월1': { subj } })
   * @param specialSlots [{ weekdays, time_text, sub_type, memo }] 그 학기 특수학급 시간표 (없으면 [])
   * @param perDay { 월: 6, … } (없으면 AcademicConfig.periodsPerDay)
   */
  countWeeklyCreditHours(student, specialSlots = [], perDay = null) {
    const pd = perDay || AcademicConfig.periodsPerDay || {};
    const tt = student?.timetable || {};
    const add = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    const by = new Map(); const spBy = new Map(); const spClass = new Map();
    let total = 0; let spTotal = 0; let missing = 0;
    for (const d of ['월', '화', '수', '목', '금']) {
      for (let p = 1; p <= (pd[d] || 0); p++) {
        let subj = String(tt[d + p]?.subj || '').trim();
        if (!subj || subj === '-') {
          if (d === '수' && (p === 5 || p === 6)) subj = '창의적 체험활동';
          else { subj = '(시간표 없음)'; missing++; }
        }
        add(by, subj); total++;
        const sl = (specialSlots || []).find(x => String(x.weekdays) === d && String(x.time_text) === String(p));
        if (sl && String(sl.sub_type || '').trim() !== '정규수업') {
          add(spBy, subj); spTotal++;
          add(spClass, String(sl.memo || '').trim() || '과목 없음');
        }
      }
    }
    const list = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko')).map(([subject, hours]) => ({ subject, hours }));
    return { total, bySubject: list(by), special: { total: spTotal, bySubject: list(spBy), byClass: list(spClass) }, missingTimetable: missing };
  },

  /** 그날 그 교시가 창체 시간인지 — 학사일정의 창체 지정 또는 수요일 5·6교시 */
  isChangchePeriod(student, dayOfWeek, periodNum, dateStr = null) {
    const p = Number(periodNum)
    if (!p) return false
    const hm = this.activeHolidaysMap
    const grade = this.getStudentGrade(student)
    if (hm && dateStr) {
      const rule = this.getPeriodClassRule(hm, dateStr, p, grade)
      if (rule.changcheMark) return true
    }
    const key = this.getEffectiveScheduleKey(hm, dateStr, dayOfWeek, p, grade)
    if (!key) return false
    // 창체 = 수요일 5·6교시 또는 학사일정에 창체로 지정된 교시만
    //  (다른 교시의 '진로' 등은 '진로와 직업' 같은 일반 교과로 봄)
    return /^수[56]$/.test(key)
  },

  /** 특수학생의 그날 그 교시 특수학급 수업 { place, subject, short, long } 또는 null */
  getSpecialClassSlot(student, dayOfWeek, periodNum, dateStr = null) {
    if (!student || !Array.isArray(student.notes)) return null
    const list = student.notes.filter(n => n.kind === '특수시간표')
    if (!list.length) return null
    const key = this.getEffectiveScheduleKey(this.activeHolidaysMap, dateStr, dayOfWeek, periodNum, this.getStudentGrade(student))
    if (!key) return null
    const day = key.slice(0, 1)
    const per = key.slice(1)
    const n = list.find(x => String(x.weekdays || '').trim() === day && String(x.time_text || '').trim() === per && this._noteCovers(x, dateStr))
    if (!n) return null
    const place = String(n.sub_type || '').trim()
    const subject = String(n.memo || '').trim()
    // 정규수업: 특수지만 원적학급·선택교과를 그대로 이수 → '특' 표시 없이 일반 학생처럼
    if (place === '정규수업') return { place, subject: '', short: '', long: '', regular: true, scheduleKey: key }
    const m = place.match(/^전환\s*(\d+)/)
    const short = m ? `전${m[1]}` : (place.slice(0, 2) || '특')
    const long = subject ? `${place}(${subject.slice(0, 2)})` : place
    return { place, subject, short, long, scheduleKey: key }
  },

  /**
   * 특정 날짜·교시가 공휴일/휴업일 또는 F열 X(수업 없음)인지 판정
   */
  isPeriodCancelled(holidaysMap, dateStr, periodOrSession, grade = null) {
    return this.getPeriodClassRule(holidaysMap, dateStr, periodOrSession, grade).isCancelled;
  },

  /**
   * C열 학년 문자열 파싱 ('', '전체', '전학년', '3', '1,2', '1·2', '1~3' 등)
   */
  _parseHolidayGrades(rawGrade) {
    const s = String(rawGrade || '').replace(/\s+/g, '').trim();
    if (!s || /^(전체|전학년|모두|all)$/i.test(s)) return ['1', '2', '3'];
    const grades = new Set();
    const rangeMatch = s.match(/^([1-3])(?:학년)?[~-]([1-3])(?:학년)?$/);
    if (rangeMatch) {
      const lo = Math.min(Number(rangeMatch[1]), Number(rangeMatch[2]));
      const hi = Math.max(Number(rangeMatch[1]), Number(rangeMatch[2]));
      for (let g = lo; g <= hi; g++) grades.add(String(g));
    } else {
      const matches = s.match(/[1-3]/g);
      if (matches) matches.forEach(g => grades.add(g));
    }
    return grades.size > 0 ? Array.from(grades) : ['1', '2', '3'];
  },

  /**
   * 날짜 문자열 정규화 (Google gviz Date(y,m,d) 및 YYYY.M.D / YYYY-MM-DD 지원)
   */
  _normalizeHolidayDateStr(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    // Google Visualization API date cell: Date(2026,9,20) -> month is 0-indexed!
    const gvizMatch = s.match(/^Date\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})/i);
    if (gvizMatch) {
      const y = gvizMatch[1];
      const m = String(parseInt(gvizMatch[2], 10) + 1).padStart(2, '0');
      const d = String(parseInt(gvizMatch[3], 10)).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    const dateMatch = s.match(/^(\d{4})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,2})\.?$/);
    if (dateMatch) {
      return `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`;
    }
    return '';
  },

  /**
   * B열 교시 문자열 파싱 ('', '1', '1교시', '1~4', '5-7교시', '1,2' 등)
   */
  _parseHolidayPeriods(raw) {
    const s = String(raw || '').replace(/\s+/g, '').trim();
    if (!s || s === '종일' || s === '전일') return null;

    const periods = [];
    const tokens = s.split(',').filter(Boolean);
    for (const tok of tokens) {
      const rangeMatch = tok.match(/^(\d)(?:교시)?[~-](\d)(?:교시)?$/);
      if (rangeMatch) {
        const start = parseInt(rangeMatch[1], 10);
        const end = parseInt(rangeMatch[2], 10);
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        for (let p = lo; p <= hi; p++) {
          if (p >= 1 && p <= 7 && !periods.includes(p)) periods.push(p);
        }
        continue;
      }
      const singleMatch = tok.match(/^(\d)(?:교시)?$/);
      if (singleMatch) {
        const p = parseInt(singleMatch[1], 10);
        if (p >= 1 && p <= 7 && !periods.includes(p)) periods.push(p);
      }
    }
    return periods.length > 0 ? periods : null;
  },

  /**
   * Parse '행사및휴일' sheet CSV
   * - 8컬럼(표준): A(날짜) | B(요일) | C(학년) | D(교시) | E(행사) | F(창체/변경수업) | G(휴일) | H(급식)
   * - 7컬럼(학년 없음): A(날짜) | B(요일) | C(교시) | D(행사) | E(창체/변경수업) | F(휴일) | G(급식)
   * - 6컬럼(요일·학년 없음): A(날짜) | B(교시) | C(행사) | D(창체/변경수업) | E(휴일) | F(급식)
   * - 구형 2컬럼 호환: A(날짜 또는 날짜.N교시) | B(행사/휴일 또는 금1/자율)
   */
  parseHolidaysData(csvRows, targetGrade = '3') {
    const activeGrade = ['1', '2', '3'].includes(String(targetGrade || '')) ? String(targetGrade) : '3';
    const createEmptyBucket = () => ({
      fullDayEvents: {},      // 'YYYY-MM-DD' -> 표시용 명칭(휴일 또는 종일 행사명)
      schoolEvents: {},       // 'YYYY-MM-DD' -> 종일 행사명 (등교일)
      nonSchoolHolidays: {},  // 'YYYY-MM-DD' -> 휴일명 (비등교 휴업일·공휴일)
      fullDayClassRules: {},  // 'YYYY-MM-DD' -> { mode: 'normal'|'cancelled'|'swap_day'|'activity', value, eventName, changcheCategory }
      lunchOverrides: {},     // 'YYYY-MM-DD' -> boolean (급식 O/X 명시 시)
      periodOverrides: {}     // 'YYYY-MM-DD.N교시' -> { type: 'cancelled'|'swap'|'activity'|'normal', value, eventName, changcheCategory }
    });

    const byGrade = {
      '1': createEmptyBucket(),
      '2': createEmptyBucket(),
      '3': createEmptyBucket()
    };

    if (!csvRows || csvRows.length < 2) {
      return {
        ...createEmptyBucket(),
        targetGrade: activeGrade,
        byGrade,
        hasExplicitHolidayCol: false
      };
    }

    const headerCells = (csvRows[0] || []).map(h => String(h || '').replace(/\s+/g, '').trim());
    const hasDayOfWeekHeader = !!(headerCells[1] && headerCells[1].includes('요일'));
    const hasGradeHeader = headerCells.some((h, idx) => idx >= 1 && idx <= 3 && (h === '학년' || h.includes('대상학년') || h.includes('학년')));
    const hasHeaderPeriodCol = headerCells.some((h, idx) => idx >= 1 && idx <= 3 && (h === '교시' || h.startsWith('교시') || h.includes('대상교시')));
    const hasPlacementHeader = headerCells.some((h, idx) => idx >= 3 && (h.includes('원적') || h.includes('선택') || h.includes('구분') || h.includes('수업방식') || h.includes('운영방식') || h.includes('학급구분')));
    const hasMultiColHeader = hasDayOfWeekHeader
      || hasGradeHeader
      || hasHeaderPeriodCol
      || hasPlacementHeader
      || headerCells.some((h, idx) => idx >= 2 && (h.includes('교시') || h.includes('행사') || h.includes('창체') || h.includes('수업') || h.includes('휴일') || h.includes('급식')));

    let hasMultiColData = false;
    let hasDayOfWeekData = false;
    let hasGradeData = false;
    let hasPlacementData = false;
    for (let r = 1; r < csvRows.length; r++) {
      const row = csvRows[r] || [];
      if (row.slice(2).some(cell => String(cell || '').trim() !== '')) {
        hasMultiColData = true;
      }
      if (row.slice(7).some(cell => String(cell || '').trim() !== '')) {
        hasGradeData = true;
      }
      if (row.slice(8).some(cell => String(cell || '').trim() !== '')) {
        hasPlacementData = true;
      }
      const colB = String(row[1] || '').trim();
      if (colB && /^[일월화수목금토](?:요일)?$/.test(colB) && this._normalizeHolidayDateStr(row[0])) {
        hasDayOfWeekData = true;
        hasMultiColData = true;
      }
      if (colB && (/^(\d)(?:교시)?(?:[~-](\d)(?:교시)?)?$/.test(colB) || colB === '종일' || colB === '전일')) {
        if (this._normalizeHolidayDateStr(row[0])) {
          hasMultiColData = true;
        }
      }
      const colC = String(row[2] || '').replace(/\s+/g, '').trim();
      if (colC && (/^(?:전학년|전체|[1-3](?:[,·/][1-3])+|[1-3]학년|[1-3][~-][1-3])$/.test(colC)) && this._normalizeHolidayDateStr(row[0])) {
        hasGradeData = true;
      }
      if (row.some((cell, idx) => idx >= 4 && /^(?:원적|원적학급|담임|담임반|선택|선택학급|선택과목)$/.test(String(cell || '').replace(/\s+/g, '').trim()))) {
        hasPlacementData = true;
      }
    }

    const isMultiCol = hasMultiColHeader || hasMultiColData;
    const isCancelledMark = (v) => /^(없음|수업없음|휴강|단축|X|×|✕|✖|Ｘ)$/i.test(String(v || '').replace(/\s+/g, '').trim());

    if (!isMultiCol) {
      // 구형 2컬럼 포맷 호환 처리
      const flatBucket = createEmptyBucket();
      for (let r = 1; r < csvRows.length; r++) {
        const row = csvRows[r];
        if (!row || row.length < 1) continue;

        const a = String(row[0] || '').trim();
        const b = String(row[1] || '').trim();
        if (!a) continue;

        const periodMatch = a.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})\.(\d)교시$/);
        if (periodMatch) {
          const dateKey = `${periodMatch[1]}-${periodMatch[2].padStart(2, '0')}-${periodMatch[3].padStart(2, '0')}`;
          const periodNum = parseInt(periodMatch[4], 10);
          const key = `${dateKey}.${periodNum}교시`;

          if (!b || isCancelledMark(b)) {
            flatBucket.periodOverrides[key] = { type: 'cancelled', value: '수업 없음', eventName: '' };
          } else if (/^[월화수목금][1-7]$/.test(b)) {
            flatBucket.periodOverrides[key] = { type: 'swap', value: b, eventName: '' };
          } else {
            flatBucket.periodOverrides[key] = { type: 'activity', value: b, eventName: b };
          }
          continue;
        }

        const dateKey = this._normalizeHolidayDateStr(a);
        if (dateKey && b) {
          flatBucket.fullDayEvents[dateKey] = b;
          const norm = b.replace(/\s+/g, '');
          if (AcademicConfig.nonSchoolHolidayKeywords.some(kw => norm.includes(kw))) {
            flatBucket.nonSchoolHolidays[dateKey] = b;
          } else {
            flatBucket.schoolEvents[dateKey] = b;
          }
        }
      }

      ['1', '2', '3'].forEach(g => {
        byGrade[g] = {
          fullDayEvents: { ...flatBucket.fullDayEvents },
          schoolEvents: { ...flatBucket.schoolEvents },
          nonSchoolHolidays: { ...flatBucket.nonSchoolHolidays },
          fullDayClassRules: { ...flatBucket.fullDayClassRules },
          lunchOverrides: { ...flatBucket.lunchOverrides },
          periodOverrides: { ...flatBucket.periodOverrides }
        };
      });

      return {
        ...flatBucket,
        targetGrade: activeGrade,
        byGrade,
        hasExplicitHolidayCol: false
      };
    }

    // 신형 다중컬럼 인덱스 매핑
    // - 9컬럼(요일+학년+원적/선택): A(날짜=0), B(요일=1), C(학년=2), D(교시=3), E(행사=4), F(창체/변경수업=5), G(원적/선택=6), H(휴일=7), I(급식=8)
    // - 8컬럼(요일+학년):           A(날짜=0), B(요일=1), C(학년=2), D(교시=3), E(행사=4), F(창체/변경수업=5), G(휴일=6), H(급식=7)
    // - 7컬럼(요일만):              A(날짜=0), B(요일=1), C(교시=2), D(행사=3), E(창체/변경수업=4), F(휴일=5), G(급식=6)
    // - 6컬럼(요일·학년X):          A(날짜=0), B(교시=1), C(행사=2), D(창체/변경수업=3), E(휴일=4), F(급식=5)
    const dowOffset = (hasDayOfWeekHeader || hasDayOfWeekData) ? 1 : 0;
    const hasGradeCol = hasGradeHeader || hasGradeData;
    const gradeOffset = hasGradeCol ? 1 : 0;
    const baseOffset = dowOffset + gradeOffset;
    const hasPlacementCol = hasPlacementHeader || hasPlacementData;
    const placementOffset = hasPlacementCol ? 1 : 0;

    let dateIdx = 0;
    let gradeIdx = hasGradeCol ? (1 + dowOffset) : -1;
    let periodIdx = 1 + baseOffset;
    let eventIdx = 2 + baseOffset;
    let classOverrideIdx = 3 + baseOffset;
    let classTypeIdx = hasPlacementCol ? (4 + baseOffset) : -1;
    let holidayIdx = 4 + baseOffset + placementOffset;
    let lunchIdx = 5 + baseOffset + placementOffset;

    if (hasMultiColHeader) {
      const findCol = (pred, fallback) => {
        const idx = headerCells.findIndex(pred);
        return idx !== -1 ? idx : fallback;
      };
      dateIdx = findCol(h => h.includes('날짜') || h.includes('일자'), 0);
      if (hasGradeHeader) {
        gradeIdx = findCol(h => h === '학년' || h.includes('대상학년') || h.includes('학년'), 1 + dowOffset);
      }
      periodIdx = findCol(h => h === '교시' || h.startsWith('교시') || h.includes('대상교시'), 1 + baseOffset);
      eventIdx = findCol(h => h === '행사' || h === '행사명' || (h.includes('행사') && !h.includes('수업') && !h.includes('교시')), 2 + baseOffset);
      classOverrideIdx = findCol(h => h.includes('창체') || h.includes('수업') || h.includes('운영교시'), 3 + baseOffset);
      if (hasPlacementHeader) {
        classTypeIdx = findCol(h => h.includes('원적') || h.includes('선택') || h.includes('구분') || h.includes('수업방식') || h.includes('운영방식') || h.includes('학급구분'), 4 + baseOffset);
      }
      holidayIdx = findCol(h => h.includes('휴일') || h.includes('휴업'), 4 + baseOffset + placementOffset);
      lunchIdx = findCol(h => h.includes('급식'), 5 + baseOffset + placementOffset);
    }

    const normalizeChangche = (val) => {
      const clean = String(val || '').replace(/\s+/g, '').trim();
      if (!clean) return '';
      if (/^(?:창체)?\(?(?:자율|자율활동|자치|자치활동|자율·자치)\)?$/.test(clean)) return '자율';
      if (/^(?:창체)?\(?(?:동아리|동아리활동)\)?$/.test(clean)) return '동아리';
      if (/^(?:창체)?\(?(?:봉사|봉사활동)\)?$/.test(clean)) return '봉사';
      if (/^(?:창체)?\(?(?:진로|진로활동)\)?$/.test(clean)) return '진로';
      return '';
    };

    const isHomeroomPlacement = (val) => /^(?:원적|원적학급|담임|담임반)$/.test(String(val || '').replace(/\s+/g, '').trim());
    const isMovingPlacement = (val) => /^(?:선택|선택학급|선택과목|이동)$/.test(String(val || '').replace(/\s+/g, '').trim());
    const isExamMark = (val) => /^(?:시험|정기시험|지필|지필평가|지필고사|중간고사|기말고사|모의고사|학력평가|평가)$/.test(String(val || '').replace(/\s+/g, '').trim());

    const applyPeriodOverride = (bucket, dateKey, pNum, eventVal, classVal, placementVal = '') => {
      const key = `${dateKey}.${pNum}교시`;
      const dClean = String(classVal || '').replace(/\s+/g, '').trim();
      const evClean = String(eventVal || '').trim();
      const fChangche = normalizeChangche(dClean);
      const changcheCategory = fChangche || normalizeChangche(evClean);
      const isExam = isExamMark(dClean);
      const isDefaultHomeroomChangche = !!(fChangche && !isMovingPlacement(placementVal));

      if (isCancelledMark(dClean)) {
        bucket.periodOverrides[key] = { type: 'cancelled', value: evClean || '수업 없음', eventName: evClean, changcheCategory: '', isExam: false };
      } else if (isHomeroomPlacement(placementVal) || isDefaultHomeroomChangche) {
        const isSwapSlot = /^[월화수목금][1-7]$/.test(dClean);
        bucket.periodOverrides[key] = {
          type: 'homeroom',
          value: isSwapSlot ? dClean : (isExam ? dClean : (changcheCategory || dClean || evClean || '원적학급 수업')),
          eventName: evClean,
          changcheCategory,
          isExam,
          scheduleKey: isSwapSlot ? dClean : '',
          isSwap: isSwapSlot
        };
      } else if (isExam) {
        bucket.periodOverrides[key] = {
          type: 'exam',
          value: dClean || '시험',
          eventName: evClean,
          changcheCategory: '',
          isExam: true
        };
      } else if (/^[월화수목금][1-7]$/.test(dClean)) {
        bucket.periodOverrides[key] = { type: 'swap', value: dClean, eventName: evClean, changcheCategory: '' };
      } else if (dClean === '정상' || dClean === '정상수업' || dClean === '이동수업' || dClean === '수업') {
        bucket.periodOverrides[key] = { type: 'normal', value: '정상수업', eventName: evClean, changcheCategory: '' };
      } else if (dClean) {
        bucket.periodOverrides[key] = {
          type: 'activity',
          value: changcheCategory || dClean,
          eventName: evClean || dClean,
          changcheCategory
        };
      } else if (evClean) {
        bucket.periodOverrides[key] = {
          type: 'activity',
          value: changcheCategory || evClean,
          eventName: evClean,
          changcheCategory
        };
      } else if (isMovingPlacement(placementVal)) {
        bucket.periodOverrides[key] = { type: 'normal', value: '정상수업', eventName: '', changcheCategory: '' };
      } else {
        bucket.periodOverrides[key] = { type: 'cancelled', value: '수업 없음', eventName: '', changcheCategory: '' };
      }
    };

    for (let r = 1; r < csvRows.length; r++) {
      const row = csvRows[r];
      if (!row || row.length < 1) continue;

      const rawA = String(row[dateIdx] || '').trim();
      if (!rawA) continue;

      const rawGrade = gradeIdx >= 0 ? String(row[gradeIdx] || '').trim() : '';
      const targetGrades = this._parseHolidayGrades(rawGrade);

      // 혹시 신형 시트에 구형 'YYYY.MM.DD.N교시'가 섞여 있을 경우도 안전하게 처리
      const periodDateMatch = rawA.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})\.(\d)교시$/);
      if (periodDateMatch) {
        const dk = `${periodDateMatch[1]}-${periodDateMatch[2].padStart(2, '0')}-${periodDateMatch[3].padStart(2, '0')}`;
        const pNum = parseInt(periodDateMatch[4], 10);
        const legPlacement = classTypeIdx >= 0 ? row[classTypeIdx] : '';
        targetGrades.forEach(g => applyPeriodOverride(byGrade[g], dk, pNum, row[eventIdx], row[classOverrideIdx], legPlacement));
        continue;
      }

      const dateKey = this._normalizeHolidayDateStr(rawA);
      if (!dateKey) continue;

      const bPeriod = String(row[periodIdx] || '').trim();
      const cEvent = String(row[eventIdx] || '').trim();
      const dClass = String(row[classOverrideIdx] || '').trim();
      const gPlacement = classTypeIdx >= 0 ? String(row[classTypeIdx] || '').trim() : '';
      const eHoliday = String(row[holidayIdx] || '').trim();
      const fLunch = String(row[lunchIdx] || '').replace(/\s+/g, '').trim();

      const periodsList = this._parseHolidayPeriods(bPeriod);

      targetGrades.forEach(g => {
        const bucket = byGrade[g];
        if (!bucket) return;

        // 급식 여부 명시 (동일 날짜 여러 교시 행 중 하나라도 X면 그날 급식 미운영 1회로 처리)
        if (fLunch) {
          if (/^(X|×|✕|✖|Ｘ|N|NO|0|미운영|없음|급식없음)$/i.test(fLunch)) {
            bucket.lunchOverrides[dateKey] = false;
          } else if (/^(O|○|Y|YES|1|운영|급식)$/i.test(fLunch) && bucket.lunchOverrides[dateKey] !== false) {
            bucket.lunchOverrides[dateKey] = true;
          }
        }

        // 휴일(비등교 공휴일·휴업일)
        if (eHoliday) {
          bucket.nonSchoolHolidays[dateKey] = eHoliday;
          bucket.fullDayEvents[dateKey] = eHoliday;
        }

        if (periodsList && periodsList.length > 0) {
          // 교시 지정 행: 해당 교시들만 periodOverrides 등록
          for (const pNum of periodsList) {
            applyPeriodOverride(bucket, dateKey, pNum, cEvent, dClass, gPlacement);
          }
        } else {
          // 교시 비어있음 -> 종일 행사 또는 종일 규칙
          if (cEvent) {
            bucket.schoolEvents[dateKey] = cEvent;
            if (!bucket.fullDayEvents[dateKey]) {
              bucket.fullDayEvents[dateKey] = cEvent;
            }
          }

          const dClean = dClass.replace(/\s+/g, '');
          const fullDayFChangche = normalizeChangche(dClean);
          const fullDayChangche = fullDayFChangche || normalizeChangche(cEvent);
          const isFullDayExam = isExamMark(dClean);
          const isDefaultFullDayHomeroomChangche = !!(fullDayFChangche && !isMovingPlacement(gPlacement));
          if (isCancelledMark(dClean)) {
            bucket.fullDayClassRules[dateKey] = { mode: 'cancelled', value: cEvent || '수업 없음', eventName: cEvent, changcheCategory: '', isExam: false };
          } else if (isHomeroomPlacement(gPlacement) || isDefaultFullDayHomeroomChangche) {
            const swapDayMatch = dClean.match(/^([월화수목금])(?:요일)?$/);
            bucket.fullDayClassRules[dateKey] = {
              mode: 'homeroom',
              value: swapDayMatch ? `${swapDayMatch[1]}요일 시간표` : (isFullDayExam ? dClean : (fullDayChangche || dClass || cEvent || '원적학급 수업')),
              eventName: cEvent,
              changcheCategory: fullDayChangche,
              isExam: isFullDayExam,
              swapDay: swapDayMatch ? swapDayMatch[1] : '',
              isSwap: !!swapDayMatch
            };
          } else if (isFullDayExam) {
            bucket.fullDayClassRules[dateKey] = { mode: 'exam', value: dClean || '시험', eventName: cEvent, changcheCategory: '', isExam: true };
          } else if (dClean === '정상' || dClean === '정상수업' || dClean === '전교시' || dClean === 'O' || dClean === 'o') {
            bucket.fullDayClassRules[dateKey] = { mode: 'normal', value: dClass, eventName: cEvent, changcheCategory: '' };
          } else if (/^([월화수목금])(?:요일)?$/.test(dClean)) {
            bucket.fullDayClassRules[dateKey] = { mode: 'swap_day', value: dClean[0], eventName: cEvent, changcheCategory: '' };
          } else if (/^[월화수목금][1-7]$/.test(dClean)) {
            bucket.fullDayClassRules[dateKey] = { mode: 'activity', value: dClean, eventName: cEvent, changcheCategory: '' };
          } else if (fullDayChangche && dClean) {
            bucket.fullDayClassRules[dateKey] = { mode: 'activity', value: fullDayChangche, eventName: cEvent || dClass, changcheCategory: fullDayChangche };
          } else if (dClean) {
            bucket.fullDayClassRules[dateKey] = { mode: 'cancelled', value: dClass, eventName: cEvent || dClass, changcheCategory: fullDayChangche };
          } else if (cEvent) {
            // 종일 행사 + F(창체/변경수업) 빈칸 + G(원적/선택) 빈칸 또는 '선택' -> 행사는 표시하되 정상수업 배치!
            bucket.fullDayClassRules[dateKey] = { mode: 'normal', value: '정상수업', eventName: cEvent, changcheCategory: '' };
          }
        }
      });
    }

    return {
      ...byGrade[activeGrade],
      targetGrade: activeGrade,
      byGrade,
      hasExplicitHolidayCol: true
    };
  },

  /**
   * Parse '출결기록' sheet CSV into an override Map
   * Returns: Map<"YYYY-MM-DD_교시_학번", { key, date, period, ban, num, name, room, status, updatedAt }>
   */
  parseAttendanceRecords(csvRows) {
    const overridesMap = new Map();
    if (!csvRows || csvRows.length === 0) return overridesMap;

    // Check if row 0 is header or actual data
    const firstVal = (csvRows[0] && csvRows[0][0]) ? String(csvRows[0][0]).trim() : '';
    const isHeader = !firstVal.match(/^\d{4}-\d{2}-\d{2}/);
    const startIdx = isHeader ? 1 : 0;

    // Header-based column resolution (10칸·11칸(I=사유) 모두 읽음)
    let reasonIdx = -1;
    let updatedAtIdx = 8;
    let docSubIdx = 9;
    if (isHeader && Array.isArray(csvRows[0])) {
      const hdr = csvRows[0].map(h => String(h || '').replace(/\s+/g, '').trim());
      const foundReason = hdr.findIndex(h => h === '사유' || h.includes('사유'));
      const foundUpdated = hdr.findIndex(h => h === '수정일시' || h.includes('수정'));
      const foundDoc = hdr.findIndex(h => h.includes('서류'));
      if (foundReason !== -1) reasonIdx = foundReason;
      if (foundUpdated !== -1) updatedAtIdx = foundUpdated;
      if (foundDoc !== -1) docSubIdx = foundDoc;
    }

    for (let r = startIdx; r < csvRows.length; r++) {
      const row = csvRows[r];
      if (!row || row.length < 3) continue;

      const key = (row[0] || '').trim();
      const date = (row[1] || '').trim();
      const period = (row[2] || '').trim();
      const ban = (row[3] || '').trim();
      const num = (row[4] || '').trim();
      const name = (row[5] || '').trim();
      const room = (row[6] || '').trim();
      const status = (row[7] || '').trim();
      const reason = reasonIdx !== -1 ? String(row[reasonIdx] || '').trim() : '';
      const updatedAt = String(row[updatedAtIdx] || '').trim();
      const docSubRaw = String(row[docSubIdx] || '').trim();
      const docSubmitted = docSubRaw === '1' || docSubRaw.toLowerCase() === 'true' || docSubRaw === '제출' || docSubRaw.toUpperCase() === 'Y';

      // If key is present, or construct key: date_period_studentId
      const finalKey = key || `${date}_${period}_${ban}${num.padStart(2, '0')}`;
      if (finalKey && (status || reason)) {
        overridesMap.set(finalKey, {
          key: finalKey,
          date,
          period: parseInt(period, 10) || period,
          ban,
          num,
          name,
          room,
          status,
          reason,
          updatedAt,
          docSubmitted
        });
      }
    }

    return overridesMap;
  },

  /**
   * Parse Supabase rollbook_records rows into an override Map
   */
  parseSupabaseRecords(rows, targetMap = null) {
    const overridesMap = targetMap instanceof Map ? targetMap : new Map();
    if (!Array.isArray(rows) || rows.length === 0) return overridesMap;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;

      const date = String(row.record_date || '').trim();
      const periodRaw = String(row.period || '').trim();
      const ban = String(row.ban || '').trim();
      const num = String(row.num || '').trim();
      const studentId = String(row.student_id || '').trim();
      const key = String(row.record_key || '').trim() || `${date}_${periodRaw}_${studentId || (ban + num.padStart(2, '0'))}`;
      const status = String(row.status || '').trim();
      const reason = String(row.reason || '').trim();
      const docSubmitted = Boolean(row.doc_submitted);

      if (key && (status || reason || docSubmitted)) {
        overridesMap.set(key, {
          key,
          date,
          period: parseInt(periodRaw, 10) || periodRaw,
          studentId,
          ban,
          num,
          name: String(row.name || '').trim(),
          room: String(row.room || '').trim(),
          status,
          reason,
          updatedAt: row.updated_at ? String(row.updated_at) : '',
          docSubmitted
        });
      }
    }

    return overridesMap;
  },

  /**
   * 특정 학생·일자의 일일 사유 조회 (조례~종례 overridesMap 우선, 없으면 승인된 결석계 대장 사유)
   * - statusFilterFn 제공 시 해당 상태에 속한 교시의 사유만 우선 추출
   */
  getDailyReason(studentId, dateStr, overridesMap, registryMap = null, statusFilterFn = null) {
    if (!studentId || !dateStr) return '';
    const periods = ['조', 1, 2, 3, 4, 5, 6, 7, '종'];
    if (overridesMap) {
      if (typeof statusFilterFn === 'function') {
        for (const p of periods) {
          const rec = overridesMap.get(`${dateStr}_${p}_${studentId}`);
          if (rec && statusFilterFn(rec.status) && rec.reason && String(rec.reason).trim()) {
            return String(rec.reason).trim();
          }
        }
      } else {
        for (const p of periods) {
          const rec = overridesMap.get(`${dateStr}_${p}_${studentId}`);
          if (rec && rec.reason && String(rec.reason).trim()) {
            return String(rec.reason).trim();
          }
        }
      }
    }
    if (registryMap) {
      if (registryMap instanceof Map) {
        for (const p of periods) {
          const regRec = registryMap.get(`${dateStr}_${p}_${studentId}`);
          if (regRec && (!statusFilterFn || statusFilterFn(regRec.rawStatus)) && regRec.record?.reason && String(regRec.record.reason).trim()) {
            return String(regRec.record.reason).trim();
          }
        }
      }
      const regKey = `${dateStr}_${studentId}`;
      const reg = registryMap.get ? registryMap.get(regKey) : registryMap[regKey];
      if (reg && reg.reason && String(reg.reason).trim()) {
        return String(reg.reason).trim();
      }
    }
    return '';
  },

  /**
   * CSV/XLSX 일자 문자열("2026.03.10.(화)", "2026-03-10", Date 객체, 엑셀 직렬번호)을 YYYY-MM-DD로 정규화
   */
  parseCsvDateString(rawDate) {
    if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
      // SheetJS cellDates:true는 UTC 자정 또는 로컬 오프셋으로 파싱될 수 있으므로 가장 가까운 날짜 보정
      const shifted = new Date(rawDate.getTime() + 12 * 3600000);
      return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
    }
    const s = String(rawDate ?? '').trim();
    const numSerial = typeof rawDate === 'number' ? rawDate : (/^\d{5}$/.test(s) ? Number(s) : NaN);
    if (!isNaN(numSerial) && numSerial > 20000 && numSerial < 90000) {
      const utcMs = Math.round((numSerial - 25569) * 86400000);
      const d = new Date(utcMs);
      if (!isNaN(d.getTime())) {
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      }
    }
    const m = s.match(/(\d{4})[-./\s]+(\d{1,2})[-./\s]+(\d{1,2})/);
    if (m) {
      return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    }
    const shortYearDot = s.match(/^(\d{2})[-./](\d{1,2})[-./](\d{1,2})/);
    if (shortYearDot) {
      return `20${shortYearDot[1]}-${shortYearDot[2].padStart(2, '0')}-${shortYearDot[3].padStart(2, '0')}`;
    }
    const usSlash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (usSlash) {
      const yr = usSlash[3].length === 2 ? `20${usSlash[3]}` : usSlash[3];
      return `${yr}-${usSlash[1].padStart(2, '0')}-${usSlash[2].padStart(2, '0')}`;
    }
    return '';
  },

  /**
   * CSV/XLSX 결시교시 문자열("조회,1교시,2교시,...,종례", "조회~2교시", "1~3교시", 공백 구분 등)을 교시 배열로 변환
   */
  parseCsvPeriods(rawPeriods) {
    const raw = String(rawPeriods || '').trim();
    if (!raw || raw === '-') return [];

    const orderedSlots = ['조', 1, 2, 3, 4, 5, 6, 7, '종'];
    const parseSingleSlot = (token) => {
      const t = String(token || '').replace(/\s+/g, '').trim();
      if (!t) return null;
      if (t.includes('조회') || t === '조') return '조';
      if (t.includes('종례') || t === '종') return '종';
      const m = t.match(/(\d+)/);
      if (m) {
        const p = parseInt(m[1], 10);
        if (p >= 1 && p <= 7) return p;
      }
      return null;
    };

    const tokens = raw.split(/[,/\n·•|]+|\s+/).map(t => t.trim()).filter(Boolean);
    const result = [];
    const addSlot = (slot) => {
      if (slot !== null && !result.includes(slot)) result.push(slot);
    };

    for (const token of tokens) {
      if (/[~～\-]/.test(token)) {
        const parts = token.split(/[~～\-]+/).map(p => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
          const startSlot = parseSingleSlot(parts[0]);
          const endSlot = parseSingleSlot(parts[parts.length - 1]);
          const sIdx = orderedSlots.indexOf(startSlot);
          const eIdx = orderedSlots.indexOf(endSlot);
          if (sIdx !== -1 && eIdx !== -1) {
            const lo = Math.min(sIdx, eIdx);
            const hi = Math.max(sIdx, eIdx);
            for (let k = lo; k <= hi; k++) addSlot(orderedSlots[k]);
            continue;
          }
        }
      }

      if (token.includes('조회') || token === '조') addSlot('조');
      const numMatches = token.match(/\d+/g);
      if (numMatches) {
        for (const numStr of numMatches) {
          const p = parseInt(numStr, 10);
          if (p >= 1 && p <= 7) addSlot(p);
        }
      }
      if (token.includes('종례') || token === '종') addSlot('종');
    }
    return result;
  },

  /**
   * 출석인정이 아닌 미인정 입시 준비·자격증 사유 판별 (키워드 내 띄어쓰기 무시)
   * - 자격증 시험, 자격증, 대입준비, 입시준비, 실기준비, 면접준비 등 준비 행위는 '미'
   * - 자격고사 응시는 교사가 '출석인정'으로 분류한 경우 '인(공결)', 출석인정이 아닌 경우 '미'
   */
  isUnapprovedPrepReason(reasonText, isApprovedCat = false) {
    const r = String(reasonText || '').replace(/\s+/g, '').trim();
    if (!r) return false;
    if (/자격증시험|자격증|(?:대입|입시|실기|면접|논술|자격증|전형|시험).*?(?:준비|대비)/.test(r)) {
      return true;
    }
    if (!isApprovedCat && /자격고사(?:응시)?/.test(r)) {
      return true;
    }
    return false;
  },

  /**
   * 특수교육대상 또는 순회학생 여부 판별 (P열 비고 기준)
   */
  /** 징계·학교폭력 조치에 따른 출석정지 사유인가 (가정학습 명목이어도 미인정) — 피해학생 보호 등은 제외 */
  isDisciplinarySuspensionReason(reasonText) {
    const r = String(reasonText || '').replace(/\s+/g, '').trim();
    if (!r) return false;
    if (/피해학생|보호조치/.test(r)) return false;
    return /출석정지|징계|선도위원회|선도처분|교권보호위원회|가해학생|학폭조치|학교폭력조치|분리조치/.test(r);
  },

  isSpecialOrItinerantStudent(student) {
    if (Array.isArray(student?.notes)) return student.notes.some(n => n.kind === '특수' || n.kind === '순회');
    const pRemark = String(student?.pRemark || '');
    return /특수|순회/.test(pRemark);
  },

  /**
   * 출석인정 사유(CSV 사유/결석계 사유·세부유형)를 표준 상태코드로 분류 (띄어쓰기 무시)
   * 1) 인정(공결 - 대학입시): 대입 면접 등 대학입시 공식 일정
   * 2) 직업위탁·현장실습: 특수·순회학생은 '인(공결)', 일반학생은 대체적으로 '인(체험)'
   * 3) 인정(공결 - 기타 유사사례): 취업, 자격고사 응시, 사회봉사, 특별교육, 공결, 대회, 병원 등
   * 4) 인정(체험): 학교장허가, 교외체험학습, 현장체험학습, 교외체험, 체험학습, 대학 탐방 등
   * 5) 미인정: 자격증 시험, 자격증, 대입/입시/실기/면접 준비 등
   */
  classifyApprovedReason(reasonText, subTypeText = '', fallbackStatus = '인(공결)', student = null) {
    const combined = `${String(reasonText || '')} ${String(subTypeText || '')}`.replace(/\s+/g, '').trim();
    if (!combined || combined === '-') return fallbackStatus;

    // 5) 입시 준비·자격증 등 출석인정 불가 사유는 미인정('미') 처리
    if (this.isUnapprovedPrepReason(combined, true)) return '미';
    // 징계·학교폭력 조치에 따른 출석정지(가정학습 명목 포함)는 미인정
    if (this.isDisciplinarySuspensionReason(combined)) return '미';
    // 학업중단숙려제 참여 → 인(공결)
    if (/숙려/.test(combined)) return '인(공결)';

    if (/생리|월경/.test(combined)) return '인(생리)';
    if (/전염|감염|법정|독감|코로나|인플루엔자|수두|결핵|홍역|유행성/.test(combined)) return '인(전염병)';
    if (/경조|장례|조부|조모|외조|부친|모친|조부모|결혼|상\(/.test(combined)) return '인(경조사)';

    // 1) 대학입시 공식 일정(예: '대입 면접', '수시 논술' 등) -> '인(공결)'
    const hasAdmTrack = /(?:대입|대학|수시|정시|입시)/.test(combined);
    const hasAdmExam = /(?:실기고사|논술고사|면접고사|대학별고사|입학전형|적성고사|구술면접|실기|논술|면접|시험|전형)/.test(combined);
    const hasParticipate = /(?:응시|참여|참석|참가)/.test(combined);
    const hasSpecificUniv = /(?:[가-힣]{1,12}(?:대학교|여자대학교|교육대학교|과학기술원|여대|교대|과기대|폴리텍)|[가-힣]{2,10}대(?=(?:실기|논술|면접|입학|적성|구술|전형|시험|수시|정시|$|[^가-힣]))|KAIST|POSTECH|UNIST|DGIST|GIST|KENTECH|한예종|육사|해사|공사|국간사)/i.test(combined);
    const hasUnivExamKeyword = /(?:실기고사|논술고사|면접고사|입학전형|적성고사|구술|실기|논술|면접|전형|시험)/.test(combined);

    if (
      (hasAdmTrack && hasAdmExam && hasParticipate) ||
      (hasSpecificUniv && hasUnivExamKeyword) ||
      (/(?:대입|수시|정시|입시)/.test(combined) && /(?:실기고사|논술고사|면접고사|대학별고사|입학전형|적성고사|구술|실기|논술|면접|전형)/.test(combined)) ||
      /(?:실기고사|논술고사|면접고사|대학별고사|입학전형)/.test(combined) ||
      /대학(?:실기|논술|면접)/.test(combined)
    ) {
      return '인(공결)';
    }

    // 2) 직업위탁·현장실습: 특수·순회학생은 '인(공결)', 일반학생은 '인(체험)'
    const isVocationalOrField = /현장실습실시|현장실습참여|현장실습참가|산업체채용형현장실습|현장실습|직업위탁교육|직업위탁|고교위탁|위탁교육|직업교육|직업훈련|직업(?!체험)|일자리실습|일자리/.test(combined);
    if (isVocationalOrField) {
      return this.isSpecialOrItinerantStudent(student) ? '인(공결)' : '인(체험)';
    }

    // 3) 그 외 인정(공결) 유사 사례 -> '인(공결)'
    if (/특수교육대상자|특수교육|취업희망기관면접참석|취업기관면접|취업교육|취업|자격고사응시|자격고사|사회봉사|특별교육|공결|대회|훈련|헌혈|예비군|병무|징병|병역|진료|병원|수련|선거|투표/.test(combined)) {
      return '인(공결)';
    }

    // 4) 인정(체험) 키워드 및 단순 대학 탐방·체험 -> '인(체험)'
    if (/학교장허가|교외체험학습|현장체험학습|교외체험|체험학습|현장학습|교외학습|체험활동|가정학습|교외|체험|가족|대학탐방|캠퍼스투어|탐방|견학|투어|답사|여행|친척방문|고향방문/.test(combined)) {
      return '인(체험)';
    }

    if (/대입|수시|정시/.test(combined)) {
      return '인(공결)';
    }

    return fallbackStatus;
  },

  /**
   * 출결구분·사유 미입력 임시 상태 여부 판정 ('미(미입력)', '미입력')
   * - 교시 칸에는 '미'로 표시하되, 각종 출결 통계(일별·월별·NEIS·미인정·현황판)에서는 제외
   */
  isPendingMissingAttendanceStatus(rawStatus) {
    const s = String(rawStatus || '').replace(/\s+/g, '').trim();
    return s === '미(미입력)' || s === '미입력';
  },

  /**
   * 출결구분 문자열이 '출석인정'인지 판별 ('미인정'·'무단'은 제외)
   */
  isApprovedCsvCategory(catText) {
    const cat = String(catText || '').replace(/\s+/g, '').trim();
    return cat.includes('인정') && !cat.includes('미인정') && !cat.includes('무단');
  },

  /**
   * NEIS 출결구분 문자열에서 일일 근태 종류('결석'·'지각'·'조퇴'·'결과') 추출
   */
  extractNeisAttendanceKinds(rawText) {
    const clean = String(rawText || '').replace(/\s+/g, '').trim();
    if (!clean) return [];
    const kinds = [];
    if (clean.includes('결석')) kinds.push('결석');
    if (clean.includes('지각')) kinds.push('지각');
    if (clean.includes('조퇴')) kinds.push('조퇴');
    if (clean.includes('결과')) kinds.push('결과');
    return kinds;
  },

  /**
   * CSV 출결구분 + 사유(F열)를 시스템 표준 상태코드로 자동 분류
   * - 교사가 출결구분을 '출석인정'으로 기록한 경우에만 인정(체험)/인정(공결) 세부 분류 적용
   * - 출결구분과 사유가 모두 공란인 경우 '미(미입력)'으로 분류 ('미' 표시, 통계 제외)
   * - 출석인정이 아닌 자격증 시험·자격고사 응시·입시 준비 행위는 '미'(미인정)
   */
  classifyCsvAttendanceStatus(catText, reasonText, student = null) {
    const cat = String(catText || '').replace(/\s+/g, '').trim();
    const reason = String(reasonText || '').trim();

    if (cat.includes('질병')) return '병';
    if (cat.includes('미인정') || cat.includes('무단')) return '미';
    if (cat.includes('기타')) return '기';

    if (this.isApprovedCsvCategory(cat)) {
      return this.classifyApprovedReason(reasonText, '', '인(공결)', student);
    }

    if (!cat && !reason) {
      return '미(미입력)';
    }

    if (this.isUnapprovedPrepReason(reasonText, false)) {
      return '미';
    }

    return '병';
  },

  /**
   * 원적학급 월별 출결 현황 CSV/XLSX 행 배열 파싱
   * - 상단 제목/여백 행이 포함된 NEIS xlsx에서도 헤더 행 자동 탐색
   * - context({ overridesMap, registryMap, parseIssues, fileName, sheetName }) 제공 시 사유 보완 및 상세 파싱 오류/경고 수집
   */
  parseHomeroomCsv(csvRows, targetBan, allStudents, context = null) {
    const parseIssues = Array.isArray(context?.parseIssues) ? context.parseIssues : [];
    const sourceLabel = context?.fileName
      ? (context.sheetName && context.sheetName !== 'Sheet1' ? `${context.fileName} (${context.sheetName})` : context.fileName)
      : '';
    const attachIssues = (arr) => {
      arr.parseIssues = parseIssues;
      return arr;
    };

    if (!csvRows || csvRows.length < 2) {
      if (csvRows && csvRows.some(r => Array.isArray(r) && r.some(c => String(c || '').trim()))) {
        parseIssues.push({
          severity: 'error',
          who: sourceLabel || '업로드 파일',
          when: '-',
          message: '데이터 행이 부족하여 출결 내역을 읽을 수 없습니다.',
          source: sourceLabel
        });
      }
      return attachIssues([]);
    }

    // 상단 여백/제목 행이 있을 수 있으므로 실제 컬럼 헤더 행 탐색
    let headerRowIdx = 0;
    let headerFound = false;
    const maxScan = Math.min(15, csvRows.length);
    for (let r = 0; r < maxScan; r++) {
      const cells = (csvRows[r] || []).map(h => String(h || '').replace(/\s+/g, '').trim());
      const hasDateCol = cells.some(h => h.includes('일자') || h.includes('날짜'));
      const hasPersonOrCat = cells.some(h => h === '번호' || h.includes('성명') || h.includes('이름') || h.includes('출결구분'));
      if (hasDateCol && hasPersonOrCat) {
        headerRowIdx = r;
        headerFound = true;
        break;
      }
    }

    if (!headerFound && csvRows.some(r => Array.isArray(r) && r.some(c => String(c || '').trim()))) {
      parseIssues.push({
        severity: 'error',
        who: sourceLabel || '업로드 파일',
        when: '-',
        message: '출결 헤더(일자·번호·성명·출결구분)를 찾지 못했습니다. NEIS 셀병합 해제 다운로드 양식인지 확인해 주세요.',
        source: sourceLabel
      });
    }

    const headers = (csvRows[headerRowIdx] || []).map(h => String(h || '').replace(/\s+/g, '').trim());
    const idxDate = headers.findIndex(h => h.includes('일자') || h.includes('날짜'));
    const idxBan = headers.findIndex(h => h === '반' || h === '학급' || h === '학년반');
    const idxStudentId = headers.findIndex(h => h === '학번');
    const idxNum = headers.findIndex(h => h === '번호' || h === '출석번호');
    const idxName = headers.findIndex(h => h.includes('성명') || h.includes('이름'));
    const idxCat = headers.findIndex(h => h.includes('출결구분') || h.includes('구분'));
    const idxPeriods = headers.findIndex(h => h.includes('결시교시') || h.includes('교시'));
    const idxReason = headers.findIndex(h => h.includes('사유'));

    const dIdx = idxDate !== -1 ? idxDate : 0;
    const nIdx = idxNum !== -1 ? idxNum : 1;
    const nmIdx = idxName !== -1 ? idxName : 2;
    const cIdx = idxCat !== -1 ? idxCat : 3;
    const pIdx = idxPeriods !== -1 ? idxPeriods : 4;
    const rIdx = idxReason !== -1 ? idxReason : 5;

    const extractBanNum = (val) => {
      const s = String(val || '').trim();
      if (!s) return NaN;
      const banMatch = s.match(/(\d+)\s*반/);
      if (banMatch) return parseInt(banMatch[1], 10);
      const hyphenMatch = s.match(/^\d+\s*-\s*(\d+)/);
      if (hyphenMatch) return parseInt(hyphenMatch[1], 10);
      if (/^[1-3]\d{4}$/.test(s)) return parseInt(s.slice(1, 3), 10);
      return parseInt(s, 10);
    };

    const classStudents = (allStudents || []).filter(s => Number(s.ban) === Number(targetBan));
    const overridesMap = context?.overridesMap instanceof Map ? context.overridesMap : null;
    const registryMap = context?.registryMap instanceof Map ? context.registryMap : null;
    const holidaysMap = context?.holidaysMap || null;
    const entries = [];

    for (let i = headerRowIdx + 1; i < csvRows.length; i++) {
      const row = csvRows[i];
      if (!row || row.length < 4) continue;
      const rowStudentIdRaw = idxStudentId !== -1 ? String(row[idxStudentId] || '').replace(/\s+/g, '').trim() : '';
      let rowBanNum = idxBan !== -1 ? extractBanNum(row[idxBan]) : NaN;
      if (isNaN(rowBanNum) && /^[1-3]\d{4}$/.test(rowStudentIdRaw)) {
        rowBanNum = parseInt(rowStudentIdRaw.slice(1, 3), 10);
      }
      if (!isNaN(rowBanNum) && rowBanNum !== Number(targetBan)) continue;
      const rawDateVal = row[dIdx];
      const dateStr = this.parseCsvDateString(rawDateVal);
      let numVal = parseInt(String(row[nIdx] || '').trim(), 10);
      if (isNaN(numVal) && /^[1-3]\d{4}$/.test(rowStudentIdRaw)) {
        numVal = parseInt(rowStudentIdRaw.slice(3), 10);
      }
      const nameVal = String(row[nmIdx] || '').trim();
      const cleanNameVal = nameVal.replace(/\s+/g, '').trim();
      const catText = String(row[cIdx] || '').trim();
      if (!dateStr) {
        const looksLikeAttendanceRow = /결석|지각|조퇴|결과|질병|미인정|무단|인정|기타/.test(catText) || (!isNaN(numVal) && !!nameVal);
        if (looksLikeAttendanceRow && headerFound) {
          parseIssues.push({
            severity: 'error',
            who: `${!isNaN(numVal) ? `${numVal}번 ` : ''}${nameVal || '(이름 없음)'}`,
            when: String(rawDateVal ?? '').trim() || `(${i + 1}행 일자 공란)`,
            message: `${sourceLabel ? `[${sourceLabel}] ` : ''}일자 형식을 인식하지 못해 건너뛰었습니다.`,
            source: sourceLabel
          });
        }
        continue;
      }

      let matchedStudent = rowStudentIdRaw
        ? classStudents.find(s => String(s.studentId) === rowStudentIdRaw)
        : null;
      if (!matchedStudent) {
        matchedStudent = classStudents.find(s => s.num === numVal && (!cleanNameVal || String(s.name || '').replace(/\s+/g, '') === cleanNameVal));
      }
      if (!matchedStudent && cleanNameVal) {
        matchedStudent = classStudents.find(s => String(s.name || '').replace(/\s+/g, '') === cleanNameVal);
      }
      if (!matchedStudent && !isNaN(numVal)) {
        matchedStudent = classStudents.find(s => s.num === numVal && (s.isPlaceholderName || /자퇴|전출|유예/.test(s.pRemark || '')));
      }

      const rawPeriodsText = String(row[pIdx] || '').trim();
      const periods = this.parseCsvPeriods(rawPeriodsText);
      const periodFallbackWarning = !!(rawPeriodsText && rawPeriodsText !== '-' && periods.length === 0);
      const cleanCatForAction = catText.replace(/\s+/g, '').trim();
      const isLateCat = cleanCatForAction.includes('지각') && !cleanCatForAction.includes('결석');
      const isEarlyCat = cleanCatForAction.includes('조퇴') && !cleanCatForAction.includes('결석');
      const isSkipCat = cleanCatForAction.includes('결과') && !cleanCatForAction.includes('결석');

      let targetPeriods;
      if (periods.length > 0) {
        // xlsx/csv에 명시된 결시교시는 원문 그대로 보존 ('조회~종례' 전체여도 수정하지 않음)
        targetPeriods = [...periods];
      } else if (isLateCat) {
        targetPeriods = ['조', 1];
      } else if (isEarlyCat) {
        targetPeriods = [6, 7, '종'];
      } else if (isSkipCat) {
        targetPeriods = [1];
      } else {
        targetPeriods = ['조', 1, 2, 3, 4, 5, 6, 7, '종'];
      }

      let reason = String(row[rIdx] || '').trim();
      if (reason === '-') reason = '';

      const studentId = matchedStudent ? matchedStudent.studentId : '';
      let status = this.classifyCsvAttendanceStatus(catText, reason, matchedStudent);
      let inferredSource = '';
      const cleanCat = catText.replace(/\s+/g, '').trim();
      const isApprovedCat = this.isApprovedCsvCategory(catText);
      const pendingMissingWarning = !cleanCat && !reason;
      const unknownCategoryWarning = !pendingMissingWarning && !/(질병|미인정|무단|기타|인정)/.test(cleanCat);

      // NEIS CSV/XLSX에서 사유를 비워둔 실제 출석인정 행만 기존 출석부·결석계·고정일정에서 사유/유형 보완
      if (isApprovedCat && !reason && studentId) {
        let existingReason = '';
        let existingStatus = '';

        if (overridesMap) {
          for (const p of targetPeriods) {
            const ov = overridesMap.get(`${dateStr}_${p}_${studentId}`);
            if (ov) {
              if (!existingReason && ov.reason) existingReason = String(ov.reason).trim();
              if (!existingStatus && /^인\(/.test(String(ov.status || '').trim())) {
                existingStatus = String(ov.status).trim();
              }
            }
          }
          if (existingReason || existingStatus) inferredSource = 'rollbook';
        }

        if (!existingReason && !existingStatus && registryMap) {
          for (const p of targetPeriods) {
            const reg = registryMap.get(`${dateStr}_${p}_${studentId}`);
            if (reg) {
              const regReason = String(reg.record?.reason || '').trim();
              if (!existingReason && regReason) existingReason = regReason;
              if (!existingStatus && /^인\(/.test(String(reg.rawStatus || '').trim())) {
                existingStatus = String(reg.rawStatus).trim();
              }
            }
          }
          if (existingReason || existingStatus) inferredSource = 'registry';
        }

        if (!existingReason && !existingStatus && matchedStudent && (matchedStudent.weeklyAtt || matchedStudent.notes)) {
          const dow = AcademicConfig.getDayOfWeek(dateStr);
          const wType = String(this.getWeeklyAttOn(matchedStudent, dow, dateStr)?.type || '').trim();
          if (wType.includes('체험')) {
            existingStatus = '인(체험)';
            inferredSource = 'weekly';
          } else if (/공결/.test(wType)) {
            existingStatus = '인(공결)';
            existingReason = wType;
            inferredSource = 'weekly';
          } else if (/위탁|현장실습/.test(wType)) {
            existingStatus = this.classifyApprovedReason(wType, '', '인(공결)', matchedStudent);
            existingReason = wType;
            inferredSource = 'weekly';
          }
        }

        if (existingReason) {
          reason = existingReason;
          status = this.classifyCsvAttendanceStatus(catText, reason, matchedStudent);
        } else if (existingStatus) {
          status = existingStatus;
        }
      }

      const reasonMissingWarning = !pendingMissingWarning && !reason;

      entries.push({
        date: dateStr,
        month: dateStr.slice(0, 7), // YYYY-MM
        ban: targetBan,
        num: matchedStudent ? matchedStudent.num : (isNaN(numVal) ? '' : numVal),
        name: matchedStudent ? (matchedStudent.isPlaceholderName && nameVal ? nameVal : matchedStudent.name) : nameVal,
        studentId,
        catText,
        status,
        periods: targetPeriods,
        rawPeriodsText,
        reason,
        inferredSource,
        reasonMissingWarning,
        pendingMissingWarning,
        unknownCategoryWarning,
        periodFallbackWarning,
        duplicatePeriodWarning: false,
        duplicatePeriods: [],
        source: sourceLabel,
        matched: !!matchedStudent
      });
    }

    return attachIssues(entries);
  },

  /**
   * 파싱 결과(entries)와 파일/행 오류(parseIssues)를 누가·언제·어떤 오류인지 상세 목록으로 정리
   */
  collectCsvUploadIssues(entries = [], parseIssues = [], monthFilter = 'ALL') {
    const items = [];
    const filteredEntries = (entries || []).filter(e => monthFilter === 'ALL' || e.month === monthFilter);

    (parseIssues || []).forEach(issue => {
      const whenStr = String(issue.when || '');
      const issueMonthMatch = whenStr.match(/^(\d{4}-\d{2})-/);
      if (monthFilter !== 'ALL' && issueMonthMatch && issueMonthMatch[1] !== monthFilter) return;
      items.push({
        severity: issue.severity === 'warning' ? 'warning' : 'error',
        who: issue.who || issue.source || '파일',
        when: issue.when || '-',
        detail: issue.message || '파싱 오류'
      });
    });

    filteredEntries.forEach(e => {
      const who = `${e.num !== '' && e.num !== undefined ? `${e.num}번 ` : ''}${e.name || '(이름 없음)'}`;
      const periodsLabel = Array.isArray(e.periods) && e.periods.length > 0 ? e.periods.join(',') : '-';

      if (!e.matched) {
        items.push({
          severity: 'error',
          who,
          when: `${e.date} (${periodsLabel})`,
          detail: `${e.ban}반 학생 명단에서 일치하는 학생을 찾지 못해 반영에서 제외됩니다. (원본 구분: ${e.catText || '-'})`
        });
      }
      if (e.matched && e.reasonMissingWarning) {
        const isApprovedCat = this.isApprovedCsvCategory(e.catText);
        items.push({
          severity: 'warning',
          who,
          when: `${e.date} (${periodsLabel})`,
          detail: (isApprovedCat && !e.inferredSource)
            ? `원본 구분 '${e.catText}'의 사유가 비어 있어 공결/체험 세부 분류 확인이 필요합니다. (현재 '${e.status}')`
            : `원본 구분 '${e.catText || '-'}'의 사유가 비어 있습니다. 필요 시 사유를 확인해 주세요.`
        });
      }
      if (e.pendingMissingWarning || this.isPendingMissingAttendanceStatus(e.status)) {
        items.push({
          severity: 'warning',
          who,
          when: `${e.date} (${periodsLabel})`,
          detail: `출결구분과 사유가 모두 미입력 상태입니다. 각 교시는 '미'로 표시되지만 통계에서는 제외되며 출석부에 경고가 표시됩니다.`
        });
      }
      if (e.unknownCategoryWarning) {
        items.push({
          severity: 'warning',
          who,
          when: `${e.date} (${periodsLabel})`,
          detail: `원본 구분 '${e.catText || '공란'}'을 질병·인정·미인정·기타로 판별하지 못해 '${e.status}'로 기본 분류되었습니다.`
        });
      }
      if (e.periodFallbackWarning) {
        items.push({
          severity: 'warning',
          who,
          when: e.date,
          detail: `결시교시 '${e.rawPeriodsText}'를 해석하지 못해 전교시(조~종)로 처리되었습니다.`
        });
      }
      if (e.duplicatePeriodWarning) {
        items.push({
          severity: 'warning',
          who,
          when: `${e.date} (${(e.duplicatePeriods || []).join(',')})`,
          detail: `동일 학생·날짜·교시 행이 중복되어 뒤쪽 행 기준으로 덮어쓰기됩니다.`
        });
      }
    });

    return items;
  },

  /**
   * 재업로드 파일(entries)의 대상 반·파일별 일자 구간(첫날~마지막 날) 기준으로 기존 출결기록(overridesMap) 중 파일에 없는 삭제 대상 산출
   */
  findCsvSyncDeleteTargets(entries = [], overridesMap = null, targetBan = 1, allStudents = [], monthFilter = 'ALL') {
    const matchedEntries = (entries || []).filter(e =>
      e.matched && e.studentId && e.date && (monthFilter === 'ALL' || e.month === monthFilter)
    );

    if (!overridesMap || matchedEntries.length === 0) {
      return { staleRecords: [], groupedSummary: [] };
    }

    const sourceRangeMap = new Map();
    const uploadedKeySet = new Set();
    matchedEntries.forEach(entry => {
      const srcKey = String(entry.source || '__default__');
      const range = sourceRangeMap.get(srcKey);
      if (!range) {
        sourceRangeMap.set(srcKey, [entry.date, entry.date]);
      } else {
        if (entry.date < range[0]) range[0] = entry.date;
        if (entry.date > range[1]) range[1] = entry.date;
      }

      (entry.periods || []).forEach(p => {
        uploadedKeySet.add(`${entry.date}_${p}_${entry.studentId}`);
      });
      if (this.extractNeisAttendanceKinds(entry.catText).length > 0) {
        uploadedKeySet.add(`${entry.date}_구분_${entry.studentId}`);
      }
    });
    const sourceRanges = Array.from(sourceRangeMap.values());

    const banStudentMap = new Map();
    (allStudents || []).forEach(s => {
      if (Number(s.ban) === Number(targetBan) && s.studentId) {
        banStudentMap.set(String(s.studentId), s);
      }
    });

    const staleRecords = [];
    for (const [key, rec] of overridesMap.entries()) {
      if (!rec) continue;
      const recDate = String(rec.date || '').trim();
      if (!recDate) continue;
      if (monthFilter !== 'ALL' && recDate.slice(0, 7) !== monthFilter) continue;
      if (!sourceRanges.some(([minD, maxD]) => recDate >= minD && recDate <= maxD)) continue;

      const sid = String(rec.studentId || '').trim();
      const st = banStudentMap.get(sid);
      const recBanNum = parseInt(String(rec.ban || '').trim(), 10);
      if (!st && recBanNum !== Number(targetBan)) continue;

      const recStatus = String(rec.status || '').trim();
      if (!recStatus || recStatus === '출석') continue;
      if (uploadedKeySet.has(key)) continue;

      staleRecords.push({
        key,
        date: recDate,
        period: rec.period,
        studentId: sid,
        ban: String(st?.ban || rec.ban || targetBan),
        num: String(st?.num ?? rec.num ?? ''),
        name: String(st?.name || rec.name || ''),
        room: rec.room || `${targetBan}반`,
        status: recStatus
      });
    }

    const periodOrder = (p) => (p === '조' ? 0 : (p === '종' ? 99 : (Number(p) || 50)));
    const groupMap = new Map();
    staleRecords.forEach(r => {
      const gKey = `${r.date}_${r.studentId}_${r.status}`;
      let g = groupMap.get(gKey);
      if (!g) {
        g = { date: r.date, num: r.num, name: r.name, status: r.status, periods: [] };
        groupMap.set(gKey, g);
      }
      g.periods.push(r.period);
    });

    const groupedSummary = Array.from(groupMap.values())
      .map(g => ({
        ...g,
        periods: g.periods.sort((a, b) => periodOrder(a) - periodOrder(b))
      }))
      .sort((a, b) => a.date.localeCompare(b.date) || (Number(a.num) || 0) - (Number(b.num) || 0));

    return { staleRecords, groupedSummary };
  },

  /**
   * 날짜 기준 학년도 계산 (3월 ~ 익년 2월이 해당 학년도)
   */
  getAcademicYearForDate(customDate = null) {
    const d = customDate ? new Date(customDate) : new Date();
    const m = d.getMonth() + 1;
    const y = d.getFullYear();
    return m >= 3 ? y : y - 1;
  },

  /**
   * 캘린더 서비스(학사일정 시트) + 행사및휴일(holidaysMap)의 개학식·방학식·졸업식·종업식 날짜를 분석해 1·2학기 시작/종료일 산출
   * - 1학기: 3월 개학식 ~ 1학기 여름방학식(1학기 종업식) [7월까지]
   * - 2학기: 2학기 개학식(여름방학 마지막 날의 다음날) ~ 2학기 종업식(졸업식) [8월부터]
   */
  resolveSemesterBounds(academicYear = 2026, holidaysMap = null, calendarEvents = null) {
    const y = Number(academicYear) || 2026;
    const events = (holidaysMap && holidaysMap.fullDayEvents) ? holidaysMap.fullDayEvents : {};
    const schoolEvents = (holidaysMap && holidaysMap.schoolEvents) ? holidaysMap.schoolEvents : {};
    const nonSchoolHolidays = (holidaysMap && holidaysMap.nonSchoolHolidays) ? holidaysMap.nonSchoolHolidays : {};

    const toDateObj = (str) => new Date(`${str}T00:00:00`);
    const toDateStr = (d) => {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    };
    const nextWeekday = (dateStr) => {
      const d = toDateObj(dateStr);
      d.setDate(d.getDate() + 1);
      while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
      return toDateStr(d);
    };
    const prevWeekday = (dateStr) => {
      const d = toDateObj(dateStr);
      d.setDate(d.getDate() - 1);
      while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
      return toDateStr(d);
    };

    const mergedByDate = new Map();
    const appendMerged = (dStr, txt) => {
      if (!dStr || dStr < `${y}-03-01` || dStr > `${y + 1}-02-28` || !txt) return;
      const cleanTxt = String(txt).trim();
      if (!cleanTxt) return;
      const prev = mergedByDate.get(dStr) || '';
      if (!prev) {
        mergedByDate.set(dStr, cleanTxt);
      } else if (!prev.split('\n').includes(cleanTxt)) {
        mergedByDate.set(dStr, `${prev}\n${cleanTxt}`);
      }
    };

    if (Array.isArray(calendarEvents)) {
      calendarEvents.forEach(ev => {
        if (!ev || !ev.dateStr) return;
        const dStr = String(ev.dateStr).trim();
        if (ev.schoolYear && Number(ev.schoolYear) !== y) return;
        appendMerged(dStr, ev.content || ev.title);
      });
    }
    Object.entries(events).forEach(([dStr, name]) => appendMerged(dStr, name));
    Object.entries(schoolEvents).forEach(([dStr, name]) => appendMerged(dStr, name));
    Object.entries(nonSchoolHolidays).forEach(([dStr, name]) => appendMerged(dStr, name));
    if (holidaysMap && holidaysMap.periodOverrides) {
      Object.entries(holidaysMap.periodOverrides).forEach(([k, ov]) => {
        if (!ov || !ov.eventName) return;
        const dStr = String(k).split('.')[0];
        appendMerged(dStr, ov.eventName);
      });
    }

    const sortedEvents = Array.from(mergedByDate.entries()).sort((a, b) => a[0].localeCompare(b[0]));

    const findFirst = (minD, maxD, regex, excludeRegex = null) => {
      const hit = sortedEvents.find(([d, name]) => {
        if (d < minD || d > maxD) return false;
        const clean = String(name).replace(/\s+/g, '');
        if (excludeRegex && excludeRegex.test(clean)) return false;
        return regex.test(clean);
      });
      return hit ? hit[0] : '';
    };

    const findLast = (minD, maxD, regex, excludeRegex = null) => {
      let found = '';
      for (const [d, name] of sortedEvents) {
        if (d < minD || d > maxD) continue;
        const clean = String(name).replace(/\s+/g, '');
        if (excludeRegex && excludeRegex.test(clean)) continue;
        if (regex.test(clean)) found = d;
      }
      return found;
    };

    // 1학기 시작: 3월 개학식 / 입학식 / 시업식
    let sem1Start = findFirst(`${y}-03-01`, `${y}-03-31`, /개학식|입학식|시업식|개학|입학/, /방학|종업|졸업/);
    if (!sem1Start) {
      const d = new Date(y, 2, 2);
      while (d.getDay() === 0 || d.getDay() === 6 || /삼일절|공휴일|휴일/.test(String(mergedByDate.get(toDateStr(d)) || ''))) {
        d.setDate(d.getDate() + 1);
        if (d.getDate() > 10) break;
      }
      sem1Start = toDateStr(d);
    }

    // 1학기 종료: 1학기 여름방학식 = 1학기 종업식 (7월 말 이전)
    let sem1End = findFirst(`${y}-06-15`, `${y}-08-05`, /여름방학식|하계방학식|방학식|1학기.*종업|종업식/);
    if (!sem1End) {
      const firstSummerBreak = findFirst(`${y}-07-01`, `${y}-08-05`, /여름방학|하계방학|방학/);
      if (firstSummerBreak) {
        sem1End = prevWeekday(firstSummerBreak);
      } else {
        const julEnd = new Date(y, 6, 24);
        while (julEnd.getDay() === 0 || julEnd.getDay() === 6) julEnd.setDate(julEnd.getDate() - 1);
        sem1End = toDateStr(julEnd);
      }
    }

    // 2학기 시작: 2학기 개학식 = 여름방학 마지막 날의 다음날 (8월)
    let sem2Start = findFirst(`${y}-07-25`, `${y}-09-15`, /개학식|2학기개학|개학/, /방학식/);
    if (!sem2Start) {
      const lastSummerBreak = findLast(`${y}-07-15`, `${y}-08-31`, /여름방학|하계방학|방학/, /방학식/);
      if (lastSummerBreak) {
        sem2Start = nextWeekday(lastSummerBreak);
      } else {
        const augMid = new Date(y, 7, 17);
        while (augMid.getDay() === 0 || augMid.getDay() === 6) augMid.setDate(augMid.getDate() + 1);
        sem2Start = toDateStr(augMid);
      }
    }

    // 2학기 종료: 2학기 종업식 = 졸업식 날짜
    let sem2End = findFirst(`${y}-12-01`, `${y + 1}-02-28`, /졸업식|졸업|종업식|2학기.*종업/);
    if (!sem2End) {
      sem2End = (y === 2026 && AcademicConfig.graduationDate) ? AcademicConfig.graduationDate : `${y + 1}-01-08`;
    }

    return { sem1Start, sem1End, sem2Start, sem2End, mergedByDate };
  },

  /**
   * 특정 학년도의 1·2학기 전체 주차 생성 (학사일정 개학식~방학식/종업식·졸업식 범위만 포함)
   * - 월별 구분 없이 각 학기 시작일이 포함된 주를 1주차로 연속 넘버링 ('1주차', '2주차', ..., '5주차')
   * - 방학 전 기간 등 학기 범위 밖 및 평일 전체가 방학인 주는 제외
   */
  getAcademicWeeksForYear(academicYear = 2026, holidaysMap = null, calendarEvents = null) {
    const y = Number(academicYear) || 2026;
    const weeks = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const { sem1Start, sem1End, sem2Start, sem2End, mergedByDate } = this.resolveSemesterBounds(y, holidaysMap, calendarEvents);

    const getMondayOfDate = (dateStr) => {
      const d = new Date(`${dateStr}T00:00:00`);
      const dow = d.getDay();
      if (dow === 6) d.setDate(d.getDate() + 2);
      else if (dow === 0) d.setDate(d.getDate() + 1);
      else d.setDate(d.getDate() - (dow - 1));
      return d;
    };

    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const buildSemesterWeeks = (semester, startStr, endStr) => {
      if (!startStr || !endStr || startStr > endStr) return;
      let cursor = getMondayOfDate(startStr);
      const endMon = getMondayOfDate(endStr);
      let semWeekNum = 0;

      while (cursor <= endMon) {
        const days = [];
        for (let d = 0; d < 5; d++) {
          const date = new Date(cursor.getTime() + d * 86400000);
          const yyyy = date.getFullYear();
          const mm = String(date.getMonth() + 1).padStart(2, '0');
          const dd = String(date.getDate()).padStart(2, '0');
          days.push({
            dateStr: `${yyyy}-${mm}-${dd}`,
            displayDate: `${mm}.${dd}`,
            label: `${mm}.${dd}`,
            fullDisplayDate: `${yyyy}년 ${parseInt(mm, 10)}월 ${parseInt(dd, 10)}일`,
            dayOfWeek: dayNames[date.getDay()],
            dateObj: date
          });
        }

        // 평일 5일 모두가 '방학'(방학식 제외)이고 개학·종업·졸업 행사가 없으면 드롭다운에서 제외
        const isAllVacationWeek = days.every(day => {
          const ev = String(mergedByDate.get(day.dateStr) || '').replace(/\s+/g, '');
          return /방학(?!식)/.test(ev) && !/개학|입학|졸업|종업/.test(ev);
        });

        if (!isAllVacationWeek) {
          semWeekNum += 1;
          const repDate = days[2].dateObj;
          const repCalYear = repDate.getFullYear();
          const repMonth = repDate.getMonth() + 1;

          const monStart = new Date(days[0].dateObj);
          monStart.setHours(0, 0, 0, 0);
          const sunEnd = new Date(monStart.getTime() + 6 * 86400000);
          const isCurrent = today >= monStart && today <= sunEnd;

          weeks.push({
            weekId: days[0].dateStr,
            weekNum: semWeekNum,
            academicYear: y,
            semester,
            calYear: repCalYear,
            month: repMonth,
            label: `${semWeekNum}주차 (${days[0].displayDate} ~ ${days[4].displayDate})${isCurrent ? ' ★ [이번 주]' : ''}`,
            shortLabel: `${semWeekNum}주차`,
            title: `${y}학년도 ${semester}학기 ${semWeekNum}주차`,
            rangeStr: `${days[0].displayDate} ~ ${days[4].displayDate}`,
            isCurrent,
            days
          });
        }

        cursor = new Date(cursor.getTime() + 7 * 86400000);
      }
    };

    buildSemesterWeeks('1', sem1Start, sem1End);
    buildSemesterWeeks('2', sem2Start, sem2End);

    return weeks;
  },

  /**
   * Generate Academic Weeks (현재 학년도 전체 주차)
   */
  getAcademicWeeks(holidaysMap = null, calendarEvents = null) {
    return this.getAcademicWeeksForYear(this.getAcademicYearForDate(), holidaysMap, calendarEvents);
  },

  /**
   * Get formatted info for today's date
   */
  getTodayInfo(customDate = null, holidaysMap = null, calendarEvents = null) {
    const today = customDate ? new Date(customDate) : new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const dayName = dayNames[today.getDay()];
    const academicYear = this.getAcademicYearForDate(today);
    const yearWeeks = this.getAcademicWeeksForYear(academicYear, holidaysMap, calendarEvents);
    const todayStr = `${yyyy}-${mm}-${dd}`;
    const matchedWeek = yearWeeks.find(w => w.isCurrent) || yearWeeks.find(w => w.days.some(d => d.dateStr === todayStr));
    const currentWeekNum = matchedWeek ? matchedWeek.weekNum : this.getCurrentWeekNum(today);
    const weekLabel = matchedWeek ? `${matchedWeek.semester}학기 ${matchedWeek.weekNum}주차` : `${currentWeekNum}주차`;

    return {
      dateStr: todayStr,
      display: `${yyyy}.${mm}.${dd} (${dayName})`,
      fullDisplayDate: `${yyyy}년 ${parseInt(mm, 10)}월 ${parseInt(dd, 10)}일`,
      dayOfWeek: dayName,
      weekNum: currentWeekNum,
      weekLabel,
      currentWeekNum,
      dateObj: today
    };
  },

  /**
   * Auto-detect current academic week from today's date
   */
  getCurrentWeekNum(customDate = null) {
    const { semesterStartDate, startWeekNum, endWeekNum } = AcademicConfig;
    const today = customDate ? new Date(customDate) : new Date();
    today.setHours(0, 0, 0, 0);

    const diffMs = today.getTime() - semesterStartDate.getTime();
    const diffDays = Math.floor(diffMs / 86400000);
    const weekOffset = Math.floor(diffDays / 7);
    const detected = startWeekNum + weekOffset;

    // Clamp to valid range
    if (detected < startWeekNum) return startWeekNum;
    if (detected > endWeekNum) return endWeekNum;
    return detected;
  },

  /**
   * Auto-detect current month for lunch calendar
   */
  getCurrentLunchMonth() {
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth() + 1;
    // Clamp to academic period (2026-09 ~ 2027-01)
    if (y < 2026 || (y === 2026 && m < 9)) return { year: 2026, month: 9 };
    if (y > 2027 || (y === 2027 && m > 1)) return { year: 2027, month: 1 };
    return { year: y, month: m };
  },

  /**
   * Get display text (1 character) for attendance status in narrow cell
   */
  getStatusDisplayText(status) {
    const s = (status || '').trim();
    if (!s || s === '출석') return '';
    if (s.startsWith('인')) return '인'; // 인정 4종(생리, 체험, 경조사, 전염병) 모두 좁은 칸에는 '인'
    if (s.startsWith('미')) return '미'; // '미' 및 '미(미입력)' 모두 좁은 칸에는 '미'
    return s;
  },

  /**
   * Get remark keyword for attendance status (to display in 비고란)
   */
  getStatusRemarkText(status) {
    const s = (status || '').trim();
    if (this.isPendingMissingAttendanceStatus(s)) return '구분미입력';
    if (s === '인(생리)' || s === '생리' || s === '생결' || s === '생') return '생리';
    if (s === '인(체험)' || s === '체험' || s === '체') return '체험';
    if (s === '인(경조사)' || s === '경조사' || s === '경') return '경조사';
    if (s === '인(전염병)' || s === '전염병' || s === '전') return '전염병';
    if (s === '인(공결)' || s === '공결') return '공결';
    return '';
  },

  /**
   * Get next attendance status in cycle
   * Standard: '' (출석) -> '미' -> '인(생리)' -> '인(체험)' -> '인(경조사)' -> '인(전염병)' -> '병' -> '기' -> '' (출석)
   * With original value (e.g. '위탁', '특수', '파', '순'):
   * original -> '' (출석) -> '미' -> '인(생리)' -> '인(체험)' -> '인(경조사)' -> '인(전염병)' -> '병' -> '기' -> original
   */
  getNextAttendanceStatus(currentStatus, originalStatus = '') {
    const orig = (originalStatus || '').trim();
    const curr = (currentStatus || '').trim();
    const baseCycle = ['', '미', '인(생리)', '병', '기'];
    const isInCategory = (s) => /^인(\(|$)/.test(s) || s === '생리' || s === '체험' || s === '경조사' || s === '전염병' || s === '공결';
    const normalizedCurr = isInCategory(curr) ? '인(생리)' : curr;
    const cycle = (orig && !baseCycle.includes(orig) && !isInCategory(orig)) ? [orig, ...baseCycle] : baseCycle;
    const idx = cycle.indexOf(normalizedCurr);
    if (idx === -1) return cycle[1] || '';
    return cycle[(idx + 1) % cycle.length];
  },

  /**
   * Get previous attendance status in cycle (Shift + Click)
   */
  getPrevAttendanceStatus(currentStatus, originalStatus = '') {
    const orig = (originalStatus || '').trim();
    const curr = (currentStatus || '').trim();
    const baseCycle = ['', '미', '인(생리)', '병', '기'];
    const isInCategory = (s) => /^인(\(|$)/.test(s) || s === '생리' || s === '체험' || s === '경조사' || s === '전염병' || s === '공결';
    const normalizedCurr = isInCategory(curr) ? '인(생리)' : curr;
    const cycle = (orig && !baseCycle.includes(orig) && !isInCategory(orig)) ? [orig, ...baseCycle] : baseCycle;
    const idx = cycle.indexOf(normalizedCurr);
    if (idx === -1) return cycle[cycle.length - 1];
    return cycle[(idx - 1 + cycle.length) % cycle.length];
  },

  /**
   * Get category from rawStatus string
   */
  getCategoryFromRawStatus(rawStatus) {
    const s = (rawStatus || '').trim();
    if (!s || s === '출석') return 'present';
    if (s === '인(생리)' || s === '생리') return 'saenggyeol';
    if (s === '인(체험)' || s === '체험') return 'cheheom';
    if (s === '인(경조사)' || s === '경조사') return 'gyeongjosa';
    if (s === '인(전염병)' || s === '전염병') return 'jeonyeom';
    if (s === '인(공결)' || s === '공결') return 'gonggyeol';
    if (s.startsWith('인')) return 'saenggyeol';
    if (s === '병') return 'jilbyeong';
    if (s === '미' || this.isPendingMissingAttendanceStatus(s)) return 'miinjeong';
    if (s === '기') return 'gita';
    return 'gita';
  },

  /**
   * Get short reason text from raw status (e.g. '병', '생리', '체험', '경조사', '전염병', '미', '기')
   */
  getShortReasonText(rawStatus) {
    const s = (rawStatus || '').trim();
    if (!s || s === '출석') return '';
    if (s === '인(생리)') return '생리';
    if (s === '인(체험)') return '체험';
    if (s === '인(경조사)') return '경조사';
    if (s === '인(전염병)') return '전염병';
    if (s === '인(공결)') return '공결';
    return s;
  },

  /**
   * 특정 날짜(YYYY-MM-DD) 기준 학생 재적 여부 판정
   * - P열에 자퇴/전출/유예 포함 + E열 변동일: 변동일(포함)까지 재적, 이후 제외
   * - P열에 전입/재입학 포함 + E열 변동일: 변동일(포함)부터 재적, 이전 제외
   */
  isStudentEnrolledOnDate(student, dateStr = null) {
    if (!student) return false;
    // 새 방식: 학적변동 특기사항을 날짜순으로 (나감: 그날까지 재적 / 들어옴: 그날부터 재적, 전입 후 자퇴처럼 여러 번도)
    if (Array.isArray(student.notes)) {
      const events = student.notes
        .filter(n => n.kind === '학적변동' && n.start_date)
        .map(n => ({ date: n.start_date, entry: /전입|재입학|편입/.test(n.sub_type || '') }))
        .sort((a, b) => a.date.localeCompare(b.date));
      if (!events.length) return true;
      if (!dateStr) return events[events.length - 1].entry;
      let enrolled = !events[0].entry;
      for (const ev of events) {
        if (ev.entry && ev.date <= dateStr) enrolled = true;
        else if (!ev.entry && ev.date < dateStr) enrolled = false;
      }
      return enrolled;
    }
    const pRemark = (student.pRemark || '').trim();
    const changeDate = student.enrollmentChangeDate || '';
    const isExit = /자퇴|전출|유예/.test(pRemark);
    const isEntry = /전입|재입학/.test(pRemark);

    if (isExit) {
      if (!changeDate) return false;
      if (!dateStr) return false;
      return dateStr <= changeDate;
    }
    if (isEntry) {
      if (!changeDate) return true;
      if (!dateStr) return true;
      return dateStr >= changeDate;
    }
    return true;
  },

  /**
   * Get special student / pass / itinerant mark for morning/afternoon sessions ('조', '종')
   */
  getSpecialMarkOnly(student, dateStr = null, showSpecialStudent = false) {
    const pRemark = student ? (student.pRemark || '') : '';
    if (!this.isStudentEnrolledOnDate(student, dateStr)) {
      return { text: pRemark || '비재적', isShaded: true };
    }
    if (this.hasStudentMark(student, '위탁', dateStr)) {
      return { text: Array.isArray(student.notes) ? '위탁' : pRemark, isShaded: true };
    }
    if (showSpecialStudent && this.hasStudentMark(student, '특수', dateStr)) return { text: '특', isShaded: true };
    if (this.hasStudentMark(student, '파스', dateStr)) return { text: '파', isShaded: true };
    if (!Array.isArray(student?.notes) && (pRemark.includes('파스') || pRemark.includes('패스'))) {
      return { text: '', isShaded: false }; // 특기사항 없는 자료: 파스 운영 기간 밖
    }
    if (this.hasStudentMark(student, '순회', dateStr)) return { text: '순', isShaded: true };
    return { text: '', isShaded: false };
  },

  // ── 출결특기사항(개인별) (Supabase rollbook_student_notes → student.notes) ──
  //  student.notes 가 있으면 특기사항의 기간으로, 없으면 P열 비고 글자로 판단

  _noteCovers(note, dateStr) {
    if (!dateStr) return true;
    if (note.start_date && dateStr < note.start_date) return false;
    if (note.end_date && dateStr > note.end_date) return false;
    return true;
  },

  /** 그 날짜에 특기사항(위탁·특수·순회·파스·현체·학교행사)이 걸려 있는지 */
  hasStudentMark(student, kind, dateStr = null) {
    if (!student) return false;
    if (Array.isArray(student.notes)) {
      return student.notes.some(n => n.kind === kind && this._noteCovers(n, dateStr));
    }
    const p = String(student.pRemark || '');
    switch (kind) {
      case '위탁': return p.includes('위탁') && !/자퇴|전출|유예/.test(p);
      case '특수': return p.includes('특수');
      case '순회': return p.includes('순회');
      case '파스': return (p.includes('파스') || p.includes('패스'))
        && (!dateStr || (dateStr >= AcademicConfig.passStartDate && dateStr <= AcademicConfig.passEndDate));
      default: return false;
    }
  },

  /** 출석정지·가정학습(징계·분리)·학업중단숙려제 특기사항 { kind, approved, note } (그 날짜에 걸리는 것, 출석정지 > 가정학습 > 숙려제) */
  SUSPENSION_NOTE_KINDS: ['출석정지', '가정학습', '숙려제'],
  getSuspensionNoteOn(student, dateStr) {
    if (!student || !Array.isArray(student.notes) || !dateStr) return null;
    for (const kind of this.SUSPENSION_NOTE_KINDS) {
      const n = student.notes.find(x => x.kind === kind && this._noteCovers(x, dateStr));
      if (n) {
        const sub = String(n.sub_type || '').trim();
        const approved = sub ? sub.includes('인정') && !sub.includes('미인정') : kind === '숙려제';
        return { kind, approved, note: n };
      }
    }
    return null;
  },

  /** 그 날짜·요일의 정기 결석·지각·조퇴 { type, time, lunch } (특기사항 기간 반영) */
  getWeeklyAttOn(student, dayOfWeek, dateStr = null) {
    if (!student) return null;
    if (Array.isArray(student.notes)) {
      const n = student.notes.find(x => x.kind === '정기출결'
        && String(x.weekdays || '').split(/[,\s·/]+/).includes(dayOfWeek)
        && this._noteCovers(x, dateStr));
      return n ? { type: n.sub_type || '미인정', time: n.time_text || '결석', lunch: n.lunch || '' } : null;
    }
    return student.weeklyAtt ? (student.weeklyAtt[dayOfWeek] || null) : null;
  },

  /** 기간 안 특기사항으로 비고 글자 만들기 (새 방식 학생) */
  _remarkFromNotesOn(student, dateOrDays, showSpecialStudent) {
    const dates = Array.isArray(dateOrDays)
      ? dateOrDays.map(d => (typeof d === 'string' ? d : d && d.dateStr)).filter(Boolean)
      : [typeof dateOrDays === 'string' ? dateOrDays : (dateOrDays && dateOrDays.dateStr)].filter(Boolean);
    const on = (kind) => dates.length
      ? dates.some(d => this.hasStudentMark(student, kind, d))
      : this.hasStudentMark(student, kind, null);
    const parts = [];
    (student.notes || []).filter(n => n.kind === '학적변동').forEach(n => { if (n.sub_type && !parts.includes(n.sub_type)) parts.push(n.sub_type); });
    if (showSpecialStudent && on('특수')) parts.push('특수');
    if (on('순회')) parts.push('순회');
    if (on('위탁')) parts.push('위탁');
    if (on('파스')) parts.push('파스');
    if (dates.length && on('현체')) parts.push('현체');
    if (dates.length && on('학교행사')) parts.push('행사');
    return parts.join(', ');
  },

  /**
   * Check if two attendance statuses are equivalent
   */
  isStatusEquivalent(statusA, statusB) {
    const a = (statusA || '').trim();
    const b = (statusB || '').trim();
    if (a === b) return true;

    const isPresentA = (!a || a === '출석');
    const isPresentB = (!b || b === '출석');
    if (isPresentA && isPresentB) return true;
    if (isPresentA !== isPresentB) return false;

    const normalize = (s) => {
      if (s === '병' || s === '질병' || s === '병결') return '병';
      if (s === '미' || s === '미인정' || s === '무단') return '미';
      if (s === '기' || s === '기타') return '기';
      if (s === '생' || s === '생리' || s === '생결' || s === '인(생리)') return '생리';
      if (s === '체' || s === '체험' || s === '인(체험)') return '체험';
      if (s === '경' || s === '경조사' || s === '인(경조사)') return '경조사';
      if (s === '전' || s === '전염병' || s === '인(전염병)') return '전염병';
      if (s === '특' || s.includes('특수')) return '특';
      if (s === '파' || s.includes('파스') || s.includes('패스')) return '파';
      if (s === '순' || s.includes('순회')) return '순';
      return s;
    };

    return normalize(a) === normalize(b);
  },

  /**
   * Determine fullStatus and rawStatus from registry record
   */
  getRegistryFullStatus(r) {
    if (!r) return { rawStatus: '', fullStatus: '', category: 'present' };

    const cat = (r.cat || '결석').trim();
    const type = (r.type || '질병').trim();
    const reason = (r.reason || '').trim();
    const subType = (r.subType || '').trim();

    let rawStatus = '병';
    if (type.includes('생리') || reason.includes('생리')) {
      rawStatus = '인(생리)';
    } else if (type.includes('인정') || type.includes('출석인정')) {
      rawStatus = this.classifyApprovedReason(reason, subType, '인(공결)');
    } else if (type.includes('미인정') || type.includes('무단')) {
      rawStatus = '미';
    } else if (type.includes('기타')) {
      rawStatus = '기';
    } else if (this.isUnapprovedPrepReason(reason, false)) {
      rawStatus = '미';
    } else if (type.includes('질병') || reason.includes('감기') || reason.includes('병원') || reason.includes('진료')) {
      rawStatus = '병';
    }

    const fullStatus = `${type}${cat}`;
    const category = this.getCategoryFromRawStatus(rawStatus);

    return { rawStatus, fullStatus, category };
  },

  parseRegistryData(records, allStudents = null) {
    const map = new Map();
    if (!records || !Array.isArray(records)) return map;

    const studentLookup = new Map();
    if (allStudents && Array.isArray(allStudents)) {
      allStudents.forEach(st => {
        studentLookup.set(`${st.ban}_${st.num}`, st.studentId);
        studentLookup.set(`${st.ban}_${st.name}`, st.studentId);
        studentLookup.set(st.studentId, st.studentId);
      });
    }

    const normalizeDateStr = (dateRaw) => {
      if (!dateRaw) return '';
      const str = String(dateRaw).trim();
      const dateMatch = str.match(/Date\((\d{4}),\s*(\d+),\s*(\d+)/i);
      if (dateMatch) {
        const y = dateMatch[1];
        const m = String(parseInt(dateMatch[2], 10) + 1).padStart(2, '0');
        const d = String(parseInt(dateMatch[3], 10)).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
      const cleaned = str.replace(/[^\d.-/]/g, '').replace(/[\/.]/g, '-');
      const parts = cleaned.split('-').filter(Boolean);
      if (parts.length === 3) {
        const y = parts[0];
        const m = parts[1].padStart(2, '0');
        const d = parts[2].padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
      return str;
    };

    const getDateRange = (startRaw, endRaw) => {
      const s = normalizeDateStr(startRaw);
      const e = normalizeDateStr(endRaw) || s;
      if (!s) return [];
      if (!e || s === e) return [s];

      const dates = [];
      const cur = new Date(s);
      const end = new Date(e);
      let count = 0;
      while (cur <= end && count < 35) {
        const y = cur.getFullYear();
        const m = String(cur.getMonth() + 1).padStart(2, '0');
        const d = String(cur.getDate()).padStart(2, '0');
        dates.push(`${y}-${m}-${d}`);
        cur.setDate(cur.getDate() + 1);
        count++;
      }
      return dates;
    };

    const allPeriodsOrder = ['조', 1, 2, 3, 4, 5, 6, 7, '종'];

    records.forEach(r => {
      const bNum = parseInt(r.ban, 10);
      const nNum = parseInt(r.num, 10);
      const ban = isNaN(bNum) ? String(r.ban || '').trim() : String(bNum);
      const num = isNaN(nNum) ? String(r.num || '').trim() : String(nNum);
      const name = String(r.name || '').trim();
      const grade = String(parseInt(r.grade, 10) || 3);

      let studentId = '';
      if (studentLookup.has(`${ban}_${num}`)) {
        studentId = studentLookup.get(`${ban}_${num}`);
      } else if (studentLookup.has(`${ban}_${name}`)) {
        studentId = studentLookup.get(`${ban}_${name}`);
      } else {
        studentId = `${grade}${ban.padStart(2, '0')}${num.padStart(2, '0')}`;
      }

      const statusInfo = this.getRegistryFullStatus(r);
      const dates = getDateRange(r.startDate, r.endDate);

      let targetPeriods = [];
      const cat = (r.cat || '').trim();
      const startP = r.startPeriod ? (parseInt(r.startPeriod, 10) || r.startPeriod) : '';
      const endP = r.endPeriod ? (parseInt(r.endPeriod, 10) || r.endPeriod) : '';

      if (cat === '결석') {
        targetPeriods = ['조', 1, 2, 3, 4, 5, 6, 7, '종'];
      } else if (cat === '지각') {
        const limitP = endP || startP || 1;
        const idx = allPeriodsOrder.indexOf(limitP);
        targetPeriods = (idx >= 0) ? allPeriodsOrder.slice(0, idx + 1) : ['조', 1];
      } else if (cat === '조퇴') {
        const fromP = startP || endP || 5;
        const idx = allPeriodsOrder.indexOf(fromP);
        targetPeriods = (idx >= 0) ? allPeriodsOrder.slice(idx) : [5, 6, 7, '종'];
      } else if (cat === '결과') {
        if (startP && endP) {
          const sIdx = allPeriodsOrder.indexOf(startP);
          const eIdx = allPeriodsOrder.indexOf(endP);
          if (sIdx >= 0 && eIdx >= 0 && sIdx <= eIdx) {
            targetPeriods = allPeriodsOrder.slice(sIdx, eIdx + 1);
          } else {
            targetPeriods = [startP];
          }
        } else if (startP) {
          targetPeriods = [startP];
        } else if (endP) {
          targetPeriods = [endP];
        } else {
          targetPeriods = [1];
        }
      } else {
        targetPeriods = ['조', 1, 2, 3, 4, 5, 6, 7, '종'];
      }

      dates.forEach(dStr => {
        targetPeriods.forEach(p => {
          const key = `${dStr}_${p}_${studentId}`;
          map.set(key, {
            studentId,
            dateStr: dStr,
            period: p,
            rawStatus: statusInfo.rawStatus,
            fullStatus: statusInfo.fullStatus,
            category: statusInfo.category,
            record: r
          });
        });
      });
    });

    return map;
  },

  getEffectiveStudentPeriodStatus(student, dayOfWeek, periodNum, dateStr = null, showSpecialStudent = false, overridesMap = null, registryMap = null) {
    const def = this.getStudentPeriodStatus(student, dayOfWeek, periodNum, dateStr, showSpecialStudent);
    const key = `${dateStr}_${periodNum}_${student?.studentId || ''}`;

    // 1순위: [대장 우선 원칙] '대장' 시트에 접수·결재된 공식 결석계가 있는 경우 (최우선 확정)
    if (registryMap && student && registryMap.has(key)) {
      const regRec = registryMap.get(key);
      const rawStatus = regRec.rawStatus || this.getRegistryFullStatus(regRec.record).rawStatus;
      const fullStatus = regRec.fullStatus || this.getRegistryFullStatus(regRec.record).fullStatus;
      const displayText = this.getStatusDisplayText(rawStatus);
      const remarkText = this.getStatusRemarkText(rawStatus);
      const cat = regRec.category || this.getCategoryFromRawStatus(rawStatus);

      // 상충(Conflict) 감지: 현장 수업 '출결기록' 시트에 다른 상태가 입력되어 있는가?
      let hasConflict = false;
      let conflictOverrideStatus = '';
      if (overridesMap && overridesMap.has(key)) {
        const ovRec = overridesMap.get(key);
        const ovStatus = (ovRec.status || '').trim();
        if (ovStatus && !this.isStatusEquivalent(ovStatus, rawStatus) && ovStatus !== '출석') {
          hasConflict = true;
          conflictOverrideStatus = ovStatus;
        }
      }

      return {
        text: displayText,
        rawStatus,
        fullStatus,
        remarkText,
        isShaded: true,
        is50Dark: false,
        isPresent: false,
        category: cat,
        isOverridden: true,
        isRegistryPriority: true,      // 대장 우선 승인 플래그
        hasConflict,                  // 현장 기록과의 상충 발생 여부
        conflictOverrideStatus,       // 교과교사가 체크했던 현장 기록
        registryRecord: regRec.record, // 대장 공식 결석계 객체
        docSubmitted: true            // 증빙서류 확인 완료
      };
    }

    // 2순위: '출결기록' 시트의 현장 실시간 오버라이드
    if (overridesMap && student && overridesMap.has(key)) {
      const rec = overridesMap.get(key);
      const rawStatus = (rec.status || '').trim();

      if (this.isStatusEquivalent(rawStatus, def.text)) {
        return { ...def, rawStatus: def.text, remarkText: '', isOverridden: false, isRegistryPriority: false, hasConflict: false, docSubmitted: false };
      }

      if (!rawStatus || rawStatus === '출석') {
        return { text: '', rawStatus: '', remarkText: '', isShaded: false, is50Dark: false, isPresent: true, category: 'present', isOverridden: true, isRegistryPriority: false, hasConflict: false };
      }
      const displayText = this.getStatusDisplayText(rawStatus);
      const remarkText = this.getStatusRemarkText(rawStatus);
      const cat = this.getCategoryFromRawStatus(rawStatus);
      const isPendingMissing = this.isPendingMissingAttendanceStatus(rawStatus);

      return {
        text: displayText,
        rawStatus,
        remarkText,
        isShaded: true,
        is50Dark: false,
        isPresent: false,
        isPendingMissing,
        category: cat,
        isOverridden: true,
        isRegistryPriority: false,
        hasConflict: false,
        docSubmitted: !!rec.docSubmitted
      };
    }

    // 3순위: 기본 원천 시간표 상태
    return { ...def, rawStatus: def.text, remarkText: '', isOverridden: false, isRegistryPriority: false, hasConflict: false, docSubmitted: false };
  },

  analyzeDailyAttendance(student, dayOfWeek, dateStr, overridesMap = null, showSpecialStudent = false, registryMap = null, holidaysMap = null) {
    if (!this.isStudentEnrolledOnDate(student, dateStr)) {
      return {
        isNormal: false,
        isExcluded: true,
        isAbsence: false,
        isLate: false,
        isEarlyLeave: false,
        isClassSkipped: false,
        summary: '',
        sessions: []
      };
    }
    const stGrade = holidaysMap ? this.getStudentGrade(student) : null;
    if (holidaysMap && this.isNonSchoolHoliday(holidaysMap, dateStr, stGrade)) {
      return {
        isNormal: true,
        isHoliday: true,
        isAbsence: false,
        isLate: false,
        isEarlyLeave: false,
        isClassSkipped: false,
        summary: '',
        sessions: []
      };
    }
    const maxPeriod = AcademicConfig.periodsPerDay[dayOfWeek] || 6;
    const periods = ['조'];
    for (let p = 1; p <= maxPeriod; p++) periods.push(p);
    periods.push('종');

    // F열 X(수업 없음) 등으로 취소된 교시는 일별 출결 집계 대상 교시에서 제외
    const activePeriods = holidaysMap
      ? periods.filter(p => !this.isPeriodCancelled(holidaysMap, dateStr, p, stGrade))
      : periods;

    if (activePeriods.length === 0) {
      return {
        isNormal: true,
        isAbsence: false,
        isLate: false,
        isEarlyLeave: false,
        isClassSkipped: false,
        summary: '',
        sessions: []
      };
    }

    const sessionResults = activePeriods.map(p => {
      const st = this.getEffectiveStudentPeriodStatus(student, dayOfWeek, p, dateStr, showSpecialStudent, overridesMap, registryMap);
      const isPendingMissing = this.isPendingMissingAttendanceStatus(st.rawStatus || st.text);
      return {
        period: p,
        isPresent: st.isPresent,
        isPendingMissing,
        rawStatus: st.rawStatus || st.text,
        category: st.category || 'present'
      };
    });
    const hasPendingMissing = sessionResults.some(s => s.isPendingMissing);
    // 출결구분·사유 미입력('미(미입력)') 교시는 일별·월별 통계 집계에서 제외
    const statsSessions = sessionResults.filter(s => !s.isPendingMissing);
    const absentSessions = statsSessions.filter(s => !s.isPresent);
    const totalCount = statsSessions.length;

    // 1. All countable sessions present (or none)
    if (totalCount === 0 || absentSessions.length === 0) {
      return {
        isNormal: true,
        hasPendingMissing,
        isAbsence: false,
        isLate: false,
        isEarlyLeave: false,
        isClassSkipped: false,
        summary: '',
        sessions: sessionResults
      };
    }

    // Helper: find main reason keyword
    const getMainReason = (list) => {
      const counts = {};
      list.forEach(s => {
        const r = this.getShortReasonText(s.rawStatus) || s.rawStatus || '기';
        counts[r] = (counts[r] || 0) + 1;
      });
      return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || '';
    };

    // 0. NEIS 업로드에서 저장한 일일 공식 구분(지각·조퇴·결과·결석)이 있으면 교시 표기와 무관하게 해당 구분을 우선 적용
    const hasRegistryOverride = !!(registryMap instanceof Map && student?.studentId && activePeriods.some(p => registryMap.has(`${dateStr}_${p}_${student.studentId}`)));
    const neisCatRec = (!hasRegistryOverride && overridesMap instanceof Map && student?.studentId)
      ? overridesMap.get(`${dateStr}_구분_${student.studentId}`)
      : null;
    const neisKinds = neisCatRec ? this.extractNeisAttendanceKinds(neisCatRec.status) : [];
    const mainAbsentReason = getMainReason(absentSessions);

    if (neisKinds.length > 0) {
      if (neisKinds.includes('결석')) {
        return {
          isNormal: false,
          hasPendingMissing,
          isAbsence: true,
          isLate: false,
          isEarlyLeave: false,
          isClassSkipped: false,
          absenceReason: mainAbsentReason,
          summary: `결석(${mainAbsentReason})`,
          sessions: sessionResults
        };
      }

      if (neisKinds.length === 1 || absentSessions.length === totalCount) {
        const isLate = neisKinds.includes('지각');
        const isEarlyLeave = neisKinds.includes('조퇴');
        const isClassSkipped = neisKinds.includes('결과');
        const lateReason = isLate ? mainAbsentReason : '';
        const earlyLeaveReason = isEarlyLeave ? mainAbsentReason : '';
        const skipReason = isClassSkipped ? mainAbsentReason : '';
        const skipPeriods = isClassSkipped ? absentSessions.map(s => s.period).join(',') : '';

        const parts = [];
        if (isLate) parts.push(`지각(${lateReason})`);
        if (isEarlyLeave) parts.push(`조퇴(${earlyLeaveReason})`);
        if (isClassSkipped) parts.push(`결과(${skipReason} ${skipPeriods}T)`);

        return {
          isNormal: false,
          hasPendingMissing,
          isAbsence: false,
          isLate,
          isEarlyLeave,
          isClassSkipped,
          lateReason,
          earlyLeaveReason,
          skipReason,
          summary: parts.join('·'),
          sessions: sessionResults
        };
      }
    }

    // 2. Full Day Absence: ALL countable sessions are absent
    if (absentSessions.length === totalCount) {
      const mainReason = mainAbsentReason;
      return {
        isNormal: false,
        hasPendingMissing,
        isAbsence: true,
        isLate: false,
        isEarlyLeave: false,
        isClassSkipped: false,
        absenceReason: mainReason,
        summary: `결석(${mainReason})`,
        sessions: sessionResults
      };
    }

    // 3. Partial Attendance: classify into 지각, 조퇴, 결과
    let firstPresentIdx = -1;
    let lastPresentIdx = -1;

    for (let i = 0; i < totalCount; i++) {
      if (statsSessions[i].isPresent) {
        if (firstPresentIdx === -1) firstPresentIdx = i;
        lastPresentIdx = i;
      }
    }

    // 지각: starting sessions up to first present are absent
    const isLate = (firstPresentIdx > 0) || neisKinds.includes('지각');
    const lateSessions = firstPresentIdx > 0 ? statsSessions.slice(0, firstPresentIdx) : [];
    const lateReason = isLate ? (lateSessions.length > 0 ? getMainReason(lateSessions) : mainAbsentReason) : '';

    // 조퇴: sessions after last present up to end are absent
    const isEarlyLeave = (lastPresentIdx < totalCount - 1) || neisKinds.includes('조퇴');
    const earlyLeaveSessions = lastPresentIdx < totalCount - 1 ? statsSessions.slice(lastPresentIdx + 1) : [];
    const earlyLeaveReason = isEarlyLeave ? (earlyLeaveSessions.length > 0 ? getMainReason(earlyLeaveSessions) : mainAbsentReason) : '';

    // 결과: middle sessions between first present and last present that are absent
    const skippedSessions = [];
    if (firstPresentIdx !== -1 && lastPresentIdx !== -1) {
      for (let i = firstPresentIdx + 1; i < lastPresentIdx; i++) {
        if (!statsSessions[i].isPresent) {
          skippedSessions.push(statsSessions[i]);
        }
      }
    }
    const isClassSkipped = skippedSessions.length > 0 || neisKinds.includes('결과');
    const skipReason = isClassSkipped ? (skippedSessions.length > 0 ? getMainReason(skippedSessions) : mainAbsentReason) : '';
    const skipPeriods = (skippedSessions.length > 0 ? skippedSessions : (isClassSkipped ? absentSessions : [])).map(s => s.period).join(',');

    // Formulate concise summary text
    const parts = [];
    if (isLate) parts.push(`지각(${lateReason})`);
    if (isEarlyLeave) parts.push(`조퇴(${earlyLeaveReason})`);
    if (isClassSkipped) parts.push(`결과(${skipReason} ${skipPeriods}T)`);

    return {
      isNormal: false,
      hasPendingMissing,
      isAbsence: false,
      isLate,
      isEarlyLeave,
      isClassSkipped,
      lateReason,
      earlyLeaveReason,
      skipReason,
      summary: parts.join('·'),
      sessions: sessionResults
    };
  },

  /**
   * 특정 반·주차(days) 내 '미(미입력)'(출결구분·사유 모두 미입력) 항목 수집
   */
  collectHomeroomPendingMissing(students = [], days = [], holidaysMap = null, overridesMap = null, registryMap = null, showSpecialStudents = false) {
    const items = [];
    if (!overridesMap || !students?.length || !days?.length) return items;

    days.forEach(d => {
      if (!d || !d.dateStr) return;
      const maxP = AcademicConfig.periodsPerDay[d.dayOfWeek] || 6;
      const periods = ['조'];
      for (let p = 1; p <= maxP; p++) periods.push(p);
      periods.push('종');

      students.forEach(st => {
        if (!this.isStudentEnrolledOnDate(st, d.dateStr)) return;
        const stGrade = holidaysMap ? this.getStudentGrade(st) : null;
        if (holidaysMap && this.isNonSchoolHoliday(holidaysMap, d.dateStr, stGrade)) return;

        const missingPeriods = [];
        periods.forEach(p => {
          if (holidaysMap && this.isPeriodCancelled(holidaysMap, d.dateStr, p, stGrade)) return;
          const eff = this.getEffectiveStudentPeriodStatus(st, d.dayOfWeek, p, d.dateStr, showSpecialStudents, overridesMap, registryMap);
          if (eff && eff.isPendingMissing) {
            missingPeriods.push(p);
          }
        });

        if (missingPeriods.length > 0) {
          items.push({
            date: d.dateStr,
            dayOfWeek: d.dayOfWeek,
            label: d.displayDate || d.label || d.dateStr.slice(5),
            studentId: st.studentId,
            num: st.num,
            name: st.name,
            periods: missingPeriods
          });
        }
      });
    });

    return items;
  },

  getShortReasonText(rawStatus) {
    if (!rawStatus) return '';
    const s = String(rawStatus).trim();
    if (s.includes('체험')) return '체험';
    if (s.includes('경조사')) return '경조사';
    if (s.includes('전염병')) return '전염병';
    if (s.includes('생리')) return '생리';
    if (s.includes('병')) return '병';
    if (s.includes('기')) return '기';
    if (s.includes('인')) return '인';
    return s;
  },

  /**
   * Convert daily attendance analysis into an official Absence Report record object
   */
  createAbsenceReportFromRollbook(student, dayOfWeek, dateStr, overridesMap = null, holidaysMap = null) {
    const analysis = this.analyzeDailyAttendance(student, dayOfWeek, dateStr, overridesMap, false, null, holidaysMap);
    if (analysis.isNormal) {
      return null;
    }

    let cat = '결석';
    let rawReason = '';
    let startPeriod = '';
    let endPeriod = '';

    if (analysis.isAbsence) {
      cat = '결석';
      rawReason = analysis.absenceReason;
      startPeriod = 1;
      const numPeriods = analysis.sessions.filter(s => typeof s.period === 'number');
      endPeriod = numPeriods.length > 0 ? numPeriods[numPeriods.length - 1].period : '';
    } else if (analysis.isLate) {
      cat = '지각';
      rawReason = analysis.lateReason;
      const lateSessions = analysis.sessions.filter(s => !s.isPresent && typeof s.period === 'number');
      if (lateSessions.length > 0) {
        startPeriod = lateSessions[0].period;
        endPeriod = lateSessions[lateSessions.length - 1].period;
      }
    } else if (analysis.isEarlyLeave) {
      cat = '조퇴';
      rawReason = analysis.earlyLeaveReason;
      const earlySessions = analysis.sessions.filter(s => !s.isPresent && typeof s.period === 'number');
      if (earlySessions.length > 0) {
        startPeriod = earlySessions[0].period;
        endPeriod = earlySessions[earlySessions.length - 1].period;
      }
    } else if (analysis.isClassSkipped) {
      cat = '결과';
      rawReason = analysis.skipReason;
      const skipSessions = analysis.sessions.filter(s => !s.isPresent && typeof s.period === 'number');
      if (skipSessions.length > 0) {
        startPeriod = skipSessions[0].period;
        endPeriod = skipSessions[skipSessions.length - 1].period;
      }
    }

    // Type & subType mapping
    let type = '질병';
    let subType = '';
    let reasonText = '';

    const r = (rawReason || '').trim();
    if (r === '병' || r.includes('질병') || r.includes('감기') || r.includes('병원')) {
      type = '질병';
      reasonText = '질병으로 인한 근태 (치료 및 안정)';
    } else if (r.includes('생리')) {
      type = '생리통';
      subType = '생리통';
      reasonText = '생리통으로 인한 안정';
    } else if (r.includes('체험')) {
      type = '출석인정';
      subType = '교외체험학습';
      reasonText = '학교장 허가 교외체험학습 참여';
    } else if (r.includes('경조사')) {
      type = '출석인정';
      subType = '경조사';
      reasonText = '가족 경조사 참석';
    } else if (r.includes('전염병') || r.includes('격리') || r.includes('코로나') || r.includes('독감')) {
      type = '출석인정';
      subType = '전염병';
      reasonText = '법정 전염병 격리 치료';
    } else if (r.startsWith('인')) {
      type = '출석인정';
      subType = '출석인정';
      reasonText = '출석인정 사유 발생';
    } else if (r === '기' || r.includes('기타')) {
      type = '기타';
      reasonText = '개인 사정으로 인한 사유';
    } else {
      type = '질병';
      reasonText = r || '건강상의 사유로 인한 근태';
    }

    return {
      grade: '3',
      ban: student.ban,
      num: student.num,
      name: student.name,
      studentId: student.studentId,
      cat,
      type,
      subType,
      startDate: dateStr,
      endDate: dateStr,
      startPeriod,
      endPeriod,
      totalDays: '1일간',
      reason: reasonText,
      parentName: '학부모',
      writeDate: dateStr,
      studentSigUrl: '',
      parentSigUrl: '',
      printedAt: ''
    };
  },

  /**
   * Find contiguous streak of school days with the same absence reason/situation,
   * skipping weekends and full-day holidays/events.
   * Smartly bundles consecutive absence days within the week (and extends across weekends if overrides exist).
   * @param {Object} student
   * @param {string} targetDateStr 'YYYY-MM-DD'
   * @param {Map} overridesMap
   * @param {Object} holidaysMap
   * @param {number} maxDays Max consecutive school days to bundle (default 5 days = 1 school week)
   * @returns {Object|null}
   */
  findContiguousAbsenceRange(student, targetDateStr, overridesMap = null, holidaysMap = null, maxDays = 5) {
    if (!student || !targetDateStr) return null;

    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const dObj = new Date(targetDateStr + 'T12:00:00');
    const targetDayOfWeek = isNaN(dObj.getDay()) ? '월' : dayNames[dObj.getDay()];

    const baseReport = this.createAbsenceReportFromRollbook(student, targetDayOfWeek, targetDateStr, overridesMap, holidaysMap);
    if (!baseReport) return null;

    const isMatch = (rep) => {
      if (!rep) return false;
      return rep.cat === baseReport.cat &&
             rep.type === baseReport.type &&
             (rep.subType || '') === (baseReport.subType || '');
    };

    const isWeekend = (dStr) => {
      const d = new Date(dStr + 'T12:00:00');
      const day = d.getDay();
      return day === 0 || day === 6;
    };

    const stGrade = this.getStudentGrade(student);
    const isHoliday = (dStr) => {
      return this.isNonSchoolHoliday(holidaysMap, dStr, stGrade);
    };

    const shiftDate = (dStr, deltaDays) => {
      const d = new Date(dStr + 'T12:00:00');
      d.setDate(d.getDate() + deltaDays);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const getDayOfWeek = (dStr) => {
      const d = new Date(dStr + 'T12:00:00');
      return isNaN(d.getDay()) ? '' : dayNames[d.getDay()];
    };

    // Calculate current week boundaries (Monday ~ Friday)
    const targetDay = dObj.getDay();
    const diffToMon = (targetDay === 0 ? -6 : 1 - targetDay);
    const monStr = shiftDate(targetDateStr, diffToMon);
    const friStr = shiftDate(monStr, 4);

    const matchedSchoolDays = [targetDateStr];

    // 1. Scan backwards
    let curr = targetDateStr;
    while (matchedSchoolDays.length < maxDays) {
      curr = shiftDate(curr, -1);
      if (isWeekend(curr) || isHoliday(curr)) {
        continue;
      }
      // If crossing into previous week, only continue if there is an explicit override
      if (curr < monStr) {
        const hasOverride = overridesMap && Array.from(overridesMap.keys()).some(k => k.startsWith(curr + '_') && k.endsWith('_' + student.studentId));
        if (!hasOverride) break;
      }

      const dow = getDayOfWeek(curr);
      if (!dow || dow === '토' || dow === '일') continue;

      const rep = this.createAbsenceReportFromRollbook(student, dow, curr, overridesMap, holidaysMap);
      if (isMatch(rep)) {
        matchedSchoolDays.unshift(curr);
      } else {
        break;
      }
    }

    // 2. Scan forwards
    curr = targetDateStr;
    while (matchedSchoolDays.length < maxDays) {
      curr = shiftDate(curr, 1);
      if (isWeekend(curr) || isHoliday(curr)) {
        continue;
      }
      // If crossing into next week, only continue if there is an explicit override
      if (curr > friStr) {
        const hasOverride = overridesMap && Array.from(overridesMap.keys()).some(k => k.startsWith(curr + '_') && k.endsWith('_' + student.studentId));
        if (!hasOverride) break;
      }

      const dow = getDayOfWeek(curr);
      if (!dow || dow === '토' || dow === '일') continue;

      const rep = this.createAbsenceReportFromRollbook(student, dow, curr, overridesMap, holidaysMap);
      if (isMatch(rep)) {
        matchedSchoolDays.push(curr);
      } else {
        break;
      }
    }

    const startDate = matchedSchoolDays[0];
    const endDate = matchedSchoolDays[matchedSchoolDays.length - 1];
    const schoolDaysCount = matchedSchoolDays.length;
    const totalDays = `${schoolDaysCount}일간`;

    return {
      ...baseReport,
      startDate,
      endDate,
      totalDays,
      schoolDaysCount,
      schoolDays: matchedSchoolDays
    };
  },

  /**
   * @param {Object} student
   * @param {string} dayOfWeek '월' | '화' | '수' | '목' | '금'
   * @param {number|string} periodOrSession 1 to 7, or '조', '종'
   * @param {string} dateStr 'YYYY-MM-DD'
   * @param {boolean} showSpecialStudent Whether to show special student marks
   */
  getStudentPeriodStatus(student, dayOfWeek, periodOrSession, dateStr = null, showSpecialStudent = false) {
    if (!student) return { text: '', isShaded: false, is50Dark: false, isPresent: true, category: 'present' };
    const pRemark = student.pRemark || '';

    // 1. 학적변동(자퇴/전출/유예/전입전) 또는 단순 위탁 -> 50% dark shading, not present
    if (!this.isStudentEnrolledOnDate(student, dateStr)) {
      return { text: pRemark || '제외', isShaded: true, is50Dark: true, isPresent: false, category: 'drop', isExcludedByEnrollment: true };
    }
    if (this.hasStudentMark(student, '위탁', dateStr)) {
      return { text: Array.isArray(student.notes) ? '위탁' : pRemark, isShaded: true, is50Dark: true, isPresent: false, category: 'drop' };
    }

    // 1-1. 출결특기사항(개인별)의 출석정지·가정학습(징계·분리)·학업중단숙려제 기간 → 미인정 또는 출석인정 예정
    //      (출결기록·대장이 있으면 getEffectiveStudentPeriodStatus 에서 그 기록이 우선)
    const susp = dateStr ? this.getSuspensionNoteOn(student, dateStr) : null;
    if (susp) {
      return susp.approved
        ? { text: this.getStatusDisplayText('인(공결)') || '공', isShaded: true, is50Dark: false, isPresent: false, category: 'gonggyeol', isNoteScheduled: true, suspensionKind: susp.kind }
        : { text: '미', isShaded: true, is50Dark: false, isPresent: false, category: 'miinjeong', isNoteScheduled: true, suspensionKind: susp.kind };
    }

    // 2. 특수 -> '특' (10% tint) (showSpecialStudent가 true일 때만 '특'으로 표시)
    //    특수학급 시간표에 그 교시 수업이 있으면 수업 장소('전1')로 표시하고 출석한 것으로 봄
    //    (선택과목 출석부는 specialLong '전환1(국어)' 를 씀)
    if (showSpecialStudent && this.hasStudentMark(student, '특수', dateStr)) {
      const slot = (typeof periodOrSession === 'number' || periodOrSession === '조' || periodOrSession === '종')
        ? this.getSpecialClassSlot(student, dayOfWeek, periodOrSession, dateStr) : null;
      if (slot && slot.regular) {
        // 정규수업 → 아래 일반 판정으로 (파스·순회·현체 등은 그대로 적용)
      } else if (!slot && typeof periodOrSession === 'number' && this.isChangchePeriod(student, dayOfWeek, periodOrSession, dateStr)) {
        // 창체(자율·동아리·봉사·진로) 시간: 특수학급 시간표에 따로 넣지 않았으면 원적학급으로 배치 (일반 학생처럼)
      } else if (slot) {
        return { text: slot.short, specialLong: slot.long, specialSlot: slot, isShaded: true, is50Dark: false, isPresent: true, category: 'special' };
      } else {
        return { text: '특', isShaded: true, is50Dark: false, isPresent: false, category: 'special' };
      }
    }

    // 3. 파스 -> '파' (10% tint) - 참여 기간(특기사항이 없으면 학교 운영 기간) 중에만 적용
    if (this.hasStudentMark(student, '파스', dateStr)) {
      return { text: '파', isShaded: true, is50Dark: false, isPresent: false, category: 'special' };
    }

    // 4. 순회 -> '순' (10% tint)
    if (this.hasStudentMark(student, '순회', dateStr)) {
      return { text: '순', isShaded: true, is50Dark: false, isPresent: false, category: 'special' };
    }

    // 4-1. 개인별 특기사항의 현체·학교행사 기간 (출결기록·대장이 있으면 getEffectiveStudentPeriodStatus 에서 그 기록이 우선)
    if (dateStr && this.hasStudentMark(student, '현체', dateStr)) {
      return { text: '체', isShaded: true, is50Dark: false, isPresent: false, category: 'cheheom', isNoteScheduled: true };
    }
    if (dateStr && this.hasStudentMark(student, '학교행사', dateStr)) {
      return { text: this.getStatusDisplayText('인(공결)') || '공', isShaded: true, is50Dark: false, isPresent: false, category: 'gonggyeol', isNoteScheduled: true };
    }

    // 5. Weekly recurring absence/early departure ('출결사항' 시트 / 개인별 특기사항 정기출결)
    const att = this.getWeeklyAttOn(student, dayOfWeek, dateStr);
    if (att && att.type) {
      const type = att.type.trim();
      const time = (att.time || '').trim();
      const pMatch = time.match(/(\d)교시/);

      let isApplicable = false;
      const isFullDay = time.includes('결석') || !time;
      const isLateTime = time.includes('지각');

      if (periodOrSession === '조') {
        // '결석'이거나 '지각'인 경우 조회 불참
        isApplicable = isFullDay || isLateTime;
      } else if (periodOrSession === '종') {
        // '결석'이거나 N교시 조퇴인 경우 종례 불참 (지각인 경우는 종례 참석)
        isApplicable = isFullDay || (!!pMatch && !isLateTime);
      } else {
        // 일반 교시 (1~7)
        const pNum = typeof periodOrSession === 'number' ? periodOrSession : parseInt(periodOrSession, 10);
        if (isFullDay) {
          isApplicable = true;
        } else if (isLateTime && pMatch) {
          isApplicable = pNum < parseInt(pMatch[1], 10);
        } else if (pMatch) {
          isApplicable = pNum >= parseInt(pMatch[1], 10);
        }
      }

      if (isApplicable) {
        // 출석인정(생결)
        if (type.includes('생결') || type.includes('생리')) {
          return { text: '생', isShaded: true, is50Dark: false, isPresent: false, category: 'saenggyeol' };
        }
        // 출석인정(체험)
        if (type.includes('체험')) {
          return { text: '체', isShaded: true, is50Dark: false, isPresent: false, category: 'cheheom' };
        }
        // 질병
        if (type.includes('질병') || type.includes('병결') || type.includes('병')) {
          return { text: '병', isShaded: true, is50Dark: false, isPresent: false, category: 'jilbyeong' };
        }
        // 기타
        if (type.includes('기타')) {
          return { text: '기', isShaded: true, is50Dark: false, isPresent: false, category: 'gita' };
        }
        // 미인정
        if (type.includes('미인정') || type.includes('무단')) {
          return { text: '미', isShaded: true, is50Dark: false, isPresent: false, category: 'miinjeong' };
        }
        // 기타 출석인정 / 공결
        if (type.includes('인정') || type.includes('공결')) {
          return { text: '인', isShaded: true, is50Dark: false, isPresent: false, category: 'saenggyeol' };
        }
      }
    }

    // Check pRemark for attendance keywords if not in weeklyAtt
    if (pRemark.includes('생결') || pRemark.includes('생리')) {
      return { text: '생', isShaded: true, is50Dark: false, isPresent: false, category: 'saenggyeol' };
    }
    if (pRemark.includes('체험')) {
      return { text: '체', isShaded: true, is50Dark: false, isPresent: false, category: 'cheheom' };
    }
    if (pRemark.includes('기타')) {
      return { text: '기', isShaded: true, is50Dark: false, isPresent: false, category: 'gita' };
    }

    // Default: Regular student present (blank box for pen checking)
    return { text: '', isShaded: false, is50Dark: false, isPresent: true, category: 'present' };
  },

  /**
   * Filter remark text based on operational date (e.g. hide '파스' outside PASS operating period)
   * and special student display toggle
   * @param {string} pRemark
   * @param {string|Object|Array} dateOrDays - 'YYYY-MM-DD', dayInfo object, or array of days
   * @param {boolean} showSpecialStudent - Whether to display '특수' mark in remarks
   */
  getDisplayRemark(pRemark, dateOrDays, showSpecialStudent = false, student = null) {
    // 새 방식 학생: 그 날짜(들)에 걸린 특기사항으로 비고를 만듦
    if (student && Array.isArray(student.notes)) return this._remarkFromNotesOn(student, dateOrDays, showSpecialStudent);
    if (!pRemark) return '';
    let result = pRemark;

    // 특수학생 표시 토글이 OFF(false)인 경우 '특수' 문구 제거
    if (!showSpecialStudent && result.includes('특수')) {
      result = result
        .replace(/특수/g, '')
        .replace(/^[,\s/]+|[,\s/]+$/g, '')
        .trim();
    }

    if (!dateOrDays) return result;
    let isPassActive = false;
    if (Array.isArray(dateOrDays)) {
      isPassActive = dateOrDays.some(d => {
        const dStr = typeof d === 'string' ? d : (d && d.dateStr);
        return dStr && dStr >= AcademicConfig.passStartDate && dStr <= AcademicConfig.passEndDate;
      });
    } else {
      const dStr = typeof dateOrDays === 'string' ? dateOrDays : (dateOrDays && dateOrDays.dateStr);
      isPassActive = dStr && dStr >= AcademicConfig.passStartDate && dStr <= AcademicConfig.passEndDate;
    }
    if (!isPassActive && (result.includes('파스') || result.includes('패스'))) {
      result = result
        .replace(/파스|패스/g, '')
        .replace(/^[,\s/]+|[,\s/]+$/g, '')
        .trim();
    }
    return result;
  },

  /**
   * 선택과목 출석부 비고란용 4글자 핵심단어 추출
   * - 복잡한 복합 사유 또는 4글자 초과 시 '원적참조' 반환
   */
  formatMovingRemark(baseRemark = '', periodStatusRemark = '', dailyReason = '') {
    const rawReason = String(dailyReason || periodStatusRemark || '').trim();
    const cleanBase = String(baseRemark || '').trim();

    if (!rawReason) {
      if (!cleanBase) return '';
      return cleanBase.length <= 4 ? cleanBase : '원적참조';
    }

    // 복합 출결(예: '질병 지각 후 질병 조퇴(아토피)')은 즉시 원적참조
    const actionMatches = rawReason.match(/결석|지각|조퇴|결과/g) || [];
    if (actionMatches.length >= 2 || /후\s/.test(rawReason)) {
      return '원적참조';
    }

    // 핵심 키워드 매칭 (최대 4글자)
    const keywordRules = [
      [/생리/, '생리통'],
      [/체험/, '체험학습'],
      [/경조사/, '경조사'],
      [/전염병|감염병/, '전염병'],
      [/독감/, '독감'],
      [/코로나/, '코로나'],
      [/골절/, '골절'],
      [/태만/, '태만'],
      [/늦잠/, '늦잠'],
      [/감기/, '감기'],
      [/몸살/, '몸살'],
      [/복통/, '복통'],
      [/두통/, '두통'],
      [/치과/, '치과'],
      [/병원|진료|외래/, '병원진료'],
      [/대회/, '대회참가'],
      [/면접/, '면접'],
      [/논술/, '논술'],
      [/실기/, '실기']
    ];
    for (const [regex, shortWord] of keywordRules) {
      if (regex.test(rawReason)) return shortWord;
    }

    // 괄호 부가설명 및 앞쪽 출결구분 접두어 제거 후 4글자 이하이면 사용
    let core = rawReason
      .replace(/\([^)]*\)/g, '')
      .replace(/^(질병|병결|병지각|병조퇴|병결과|인정|미인정|기타|결석|지각|조퇴|결과|병|인|미|기)\s*[·,/\-]?\s*/g, '')
      .replace(/[·,\s]+/g, '')
      .trim();

    if (core && core.length <= 4) {
      return core;
    }
    return '원적참조';
  },

  /**
   * Get effective display remark
   */
  getEffectiveDisplayRemark(pRemark, studentId, dateOrDays, overridesMap = null, showSpecialStudent = false, student = null, registryMap = null) {
    const base = this.getDisplayRemark(pRemark, dateOrDays, showSpecialStudent, student);
    if (!studentId || !dateOrDays) return base;

    const dayList = Array.isArray(dateOrDays)
      ? dateOrDays
      : [dateOrDays];

    const extraRemarks = new Set();

    dayList.forEach(dayItem => {
      const dStr = typeof dayItem === 'string' ? dayItem : (dayItem && dayItem.dateStr);
      const dayOfWeek = (dayItem && dayItem.dayOfWeek) || (dStr ? AcademicConfig.getDayOfWeek(dStr) : '');
      if (!dStr) return;

      // Check session-level overrides for remark text ('생리', '체험', '경조사', '전염병')
      if (overridesMap) {
        const checkPeriods = ['조', 1, 2, 3, 4, 5, 6, 7, '종'];
        checkPeriods.forEach(p => {
          const key = `${dStr}_${p}_${studentId}`;
          if (overridesMap.has(key)) {
            const rec = overridesMap.get(key);
            const rText = this.getStatusRemarkText(rec.status);
            if (rText) extraRemarks.add(rText);
          }
        });
      }

      // Check registryMap for official approved absence remarks
      if (registryMap) {
        const checkPeriods = ['조', 1, 2, 3, 4, 5, 6, 7, '종'];
        checkPeriods.forEach(p => {
          const key = `${dStr}_${p}_${studentId}`;
          if (registryMap.has(key)) {
            const regRec = registryMap.get(key);
            const rText = this.getStatusRemarkText(regRec.rawStatus);
            if (rText) extraRemarks.add(rText);
          }
        });
      }

      // Check weekly recurring attendance for remark text ('생리', '체험', '경조사', '전염병')
      if (student && dayOfWeek) {
        const att = this.getWeeklyAttOn(student, dayOfWeek, dStr);
        if (att && att.type) {
          const rText = this.getStatusRemarkText(att.type);
          if (rText) extraRemarks.add(rText);
        }
      }
    });

    const extraList = Array.from(extraRemarks).filter(r => !base.includes(r));
    if (extraList.length > 0) {
      const extraStr = extraList.join(', ');
      return base ? `${base}, ${extraStr}` : extraStr;
    }

    return base;
  },
  /**
   * Check if a student is eligible for lunch on a specific day
   */
  isStudentEatingLunch(student, dayOfWeek, dateStr = null) {
    if (!this.isStudentEnrolledOnDate(student, dateStr)) {
      return false;
    }

    // 순회, 위탁 -> Always excluded from lunch
    if (this.hasStudentMark(student, '순회', dateStr) || this.hasStudentMark(student, '위탁', dateStr)) {
      return false;
    }

    const att = this.getWeeklyAttOn(student, dayOfWeek, dateStr);
    // If lunch is explicitly 'X', excluded regardless of absence type
    if (att && att.lunch && att.lunch.trim().toUpperCase() === 'X') {
      return false;
    }

    // 파스, 특수 -> included unless lunch is 'X'
    // General student -> included unless lunch is 'X'
    return true;
  },

  _calcRosterAttendanceStats(studentsList, dayOfWeek, periodNum, dateStr, overridesMap = null, registryMap = null) {
    let expectedAttendance = 0;
    let inRoomAttendance = 0;   // 실제 교실에 있어야 하는 학생 (특수학급·파스·순회·위탁 등 교실 밖 제외)
    const stats = {
      saenggyeol: 0, // 인정(생리)
      cheheom: 0,    // 인정(체험)
      gyeongjosa: 0, // 인정(경조사)
      jeonyeom: 0,   // 인정(전염병)
      jilbyeong: 0,  // 질병
      gita: 0,       // 기타
      miinjeong: 0   // 미인정
    };

    (studentsList || []).forEach(st => {
      if (!this.isStudentEnrolledOnDate(st, dateStr)) return;
      const status = this.getEffectiveStudentPeriodStatus(st, dayOfWeek, periodNum, dateStr, false, overridesMap, registryMap);
      if (status.isPresent || this.isPendingMissingAttendanceStatus(status.rawStatus)) {
        expectedAttendance++;
        if (!this.isAwayFromRoom(st, dayOfWeek, periodNum, dateStr)) inRoomAttendance++;
      } else if (status.category && stats[status.category] !== undefined) {
        stats[status.category]++;
      }
    });

    return { expectedAttendance, inRoomAttendance, stats };
  },

  /**
   * 그 교시에 이 교실이 아닌 곳에 있는 학생인가
   *  - 특수: 특수학급 시간표의 전환1·전환2 등 (정규수업·창체는 교실에 있음, 시간표에 없으면 '특' = 특수학급)
   *  - 파스·순회·위탁·학적 제외
   */
  isAwayFromRoom(student, dayOfWeek, periodNum, dateStr) {
    const s = this.getStudentPeriodStatus(student, dayOfWeek, periodNum, dateStr, true);
    return s.category === 'special' || s.category === 'drop';
  },

  /**
   * Resolve period details for a classroom on a specific date:
   * Returns { subj, teacher, room, status: 'normal'|'homeroom'|'cancelled'|'swap'|'activity'|'event'|'holiday', activityTitle, eventName, students }
   */
  getRoomPeriodRoster(allStudents, roomName, dateStr, dayOfWeek, periodNum, holidaysMap, overridesMap = null, options = {}) {
    const roomGradeMatch = String(roomName || '').match(/^([1-3])-(\d+)$/);
    const roomGrade = roomGradeMatch ? roomGradeMatch[1] : null;
    const roomBan = roomGradeMatch ? parseInt(roomGradeMatch[2], 10) : NaN;
    const gradeCal = (roomGrade && holidaysMap?.byGrade && holidaysMap.byGrade[roomGrade]) ? holidaysMap.byGrade[roomGrade] : holidaysMap;
    const homeroomTeachers = options?.homeroomTeachers || null;
    const registryMap = options?.registryMap || null;

    const homeroomStudents = !isNaN(roomBan)
      ? (allStudents || []).filter(st => Number(st.ban) === roomBan && (!roomGrade || this.getStudentGrade(st) === roomGrade))
          .sort((a, b) => a.studentId.localeCompare(b.studentId))
      : [];

    const buildHomeroomPeriodRoster = ({ title = '', eventName = '', changcheCategory = '', isExam = false, scheduleKey = '', isSwap = false }) => {
      if (homeroomStudents.length === 0) {
        return {
          room: roomName,
          periodNum,
          status: 'homeroom',
          isHomeroom: true,
          title: title || '원적학급 수업',
          eventName,
          changcheCategory,
          isExam,
          scheduleKey,
          isSwap,
          students: []
        };
      }

      const defaultTeacher = this.resolveHomeroomTeacherName(roomName, homeroomTeachers);
      const isHomeroomOnlyActivity = !!changcheCategory || isExam || /모의평가|학력평가|예비소집|방학식|개학식|입학식|졸업식|종업식|촬영|가온제|체육|체험/.test(`${eventName} ${title}`);
      let subject = '';
      let teacher = '';

      if (!isHomeroomOnlyActivity) {
        const lookupKey = scheduleKey || `${dayOfWeek}${periodNum}`;
        const inRoomSlots = homeroomStudents
          .map(st => ({ st, slot: st.timetable?.[lookupKey] }))
          .filter(x => x.slot && x.slot.subj && x.slot.subj !== '-' && x.slot.room === roomName);
        const allBanSlots = inRoomSlots.length > 0
          ? inRoomSlots
          : homeroomStudents.map(st => ({ st, slot: st.timetable?.[lookupKey] })).filter(x => x.slot && x.slot.subj && x.slot.subj !== '-');

        const distinctPairs = new Map();
        allBanSlots.forEach(({ st, slot }) => {
          const full = slot.fullSubj || this.expandSubjectFullName(slot.subj, st.electiveSubjects);
          const tName = String(slot.teacher || '').trim();
          const key = `${full}|${tName}`;
          distinctPairs.set(key, { full, tName });
        });

        if (distinctPairs.size === 1) {
          const only = Array.from(distinctPairs.values())[0];
          subject = only.full;
          teacher = only.tName || defaultTeacher;
        }
      }

      if (!subject) {
        if (changcheCategory) {
          subject = changcheCategory.endsWith('활동') ? changcheCategory : `${changcheCategory}활동`;
        } else if (isExam) {
          subject = eventName ? `${eventName} (${title || '시험'})` : (title || '시험');
        } else {
          subject = eventName || title || '원적학급 수업';
        }
        teacher = defaultTeacher;
      }

      const { expectedAttendance, inRoomAttendance, stats } = this._calcRosterAttendanceStats(
        homeroomStudents, dayOfWeek, periodNum, dateStr, overridesMap, registryMap
      );

      return {
        room: roomName,
        periodNum,
        scheduleKey: scheduleKey || `${dayOfWeek}${periodNum}`,
        isSwap,
        isHomeroom: true,
        isExam,
        changcheCategory,
        eventName,
        title: title || subject,
        subject,
        teacher,
        status: 'homeroom',
        students: homeroomStudents,
        expectedAttendance,
        inRoomAttendance,
        stats,
        totalAssigned: homeroomStudents.length
      };
    };

    // 1. 비등교 공휴일·휴업일 (휴일 컬럼 또는 구형 시트 공휴일)
    if (this.isNonSchoolHoliday(holidaysMap, dateStr, roomGrade)) {
      const holTitle = (gradeCal?.nonSchoolHolidays && gradeCal.nonSchoolHolidays[dateStr])
        || (gradeCal?.fullDayEvents && gradeCal.fullDayEvents[dateStr])
        || '휴일';
      return {
        room: roomName,
        periodNum,
        status: 'holiday',
        title: holTitle,
        students: []
      };
    }

    // 2. 교시별 규칙 (periodOverrides 우선: 교시 교체/특별활동/단축/정상수업)
    const overrideKey = `${dateStr}.${periodNum}교시`;
    const override = gradeCal && gradeCal.periodOverrides ? gradeCal.periodOverrides[overrideKey] : null;

    if (override && override.type === 'cancelled') {
      return {
        room: roomName,
        periodNum,
        status: 'cancelled',
        title: override.value || '수업 없음 (단축)',
        eventName: override.eventName || '',
        students: []
      };
    }

    if (override && override.type === 'homeroom') {
      return buildHomeroomPeriodRoster({
        title: override.value || '원적학급 수업',
        eventName: override.eventName || '',
        changcheCategory: override.changcheCategory || '',
        isExam: !!override.isExam,
        scheduleKey: override.scheduleKey || '',
        isSwap: !!override.isSwap
      });
    }

    if (override && override.type === 'exam') {
      return {
        room: roomName,
        periodNum,
        status: 'exam',
        title: override.value || '시험',
        eventName: override.eventName || '',
        changcheCategory: '',
        isExam: true,
        students: []
      };
    }

    if (override && override.type === 'activity') {
      const val = String(override.value || '').trim();
      const title = (val.endsWith('활동') || val.includes('행사')) ? val : `${val}활동`;
      return {
        room: roomName,
        periodNum,
        status: 'activity',
        title,
        eventName: override.eventName || '',
        changcheCategory: override.changcheCategory || '',
        students: []
      };
    }

    // 3. 종일 등교 행사 확인 (교시별 오버라이드가 없을 때 적용)
    const schoolEventName = (gradeCal?.schoolEvents && gradeCal.schoolEvents[dateStr])
      || (gradeCal?.fullDayEvents && gradeCal.fullDayEvents[dateStr])
      || '';
    const fullDayRule = gradeCal?.fullDayClassRules ? gradeCal.fullDayClassRules[dateStr] : null;

    let scheduleKey = `${dayOfWeek}${periodNum}`;
    let isSwap = false;
    let eventName = (override && override.eventName) || schoolEventName || '';

    if (override && override.type === 'swap') {
      scheduleKey = override.value; // e.g. '금1'
      isSwap = true;
    } else if (override && override.type === 'normal') {
      // 명시적 정상수업 교시: 종일 행사 차단 무시
      scheduleKey = `${dayOfWeek}${periodNum}`;
    } else if (fullDayRule) {
      if (fullDayRule.mode === 'normal') {
        scheduleKey = `${dayOfWeek}${periodNum}`;
      } else if (fullDayRule.mode === 'swap_day' && fullDayRule.value) {
        scheduleKey = `${fullDayRule.value}${periodNum}`;
        isSwap = true;
      } else if (fullDayRule.mode === 'homeroom') {
        const swappedScheduleKey = fullDayRule.swapDay ? `${fullDayRule.swapDay}${periodNum}` : '';
        return buildHomeroomPeriodRoster({
          title: fullDayRule.value || '원적학급 수업',
          eventName: fullDayRule.eventName || schoolEventName || '',
          changcheCategory: fullDayRule.changcheCategory || '',
          isExam: !!fullDayRule.isExam,
          scheduleKey: swappedScheduleKey,
          isSwap: !!fullDayRule.isSwap
        });
      } else if (fullDayRule.mode === 'exam') {
        return {
          room: roomName,
          periodNum,
          status: 'exam',
          title: fullDayRule.value || '시험',
          eventName: fullDayRule.eventName || schoolEventName || '',
          changcheCategory: '',
          isExam: true,
          students: []
        };
      } else if (fullDayRule.mode === 'activity') {
        const val = String(fullDayRule.value || '').trim();
        const title = (val.endsWith('활동') || val.includes('행사')) ? val : `${val}활동`;
        return {
          room: roomName,
          periodNum,
          status: 'activity',
          title,
          eventName: fullDayRule.eventName || schoolEventName || '',
          changcheCategory: fullDayRule.changcheCategory || '',
          students: []
        };
      } else {
        return {
          room: roomName,
          periodNum,
          status: 'event',
          title: fullDayRule.eventName || schoolEventName || fullDayRule.value || '교내 행사',
          changcheCategory: fullDayRule.changcheCategory || '',
          students: []
        };
      }
    } else if (schoolEventName) {
      return {
        room: roomName,
        periodNum,
        status: 'event',
        title: schoolEventName,
        students: []
      };
    }

    // Find all students whose timetable has this room at this schedule key
    const assignedStudents = [];
    let subject = '';
    let teacher = '';

    allStudents.forEach(st => {
      const slot = st.timetable[scheduleKey];
      if (slot && slot.room === roomName) {
        assignedStudents.push(st);
        const resolvedSubj = slot.fullSubj || this.expandSubjectFullName(slot.subj, st.electiveSubjects);
        if (!subject && resolvedSubj) subject = resolvedSubj;
        if (!teacher && slot.teacher && slot.teacher !== '-') teacher = slot.teacher;
      }
    });

    // 수요일 5~6교시 창체 등 원적학급 활동 시간은 해당 반 학생 명단 + 담임교사로 표시
    if (assignedStudents.length === 0 && /^수[56]$/.test(scheduleKey)) {
      return buildHomeroomPeriodRoster({
        title: '창의적 체험활동',
        eventName,
        changcheCategory: '창의적 체험',
        scheduleKey
      });
    }

    // Sort students by studentId (학번순)
    assignedStudents.sort((a, b) => a.studentId.localeCompare(b.studentId));

    const { expectedAttendance, inRoomAttendance, stats } = this._calcRosterAttendanceStats(
      assignedStudents, dayOfWeek, periodNum, dateStr, overridesMap, registryMap
    );

    return {
      room: roomName,
      periodNum,
      scheduleKey,
      isSwap,
      eventName,
      subject: subject || (/^수[56]$/.test(scheduleKey) ? '창의적 체험활동' : '-'),
      teacher: teacher || (/^수[56]$/.test(scheduleKey) ? this.resolveHomeroomTeacherName(roomName, homeroomTeachers) : '-'),
      status: 'normal',
      students: assignedStudents,
      expectedAttendance,
      inRoomAttendance,
      stats,
      totalAssigned: assignedStudents.length
    };
  },

  /**
   * Calculate NEIS Monthly Attendance Summary for a homeroom class
   * Used by 담임교사 to close monthly attendance in NEIS without manual counting
   */
  calculateNeisMonthlySummary(allStudents, banNum, year, month, overridesMap = null, showSpecialStudents = false, holidaysMap = null) {
    const mm = String(month).padStart(2, '0');
    const lastDay = new Date(year, month, 0).getDate();
    const r = this.calculateNeisSummary(allStudents, [banNum], `${year}-${mm}-01`, `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
      overridesMap, showSpecialStudents, holidaysMap);
    return { ...r, banNum, year, month };
  },

  /**
   * NEIS 출결 누계 (학급 여러 개 · 임의 기간)
   * @param bans 학급 번호 배열 (여러 개면 반·번호 순으로 이어서 집계)
   * @param startStr/endStr 'YYYY-MM-DD' (양 끝 포함)
   * - 수업일수: 기간 안의 평일 중 공휴일·휴업일(행사및휴일)을 뺀 날
   */
  calculateNeisSummary(allStudents, bans, startStr, endStr, overridesMap = null, showSpecialStudents = false, holidaysMap = null) {
    const banSet = new Set((bans || []).map(Number));
    const banStudents = (allStudents || []).filter(s => banSet.has(Number(s.ban)));
    banStudents.sort((a, b) => (Number(a.ban) - Number(b.ban)) || (a.num - b.num));
    const multiMonth = startStr.slice(0, 7) !== endStr.slice(0, 7);

    // 기간 안의 평일
    const dates = [];
    const cur = new Date(`${startStr}T00:00:00`);
    const end = new Date(`${endStr}T00:00:00`);
    while (cur <= end) {
      const dateStr = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
      const dayOfWeek = AcademicConfig.getDayOfWeek(dateStr);
      if (dayOfWeek !== '토' && dayOfWeek !== '일') {
        // 상세 사유 날짜 표기: 한 달이면 '5일', 여러 달이면 '3/5'
        const label = multiMonth ? `${cur.getMonth() + 1}/${cur.getDate()}` : `${cur.getDate()}일`;
        dates.push({ dateStr, dayOfWeek, d: cur.getDate(), label });
      }
      cur.setDate(cur.getDate() + 1);
    }
    const grade = banStudents.length ? this.getStudentGrade(banStudents[0]) : String(AcademicConfig.targetGrade || 3);
    const schoolDaysCount = holidaysMap
      ? dates.filter(d => !this.isNonSchoolHoliday(holidaysMap, d.dateStr, grade)).length
      : dates.length;

    const classifyReason = (reason) => {
      const r = (reason || '').trim();
      if (r === '병' || r.includes('질병')) return 'ill';
      if (r === '미' || r.includes('미인정') || r.includes('무단')) return 'unrec';
      if (r.startsWith('인') || r === '생리' || r === '체험' || r === '경조사' || r === '전염병' || r.includes('인정')) return 'rec';
      return 'etc';
    };

    const studentsSummary = banStudents.map(st => {
      const summary = {
        ban: st.ban,
        num: st.num,
        studentId: st.studentId,
        name: st.name,
        absence: { ill: 0, unrec: 0, rec: 0, etc: 0, total: 0 },
        late: { ill: 0, unrec: 0, rec: 0, etc: 0, total: 0 },
        earlyLeave: { ill: 0, unrec: 0, rec: 0, etc: 0, total: 0 },
        classSkipped: { ill: 0, unrec: 0, rec: 0, etc: 0, total: 0 },
        details: [],
        pendingDays: 0   // 구분·사유 미입력('미(미입력)') 교시가 있는 날 (집계에서 빠짐)
      };

      dates.forEach(dInfo => {
        const analysis = this.analyzeDailyAttendance(st, dInfo.dayOfWeek, dInfo.dateStr, overridesMap, showSpecialStudents, null, holidaysMap);
        if (analysis.hasPendingMissing) summary.pendingDays++;
        if (analysis.isNormal) return;

        if (analysis.isAbsence) {
          const type = classifyReason(analysis.absenceReason);
          summary.absence[type]++;
          summary.absence.total++;
          summary.details.push(`${dInfo.label}:결석(${analysis.absenceReason})`);
        } else {
          if (analysis.isLate) {
            const type = classifyReason(analysis.lateReason);
            summary.late[type]++;
            summary.late.total++;
            summary.details.push(`${dInfo.label}:지각(${analysis.lateReason})`);
          }
          if (analysis.isEarlyLeave) {
            const type = classifyReason(analysis.earlyLeaveReason);
            summary.earlyLeave[type]++;
            summary.earlyLeave.total++;
            summary.details.push(`${dInfo.label}:조퇴(${analysis.earlyLeaveReason})`);
          }
          if (analysis.isClassSkipped) {
            const type = classifyReason(analysis.skipReason);
            summary.classSkipped[type]++;
            summary.classSkipped.total++;
            summary.details.push(`${dInfo.label}:결과(${analysis.skipReason})`);
          }
        }
      });

      return summary;
    });

    // Calculate class totals
    const totals = {
      absence: { ill: 0, unrec: 0, rec: 0, etc: 0, total: 0 },
      late: { ill: 0, unrec: 0, rec: 0, etc: 0, total: 0 },
      earlyLeave: { ill: 0, unrec: 0, rec: 0, etc: 0, total: 0 },
      classSkipped: { ill: 0, unrec: 0, rec: 0, etc: 0, total: 0 }
    };

    studentsSummary.forEach(s => {
      ['absence', 'late', 'earlyLeave', 'classSkipped'].forEach(cat => {
        ['ill', 'unrec', 'rec', 'etc', 'total'].forEach(sub => {
          totals[cat][sub] += s[cat][sub];
        });
      });
    });

    return {
      bans: [...banSet],
      startStr,
      endStr,
      datesCount: schoolDaysCount,
      studentCount: banStudents.length,
      studentsData: studentsSummary,
      totals
    };
  },

  /**
   * 학생 객체에서 학년 추출 (학번 앞자리 1~3, 없으면 '3')
   */
  getStudentGrade(student) {
    const sid = String(student?.studentId || '').trim();
    const m = sid.match(/^([1-3])\d{4}$/);
    if (m) return m[1];
    return String(student?.grade || AcademicConfig.targetGrade || 3);
  },

  /**
   * 교외체험학습 상태 여부 판정 ('인(체험)', '인/체험', '체험' 등)
   */
  isExperienceAttendanceStatus(rawStatus) {
    const s = String(rawStatus || '').replace(/\s+/g, '').trim();
    return s === '인(체험)' || s === '인/체험' || s === '체험' || s === '체' || s === '체험학습' || s === '교외체험학습';
  },

  /**
   * 인정('인') 계열 상태 여부 판정 ('인(생리)', '인(체험)', '인(공결)', '인' 등)
   */
  isApprovedAttendanceStatus(rawStatus) {
    const s = String(rawStatus || '').replace(/\s+/g, '').trim();
    return /^인(\(|$)/.test(s) || s === '생리' || s === '체험' || s === '체' || s === '경조사' || s === '전염병' || s === '공결' || s === '출석인정';
  },

  /**
   * 수동 좌클릭 '인'('인(생리)'·'인(기타)' 등) 체크 후 사유에 체험학습 유사 용어가 적힌 경우 판별
   */
  isManualApprovedWithExperienceReason(rawStatus, reasonText, student = null) {
    if (!this.isApprovedAttendanceStatus(rawStatus)) return false;
    const reason = String(reasonText || '').trim();
    if (!reason || reason === '-') return false;
    return this.classifyApprovedReason(reason, '', '', student) === '인(체험)';
  },

  /**
   * 기존 DB에 '인(체험)'으로 잘못 들어간 대입 면접, 특수·순회학생 직업위탁/현장실습, 기타 공결 사유 판별
   */
  isNonExperienceReason(reasonText, student = null) {
    const r = String(reasonText || '').replace(/\s+/g, '').trim();
    if (!r) return false;
    return this.classifyApprovedReason(r, '', '인(체험)', student) !== '인(체험)';
  },

  /**
   * 미인정 결석 상태 여부 판정 ('미', '미인정', '무단' 등)
   */
  isUnexcusedAttendanceStatus(rawStatus) {
    const s = String(rawStatus || '').replace(/\s+/g, '').trim();
    return s === '미' || s.includes('미인정') || s.includes('무단');
  },

  /**
   * 유급 산정 대상 결석 구분 판정 (출석인정 제외: 질병 'ill' / 미인정 'unrec' / 기타 'etc', 제외 대상은 '')
   * - 출결구분·사유 미입력('미(미입력)') 및 출석인정('인(...)'), 정상 출석, 창체 표시는 제외
   */
  classifyRetentionAttendanceType(rawStatus) {
    const s = String(rawStatus || '').replace(/\s+/g, '').trim();
    if (!s || s === '출석' || s === '현') return '';
    if (/^(창|자|동|봉|진)$/.test(s)) return '';
    if (this.isPendingMissingAttendanceStatus(s)) return '';
    if (this.isUnexcusedAttendanceStatus(s)) return 'unrec';
    if (this.isApprovedAttendanceStatus(s) || s.includes('인정')) return '';
    if (s === '병' || s.includes('질병')) return 'ill';
    if (s === '기' || s.includes('기타')) return 'etc';
    return 'etc';
  },

  /**
   * 출석 통계 공통: 조회 대상 학년·학급 및 재적/제적생 분류 헬퍼
   */
  filterEnrolledStudents(allStudents, { grade = 'all', ban = 'all', startDate = '2026-03-01', endDate = '2027-02-28', todayStr = '', includeWithdrawn = false } = {}) {
    const gradeFilter = String(grade || 'all');
    const banFilter = String(ban || 'all');

    const availableGradesSet = new Set();
    (allStudents || []).forEach(st => {
      availableGradesSet.add(this.getStudentGrade(st));
    });
    const availableGrades = Array.from(availableGradesSet).sort();

    const periodStudents = (allStudents || []).filter(st => {
      if (gradeFilter !== 'all' && this.getStudentGrade(st) !== gradeFilter) return false;
      if (banFilter !== 'all' && Number(st.ban) !== Number(banFilter)) return false;

      return (
        this.isStudentEnrolledOnDate(st, startDate) ||
        this.isStudentEnrolledOnDate(st, endDate) ||
        (st.enrollmentChangeDate && st.enrollmentChangeDate >= startDate && st.enrollmentChangeDate <= endDate)
      );
    }).sort((a, b) => (a.ban - b.ban) || (a.num - b.num));

    const currentEnrolledStudents = [];
    const withdrawnStudents = [];
    periodStudents.forEach(st => {
      if (this.isStudentEnrolledOnDate(st, todayStr)) {
        currentEnrolledStudents.push(st);
      } else {
        withdrawnStudents.push(st);
      }
    });

    return {
      availableGrades,
      periodStudents,
      currentEnrolledStudents,
      withdrawnStudents,
      filteredStudents: includeWithdrawn ? periodStudents : currentEnrolledStudents
    };
  },

  /**
   * 날짜(또는 학년도) 기준 학년도 전체 기간(YYYY-03-01 ~ (YYYY+1)-02-28/29) 반환
   */
  getAcademicYearBounds(dateStrOrYear) {
    const academicYear = typeof dateStrOrYear === 'number'
      ? dateStrOrYear
      : this.getAcademicYearForDate(dateStrOrYear);
    const y = Number(academicYear) || 2026;
    const isLeap = ((y + 1) % 4 === 0 && ((y + 1) % 100 !== 0 || (y + 1) % 400 === 0));
    return {
      academicYear: y,
      yearStart: `${y}-03-01`,
      yearEnd: `${y + 1}-02-${isLeap ? '29' : '28'}`
    };
  },

  /**
   * 학교장허가 교외체험학습 일수·현황 통계 계산
   * - 오전 반일(0.5일): 1~4교시(또는 조 단독) 중 1시간 이상 '인(체험)'/'체험'
   * - 오후 반일(0.5일): 5~7교시(또는 종 단독) 중 1시간 이상 '인(체험)'/'체험'
   * - 전일(1일): 오전 + 오후 모두 해당
   * - 공휴일·휴업일·토·일요일 및 학적 비재적일은 자동 제외
   * - 잔여일수 및 초과/주의 판정은 조회 기간이 1년 미만이어도 항상 해당 학년도 전체(03-01 ~ 익년 02-28/29) 누적 기준으로 계산
   */
  calculateExperienceLearningStats(allStudents, holidaysMap, overridesMap, registryMap = null, options = {}) {
    const startDate = String(options.startDate || '').trim() || '2026-03-01';
    const endDate = String(options.endDate || '').trim() || '2027-02-28';
    const { academicYear, yearStart, yearEnd } = this.getAcademicYearBounds(startDate);
    const calcStart = startDate < yearStart ? startDate : yearStart;
    const calcEnd = endDate > yearEnd ? endDate : yearEnd;
    const isPartialPeriod = startDate > yearStart || endDate < yearEnd;

    const limitDays = (Number(options.limitDays) > 0) ? Number(options.limitDays) : 20;
    const todayStr = String(options.todayStr || this.getTodayInfo().dateStr || '').trim();
    const includeWithdrawn = !!options.includeWithdrawn;
    const ignoreReasonFilter = !!options.ignoreReasonFilter;

    let loadedOverridesInPeriod = 0;
    if (overridesMap instanceof Map) {
      overridesMap.forEach((rec) => {
        if (rec && rec.date && rec.date >= startDate && rec.date <= endDate) {
          loadedOverridesInPeriod += 1;
        }
      });
    }

    const {
      availableGrades,
      periodStudents,
      currentEnrolledStudents,
      withdrawnStudents,
      filteredStudents
    } = this.filterEnrolledStudents(allStudents, {
      grade: options.grade,
      ban: options.ban,
      startDate,
      endDate,
      todayStr,
      includeWithdrawn
    });

    // 학생별 교외체험학습 후보 날짜 수집 (overridesMap, registryMap) — 학년도 전체 기준 포함
    const candidateDatesByStudent = new Map();
    const addCandidate = (studentId, dateStr) => {
      if (!studentId || !dateStr || dateStr < calcStart || dateStr > calcEnd) return;
      if (!candidateDatesByStudent.has(studentId)) {
        candidateDatesByStudent.set(studentId, new Set());
      }
      candidateDatesByStudent.get(studentId).add(dateStr);
    };

    const studentLookup = new Map((filteredStudents || []).map(st => [String(st.studentId || '').trim(), st]));

    if (overridesMap instanceof Map) {
      const candidateReasonsByStudentDate = new Map();
      overridesMap.forEach((rec) => {
        if (!rec || !rec.date) return;
        const stId = String(rec.studentId || String(rec.key || '').split('_')[2] || '').trim();
        const dateStr = String(rec.date).trim();
        if (!stId || !dateStr || dateStr < calcStart || dateStr > calcEnd) return;
        const stObj = studentLookup.get(stId) || null;
        if (this.isExperienceAttendanceStatus(rec.status)) {
          addCandidate(stId, dateStr);
          return;
        }
        const recReason = String(rec.reason || '').trim();
        if (recReason && this.classifyApprovedReason(recReason, '', '', stObj) === '인(체험)') {
          if (this.isApprovedAttendanceStatus(rec.status)) {
            addCandidate(stId, dateStr);
          } else {
            // '조' 등 사유만 적힌 행이 있으면 같은 날 다른 교시의 '인' 체크 여부를 확인하기 위해 기록
            candidateReasonsByStudentDate.set(`${stId}|${dateStr}`, true);
          }
        }
      });

      if (candidateReasonsByStudentDate.size > 0) {
        overridesMap.forEach((rec) => {
          if (!rec || !rec.date) return;
          const stId = String(rec.studentId || String(rec.key || '').split('_')[2] || '').trim();
          const dateStr = String(rec.date).trim();
          if (candidateReasonsByStudentDate.has(`${stId}|${dateStr}`) && this.isApprovedAttendanceStatus(rec.status)) {
            addCandidate(stId, dateStr);
          }
        });
      }
    }

    if (registryMap instanceof Map) {
      registryMap.forEach((regRec) => {
        if (!regRec || !regRec.dateStr || !this.isExperienceAttendanceStatus(regRec.rawStatus)) return;
        addCandidate(String(regRec.studentId || '').trim(), String(regRec.dateStr).trim());
      });
    }

    // 고정 주간 체험학습(시트 / 정기출결 특기사항)과 개인별 특기사항 현체 기간의 날짜들도 후보에 포함
    const studentsWithWeeklyExp = filteredStudents.filter(st =>
      (st.weeklyAtt && Object.values(st.weeklyAtt).some(w => w && w.type && w.type.includes('체험')))
      || (Array.isArray(st.notes) && st.notes.some(n => n.kind === '현체'))
    );
    if (studentsWithWeeklyExp.length > 0 && calcStart <= calcEnd) {
      const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
      const cur = new Date(`${calcStart}T00:00:00`);
      const end = new Date(`${calcEnd}T00:00:00`);
      if (!isNaN(cur.getTime()) && !isNaN(end.getTime())) {
        while (cur <= end) {
          const dow = dayNames[cur.getDay()];
          if (dow !== '일' && dow !== '토') {
            const yyyy = cur.getFullYear();
            const mm = String(cur.getMonth() + 1).padStart(2, '0');
            const dd = String(cur.getDate()).padStart(2, '0');
            const dStr = `${yyyy}-${mm}-${dd}`;
            studentsWithWeeklyExp.forEach(st => {
              if (this.getWeeklyAttOn(st, dow, dStr)?.type?.includes('체험') || this.hasStudentMark(st, '현체', dStr)) {
                addCandidate(st.studentId, dStr);
              }
            });
          }
          cur.setDate(cur.getDate() + 1);
        }
      }
    }

    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const roundHalf = (n) => Math.round(n * 10) / 10;

    let applicantCount = 0;
    let overLimitCount = 0;
    let nearLimitCount = 0;
    let totalDaysSum = 0;
    let totalConfirmedDaysSum = 0;
    let totalScheduledDaysSum = 0;
    let candidateStudentCount = 0;
    let excludedByReasonDateCount = 0;
    const excludedByReasonStudents = new Set();
    const excludedReasonCounts = new Map();

    const rows = filteredStudents.map(st => {
      const dateSet = candidateDatesByStudent.get(st.studentId);
      const sortedDates = dateSet ? Array.from(dateSet).sort() : [];
      if (sortedDates.some(d => d >= startDate && d <= endDate)) candidateStudentCount += 1;

      let confirmedDays = 0;
      let scheduledDays = 0;
      let annualTotalDays = 0;
      let amHalfCount = 0;
      let pmHalfCount = 0;
      let fullDayCount = 0;
      const details = [];

      sortedDates.forEach(dateStr => {
        const inQueryPeriod = dateStr >= startDate && dateStr <= endDate;
        const inAcademicYear = dateStr >= yearStart && dateStr <= yearEnd;
        if (!inQueryPeriod && !inAcademicYear) return;

        const dObj = new Date(`${dateStr}T00:00:00`);
        if (isNaN(dObj.getTime())) return;
        const dowIdx = dObj.getDay();
        if (dowIdx === 0 || dowIdx === 6) return; // 주말 제외
        if (this.isNonSchoolHoliday(holidaysMap, dateStr, this.getStudentGrade(st))) return; // 실제 공휴일·휴업일만 제외
        if (!this.isStudentEnrolledOnDate(st, dateStr)) return; // 비재적일 제외

        const dayOfWeek = dayNames[dowIdx];
        const maxPeriod = AcademicConfig.periodsPerDay[dayOfWeek] || 6;
        const amClassSlots = [1, 2, 3, 4];
        const pmClassSlots = [5, 6, 7].filter(p => p <= maxPeriod);

        const explicitExpReason = this.getDailyReason(
          st.studentId,
          dateStr,
          overridesMap,
          registryMap,
          (raw) => this.isExperienceAttendanceStatus(raw)
        ) || '';
        const approvedDayReason = explicitExpReason || this.getDailyReason(
          st.studentId,
          dateStr,
          overridesMap,
          registryMap,
          (raw) => this.isApprovedAttendanceStatus(raw)
        ) || this.getDailyReason(st.studentId, dateStr, overridesMap, registryMap) || '';

        const isExp = (p) => {
          const eff = this.getEffectiveStudentPeriodStatus(st, dayOfWeek, p, dateStr, false, overridesMap, registryMap);
          const rawSt = String(eff.rawStatus || eff.text || '').trim();
          if (this.isExperienceAttendanceStatus(rawSt)) return true;
          const periodOv = overridesMap instanceof Map ? overridesMap.get(`${dateStr}_${p}_${st.studentId}`) : null;
          const periodReason = String(periodOv?.reason || '').trim() || approvedDayReason;
          return this.isManualApprovedWithExperienceReason(rawSt, periodReason, st);
        };

        const amClassMatched = amClassSlots.filter(isExp);
        const pmClassMatched = pmClassSlots.filter(isExp);
        const hasMorningHomeroom = isExp('조');
        const hasClosingHomeroom = isExp('종');

        const amMatched = [
          ...(hasMorningHomeroom ? ['조'] : []),
          ...amClassMatched
        ];
        const pmMatched = [
          ...pmClassMatched,
          ...(hasClosingHomeroom ? ['종'] : [])
        ];

        // 수업 교시(1~4 vs 5~7) 기준으로 오전/오후 판정; 반대쪽 조·종례만 남아 1일로 부풀려지는 것 방지
        const hasClassExp = amClassMatched.length > 0 || pmClassMatched.length > 0;
        const hasAm = hasClassExp ? (amClassMatched.length > 0) : hasMorningHomeroom;
        const hasPm = hasClassExp ? (pmClassMatched.length > 0) : hasClosingHomeroom;
        if (!hasAm && !hasPm) return;

        const reason = explicitExpReason || approvedDayReason || '';
        // 기존 DB 데이터 안전장치: 대입 면접·특수/순회학생 직업위탁·현장실습 등 공결 사유가 적힌 날은 합산에서 제외
        if (!ignoreReasonFilter && this.isNonExperienceReason(reason, st)) {
          if (inQueryPeriod) {
            excludedByReasonDateCount += 1;
            excludedByReasonStudents.add(st.studentId);
            excludedReasonCounts.set(reason, (excludedReasonCounts.get(reason) || 0) + 1);
          }
          return;
        }

        const units = (hasAm ? 0.5 : 0) + (hasPm ? 0.5 : 0);
        if (inAcademicYear) {
          annualTotalDays = roundHalf(annualTotalDays + units);
        }
        if (!inQueryPeriod) return;

        const type = (hasAm && hasPm) ? '전일' : (hasAm ? '오전반일' : '오후반일');
        const isFuture = !!(todayStr && dateStr > todayStr);

        if (isFuture) scheduledDays = roundHalf(scheduledDays + units);
        else confirmedDays = roundHalf(confirmedDays + units);

        if (hasAm && hasPm) fullDayCount += 1;
        else if (hasAm) amHalfCount += 1;
        else pmHalfCount += 1;

        const allMatched = [...amMatched, ...pmMatched].map(p => (p === '조' || p === '종') ? p : `${p}`);

        details.push({
          dateStr,
          dayOfWeek,
          type,
          units,
          periodsLabel: allMatched.join(','),
          reason: reason || '교외체험학습',
          isFuture
        });
      });

      const totalDays = roundHalf(confirmedDays + scheduledDays);
      // 잔여일수·초과/주의 판정은 항상 해당 학년도 전체(03-01~익년 02-28/29) 누적 사용일수 기준
      const basisDays = isPartialPeriod ? annualTotalDays : totalDays;
      const remainingDays = roundHalf(limitDays - basisDays);

      let statusFlag = 'none';
      if (basisDays > limitDays) statusFlag = 'over';
      else if (basisDays >= Math.max(0, limitDays - 3)) statusFlag = 'near';
      else if (totalDays > 0 || annualTotalDays > 0) statusFlag = 'normal';

      if (totalDays > 0) applicantCount += 1;
      if (statusFlag === 'over') overLimitCount += 1;
      else if (statusFlag === 'near') nearLimitCount += 1;

      totalDaysSum = roundHalf(totalDaysSum + totalDays);
      totalConfirmedDaysSum = roundHalf(totalConfirmedDaysSum + confirmedDays);
      totalScheduledDaysSum = roundHalf(totalScheduledDaysSum + scheduledDays);

      return {
        student: st,
        grade: this.getStudentGrade(st),
        ban: st.ban,
        num: st.num,
        studentId: st.studentId,
        name: st.name,
        pRemark: st.pRemark || '',
        isWithdrawn: !this.isStudentEnrolledOnDate(st, todayStr),
        confirmedDays,
        scheduledDays,
        totalDays,
        annualTotalDays: basisDays,
        remainingDays,
        amHalfCount,
        pmHalfCount,
        fullDayCount,
        statusFlag,
        details
      };
    });

    const excludedReasonsTop = Array.from(excludedReasonCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([reason, count]) => ({ reason, count }));

    return {
      availableGrades,
      limitDays,
      academicYear,
      yearStart,
      yearEnd,
      isPartialPeriod,
      startDate,
      endDate,
      todayStr,
      includeWithdrawn,
      ignoreReasonFilter,
      summary: {
        totalStudentsCount: rows.length,
        currentEnrolledCount: currentEnrolledStudents.length,
        withdrawnCount: withdrawnStudents.length,
        totalWithWithdrawnCount: periodStudents.length,
        applicantCount,
        overLimitCount,
        nearLimitCount,
        totalDaysSum,
        totalConfirmedDaysSum,
        totalScheduledDaysSum,
        loadedOverridesInPeriod,
        candidateStudentCount,
        excludedByReasonDateCount,
        excludedByReasonStudentCount: excludedByReasonStudents.size,
        excludedReasonsTop
      },
      rows
    };
  },

  /**
   * 유급 기준 결석(출석인정 제외: 질병·미인정·기타 합산) 및 유급 위험 현황 집계
   * - 학사일정 일수(기본 190일) / 3 버림 -> 허용 최대 결석일수 (예: 63일), +1일부터 유급 (예: 64일↑)
   * - 전일 결석(질병 + 미인정 + 기타 합산) 일수 및 참고용 지각·조퇴·결과 횟수 집계
   * - 유급까지 잔여일수 및 유급 위험 판정은 조회 기간이 1년 미만이어도 항상 해당 학년도 전체 누적 기준으로 계산
   */
  calculateUnexcusedAbsenceStats(allStudents, holidaysMap, overridesMap, options = {}) {
    const startDate = String(options.startDate || '').trim() || '2026-03-01';
    const endDate = String(options.endDate || '').trim() || '2027-02-28';
    const { academicYear, yearStart, yearEnd } = this.getAcademicYearBounds(startDate);
    const calcStart = startDate < yearStart ? startDate : yearStart;
    const calcEnd = endDate > yearEnd ? endDate : yearEnd;
    const isPartialPeriod = startDate > yearStart || endDate < yearEnd;

    const academicDays = (Number(options.academicDays) > 0) ? Math.round(Number(options.academicDays)) : 190;
    const allowedDays = Math.floor(academicDays / 3);
    const retentionDays = allowedDays + 1;
    // 유급 위험: 유급 일수에서 5일을 뺀 날부터 허용 일수까지 (예: 59~63일). 유급 일수(64일↑)는 '유급 확정'
    const riskThreshold = Math.max(1, retentionDays - 5);
    const nearThreshold = Math.min(Math.max(1, Math.floor(allowedDays * 0.8)), riskThreshold);
    const todayStr = String(options.todayStr || this.getTodayInfo().dateStr || '').trim();
    const includeWithdrawn = !!options.includeWithdrawn;

    let loadedOverridesInPeriod = 0;
    const candidateDatesByStudent = new Map();
    const addCandidate = (studentId, dateStr) => {
      if (!studentId || !dateStr || dateStr < calcStart || dateStr > calcEnd) return;
      if (!candidateDatesByStudent.has(studentId)) {
        candidateDatesByStudent.set(studentId, new Set());
      }
      candidateDatesByStudent.get(studentId).add(dateStr);
    };

    if (overridesMap instanceof Map) {
      overridesMap.forEach((rec) => {
        if (!rec || !rec.date) return;
        const dStr = String(rec.date).trim();
        if (dStr >= startDate && dStr <= endDate) {
          loadedOverridesInPeriod += 1;
        }
        if (dStr >= calcStart && dStr <= calcEnd && this.classifyRetentionAttendanceType(rec.status)) {
          const stId = String(rec.studentId || String(rec.key || '').split('_')[2] || '').trim();
          addCandidate(stId, dStr);
        }
      });
    }

    const {
      availableGrades,
      periodStudents,
      currentEnrolledStudents,
      withdrawnStudents,
      filteredStudents
    } = this.filterEnrolledStudents(allStudents, {
      grade: options.grade,
      ban: options.ban,
      startDate,
      endDate,
      todayStr,
      includeWithdrawn
    });

    // 출결특기사항(개인별)의 미인정 출석정지·가정학습 기간 날짜도 후보에 넣음
    if (calcStart <= calcEnd) {
      const dn = ['일', '월', '화', '수', '목', '금', '토'];
      filteredStudents.forEach(st => {
        if (!Array.isArray(st.notes)) return;
        st.notes.filter(n => this.SUSPENSION_NOTE_KINDS.includes(n.kind)).forEach(n => {
          const from = n.start_date && n.start_date > calcStart ? n.start_date : calcStart;
          const to = n.end_date && n.end_date < calcEnd ? n.end_date : calcEnd;
          for (let d = new Date(`${from}T00:00:00`), e = new Date(`${to}T00:00:00`), i = 0; d <= e && i < 400; d.setDate(d.getDate() + 1), i++) {
            if (dn[d.getDay()] === '일' || dn[d.getDay()] === '토') continue;
            const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const s = this.getSuspensionNoteOn(st, ds);
            if (s && !s.approved) addCandidate(String(st.studentId || '').trim(), ds);
          }
        });
      });
    }

    const studentsWithWeeklyRetention = filteredStudents.filter(st =>
      st.weeklyAtt && Object.values(st.weeklyAtt).some(w => w && w.type && this.classifyRetentionAttendanceType(w.type))
    );
    if (studentsWithWeeklyRetention.length > 0 && calcStart <= calcEnd) {
      const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
      const cur = new Date(`${calcStart}T00:00:00`);
      const end = new Date(`${calcEnd}T00:00:00`);
      if (!isNaN(cur.getTime()) && !isNaN(end.getTime())) {
        while (cur <= end) {
          const dow = dayNames[cur.getDay()];
          if (dow !== '일' && dow !== '토') {
            const yyyy = cur.getFullYear();
            const mm = String(cur.getMonth() + 1).padStart(2, '0');
            const dd = String(cur.getDate()).padStart(2, '0');
            const dStr = `${yyyy}-${mm}-${dd}`;
            studentsWithWeeklyRetention.forEach(st => {
              if (this.classifyRetentionAttendanceType(this.getWeeklyAttOn(st, dow, dStr)?.type)) {
                addCandidate(st.studentId, dStr);
              }
            });
          }
          cur.setDate(cur.getDate() + 1);
        }
      }
    }

    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const typeNameMap = { ill: '질병', unrec: '미인정', etc: '기타' };
    let hasAbsenceCount = 0;
    let retentionCount = 0;
    let confirmedCount = 0;
    let nearCount = 0;
    let totalAbsenceDaysSum = 0;

    const rows = filteredStudents.map(st => {
      const dateSet = candidateDatesByStudent.get(st.studentId);
      const sortedDates = dateSet ? Array.from(dateSet).sort() : [];

      let illDays = 0;
      let unrecDays = 0;
      let etcDays = 0;
      let annualIllDays = 0;
      let annualUnrecDays = 0;
      let annualEtcDays = 0;
      let confirmedDays = 0;
      let scheduledDays = 0;
      let lateCount = 0;
      let earlyLeaveCount = 0;
      let classSkippedCount = 0;
      const details = [];

      sortedDates.forEach(dateStr => {
        const inQueryPeriod = dateStr >= startDate && dateStr <= endDate;
        const inAcademicYear = dateStr >= yearStart && dateStr <= yearEnd;
        if (!inQueryPeriod && !inAcademicYear) return;

        const dObj = new Date(`${dateStr}T00:00:00`);
        if (isNaN(dObj.getTime())) return;
        const dowIdx = dObj.getDay();
        if (dowIdx === 0 || dowIdx === 6) return;
        if (this.isNonSchoolHoliday(holidaysMap, dateStr, this.getStudentGrade(st))) return;
        if (!this.isStudentEnrolledOnDate(st, dateStr)) return;

        const dayOfWeek = dayNames[dowIdx];
        const analysis = this.analyzeDailyAttendance(st, dayOfWeek, dateStr, overridesMap, false, null, holidaysMap);
        if (analysis.isNormal) return;

        const retentionSessions = (analysis.sessions || []).filter(s =>
          !s.isPresent && !!this.classifyRetentionAttendanceType(s.rawStatus)
        );
        if (retentionSessions.length === 0) return;

        const isFuture = !!(todayStr && dateStr > todayStr);

        if (analysis.isAbsence) {
          const absType = this.classifyRetentionAttendanceType(analysis.absenceReason);
          if (!absType) return;

          if (inAcademicYear) {
            if (absType === 'ill') annualIllDays += 1;
            else if (absType === 'unrec') annualUnrecDays += 1;
            else annualEtcDays += 1;
          }
          if (!inQueryPeriod) return;

          if (absType === 'ill') illDays += 1;
          else if (absType === 'unrec') unrecDays += 1;
          else etcDays += 1;

          if (isFuture) scheduledDays += 1;
          else confirmedDays += 1;

          const reason = this.getDailyReason(
            st.studentId,
            dateStr,
            overridesMap,
            null,
            (raw) => this.classifyRetentionAttendanceType(raw) === absType
          ) || this.getDailyReason(
            st.studentId,
            dateStr,
            overridesMap,
            null,
            (raw) => !!this.classifyRetentionAttendanceType(raw)
          ) || '';

          const typeLabel = `${typeNameMap[absType]} 결석`;
          details.push({
            dateStr,
            dayOfWeek,
            kind: typeLabel,
            absType,
            periodsLabel: retentionSessions.map(s => String(s.period)).join(','),
            reason: reason || typeLabel,
            isFuture
          });
        } else if (inQueryPeriod) {
          const kinds = [];
          const lateType = analysis.isLate ? this.classifyRetentionAttendanceType(analysis.lateReason) : '';
          if (lateType) {
            lateCount += 1;
            kinds.push(`${typeNameMap[lateType]} 지각`);
          }
          const earlyType = analysis.isEarlyLeave ? this.classifyRetentionAttendanceType(analysis.earlyLeaveReason) : '';
          if (earlyType) {
            earlyLeaveCount += 1;
            kinds.push(`${typeNameMap[earlyType]} 조퇴`);
          }
          const skipType = analysis.isClassSkipped ? this.classifyRetentionAttendanceType(analysis.skipReason) : '';
          if (skipType) {
            classSkippedCount += 1;
            kinds.push(`${typeNameMap[skipType]} 결과`);
          }
          if (kinds.length > 0) {
            const reason = this.getDailyReason(
              st.studentId,
              dateStr,
              overridesMap,
              null,
              (raw) => !!this.classifyRetentionAttendanceType(raw)
            ) || '';
            details.push({
              dateStr,
              dayOfWeek,
              kind: kinds.join('·'),
              absType: lateType || earlyType || skipType,
              periodsLabel: retentionSessions.map(s => String(s.period)).join(','),
              reason: reason || kinds.join('·'),
              isFuture
            });
          }
        }
      });

      const absenceDays = illDays + unrecDays + etcDays;
      const annualAbsenceDays = annualIllDays + annualUnrecDays + annualEtcDays;
      const basisAbsenceDays = isPartialPeriod ? annualAbsenceDays : absenceDays;
      const remainingDays = allowedDays - basisAbsenceDays;
      let statusFlag = 'none';
      if (basisAbsenceDays >= retentionDays) statusFlag = 'confirmed';        // 유급 확정
      else if (basisAbsenceDays >= riskThreshold) statusFlag = 'over';   // 유급 위험
      else if (basisAbsenceDays >= nearThreshold) statusFlag = 'near';
      else if (absenceDays > 0 || annualAbsenceDays > 0 || lateCount + earlyLeaveCount + classSkippedCount > 0) statusFlag = 'normal';

      if (absenceDays > 0) hasAbsenceCount += 1;
      if (statusFlag === 'over') retentionCount += 1;
      else if (statusFlag === 'confirmed') confirmedCount += 1;
      else if (statusFlag === 'near') nearCount += 1;
      totalAbsenceDaysSum += absenceDays;

      return {
        student: st,
        grade: this.getStudentGrade(st),
        ban: st.ban,
        num: st.num,
        studentId: st.studentId,
        name: st.name,
        pRemark: st.pRemark || '',
        isWithdrawn: !this.isStudentEnrolledOnDate(st, todayStr),
        illDays,
        unrecDays,
        etcDays,
        absenceDays,
        annualIllDays,
        annualUnrecDays,
        annualEtcDays,
        annualAbsenceDays: basisAbsenceDays,
        confirmedDays,
        scheduledDays,
        lateCount,
        earlyLeaveCount,
        classSkippedCount,
        remainingDays,
        statusFlag,
        details
      };
    }).sort((a, b) =>
      (Number(a.grade) - Number(b.grade)) ||
      (Number(a.ban) - Number(b.ban)) ||
      (Number(a.num) - Number(b.num))
    );

    return {
      availableGrades,
      academicDays,
      academicYear,
      yearStart,
      yearEnd,
      isPartialPeriod,
      allowedDays,
      retentionDays,
      riskThreshold,
      nearThreshold,
      startDate,
      endDate,
      todayStr,
      includeWithdrawn,
      summary: {
        totalStudentsCount: rows.length,
        currentEnrolledCount: currentEnrolledStudents.length,
        withdrawnCount: withdrawnStudents.length,
        totalWithWithdrawnCount: periodStudents.length,
        hasAbsenceCount,
        retentionCount,
        confirmedCount,
        nearCount,
        totalAbsenceDaysSum,
        loadedOverridesInPeriod
      },
      rows
    };
  },

  /**
   * 출결기록 점검사항:
   * 선택한 단일 점검 타겟(options.target)에 맞춰 점검 대상을 빠르게 집중 집계
   * - 'missing_reason' (기본): 출결구분은 체크되어 있으나 사유가 누락된 건
   * - 'pending_missing': 출결구분·사유가 모두 미입력('미(미입력)')된 건
   * - 'approved_review': 인(체험)·인(공결) 세부 분류 오분류/사유 누락 의심 건
   * - 'full_day_non_absence': 조회~종례 전체 유효 교시가 빠졌으나 결석이 아닌 지각·조퇴·결과로 처리된 건
   * - 'withdrawn_after': 자퇴·전출·유예 변동일 이후 출결 기록 잔존 건
   */
  /**
   * 출결로 인한 학점 미이수 점검 (고교학점제: 과목별 실제 수업 횟수의 2/3 미만 출석 → 미이수)
   *  · 분모: 그 학기 과목의 수업 횟수 (학기 전체 예정, 학사일정의 휴업·시험·행사·요일 교체 반영, 재적 기간만)
   *  · 결시: 질병·미인정·기타 결석·지각·조퇴·결과로 빠진 교시 (출석인정·특수학급 수업·파스·순회는 결시 아님)
   *  · 허용 결시 = 수업 횟수 − 올림(수업 횟수 × 2/3). 넘으면 미이수
   *  · 남은 허용 결시가 허용의 10% 이하 → 위험, 30% 이하 → 주의
   *  · 창체는 과목별로 따지지 않음 (학년 수업일수 2/3 = 유급 기준과 같음)
   *  · 시간표는 지금 등록된 개인별 시간표 하나로 셈
   */
  calculateCreditShortfall(allStudents, holidaysMap, overridesMap, registryMap = null, options = {}) {
    const ay = Number(options.academicYear) || 2026;
    const todayStr = String(options.todayStr || this.getTodayInfo().dateStr || '').trim();
    const b = this.resolveSemesterBounds(ay, holidaysMap);
    const autoSem = (todayStr && todayStr >= b.sem2Start) ? 2 : 1;
    const sem = Number(options.semester) === 1 || Number(options.semester) === 2 ? Number(options.semester) : autoSem;
    const semStart = sem === 1 ? b.sem1Start : b.sem2Start;
    const semEnd = sem === 1 ? b.sem1End : b.sem2End;
    const warnRatio = 0.3;
    const dangerRatio = 0.1;
    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const perDay = AcademicConfig.periodsPerDay || {};

    const students = (allStudents || []).filter(st =>
      (String(options.grade || 'all') === 'all' || this.getStudentGrade(st) === String(options.grade)) &&
      (String(options.ban || 'all') === 'all' || Number(st.ban) === Number(options.ban)) &&
      (this.isStudentEnrolledOnDate(st, todayStr && todayStr < semEnd ? todayStr : semEnd) || this.isStudentEnrolledOnDate(st, semStart))
    );

    // 학기 날짜 (평일)
    const dates = [];
    for (let d = new Date(semStart + 'T00:00:00'); ; d.setDate(d.getDate() + 1)) {
      const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      if (ds > semEnd) break;
      const dow = dayNames[d.getDay()];
      if (dow === '일' || dow === '토') continue;
      dates.push({ ds, dow });
      if (dates.length > 400) break;
    }

    // 학년별: 날짜·교시 → 실제 시간표 칸 ('월2') (창체·시험·행사·휴업은 제외)
    const slotCache = new Map();
    const slotsOfGrade = (grade) => {
      if (slotCache.has(grade)) return slotCache.get(grade);
      const list = [];
      for (const { ds, dow } of dates) {
        if (this.isNonSchoolHoliday(holidaysMap, ds, grade)) continue;
        for (let p = 1; p <= 7; p++) {
          const key = this.getEffectiveScheduleKey(holidaysMap, ds, dow, p, grade);
          if (!key) continue;
          const kd = key.slice(0, 1);
          const kp = Number(key.slice(1));
          if (!kp || kp > (perDay[kd] || 7)) continue;
          if (/^수[56]$/.test(key)) continue;   // 창체
          if (this.getPeriodClassRule(holidaysMap, ds, p, grade).changcheMark) continue;
          list.push({ ds, dow, p, key });
        }
      }
      slotCache.set(grade, list);
      return list;
    };

    // 학생별 결시 기록이 있는 날짜 (출결기록·대장)
    const recDates = new Map();
    const addRec = (sid, ds) => {
      if (!sid || !ds || ds < semStart || ds > semEnd) return;
      if (!recDates.has(sid)) recDates.set(sid, new Set());
      recDates.get(sid).add(ds);
    };
    if (overridesMap instanceof Map) overridesMap.forEach((rec) => { if (rec && rec.date) addRec(String(rec.studentId || '').trim(), String(rec.date).trim()); });
    if (registryMap instanceof Map) registryMap.forEach((_, k) => { const [ds, , sid] = String(k).split('_'); addRec(String(sid || '').trim(), ds); });

    const rows = [];
    let checkedStudents = 0;
    for (const st of students) {
      const sid = String(st.studentId || '').trim();
      const tt = st.timetable || {};
      if (!Object.values(tt).some(x => x && x.subj && x.subj !== '-')) continue;
      checkedStudents++;
      const grade = this.getStudentGrade(st);
      const hasWeekly = (Array.isArray(st.notes) && st.notes.some(n => n.kind === '정기출결' || this.SUSPENSION_NOTE_KINDS.includes(n.kind)))
        || (!Array.isArray(st.notes) && st.weeklyAtt && Object.values(st.weeklyAtt).some(w => w && w.type));
      const rd = recDates.get(sid) || new Set();
      const bySubj = new Map();
      for (const sl of slotsOfGrade(grade)) {
        if (!this.isStudentEnrolledOnDate(st, sl.ds)) continue;
        const cell = tt[sl.key];
        const subj = String(cell?.subj || '').trim();
        if (!subj || subj === '-') continue;
        if (!bySubj.has(subj)) bySubj.set(subj, { subj, fullSubj: String(cell?.fullSubj || '').trim() || this.expandSubjectFullName(subj), total: 0, held: 0, absent: 0, pending: 0, details: [] });
        const g = bySubj.get(subj);
        g.total++;
        if (todayStr && sl.ds > todayStr) continue;
        g.held++;
        if (!rd.has(sl.ds) && !hasWeekly) continue;
        const stt = this.getEffectiveStudentPeriodStatus(st, sl.dow, sl.p, sl.ds, false, overridesMap, registryMap);
        if (stt.isPresent) continue;
        let kind = '';
        if (stt.isOverridden) {
          if (this.isPendingMissingAttendanceStatus(stt.rawStatus)) { g.pending++; continue; }
          kind = this.classifyRetentionAttendanceType(stt.rawStatus);
        } else if (stt.category === 'jilbyeong') kind = 'ill';
        else if (stt.category === 'miinjeong') kind = 'unrec';
        else if (stt.category === 'gita') kind = 'etc';
        if (!kind) continue;
        g.absent++;
        g.details.push({ date: sl.ds, period: sl.p, status: stt.rawStatus || stt.text || '', kind });
      }
      for (const g of bySubj.values()) {
        if (!g.total) continue;
        const need = Math.ceil(g.total * 2 / 3);
        const allowed = g.total - need;
        const remaining = allowed - g.absent;
        let level = '';
        if (remaining < 0) level = 'fail';
        else if (remaining <= allowed * dangerRatio) level = 'danger';
        else if (remaining <= allowed * warnRatio) level = 'warn';
        if (!level) continue;
        if (level === 'danger' && g.absent === 0) continue;   // 허용 결시 0 (수업이 아주 적음) 인데 결시 없음
        rows.push({
          studentId: sid, ban: st.ban, num: st.num, name: st.name, grade,
          subject: g.subj, fullSubject: g.fullSubj, total: g.total, held: g.held, need, allowed,
          absent: g.absent, remaining, pending: g.pending, level, details: g.details
        });
      }
    }
    const order = { fail: 0, danger: 1, warn: 2 };
    rows.sort((a, c) => order[a.level] - order[c.level] || Number(a.ban) - Number(c.ban) || Number(a.num) - Number(c.num) || a.subject.localeCompare(c.subject, 'ko'));
    return {
      target: 'credit_shortfall', academicYear: ay, semester: sem, semStart, semEnd, startDate: semStart, endDate: semEnd, todayStr,
      warnRatio, dangerRatio,
      summary: {
        checkedStudents,
        failCount: rows.filter(r => r.level === 'fail').length,
        dangerCount: rows.filter(r => r.level === 'danger').length,
        warnCount: rows.filter(r => r.level === 'warn').length,
        studentCount: new Set(rows.map(r => r.studentId)).size
      },
      rows
    };
  },

  calculateAttendanceAuditErrors(allStudents, holidaysMap, overridesMap, registryMap = null, options = {}) {
    const target = String(options.target || 'missing_reason').trim();
    const startDate = String(options.startDate || '2026-03-01').trim();
    const endDate = String(options.endDate || '2027-02-28').trim();
    const monthFilter = String(options.month || 'all').trim();
    const todayStr = String(options.todayStr || this.getTodayInfo().dateStr || '').trim();
    const includeWithdrawn = target === 'withdrawn_after' ? true : !!options.includeWithdrawn;

    const {
      availableGrades,
      periodStudents,
      currentEnrolledStudents,
      withdrawnStudents,
      filteredStudents
    } = this.filterEnrolledStudents(allStudents, {
      grade: options.grade,
      ban: options.ban,
      startDate,
      endDate,
      todayStr,
      includeWithdrawn
    });

    const studentSource = target === 'withdrawn_after'
      ? (allStudents || []).filter(st =>
          (String(options.grade || 'all') === 'all' || this.getStudentGrade(st) === String(options.grade)) &&
          (String(options.ban || 'all') === 'all' || Number(st.ban) === Number(options.ban))
        )
      : filteredStudents;
    const studentById = new Map(studentSource.map(st => [String(st.studentId || '').trim(), st]));
    const periodOrder = ['조', 1, 2, 3, 4, 5, 6, 7, '종'];
    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const isChangcheMarker = (raw) => /^(창|자|동|봉|진)$/.test(String(raw || '').trim());

    let loadedOverridesInPeriod = 0;
    const groupedByStudentDate = new Map();
    const neisCatByGroupKey = new Map();

    if (overridesMap instanceof Map) {
      overridesMap.forEach((rec) => {
        if (!rec || !rec.date) return;
        const dateStr = String(rec.date).trim();
        if (dateStr < startDate || dateStr > endDate) return;
        if (monthFilter !== 'all' && !dateStr.startsWith(`${monthFilter}-`)) return;

        loadedOverridesInPeriod += 1;

        const studentId = String(rec.studentId || String(rec.key || '').split('_')[2] || '').trim();
        const st = studentById.get(studentId);
        if (!st) return;

        const isEnrolled = this.isStudentEnrolledOnDate(st, dateStr);
        if (target === 'withdrawn_after') {
          if (isEnrolled) return;
        } else if (!isEnrolled) {
          return;
        }

        const rawStatus = String(rec.status || '').trim();
        if (!rawStatus || rawStatus === '출석' || rawStatus === '현' || isChangcheMarker(rawStatus)) return;

        if (String(rec.period || '').trim() === '구분') {
          neisCatByGroupKey.set(`${studentId}|${dateStr}`, rawStatus);
          return;
        }

        const periodVal = (rec.period === '조' || rec.period === '종')
          ? rec.period
          : parseInt(rec.period, 10);
        if (!periodOrder.includes(periodVal)) return;

        const stGrade = this.getStudentGrade(st);
        if (holidaysMap && (this.isNonSchoolHoliday(holidaysMap, dateStr, stGrade) || this.isPeriodCancelled(holidaysMap, dateStr, periodVal, stGrade))) {
          return;
        }

        const groupKey = `${studentId}|${dateStr}`;
        if (!groupedByStudentDate.has(groupKey)) {
          groupedByStudentDate.set(groupKey, {
            student: st,
            date: dateStr,
            sessionsByPeriod: new Map()
          });
        }
        groupedByStudentDate.get(groupKey).sessionsByPeriod.set(periodVal, {
          period: periodVal,
          rawStatus,
          isPendingMissing: this.isPendingMissingAttendanceStatus(rawStatus)
        });
      });
    }

    const rows = [];
    const affectedStudentSet = new Set();

    groupedByStudentDate.forEach((group) => {
      const { student, date, sessionsByPeriod } = group;
      const sessions = Array.from(sessionsByPeriod.values())
        .sort((a, b) => periodOrder.indexOf(a.period) - periodOrder.indexOf(b.period));
      if (sessions.length === 0) return;

      const markedSessions = sessions.filter(s => !s.isPendingMissing);
      const pendingSessions = sessions.filter(s => s.isPendingMissing);
      const dailyReason = this.getDailyReason(student.studentId, date, overridesMap, registryMap);

      let errorType = '';
      let errorLabel = '';
      let errorDetail = '';
      let targetSessions = sessions;

      if (target === 'missing_reason') {
        if (markedSessions.length === 0 || dailyReason) return;
        errorType = 'missing_reason';
        errorLabel = '사유 누락';
        errorDetail = '교시별 출결 구분은 체크되어 있으나 사유가 입력되어 있지 않습니다.';
        targetSessions = markedSessions;
      } else if (target === 'pending_missing') {
        if (pendingSessions.length === 0) return;
        errorType = 'pending_missing';
        errorLabel = '구분·사유 미입력';
        errorDetail = '결시교시만 체크되고 출결구분·사유가 모두 미입력 상태입니다. (통계 제외)';
        targetSessions = pendingSessions;
      } else if (target === 'approved_review') {
        const approvedSessions = markedSessions.filter(s =>
          s.rawStatus.startsWith('인') || s.rawStatus.includes('체험') || s.rawStatus.includes('공결') || s.rawStatus === '체'
        );
        if (approvedSessions.length === 0) return;

        const hasExperience = approvedSessions.some(s =>
          s.rawStatus === '인(체험)' || s.rawStatus === '체' || s.rawStatus.includes('체험')
        );
        const hasGenericApproved = approvedSessions.some(s =>
          s.rawStatus === '인(기타)' || s.rawStatus === '인' || s.rawStatus === '출석인정'
        );

        if (hasExperience && dailyReason && this.isUnapprovedPrepReason(dailyReason, true)) {
          errorLabel = '미인정 사유 의심';
          errorDetail = `인(체험)에 미인정성 사유('${dailyReason}')가 포함되어 있습니다.`;
        } else if (hasExperience && dailyReason && this.isNonExperienceReason(dailyReason, student)) {
          errorLabel = '공결 오분류 의심';
          errorDetail = `인(체험)에 공결성 사유('${dailyReason}')가 기록되어 있습니다.`;
        } else if (hasExperience && !dailyReason) {
          errorLabel = '체험 사유 공란';
          errorDetail = '인(체험)으로 체크되어 있으나 사유가 비어 있습니다.';
        } else if (hasGenericApproved) {
          errorLabel = '세부 구분 미확정';
          errorDetail = `출석인정 세부 5종(생리·체험·공결·전염병·경조사)이 확정되지 않았습니다.${dailyReason ? ` (사유: ${dailyReason})` : ''}`;
        } else {
          return;
        }
        errorType = 'approved_review';
        targetSessions = approvedSessions;
      } else if (target === 'home_study_review') {
        // 출결특기사항(개인별)의 출석정지·가정학습(징계·분리)·숙려제 기간과 다른 기록, 징계성 사유인데 출석인정인 기록
        if (markedSessions.length === 0) return;
        const approvedSessions = markedSessions.filter(s =>
          s.rawStatus.startsWith('인') || s.rawStatus.includes('체험') || s.rawStatus.includes('공결') || s.rawStatus === '체'
        );
        const noteOn = this.getSuspensionNoteOn(student, date);
        const kindLabel = { 출석정지: '출석정지', 가정학습: '가정학습(징계·분리)', 숙려제: '학업중단숙려제' };
        const isSusp = !!dailyReason && this.isDisciplinarySuspensionReason(dailyReason);
        const isHome = !!dailyReason && /가정학습/.test(String(dailyReason).replace(/\s+/g, ''));
        const unclear = markedSessions.filter(s => s.rawStatus !== '인(체험)' && s.rawStatus !== '체' && !this.isUnexcusedAttendanceStatus(s.rawStatus));
        if (noteOn && !noteOn.approved && approvedSessions.length > 0) {
          errorLabel = `특기사항 ${kindLabel[noteOn.kind]}(미인정)과 다름`;
          errorDetail = `출결특기사항(개인별)에 이 기간이 ${kindLabel[noteOn.kind]} · 미인정으로 되어 있는데 출결기록은 출석인정입니다. 학점·유급 계산에서 출석으로 잡히므로 맞는지 확인하세요.`;
          targetSessions = approvedSessions;
        } else if (noteOn) {
          return;   // 특기사항대로 (숙려제 불참일 미인정 등은 정상)
        } else if (isSusp && approvedSessions.length > 0) {
          errorLabel = '징계성 출석정지 · 출석인정 처리';
          errorDetail = `사유('${dailyReason}')가 징계·학교폭력 조치에 따른 출석정지로 보이는데 출석인정으로 처리되어 있습니다. 출석정지는 미인정 결석이며 학점 출석률에서도 결시로 셉니다.`;
          targetSessions = approvedSessions;
        } else if (isHome && !isSusp && unclear.length > 0) {
          errorLabel = '가정학습 성격 확인';
          errorDetail = `사유('${dailyReason}')가 가정학습인데 구분이 인(체험)도 미인정도 아닙니다. 학생이 신청한 가정학습이면 인(체험)으로, 징계·분리 가정학습이면 출결특기사항(개인별)에 '가정학습(징계·분리)' 기간으로 넣으세요.`;
          targetSessions = unclear;
        } else {
          return;
        }
        errorType = 'home_study_review';
      } else if (target === 'full_day_non_absence') {
        const neisCatRaw = neisCatByGroupKey.get(`${student.studentId}|${date}`) || '';
        const neisKinds = this.extractNeisAttendanceKinds(neisCatRaw);
        if (neisKinds.length === 0 || neisKinds.includes('결석')) return;

        const dObjCheck = new Date(`${date}T00:00:00`);
        if (isNaN(dObjCheck.getTime())) return;
        const dowIdxCheck = dObjCheck.getDay();
        if (dowIdxCheck === 0 || dowIdxCheck === 6) return;
        const dowCheck = dayNames[dowIdxCheck];
        const stGradeCheck = this.getStudentGrade(student);
        if (holidaysMap && this.isNonSchoolHoliday(holidaysMap, date, stGradeCheck)) return;

        const maxPCheck = AcademicConfig.periodsPerDay[dowCheck] || 6;
        const daySlots = ['조'];
        for (let p = 1; p <= maxPCheck; p++) daySlots.push(p);
        daySlots.push('종');
        const activeSlots = holidaysMap
          ? daySlots.filter(p => !this.isPeriodCancelled(holidaysMap, date, p, stGradeCheck))
          : daySlots;
        if (activeSlots.length === 0) return;

        const hasReg = !!(registryMap instanceof Map && activeSlots.some(p => registryMap.has(`${date}_${p}_${student.studentId}`)));
        if (hasReg) return;

        const allActiveAbsent = activeSlots.every(p => {
          const eff = this.getEffectiveStudentPeriodStatus(student, dowCheck, p, date, false, overridesMap, registryMap);
          return eff && !eff.isPresent && !eff.isPendingMissing;
        });
        if (!allActiveAbsent) return;

        errorType = 'full_day_non_absence';
        errorLabel = `${neisCatRaw || neisKinds.join('·')} (전교시 결시)`;
        errorDetail = `조회~종례 전체 유효 교시(${activeSlots.length}교시)가 모두 결시로 체크되어 있으나 NEIS 구분은 '${neisCatRaw || neisKinds.join('·')}'(으)로 처리되어 있습니다.`;
        targetSessions = markedSessions.length > 0 ? markedSessions : sessions;
      } else if (target === 'withdrawn_after') {
        errorType = 'withdrawn_after';
        errorLabel = '변동일 이후 기록';
        errorDetail = `학적 변동(${student.pRemark || '제적/전출/자퇴'}) 이후 날짜에 출결 기록이 남아 있습니다.`;
        targetSessions = sessions;
      } else {
        return;
      }

      const dObj = new Date(`${date}T00:00:00`);
      const dayOfWeek = !isNaN(dObj.getTime()) ? dayNames[dObj.getDay()] : '';
      const stGrade = this.getStudentGrade(student);
      let dayMaxClassPeriod = 0;
      if (dayOfWeek && dayOfWeek !== '토' && dayOfWeek !== '일') {
        if (!(holidaysMap && this.isNonSchoolHoliday(holidaysMap, date, stGrade))) {
          const maxP = AcademicConfig.periodsPerDay[dayOfWeek] || 6;
          for (let p = 1; p <= maxP; p++) {
            if (!(holidaysMap && this.isPeriodCancelled(holidaysMap, date, p, stGrade))) {
              dayMaxClassPeriod = p;
            }
          }
        }
      }

      const neisCatRaw = neisCatByGroupKey.get(`${student.studentId}|${date}`) || '';
      const neisKinds = this.extractNeisAttendanceKinds(neisCatRaw);
      const dailyAnalysis = (dayOfWeek && dayOfWeek !== '토' && dayOfWeek !== '일')
        ? this.analyzeDailyAttendance(student, dayOfWeek, date, overridesMap, false, registryMap, holidaysMap)
        : null;

      let attendanceKinds = [];
      if (dailyAnalysis && !dailyAnalysis.isNormal && !dailyAnalysis.isExcluded) {
        if (dailyAnalysis.isAbsence) {
          attendanceKinds = ['결석'];
        } else {
          if (dailyAnalysis.isLate) attendanceKinds.push('지각');
          if (dailyAnalysis.isEarlyLeave) attendanceKinds.push('조퇴');
          if (dailyAnalysis.isClassSkipped) attendanceKinds.push('결과');
        }
      } else if (neisKinds.length > 0) {
        attendanceKinds = [...neisKinds];
      } else if (targetSessions.some(s => !s.isPendingMissing)) {
        const nonPendingPeriods = targetSessions.filter(s => !s.isPendingMissing).map(s => s.period);
        const dayAllSlots = ['조'];
        for (let p = 1; p <= (dayMaxClassPeriod || 6); p++) dayAllSlots.push(p);
        dayAllSlots.push('종');
        const activeSlots = holidaysMap
          ? dayAllSlots.filter(p => !this.isPeriodCancelled(holidaysMap, date, p, stGrade))
          : dayAllSlots;
        if (activeSlots.length > 0) {
          const allAbsent = activeSlots.every(p => nonPendingPeriods.includes(p));
          if (allAbsent) {
            attendanceKinds = ['결석'];
          } else {
            const firstSlot = activeSlots[0];
            const lastSlot = activeSlots[activeSlots.length - 1];
            const startsAtFirst = nonPendingPeriods.includes(firstSlot);
            const endsAtLast = nonPendingPeriods.includes(lastSlot);
            if (startsAtFirst) attendanceKinds.push('지각');
            if (endsAtLast) attendanceKinds.push('조퇴');
            if (!startsAtFirst && !endsAtLast) attendanceKinds.push('결과');
          }
        }
      }

      const statusCounts = new Map();
      targetSessions.forEach(s => {
        const raw = String(s.rawStatus || '').trim();
        const label = s.isPendingMissing
          ? '미(미입력)'
          : (raw.startsWith('인(') ? raw : (this.getStatusDisplayText(raw) || raw));
        statusCounts.set(label, (statusCounts.get(label) || 0) + 1);
      });
      const statusLabels = Array.from(statusCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([label]) => label);
      const baseStatusText = statusLabels.join(', ');
      const statusLabel = attendanceKinds.length > 0
        ? `${attendanceKinds.join('·')} (${baseStatusText})`
        : baseStatusText;

      affectedStudentSet.add(student.studentId);
      rows.push({
        studentId: student.studentId,
        grade: stGrade,
        ban: student.ban,
        num: student.num,
        name: student.name,
        pRemark: student.pRemark || '',
        isWithdrawn: !this.isStudentEnrolledOnDate(student, todayStr),
        date,
        month: date.slice(0, 7),
        dayOfWeek,
        dayMaxClassPeriod,
        attendanceKind: attendanceKinds.join('·'),
        periods: targetSessions.map(s => s.period),
        periodsLabel: targetSessions.map(s => s.period).join(','),
        periodCount: targetSessions.length,
        statusLabel,
        reason: dailyReason || '',
        errorType,
        errorLabel,
        errorDetail
      });
    });

    rows.sort((a, b) =>
      b.date.localeCompare(a.date) ||
      (Number(a.grade) - Number(b.grade)) ||
      (Number(a.ban) - Number(b.ban)) ||
      (Number(a.num) - Number(b.num))
    );

    return {
      target,
      availableGrades,
      startDate,
      endDate,
      monthFilter,
      todayStr,
      includeWithdrawn,
      summary: {
        totalErrors: rows.length,
        affectedStudentCount: affectedStudentSet.size,
        currentEnrolledCount: currentEnrolledStudents.length,
        withdrawnCount: withdrawnStudents.length,
        totalWithWithdrawnCount: periodStudents.length,
        loadedOverridesInPeriod
      },
      rows
    };
  }
};
