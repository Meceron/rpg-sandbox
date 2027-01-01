import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerModules } from '@rpg/shared';
import './rules/all'; // the user interfaces of the rule systems register themselves
import { App } from './App';
import { api } from './api';
import '@fontsource/metamorphous';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/500.css';
import '@fontsource/alegreya-sans/700.css';
import './styles.css';
import './dm.css';
import './editor.css';
import './systems/systems.css';
import './player.css';
import './home.css';
import './sheet.css';
import './theme-bronze.css';
import './theme-wow.css';
import './theme-warcraft.css';
import { applyTheme, getTheme } from './theme';

applyTheme(getTheme()); // before the first paint, so there is no flash of the other look

// The rule systems, worlds and lexicons come from the server's modules: register them before anything asks for a ruleset.
// (Without them a ruleset is empty: the table still opens, only the condition badges are missing.)
api
  .modules()
  .then(registerModules)
  .catch(() => undefined)
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
