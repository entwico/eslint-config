import * as astroParser from '@entwico/astro-eslint-parser';
import { describe, expect, it } from 'vitest';

import { entwicoPlugin } from '../src/plugin.js';
import type { FlatConfigArray } from '../src/types.js';
import { lint, ruleIds } from './helpers/lint.js';

const RULE = '@entwico/no-class-interpolation';

const config: FlatConfigArray = [
  {
    files: ['**/*.astro'],
    languageOptions: { parser: astroParser as never },
  },
  {
    files: ['**/*.tsx'],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  {
    plugins: { '@entwico': entwicoPlugin },
    rules: { [RULE]: 'error' },
  },
];

/** Surfaces parse errors instead of letting them look like "no violations". */
function rules(code: string, filename: string): string[] {
  const messages = lint(code, config, filename);
  const fatal = messages.find((message) => message.fatal);

  if (fatal) {
    throw new Error(`parse error: ${fatal.message}`);
  }

  return ruleIds(messages);
}

const astroRules = (code: string): string[] => rules(code, 'file.astro');
const jsxRules = (code: string): string[] => rules(code, 'file.tsx');

describe('@entwico/no-class-interpolation', () => {
  it('reports an interpolated class in astro', () => {
    const code = '<span class={`flex h-16 ${partner.tile ?? "bg-white/90"}`}>a</span>\n';
    expect(astroRules(code)).toEqual([RULE]);
  });

  it('reports the astro backtick shorthand', () => {
    const code = '<span class=`flex ${extra}`>a</span>\n';
    expect(astroRules(code)).toEqual([RULE]);
  });

  it('reports an interpolated className in jsx', () => {
    const code = 'const a = <div className={`p-4 ${active ? "bg-red" : ""}`} />;\n';
    expect(jsxRules(code)).toEqual([RULE]);
  });

  it('reports string concatenation', () => {
    const code = 'const a = <div className={"p-4 " + extra} />;\n';
    expect(jsxRules(code)).toEqual([RULE]);
  });

  it('reports a *ClassName prop', () => {
    const code = 'const a = <Card wrapperClassName={`p-4 ${extra}`} />;\n';
    expect(jsxRules(code)).toEqual([RULE]);
  });

  it('leaves cn() alone', () => {
    const code = '<span class={cn("flex h-16", partner.tile ?? "bg-white/90")}>a</span>\n';
    expect(astroRules(code)).toEqual([]);
  });

  it('leaves a template literal without expressions alone', () => {
    const code = 'const a = <div className={`p-4 flex`} />;\n';
    expect(jsxRules(code)).toEqual([]);
  });

  it('leaves static strings and plain references alone', () => {
    const code = 'const a = <><div className="p-4" /><div className={className} /></>;\n';
    expect(jsxRules(code)).toEqual([]);
  });

  it('leaves interpolation in other attributes alone', () => {
    const code = 'const a = <a href={`/p/${slug}`} title={"a" + b}>x</a>;\n';
    expect(jsxRules(code)).toEqual([]);
  });
});
