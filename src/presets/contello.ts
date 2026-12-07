import { entwicoPlugin } from '../plugin.js';
import type { FlatConfigArray } from '../types.js';

/**
 * Rules for projects that render Contello content.
 *
 * Type-aware: `.ts` / `.tsx` get their type service from `base`, `.astro` from the
 * `astro` preset. A file without one is skipped by the rules themselves.
 */
export function contello(): FlatConfigArray {
  return [
    {
      files: ['**/*.{ts,tsx,astro}'],
      // astro `<script>` blocks are virtual files without a type service
      ignores: ['**/*.astro/**'],
      plugins: { '@entwico': entwicoPlugin },
      rules: {
        '@entwico/contello-rich-text-empty': 'error',
      },
    },
  ];
}
