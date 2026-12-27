import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { applyInitialTheme } from './app/theme.ts';
import './index.css';

applyInitialTheme();
const root = document.getElementById('root');
if (!root) throw new Error('The page is missing its root element.');
createRoot(root).render(<StrictMode><App /></StrictMode>);
