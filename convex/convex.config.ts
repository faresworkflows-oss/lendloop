import { defineApp } from "convex/server";
import { v } from "convex/values";

// Declared env vars: deploys fail early if a required one is missing.
const app = defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
  },
});

export default app;
