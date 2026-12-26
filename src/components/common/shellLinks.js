// 관리자·담임 화면 사이드바 아래쪽 바로가기
import { ShieldCheck, LayoutGrid, LogOut } from 'lucide-vue-next'

export function shellLinks(router, auth, { rural = false } = {}) {
  return [
    ...(rural ? [{ label: '농어촌 전형', icon: ShieldCheck, cls: 'text-emerald-600', go: () => router.push('/rural') }] : []),
    { label: '시스템 선택', icon: LayoutGrid, cls: 'text-slate-600', go: () => router.push('/select-system') },
    { label: '로그아웃', icon: LogOut, cls: 'text-rose-600', go: () => { auth.logout(); router.push('/login') } },
  ]
}
