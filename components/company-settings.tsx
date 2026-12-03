"use client";
import { useEffect, useState, type FormEvent } from "react";
import { companyRequest } from "@/lib/company-client";
import { useWorkspaceData } from "./workspace-data";
import { Copy, RefreshCw, X } from "lucide-react";
import "@/app/company.css";
type Invite = {
  id: string;
  email: string;
  role: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};
type Page = { items: Invite[]; nextCursor: string | null };
export function CompanySettings({
  section = "invitations",
}: {
  section?: "invitations" | "ownership";
}) {
  const { directory, userId, refresh } = useWorkspaceData();
  const [page, setPage] = useState<Page>({ items: [], nextCursor: null }),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [link, setLink] = useState(""),
    [notice, setNotice] = useState(""),
    [owner, setOwner] = useState(""),
    [confirm, setConfirm] = useState(false);
  async function load(cursor?: string) {
    const next = await companyRequest<Page>(
      `/invitations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    setPage((previous) => ({
      ...next,
      items: cursor ? [...previous.items, ...next.items] : next.items,
    }));
  }
  useEffect(() => {
    let active = true;
    if (section === "ownership") return;
    companyRequest<Page>("/invitations")
      .then((data) => {
        if (active) setPage(data);
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [section]);
  async function action(path: string, body: unknown) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await companyRequest<{ path?: string }>(
        path,
        "POST",
        body,
      );
      if (result.path) {
        setLink(window.location.origin + result.path);
        setNotice(
          "Invitation created. Copy the link and share it privately with the invited person.",
        );
      } else {
        if (path === "/transfer-owner") {
          window.location.replace("/enter?context=company");
          return;
        }
        setNotice("Company access updated.");
        setConfirm(false);
        await refresh();
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save.");
    } finally {
      setBusy(false);
    }
  }
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action("/invitations", {
      email: form.get("email"),
      role: "Member",
    });
  }
  return (
    <section
      className="company-invitations"
      aria-label={section === "ownership" ? "Company ownership" : "Company invitations"}
    >
      {section === "invitations" && (
        <>
          <h2>Invitations</h2>
          <p>
            Company code: <strong>{directory.settings.slug}</strong>. Share
            it for access requests, or create a private invitation link. Links
            expire after seven days.
          </p>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <form onSubmit={invite}>
            <label>
              Invited email
              <input
                name="email"
                type="email"
                required
                maxLength={254}
                disabled={busy}
              />
            </label>
            <button className="primary-button" disabled={busy} type="submit">
              Create invitation
            </button>
          </form>
          {link && (
            <div>
              <label>
                Invitation link
                <input
                  className="invitation-link"
                  aria-label="Invitation link"
                  readOnly
                  value={link}
                  onFocus={(event) => event.target.select()}
                />
              </label>
              <button
                className="secondary-button record-icon-action"
                aria-label="Copy invitation link"
                title="Copy invitation link"
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    setNotice("Invitation link copied.");
                  } catch {
                    setNotice(
                      "Select the invitation link and copy it manually.",
                    );
                  }
                }}
              >
                <Copy size={16} />
              </button>
            </div>
          )}
          <button
            type="button"
            className="secondary-button record-icon-action"
            aria-label="Refresh invitations"
            title="Refresh invitations"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await load();
              } catch (cause) {
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Unable to load invitations.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw size={16} />
          </button>
          {!page.items.length && <p>No invitations yet.</p>}
          <ul>
            {page.items.map((invite) => (
              <li key={invite.id}>
                <span>
                  {invite.email} · {invite.role === "Admin" ? "Company Admin" : "Member"} ·{" "}
                  {invite.accepted_at
                    ? "Accepted"
                    : invite.revoked_at
                      ? "Revoked"
                      : new Date(invite.expires_at) < new Date()
                        ? "Expired"
                        : "Pending"}
                </span>
                {!invite.accepted_at && !invite.revoked_at && (
                  <button
                    type="button"
                    className="secondary-button record-icon-action"
                    aria-label={`Revoke invitation for ${invite.email}`}
                    title={`Revoke invitation for ${invite.email}`}
                    disabled={busy}
                    onClick={() =>
                      void action(`/invitations/${invite.id}/revoke`, {})
                    }
                  >
                    <X size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {page.nextCursor && (
            <button
              className="secondary-button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await load(page.nextCursor!);
                } catch (cause) {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Unable to load invitations.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              Load more invitations
            </button>
          )}
        </>
      )}
      {section === "ownership" && directory.settings.ownerUserId === userId && (
        <div>
          <h2>Company ownership</h2>
          <p>
            Hand over administration to an active member. They become the sole
            Company Admin and you become a Member.
          </p>
          <label>
            New company owner
            <select
              aria-label="New company owner"
              value={owner}
              disabled={busy}
              onChange={(event) => {
                setOwner(event.target.value);
                setConfirm(false);
              }}
            >
              <option value="">Choose an active member</option>
              {directory.members
                .filter(
                  (member) =>
                    member.active &&
                    member.id !== userId,
                )
                .map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
            </select>
          </label>
          {confirm ? (
            <>
              <p>
                Replace yourself as Company Admin? The selected member will
                become the owner and sole administrator. You will become a Member.
              </p>
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() =>
                  void action("/transfer-owner", {
                    userId: owner,
                    version: directory.settings.version,
                  })
                }
              >
                Confirm ownership transfer
              </button>
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => setConfirm(false)}
              >
                Cancel transfer
              </button>
            </>
          ) : (
            <button
              className="secondary-button"
              disabled={busy || !owner}
              onClick={() => setConfirm(true)}
            >
              Transfer ownership
            </button>
          )}
        </div>
      )}
    </section>
  );
}
