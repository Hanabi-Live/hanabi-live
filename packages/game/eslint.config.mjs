// @ts-check

import { defineConfig } from "eslint/config";
import {
  hanabiConfigBase,
  restrictedImportPatterns,
} from "../../eslint.config.mjs";

export default defineConfig(
  ...hanabiConfigBase,

  {
    rules: {
      /**
       * Documentation:
       * https://typescript-eslint.io/rules/no-restricted-imports/
       *
       * The rule replaces the patterns of the base config, so we repeat them and then add the
       * clauses for this package.
       */
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            ...restrictedImportPatterns,

            {
              group: ["@hanabi-live/game"],
              message:
                "You cannot import from this package. Use a relative import.",
            },

            {
              group: ["@hanabi-live/data"],
              message:
                "You cannot import from data --> game. Try refactoring it to this package instead.",
            },
          ],
        },
      ],
    },
  },

  {
    files: ["*.test.ts"],
    rules: {
      "import-x/no-relative-packages": "off",
      "n/no-unpublished-import": "off",
    },
  },

  { ignores: ["docs/assets/*.js"] },
);
