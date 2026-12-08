import { JS_TS_FILES } from '../files.js';
import { entwicoPlugin } from '../plugin.js';
import type { FlatConfig, FlatConfigArray } from '../types.js';
import { loadA11y } from '../utils/a11y.js';

type PluginConfigs = { configs?: Record<string, { rules?: FlatConfig['rules'] }[]> };

// rule sets sourced from the plugin's own configs so new rules arrive on dep bumps
const mergeConfigRules = (configs: { rules?: FlatConfig['rules'] }[] | undefined): NonNullable<FlatConfig['rules']> =>
  Object.assign({}, ...(configs ?? []).map((config) => config.rules ?? {})) as NonNullable<FlatConfig['rules']>;

export type AstroI18nOptions = {
  /** Attribute names added to the i18n no-raw-strings ignore list. */
  ignoreAttributes?: string[] | undefined;
};

export type AstroOptions = {
  /** Enable @astroscope/i18n rules. Pass an object to extend ignored attributes. */
  i18n?: boolean | AstroI18nOptions | undefined;

  /** Enable @astroscope/wormhole rules. */
  wormhole?: boolean | undefined;

  /**
   * tsconfig path(s) for type-aware rules on `.astro`. Defaults to `projectService: true`
   * (via @entwico/astro-eslint-parser, which shares one tsserver project with .ts/.tsx).
   */
  tsconfigProject?: string | string[] | undefined;
};

/**
 * Astro + \@astroscope/eslint-plugin rules.
 *
 * Async so the Astro plugin graph (incl. the forked parser) is only loaded by projects that enable it.
 */
export async function astro(options: AstroOptions = {}): Promise<FlatConfigArray> {
  const { i18n = false, wormhole = false, tsconfigProject } = options;
  const i18nEnabled = i18n !== false;

  const [
    { default: astroscopePlugin, DEFAULT_IGNORE_ATTRIBUTES, i18nPlugin, wormholePlugin },
    astroEslintParser,
    { default: tsParser },
    { default: eslintPluginAstro },
    a11y,
  ] = await Promise.all([
    import('@astroscope/eslint-plugin'),
    import('@entwico/astro-eslint-parser'),
    import('@typescript-eslint/parser'),
    import('eslint-plugin-astro'),
    loadA11y(),
  ]);

  const astroscopeRecommendedRules = mergeConfigRules((astroscopePlugin as PluginConfigs).configs?.recommended);
  const i18nRecommendedRules = mergeConfigRules((astroscopePlugin as PluginConfigs).configs?.i18n);
  const wormholeRecommendedRules = mergeConfigRules((astroscopePlugin as PluginConfigs).configs?.wormhole);
  const i18nIgnoreAttributes = typeof i18n === 'object' ? (i18n.ignoreAttributes ?? []) : [];
  const astroParserOptions =
    tsconfigProject === undefined ? { projectService: true } : { project: tsconfigProject };

  // every plugin config re-ships the `astro/base` block with the stock parser; flat-config
  // "later wins", so each spread must be mapped or a later duplicate silently restores it
  const withForkedAstroParser = (pluginConfigs: FlatConfigArray): FlatConfigArray =>
    pluginConfigs.map((config) => {
      const languageOptions = config.languageOptions ?? {};
      const parser =
        typeof languageOptions === 'object' && 'parser' in languageOptions
          ? (languageOptions.parser as { meta?: { name?: string } } | undefined)
          : undefined;

      // only the astro-parser block gets `project`; the virtual-script block (`astro/base/typescript`)
      // deliberately sets `project: null`, and on .ts/.tsx it clashes with base's `projectService`
      if (parser?.meta?.name !== 'astro-eslint-parser') {
        return config;
      }

      const parserOptions =
        'parserOptions' in languageOptions ? (languageOptions.parserOptions as Record<string, unknown>) : {};

      return {
        ...config,
        languageOptions: {
          ...languageOptions,
          // the fork adds `projectService` support on top of the original parser
          parser: astroEslintParser,
          parserOptions: {
            ...parserOptions,
            parser: tsParser,
            // without a project, .astro has no type info and type-aware rules silently no-op
            ...astroParserOptions,
          },
        },
      };
    });

  const configs: FlatConfigArray = [
    ...withForkedAstroParser(eslintPluginAstro.configs.recommended),

    // the plugin picks this processor only when the project itself can resolve a typescript parser;
    // without it `<script>` blocks are linted as javascript and generics read as comparisons
    {
      files: ['**/*.astro'],
      processor: 'astro/client-side-ts',
    },

    // wrapper around eslint-plugin-jsx-a11y-x
    {
      plugins: { 'jsx-a11y': a11y.plugin },
    },

    {
      files: ['**/*.astro'],
      rules: a11y.strictRules,
    },

    {
      files: JS_TS_FILES,
      plugins: { '@astroscope': astroscopePlugin as never },
      rules: astroscopeRecommendedRules,
    },

    {
      // in .astro, a bare top-level `return` in frontmatter is the `Astro.rewrite`/early-`Response`
      // idiom; `unicorn/prefer-module` misfires on it
      files: ['**/*.astro'],
      rules: {
        'unicorn/prefer-module': 'off',
      },
    },

    {
      // the rule itself skips routes under `pages/` (a bare frontmatter `return` throws there)
      files: ['**/*.astro'],
      plugins: { '@entwico': entwicoPlugin },
      rules: {
        '@entwico/astro-prefer-early-return': 'error',
      },
    },
  ];

  if (wormhole) {
    configs.push({
      files: JS_TS_FILES,
      plugins: { '@astroscope/wormhole': wormholePlugin as never },
      rules: wormholeRecommendedRules,
    });
  }

  if (i18nEnabled) {
    configs.push({
      files: JS_TS_FILES,
      plugins: { '@astroscope/i18n': i18nPlugin as never },
      rules: {
        ...i18nRecommendedRules,
        // recommended ships these as `warn`; a warning nobody fails on is a rule nobody obeys
        '@astroscope/i18n/t-static-meta': 'error',
        '@astroscope/i18n/t-requires-meta': 'error',
        '@astroscope/i18n/no-raw-strings-in-jsx': [
          'error',
          { ignoreAttributes: [...DEFAULT_IGNORE_ATTRIBUTES, ...i18nIgnoreAttributes] },
        ],
      },
    });
  }

  return configs;
}
