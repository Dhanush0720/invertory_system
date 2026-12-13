import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import './theme.css';
import './glass.css';
import './utils/install'; // must listen before the browser offers "install"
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

// Keeps the app's screens on the phone so it opens without internet (public/service-worker.js).
// Not in development: there it would serve old code.
if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch((err) => console.error('Offline support could not start:', err));
  });
}
