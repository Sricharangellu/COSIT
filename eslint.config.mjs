import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Supabase returns errors instead of throwing them. An ignored error looks like "saved" or like "nothing there".
    files: ["src/app/**", "src/lib/**"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "ExpressionStatement > AwaitExpression > CallExpression:has(MemberExpression > Identifier.property[name=/^(from|rpc)$/])", message: "Check the error of this database call." },
        { selector: "ObjectPattern:has(> Property[key.name='data']):not(:has(> Property[key.name='error']))", message: "Take the error too, or use must() or maybe() from @/lib/query." },
        { selector: "LogicalExpression[operator='??'] > MemberExpression.left[object.type='Identifier'][property.name='data']", message: "Use must() or maybe() from @/lib/query: this turns a failed read into nothing." },
      ],
    },
  },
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
