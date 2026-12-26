<template>
  <!-- 선발 화면의 작은 창들이 함께 쓰는 틀: 머리말 · 본문 · 아래 단추 -->
  <Teleport to="body">
    <div class="fixed inset-0 z-60 flex items-center justify-center bg-slate-900/40 p-4" @click.self="emit('close')">
      <section
        ref="panel"
        role="dialog"
        aria-modal="true"
        tabindex="-1"
        class="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-xl outline-none"
        :class="width"
        @keydown.esc="emit('close')"
      >
        <header class="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div class="min-w-0">
            <h3 class="m-0 text-base font-bold" :class="TITLE_TONE[tone]">{{ title }}</h3>
            <p v-if="subtitle" class="m-0 mt-0.5 text-xs text-slate-500">{{ subtitle }}</p>
          </div>
          <button type="button" class="cursor-pointer rounded-md p-1 text-slate-400 hover:bg-slate-100" title="닫기 (ESC)" @click="emit('close')">
            <X :size="18" />
          </button>
        </header>
        <div class="flex-1 overflow-y-auto px-6 py-4">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3">
          <slot name="footer" />
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { X } from 'lucide-vue-next'

defineProps({
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  width: { type: String, default: 'max-w-md' },
  tone: { type: String, default: 'plain' },
})
const emit = defineEmits(['close'])

const TITLE_TONE = {
  plain: 'text-slate-900',
  warn: 'text-amber-800',
  danger: 'text-red-700',
  indigo: 'text-indigo-800',
}

const panel = ref(null)
onMounted(() => panel.value?.focus())
</script>
