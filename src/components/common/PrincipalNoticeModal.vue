<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="principal-notice-title"
      class="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-800"
    >
      <header class="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4 dark:border-slate-700">
        <ShieldCheck :size="20" class="shrink-0 text-blue-600 dark:text-blue-400" />
        <h3 id="principal-notice-title" class="m-0 text-base font-bold text-slate-800 dark:text-slate-100">쓰기 전에 알아 두세요</h3>
      </header>

      <ul class="m-0 list-none space-y-3 px-5 py-4 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
        <li v-for="line in lines" :key="line.head" class="flex gap-2.5">
          <span class="mt-2 size-1.5 shrink-0 rounded-full bg-blue-500" />
          <span><strong class="text-slate-900 dark:text-white">{{ line.head }}</strong> {{ line.body }}</span>
        </li>
      </ul>

      <footer class="flex justify-end bg-slate-50 px-5 py-3 dark:bg-slate-900/40">
        <button
          type="button"
          class="cursor-pointer rounded-lg border-none bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700"
          @click="accept"
        >알겠습니다</button>
      </footer>
    </section>
  </div>
</template>

<script setup>
// 학교장추천 화면을 처음 열 때 한 번 보여 주는 안내 (사용자별로 기억)
import { ref, onMounted } from 'vue'
import { ShieldCheck } from 'lucide-vue-next'
import { useLoginStore } from '../../stores/loginStore.js'

const lines = [
  { head: '계산은 돕는 일입니다.', body: '꼼스위트는 학생이 낸 신청과 성적으로 순위와 추천 후보를 정리할 뿐, 추천을 정하지 않습니다.' },
  { head: '결정은 학교가 합니다.', body: '추천 명단은 담당 선생님과 학교 위원회가 원자료와 맞춰 본 뒤 확정해 주세요.' },
  { head: '쓰는 학교의 몫입니다.', body: '이 화면의 결과를 쓰고 알리는 일과 그 결과는 쓰는 학교가 맡습니다.' },
]

const login = useLoginStore()
const open = ref(false)
const seenKey = () => `ggs_principal_notice_seen:${login.userId || login.role || 'guest'}`

onMounted(() => {
  open.value = localStorage.getItem(seenKey()) !== '1'
})

function accept() {
  localStorage.setItem(seenKey(), '1')
  open.value = false
}
</script>
