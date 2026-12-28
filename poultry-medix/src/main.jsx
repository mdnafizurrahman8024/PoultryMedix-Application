import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { LanguageProvider } from './context/LanguageContext.jsx'
import { ThemeProvider } from './context/ThemeContext.jsx'
import { UserProvider } from './context/UserContext.jsx'
import './index.css'
import App from './App.jsx'
import ServerWaitingNotice from './components/ServerWaitingNotice.jsx'
import './theme.css'
import ErrorBoundary from './ErrorBoundary.jsx'
import { dismissLaunchSplash } from './lib/launchSplash.js'

createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <StrictMode>
      <ThemeProvider>
        <UserProvider>
          <LanguageProvider>
            <App />
            <ServerWaitingNotice />
          </LanguageProvider>
        </UserProvider>
      </ThemeProvider>
    </StrictMode>
  </ErrorBoundary>,
)

// The first React frame is on screen: fade out the index.html launch screen.
requestAnimationFrame(() => dismissLaunchSplash())
