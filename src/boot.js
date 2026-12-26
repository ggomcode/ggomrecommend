// 앱 시작: 저장소·경로·차트 준비 → 학교 설정과 글꼴을 기다린 뒤 화면에 붙임
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { Chart, Title, Tooltip, Legend, BarElement, CategoryScale, LinearScale, PointElement, LineElement, ArcElement, Filler } from 'chart.js'
import router from './router/appRouter.js'
import './theme.css'
import AppFrame from './AppFrame.vue'
import { bindLoginRouter } from './stores/loginStore.js'
import { initLoginSystemConfig } from './api/suiteModulesApi.js'
import { initSchoolConfig } from './utils/schoolConfig.js'

Chart.register(Title, Tooltip, Legend, BarElement, CategoryScale, LinearScale, PointElement, LineElement, ArcElement, Filler)

const app = createApp(AppFrame).use(createPinia()).use(router)
bindLoginRouter(router)

// 첫 화면부터 학교 이름·시스템 이름과 Pretendard 글꼴이 맞게 보이도록 먼저 기다림 (실패해도 계속)
const waitFirst = [initLoginSystemConfig(), initSchoolConfig(), document.fonts?.ready ?? Promise.resolve()]
Promise.allSettled(waitFirst).finally(() => app.mount('#app'))
