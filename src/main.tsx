import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { StoreProvider } from './store/store'
import { Shell } from './ui/Shell'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { MotionConfig } from 'motion/react'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <StoreProvider>
        <MotionConfig reducedMotion="user">
          <Shell />
        </MotionConfig>
      </StoreProvider>
    </ErrorBoundary>
  </StrictMode>,
)
