import type { Rule } from 'eslint';
import type ts from 'typescript';

type AnyNode = { type: string; range: [number, number]; parent?: AnyNode } & Record<string, any>;

type ParserServices = {
  program?: ts.Program | null | undefined;
  esTreeNodeToTSNodeMap?: { get(node: unknown): ts.Node | undefined } | undefined;
};

type Check = {
  /** The whole emptiness expression, e.g. `!!doc.content?.length` or `(doc.content?.length ?? 0) > 0`. */
  node: AnyNode;
  /** True when the expression is truthy for an empty document. */
  empty: boolean;
};

const MODULE = '@contello/rich-text';
const HELPER = 'isRichTextDocumentEmpty';

// comparisons of a length against 0, mapped to whether they hold for an empty document
const ZERO_COMPARISONS = new Map([
  ['>', false],
  ['!==', false],
  ['!=', false],
  ['===', true],
  ['==', true],
]);

const TEST_PARENTS = new Set(['ConditionalExpression', 'IfStatement', 'WhileStatement']);

function isZero(node: AnyNode): boolean {
  return node.type === 'Literal' && node.value === 0;
}

/** A rich text document is the one node whose `type` is the literal `'doc'`; every child node has another literal. */
function isDocument(checker: ts.TypeChecker, type: ts.Type): boolean {
  const nonNullable = checker.getNonNullableType(type);
  const parts = nonNullable.isUnion() ? nonNullable.types : [nonNullable];

  return parts.every((part) => {
    const symbol = checker.getPropertyOfType(checker.getApparentType(part), 'type');

    if (!symbol) {
      return false;
    }

    const propertyType = checker.getTypeOfSymbol(symbol);

    return propertyType.isStringLiteral() && propertyType.value === 'doc';
  });
}

/** Widens a `.length` read to the boolean expression around it, when that expression has one unambiguous meaning. */
function findCheck(lengthAccess: AnyNode): Check | undefined {
  let node = lengthAccess.parent?.type === 'ChainExpression' ? lengthAccess.parent : lengthAccess;
  let empty = false;
  let explicit = false;

  if (node.parent?.type === 'LogicalExpression' && node.parent.operator === '??' && node.parent.left === node && isZero(node.parent.right as AnyNode)) {
    node = node.parent;
  }

  if (node.parent?.type === 'BinaryExpression' && node.parent.left === node && isZero(node.parent.right as AnyNode)) {
    const comparison = ZERO_COMPARISONS.get(node.parent.operator as string);

    if (comparison === undefined) {
      return undefined;
    }

    empty = comparison;
    explicit = true;
    node = node.parent;
  }

  while (node.parent?.type === 'UnaryExpression' && node.parent.operator === '!') {
    empty = !empty;
    explicit = true;
    node = node.parent;
  }

  if (explicit) {
    return { node, empty };
  }

  const { parent } = node;
  const isTest = parent !== undefined && TEST_PARENTS.has(parent.type) && parent.test === node;
  const isGuard = parent?.type === 'LogicalExpression' && parent.operator === '&&' && parent.left === node;

  // a bare length anywhere else is used as a number, and a boolean would change the value
  return isTest || isGuard ? { node, empty } : undefined;
}

/**
 * The fix that brings the helper into scope: `undefined` when it already is,
 * `null` when there is no safe place to put the import.
 */
