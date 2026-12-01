import { defineConfig } from 'vitest/config';

// Client tests cover what does not need a browser: the request helper, the image key, the rules-UI registry, and the panels rendered to markup
// (react-dom/server: what is shown to whom, which buttons are greyed out). Clicks are driven through a real server by the e2e session.
export default defineConfig({ test: { environment: 'node', include: ['test/**/*.test.{ts,tsx}'] } });
