// @ts-check
import { defineConfig } from "eslint/config";
import { hanabiConfigBase } from "../../eslint.config.mjs";

export default defineConfig(...hanabiConfigBase, {
  files: ["src/**/*.ts"],
  rules: {
    "import-x/no-extraneous-dependencies": ["error", { devDependencies: true }],
  },
});
