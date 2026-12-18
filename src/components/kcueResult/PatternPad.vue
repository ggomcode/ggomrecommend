<template>
  <div class="select-none">
    <div
      ref="padEl"
      class="relative mx-auto w-64 max-w-full aspect-square rounded-3xl bg-slate-100 border border-slate-200"
      style="touch-action: none"
      @pointerdown.prevent="onDown"
      @pointermove.prevent="onMove"
      @pointerup.prevent="onUp"
      @pointercancel.prevent="onUp"
      @pointerleave="onLeave"
    >
      <svg viewBox="0 0 300 300" class="absolute inset-0 w-full h-full pointer-events-none">
        <polyline
          v-if="points.length > 1"
          :points="points.map((d) => center(d).x + ',' + center(d).y).join(' ')"
          fill="none"
          :stroke="lineColor"
          stroke-width="8"
          stroke-linecap="round"
          stroke-linejoin="round"
          opacity="0.75"
        />
        <line
          v-if="points.length > 0 && drawing && cursor"
          :x1="center(points[points.length - 1]).x"
          :y1="center(points[points.length - 1]).y"
          :x2="cursor.x"
          :y2="cursor.y"
          :stroke="lineColor"
          stroke-width="8"
          stroke-linecap="round"
          opacity="0.45"
        />
        <g v-for="d in 9" :key="d">
          <circle :cx="center(d).x" :cy="center(d).y" r="30" :fill="points.includes(d) ? dotFill : 'transparent'" opacity="0.18" />
          <circle :cx="center(d).x" :cy="center(d).y" r="11" :fill="points.includes(d) ? lineColor : '#94a3b8'" />
        </g>
      </svg>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'

const props = defineProps({
  disabled: { type: Boolean, default: false },
  error: { type: Boolean, default: false }   // true 이면 빨간색으로 표시
})
const emit = defineEmits(['complete'])

const padEl = ref(null)
const points = ref([])        // 지나간 점 번호 (1~9, 왼쪽 위 → 오른쪽 아래)
const drawing = ref(false)
const cursor = ref(null)

const lineColor = computed(() => (props.error ? '#e11d48' : '#4f46e5'))
const dotFill = computed(() => (props.error ? '#e11d48' : '#4f46e5'))

function center(d) {
  const i = d - 1
  return { x: 50 + (i % 3) * 100, y: 50 + Math.floor(i / 3) * 100 }
}

function toSvg(e) {
  const r = padEl.value.getBoundingClientRect()
  return { x: ((e.clientX - r.left) / r.width) * 300, y: ((e.clientY - r.top) / r.height) * 300 }
}

function hit(p) {
  for (let d = 1; d <= 9; d++) {
    const c = center(d)
    if (Math.hypot(p.x - c.x, p.y - c.y) <= 36) return d
  }
  return 0
}

function addAt(p) {
  const d = hit(p)
  if (d && !points.value.includes(d)) points.value = [...points.value, d]
}

function onDown(e) {
  if (props.disabled) return
  try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) {}
  points.value = []
  drawing.value = true
  const p = toSvg(e)
  cursor.value = p
  addAt(p)
}

function onMove(e) {
  if (!drawing.value) return
  const p = toSvg(e)
  cursor.value = p
  addAt(p)
}

function finish() {
  if (!drawing.value) return
  drawing.value = false
  cursor.value = null
  const seq = points.value.join('')
  if (seq) emit('complete', seq)
  // 잠깐 보여 준 뒤 지움
  setTimeout(() => { if (!drawing.value) points.value = [] }, 350)
}

function onUp() { finish() }
function onLeave(e) {
  // 포인터가 캡처 중이면 pad 밖으로 나가도 계속 추적 (여기서는 끝내지 않음)
  if (e.buttons === 0) finish()
}
</script>
