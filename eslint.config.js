// ESLint (flat config): the typescript-eslint recommended rules, the React hooks rules for the client, the node globals for the
// server. Rules that fire on style rather than on mistakes are off, so the output is things worth reading.
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores(['**/dist/**', '**/node_modules/**', 'data/**', '**/data/**', 'backups/**', 'client/public/**']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['client/**/*.{ts,tsx}', 'modules/**/ui/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: globals.browser },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
  },
  {
    files: ['server/**/*.{ts,mjs}', 'shared/**/*.ts', 'scripts/**/*.mjs', 'modules/**/*.ts', '*.js'],
    ignores: ['modules/**/ui/**'],
    languageOptions: { globals: globals.node },
  },
  {
    rules: {
      // an unused variable is a mistake; a leading underscore says "on purpose"
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      // the wire messages and the sanitizers take unknown input on purpose
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-control-regex': 'off', // the file-name and header checks use control characters on purpose
    },
  },
]);
