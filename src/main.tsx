import { createRoot } from 'react-dom/client';
import { App } from '@/app';
import { useUi } from '@/stores/ui';
import './styles/app.css';

// Apply the persisted theme before first paint to avoid a flash.
document.documentElement.dataset.theme = useUi.getState().theme;

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root mount point');

createRoot(container).render(<App />);
