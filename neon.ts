import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  functions: {
    flex45: {
      name: "FLEX45 API",
      source: "functions/index.js",
      env: {
        FLEX45_ALLOWED_ORIGINS: process.env.FLEX45_ALLOWED_ORIGINS!,
      },
    },
  },
});
