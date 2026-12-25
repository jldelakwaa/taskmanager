import nodemailer from "nodemailer";

// Server-only transport. No links, tokens, recipients, or provider errors are logged.
function googleCredentials(env) {
  const user = (env.AUTH_EMAIL_FROM ?? env.GMAIL_APP_EMAIL)?.trim();
  const pass = env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
  if (!user || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(user) || pass?.length !== 16) return null;
  return { user, pass };
}

export function authEmailConfigured(env = process.env) {
  return Boolean(googleCredentials(env) || (env.RESEND_API_KEY && env.AUTH_EMAIL_FROM));
}

function gmailTransport(auth, createTransport) {
  return createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

// Checks TLS and authentication without sending a message.
export async function verifyGmail(env = process.env) {
  const auth = googleCredentials(env);
  if (!auth) {
    if (env.GMAIL_APP_PASSWORD?.replace(/\s/g, "").length !== 16)
      throw new Error("Set GMAIL_APP_PASSWORD to a 16-character Google app password for the sending mailbox.");
    throw new Error("Set AUTH_EMAIL_FROM or GMAIL_APP_EMAIL to the sending mailbox address.");
  }
  try {
    await gmailTransport(auth, nodemailer.createTransport).verify();
  } catch (error) {
    throw new Error(error.code === "EAUTH"
      ? "Google rejected the mailbox or app password. Check 2-Step Verification and Workspace policy."
      : "Could not connect to Google SMTP. Check network access to smtp.gmail.com on port 465.");
  }
}

export async function sendAuthEmail({ email, url, kind }, { env = process.env, fetcher = fetch, createTransport = nodemailer.createTransport } = {}) {
  if (!authEmailConfigured(env)) throw new Error("Authentication email delivery is not configured.");
  const link = new URL(url);
  if (link.origin !== new URL(env.BETTER_AUTH_URL).origin || !["http:", "https:"].includes(link.protocol)) {
    throw new Error("Invalid authentication email URL.");
  }
  const reset = kind === "reset";
  const subject = reset ? "Reset your Task Manager password" : "Verify your Task Manager email";
  const text = reset
    ? `Use this link within 30 minutes to choose a new password:\n\n${link.href}\n\nIf you did not request this, you can ignore this email. Your password has not changed.`
    : `Verify your email address using this link within one hour:\n\n${link.href}\n\nIf you did not request this, you can ignore this email.`;
  const auth = googleCredentials(env);
  if (auth) {
    try {
      await gmailTransport(auth, createTransport).sendMail({
        from: { name: "Task Manager", address: auth.user },
        to: { address: email, name: "" },
        subject,
        text,
      });
      return;
    } catch {
      throw new Error("Authentication email delivery failed.");
    }
  }
  const response = await fetcher("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.AUTH_EMAIL_FROM, to: [email], subject, text }),
  });
  if (!response.ok) throw new Error("Authentication email delivery failed.");
}
