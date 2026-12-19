// @ts-check

import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import { hanabiConfigBase } from "../../eslint.config.mjs";

/** The rules that the client packages share. Each package adds its own rules after them. */
export const hanabiConfigClient = defineConfig(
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
       * https://typescript-eslint.io/rules/no-non-null-assertion/
       *
       * We use many variables that are only null during initialization; adding explicit type guards
       * would be superfluous.
       */
      "@typescript-eslint/no-non-null-assertion": "off",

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

      // Keep HTML serialization compatible with browsers without Element.getHTML.
      "unicorn/prefer-dom-node-html-methods": "off",

      // The HTML "title" attribute shows the browser's plain tooltip, which does not match the
      // site's tooltips.
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='title']",
          message:
            'Use the site\'s tooltip ("tooltipRef" from "packages/client-core/src/tooltipRef.ts") instead of the "title" attribute.',
        },
      ],
    },
  },

  { ignores: ["**/test_data/*.js"] },
);

export default defineConfig(...hanabiConfigClient, {
  rules: {
    /**
     * Documentation:
     * https://typescript-eslint.io/rules/no-deprecated/
     *
     * Copying to the clipboard uses the deprecated `execCommand`, and the translators call DOM
     * methods with deprecated overloads.
     */
    "@typescript-eslint/no-deprecated": "off",
  },
});
