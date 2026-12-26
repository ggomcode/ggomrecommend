<template>
  <!-- 접을 수 있는 왼쪽 메뉴 틀. 메뉴와 아래쪽 내용은 각 화면이 기본 슬롯으로 넣는다 -->
  <aside
    class="no-print flex shrink-0 flex-col overflow-hidden border-r border-slate-200 bg-white shadow-sm transition-[width] duration-200"
    :class="[narrow ? 'w-16' : 'w-60', railClass]"
  >
    <div class="flex h-15 shrink-0 items-center border-b border-slate-100" :class="narrow ? 'justify-center' : 'gap-2.5 px-3'">
      <template v-if="!narrow">
        <span class="flex size-8 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" :class="TONE[tone].badge">
          <component :is="icon" :size="18" />
        </span>
        <span class="flex min-w-0 flex-1 flex-col leading-tight">
          <span class="truncate text-11 font-extrabold" :class="TONE[tone].school">{{ schoolName }}</span>
          <span class="truncate text-sm font-bold text-slate-900">{{ title }}</span>
        </span>
      </template>
      <button
        type="button"
        class="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
        :title="narrow ? '메뉴 펼치기' : '메뉴 접기'"
        :aria-expanded="!narrow"
        @click="emit('update:narrow', !narrow)"
      >
        <PanelLeftOpen v-if="narrow" :size="18" />
        <PanelLeftClose v-else :size="18" />
      </button>
    </div>
    <slot />
  </aside>
</template>

<script setup>
import { PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next'
import { schoolName } from '../../utils/schoolConfig.js'

defineProps({
  narrow: { type: Boolean, default: false },
  title: { type: String, default: '' },
  icon: { type: [Object, Function], required: true },
  tone: { type: String, default: 'blue' },
  railClass: { type: String, default: '' },
})
const emit = defineEmits(['update:narrow'])

const TONE = {
  blue: { badge: 'bg-linear-to-tr from-blue-600 via-indigo-600 to-sky-500', school: 'text-blue-600' },
  emerald: { badge: 'bg-emerald-600', school: 'text-emerald-600' },
  teal: { badge: 'bg-teal-600', school: 'text-teal-600' },
}
</script>
