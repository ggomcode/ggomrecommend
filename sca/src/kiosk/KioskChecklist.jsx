import React from 'react';
import { CheckCircle2, AlertTriangle, Info } from 'lucide-react';

// ────────────────────────────────────────────────────────────────
// 키오스크 기기 점검 + 설정 안내
//  · 자동 점검: 화면 꺼짐 방지, 전체 화면, 인터넷·실시간 연결, 충전, 절전으로 멈춘 기록, 기기 시계
//  · 기기 종류(안드로이드/아이패드/윈도우 노트북 등)에 맞는 설정 방법
//  · 절전·화면 꺼짐이 켜져 있으면 QR 교체가 멈춰 "만료된 QR" 이 남을 수 있음
// ────────────────────────────────────────────────────────────────

export function detectPlatform() {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'android';
    if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/CrOS/.test(ua)) return 'chromeos';
    if (/Windows/i.test(ua)) return 'windows';
    if (/Macintosh/.test(ua)) return 'mac';
    return 'other';
}

const PLATFORM_LABEL = {
    android: '안드로이드 태블릿',
    ios: '아이패드',
    windows: '윈도우 노트북·PC',
    mac: '맥',
    chromeos: '크롬북',
    other: '이 기기',
};

// [제목, 설정 방법]
const PLATFORM_GUIDE = {
    android: [
        ['화면 자동 꺼짐 최대로', '설정 → 디스플레이 → 화면 자동 꺼짐 → 가장 긴 시간. (가능하면 개발자 옵션 → "충전 중 화면 켜진 상태로 유지" 켜기)'],
        ['Chrome 배터리 제한 해제', '설정 → 애플리케이션 → Chrome → 배터리 → "제한 없음"(최적화 안 함)'],
        ['절전 모드 끄기', '빠른 설정(화면 위에서 아래로 쓸기)에서 절전 모드를 끄세요.'],
        ['앱 고정', '설정 → 보안(생체 인식 및 보안) → 기타 보안 설정 → 앱 고정 켜기 → 최근 앱 화면에서 Chrome 아이콘 → "이 앱 고정". 학생이 다른 화면으로 나갈 수 없습니다.'],
    ],
    ios: [
        ['자동 잠금 "안 함"', '설정 → 디스플레이 및 밝기 → 자동 잠금 → "안 함"'],
        ['저전력 모드 끄기', '설정 → 배터리 → 저전력 모드 끄기'],
        ['사용법 유도 접근', '설정 → 손쉬운 사용 → 사용법 유도 접근 켜기 → 이 화면에서 측면(또는 홈) 버튼을 세 번 눌러 시작. 학생이 다른 화면으로 나갈 수 없습니다.'],
    ],
    windows: [
        ['화면 끄기·절전 "안 함"', '설정 → 시스템 → 전원(및 배터리) → 화면 및 절전 → "전원에 연결된 경우" 화면 끄기·절전 모두 "안 함"'],
        ['덮개 닫기 동작', '제어판 → 전원 옵션 → "덮개를 닫으면 수행되는 작업" → 전원 사용 시 "아무 것도 안 함" (노트북 덮개를 닫아도 멈추지 않게)'],
        ['화면 보호기 끄기', '설정 → 개인 설정 → 잠금 화면 → 화면 보호기 → "(없음)"'],
        ['Chrome 메모리 절약 예외', 'Chrome 설정 → 성능 → 메모리 절약 → "항상 활성 상태로 유지할 사이트"에 이 사이트 주소 추가'],
        ['자동 재시작 막기', '설정 → Windows 업데이트 → 고급 옵션 → 사용 시간을 운영 시간으로 설정'],
    ],
    mac: [
        ['디스플레이 끄기 "안 함"', '시스템 설정 → 잠금 화면 → "전원 어댑터 사용 시 디스플레이 끄기" → 안 함'],
        ['화면 보호기 끄기', '시스템 설정 → 화면 보호기 → 시작 안 함'],
    ],
    chromeos: [
        ['화면 꺼짐 끄기', '설정 → 기기 → 전원 → "충전 중일 때" 화면 계속 켜 두기'],
    ],
    other: [
        ['화면 꺼짐·절전 끄기', '기기 설정에서 화면 자동 꺼짐과 절전 모드를 끄세요.'],
    ],
};

const COMMON_GUIDE = [
    ['전원 연결', '충전기를 항상 꽂아 두세요. 배터리가 부족하면 기기가 스스로 절전에 들어갑니다.'],
    ['이 화면만 열어 두기', '다른 탭·앱을 같이 쓰면 브라우저가 이 화면을 쉬게 해서 QR 교체가 멈출 수 있습니다.'],
    ['전체 화면', 'QR 화면 왼쪽 아래 "전체 화면"을 눌러 두세요. 화면 꺼짐 방지도 함께 켜집니다.'],
    ['인터넷', '학교 와이파이에 연결하고, 기기의 "와이파이 절전(일정 시간 후 끄기)"을 끄세요.'],
];

