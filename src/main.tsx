import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {initDynamicBlockGradients} from './lib/dynamicGradient.ts';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const scheduleSwRegistration = () => {
    const startSw = () => {
      registerSW({
        immediate: false,
      });
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(startSw, { timeout: 2500 });
    } else {
      window.setTimeout(startSw, 1200);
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
