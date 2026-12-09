// ────────────────────────────────────────────────────────────────
// 꼼스카 공용 인쇄 양식: A4 세로, 여백 상하좌우 20mm (본문 폭 170mm)
//  · 표는 칸 폭을 고정(table-layout: fixed) → 긴 글자·서명 이미지가 있어도 종이 밖으로 나가지 않음
//    (각 양식은 첫 줄 <th> 에 width % 를 주어 합이 100% 가 되게 맞춤)
//  · 칸 안의 긴 글자는 줄을 바꿈, 서명 이미지는 칸 폭 안으로 줄임
//  · 인쇄할 때는 앱 화면(#root)을 숨기고 .sca-print-portal 만 보여 줌
// ────────────────────────────────────────────────────────────────
export const PRINT_MARGIN_MM = 20;
export const PRINT_BODY_WIDTH_MM = 210 - PRINT_MARGIN_MM * 2;   // 170mm

export const A4_PRINT_CSS = `
.sca-print-portal { display: none; }
@media print {
  @page { size: A4 portrait; margin: ${PRINT_MARGIN_MM}mm; }
  html, body { width: auto !important; min-width: 0 !important; }
  body > #root { display: none !important; }
  .sca-print-portal {
    display: block !important; width: 100% !important; max-width: ${PRINT_BODY_WIDTH_MM}mm !important;
    margin: 0 !important; padding: 0 !important; box-sizing: border-box;
    font-family: 'Pretendard', -apple-system, 'Malgun Gothic', sans-serif; color: #000;
  }
  .sca-print-portal * { box-sizing: border-box; }
  .sca-print-page { page-break-after: always; break-after: page; }
  .sca-print-page:last-child { page-break-after: auto; break-after: auto; }
  .sca-print-portal table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 9pt; }
  .sca-print-portal th, .sca-print-portal td {
    border: 1px solid #000; padding: 2px 3px; text-align: center;
    word-break: keep-all; overflow-wrap: anywhere; overflow: hidden;
  }
  .sca-print-portal th { background: #eee !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sca-print-portal tr { page-break-inside: avoid; break-inside: avoid; }
  .sca-print-portal thead { display: table-header-group; }
  .sca-print-portal img { display: block; max-width: 100% !important; width: auto; object-fit: contain; }
}
`;

// 화면 미리 보기(170mm 폭 = 약 643px)도 인쇄와 같은 규칙으로
export const A4_PREVIEW_CSS = `
.sca-preview { box-sizing: content-box; }
.sca-preview table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 12px; }
.sca-preview th, .sca-preview td { border: 1px solid #000; padding: 3px 4px; text-align: center; word-break: keep-all; overflow-wrap: anywhere; overflow: hidden; }
.sca-preview th { background: #eee; }
.sca-preview img { display: block; max-width: 100%; width: auto; object-fit: contain; }
`;
