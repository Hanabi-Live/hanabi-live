// @ts-check

import { defineConfig } from "eslint/config";
import { hanabiConfigClient } from "../client-core/eslint.config.mjs";

export default defineConfig(...hanabiConfigClient, {
  rules: {
    // Konva's children are canvas nodes, not DOM elements.
    "unicorn/better-dom-traversing": "off",
  },
});
