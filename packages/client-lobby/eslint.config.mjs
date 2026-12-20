// @ts-check

import { defineConfig } from "eslint/config";
import { hanabiConfigClient } from "../client-core/eslint.config.mjs";

export default defineConfig(...hanabiConfigClient);
