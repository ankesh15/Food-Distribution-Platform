import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import 'leaflet/dist/leaflet.css';
import App from './App';

try {
  if (localStorage.getItem('foodshare-density') === 'compact') document.documentElement.dataset.density = 'compact';
} catch { /* Display preferences are optional when browser storage is unavailable. */ }

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {
      // Network operations remain available when optional offline support cannot register.
    });
  });
}
