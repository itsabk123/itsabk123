import { FlatCompat } from "@eslint/eslintrc";
const compat = new FlatCompat({ baseDirectory: import.meta.dirname });
export default [...compat.extends("next/core-web-vitals", "next/typescript"), { rules: { // Apostrophes/quotes in JSX text are valid HTML and React escapes output; the rule is stylistic only.
  "react/no-unescaped-entities": "off" } },
  { ignores: [".next/**", "node_modules/**", "tests/**", "scripts/**", "public/**"] }];
