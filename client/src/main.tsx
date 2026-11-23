import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import App from './App.tsx'
import { AdminAuthProvider } from '@/context/AdminAuthContext'
import { StudentAuthProvider } from '@/context/StudentAuthContext'
import { Toaster } from '@/components/ui/sonner'

const queryClient = new QueryClient({
  defaultOptions: {
    // staleTime: going back to a page shows its last data at once and refreshes quietly in the background.
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 },
  },
})

// After an update an open tab may ask for a page file that no longer exists: reload once to pick up the new version.
window.addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('jca_preload_reload') || 0)
  if (Date.now() - last > 10_000) {
    sessionStorage.setItem('jca_preload_reload', String(Date.now()))
    window.location.reload()
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AdminAuthProvider>
          <StudentAuthProvider>
            <App />
            <Toaster position="top-right" richColors closeButton />
          </StudentAuthProvider>
        </AdminAuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
