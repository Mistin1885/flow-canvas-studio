import { createRoot } from 'react-dom/client'
import { lazy, Suspense } from 'react'
import App from './App'
import './styles/index.css'

const BackupAdmin = lazy(() => import('./admin/BackupAdmin').catch(() => ({
  default: () => <p role="alert">備份管理載入失敗 <button onClick={() => location.reload()}>重新載入</button></p>,
})))

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<p role="status">正在載入…</p>}>
    {location.pathname.replace(/\/$/, '') === '/admin' ? <BackupAdmin /> : <App />}
  </Suspense>,
)
