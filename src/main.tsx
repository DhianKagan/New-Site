import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {initDynamicBlockGradients} from './lib/dynamicGradient.ts';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const scheduleSwRegistration = () => {
    const startSw = () => {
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
      window.requestIdleCallback(startSw, { timeout: 3000 });
    } else {
      window.setTimeout(startSw, 2500);
    }
  };

  if (document.readyState === 'complete') {
    scheduleSwRegistration();
  } else {
    window.addEventListener('load', scheduleSwRegistration, { once: true });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
initDynamicBlockGradients();
