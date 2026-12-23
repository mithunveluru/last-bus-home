import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'public', 'test-results'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      'no-undef': 'off',
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'Feed text is untrusted. Use textContent.' },
        { property: 'outerHTML', message: 'Feed text is untrusted. Use textContent.' },
        { property: 'insertAdjacentHTML', message: 'Feed text is untrusted. Use textContent.' },
        { property: 'setHTML', message: 'Feed text is untrusted. Use setText.' },
      ],
    },
  },
  {
    files: ['src/engine/**'],
    rules: { 'no-restricted-globals': ['error', 'document', 'window', 'fetch', 'self', 'location'] },
  },
);
