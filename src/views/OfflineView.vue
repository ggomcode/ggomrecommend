<template>
  <main class="grid min-h-screen place-items-center bg-stone-200 p-6">
    <section class="w-full max-w-xl rounded-2xl bg-white p-8 text-center shadow-xl">
      <div class="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-red-50 text-red-600">
        <AlertCircle :size="28" />
      </div>
      <h1 class="m-0 text-2xl font-bold text-slate-800">화면을 열 수 없습니다</h1>
      <p class="m-0 mt-2 text-base text-slate-500">서버에 연결하거나 자료를 불러오는 중에 문제가 생겼습니다.</p>

      <pre v-if="detail" class="m-0 mt-6 whitespace-pre-wrap break-all rounded-xl border border-red-200 bg-red-50 p-4 text-left text-sm text-red-900">{{ detail }}</pre>

      <div class="mt-6 flex justify-center gap-2">
        <button type="button" class="cursor-pointer rounded-lg border-0 bg-blue-600 px-5 py-2.5 text-base font-semibold text-white hover:bg-blue-700" @click="retry">
          다시 시도
        </button>
        <RouterLink to="/" class="rounded-lg border border-slate-200 px-5 py-2.5 text-base text-slate-600 no-underline hover:bg-slate-50">
          처음 화면으로
        </RouterLink>
      </div>
      <p class="m-0 mt-6 text-sm text-slate-400">계속되면 시스템 관리 담당 선생님께 알려 주세요.</p>
    </section>
  </main>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute, RouterLink } from 'vue-router'
import { AlertCircle } from 'lucide-vue-next'

const route = useRoute()
// 이 화면으로 보낼 때 ?message=... 로 원인을 넘길 수 있음
const detail = computed(() => String(route.query.message || ''))

function retry() {
  window.history.length > 1 ? window.history.back() : window.location.assign(import.meta.env.BASE_URL || '/')
}
</script>
