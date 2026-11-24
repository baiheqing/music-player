import { createRoot } from 'react-dom/client';
import { App } from '@/app';
import { mixer } from '@/audio/mixer';
import { useUi } from '@/stores/ui';
import './styles/app.css';

// Apply the persisted theme before first paint to avoid a flash.
document.documentElement.dataset.theme = useUi.getState().theme;

// Read-only probe: the smoke test asserts the audio graph is attached and the
// context is running, which is exactly what "no sound at all" looks like.
window.resonanceDiagnostics = {
  mixer: () => ({ ready: mixer.ready, state: mixer.state, level: mixer.level() }),
};

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root mount point');

createRoot(container).render(<App />);
