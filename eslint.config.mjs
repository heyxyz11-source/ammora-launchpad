import { defineConfig, globalIgnores } from "eslint/config";
import nextCore from "eslint-config-next";

const eslintConfig = defineConfig([
  ...nextCore.configs.recommended,
  ...nextCore.configs["core-web-vitals"],
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;