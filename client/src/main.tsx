import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './theme-wow.css';
import './theme-warcraft.css';
import { applyTheme, getTheme } from './theme';

applyTheme(getTheme()); // before the first paint, so there is no flash of the other look

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
