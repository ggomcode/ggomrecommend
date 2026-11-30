/**
 * AttendanceStatsView - 출결 관리 & 부가기능 > 출석 통계 뷰
 * 1차 기능: 학교장허가 교외체험학습 일수·현황 통계 (추후 통계 탭 확장 가능)
 */

import { escapeHtml } from '../models.js';

function formatDays(val) {
  const n = Math.round((Number(val) || 0) * 10) / 10;
  return Number.isInteger(n) ? `${n}일` : `${n.toFixed(1)}일`;
}

export const AttendanceStatsView = {
  /**
   * 출석 통계 메인 렌더링
   * @param {Object} statsResult RollbookModel.calculateExperienceLearningStats 반환값
   * @param {Object} options { subTab, statusFilter, expandedStudentIds }
   */
  render(statsResult, options = {}) {
    const subTab = options.subTab || 'experience';
    const statusFilter = options.statusFilter || 'all';
    const expandedSet = options.expandedStudentIds instanceof Set ? options.expandedStudentIds : new Set();

    const { limitDays, startDate, endDate, todayStr, summary, rows } = statsResult;

    const visibleRows = (rows || []).filter(r => {
      if (statusFilter === 'applied') return r.totalDays > 0;
      if (statusFilter === 'warning') return r.statusFlag === 'over' || r.statusFlag === 'near';
      return true;
    });

    const subTabBarHtml = `
      <div class="stats-subtabs no-print">
        <button type="button" class="stats-subtab-btn ${subTab === 'experience' ? 'active' : ''}" data-stats-subtab="experience">
          🎒 교외체험학습 신청·사용 현황
        </button>
        <span class="stats-subtab-hint">
          * 오전(조·1~4교시) 1시간↑ = 0.5일 / 오후(5~7교시·종례) 1시간↑ = 0.5일 / 양쪽 = 1일 · 공휴일·휴업일·주말 제외
        </span>
      </div>
    `;

    const kpiHtml = `
      <div class="today-kpi-grid stats-kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">조회 대상 학생</div>
          <div class="kpi-value">${summary.totalStudentsCount} <span class="kpi-unit">명</span></div>
          <div class="kpi-sub">조회 기간: <strong>${escapeHtml(startDate)} ~ ${escapeHtml(endDate)}</strong></div>
        </div>
        <div class="kpi-card kpi-present">
          <div class="kpi-label">체험학습 신청 학생</div>
          <div class="kpi-value">${summary.applicantCount} <span class="kpi-unit">명</span></div>
          <div class="kpi-sub">총 합산: <strong>${formatDays(summary.totalDaysSum)}</strong></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">확정(오늘까지) / 사전(미래)</div>
          <div class="kpi-value">${formatDays(summary.totalConfirmedDaysSum)} <span class="kpi-unit">+ ${formatDays(summary.totalScheduledDaysSum)}</span></div>
          <div class="kpi-sub">기준일(${escapeHtml(todayStr)}) 이후 사전입력 포함</div>
        </div>
        <div class="kpi-card ${summary.overLimitCount > 0 ? 'kpi-alert kpi-absence' : ''}">
          <div class="kpi-label">연간 허용 기준 (${formatDays(limitDays)})</div>
          <div class="kpi-value">${summary.overLimitCount} <span class="kpi-unit">명 초과</span></div>
          <div class="kpi-sub">주의(기준 -3일↑): <strong>${summary.nearLimitCount}명</strong> · 환경설정에서 변경 가능</div>
        </div>
      </div>
    `;

    const filterBarHtml = `
      <div class="stats-table-toolbar no-print">
        <div class="stats-filter-pills">
          <button type="button" class="pill-btn ${statusFilter === 'all' ? 'active' : ''}" data-stats-filter="all">
            전체 학생 (${rows.length}명)
          </button>
          <button type="button" class="pill-btn ${statusFilter === 'applied' ? 'active' : ''}" data-stats-filter="applied">
            신청 내역 있음 (${summary.applicantCount}명)
          </button>
          <button type="button" class="pill-btn ${statusFilter === 'warning' ? 'active' : ''}" data-stats-filter="warning">
            임박·초과자 (${summary.overLimitCount + summary.nearLimitCount}명)
          </button>
        </div>
        <div class="stats-toolbar-actions">
          <button type="button" id="exportStatsCsvBtn" class="pill-btn stats-export-btn" title="현재 조회 결과를 엑셀용 CSV로 다운로드">
            📥 CSV 다운로드
          </button>
        </div>
      </div>
    `;

    const bodyRowsHtml = visibleRows.length === 0
      ? `<tr><td colspan="14" style="padding: 28px; text-align: center; color: #94a3b8; font-size: 13px;">해당 조건에 맞는 학생 또는 교외체험학습 기록이 없습니다.</td></tr>`
      : visibleRows.map(r => {
          const isExpanded = expandedSet.has(r.studentId);
          let badgeHtml = `<span class="stats-badge stats-badge-none">-</span>`;
          if (r.statusFlag === 'over') {
            badgeHtml = `<span class="stats-badge stats-badge-over">초과 (+${formatDays(Math.abs(r.remainingDays))})</span>`;
          } else if (r.statusFlag === 'near') {
            badgeHtml = `<span class="stats-badge stats-badge-near">주의 (${formatDays(r.remainingDays)} 남음)</span>`;
          } else if (r.statusFlag === 'normal') {
            badgeHtml = `<span class="stats-badge stats-badge-normal">정상</span>`;
          }

          const remClass = r.remainingDays < 0 ? 'text-over' : (r.remainingDays <= 3 && r.totalDays > 0 ? 'text-near' : '');
          const mainRow = `
            <tr class="stats-student-row ${r.details.length > 0 ? 'has-details' : ''} ${r.statusFlag === 'over' ? 'row-over-limit' : ''}" data-action="toggle-stats-detail" data-student-id="${escapeHtml(r.studentId)}">
              <td>${r.ban}반</td>
              <td>${r.num}</td>
              <td class="font-mono">${escapeHtml(r.studentId)}</td>
              <td class="font-bold">${escapeHtml(r.name)}</td>
              <td class="text-muted">${escapeHtml(r.pRemark)}</td>
              <td>${r.fullDayCount > 0 ? `${r.fullDayCount}회` : '-'}</td>
              <td>${r.amHalfCount > 0 ? `${r.amHalfCount}회` : '-'}</td>
              <td>${r.pmHalfCount > 0 ? `${r.pmHalfCount}회` : '-'}</td>
              <td>${r.confirmedDays > 0 ? formatDays(r.confirmedDays) : '-'}</td>
              <td class="${r.scheduledDays > 0 ? 'text-future' : ''}">${r.scheduledDays > 0 ? `+${formatDays(r.scheduledDays)}` : '-'}</td>
              <td class="font-extrabold ${r.totalDays > 0 ? 'text-primary' : ''}">${formatDays(r.totalDays)}</td>
              <td class="font-bold ${remClass}">${formatDays(r.remainingDays)}</td>
              <td>${badgeHtml}</td>
              <td class="no-print">
                ${r.details.length > 0
                  ? `<button type="button" class="stats-detail-toggle-btn">${isExpanded ? '접기 ▲' : `내역 (${r.details.length}) ▼`}</button>`
                  : '<span style="color:#cbd5e1;">-</span>'}
              </td>
            </tr>
          `;

          if (!isExpanded || r.details.length === 0) return mainRow;

          const detailItemsHtml = r.details.map(d => `
            <tr>
              <td class="font-mono">${escapeHtml(d.dateStr)} (${d.dayOfWeek})</td>
              <td>
                <span class="detail-type-pill ${d.units === 1 ? 'type-full' : 'type-half'}">${escapeHtml(d.type)} (${formatDays(d.units)})</span>
              </td>
              <td class="font-mono">${escapeHtml(d.periodsLabel)}교시</td>
              <td style="text-align: left;">${escapeHtml(d.reason)}</td>
              <td>
                <span class="detail-timing-pill ${d.isFuture ? 'timing-future' : 'timing-confirmed'}">${d.isFuture ? '사전예정(미래)' : '확정'}</span>
              </td>
            </tr>
          `).join('');

          const detailRow = `
            <tr class="stats-detail-row">
              <td colspan="14">
                <div class="stats-detail-box">
                  <div class="stats-detail-title">
                    📅 <strong>${r.ban}반 ${r.num}번 ${escapeHtml(r.name)}</strong> 교외체험학습 일자별 산정 내역 (총 ${formatDays(r.totalDays)} / ${r.details.length}건)
                  </div>
                  <table class="stats-detail-table">
                    <thead>
                      <tr>
                        <th style="width: 130px;">일자</th>
                        <th style="width: 130px;">산정 구분</th>
                        <th style="width: 140px;">인정 교시</th>
                        <th>사유</th>
                        <th style="width: 100px;">구분</th>
                      </tr>
                    </thead>
                    <tbody>${detailItemsHtml}</tbody>
                  </table>
                </div>
              </td>
            </tr>
          `;
          return mainRow + detailRow;
        }).join('');

    return `
      <div class="print-page a4-landscape stats-page">
        <div class="page-header">
          <div class="page-title-group">
            <h2 class="page-title">📈 출석 통계 · 학교장허가 교외체험학습 현황</h2>
            <span class="page-period-tag">${escapeHtml(startDate)} ~ ${escapeHtml(endDate)} · 연간 기준 ${formatDays(limitDays)}</span>
          </div>
          <div class="page-meta">
            <span class="meta-item">대상: <strong>${summary.totalStudentsCount}명</strong> (신청 ${summary.applicantCount}명)</span>
            <span class="meta-item print-timestamp"></span>
          </div>
        </div>

        ${subTabBarHtml}
        ${kpiHtml}
        ${filterBarHtml}

        <div class="stats-table-wrap">
          <table class="stats-table">
            <thead>
              <tr>
                <th>반</th>
                <th>번호</th>
                <th>학번</th>
                <th>성명</th>
                <th>비고</th>
                <th>전일(1일)</th>
                <th>오전(0.5)</th>
                <th>오후(0.5)</th>
                <th>확정일수</th>
                <th>사전(미래)</th>
                <th>총 사용일수</th>
                <th>잔여일수</th>
                <th>상태</th>
                <th class="no-print">상세</th>
              </tr>
            </thead>
            <tbody>
              ${bodyRowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  /**
   * 현재 통계 결과를 엑셀 호환 CSV 문자열로 변환
   */
  toCsv(statsResult) {
    const headers = ['반', '번호', '학번', '성명', '비고', '전일(1일)횟수', '오전반일(0.5)횟수', '오후반일(0.5)횟수', '확정일수', '사전예정(미래)일수', '총사용일수', '연간허용기준', '잔여일수', '상세일자내역'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map(esc).join(',')];

    (statsResult?.rows || []).forEach(r => {
      const detailStr = (r.details || [])
        .map(d => `${d.dateStr}(${d.type}:${d.units}일${d.isFuture ? ':예정' : ''})`)
        .join(' / ');
      lines.push([
        r.ban,
        r.num,
        r.studentId,
        r.name,
        r.pRemark,
        r.fullDayCount,
        r.amHalfCount,
        r.pmHalfCount,
        r.confirmedDays,
        r.scheduledDays,
        r.totalDays,
        statsResult.limitDays,
        r.remainingDays,
        detailStr
      ].map(esc).join(','));
    });

    return '\uFEFF' + lines.join('\r\n');
  }
};
