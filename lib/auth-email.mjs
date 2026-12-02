// Server-only transport. No links, tokens, recipients, or provider errors are logged.
export function authEmailConfigured(env = process.env) {
  return Boolean(env.RESEND_API_KEY && env.AUTH_EMAIL_FROM);
}

export async function sendAuthEmail({ email, url, kind }, { env = process.env, fetcher = fetch } = {}) {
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
  const response = await fetcher("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.AUTH_EMAIL_FROM, to: [email], subject, text }),
  });
  if (!response.ok) throw new Error("Authentication email delivery failed.");
}