function fixImport(fixer: Rule.RuleFixer, program: AnyNode, isAstro: boolean): Rule.Fix | null | undefined {
  const allImports = (program.body as AnyNode[]).filter((node) => node.type === 'ImportDeclaration');
  const moduleImports = allImports.filter((node) => node.source.value === MODULE);

  const isNamedValue = (specifier: AnyNode): boolean => specifier.type === 'ImportSpecifier' && specifier.importKind !== 'type';

  const valueImport = moduleImports.find(
    (node) => node.importKind !== 'type' && (node.specifiers as AnyNode[]).some((specifier) => isNamedValue(specifier)),
  );

  if (valueImport) {
    const specifiers = (valueImport.specifiers as AnyNode[]).filter((specifier) => specifier.type === 'ImportSpecifier');

    if (specifiers.some((specifier) => isNamedValue(specifier) && specifier.imported.name === HELPER)) {
      return undefined;
    }

    // keeps the member order `sort-imports` enforces
    const next = specifiers.find((specifier) => (specifier.local.name as string) > HELPER);

    return next
      ? fixer.insertTextBeforeRange(next.range, `${HELPER}, `)
      : fixer.insertTextAfterRange(specifiers.at(-1)!.range, `, ${HELPER}`);
  }

  const statement = `import { ${HELPER} } from '${MODULE}';`;
  const anchor = moduleImports.at(-1) ?? allImports.at(-1);

  if (anchor) {
    return fixer.insertTextAfterRange(anchor.range, `\n${statement}`);
  }

  // an astro file without imports may have no frontmatter to put one in
  return isAstro ? null : fixer.insertTextBeforeRange([0, 0], `${statement}\n\n`);
}

/**
 * Reports `.length` read on the `content` of a Contello rich text document.
 *
 * A rich text field emptied in the CMS editor is not `{ content: [] }` but
 * `{ type: 'doc', content: [{ type: 'paragraph', attrs: {} }] }`, so a length
 * check takes it for text and the page renders the heading and wrapper of a
 * section with nothing in it. `isRichTextDocumentEmpty` knows that shape.
 *
 * Type-aware on purpose: `content` of a rich text node (a renderer walking the
 * tree) and unrelated `content` arrays are fine and stay unreported.
 */
export const contelloRichTextEmpty: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: 'require isRichTextDocumentEmpty for emptiness checks on a contello rich text document' },
    hasSuggestions: true,
    schema: [],
    messages: {
      useHelper: `an emptied rich text field still holds an empty paragraph, so its \`content.length\` is not 0: use \`${HELPER}\` from ${MODULE}`,
      replace: 'replace with `{{replacement}}`',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const services = sourceCode.parserServices as ParserServices | undefined;

    // without a type service (a file outside every tsconfig) there is nothing to decide on
    if (!services?.program || !services.esTreeNodeToTSNodeMap) {
      return {};
    }

    const checker = services.program.getTypeChecker();
    const nodeMap = services.esTreeNodeToTSNodeMap;

    return {
      MemberExpression(estreeNode) {
        const node = estreeNode as unknown as AnyNode;

        if (node.computed || node.property.name !== 'length') {
          return;
        }

        let contentAccess = node.object as AnyNode;

        while (contentAccess.type === 'TSNonNullExpression' || contentAccess.type === 'ChainExpression') {
          contentAccess = contentAccess.expression as AnyNode;
        }

        if (contentAccess.type !== 'MemberExpression' || contentAccess.computed || contentAccess.property.name !== 'content') {
          return;
        }

        const document = contentAccess.object as AnyNode;
        const tsNode = nodeMap.get(document);

        if (!tsNode) {
          return;
        }

        const type = checker.getTypeAtLocation(tsNode);

        if (!isDocument(checker, type)) {
          return;
        }

        const documentText = sourceCode.getText(document as never);
        const check = findCheck(node);

        // the helper takes a document, so a nullable one has no drop-in replacement
        const isNullable =
          contentAccess.optional === true || documentText.includes('?.') || checker.getNonNullableType(type) !== type;

        const suggest: Rule.SuggestionReportDescriptor[] = [];

        if (check && !isNullable) {
          const replacement = `${check.empty ? '' : '!'}${HELPER}(${documentText})`;

          suggest.push({
            messageId: 'replace',
            data: { replacement },
            fix(fixer) {
              const importFix = fixImport(fixer, sourceCode.ast as unknown as AnyNode, context.filename.endsWith('.astro'));

              if (importFix === null) {
                return null;
              }

              const replaceFix = fixer.replaceTextRange(check.node.range, replacement);

              return importFix ? [importFix, replaceFix] : [replaceFix];
            },
          });
        }

        context.report({ node: estreeNode, messageId: 'useHelper', suggest });
      },
    };
  },
};
