import { defineConfig } from 'vitest/config';

// Client tests cover the logic that does not need a browser (the request helper, the image key, the rules-UI registry).
export default defineConfig({ test: { environment: 'node', include: ['test/**/*.test.ts'] } });
