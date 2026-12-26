import { useEffect, useState } from 'react'
import { getCachedPortalTitle, loadPortalTitle } from './branding'

// 통합 포털 이름 (ggomsuite 관리자 환경설정의 시스템 이름, 예: '3학년 포털')
//  처음엔 브라우저에 저장된 이름, DB에서 받으면 최신 이름으로
export default function usePortalTitle() {
  const [title, setTitle] = useState(getCachedPortalTitle)
  useEffect(() => {
    let alive = true
    loadPortalTitle().then(t => { if (alive) setTitle(t) })
    return () => { alive = false }
  }, [])
  return title
}