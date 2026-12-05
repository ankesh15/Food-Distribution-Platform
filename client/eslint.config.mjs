import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';
import a11y from 'eslint-plugin-jsx-a11y';
import testing from 'eslint-plugin-testing-library';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const source = ['src/**/*.{js,jsx,ts,tsx}'];
export default defineConfig([
  { files: [...source, 'vite.config.mts'], extends: [js.configs.recommended] },
  {
    files: source,
    extends: [react.configs.flat.recommended, react.configs.flat['jsx-runtime'], a11y.flatConfigs.recommended],
    languageOptions: { globals: globals.browser },
    settings: { react: { version: 'detect' } },
    plugins: { 'react-hooks': hooks },
    rules: {
      'react/prop-types': 'off',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'no-unused-vars': ['error', { args: 'none', ignoreRestSiblings: true }]
    }
  },
  {
    files: ['src/**/*.{ts,tsx}', 'vite.config.mts'],
    extends: [tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { args: 'none', ignoreRestSiblings: true }]
    }
  },
  {
    files: ['src/**/*.test.{js,jsx,ts,tsx}'],
    extends: [testing.configs['flat/react']],
    languageOptions: { globals: globals.vitest }
  }
]);
