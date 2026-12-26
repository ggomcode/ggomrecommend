<template>
  <div class="flex h-screen overflow-hidden bg-slate-100">
    <aside class="no-print flex shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200" :class="narrow ? 'w-16' : 'w-60'">
      <div class="flex h-15 shrink-0 items-center border-b border-slate-100" :class="narrow ? 'justify-center' : 'gap-2 px-4'">
        <template v-if="!narrow">
          <GraduationCap :size="22" class="shrink-0 text-blue-600" />
          <div class="min-w-0 flex-1 leading-tight">
            <p class="m-0 truncate text-xs font-bold text-blue-600">{{ schoolName }}</p>
            <p class="m-0 text-sm font-bold text-slate-900">{{ product }}</p>
          </div>
        </template>
        <button type="button" class="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-slate-100" :title="narrow ? '메뉴 펼치기' : '메뉴 접기'" @click="narrow = !narrow">
          <PanelLeftOpen v-if="narrow" :size="18" /><PanelLeftClose v-else :size="18" />
        </button>
      </div>

      <slot v-if="!narrow" name="aside-top" />

      <nav class="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2" aria-label="메뉴">
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          :title="item.label"
          class="flex w-full cursor-pointer items-center rounded-lg py-2.5 text-base transition-colors"
          :class="[narrow ? 'justify-center' : 'gap-3 px-3.5', look(item)]"
          :aria-current="item.current ? 'page' : undefined"
          @click="emit('select', item)"
        >
          <span class="relative flex shrink-0">
            <component :is="item.icon" class="size-5" />
            <span v-if="item.alert && narrow" class="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-rose-600 text-xs font-bold text-white">{{ item.alert }}</span>
          </span>
          <template v-if="!narrow">
            <span class="truncate">{{ item.label }}</span>
            <span v-if="item.alert" class="ml-auto rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">{{ item.alert }}건</span>
          </template>
        </button>
      </nav>

      <footer v-if="links.length" class="shrink-0 border-t border-slate-200 p-2">
        <p v-if="who && !narrow" class="m-0 px-3.5 pb-1.5 pt-1 text-xs text-slate-500">{{ who }}</p>
        <button
          v-for="link in links"
          :key="link.label"
          type="button"
          :title="link.label"
          class="flex w-full cursor-pointer items-center rounded-lg py-2 text-sm font-semibold hover:bg-slate-50"
          :class="[narrow ? 'justify-center' : 'gap-2 px-3.5', link.cls]"
          @click="link.go()"
        >
          <component :is="link.icon" :size="16" />
          <span v-if="!narrow">{{ link.label }}</span>
        </button>
      </footer>
    </aside>

    <main class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header class="no-print flex shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-6 py-3">
        <h1 class="m-0 text-base font-bold text-slate-900">{{ title }}</h1>
        <span v-if="stage" class="ml-auto flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-xs font-semibold" :class="stage.text">
          <span class="size-2 rounded-full" :class="stage.dot" />
          {{ stage.label }}
        </span>
      </header>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-gutter-stable">
        <Transition enter-active-class="transition-opacity duration-150" leave-active-class="transition-opacity duration-100" enter-from-class="opacity-0" leave-to-class="opacity-0" mode="out-in">
          <div :key="viewKey" class="flex min-h-0 flex-1 flex-col">
            <slot />
          </div>
        </Transition>
      </div>
    </main>

    <slot name="overlay" />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { GraduationCap, PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next'
import { schoolName } from '../../utils/schoolConfig.js'

defineProps({
  product: { type: String, default: '학교장추천' },
  title: { type: String, default: '' },
  /** [{ id, label, icon, alert?, current?, danger? }] */
  items: { type: Array, required: true },
  /** [{ label, icon, cls, go }] */
  links: { type: Array, default: () => [] },
  who: { type: String, default: '' },
  /** { label, dot, text } — 없으면 단계 표시를 숨긴다 */
  stage: { type: Object, default: null },
  /** 바뀔 때 본문이 서서히 바뀐다 */
  viewKey: { type: String, default: '' },
})
const emit = defineEmits(['select'])

const narrow = ref(false)

function look(item) {
  if (item.danger) return ['border font-bold text-rose-600 bg-rose-50', item.current ? 'border-rose-500' : 'border-rose-200']
  return item.current ? 'font-semibold text-blue-700 bg-blue-50' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
}
</script>
