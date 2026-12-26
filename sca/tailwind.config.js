/** 꼼스카(sca) 전용 Tailwind 테마 확장 - sca/src/index.css 에서 @config 로 불러옵니다. */
export default {
  theme: {
    extend: {
      colors: {
        'ios-blue': '#007AFF',
        // 꼼스카 기본 강조색(브랜드). 키오스크와 같은 주황 계열
        'ios-indigo': '#F57C00',
        'ios-emerald': '#34C759',
        'ios-rose': '#FF3B30',
        'ios-amber': '#FF9500',
        'ios-gray': '#8E8E93',
        'ios-gray-4': '#D1D1D6',
        'ios-gray-6': '#F2F2F7', // 꼼스카 배경색 (index.css --ios-bg 와 같음)
        'ios-ink': '#1C1C1E', // 꼼스카 기본 글자·진한 버튼 색
        'ios-ink-2': '#2C2C2E', // 진한 버튼 hover
        // 상태 배지 (승인·대기·거절) — 글자 DEFAULT, 바탕 soft. Tailwind v3 emerald·amber·rose 값 그대로 (v4 기본색과 미세하게 다름)
        success: { DEFAULT: '#065F46', soft: '#ECFDF5' },
        warning: { DEFAULT: '#92400E', soft: '#FFFBEB' },
        danger: { DEFAULT: '#9F1239', soft: '#FFF1F2' },
        info: { soft: '#F0F9FF' }, // 운영일 달력 바탕 (v3 sky-50)
      }
    },
  },
  plugins: [],
}
