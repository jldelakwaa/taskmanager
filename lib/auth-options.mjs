import { passkey } from "@better-auth/passkey";
import { createDatabasePool } from "./database.mjs";
import { authEmailConfigured, sendAuthEmail } from "./auth-email.mjs";
import { passwordSetupHooks } from "./password-setup.mjs";

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

// Shared with the migration script. Application code imports lib/auth.ts.
export const pool = createDatabasePool();

/** @satisfies {import("better-auth").BetterAuthOptions} */
export const authOptions = {
  appName: "Task Manager",
  database: pool,
  // PostgreSQL supports reading the live session and its user in one query.
  // This does not cache sessions or relax revocation checks.
  advanced: { database: { joins: true } },
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  hooks: passwordSetupHooks(pool),
  plugins: [passkey({
    rpName: "Task Manager",
    origin: process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL).origin : undefined,
    authenticatorSelection: { userVerification: "required", residentKey: "required" },
    registration: {
      requireSession: true,
      afterVerification({ verification }) {
        if (!verification.registrationInfo?.userVerified) throw new Error("Device verification required.");
      },
    },
    authentication: {
      afterVerification({ verification }) {
        if (!verification.authenticationInfo.userVerified) throw new Error("Device verification required.");
      },
    },
  })],
  socialProviders: googleClientId && googleClientSecret ? {
    google: {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      prompt: "select_account",
    },
  } : {},
  // Email verification must be wired before enabling account linking.
  account: { accountLinking: { enabled: false } },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 30,
    revokeSessionsOnPasswordReset: true,
    ...(authEmailConfigured() ? {
      sendResetPassword: async ({ user, url }) => sendAuthEmail({ email: user.email, url, kind: "reset" }),
    } : {}),
  },
  emailVerification: {
    expiresIn: 60 * 60,
    // Existing accounts keep access. Verification does not grant company membership.
    sendOnSignUp: authEmailConfigured(),
    autoSignInAfterVerification: false,
    ...(authEmailConfigured() ? {
      sendVerificationEmail: async ({ user, url }) => sendAuthEmail({ email: user.email, url, kind: "verify" }),
    } : {}),
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 60,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 3 },
      "/change-password": { window: 60, max: 5 },
      "/request-password-reset": { window: 60, max: 3 },
      "/reset-password": { window: 60, max: 5 },
      "/send-verification-email": { window: 60, max: 3 },
    },
  },
};
