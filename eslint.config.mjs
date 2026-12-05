import { createRequire } from 'node:module';
const requireClient = createRequire(new URL('./client/package.json', import.meta.url));
const js = requireClient('@eslint/js');
const globals = requireClient('globals');
export default [
  { ignores: ['node_modules/**','client/**','coverage/**','docs/**','server/uploads/**'] },
  { files: ['server/**/*.js','scripts/**/*.js','ops/**/*.js'], languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs', globals: { ...globals.node, ...globals.jest, fetch: 'readonly', AbortSignal: 'readonly' } }, rules: { ...js.configs.recommended.rules, 'no-unused-vars': ['error', {args:'none',caughtErrors:'none'}] } }
];
