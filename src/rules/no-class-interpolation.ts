import type { Rule } from 'eslint';

type AnyNode = { type: string } & Record<string, any>;

const CLASS_ATTRIBUTE = /^(?:class|className|[A-Za-z]+ClassName)$/;

function isClassAttribute(attribute: AnyNode): boolean {
  const name = attribute.name as AnyNode | undefined;

  return name?.type === 'JSXIdentifier' && CLASS_ATTRIBUTE.test(name.name as string);
}

function isInterpolation(expression: AnyNode | undefined): boolean {
  if (expression?.type === 'TemplateLiteral') {
    return (expression.expressions as unknown[]).length > 0;
  }

  return expression?.type === 'BinaryExpression' && expression.operator === '+';
}

/**
 * Forbid building a class attribute by string interpolation or concatenation
 * in favour of `cn()`.
 *
 * An interpolated value prints `undefined` / `false` into the attribute unless
 * every branch is guarded with `?? ''`, never resolves conflicting utilities,
 * and leaves stray whitespace behind. `cn()` handles all three and is the one
 * class-merging idiom shared by JSX and Astro markup.
 *
 * No autofix: the rewrite needs a `cn` import and a decision on how to split
 * the static parts into arguments.
 */
export const noClassInterpolation: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'disallow interpolated or concatenated class attributes in favour of `cn()`' },
    schema: [],
    messages: {
      interpolation: 'no string interpolation in `{{name}}` — use `cn()` instead',
    },
  },
  create(context) {
    const checkAttribute = (node: AnyNode): void => {
      if (!isClassAttribute(node)) {
        return;
      }

      const value = node.value as AnyNode | null | undefined;
      const expression = value?.type === 'JSXExpressionContainer' ? value.expression as AnyNode : undefined;

      if (isInterpolation(expression)) {
        context.report({
          node: expression as never,
          messageId: 'interpolation',
          data: { name: node.name.name as string },
        });
      }
    };

    return {
      JSXAttribute: checkAttribute,
      // astro's backtick shorthand class=`a ${x}` is its own node type
      AstroTemplateLiteralAttribute: checkAttribute,
    };
  },
};
