<template>
  <Teleport to="body">
    <!-- 바탕을 눌러도 닫히지 않음 (실수 방지) -->
    <div
      v-if="now"
      class="fixed inset-0 z-80 flex items-center justify-center bg-slate-900/40 p-4"
      role="alertdialog"
      aria-modal="true"
      :aria-label="now.title || now.message"
      @keydown.esc.prevent="escape"
    >
      <article class="flex max-h-[80vh] w-full max-w-md gap-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
        <span v-if="alarming" class="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-red-50 text-red-500">
          <TriangleAlert :size="18" />
        </span>
        <div class="min-w-0 flex-1">
          <h2 v-if="now.title" class="m-0 mb-2 text-lg font-semibold" :class="now.mode === 'tell' && now.tone === 'fail' ? 'text-red-700' : 'text-slate-800'">
            {{ now.title }}
          </h2>
          <p class="m-0 whitespace-pre-line text-base leading-relaxed text-slate-600">{{ now.message }}</p>

          <!-- 두 번 묻기: 두 번째에만 보임 -->
          <aside v-if="again" class="mt-4 rounded-lg bg-red-50 px-4 py-3 text-red-700 ring-1 ring-red-200">
            <strong class="block">한 번 더 확인합니다. 계속할까요?</strong>
            <span v-if="now.consequence" class="mt-1 block whitespace-pre-line leading-relaxed">{{ now.consequence }}</span>
          </aside>

          <div class="mt-6 flex flex-row-reverse gap-2">
            <button ref="yesBtn" type="button" :class="[BUTTON, yesLook]" @click="pressYes">
              {{ again ? now.lastYes : now.yes }}
            </button>
            <button
              v-if="now.mode === 'ask'"
              ref="noBtn"
              type="button"
              :class="[BUTTON, 'bg-white font-normal text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50']"
              @click="answerPopup(false)"
            >{{ now.no }}</button>
          </div>
        </div>
      </article>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { TriangleAlert } from 'lucide-vue-next'
import { answerPopup, shownPopup } from './popup.js'

const BUTTON = 'cursor-pointer rounded-lg border-0 px-5 py-2 text-base font-semibold'
const now = shownPopup
const again = ref(false)
const yesBtn = ref(null)
const noBtn = ref(null)

const twoStep = computed(() => now.value?.mode === 'ask' && now.value.tone === 'destructive')
const alarming = computed(() => twoStep.value || (now.value?.mode === 'tell' && now.value.tone === 'fail'))
const yesLook = computed(() => {
  const p = now.value
  if (!p || p.mode === 'tell' || p.tone === 'plain') return 'bg-blue-600 text-white hover:bg-blue-700'
  if (twoStep.value && again.value) return 'bg-red-500 text-white hover:bg-red-600'
  return 'bg-white text-red-500 ring-1 ring-red-300 hover:bg-red-50'
})

function pressYes() {
  if (twoStep.value && !again.value) { again.value = true; return }
  answerPopup(true)
}

/** ESC: 질문은 '아니오', 안내는 그냥 닫힘 */
const escape = () => now.value && answerPopup(now.value.mode === 'tell')

// 새 창마다 첫 단계부터. Enter 를 잘못 눌러도 안전한 쪽에 포커스
watch(now, async (p) => {
  again.value = false
  if (!p) return
  await nextTick()
  ;(p.mode === 'ask' ? noBtn : yesBtn).value?.focus()
})

// 포커스가 창 밖에 있어도 ESC 가 먹도록
const onKey = (e) => {
  if (e.key !== 'Escape' || !now.value || e.defaultPrevented) return
  e.preventDefault()
  escape()
}
onMounted(() => document.addEventListener('keydown', onKey))
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>
