import { useCallback, useContext, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import Sidebar from "../components/Sidebar.jsx";
import { AuthContext } from "../context/AuthContext.jsx";
import API, { getErrorMessage } from "../api/axios.js";
import ProductionApprovals from "../components/ProductionApprovals.jsx";

const API_ORIGIN = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "").replace(/\/api\/v1$/, "");

function CodePanel({ title, code }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("Copied to clipboard");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Clipboard access was blocked. Select and copy the code instead.");
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0e0e10]">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
        <p className="text-xs font-medium text-slate-300">{title}</p>
        <button
          type="button"
          onClick={copy}
          className="btn-secondary !px-3 !py-1.5 text-xs"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-xs leading-6 text-slate-300">
        <code>{code}</code>
      </pre>
    </section>
  );
}

function ClientKeyCard({ environment, clientKey, onRotate, canRotate }) {
  const [busy, setBusy] = useState(false);
  const label = environment === "dev" ? "Development" : "Production";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(clientKey || "");
      toast.success(`${label} client key copied`);
    } catch {
      toast.error("Clipboard access was blocked; select the key and copy it manually.");
    }
  };

  const handleRotate = async () => {
    const confirmed = window.confirm(
      `Rotate the ${label} client key? Existing integrations using the old key will stop working immediately.`
    );

    if (!confirmed) return;

    setBusy(true);

    try {
      await onRotate(environment);
      toast.success(`${label} key rotated`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not rotate client key"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="surface min-w-0 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-white">{label} client key</p>
          <p className="mt-1 text-xs text-slate-500">
            Limited to this project and environment.
          </p>
        </div>
        <span
          className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
            environment === "prod"
              ? "bg-amber-300/10 text-amber-200"
              : "bg-sky-300/10 text-sky-200"
          }`}
        >
          {environment.toUpperCase()}
        </span>
      </div>

      <p className="mt-4 break-all rounded-lg border border-white/[0.08] bg-black/20 p-3 font-mono text-xs text-slate-300">
        {clientKey || "Loading project key…"}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!clientKey}
          onClick={handleCopy}
          className="btn-secondary !px-3 !py-2 text-xs"
        >
          Copy key
        </button>

        {canRotate && (
          <button
            type="button"
            disabled={busy || !clientKey}
            onClick={handleRotate}
            className="btn-secondary !px-3 !py-2 text-xs"
          >
            {busy ? "Rotating…" : "Rotate key"}
          </button>
        )}
      </div>
    </div>
  );
}

function DeveloperSetup() {
  const { project, projectLoading, rotateClientKey } = useContext(AuthContext);
  const activeProjectId = useRef(project?.id || "");
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [invitationSaving, setInvitationSaving] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("developer");
  const [invitations, setInvitations] = useState([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const [inviteActionId, setInviteActionId] = useState("");
  const [lastInviteLink, setLastInviteLink] = useState("");
  const isProjectOwner = project?.role === "owner";

  useEffect(() => {
    activeProjectId.current = project?.id || "";
  }, [project?.id]);

  const fetchMembers = useCallback(async () => {
    const requestedProjectId = project?.id;
    if (!requestedProjectId) {
      setMembers([]);
      setMembersLoading(false);
      return;
    }

    setMembersLoading(true);

    try {
      const response = await API.get("/projects/current/members");
      if (activeProjectId.current !== requestedProjectId) return;
      const result = response.data?.data;
      setMembers(Array.isArray(result) ? result : []);
    } catch (error) {
      if (activeProjectId.current === requestedProjectId) {
        toast.error(getErrorMessage(error, "Couldn't load project members"));
      }
    } finally {
      if (activeProjectId.current === requestedProjectId) {
        setMembersLoading(false);
      }
    }
  }, [project?.id]);

  useEffect(() => {
    fetchMembers();
  }, [fetchMembers]);

  const canManageProject = project?.role === "owner" || project?.role === "admin";

  const fetchInvitations = useCallback(async () => {
    const requestedProjectId = project?.id;
    if (!requestedProjectId || !canManageProject) {
      setInvitations([]);
      setInvitationsLoading(false);
      return;
    }

    setInvitationsLoading(true);

    try {
      const response = await API.get("/projects/current/invitations");
      if (activeProjectId.current !== requestedProjectId) return;
      const result = response.data?.data;
      setInvitations(Array.isArray(result) ? result : []);
    } catch (error) {
      if (activeProjectId.current === requestedProjectId) {
        toast.error(getErrorMessage(error, "Could not load invitations"));
      }
    } finally {
      if (activeProjectId.current === requestedProjectId) {
        setInvitationsLoading(false);
      }
    }
  }, [canManageProject, project?.id]);

  useEffect(() => {
    setMembers([]);
    setInvitations([]);
    setInvitationSaving(false);
    setInviteActionId("");
    setLastInviteLink("");
    setInviteEmail("");
    setInviteRole("developer");
  }, [project?.id, project?.role]);

  useEffect(() => {
    fetchInvitations();
  }, [fetchInvitations]);

  const createInvitation = async (event) => {
    event.preventDefault();
    const requestedProjectId = project?.id;
    setInvitationSaving(true);
    setLastInviteLink("");

    try {
      const response = await API.post("/projects/current/invitations", {
        email: inviteEmail,
        role: inviteRole,
      });
      const invitation = response.data?.data || {};
      if (activeProjectId.current !== requestedProjectId) return;

      if (invitation.invitationUrl) {
        setLastInviteLink(invitation.invitationUrl);
      }

      if (invitation.emailDeliveryStatus === "sent") {
        toast.success("Invitation email accepted by the email provider");
      } else if (invitation.deliveryWarning) {
        toast.error(invitation.deliveryWarning);
      } else {
        toast.success("Invitation created. Copy the link and send it to your teammate.");
      }

      setInviteEmail("");
      await fetchInvitations();
    } catch (error) {
      if (activeProjectId.current === requestedProjectId) {
        toast.error(getErrorMessage(error, "Could not create invitation"));
      }
    } finally {
      if (activeProjectId.current === requestedProjectId) {
        setInvitationSaving(false);
      }
    }
  };

  const resendInvitation = async (invitation) => {
    const requestedProjectId = project?.id;
    setInviteActionId(invitation.id);
    setLastInviteLink("");

    try {
      const response = await API.post(
        `/projects/current/invitations/${invitation.id}/resend`,
        {}
      );
      const result = response.data?.data || {};
      if (activeProjectId.current !== requestedProjectId) return;

      if (result.invitationUrl) {
        setLastInviteLink(result.invitationUrl);
      }

      if (result.emailDeliveryStatus === "sent") {
        toast.success("Invitation resent");
      } else if (result.deliveryWarning) {
        toast.error(result.deliveryWarning);
      } else {
        toast.success("New invitation link created. Copy and share it.");
      }

      await fetchInvitations();
    } catch (error) {
      if (activeProjectId.current === requestedProjectId) {
        toast.error(getErrorMessage(error, "Could not resend invitation"));
      }
    } finally {
      if (activeProjectId.current === requestedProjectId) {
        setInviteActionId("");
      }
    }
  };

  const revokeInvitation = async (invitation) => {
    const confirmed = window.confirm(
      `Revoke the invitation for ${invitation.email}? Its current link will stop working.`
    );

    if (!confirmed) return;

    const requestedProjectId = project?.id;
    setInviteActionId(invitation.id);

    try {
      await API.delete(`/projects/current/invitations/${invitation.id}`);
      if (activeProjectId.current !== requestedProjectId) return;
      toast.success("Invitation revoked");
      await fetchInvitations();
    } catch (error) {
      if (activeProjectId.current === requestedProjectId) {
        toast.error(getErrorMessage(error, "Could not revoke invitation"));
      }
    } finally {
      if (activeProjectId.current === requestedProjectId) {
        setInviteActionId("");
      }
    }
  };

  const removeMember = async (member) => {
    const confirmed = window.confirm(
      `Remove ${member.email} from this project? Their access to other projects will remain unchanged.`
    );

    if (!confirmed) return;

    const requestedProjectId = project?.id;

    try {
      await API.delete(`/projects/current/members/${member.id}`);
      if (activeProjectId.current !== requestedProjectId) return;
      toast.success("Member removed");
      await fetchMembers();
    } catch (error) {
      if (activeProjectId.current === requestedProjectId) {
        toast.error(getErrorMessage(error, "Couldn't remove member"));
      }
    }
  };

  const installSnippet = "npm install @flagpilot-platform/client@0.2.1";
  const envSnippet = [
    "# .env.local — keep this file out of Git",
    "VITE_FLAGPILOT_ENVIRONMENT=dev",
    "VITE_FLAGPILOT_DEV_CLIENT_KEY=fp_dev_PASTE_YOUR_PROJECT_KEY",
    "VITE_FLAGPILOT_PROD_CLIENT_KEY=fp_prod_PASTE_YOUR_PROJECT_KEY",
  ].join("\n");
  const setupSnippet = [
    'import { FlagPilotClient } from "@flagpilot-platform/client";',
    "",
    'const environment = import.meta.env.VITE_FLAGPILOT_ENVIRONMENT || "dev";',
    "const devKey = import.meta.env.VITE_FLAGPILOT_DEV_CLIENT_KEY?.trim();",
    "const prodKey = import.meta.env.VITE_FLAGPILOT_PROD_CLIENT_KEY?.trim();",
    "",
    "const clientKeys = {",
    "  ...(devKey ? { dev: devKey } : {}),",
    "  ...(prodKey ? { prod: prodKey } : {}),",
    "};",
    "",
    'if (!["dev", "prod"].includes(environment)) {',
    '  throw new Error("FlagPilot environment must be dev or prod");',
    "}",
    "",
    "export const flagPilot = new FlagPilotClient({",
    "  clientKeys,",
    "  environment,",
    "  user: {",
    '    id: "customer-123", // Replace with your app’s stable signed-in user ID.',
    "    attributes: {",
    '      country: "IN",',
    '      plan: { tier: "pro" },',
    "    },",
    "  },",
    "  onError: (error, context) => {",
    '    console.error("FlagPilot SDK error", context, error);',
    "  },",
    "});",
    "",
    "// If your app signs in a different user later, call flagPilot.setUser(...).",
  ].join("\n");
  const reactSnippet = [
    'import { useEffect, useRef, useState } from "react";',
    'import { flagPilot } from "./lib/flagpilot.js";',
    "",
    "export default function App() {",
    "  const [showAIInsights, setShowAIInsights] = useState(false);",
    "  const [flagLoading, setFlagLoading] = useState(true);",
    "  const [decision, setDecision] = useState(null);",
    "  const exposureSent = useRef(false);",
    "",
    "  useEffect(() => {",
    "    let active = true;",
    "",
    "    async function loadFlag() {",
    "      try {",
    '        const result = await flagPilot.evaluate("ai_lead_insights", { skipCache: true });',
    "        if (!active) return;",
    "        setDecision(result);",
    '        const failed = ["SDK_ERROR", "FLAG_NOT_FOUND"].includes(result.reason);',
    "        setShowAIInsights(!failed && result.enabled === true);",
    "      } catch (error) {",
    '        console.error("Could not evaluate ai_lead_insights", error);',
    "        if (active) setShowAIInsights(false);",
    "      } finally {",
    "        if (active) setFlagLoading(false);",
    "      }",
    "    }",
    "",
    "    void loadFlag();",
    "    return () => { active = false; };",
    "  }, []);",
    "",
    "  // Runs after React has rendered the enabled experience.",
    "  useEffect(() => {",
    "    if (!showAIInsights || !decision || exposureSent.current) return;",
    "    exposureSent.current = true;",
    "    flagPilot.trackEvent({",
    '      flagKey: "ai_lead_insights",',
    '      event: "exposure",',
    '      variant: decision.variant || "control",',
    "    }).catch((error) => {",
    "      exposureSent.current = false;",
    '      console.error("Exposure tracking failed", error);',
    "    });",
    "  }, [showAIInsights, decision]);",
    "",
    "  return (",
    "    <main>",
    "      {flagLoading && <p>Checking feature availability…</p>}",
    "      {showAIInsights && <AILeadInsights />}",
    "      {!flagLoading && !showAIInsights && <StandardCRM />}",
    "    </main>",
    "  );",
    "}",
  ].join("\n");
  const userSnippet = [
    "// Call this after your application authenticates a user.",
    "flagPilot.setUser({",
    "  id: authenticatedUser.id, // Stable internal ID; do not use email or phone.",
    "  attributes: {",
    "    country: authenticatedUser.country,",
    "    plan: { tier: authenticatedUser.planTier },",
    "  },",
    "});",
  ].join("\n");
  const conversionSnippet = [
    "// Call only after the real business action succeeds.",
    "async function onLeadConverted(lead) {",
    "  await flagPilot.trackEvent({",
    '    flagKey: "ai_lead_insights",',
    '    event: "conversion",',
    '    eventId: "lead-conversion-" + lead.id,',
    "  });",
    "}",
  ].join("\n");

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-slate-100 md:flex-row">
      <Sidebar />
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
        <div className="mx-auto max-w-[1500px]">
          <header>
            <p className="eyebrow">Project / SDK setup</p>
            <h1 className="page-title mt-2">SDK & API</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
              Use these keys and examples to connect an app to this project. Each key is limited to its own environment.
            </p>
          </header>

          {!projectLoading && !project && (
            <div className="surface mt-6 border border-amber-300/20 p-4 text-sm text-amber-100">
              Your project is not initialized. If you upgraded an existing database, follow the tenant migration steps in the project README and sign in again.
            </div>
          )}

          <section className="mt-7 grid gap-3 md:grid-cols-3">
            <div className="surface p-4">
              <p className="text-xs text-slate-500">Project</p>
              <p className="mt-2 text-sm font-semibold text-white">
                {project?.name || (projectLoading ? "Loading…" : "Not initialized")}
              </p>
              <p className="mt-2 text-xs leading-5 text-slate-500">
                Accounts can own multiple projects and have independent roles in each project.
              </p>
            </div>

            <div className="surface p-4">
              <p className="text-xs text-slate-500">Hosted API base URL</p>
              <p className="mt-2 break-all font-mono text-sm text-white">
                {API_ORIGIN}/api/v1
              </p>
              <p className="mt-2 text-xs leading-5 text-slate-500">
                The npm SDK uses the hosted FlagPilot API by default. Override apiBaseUrl only for a self-hosted deployment.
              </p>
            </div>

            <div className="surface p-4">
              <p className="text-xs text-slate-500">SDK package</p>
              <p className="mt-2 break-all font-mono text-sm text-white">@flagpilot-platform/client</p>
              <p className="mt-2 text-xs leading-5 text-emerald-300">
                Published on npm · version 0.2.1
              </p>
            </div>
          </section>

          <section className="surface mt-7 p-5 sm:p-6">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
              <div>
                <h2 className="text-base font-semibold text-white">Project team</h2>
                <p className="mt-1 max-w-2xl text-sm leading-5 text-slate-400">
                  Invite people by email. They can accept with an existing FlagPilot
                  account or create an account using the invited email address.
                </p>
              </div>

              <span className="rounded-md bg-white/[0.05] px-2 py-1 text-xs text-slate-400">
                {members.length} members
              </span>
            </div>

            {canManageProject && (
              <form
                onSubmit={createInvitation}
                className="mt-4 grid gap-2 md:grid-cols-[minmax(0,1fr)_160px_auto]"
              >
                <div>
                  <label className="sr-only" htmlFor="invite-email">
                    Teammate email
                  </label>
                  <input
                    id="invite-email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    value={inviteEmail}
                    onChange={(event) => setInviteEmail(event.target.value)}
                    className="input-control"
                    placeholder="teammate@company.com"
                  />
                </div>

                <div>
                  <label className="sr-only" htmlFor="invite-role">
                    Invitation role
                  </label>
                  <select
                    id="invite-role"
                    value={inviteRole}
                    onChange={(event) => setInviteRole(event.target.value)}
                    className="input-control"
                  >
                    {isProjectOwner && <option value="admin">Admin</option>}
                    <option value="developer">Developer</option>
                    <option value="viewer">Viewer</option>
                  </select>
                </div>

                <button
                  disabled={invitationSaving}
                  className="btn-primary"
                  type="submit"
                >
                  {invitationSaving ? "Creating…" : "Send invitation"}
                </button>
              </form>
            )}

            {lastInviteLink && (
              <div className="mt-4 rounded-lg border border-indigo-300/20 bg-indigo-400/[0.05] p-3">
                <p className="text-xs font-semibold text-indigo-100">
                  Invitation link
                </p>
                <p className="mt-1 break-all font-mono text-xs text-slate-300">
                  {lastInviteLink}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-secondary !py-1.5 text-xs"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(lastInviteLink);
                        toast.success("Invitation link copied");
                      } catch {
                        toast.error("Clipboard blocked; copy the link manually");
                      }
                    }}
                  >
                    Copy invitation link
                  </button>
                  <a
                    href={lastInviteLink}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary !py-1.5 text-xs"
                  >
                    Preview link
                  </a>
                </div>
              </div>
            )}

            {canManageProject && (
              <div className="mt-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-slate-200">
                    Invitations
                  </h3>
                  <button
                    type="button"
                    className="btn-secondary !py-1.5 text-xs"
                    onClick={fetchInvitations}
                    disabled={invitationsLoading}
                  >
                    {invitationsLoading ? "Refreshing…" : "Refresh"}
                  </button>
                </div>

                <div className="mt-3 divide-y divide-white/[0.06] rounded-lg border border-white/[0.07]">
                  {invitationsLoading ? (
                    <p className="p-4 text-sm text-slate-500">
                      Loading invitations…
                    </p>
                  ) : invitations.length ? (
                    invitations.map((invitation) => (
                      <div
                        key={invitation.id}
                        className="flex flex-wrap items-center justify-between gap-3 p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-200">
                            {invitation.email}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            <span className="capitalize">{invitation.role}</span>
                            {" · "}
                            {invitation.emailDeliveryStatus?.replaceAll("_", " ") || "delivery unknown"}
                            {" · expires "}
                            {new Date(invitation.expiresAt).toLocaleDateString()}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-1 text-[10px] font-semibold uppercase ${
                              invitation.status === "pending"
                                ? "bg-amber-300/10 text-amber-200"
                                : invitation.status === "accepted"
                                  ? "bg-emerald-300/10 text-emerald-200"
                                  : "bg-white/[0.06] text-slate-400"
                            }`}
                          >
                            {invitation.status}
                          </span>

                          {invitation.status === "pending"
                            && (isProjectOwner || invitation.role !== "admin") && (
                              <>
                                <button
                                  type="button"
                                  disabled={inviteActionId === invitation.id}
                                  onClick={() => resendInvitation(invitation)}
                                  className="btn-secondary !px-2 !py-1.5 text-xs"
                                >
                                  Resend
                                </button>
                                <button
                                  type="button"
                                  disabled={inviteActionId === invitation.id}
                                  onClick={() => revokeInvitation(invitation)}
                                  className="btn-secondary !px-2 !py-1.5 text-xs"
                                >
                                  Revoke
                                </button>
                              </>
                            )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="p-4 text-sm text-slate-500">
                      No invitations have been sent for this project.
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="mt-6">
              <h3 className="text-sm font-semibold text-slate-200">Current members</h3>
              <div className="mt-3 divide-y divide-white/[0.06] rounded-lg border border-white/[0.07]">
                {membersLoading ? (
                  <p className="p-4 text-sm text-slate-500">Loading members…</p>
                ) : members.length ? (
                  members.map((member) => (
                    <div
                      key={member.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3"
                    >
                      <div>
                        <p className="text-sm font-medium text-slate-200">
                          {member.name}
                          {member.isOwner && (
                            <span className="ml-1 rounded bg-indigo-400/10 px-1.5 py-0.5 text-[11px] text-indigo-200">
                              OWNER
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {member.email}
                        </p>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="rounded-md bg-white/[0.05] px-2 py-1 text-xs capitalize text-slate-300">
                          {member.role}
                        </span>

                        {(isProjectOwner || (project?.role === "admin" && member.role !== "admin"))
                          && !member.isOwner && (
                            <button
                              type="button"
                              onClick={() => removeMember(member)}
                              className="btn-secondary !px-2 !py-1.5 text-xs"
                            >
                              Remove
                            </button>
                          )}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="p-4 text-sm text-slate-500">No members found.</p>
                )}
              </div>
            </div>

            {!isProjectOwner && (
              <p className="mt-3 text-xs text-slate-500">
                Admins can invite Developer and Viewer roles and manage those
                invitations. Only the Owner can assign or manage Admin invitations.
              </p>
            )}
          </section>

          <ProductionApprovals project={project} />

          <section className="mt-7">
            <div className="mb-3">
              <h2 className="text-base font-semibold text-white">Project client keys</h2>
              <p className="mt-1 text-sm text-slate-400">
                Client keys are designed to be public. They can evaluate flags and send events only in their assigned project/environment; they cannot create flags or change rollouts.
              </p>
            </div>

            <div className="grid gap-3 xl:grid-cols-2">
              <ClientKeyCard
                environment="dev"
                clientKey={project?.clientKeys?.dev}
                onRotate={rotateClientKey}
                canRotate={isProjectOwner}
              />
              <ClientKeyCard
                environment="prod"
                clientKey={project?.clientKeys?.prod}
                onRotate={rotateClientKey}
                canRotate={isProjectOwner}
              />
            </div>

            <p className="mt-3 text-xs leading-5 text-amber-200/80">
              Rotating a key revokes the old one immediately. Update each application using that environment's key. Never put your MongoDB URI, JWT secrets, or user access token in an SDK configuration. Only the project owner can rotate keys.
            </p>
          </section>

          <section className="surface mt-8 p-5 sm:p-6">
            <div>
              <p className="eyebrow">Customer integration · Step 1</p>
              <h2 className="mt-2 text-base font-semibold text-white">Install the published JavaScript SDK</h2>
              <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-400">
                Run this command from the root of the customer application. This is the public npm package; no repository tarball needs to be copied.
              </p>
            </div>
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              <CodePanel title="Install FlagPilot SDK 0.2.1" code={installSnippet} />
              <CodePanel title=".env.local · Vite + React" code={envSnippet} />
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              Copy the Development and Production keys above into the matching variables. These client keys are public identifiers scoped to this project and environment. Do not put JWT secrets, database credentials, or management tokens in a browser app.
            </p>
          </section>

          <section className="surface mt-6 p-5 sm:p-6">
            <div>
              <p className="eyebrow">Customer integration · Step 2</p>
              <h2 className="mt-2 text-base font-semibold text-white">Initialize once in a JavaScript module</h2>
              <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-400">
                Create src/lib/flagpilot.js. The SDK defaults to this hosted FlagPilot API, so a normal customer integration does not need to configure apiBaseUrl.
              </p>
            </div>
            <div className="mt-4">
              <CodePanel title="src/lib/flagpilot.js" code={setupSnippet} />
            </div>
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              <div className="rounded-lg border border-white/[0.07] bg-black/20 p-4">
                <h3 className="text-sm font-semibold text-slate-200">Use the real signed-in user</h3>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  Replace the sample ID and attributes with values from the customer application. Keep the ID stable and avoid personal data such as email addresses or phone numbers.
                </p>
                <div className="mt-3">
                  <CodePanel title="After customer sign-in" code={userSnippet} />
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-black/20 p-4">
                <h3 className="text-sm font-semibold text-slate-200">Match targeting attributes</h3>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  If a flag rule is <code>country = IN</code> and <code>plan.tier = pro</code>, send <code>country: "IN"</code> and <code>{"plan: { tier: \"pro\" }"}</code>. Attribute names and nesting must match the rule.
                </p>
                <p className="mt-3 text-xs leading-5 text-slate-500">
                  The SDK sends the project client key in the x-flagpilot-client-key header. The backend resolves the project and environment from that key.
                </p>
              </div>
            </div>
          </section>

          <section className="surface mt-6 p-5 sm:p-6">
            <div>
              <p className="eyebrow">Customer integration · Step 3</p>
              <h2 className="mt-2 text-base font-semibold text-white">Evaluate and render the feature in App.jsx</h2>
              <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-400">
                Evaluate after the component mounts. Render the new experience only when FlagPilot returns a successful enabled decision. Fall back to the existing experience for SDK errors or missing flags.
              </p>
            </div>
            <div className="mt-4">
              <CodePanel title="src/App.jsx · React integration" code={reactSnippet} />
            </div>
            <div className="mt-3 rounded-lg border border-indigo-300/15 bg-indigo-300/[0.04] p-4">
              <p className="text-xs font-semibold text-indigo-100">What happens at runtime?</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">
                App.jsx calls evaluate("ai_lead_insights"). The SDK sends the key, environment, stable user ID, and attributes to the FlagPilot API. The backend validates the key, scopes the query to the correct project, evaluates the flag, and returns the decision. React then renders or hides the feature without a customer-app redeployment.
              </p>
            </div>
          </section>

          <section className="surface mt-6 p-5 sm:p-6">
            <div>
              <p className="eyebrow">Customer integration · Step 4</p>
              <h2 className="mt-2 text-base font-semibold text-white">Track real business events</h2>
              <p className="mt-1 max-w-3xl text-sm leading-5 text-slate-400">
                A successful evaluation is automatically recorded as an evaluation event when a stable user ID is set. Track exposure after the experience is rendered, and conversion only after the real business action succeeds.
              </p>
            </div>
            <div className="mt-4">
              <CodePanel title="Record a conversion after the action succeeds" code={conversionSnippet} />
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              Use a stable, unique eventId for each business action. If the same request is retried, reuse the same eventId so the backend can deduplicate it. A conversion must have a preceding exposure for the same project, flag, environment, and user.
            </p>
          </section>

          <section className="surface mt-6 p-5 sm:p-6">
            <p className="eyebrow">Development and Production</p>
            <h2 className="mt-2 text-base font-semibold text-white">Test safely, then release</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-sky-300/15 bg-sky-300/[0.04] p-4">
                <p className="text-sm font-semibold text-sky-100">Development</p>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  Use the Development key and VITE_FLAGPILOT_ENVIRONMENT=dev while integrating and testing the flag.
                </p>
              </div>
              <div className="rounded-lg border border-amber-300/15 bg-amber-300/[0.04] p-4">
                <p className="text-sm font-semibold text-amber-100">Production</p>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  Create or copy the flag into Production, configure the Production key, and set VITE_FLAGPILOT_ENVIRONMENT=prod for the production build. Follow the staged rollout and approval workflow shown in the dashboard.
                </p>
              </div>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500">
              Rotating a client key revokes the old key immediately. Update every application using that environment key. Keys are project-scoped and cannot access dashboard management APIs.
            </p>
          </section>
          <footer className="mt-8 border-t border-white/[0.06] pt-4 text-[11px] text-slate-600">
            FlagPilot · Project-scoped evaluation · Never ship server secrets to browser code.
          </footer>
        </div>
      </main>
    </div>
  );

}
export default DeveloperSetup;
