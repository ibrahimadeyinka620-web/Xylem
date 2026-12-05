/**
 * File: src/main.tsx
 * (1) What it does: Mounts the root React App component into the #root DOM element and loads global styles.
 * (2) What changes in the app if you edit it: Changes the React root mounting behavior or global CSS entry point.
 */

import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);
