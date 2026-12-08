/** 꼼스카(sca) 전용 Tailwind 테마 확장 - sca/src/index.css 에서 @config 로 불러옵니다. */
export default {
  theme: {
    extend: {
      colors: {
        'ios-blue': '#007AFF',
        // 꼼스카 기본 강조색(브랜드). 원래 보라색이었으나 키오스크와 같은 주황 계열로 통일 (이름은 기존 화면 호환을 위해 유지)
        'ios-indigo': '#F57C00',
        'ios-emerald': '#34C759',
        'ios-rose': '#FF3B30',
        'ios-amber': '#FF9500',
        'ios-gray': '#8E8E93',
      }
    },
  },
  plugins: [],
}
