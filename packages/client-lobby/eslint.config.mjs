// @ts-check

import { defineConfig } from "eslint/config";
import { hanabiConfigClient } from "../client-core/eslint.config.mjs";

export default defineConfig(...hanabiConfigClient, {
  rules: {
    /**
     * Documentation:
     * https://typescript-eslint.io/rules/no-deprecated/
     *
     * The forms use React's deprecated `FormEvent` type, and a test replaces the deprecated
     * `execCommand`.
     */
    "@typescript-eslint/no-deprecated": "off",
  },
});
