// @ts-check
import { defineConfig } from "eslint/config";
import { hanabiConfigBase } from "../../eslint.config.mjs";

export default defineConfig(...hanabiConfigBase, {
  files: ["src/**/*.ts"],
  rules: {
    "import-x/no-extraneous-dependencies": ["error", { devDependencies: true }],

    // The tests start servers that run until the tests end, and builds and downloads whose length
    // depends on the cache. No fixed timeout fits them.
    "n/require-child-process-timeout": "off",
  },
});
