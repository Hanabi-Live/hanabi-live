import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import { hanabiConfigBase } from "../../eslint.config.mjs";

export default defineConfig(
  ...hanabiConfigBase,

  // Only the rules of hooks. The other rules of the plugin check code for the React Compiler, which
  // the client does not use.
  {
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },

  {
    rules: {
      /**
       * Documentation:
       * https://eslint.org/docs/rules/no-param-reassign
       *
       * We allow reassigning properties of parameters, but not the parameters themselves.
       */
      "no-param-reassign": ["error", { props: false }],

      /**
       * Documentation:
       * https://eslint.org/docs/rules/no-underscore-dangle
       *
       * KineticJS has functions that are prefixed with an underscore.
       */
      "no-underscore-dangle": "off",

      /**
       * Documentation:
       * https://typescript-eslint.io/rules/no-deprecated/
       *
       * The hotkeys compare the deprecated `which` key codes, and copying to the clipboard uses the
       * deprecated `execCommand`.
       */
      "@typescript-eslint/no-deprecated": "off",

      /**
       * Documentation:
       * https://typescript-eslint.io/rules/no-non-null-assertion/
       *
       * We use many variables that are only null during initialization; adding explicit type guards
       * would be superfluous.
       */
      "@typescript-eslint/no-non-null-assertion": "off",

      /**
       * Documentation:
       * https://complete-ts.github.io/eslint-plugin-complete/rules/require-variadic-function-argument/
       *
       * The client calls many variadic functions with no arguments on purpose, such as
       * `element.replaceChildren()` to clear an element, and Redux selectors from `createSelector`.
       */
      "complete/require-variadic-function-argument": "off",

      /**
       * Documentation:
       * https://github.com/un-ts/eslint-plugin-import-x/blob/master/docs/rules/no-cycle.md
       *
       * The client uses cyclical dependencies because various objects are attached to the global
       * variables object, but methods of these objects also reference/change global variables.
       */
      "import-x/no-cycle": "off",

      /**
       * Documentation:
       * https://github.com/sindresorhus/eslint-plugin-unicorn/blob/main/docs/rules/no-null.md
       *
       * The client uses undefined for missing values. The remaining uses of null are for browser,
       * React, and Konva APIs that require it.
       */
      "unicorn/no-null": "off",

      // Konva's children are canvas nodes, not DOM elements.
      "unicorn/better-dom-traversing": "off",

      // Keep HTML serialization compatible with browsers without Element.getHTML.
      "unicorn/prefer-dom-node-html-methods": "off",

      // The HTML "title" attribute shows the browser's plain tooltip, which does not match the
      // site's tooltips.
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='title']",
          message:
            'Use the site\'s tooltip ("tooltipRef" from "src/tooltipRef.ts") instead of the "title" attribute.',
        },
      ],
    },
  },

  // The standalone pages are bundled as classic scripts, which cannot use top-level await.
  {
    files: ["src/standalone/**"],
    rules: {
      "unicorn/prefer-top-level-await": "off",
    },
  },

  { ignores: ["**/test_data/*.js"] },
);
