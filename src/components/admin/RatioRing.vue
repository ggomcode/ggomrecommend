<template>
  <!-- 모집 인원 대비 지원 인원 고리. 다 차면 빨강 -->
  <span
    class="inline-block shrink-0 rounded-full align-middle"
    role="img"
    :aria-label="`${count} / ${capacity}`"
    :style="ringStyle"
  ></span>
</template>

<script setup>
import { computed } from 'vue'

const given = defineProps({
  filled: { type: [Number, String], default: 0 },
  total: { type: [Number, String], default: 0 },
  /** 지름 (px) */
  size: { type: Number, default: 40, validator: (v) => v > 0 },
})

const count = computed(() => Math.max(0, Number(given.filled) || 0))
const capacity = computed(() => Math.max(0, Number(given.total) || 0))

const ringStyle = computed(() => {
  const ratio = capacity.value ? Math.min(count.value / capacity.value, 1) : 0
  const color = capacity.value && count.value >= capacity.value ? '#ef4444' : '#2563eb'
  const thickness = Math.max(2, Math.round(given.size * 0.15))
  const hole = `radial-gradient(farthest-side, transparent calc(100% - ${thickness}px), #000 calc(100% - ${thickness}px + 0.5px))`
  return {
    width: `${given.size}px`,
    height: `${given.size}px`,
    background: `conic-gradient(${color} ${ratio * 360}deg, #e2e8f0 0deg)`,
    WebkitMask: hole,
    mask: hole,
  }
})
</script>
