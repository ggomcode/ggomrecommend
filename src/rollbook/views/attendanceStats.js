/**
 * AttendanceStatsView - 출결 관리 & 부가기능 > 출석 통계 뷰
 * 1차 기능: 학교장허가 교외체험학습 일수·현황 통계 (추후 통계 탭 확장 가능)
 */

import { escapeHtml } from '../models.js';

function formatDays(val) {
  const n = Math.round((Number(val) || 0) * 10) / 10;
  return Number.isInteger(n) ? `${n}일` : `${n.toFixed(1)}일`;
}

/**
 * 출결 DB 조회 중 모달 또는 오류 배너 렌더링
 */
function renderLoadingModalOrError(isLoading, loadError, startDate, endDate, description, ban = 'all') {
  if (isLoading) {
    const waitNotice = String(ban || 'all') === 'all'
      ? '전체 학생 조회 시 데이터 양에 따라 시간이 오래 걸릴 수 있습니다. 완료될 때까지 화면을 닫지 말고 기다려 주세요.'
      : '출결 데이터를 불러오는 동안 완료될 때까지 잠시만 기다려 주세요.';
    return `
      <div id="statsLoadingModal" class="no-print" role="dialog" aria-modal="true" aria-label="출결 DB 불러오는 중" style="position:fixed;inset:0;background:rgba(15,23,42,0.45);backdrop-filter:blur(2px);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;">
        <div style="background:#ffffff;border-radius:16px;padding:28px 34px;box-shadow:0 20px 45px rgba(15,23,42,0.25);border:1px solid #e2e8f0;max-width:400px;width:100%;display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center;">
          <div style="width:48px;height:48px;border:4px solid #e2e8f0;border-top-color:#0d9488;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
          <div>
            <div style="font-size:15px;font-weight:800;color:#0f172a;margin-bottom:4px;">출결 DB를 불러오는 중입니다...</div>
            <div style="font-size:12.5px;color:#475569;font-weight:600;">${escapeHtml(startDate)} ~ ${escapeHtml(endDate)}</div>
            <div style="font-size:12px;color:#64748b;margin-top:4px;">${escapeHtml(description)}</div>
            <div style="margin-top:10px;padding:8px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;font-size:11.5px;line-height:1.45;font-weight:600;">⏳ ${escapeHtml(waitNotice)}</div>
          </div>
        </div>
      </div>
    `;
  }
  if (loadError) {
    return `
      <div class="stats-loading-banner no-print" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;margin-bottom:12px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;font-size:13px;font-weight:600;">
        <span>⚠️ 출결 조회 실패: ${escapeHtml(loadError)}</span>
        <button type="button" id="retryStatsLoadBtn" class="btn btn-secondary" style="padding:4px 10px;font-size:12px;">다시 불러오기</button>
      </div>
    `;
  }
  return '';
}

