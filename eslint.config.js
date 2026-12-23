export default [
  {
    files: ["**/*.js"],
    ignores: [
      "node_modules/**",
      "data/**",
      "logs/**",
      "package-lock.json",
      ".git/**",
      "assets/**",
    ],
    languageOptions: {
      sourceType: "commonjs",
      ecmaVersion: 2022,
    },
    rules: {
      indent: ["error", 2],
      quotes: ["error", "double"],
      semi: ["error", "always"],
      "linebreak-style": ["error", "unix"],
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "no-console": "off",
      "no-undef": "off",
    },
  },
];
