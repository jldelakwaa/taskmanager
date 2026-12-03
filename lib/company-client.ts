export class CompanyRequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function openCompany() {
  // Drop the previous company's router cache and mounted data on selection.
  window.location.assign(new URL("/enter?context=company", window.location.origin).href);
}
export async function companyRequest<T>(
  path = "",
  method = "GET",
  body?: unknown,
): Promise<T> {
  const companyId = document
    .querySelector(".workspace-app")
    ?.getAttribute("data-company-id");
  const response = await fetch(`/api/companies${path}`, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(companyId ? { "X-Company-ID": companyId } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  if (response.status === 403 && result.code === "PASSWORD_CHANGE_REQUIRED")
    window.location.replace("/set-password");
  if (!response.ok)
    throw new CompanyRequestError(
      response.status,
      result.message || "Unable to load companies.",
    );
  return result;
}