export const AttendanceStatsView = {
  /**
   * 출석 통계 메인 렌더링
   * @param {Object} statsResult RollbookModel.calculateExperienceLearningStats 반환값
   * @param {Object} options { subTab, statusFilter, expandedStudentIds }
   */
  render(statsResult, options = {}) {
    const statusFilter = options.statusFilter || 'all';
    const expandedSet = options.expandedStudentIds instanceof Set ? options.expandedStudentIds : new Set();
    const isLoading = !!options.isLoading;
    const loadError = String(options.loadError || '').trim();
    const hasQueried = options.hasQueried !== false;

    const { limitDays, academicYear, yearStart, yearEnd, isPartialPeriod, startDate, endDate, includeWithdrawn, summary, rows } = statsResult;

    const visibleRows = (rows || []).filter(r => {
      if (statusFilter === 'over') return r.statusFlag === 'over';
      if (statusFilter === 'near') return r.statusFlag === 'near';
      if (statusFilter === 'applied') return r.totalDays > 0;
      return true;
    });

    const loadingOrErrorHtml = renderLoadingModalOrError(
      isLoading,
      loadError,
      startDate,
      endDate,
      '선택한 학급의 교외체험학습 내역을 집계하고 있습니다.',
      options.ban
    );

    if (!hasQueried && !isLoading) {
      return `
        <div class="print-page a4-landscape stats-page">
          <div class="page-header">
            <div class="page-title-group">
              <h2 class="page-title">🎒 학교장허가 교외체험학습 현황</h2>
              <span class="page-period-tag">${escapeHtml(startDate)} ~ ${escapeHtml(endDate)} · 연간 기준 ${formatDays(limitDays)}</span>
            </div>
          </div>
          ${loadingOrErrorHtml}
          <div style="padding: 48px 20px; text-align: center; background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; color: #475569;">
            <div style="font-size: 28px; margin-bottom: 8px;">🔍</div>
            <div style="font-size: 14px; font-weight: 700; color: #1e293b; margin-bottom: 4px;">대상 학급과 조회 기간을 선택한 뒤 <strong>[조회]</strong> 버튼을 눌러주세요.</div>
            <div style="font-size: 12.5px; color: #64748b;">선택한 학급의 교외체험학습 데이터만 빠르게 조회합니다.</div>
          </div>
        </div>
      `;
    }

    const enrolledBreakdownText = summary.withdrawnCount > 0
      ? `현 재적 ${summary.currentEnrolledCount}명 + 제적생 ${summary.withdrawnCount}명 (총 ${summary.totalWithWithdrawnCount}명)`
      : `현 재적 ${summary.currentEnrolledCount}명`;

    const kpiHtml = `
      <div class="stats-kpi-grid">
        <div class="kpi-card stats-kpi-card">
          <div class="kpi-label">조회 대상 학생 (${includeWithdrawn ? '제적생 포함' : '현 재적 기준'})</div>
          <div class="kpi-value">${summary.totalStudentsCount} <span class="kpi-unit">명</span></div>
          <div class="kpi-sub">${enrolledBreakdownText} · 기간: <strong>${escapeHtml(startDate)} ~ ${escapeHtml(endDate)}</strong></div>
        </div>
        <div class="kpi-card stats-kpi-card ${summary.overLimitCount > 0 ? 'kpi-alert kpi-absence' : ''} ${statusFilter === 'over' ? 'kpi-card-filter-active' : ''}">
          <div class="kpi-label">연간 허용 기준 (${formatDays(limitDays)})</div>
          <div class="stats-over-action-row">
            <button
              type="button"
              class="stats-over-filter-btn ${statusFilter === 'over' ? 'active' : ''}"
              data-stats-filter="over"
              title="클릭하여 연간 허용 기준을 초과한 학생만 보기 / 전체로 복귀"
            >
              <span>${summary.overLimitCount}명 초과</span>
              <span class="stats-over-btn-tag">${statusFilter === 'over' ? '필터 해제 ✕' : '초과자만 보기 ▸'}</span>
            </button>
          </div>
          <div class="kpi-sub">주의(기준 -3일↑): <strong>${summary.nearLimitCount}명</strong> · 환경설정에서 허용일수 변경 가능</div>
        </div>
      </div>
    `;

    const filterBarHtml = `
      <div class="stats-table-toolbar no-print">
        <div class="stats-filter-pills">
          <button type="button" class="pill-btn stats-filter-btn ${statusFilter === 'all' ? 'active' : ''}" data-stats-filter="all">
            전체 학생 (${rows.length}명)
          </button>
          <button type="button" class="pill-btn stats-filter-btn ${statusFilter === 'applied' ? 'active' : ''}" data-stats-filter="applied">
            신청 내역 있음 (${summary.applicantCount}명)
          </button>
          <button type="button" class="pill-btn stats-filter-btn stats-filter-over ${statusFilter === 'over' ? 'active' : ''}" data-stats-filter="over">
            허용기준 초과 (${summary.overLimitCount}명)
          </button>
          <button type="button" class="pill-btn stats-filter-btn stats-filter-near ${statusFilter === 'near' ? 'active' : ''}" data-stats-filter="near">
            한도 임박 주의 (${summary.nearLimitCount}명)
          </button>
        </div>
        <div class="stats-toolbar-actions">
          <label class="stats-withdrawn-toggle" title="자퇴·전출·유예 학생을 조회 대상에 포함합니다">
            <input type="checkbox" id="statsIncludeWithdrawnChk" ${includeWithdrawn ? 'checked' : ''} />
            <span>제적생 포함하기 (${summary.withdrawnCount}명)</span>
          </label>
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

          const totalLabel = (r.annualTotalDays !== undefined && r.annualTotalDays !== r.totalDays)
            ? `${formatDays(r.totalDays)}<div style="font-size:10.5px;color:#64748b;font-weight:500;">(연간 ${formatDays(r.annualTotalDays)})</div>`
            : formatDays(r.totalDays);

          const remClass = r.remainingDays < 0 ? 'text-over' : (r.remainingDays <= 3 && (r.annualTotalDays ?? r.totalDays) > 0 ? 'text-near' : '');
          const mainRow = `
            <tr class="stats-student-row ${r.details.length > 0 ? 'has-details' : ''} ${r.statusFlag === 'over' ? 'row-over-limit' : ''}" data-action="toggle-stats-detail" data-student-id="${escapeHtml(r.studentId)}">
              <td>${r.ban}반</td>
              <td>${r.num}</td>
              <td class="font-mono">${escapeHtml(r.studentId)}</td>
              <td class="font-bold">${escapeHtml(r.name)}${r.isWithdrawn ? ' <span class="stats-withdrawn-badge">제적</span>' : ''}</td>
              <td class="text-muted">${escapeHtml(r.pRemark)}</td>
              <td>${r.fullDayCount > 0 ? `${r.fullDayCount}회` : '-'}</td>
              <td>${r.amHalfCount > 0 ? `${r.amHalfCount}회` : '-'}</td>
              <td>${r.pmHalfCount > 0 ? `${r.pmHalfCount}회` : '-'}</td>
              <td>${r.confirmedDays > 0 ? formatDays(r.confirmedDays) : '-'}</td>
              <td class="${r.scheduledDays > 0 ? 'text-future' : ''}">${r.scheduledDays > 0 ? `+${formatDays(r.scheduledDays)}` : '-'}</td>
              <td class="font-extrabold ${r.totalDays > 0 ? 'text-primary' : ''}">${totalLabel}</td>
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
              <td class="font-mono">${escapeHtml(d.periodsLabel)}</td>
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

    const partialBasisBanner = isPartialPeriod
      ? `<div class="stats-subtabs no-print"><span class="stats-subtab-hint">📅 조회 기간은 ${escapeHtml(startDate)} ~ ${escapeHtml(endDate)}이나, <strong>잔여일수·초과/주의 판정</strong>은 ${academicYear}학년도 전체(${escapeHtml(yearStart)} ~ ${escapeHtml(yearEnd)}) 누적 기준으로 계산됩니다.</span></div>`
      : '';

    return `
      <div class="print-page a4-landscape stats-page">
        <div class="page-header">
          <div class="page-title-group">
            <h2 class="page-title">🎒 학교장허가 교외체험학습 현황</h2>
            <span class="page-period-tag">${escapeHtml(startDate)} ~ ${escapeHtml(endDate)} · 연간 기준 ${formatDays(limitDays)}</span>
          </div>
          <div class="page-meta">
            <span class="meta-item">대상: <strong>${summary.totalStudentsCount}명</strong> (${summary.withdrawnCount > 0 ? `현 재적 ${summary.currentEnrolledCount} + 제적 ${summary.withdrawnCount} = ${summary.totalWithWithdrawnCount}명` : `신청 ${summary.applicantCount}명`})</span>
            <span class="meta-item print-timestamp"></span>
          </div>
        </div>

        ${loadingOrErrorHtml}
        ${partialBasisBanner}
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
    const headers = ['반', '번호', '학번', '성명', '비고', '전일(1일)횟수', '오전반일(0.5)횟수', '오후반일(0.5)횟수', '확정일수', '사전예정(미래)일수', '기간사용일수', '연간누적사용일수', '연간허용기준', '잔여일수', '상세일자내역'];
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
        r.annualTotalDays ?? r.totalDays,
        statsResult.limitDays,
        r.remainingDays,
        detailStr
      ].map(esc).join(','));
    });

    return '\uFEFF' + lines.join('\r\n');
  },

  /**
   * 미인정 결석 조회 화면 렌더링 (유급 기준 관리)
   */
  renderUnexcused(statsResult, options = {}) {
    const statusFilter = options.statusFilter || 'all';
    const expandedSet = options.expandedStudentIds instanceof Set ? options.expandedStudentIds : new Set();
    const isLoading = !!options.isLoading;
    const loadError = String(options.loadError || '').trim();
    const hasQueried = options.hasQueried !== false;

    const { academicDays, academicYear, yearStart, yearEnd, isPartialPeriod, allowedDays, retentionDays, nearThreshold, startDate, endDate, includeWithdrawn, summary, rows } = statsResult;
    const riskThreshold = statsResult.riskThreshold ?? Math.max(1, retentionDays - 5);
    const confirmedCount = summary.confirmedCount || 0;

    const visibleRows = (rows || []).filter(r => {
      if (statusFilter === 'over') return r.statusFlag === 'over';
      if (statusFilter === 'confirmed') return r.statusFlag === 'confirmed';
      if (statusFilter === 'near') return r.statusFlag === 'near';
      if (statusFilter === 'applied') return r.absenceDays > 0 || r.lateCount > 0 || r.earlyLeaveCount > 0 || r.classSkippedCount > 0;
      return true;
    });

    const loadingOrErrorHtml = renderLoadingModalOrError(
      isLoading,
      loadError,
      startDate,
      endDate,
      '질병·미인정·기타 결석 내역(출석인정 제외)을 집계하고 있습니다.',
      options.ban
    );

    if (!hasQueried && !isLoading) {
      return `
        <div class="print-page a4-landscape stats-page">
          <div class="page-header">
            <div class="page-title-group">
              <h2 class="page-title">🚨 유급관리 결석조회 (출석인정 제외)</h2>
              <span class="page-period-tag">${escapeHtml(startDate)} ~ ${escapeHtml(endDate)} · 학사일정 ${academicDays}일 (허용 ${allowedDays}일 / 유급 ${retentionDays}일↑)</span>
            </div>
          </div>
          ${loadingOrErrorHtml}
          <div style="padding: 48px 20px; text-align: center; background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; color: #475569;">
            <div style="font-size: 28px; margin-bottom: 8px;">🔍</div>
            <div style="font-size: 14px; font-weight: 700; color: #1e293b; margin-bottom: 4px;">대상 학급과 조회 기간을 선택한 뒤 <strong>[조회]</strong> 버튼을 눌러주세요.</div>
            <div style="font-size: 12.5px; color: #64748b;">출석인정 결석을 제외한 질병·미인정·기타 결석 일수를 합산해 유급 기준을 확인합니다.</div>
          </div>
        </div>
      `;
    }

    const enrolledBreakdownText = summary.withdrawnCount > 0
      ? `현 재적 ${summary.currentEnrolledCount}명 + 제적생 ${summary.withdrawnCount}명 (총 ${summary.totalWithWithdrawnCount}명)`
      : `현 재적 ${summary.currentEnrolledCount}명`;

    const partialBasisSuffix = isPartialPeriod
      ? ` · <strong>잔여일수·유급 판정</strong>은 ${academicYear}학년도 전체(${escapeHtml(yearStart)} ~ ${escapeHtml(yearEnd)}) 누적 기준`
      : '';
    const headerNoticeHtml = `
      <div class="stats-subtabs no-print">
        <span class="stats-subtab-hint">
          💡 유급 기준: <strong>출석인정 결석 제외</strong>(질병·미인정·기타 결석 합산) · 학사일정 ${academicDays}일 ÷ 3 = ${(academicDays / 3).toFixed(1)}일 → <strong>${allowedDays}일</strong>까지 허용, <strong>${retentionDays}일</strong>부터 유급 확정 · <strong>${riskThreshold}~${allowedDays}일</strong> 유급 위험 (지각·조퇴·결과는 참고 표시)${partialBasisSuffix}
        </span>
      </div>
    `;

    const kpiHtml = `
      <div class="stats-kpi-grid">
        <div class="kpi-card stats-kpi-card">
          <div class="kpi-label">조회 대상 학생 (${includeWithdrawn ? '제적생 포함' : '현 재적 기준'})</div>
          <div class="kpi-value">${summary.totalStudentsCount} <span class="kpi-unit">명</span></div>
          <div class="kpi-sub">${enrolledBreakdownText} · 결석 학생 <strong>${summary.hasAbsenceCount}명</strong> · DB ${(summary.loadedOverridesInPeriod || 0).toLocaleString()}건</div>
        </div>
        <div class="kpi-card stats-kpi-card ${summary.retentionCount > 0 ? 'kpi-alert kpi-absence' : ''} ${statusFilter === 'over' ? 'kpi-card-filter-active' : ''}">
          <div class="kpi-label">유급 위험 (${riskThreshold}~${allowedDays}일 · ${retentionDays}일↑ 유급 확정)</div>
          <div class="stats-over-action-row">
            <button
              type="button"
              class="stats-over-filter-btn ${statusFilter === 'over' ? 'active' : ''}"
              data-stats-filter="over"
              title="결석 ${riskThreshold}~${allowedDays}일 학생만 보기 (유급까지 5일 이내)"
            >
              <span>${summary.retentionCount}명 유급 위험</span>
              <span class="stats-over-btn-tag">${statusFilter === 'over' ? '필터 해제 ✕' : '해당자만 보기 ▸'}</span>
            </button>
          </div>
          <div class="kpi-sub">유급 확정(${retentionDays}일↑): <strong>${confirmedCount}명</strong> · 유급 임박(${nearThreshold}~${riskThreshold - 1}일): <strong>${summary.nearCount}명</strong> · 환경설정에서 학사일정 일수 변경 가능</div>
        </div>
      </div>
    `;

    const filterBarHtml = `
      <div class="stats-table-toolbar no-print">
        <div class="stats-filter-pills">
          <button type="button" class="pill-btn stats-filter-btn ${statusFilter === 'all' ? 'active' : ''}" data-stats-filter="all">
            전체 학생 (${rows.length}명)
          </button>
          <button type="button" class="pill-btn stats-filter-btn ${statusFilter === 'applied' ? 'active' : ''}" data-stats-filter="applied">
            결석·출결 기록 있음 (${summary.hasAbsenceCount}명)
          </button>
          <button type="button" class="pill-btn stats-filter-btn stats-filter-over ${statusFilter === 'over' ? 'active' : ''}" data-stats-filter="over">
            유급 위험 · ${riskThreshold}~${allowedDays}일 (${summary.retentionCount}명)
          </button>
          <button type="button" class="pill-btn stats-filter-btn stats-filter-over ${statusFilter === 'confirmed' ? 'active' : ''}" data-stats-filter="confirmed">
            유급 확정 · ${retentionDays}일↑ (${confirmedCount}명)
          </button>
          <button type="button" class="pill-btn stats-filter-btn stats-filter-near ${statusFilter === 'near' ? 'active' : ''}" data-stats-filter="near">
            유급 임박 · ${nearThreshold}~${riskThreshold - 1}일 (${summary.nearCount}명)
          </button>
        </div>
        <div class="stats-toolbar-actions">
          <label class="stats-withdrawn-toggle" title="자퇴·전출·유예 학생을 조회 대상에 포함합니다">
            <input type="checkbox" id="statsIncludeWithdrawnChk" ${includeWithdrawn ? 'checked' : ''} />
            <span>제적생 포함하기 (${summary.withdrawnCount}명)</span>
          </label>
          <button type="button" id="exportStatsCsvBtn" class="btn btn-secondary stats-export-btn">
            📥 CSV 다운로드
          </button>
        </div>
      </div>
    `;

    const bodyRowsHtml = visibleRows.length === 0
      ? `<tr><td colspan="15" style="padding: 32px; color: #94a3b8; font-weight: 600;">선택한 조건에 해당하는 학생이 없습니다.</td></tr>`
      : visibleRows.map(r => {
          const isExpanded = expandedSet.has(r.studentId);
          let badgeHtml = '<span class="stats-badge stats-badge-none">-</span>';
          if (r.statusFlag === 'confirmed') {
            badgeHtml = `<span class="stats-badge stats-badge-over">⛔ 유급 확정</span>`;
          } else if (r.statusFlag === 'over') {
            badgeHtml = `<span class="stats-badge stats-badge-over">🚨 유급 위험</span>`;
          } else if (r.statusFlag === 'near') {
            badgeHtml = `<span class="stats-badge stats-badge-near">⚠️ 유급 임박</span>`;
          } else if (r.statusFlag === 'normal') {
            badgeHtml = `<span class="stats-badge stats-badge-normal">관리중</span>`;
          }

          const basisAbs = r.annualAbsenceDays ?? r.absenceDays;
          const absLabel = (r.annualAbsenceDays !== undefined && r.annualAbsenceDays !== r.absenceDays)
            ? `${r.absenceDays}일<div style="font-size:10.5px;color:#64748b;font-weight:500;">(연간 ${r.annualAbsenceDays}일)</div>`
            : `${r.absenceDays}일`;
          const remClass = r.remainingDays < 0 ? 'text-over' : (basisAbs >= nearThreshold ? 'text-near' : '');
          const remarkParts = [];
          if (r.isWithdrawn) remarkParts.push('<span class="stats-withdrawn-badge">제적</span>');
          if (r.pRemark) remarkParts.push(escapeHtml(r.pRemark));
          const remarkHtml = remarkParts.join(' ');

          const mainRow = `
            <tr class="stats-student-row ${(r.statusFlag === 'over' || r.statusFlag === 'confirmed') ? 'row-over-limit' : ''} ${r.details.length > 0 ? 'has-details' : ''}" data-student-id="${escapeHtml(r.studentId)}" data-action="toggle-stats-detail">
              <td>${r.ban}반</td>
              <td>${r.num}</td>
              <td class="font-mono">${escapeHtml(r.studentId)}</td>
              <td class="font-bold">${escapeHtml(r.name)}</td>
              <td class="text-muted">${remarkHtml}</td>
              <td>${(r.illDays || 0) > 0 ? `${r.illDays}일` : '-'}</td>
              <td>${(r.unrecDays || 0) > 0 ? `<span style="color:#dc2626;font-weight:700;">${r.unrecDays}일</span>` : '-'}</td>
              <td>${(r.etcDays || 0) > 0 ? `${r.etcDays}일` : '-'}</td>
              <td class="font-extrabold ${basisAbs >= retentionDays ? 'text-over' : (basisAbs >= nearThreshold ? 'text-near' : (r.absenceDays > 0 ? 'text-primary' : ''))}">${absLabel}</td>
              <td class="font-bold ${remClass}">${r.remainingDays >= 0 ? `${r.remainingDays}일` : `${Math.abs(r.remainingDays)}일 초과`}</td>
              <td>${r.lateCount > 0 ? `${r.lateCount}회` : '-'}</td>
              <td>${r.earlyLeaveCount > 0 ? `${r.earlyLeaveCount}회` : '-'}</td>
              <td>${r.classSkippedCount > 0 ? `${r.classSkippedCount}회` : '-'}</td>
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
                <span class="detail-type-pill ${String(d.kind).includes('결석') ? 'type-full' : 'type-half'}">${escapeHtml(d.kind)}</span>
              </td>
              <td class="font-mono">${escapeHtml(d.periodsLabel)}</td>
              <td style="text-align: left;">${escapeHtml(d.reason)}</td>
              <td>
                <span class="detail-timing-pill ${d.isFuture ? 'timing-future' : 'timing-confirmed'}">${d.isFuture ? '사전예정' : '확정'}</span>
              </td>
            </tr>
          `).join('');

          const detailRow = `
            <tr class="stats-detail-row">
              <td colspan="15">
                <div class="stats-detail-box">
                  <div class="stats-detail-title">
                    🚨 <strong>${r.ban}반 ${r.num}번 ${escapeHtml(r.name)}</strong> 유급 산정 출결 상세 내역 (질병 ${r.illDays || 0}일 · 미인정 ${r.unrecDays || 0}일 · 기타 ${r.etcDays || 0}일 / 합계 ${r.absenceDays}일 · 유급 기준 ${retentionDays}일)
                  </div>
                  <table class="stats-detail-table">
                    <thead>
                      <tr>
                        <th style="width: 130px;">일자</th>
                        <th style="width: 120px;">구분</th>
                        <th style="width: 140px;">교시</th>
                        <th>사유</th>
                        <th style="width: 90px;">상태</th>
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
            <h2 class="page-title">🚨 출석 통계 · 유급관리 결석조회 (질병·미인정·기타 합산)</h2>
            <span class="page-period-tag">${escapeHtml(startDate)} ~ ${escapeHtml(endDate)} · 학사일정 ${academicDays}일 (허용 ${allowedDays}일 / 유급 ${retentionDays}일↑)</span>
          </div>
          <div class="page-meta">
            <span class="meta-item">대상: <strong>${summary.totalStudentsCount}명</strong>${summary.withdrawnCount > 0 ? ` (현 재적 ${summary.currentEnrolledCount} + 제적 ${summary.withdrawnCount} = ${summary.totalWithWithdrawnCount}명)` : ''}</span>
            <span class="meta-item print-timestamp"></span>
          </div>
        </div>

        ${loadingOrErrorHtml}
        ${headerNoticeHtml}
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
                <th>질병</th>
                <th>미인정</th>
                <th>기타</th>
                <th>합산 결석</th>
                <th>유급까지 잔여</th>
                <th>지각</th>
                <th>조퇴</th>
                <th>결과</th>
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
   * 유급 기준 결석 통계를 엑셀 호환 CSV 문자열로 변환
   */
  toUnexcusedCsv(statsResult) {
    const headers = ['반', '번호', '학번', '성명', '비고', '질병결석(일)', '미인정결석(일)', '기타결석(일)', '기간합산결석(일)', '연간누적합산결석(일)', '허용한도(일)', '잔여(일)', '유급기준(일)', '지각', '조퇴', '결과', '상세내역'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map(esc).join(',')];

    (statsResult?.rows || []).forEach(r => {
      const detailStr = (r.details || [])
        .map(d => `${d.dateStr}(${d.kind}:${d.reason})`)
        .join(' / ');
      lines.push([
        r.ban,
        r.num,
        r.studentId,
        r.name,
        r.pRemark,
        r.illDays || 0,
        r.unrecDays || 0,
        r.etcDays || 0,
        r.absenceDays,
        r.annualAbsenceDays ?? r.absenceDays,
        statsResult.allowedDays,
        r.remainingDays,
        statsResult.retentionDays,
        r.lateCount,
        r.earlyLeaveCount,
        r.classSkippedCount,
        detailStr
      ].map(esc).join(','));
    });

    return '\uFEFF' + lines.join('\r\n');
  },

  /**
   * 출결기록 점검사항 화면 렌더링 (세부 타겟 드롭다운별 집중 점검)
   */
  /**
   * 출결로 인한 학점 미이수 점검 화면
   */
  renderCreditAudit(r, options = {}) {
    const isLoading = !!options.isLoading;
    const loadError = String(options.loadError || '').trim();
    const hasQueried = options.hasQueried !== false;
    const title = '출결로 인한 학점 미이수';
    const periodLabel = r.semStart ? `${r.academicYear}학년도 ${r.semester}학기 (${r.semStart} ~ ${r.semEnd})` : '';
    const loadingOrErrorHtml = renderLoadingModalOrError(isLoading, loadError, r.semStart, r.semEnd, `[${title}] 과목별 결시를 세고 있습니다.`, options.ban);
    const ruleHtml = `
      <div class="stats-subtabs no-print" style="display:block; line-height:1.6;">
        <div class="stats-subtab-hint">💡 <strong>과목별 수업 횟수의 2/3 미만 출석 → 미이수(0학점)</strong>. 수업 횟수 = 이번 학기 전체 예정 횟수 (학사일정의 휴업·시험·행사·요일 교체 반영). 허용 결시 = 수업 횟수 − 올림(수업 횟수 × 2/3).</div>
        <div class="stats-subtab-hint">결시: <strong>질병·미인정·기타</strong> 결석·지각·조퇴·결과로 빠진 교시. 출석인정(체험·가정학습·생리·경조사·전염병·공결·숙려제)과 특수학급 수업은 출석으로 봅니다. 징계성 출석정지는 '미인정'으로 넣어야 결시로 셉니다.</div>
        <div class="stats-subtab-hint">상태: 허용 결시를 넘으면 <strong style="color:#b91c1c;">미이수</strong> · 남은 허용 결시가 10% 이하면 <strong style="color:#c2410c;">위험</strong> · 30% 이하면 <strong style="color:#a16207;">주의</strong>. 창체는 과목별로 따지지 않고 학년 수업일수 2/3(유급 기준)으로 판단하므로 '유급관리'에서 확인하세요.</div>
        <div class="stats-subtab-hint" style="color:#64748b;">※ 시간표는 지금 등록된 개인별 시간표 하나로 셉니다. 학기 중 시간표가 바뀐 과목은 실제와 다를 수 있습니다.</div>
      </div>`;
    if (!hasQueried && !isLoading) {
      return `
        <div class="print-page a4-landscape stats-page">
          <div class="page-header"><div class="page-title-group"><h2 class="page-title">🔎 출결기록 점검사항 · ${title}</h2><span class="page-period-tag">${escapeHtml(periodLabel)}</span></div></div>
          ${loadingOrErrorHtml}
          ${ruleHtml}
          <div style="padding: 40px 20px; text-align: center; background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; color: #475569;">
            <div style="font-size: 14px; font-weight: 700; color: #1e293b;">상단에서 <strong>학기 · 학년 · 학급</strong>을 고른 뒤 <strong>[조회]</strong>를 눌러 주세요.</div>
          </div>
        </div>`;
    }
    const sm = r.summary || {};
    const lv = {
      fail: { label: '미이수', cls: 'stats-badge-over', row: 'row-over', color: '#b91c1c' },
      danger: { label: '위험', cls: 'stats-badge-over', row: 'row-near', color: '#c2410c' },
      warn: { label: '주의', cls: 'stats-badge-near', row: '', color: '#a16207' }
    };
    const kindLabel = { ill: '질병', unrec: '미인정', etc: '기타' };
    const rows = r.rows || [];
    // ── 통계표: 과목별 · 학급별 · 학생×과목 ──
    const lvOrder = { fail: 0, danger: 1, warn: 2 };
    const openKey = String(options.creditDetailKey || '');
    const levelFilter = ['fail', 'danger', 'warn'].includes(options.creditLevel) ? options.creditLevel : 'all';
    const subjName = (x) => x.fullSubject || x.subject;
    const subjects = [...new Set(rows.map(subjName))].sort((a, b) => a.localeCompare(b, 'ko'));
    const cnt = (list, key) => list.filter(x => x.level === key).length;
    const uniq = (list) => new Set(list.map(x => x.studentId)).size;
    const th = 'style="padding:4px 6px;"';
    const numCell = (n, color) => `<td style="font-weight:${n ? 800 : 400};color:${n ? color : '#cbd5e1'};">${n || '-'}</td>`;
    // 과목별 (학생 수)
    const subjRows = subjects.map(sj => {
      const l = rows.filter(x => subjName(x) === sj);
      return `<tr><td class="font-bold" style="text-align:left;">${escapeHtml(sj)}</td>${numCell(cnt(l, 'fail'), lv.fail.color)}${numCell(cnt(l, 'danger'), lv.danger.color)}${numCell(cnt(l, 'warn'), lv.warn.color)}<td style="font-weight:700;">${l.length}</td></tr>`;
    }).join('');
    const subjTable = `
      <div style="flex:1 1 320px; min-width:280px;">
        <div style="font-size:12.5px;font-weight:800;color:#334155;margin:0 0 4px;">📚 과목별 학생 수</div>
        <table class="stats-table" style="font-size:12px;">
          <thead><tr><th ${th}>과목</th><th ${th}>미이수</th><th ${th}>위험</th><th ${th}>주의</th><th ${th}>계</th></tr></thead>
          <tbody>${subjRows || '<tr><td colspan="5" style="color:#15803d;">없음</td></tr>'}
            ${subjects.length ? `<tr style="background:#f1f5f9;"><td class="font-bold">합계 (과목 건수)</td>${numCell(sm.failCount, lv.fail.color)}${numCell(sm.dangerCount, lv.danger.color)}${numCell(sm.warnCount, lv.warn.color)}<td style="font-weight:800;">${rows.length}</td></tr>` : ''}
          </tbody>
        </table>
      </div>`;
    // 학급별: 학생 수(가장 심한 단계 기준)와 과목 건수
    const worstOf = new Map();
    rows.forEach(x => { const w = worstOf.get(x.studentId); if (!w || lvOrder[x.level] < lvOrder[w.level]) worstOf.set(x.studentId, x); });
    const bans = [...new Set(rows.map(x => `${x.grade}-${x.ban}`))].sort((a, b) => { const [ga, ba] = a.split('-').map(Number); const [gb, bb] = b.split('-').map(Number); return ga - gb || ba - bb; });
    const banRows = bans.map(k => {
      const [g, bn] = k.split('-');
      const l = rows.filter(x => `${x.grade}-${x.ban}` === k);
      const ws = [...worstOf.values()].filter(x => `${x.grade}-${x.ban}` === k);
      return `<tr><td class="font-bold">${g}학년 ${bn}반</td>${numCell(cnt(ws, 'fail'), lv.fail.color)}${numCell(cnt(ws, 'danger'), lv.danger.color)}${numCell(cnt(ws, 'warn'), lv.warn.color)}<td style="font-weight:700;">${ws.length}명</td><td style="color:#475569;">${cnt(l, 'fail')} / ${cnt(l, 'danger')} / ${cnt(l, 'warn')}</td></tr>`;
    }).join('');
    const allWs = [...worstOf.values()];
    const banTable = `
      <div style="flex:1 1 320px; min-width:280px;">
        <div style="font-size:12.5px;font-weight:800;color:#334155;margin:0 0 4px;">🏫 학급별 학생 수 <span style="font-weight:500;color:#64748b;font-size:11px;">(학생은 가장 심한 단계로 한 번만 셈)</span></div>
        <table class="stats-table" style="font-size:12px;">
          <thead><tr><th ${th}>학급</th><th ${th}>미이수</th><th ${th}>위험</th><th ${th}>주의</th><th ${th}>학생 계</th><th ${th}>과목 건수<br><span style="font-weight:500;font-size:10px;">미이수/위험/주의</span></th></tr></thead>
          <tbody>${banRows || '<tr><td colspan="6" style="color:#15803d;">없음</td></tr>'}
            ${bans.length ? `<tr style="background:#f1f5f9;"><td class="font-bold">전체</td>${numCell(cnt(allWs, 'fail'), lv.fail.color)}${numCell(cnt(allWs, 'danger'), lv.danger.color)}${numCell(cnt(allWs, 'warn'), lv.warn.color)}<td style="font-weight:800;">${allWs.length}명</td><td style="color:#475569;">${sm.failCount || 0} / ${sm.dangerCount || 0} / ${sm.warnCount || 0}</td></tr>` : ''}
          </tbody>
        </table>
      </div>`;
    // 학생 × 과목 표
    const mRows = levelFilter === 'all' ? rows : rows.filter(x => x.level === levelFilter);
    const mSubjects = [...new Set(mRows.map(subjName))].sort((a, b) => a.localeCompare(b, 'ko'));
    const mStudents = [];
    const seenSt = new Set();
    [...mRows].sort((a, b) => Number(a.grade) - Number(b.grade) || Number(a.ban) - Number(b.ban) || Number(a.num) - Number(b.num)).forEach(x => {
      if (seenSt.has(x.studentId)) return;
      seenSt.add(x.studentId);
      mStudents.push(x);
    });
    const cellOf = (sid, sj) => mRows.find(x => x.studentId === sid && subjName(x) === sj);
    const matrixBody = mStudents.map(st => `<tr>
        <td style="white-space:nowrap;">${st.ban}반 ${st.num}번</td>
        <td class="font-bold" style="white-space:nowrap;">${escapeHtml(st.name)}</td>
        ${mSubjects.map(sj => {
          const c = cellOf(st.studentId, sj);
          if (!c) return '<td></td>';
          const m = lv[c.level];
          const tip = `${sj}: 결시 ${c.absent}회 / 허용 ${c.allowed}회 (${c.remaining < 0 ? -c.remaining + '회 초과' : '남은 ' + c.remaining + '회'})`;
          return `<td title="${escapeHtml(tip)}"><button type="button" class="stats-badge ${m.cls}" data-action="credit-detail" data-key="${escapeHtml(st.studentId + '|' + c.subject)}" style="cursor:pointer;border:none;${openKey === st.studentId + '|' + c.subject ? 'outline:2px solid #2563eb;outline-offset:1px;' : ''}">${m.label}</button><div style="font-size:10px;color:#64748b;">${c.absent}/${c.allowed}</div></td>`;
        }).join('')}
        <td style="font-weight:700;">${mRows.filter(x => x.studentId === st.studentId).length}</td>
      </tr>`).join('');
    const sel = (v, t) => `<option value="${v}" ${levelFilter === v ? 'selected' : ''}>${t}</option>`;
    // 배지를 누른 학생·과목의 결시 내역
    const openRow = openKey ? rows.find(x => `${x.studentId}|${x.subject}` === openKey) : null;
    const dayNm = ['일', '월', '화', '수', '목', '금', '토'];
    const detailTable = openRow ? (() => {
      const m = lv[openRow.level];
      const remain = openRow.remaining < 0 ? `${-openRow.remaining}회 초과` : `남은 결시 ${openRow.remaining}회`;
      const list = openRow.details.map((d, i) => `<tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(d.date)} <span style="color:#64748b;">(${dayNm[new Date(d.date + 'T00:00:00').getDay()]})</span></td>
          <td>${escapeHtml(String(d.period))}교시</td>
          <td style="font-weight:700;">${kindLabel[d.kind] || ''}</td>
          <td>${escapeHtml(d.status || '')}</td>
        </tr>`).join('');
      return `
        <div style="margin-top:14px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <span style="font-size:13px;font-weight:800;color:#1e293b;">📄 결시 내역 · ${openRow.ban}반 ${openRow.num}번 ${escapeHtml(openRow.name)} · ${escapeHtml(subjName(openRow))}</span>
            <span class="stats-badge ${m.cls}">${m.label}</span>
            <span style="font-size:12px;color:#475569;">수업 ${openRow.total}회(학기 예정, 지금까지 ${openRow.held}회) · 최소 출석 ${openRow.need}회 · 허용 결시 ${openRow.allowed}회 · 결시 <strong style="color:${m.color};">${openRow.absent}회</strong> · ${remain}${openRow.pending ? ` · 구분 미입력 ${openRow.pending}교시(결시에 안 넣음)` : ''}</span>
            <button type="button" class="btn btn-secondary no-print" data-action="credit-detail" data-key="${escapeHtml(openKey)}" style="margin-left:auto;padding:3px 10px;font-size:11.5px;">닫기</button>
          </div>
          <table class="stats-table" style="font-size:12px;">
            <thead><tr><th ${th}>연번</th><th ${th}>날짜</th><th ${th}>교시</th><th ${th}>구분</th><th ${th}>출결 기록</th></tr></thead>
            <tbody>${list || '<tr><td colspan="5" style="color:#64748b;">결시 기록이 없습니다.</td></tr>'}</tbody>
          </table>
        </div>`;
    })() : '';
    const matrixTable = `
      <div style="margin-top:28px;">
        <div class="no-print" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 6px;">
          <span style="font-size:12.5px;font-weight:800;color:#334155;">👥 학생별 · 과목별 표</span>
          <select id="creditLevelFilterSelect" class="styled-select" style="min-width:210px;">
            ${sel('all', '미이수·위험·주의 모두')}${sel('fail', '미이수만')}${sel('danger', '위험만')}${sel('warn', '주의만')}
          </select>
          <span style="font-size:11px;color:#64748b;">칸 아래 숫자 = 결시 / 허용 결시 · 미이수·위험·주의를 누르면 결시 내역이 아래에 나옵니다</span>
          <button type="button" id="exportStatsCsvBtn" class="btn btn-secondary stats-export-btn" style="margin-left:auto;">📥 CSV 다운로드</button>
        </div>
        <div style="overflow-x:auto;">
          <table class="stats-table" style="font-size:12px;">
            <thead><tr><th ${th}>학급·번호</th><th ${th}>이름</th>${mSubjects.map(sj => `<th ${th}>${escapeHtml(sj)}</th>`).join('')}<th ${th}>과목 수</th></tr></thead>
            <tbody>${matrixBody || `<tr><td colspan="${mSubjects.length + 3}" style="color:#15803d;padding:16px;">해당하는 학생이 없습니다.</td></tr>`}</tbody>
          </table>
        </div>
        ${detailTable}
      </div>`;
    const statsHtml = rows.length ? `
      <div style="margin:10px 0 14px;">
        <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;">${subjTable}${banTable}</div>
        ${matrixTable}
      </div>` : `<div style="padding: 36px; text-align:center; color: #15803d; font-weight: 700;">✅ 이번 학기 출결로 학점 미이수 위험이 있는 과목이 없습니다.</div>`;
    return `
      <div class="print-page a4-landscape stats-page">
        <div class="page-header">
          <div class="page-title-group">
            <h2 class="page-title">🔎 출석 통계 · 출결기록 점검사항 (${title})</h2>
            <span class="page-period-tag">${escapeHtml(periodLabel)}</span>
          </div>
          <div class="page-meta">
            <span class="meta-item">미이수 <strong>${sm.failCount || 0}</strong> · 위험 <strong>${sm.dangerCount || 0}</strong> · 주의 <strong>${sm.warnCount || 0}</strong> (${sm.studentCount || 0}명)</span>
            <span class="meta-item print-timestamp"></span>
          </div>
        </div>
        ${loadingOrErrorHtml}
        ${ruleHtml}
        <div class="stats-kpi-grid">
          <div class="kpi-card stats-kpi-card ${sm.failCount ? 'kpi-alert kpi-absence' : ''}">
            <div class="kpi-label">미이수 (허용 결시 초과)</div>
            <div class="kpi-value" style="color:${sm.failCount ? '#b91c1c' : '#15803d'};">${sm.failCount || 0} <span class="kpi-unit">과목</span></div>
            <div class="kpi-sub">위험 ${sm.dangerCount || 0} · 주의 ${sm.warnCount || 0} 과목 · 해당 학생 ${sm.studentCount || 0}명</div>
          </div>
          <div class="kpi-card stats-kpi-card">
            <div class="kpi-label">점검한 학생</div>
            <div class="kpi-value">${sm.checkedStudents || 0} <span class="kpi-unit">명</span></div>
            <div class="kpi-sub">개인별 시간표가 있는 학생만 셈</div>
          </div>
        </div>
        ${statsHtml}
      </div>`;
  },

  toCreditAuditCsv(r) {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['연번', '학년', '반', '번호', '학번', '성명', '과목', '수업횟수(학기예정)', '지금까지수업', '최소출석', '허용결시', '결시', '미입력', '남은결시', '상태', '결시내역'];
    const label = { fail: '미이수', danger: '위험', warn: '주의' };
    const kindLabel = { ill: '질병', unrec: '미인정', etc: '기타' };
    const lines = [headers.map(esc).join(',')];
    (r?.rows || []).forEach((x, i) => {
      lines.push([i + 1, x.grade, x.ban, x.num, x.studentId, x.name, x.fullSubject || x.subject, x.total, x.held, x.need, x.allowed, x.absent, x.pending, x.remaining, label[x.level],
        x.details.map(d => `${d.date} ${d.period}교시 ${kindLabel[d.kind] || ''}`).join('; ')].map(esc).join(','));
    });
    return '\uFEFF' + lines.join('\r\n');
  },

  renderAudit(auditResult, options = {}) {
    if (auditResult && auditResult.target === 'credit_shortfall') return this.renderCreditAudit(auditResult, options);
    const isLoading = !!options.isLoading;
    const loadError = String(options.loadError || '').trim();
    const hasQueried = options.hasQueried !== false;

    const { target = 'missing_reason', startDate, endDate, monthFilter, includeWithdrawn, summary, rows } = auditResult;
    const targetMetaMap = {
      missing_reason: {
        title: '구분 있음 · 사유 누락',
        hint: '교시별 출결 구분(병·미·기·인 등)은 체크되어 있으나 일일 사유가 비어 있는 기록만 집중 점검합니다.',
        emptyOk: '✅ 선택한 조건에서 구분 체크 후 사유가 누락된 점검 사항이 없습니다.',
        badgeClass: 'stats-badge-over',
        rowClass: 'row-over'
      },
      pending_missing: {
        title: "구분·사유 모두 미입력 ('미' 임시표시)",
        hint: "NEIS 업로드 시 결시교시만 있고 출결구분·사유가 모두 공란('미(미입력)')인 기록만 빠르게 조회합니다.",
        emptyOk: '✅ 선택한 조건에서 구분·사유가 미입력된 점검 사항이 없습니다.',
        badgeClass: 'stats-badge-near',
        rowClass: 'row-near'
      },
      approved_review: {
        title: '인(체험)·인(공결) 세부 분류 의심',
        hint: "인(체험) 내 공결/미인정 키워드 혼입, 체험 사유 공란, 출석인정('인(기타)'/'인') 미확정 기록을 점검합니다.",
        emptyOk: '✅ 선택한 조건에서 출석인정 세부 분류 의심 항목이 없습니다.',
        badgeClass: 'stats-badge-near',
        rowClass: 'row-near'
      },
      home_study_review: {
        title: '가정학습·출석정지·숙려제 기록 확인',
        hint: "출결특기사항(개인별)에 미인정으로 넣은 출석정지·가정학습(징계·분리) 기간인데 출석인정으로 된 기록, 사유가 징계·출석정지인데 출석인정인 기록, 특기사항 없이 사유만 가정학습이고 구분이 애매한 기록을 찾습니다.",
        emptyOk: '✅ 선택한 조건에서 가정학습·출석정지 구분을 확인할 기록이 없습니다.',
        badgeClass: 'stats-badge-over',
        rowClass: 'row-over'
      },
      full_day_non_absence: {
        title: '조회~종례 전교시 결시 · 지각/조퇴/결과',
        hint: '조회부터 전체 수업교시·종례까지 모두 빠졌으나 결석이 아닌 지각·조퇴·결과로 처리된 기록을 확인용으로 조회합니다.',
        emptyOk: '✅ 선택한 조건에서 전교시 결시 · 지각/조퇴/결과 점검 대상이 없습니다.',
        badgeClass: 'stats-badge-near',
        rowClass: 'row-near'
      },
      withdrawn_after: {
        title: '제적(자퇴·전출·유예)일 이후 출결 잔존',
        hint: '자퇴·전출·유예 변동일 이후 날짜에 잘못 남아 있는 출결 체크 기록만 조회합니다.',
        emptyOk: '✅ 선택한 조건에서 학적 변동일 이후 남아 있는 출결 기록이 없습니다.',
        badgeClass: 'stats-badge-over',
        rowClass: 'row-over'
      }
    };
    const meta = targetMetaMap[target] || targetMetaMap.missing_reason;
    const periodLabel = monthFilter && monthFilter !== 'all'
      ? `${monthFilter.replace('-', '년 ')}월 (${startDate} ~ ${endDate})`
      : `전체 월 (${startDate} ~ ${endDate})`;

    const loadingOrErrorHtml = renderLoadingModalOrError(
      isLoading,
      loadError,
      startDate,
      endDate,
      `[${meta.title}] 항목을 집중 점검하고 있습니다.`,
      options.ban
    );

    if (!hasQueried && !isLoading) {
      return `
        <div class="print-page a4-landscape stats-page">
          <div class="page-header">
            <div class="page-title-group">
              <h2 class="page-title">🔎 출결기록 점검사항 · ${escapeHtml(meta.title)}</h2>
              <span class="page-period-tag">${escapeHtml(periodLabel)}</span>
            </div>
          </div>
          ${loadingOrErrorHtml}
          <div style="padding: 48px 20px; text-align: center; background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 12px; color: #475569;">
            <div style="font-size: 28px; margin-bottom: 8px;">🔍</div>
            <div style="font-size: 14px; font-weight: 700; color: #1e293b; margin-bottom: 4px;">상단에서 <strong>점검 항목 · 학년 · 학급 · 조회 월</strong>을 선택한 뒤 <strong>[조회]</strong> 버튼을 눌러주세요.</div>
            <div style="font-size: 12.5px; color: #64748b;">${escapeHtml(meta.hint)}</div>
          </div>
        </div>
      `;
    }

    const headerNoticeHtml = `
      <div class="stats-subtabs no-print">
        <span class="stats-subtab-hint">💡 <strong>${escapeHtml(meta.title)}</strong>: ${escapeHtml(meta.hint)}</span>
      </div>
    `;

    const kpiHtml = `
      <div class="stats-kpi-grid">
        <div class="kpi-card stats-kpi-card ${summary.totalErrors > 0 ? 'kpi-alert kpi-absence' : ''}">
          <div class="kpi-label">선택 항목 점검 결과 (${escapeHtml(meta.title)})</div>
          <div class="kpi-value" style="color:${summary.totalErrors > 0 ? '#b91c1c' : '#15803d'};">${summary.totalErrors} <span class="kpi-unit">건</span></div>
          <div class="kpi-sub">해당 학생 <strong>${summary.affectedStudentCount}명</strong> · 조회 대상 ${summary.currentEnrolledCount}명${includeWithdrawn && summary.withdrawnCount > 0 ? ` (+제적 ${summary.withdrawnCount}명)` : ''}</div>
        </div>
        <div class="kpi-card stats-kpi-card">
          <div class="kpi-label">집중 스캔 효율화</div>
          <div class="kpi-value">${(summary.loadedOverridesInPeriod || 0).toLocaleString()} <span class="kpi-unit">행</span></div>
          <div class="kpi-sub">기간 내 로드된 타겟 후보 행만 검사 · <strong>[✏️ 사유 입력]</strong>으로 바로 수정 가능</div>
        </div>
      </div>
    `;

    const withdrawnToggleHtml = target === 'withdrawn_after'
      ? ''
      : `
          <label class="stats-withdrawn-toggle" title="자퇴·전출·유예 학생을 점검 대상에 포함합니다">
            <input type="checkbox" id="statsIncludeWithdrawnChk" ${includeWithdrawn ? 'checked' : ''} />
            <span>제적생 포함하기 (${summary.withdrawnCount}명)</span>
          </label>
        `;

    const filterBarHtml = `
      <div class="stats-table-toolbar no-print">
        <div class="stats-filter-pills">
          <span style="font-size:12.5px;font-weight:700;color:#334155;">점검 목록 총 <strong>${(rows || []).length}건</strong></span>
        </div>
        <div class="stats-toolbar-actions">
          ${withdrawnToggleHtml}
          <button type="button" id="exportStatsCsvBtn" class="btn btn-secondary stats-export-btn">
            📥 CSV 다운로드
          </button>
        </div>
      </div>
    `;

    const visibleRows = rows || [];
    const bodyRowsHtml = visibleRows.length === 0
      ? `<tr><td colspan="9" style="padding: 36px; color: #15803d; font-weight: 700;">${escapeHtml(meta.emptyOk)}</td></tr>`
      : visibleRows.map((r, idx) => {
          const withdrawnBadge = r.isWithdrawn ? '<span class="stats-withdrawn-badge" style="margin-left:4px;">제적</span>' : '';
          return `
            <tr class="${meta.rowClass}">
              <td>${idx + 1}</td>
              <td>${escapeHtml(`${r.grade}학년 ${r.ban}반`)}</td>
              <td class="col-id-num">${r.num}번 <span style="color:#64748b;font-size:11px;">(${escapeHtml(r.studentId)})</span></td>
              <td class="font-bold">${escapeHtml(r.name)}${withdrawnBadge}</td>
              <td>${escapeHtml(r.date)}${r.dayOfWeek ? ` <span style="color:#64748b;">(${escapeHtml(r.dayOfWeek)})</span>` : ''}</td>
              <td><strong>${escapeHtml(r.periodsLabel)}</strong> <span style="color:#64748b;font-size:11px;">(${r.dayMaxClassPeriod > 0 ? `${r.dayMaxClassPeriod}교시 수업` : '수업 없음'})</span></td>
              <td><span class="stats-detail-status">${escapeHtml(r.statusLabel)}</span></td>
              <td title="${escapeHtml(r.errorDetail)}">
                <span class="stats-badge ${meta.badgeClass}">${escapeHtml(r.errorLabel || meta.title)}</span>
                ${r.reason ? `<div style="font-size:11px;color:#475569;margin-top:2px;">사유: ${escapeHtml(r.reason)}</div>` : ''}
              </td>
              <td class="no-print" style="white-space:nowrap;">
                <button type="button"
                  class="btn btn-secondary"
                  data-action="audit-edit-reason"
                  data-student-id="${escapeHtml(r.studentId)}"
                  data-ban="${escapeHtml(String(r.ban))}"
                  data-num="${escapeHtml(String(r.num))}"
                  data-name="${escapeHtml(r.name)}"
                  data-date="${escapeHtml(r.date)}"
                  data-reason="${escapeHtml(r.reason || '')}"
                  style="padding: 3px 8px; font-size: 11px; margin-right: 4px;"
                  title="해당 일자 사유 입력·수정 모달 열기">✏️ 사유 입력</button>
                <button type="button"
                  class="btn btn-secondary"
                  data-action="audit-goto-homeroom"
                  data-ban="${escapeHtml(String(r.ban))}"
                  data-date="${escapeHtml(r.date)}"
                  style="padding: 3px 8px; font-size: 11px;"
                  title="해당 반·주차 원적학급 출석부로 이동">🏫 출석부</button>
              </td>
            </tr>
          `;
        }).join('');

    return `
      <div class="print-page a4-landscape stats-page">
        <div class="page-header">
          <div class="page-title-group">
            <h2 class="page-title">🔎 출석 통계 · 출결기록 점검사항 (${escapeHtml(meta.title)})</h2>
            <span class="page-period-tag">${escapeHtml(periodLabel)}</span>
          </div>
          <div class="page-meta">
            <span class="meta-item">점검 대상 <strong>${summary.totalErrors}건</strong> (${summary.affectedStudentCount}명)</span>
            <span class="meta-item print-timestamp"></span>
          </div>
        </div>

        ${loadingOrErrorHtml}
        ${headerNoticeHtml}
        ${kpiHtml}
        ${filterBarHtml}

        <div class="stats-table-wrap">
          <table class="stats-table">
            <thead>
              <tr>
                <th>연번</th>
                <th>학년·학급</th>
                <th>번호·학번</th>
                <th>성명</th>
                <th>일자</th>
                <th>체크 교시</th>
                <th>출결 상태</th>
                <th>점검 내용</th>
                <th class="no-print">조치</th>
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
   * 출결기록 점검사항 결과를 엑셀 호환 CSV 문자열로 변환
   */
  toAuditCsv(auditResult) {
    if (auditResult && auditResult.target === 'credit_shortfall') return this.toCreditAuditCsv(auditResult);
    const headers = ['연번', '학년', '반', '번호', '학번', '성명', '일자', '요일', '체크교시', '당일수업교시', '출결상태', '사유', '점검유형', '점검설명'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map(esc).join(',')];

    (auditResult?.rows || []).forEach((r, idx) => {
      lines.push([
        idx + 1,
        r.grade,
        r.ban,
        r.num,
        r.studentId,
        r.name,
        r.date,
        r.dayOfWeek,
        r.periodsLabel,
        r.dayMaxClassPeriod > 0 ? `${r.dayMaxClassPeriod}교시` : '수업 없음',
        r.statusLabel,
        r.reason || '',
        r.errorLabel || r.errorType,
        r.errorDetail
      ].map(esc).join(','));
    });

    return '\uFEFF' + lines.join('\r\n');
  }
};
