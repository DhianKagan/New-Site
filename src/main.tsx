import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {initDynamicBlockGradients} from './lib/dynamicGradient.ts';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const scheduleSwRegistration = () => {
    let started = false;
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    const cleanup = () => {
      for (const evt of events) {
        window.removeEventListener(evt, startSw);
      }
      window.clearTimeout(fallbackTimer);
    };
    const startSw = () => {
      if (started) return;
      started = true;
      cleanup();
      const load = () => {
        void import('virtual:pwa-register')
          .then(({registerSW}) => {
            registerSW({
              immediate: false,
            });
          })
          .catch(() => {
            // Ignore transient SW registration failures
          });
      };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(load, { timeout: 2500 });
      } else {
        window.setTimeout(load, 200);
      }
    };
    const fallbackTimer = window.setTimeout(startSw, 4500);
    for (const evt of events) {
      window.addEventListener(evt, startSw, { once: true, passive: true });
    }
  };

  if (document.readyState === 'complete') {
    scheduleSwRegistration();
  } else {
    window.addEventListener('load', scheduleSwRegistration, { once: true });
  }
}

createRoot(document.getElementById('root')!).render(<App />);

if (typeof window !== 'undefined') {
  const startGradients = () => {
    initDynamicBlockGradients();
  };
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(startGradients, { timeout: 2000 });
  } else {
    window.setTimeout(startGradients, 1200);
  }
}
