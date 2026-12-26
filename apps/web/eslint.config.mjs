import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  {
    rules: {
      // Existing controlled inputs and third-party map widgets intentionally
      // synchronize prop/external state in effects. Keep the rest of the
      // React hooks rules enabled while those components are modernized.
      "react-hooks/set-state-in-effect": "off",
    },
  },
  {
    files: ["**/*.test.{ts,tsx}"],
    rules: {
      // Integration fixtures model untyped database-driver payloads.
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // What the oldest browsers that Next.js supports do not know (Safari 16.4, Firefox 111). Without these a page breaks there.
    files: ["app/**/*.tsx", "components/**", "lib/**"],
    ignores: ["**/*.test.{ts,tsx}", "components/ui/float.ts", "lib/deadline.ts"],
    rules: {
      "no-restricted-properties": ["error",
        { message: "Use deadline() from lib/deadline.ts.", object: "AbortSignal", property: "any" },
        { message: "Use deadline() or a loop.", object: "Promise", property: "withResolvers" },
        { message: "Write a loop.", object: "Object", property: "groupBy" },
        { message: "Write a loop.", object: "Map", property: "groupBy" },
        { message: "Use lib/redirect.ts, or new URL() in a try.", object: "URL", property: "canParse" },
        { message: "Use useFloat() from components/ui/float.ts.", property: "showPopover" },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);
