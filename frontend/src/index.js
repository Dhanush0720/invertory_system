import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import './theme.css';
import './glass.css';
import App from './App';

// Apply the saved theme before anything renders (the sign-in page sits outside the app shell).
document.body.className = localStorage.getItem('theme2') || 'light';

// Global handler to catch ChunkLoadError (triggered when new deployment changes chunk hashes)
window.addEventListener('error', (e) => {
  const isChunkError = e.message && (
    e.message.includes('Loading chunk') ||
    e.message.includes('ChunkLoadError') ||
    e.message.includes('Unexpected token \'<\'')
  );
  if (isChunkError) {
    const lastReload = sessionStorage.getItem('chunk_error_reload');
    const now = Date.now();
    if (!lastReload || now - parseInt(lastReload) > 10000) {
      sessionStorage.setItem('chunk_error_reload', now.toString());
      console.warn('Chunk load error detected. Reloading page to fetch latest version...');
      window.location.reload();
    }
  }
}, true);

window.addEventListener('unhandledrejection', (e) => {
  if (e.reason && (e.reason.name === 'ChunkLoadError' || (e.reason.message && e.reason.message.includes('Loading chunk')))) {
    const lastReload = sessionStorage.getItem('chunk_error_reload');
    const now = Date.now();
    if (!lastReload || now - parseInt(lastReload) > 10000) {
      sessionStorage.setItem('chunk_error_reload', now.toString());
      console.warn('Unhandled chunk load rejection detected. Reloading page...');
      window.location.reload();
    }
  }
});

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<React.StrictMode><App /></React.StrictMode>);

// Register Service Worker for Progressive Web App (PWA) offline capability
if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js')
      .then((registration) => {
        console.log('PWA ServiceWorker registered successfully with scope: ', registration.scope);
        
        // Listen for new service worker updates
        registration.onupdatefound = () => {
          const installingWorker = registration.installing;
          if (installingWorker) {
            installingWorker.onstatechange = () => {
              if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                console.log('New update available. Force reloading page...');
                window.location.reload();
              }
            };
          }
        };
      })
      .catch((err) => {
        console.error('PWA ServiceWorker registration failed: ', err);
      });
  });
} else if ('serviceWorker' in navigator && window.location.hostname === 'localhost') {
  // Register in local development as well so developer can test/install easily
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js')
      .then((registration) => {
        console.log('PWA ServiceWorker (Local Development) registered successfully with scope: ', registration.scope);
        
        registration.onupdatefound = () => {
          const installingWorker = registration.installing;
          if (installingWorker) {
            installingWorker.onstatechange = () => {
              if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                console.log('New update (Local) available. Force reloading page...');
                window.location.reload();
              }
            };
          }
        };
      })
      .catch((err) => {
        console.error('PWA ServiceWorker (Local Development) registration failed: ', err);
      });
  });
}

