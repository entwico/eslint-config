import { astroNoClassList } from './rules/astro-no-class-list.js';
import { astroPreferEarlyReturn } from './rules/astro-prefer-early-return.js';
import { contelloRichTextEmpty } from './rules/contello-rich-text-empty.js';
import { noBidiCharacters } from './rules/no-bidi-characters.js';
import { noClassInterpolation } from './rules/no-class-interpolation.js';
import { noInlineStyle } from './rules/no-inline-style.js';
import { noReexport } from './rules/no-reexport.js';
import { noStyleTag } from './rules/no-style-tag.js';
import { noUnsafeRegex } from './rules/no-unsafe-regex.js';
import { spaceBeforeComment } from './rules/space-before-comment.js';
import { tailwindApplyOnce } from './rules/tailwind-apply-once.js';
import { tailwindPreferApply } from './rules/tailwind-prefer-apply.js';
import { tailwindPreferReference } from './rules/tailwind-prefer-reference.js';

/**
 * The `@entwico` plugin holding this package's local rules.
 *
 * Shared as a single object: flat config rejects the same plugin name being
 * defined twice with different objects, and it is registered by several presets.
 */
export const entwicoPlugin = {
  rules: {
    'space-before-comment': spaceBeforeComment,
    'no-bidi-characters': noBidiCharacters,
    'astro-no-class-list': astroNoClassList,
    'astro-prefer-early-return': astroPreferEarlyReturn,
    'contello-rich-text-empty': contelloRichTextEmpty,
    'no-class-interpolation': noClassInterpolation,
    'no-inline-style': noInlineStyle,
    'no-reexport': noReexport,
    'no-style-tag': noStyleTag,
    'no-unsafe-regex': noUnsafeRegex,
    'tailwind-prefer-apply': tailwindPreferApply,
    'tailwind-prefer-reference': tailwindPreferReference,
    'tailwind-apply-once': tailwindApplyOnce,
  },
};
