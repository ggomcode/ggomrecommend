import * as XLSX from 'xlsx';

// ────────────────────────────────────────────────────────────────
// 감독 배정 후보 엑셀 (양식 내려받기 / 읽기)
//  A 순번 · B 성명 · C 부서 · D 생년월일
//  E 1학기 재직시작일 · F 1학기 재직종료일 · G 2학기 재직시작일 · H 2학기 재직종료일
//  I 희망요일 · J 월요일불가 · K 화요일불가 · L 수요일불가 · M 목요일불가 · N 금요일불가 · O 토요일불가
//  P 감독 비희망 · Q 메모
//  재직 칸: 날짜 / 빈칸(계속 근무) / '휴직'(그 학기 근무 안 함). 2학기 두 칸이 비면 2학기 재직
// ────────────────────────────────────────────────────────────────
export const DAYS = ['월', '화', '수', '목', '금', '토'];

export const HEADERS = [
    '순번', '성명', '부서', '생년월일',
    '1학기 재직시작일', '1학기 재직종료일', '2학기 재직시작일', '2학기 재직종료일',
    '희망요일', '월요일불가', '화요일불가', '수요일불가', '목요일불가', '금요일불가', '토요일불가',
    '감독 비희망', '메모',
];

const LEAVE_WORDS = ['휴직', '미재직', 'X', 'x', '×', '0'];
const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// 날짜 칸 → { date: 'YYYY-MM-DD' } | { leave: true } | { empty: true } | { error }
export function readDateCell(v, year) {
    if (v === undefined || v === null || String(v).trim() === '') return { empty: true };
    if (v instanceof Date && !isNaN(v)) return { date: ymd(v.getFullYear(), v.getMonth() + 1, v.getDate()) };
    if (typeof v === 'number' && v > 1000 && v < 100000) {
        const p = XLSX.SSF.parse_date_code(v);
        if (p) return { date: ymd(p.y, p.m, p.d) };
    }
    const s = String(v).trim();
    if (LEAVE_WORDS.includes(s)) return { leave: true };
    if (['재직', 'O', 'o', '○', '1'].includes(s)) return { empty: true };   // '재직' 등으로 적힌 칸도 빈 칸으로 봄
    let m = s.match(/^(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);
    if (m) return { date: ymd(+m[1], +m[2], +m[3]) };
    m = s.match(/^(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);   // 월.일 만 쓴 경우: 3~12월은 그 학년도, 1~2월은 다음 해
    if (m && year) {
        const mon = +m[1];
        return { date: ymd(mon >= 3 ? year : year + 1, mon, +m[2]) };
    }
    return { error: `날짜로 읽을 수 없음: '${s}'` };
}

export function readBirthYear(v) {
    if (v === undefined || v === null || String(v).trim() === '') return null;
    if (v instanceof Date && !isNaN(v)) return v.getFullYear();
    if (typeof v === 'number') {
        if (v >= 1900 && v <= 2100) return v;
        if (v > 1000 && v < 100000) { const p = XLSX.SSF.parse_date_code(v); if (p) return p.y; }
    }
    const s = String(v).trim();
    let m = s.match(/^(19|20)\d{2}/);
    if (m) return +s.slice(0, 4);
    m = s.match(/^(\d{2})[.\-/]?\d{2}[.\-/]?\d{2}$/);   // 690213 / 69.02.13
    if (m) { const yy = +m[1]; return yy > 30 ? 1900 + yy : 2000 + yy; }
    return null;
}

export const readDays = (v) => DAYS.filter((d) => String(v ?? '').includes(d));
const isMarked = (v) => { const s = String(v ?? '').trim(); return s !== '' && s !== '0' && s.toUpperCase() !== 'N'; };

// 엑셀 파일 → { rows, warnings }
export async function parseDutyExcel(file, year) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const raw = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    const rows = [];
    const warnings = [];
    const names = new Map();
    for (let i = 1; i < raw.length; i++) {
        const r = raw[i];
        const name = String(r[1] ?? '').trim();
        if (!name) continue;
        const line = i + 1;
        const w = (msg) => warnings.push({ line, name, msg });
        const sem = (a, b, label) => {
            const s = readDateCell(a, year), e = readDateCell(b, year);
            [s, e].forEach((x) => x.error && w(`${label} ${x.error}`));
            const leave = !!(s.leave || e.leave);
            const out = { start: leave ? null : s.date || null, end: leave ? null : e.date || null, leave };
            if (out.start && out.end && out.end < out.start) w(`${label} 종료일이 시작일보다 빠릅니다.`);
            return out;
        };
        const s1 = sem(r[4], r[5], '1학기');
        const s2 = sem(r[6], r[7], '2학기');
        const unavailable = DAYS.filter((_, k) => isMarked(r[9 + k]));
        const preferred = readDays(r[8]);
        const clash = preferred.filter((d) => unavailable.includes(d));
        if (clash.length) w(`희망요일(${clash.join(',')})이 불가요일과 겹칩니다. 불가가 우선합니다.`);
        if (String(r[8] ?? '').trim() && !preferred.length) w(`희망요일 '${r[8]}'을(를) 읽을 수 없습니다.`);
        if (String(r[3] ?? '').trim() && readBirthYear(r[3]) === null) w(`생년월일 '${r[3]}'을(를) 읽을 수 없습니다.`);
        const key = `${name}|${String(r[2] ?? '').trim()}`;
        if (names.has(key)) w(`같은 이름·부서가 ${names.get(key)}행에도 있습니다.`);
        names.set(key, line);
        rows.push({
            seq: Number(r[0]) || rows.length + 1,
            name,
            department: String(r[2] ?? '').trim() || null,
            birth_year: readBirthYear(r[3]),
            s1_start: s1.start, s1_end: s1.end, s1_leave: s1.leave,
            s2_start: s2.start, s2_end: s2.end, s2_leave: s2.leave,
            preferred_days: preferred.filter((d) => !unavailable.includes(d)),
            unavailable_days: unavailable,
            opt_out: isMarked(r[15]),
            memo: String(r[16] ?? '').trim() || null,
        });
    }
    return { rows, warnings };
}

// 양식 내려받기 (예시 4명 + 작성 방법)
export function downloadDutyTemplate(year, cafeName = '청람재') {
    const sample = [
        HEADERS,
        [1, '김선영', '교무부', '1969.02.13', '', '', '', '', '목', '', '', '', '', '', '', '', ''],
        [2, '이현', '학생부', '', '', '2026.04.30', '휴직', '', '월,수', '', '', '', '', '', 'O', '', '5월부터 육아휴직'],
        [3, '박민수', '연구부', '1988.07.21', '2026.03.16', '', '', '', '', 'O', '', '', '', 'O', 'O', '', '3월 16일 발령'],
        [4, '최유진', '교무부', '', '', '', '', '', '', '', '', '', '', '', '', 'O', '감독 참여 어려움'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(sample);
    ws['!cols'] = [6, 10, 10, 12, 15, 15, 15, 15, 10, 9, 9, 9, 9, 9, 9, 10, 22].map((w) => ({ wch: w }));
    const guide = XLSX.utils.aoa_to_sheet([
        [`${cafeName} 감독 배정 후보 작성 방법`],
        [],
        ['열', '항목', '쓰는 법'],
        ['A', '순번', '숫자. 비워도 됩니다.'],
        ['B', '성명', '필수. 감독표에 이 이름이 나옵니다.'],
        ['C', '부서', '예: 교무부. 하루 감독이 2명일 때 같은 부서끼리 짝을 짓고, 같은 부서를 이어서 배정할 때 씁니다.'],
        ['D', '생년월일', '비워도 됩니다. 1969.02.13 / 1969-02-13 / 1969 모두 가능. 나이순 정렬에만 쓰며 태어난 해만 저장합니다.'],
        ['E·F', '1학기 재직시작일·종료일', '날짜(2026.03.16 또는 3.16). 빈칸 = 계속 근무. 1학기에 근무하지 않으면 E칸에 "휴직".'],
        ['G·H', '2학기 재직시작일·종료일', '두 칸이 모두 비면 2학기 재직. 2학기에 근무하지 않으면(예: 5월부터 육아휴직) G칸에 "휴직".'],
        ['I', '희망요일', '예: 목 / 월,수. 되도록 이 요일에 배정합니다(반드시는 아님).'],
        ['J~O', '요일불가', '그 요일에 절대 배정하지 않을 때 O 표시.'],
        ['P', '감독 비희망', '감독에서 빼야 할 때 O 표시.'],
        ['Q', '메모', '참고 사항(배정에는 쓰지 않음).'],
        [],
        ['※ 4칸이 모두 비어 있으면 1년 내내 근무로 봅니다. 학기 중간 복직 등은 업로드 후 화면에서 사유와 함께 고치세요.'],
    ]);
    guide['!cols'] = [{ wch: 6 }, { wch: 24 }, { wch: 90 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '감독교사명단');
    XLSX.utils.book_append_sheet(wb, guide, '작성방법');
    XLSX.writeFile(wb, `${cafeName}_감독교사명단_양식_${year}.xlsx`);
}
