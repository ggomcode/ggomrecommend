// ────────────────────────────────────────────────────────────────
// 감독 서명 일시 표시 규칙 (서명부·출석부 인쇄, 통계에서 함께 사용)
//  · 감독한 날(당일) 서명 → 날짜만        예) 2026.12.09
//  · 그 뒤 날짜에 서명(사후 서명) → 날짜 + 시각  예) 2026.12.10 08:15
//  · 날짜 판단은 한국 시간 기준
// ────────────────────────────────────────────────────────────────
const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function seoulParts(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    if (isNaN(d)) return null;
    const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
    return { ymd: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
}

// slotDate: 'YYYY-MM-DD' (감독한 날), signedAt: ISO 문자열
// → { text, late } | null (서명 일시 기록 없음)
export function signedAtLabel(slotDate, signedAt) {
    const p = seoulParts(signedAt);
    if (!p) return null;
    const dateText = p.ymd.replace(/-/g, '.');
    const late = !!slotDate && p.ymd > slotDate;
    return { text: late ? `${dateText} ${p.hm}` : dateText, late };
}
