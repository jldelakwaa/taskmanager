export function normalizeCompanyCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(code) ? code : null;
}

const REQUEST_KEY = "taskmanager-signup-company";
export function rememberCompanyRequest(code: string) {
  try {
    sessionStorage.setItem(REQUEST_KEY, code);
  } catch {
    /* The next page offers a manual request. */
  }
}
export function consumeCompanyRequest(code: string) {
  try {
    if (sessionStorage.getItem(REQUEST_KEY) !== code) return false;
    sessionStorage.removeItem(REQUEST_KEY);
    return true;
  } catch {
    return false;
  }
}
export function companyJoinPath(code: string) {
  return "/join-company?company=" + encodeURIComponent(code);
}

export function authQuery(company: string | null, invited: boolean) {
  return company ? "?company=" + encodeURIComponent(company) : invited ? "?invited=1" : "";
}
