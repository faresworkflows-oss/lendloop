import { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

// Clerk issues the JWT; Convex verifies it against this issuer.
export default {
  providers: [
    {
      domain: env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