const fmtHM = (ms) => {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const fmtDuration = (sec) => (sec >= 90 ? `약 ${Math.round(sec / 60)}분` : `${sec}초`);

/** 자동 점검 결과. status 가 없으면(등록 화면 등) 빈 배열 */
export function runKioskChecks(status) {
    if (!status) return [];
    const checks = [];

    checks.push(status.wakeState === 'on'
        ? { level: 'ok', label: '화면 꺼짐 방지 켜짐' }
        : status.wakeState === 'unsupported'
            ? { level: 'warn', label: '이 브라우저는 화면 꺼짐 방지를 지원하지 않음', detail: '아래 기기 설정에서 화면 꺼짐·절전을 꼭 끄세요.' }
            : { level: 'warn', label: '화면 꺼짐 방지 꺼짐', detail: 'QR 화면의 "전체 화면"을 누르면 켜집니다.' });

    const fsSupported = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
    if (fsSupported) {
        checks.push(document.fullscreenElement || document.webkitFullscreenElement
            ? { level: 'ok', label: '전체 화면' }
            : { level: 'info', label: '전체 화면 아님', detail: 'QR 화면의 "전체 화면"을 눌러 두면 학생이 다른 화면을 건드리기 어렵습니다.' });
    }

    checks.push(status.netError || !navigator.onLine
        ? { level: 'warn', label: '인터넷 연결 불안정', detail: '와이파이 연결을 확인하세요. 연결이 끊기면 새 QR을 받을 수 없습니다.' }
        : status.realtimeOk
            ? { level: 'ok', label: '인터넷·실시간 연결 정상' }
            : { level: 'info', label: '실시간 연결 대기 중', detail: '4초마다 따로 확인하므로 동작은 하지만, 학생이 찍은 뒤 QR이 바뀌는 데 몇 초 걸릴 수 있습니다.' });

    if (status.battery) {
        const pct = Math.round((status.battery.level ?? 1) * 100);
        checks.push(status.battery.charging
            ? { level: 'ok', label: `충전 중 (${pct}%)` }
            : { level: 'warn', label: `충전기 연결 안 됨 (${pct}%)`, detail: '배터리가 부족하면 기기가 스스로 절전에 들어갑니다.' });
    }

    const recent = (status.sleeps || []).filter((s) => Date.now() - s.at < 24 * 60 * 60 * 1000);
    if (recent.length > 0) {
        const last = recent[recent.length - 1];
        checks.push({
            level: 'warn',
            label: `최근 화면이 ${recent.length}번 멈춤 (마지막 ${fmtHM(last.at)}, ${fmtDuration(last.gapSec)})`,
            detail: '절전·화면 꺼짐·다른 앱 사용으로 이 화면이 멈췄던 기록입니다. 멈춘 동안에는 QR이 바뀌지 않아 "만료된 QR"이 남을 수 있습니다. 아래 기기 설정을 확인하세요.',
        });
    } else {
        checks.push({ level: 'ok', label: '화면이 멈춘 기록 없음' });
    }

    if (typeof status.clockSkewMs === 'number' && Math.abs(status.clockSkewMs) > 60 * 1000) {
        checks.push({
            level: 'warn',
            label: `기기 시계가 ${Math.round(Math.abs(status.clockSkewMs) / 60000)}분 ${status.clockSkewMs > 0 ? '빠름' : '느림'}`,
            detail: '기기 설정에서 "날짜 및 시간 자동 설정"을 켜세요. (출석 시각은 서버 시각으로 기록되므로 기록에는 영향 없음)',
        });
    }
    return checks;
}

const LEVEL_STYLE = {
    ok: { icon: CheckCircle2, cls: 'text-ios-emerald' },
    info: { icon: Info, cls: 'text-ios-indigo' },
    warn: { icon: AlertTriangle, cls: 'text-red-600' },
};

/** 점검 결과 + 기기별 설정 안내 */
export default function KioskChecklist({ status }) {
    const platform = detectPlatform();
    const checks = runKioskChecks(status);

    return (
        <div className="space-y-5 text-left">
            {checks.length > 0 && (
                <section className="space-y-2">
                    <h3 className="text-sm font-black text-[#1C1C1E]">지금 이 기기 상태</h3>
                    <ul className="space-y-1.5">
                        {checks.map((c, i) => {
                            const { icon: Icon, cls } = LEVEL_STYLE[c.level];
                            return (
                                <li key={i} className={`rounded-xl px-3 py-2 ${c.level === 'warn' ? 'bg-red-50 border border-red-200' : 'bg-gray-50'}`}>
                                    <p className={`flex items-center gap-2 text-sm font-black ${c.level === 'warn' ? 'text-red-700' : 'text-[#1C1C1E]'}`}>
                                        <Icon className={`w-4 h-4 shrink-0 ${cls}`} /> {c.label}
                                    </p>
                                    {c.detail && <p className="text-xs font-bold text-ios-gray mt-1 pl-6 leading-relaxed">{c.detail}</p>}
                                </li>
                            );
                        })}
                    </ul>
                </section>
            )}

            <section className="space-y-2">
                <h3 className="text-sm font-black text-[#1C1C1E]">{PLATFORM_LABEL[platform]}에서 할 설정</h3>
                <ol className="space-y-1.5">
                    {PLATFORM_GUIDE[platform].map(([title, how], i) => (
                        <li key={title} className="bg-ios-amber/5 border border-ios-amber/20 rounded-xl px-3 py-2">
                            <p className="text-sm font-black text-[#1C1C1E]">{i + 1}. {title}</p>
                            <p className="text-xs font-bold text-ios-gray mt-0.5 leading-relaxed">{how}</p>
                        </li>
                    ))}
                </ol>
            </section>

            <section className="space-y-2">
                <h3 className="text-sm font-black text-[#1C1C1E]">모든 기기 공통</h3>
                <ul className="space-y-1.5">
                    {COMMON_GUIDE.map(([title, how]) => (
                        <li key={title} className="bg-gray-50 rounded-xl px-3 py-2">
                            <p className="text-sm font-black text-[#1C1C1E]">· {title}</p>
                            <p className="text-xs font-bold text-ios-gray mt-0.5 leading-relaxed">{how}</p>
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    );
}
