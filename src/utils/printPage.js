import { onMounted, onUnmounted, watch } from 'vue'

// 인쇄 용지(@page)는 CSS 클래스·scoped 로 범위를 가를 수 없어서 <style> 에 두면
// 그 화면을 한 번 연 뒤로는 앱 전체 인쇄에 계속 남는다(특히 !important 는 다른 화면의 가로 지정을 이김).
// 그래서 용지는 이 함수로 "화면이 떠 있는 동안만" 지정한다. 컴포넌트의 setup 에서 부른다.
//
// 여러 개가 함께 떠 있으면 level 이 큰 것이 이긴다: 모달 2 > 탭·위젯 1 > 화면(view) 0.
// level 이 같으면 나중에 켜진 것이 이긴다. (자식이 부모보다 먼저 mounted 되므로 순서만으로는 못 가름)
// when 을 주면 그 값이 참일 때만 켠다(예: 모달의 isOpen).
//
//   usePrintPage('A4 landscape', '15mm', { level: 1 })
//   usePrintPage('A4 portrait', '10mm', { level: 2, when: () => props.isOpen })

const active = []
let seq = 0
let styleEl = null

function render() {
  let top = null
  for (const e of active) {
    if (!top || e.level > top.level || (e.level === top.level && e.seq > top.seq)) top = e
  }
  if (!top) {
    styleEl?.remove()
    styleEl = null
    return
  }
  if (!styleEl) {
    styleEl = document.createElement('style')
    styleEl.id = 'print-page-style'
  }
  document.head.appendChild(styleEl) // 맨 뒤로: 남아 있는 다른 @page 보다 뒤에 오게
  styleEl.textContent = `@media print { @page { size: ${top.size}; margin: ${top.margin}; } }`
}

// 전역에 걸어야 하는 인쇄 규칙(body·html·table 등)을 "이 화면이 떠 있는 동안만" 쓰려면
// 그 규칙을 html.<className> 아래에 쓰고, 컴포넌트 setup 에서 usePrintScope('<className>') 를 부른다.
// 같은 이름을 여러 컴포넌트가 써도 마지막 하나가 사라질 때 뗀다.
const scopeCount = new Map()

export function usePrintScope(className) {
  onMounted(() => {
    scopeCount.set(className, (scopeCount.get(className) || 0) + 1)
    document.documentElement.classList.add(className)
  })
  onUnmounted(() => {
    const n = (scopeCount.get(className) || 1) - 1
    if (n > 0) return scopeCount.set(className, n)
    scopeCount.delete(className)
    document.documentElement.classList.remove(className)
  })
}

export function usePrintPage(size, margin, { level = 0, when } = {}) {
  const entry = { size, margin, level, seq: 0 }
  let mounted = false

  const on = () => {
    if (active.includes(entry)) return
    entry.seq = ++seq
    active.push(entry)
    render()
  }
  const off = () => {
    const i = active.indexOf(entry)
    if (i < 0) return
    active.splice(i, 1)
    render()
  }
  const sync = () => (mounted && (!when || when()) ? on() : off())

  if (when) watch(when, sync)
  onMounted(() => {
    mounted = true
    sync()
  })
  onUnmounted(() => {
    mounted = false
    off()
  })
}
