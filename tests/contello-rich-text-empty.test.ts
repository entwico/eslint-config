import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { ESLint, type Linter } from 'eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { defineConfig } from '../src/define-config.js';

const RULE = '@entwico/contello-rich-text-empty';

const demoDir = path.resolve(import.meta.dirname, '../demo/astro');
const fixtureDir = path.join(demoDir, 'src', 'lint-fixture-contello');

// mirrors the shapes of @contello/rich-text, which the demo does not depend on
const typesTs = `export type Maybe<T> = T | null | undefined;

export type RichTextText = { type: 'text'; text: string };

export type RichTextParagraph = { type: 'paragraph'; attrs?: Maybe<object>; content?: Maybe<RichTextNode[]> };

export type RichTextNode = RichTextParagraph | RichTextText;

export type RichTextDocument = { type: 'doc'; content?: Maybe<RichTextNode[]> };

export type DeepReadonly<T> = T extends (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

export type Seminar = { leaders: { text: RichTextDocument }; intro?: RichTextDocument };

export type Article = { content: string[] };
`;

const header = `import type { Article, DeepReadonly, RichTextDocument, RichTextNode, RichTextParagraph, Seminar } from './types';

declare const text: RichTextDocument;
declare const frozen: DeepReadonly<RichTextDocument>;
declare const seminar: Seminar;
declare const config: { termsText: RichTextDocument };
declare const node: RichTextNode;
declare const paragraph: RichTextParagraph;
declare const article: Article;
`;

// one statement per line, so a reported line identifies its shape
const reported = [
  'export const a = !!text.content?.length;',
  'export const b = !text.content?.length;',
  'export const c = (text.content?.length ?? 0) > 0;',
  'export const d = config.termsText.content?.length ? \'a\' : \'b\';',
  'export const e = seminar.leaders.text.content?.length;',
  'export const f = !!frozen.content?.length;',
  'export const g = seminar.intro?.content?.length;',
  'export const h = text.content!.length === 0;',
];

const allowed = [
  'export const m = \'content\' in node && node.content?.length ? \'children\' : \'leaf\';',
  'export const n = !!paragraph.content?.length;',
  'export const o = article.content.length > 0;',
  'const content: RichTextNode[] = [];',
  'export const p: RichTextDocument = { type: \'doc\', content: content.length > 0 ? [{ type: \'paragraph\', content }] : [] };',
];

const scriptBody = `${header}\n${reported.join('\n')}\n${allowed.join('\n')}\n`;
const headerLines = header.split('\n').length;
const reportedLines = reported.map((_, index) => headerLines + 1 + index);

const viewTsx = `${scriptBody}
export const View = () => (
  <div>
    {text.content?.length ? <p>text</p> : null}
    {paragraph.content?.length ? <p>paragraph</p> : null}
  </div>
);
`;

const pageAstro = `---
${scriptBody}---

<div>
  {!!text.content?.length && <p>text</p>}
  {seminar.leaders.text.content?.length ? <p>leaders</p> : null}
  {paragraph.content?.length ? <p>paragraph</p> : null}
</div>
`;

function applySuggestion(source: string, message: Linter.LintMessage): string {
  const fix = message.suggestions?.[0]?.fix;

  if (!fix) {
    throw new Error(`no suggestion on line ${message.line}`);
  }

  return source.slice(0, fix.range[0]) + fix.text + source.slice(fix.range[1]);
}

