<template>
  <footer class="shrink-0 text-center text-xs text-slate-500" :class="boxed ? 'border-t border-slate-200 bg-white py-6' : 'w-full py-4'">
    <div class="mx-auto flex max-w-6xl flex-col items-center justify-center gap-2 px-4 sm:flex-row sm:gap-4">
      <p class="m-0 font-medium text-slate-600" :class="titleClass">© 2026 꼼스위트 · ggomcode</p>
      <span class="hidden text-slate-300 sm:inline">•</span>
      <p class="m-0">
        <span class="mr-1 text-slate-400">라이선스</span>
        <strong class="font-semibold text-slate-600">CC BY-NC-SA 4.0</strong>
      </p>
    </div>
    <p class="m-0 mt-1.5 px-4 text-11 leading-normal text-slate-400">
      출처를 밝히고, 학교·교육청처럼 영리가 아닌 곳에서만 쓸 수 있습니다. 학원·유료 입시 컨설팅 같은 영리 목적의 사용은 허락하지 않으며, 고쳐서 배포할 때도 같은 조건을 따라야 합니다.
    </p>
  </footer>
</template>

<script setup>
defineProps({
  /** 흰 바탕 + 윗줄 (포털 화면) */
  boxed: { type: Boolean, default: false },
  titleClass: { type: String, default: '' },
})
</script>
