import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import KioskApp from './kiosk/KioskApp.jsx'
import ScanLanding from './student/ScanLanding.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import './index.css'

// 주소에 따라 화면 선택
//   ?kiosk      → 태블릿 키오스크(QR) 화면
//   ?t=토큰     → 학생이 키오스크 QR 을 찍었을 때 화면
//   그 외        → 기존 꼼스카 앱
const params = new URLSearchParams(window.location.search)
// 새 버전 자동 다시 열기(index.html)에 쓴 표시는 주소에서 지움
if (params.has('_r')) {
  params.delete('_r')
  const qs = params.toString()
  window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash)
}
const scanToken = params.get('t')
const root = params.has('kiosk')
  ? <KioskApp />
  : scanToken
    ? <ScanLanding token={scanToken} />
    : <App />

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      {root}
    </ErrorBoundary>
  </React.StrictMode>,
)
