<template>
  <!-- 접었다 펼 수 있는 도움말. 처음엔 접혀 있고, 펼친 상태는 storageKey 별로 이 브라우저에 기억 -->
  <details class="group rounded-xl border" :class="theme.box" :open="expanded" @toggle="onToggle">
    <summary class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-base font-semibold [&::-webkit-details-marker]:hidden" :class="theme.head">
      <HelpCircle :size="18" class="shrink-0" />
      <span class="min-w-0 flex-1">{{ title }}</span>
      <ChevronDown :size="18" class="shrink-0 transition-transform group-open:rotate-180" />
    </summary>

    <div class="pb-3.5 pl-11.5 pr-4 text-base leading-relaxed" :class="theme.text">
      <p v-if="intro" class="m-0 mb-2">{{ intro }}</p>
      <ul v-if="lines.length" class="m-0 flex list-disc flex-col gap-1 pl-5">
        <li v-for="(line, i) in lines" :key="i" :class="line.warn ? theme.warn : ''">
          <span v-if="line.warn" aria-hidden="true">⚠ </span>{{ line.text }}
        </li>
      </ul>
      <slot />
    </div>
  </details>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { HelpCircle, ChevronDown } from 'lucide-vue-next'

const given = defineProps({
  /** 접혀 있어도 보이는 제목 */
  title: { type: String, default: '도움말' },
  /** 펼침 상태를 기억할 이름 (화면·상태마다 달라야 함) */
  storageKey: String,
  /** 'info' 파랑(기본) | 'warning' 노랑 */
  variant: { type: String, default: 'info', validator: (v) => v === 'info' || v === 'warning' },
  /** 첫 줄 설명 */
  intro: String,
  /** 목록: 글자 또는 { text, warn: true } (warn 이면 강조색과 ⚠) */
  items: Array,
})

const THEMES = {
  info: { box: 'border-blue-200 bg-blue-50', head: 'text-blue-700', text: 'text-blue-800', warn: 'text-amber-700' },
  warning: { box: 'border-amber-300 bg-amber-50', head: 'text-amber-800', text: 'text-amber-900', warn: 'text-red-700' },
}
const theme = computed(() => THEMES[given.variant] || THEMES.info)

const lines = computed(() => (given.items ?? []).map((it) => (typeof it === 'string' ? { text: it, warn: false } : { text: it?.text ?? '', warn: Boolean(it?.warn) })))

const memoryKey = () => `guide-open:${given.storageKey}`
function remembered() {
  try { return window.localStorage.getItem(memoryKey()) === 'yes' } catch { return false }
}

const expanded = ref(remembered())
// 같은 화면에서 상태가 바뀌어 storageKey 가 달라지면 그 이름의 기억으로 다시 맞춤
watch(() => given.storageKey, () => { expanded.value = remembered() })

function onToggle(e) {
  expanded.value = e.target.open
  try { window.localStorage.setItem(memoryKey(), expanded.value ? 'yes' : 'no') } catch { /* 저장이 막힌 브라우저: 이번 화면에서만 유지 */ }
}
</script>