describe('contello-rich-text-empty', () => {
  let eslint: ESLint;

  const lintFixture = async (name: string): Promise<Linter.LintMessage[]> => {
    const [result] = await eslint.lintFiles([path.join(fixtureDir, name)]);
    const messages = result?.messages ?? [];

    expect(messages.filter((message) => message.fatal)).toEqual([]);

    return messages.filter((message) => message.ruleId === RULE);
  };

  const lintText = async (code: string, name: string): Promise<Linter.LintMessage[]> => {
    const [result] = await eslint.lintText(code, { filePath: path.join(fixtureDir, name) });

    return (result?.messages ?? []).filter((message) => message.ruleId === RULE);
  };

  beforeAll(async () => {
    await mkdir(fixtureDir, { recursive: true });
    await writeFile(path.join(fixtureDir, 'types.ts'), typesTs);
    await writeFile(path.join(fixtureDir, 'script.ts'), scriptBody);
    await writeFile(path.join(fixtureDir, 'View.tsx'), viewTsx);
    await writeFile(path.join(fixtureDir, 'page.astro'), pageAstro);
    await writeFile(path.join(fixtureDir, 'suggest.ts'), '');
    await writeFile(path.join(fixtureDir, 'suggest.astro'), '');

    eslint = new ESLint({
      cwd: demoDir,
      overrideConfigFile: true,
      overrideConfig: (await defineConfig({ root: demoDir, astro: true, react: true, contello: true })) as never,
    });
  }, 60_000);

  afterAll(async () => {
    await rm(fixtureDir, { recursive: true, force: true });
  });

  it('reports every document check and no node or unrelated content in .ts', async () => {
    const messages = await lintFixture('script.ts');

    expect(messages.map((message) => message.line)).toEqual(reportedLines);
  }, 60_000);

  it('reports the same lines plus the jsx condition in .tsx', async () => {
    const messages = await lintFixture('View.tsx');
    const jsxLine = viewTsx.split('\n').findIndex((line) => line.includes('{text.content?.length')) + 1;

    expect(messages.map((message) => message.line)).toEqual([...reportedLines, jsxLine]);
  }, 60_000);

  it('reports frontmatter and template checks in .astro', async () => {
    const messages = await lintFixture('page.astro');
    const lines = pageAstro.split('\n');
    const templateLines = [
      lines.findIndex((line) => line.includes('{!!text.content')) + 1,
      lines.findIndex((line) => line.includes('{seminar.leaders.text.content')) + 1,
    ];

    // the frontmatter fence shifts the script by one line
    const frontmatterLines = reportedLines.map((line) => line + 1);

    expect(messages.map((message) => message.line)).toEqual([...frontmatterLines, ...templateLines]);
  }, 60_000);

  it('is off unless `contello` is enabled', async () => {
    const config = await defineConfig({ root: demoDir, astro: true, react: true });

    expect(config.some((block) => block.rules !== undefined && Object.hasOwn(block.rules, RULE))).toBe(false);
  });

  describe('suggestion', () => {
    const declare = 'import type { RichTextDocument } from \'./types\';\n\ndeclare const text: RichTextDocument;\n';
    const helperImport = 'import { isRichTextDocumentEmpty } from \'@contello/rich-text\';';

    it.each([
      ['!!text.content?.length', '!isRichTextDocumentEmpty(text)'],
      ['!text.content?.length', 'isRichTextDocumentEmpty(text)'],
      ['(text.content?.length ?? 0) > 0', '!isRichTextDocumentEmpty(text)'],
      ['text.content?.length === 0', 'isRichTextDocumentEmpty(text)'],
      ['text.content?.length ? \'a\' : \'b\'', '!isRichTextDocumentEmpty(text) ? \'a\' : \'b\''],
    ])('rewrites `%s` and adds the import', async (before, after) => {
      const code = `${declare}export const result = ${before};\n`;
      const [message] = await lintText(code, 'suggest.ts');

      expect(applySuggestion(code, message!)).toBe(
        `import type { RichTextDocument } from './types';\n${helperImport}\n\ndeclare const text: RichTextDocument;\nexport const result = ${after};\n`,
      );
    }, 60_000);

    it('adds the helper to an existing value import in member order', async () => {
      const imports = 'import { parseRichTextDocument } from \'@contello/rich-text\';\n';
      const code = `${imports}${declare}export const result = !text.content?.length;\n`;
      const [message] = await lintText(code, 'suggest.ts');

      expect(applySuggestion(code, message!)).toContain(
        'import { isRichTextDocumentEmpty, parseRichTextDocument } from \'@contello/rich-text\';',
      );
    }, 60_000);

    it('leaves an existing helper import alone', async () => {
      const code = `${helperImport}\n${declare}export const result = !text.content?.length;\n`;
      const [message] = await lintText(code, 'suggest.ts');

      expect(applySuggestion(code, message!)).toBe(
        `${helperImport}\n${declare}export const result = isRichTextDocumentEmpty(text);\n`,
      );
    }, 60_000);

    it('adds the import to the astro frontmatter', async () => {
      const code = `---\n${declare}---\n\n{!!text.content?.length && <p>text</p>}\n`;
      const [message] = await lintText(code, 'suggest.astro');

      expect(applySuggestion(code, message!)).toBe(
        `---\nimport type { RichTextDocument } from './types';\n${helperImport}\n\ndeclare const text: RichTextDocument;\n---\n\n{!isRichTextDocumentEmpty(text) && <p>text</p>}\n`,
      );
    }, 60_000);

    it.each([
      ['a length used as a number', 'export const result = text.content?.length;'],
      ['a nullable document', 'declare const maybe: RichTextDocument | undefined;\nexport const result = !maybe?.content?.length;'],
    ])('offers none for %s', async (_, statement) => {
      const [message] = await lintText(`${declare}${statement}\n`, 'suggest.ts');

      expect(message?.suggestions ?? []).toEqual([]);
    }, 60_000);
  });
});
