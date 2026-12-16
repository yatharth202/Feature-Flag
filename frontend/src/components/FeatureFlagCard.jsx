import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import API, { getErrorMessage } from "../api/axios.js";
import { EditFlagModal } from "./FeatureFlagModals.jsx";

function RolloutSlider({ flag, onCommit, disabled }) {
  const [localValue, setLocalValue] = useState(flag.rolloutPercentage ?? 0);
  const [committing, setCommitting] = useState(false);

  const maxValue = flag.environment === "prod"
    ? Math.min(100, Number(flag.rolloutPercentage || 0) + 25)
    : 100;

  useEffect(() => {
    setLocalValue(flag.rolloutPercentage ?? 0);
  }, [flag.rolloutPercentage]);

  const commit = async () => {
    if (committing || localValue === (flag.rolloutPercentage ?? 0)) return;

    setCommitting(true);
    try {
      const saved = await onCommit(flag, localValue);
      if (saved === false) {
        setLocalValue(flag.rolloutPercentage ?? 0);
      }
    } catch {
      setLocalValue(flag.rolloutPercentage ?? 0);
    } finally {
      setCommitting(false);
    }
  };

  const handleKeyUp = (event) => {
    if (event.key.startsWith("Arrow") || event.key === "Home" || event.key === "End") {
      commit();
    }
  };

  return (
    <div className="mt-5">
      <div className="mb-2 flex items-center justify-between">
        <label htmlFor={`rollout-${flag._id}`} className="text-xs font-medium text-slate-400">
          Rollout percentage
        </label>
        <span className="font-mono text-sm font-semibold text-slate-100">
          {localValue}%
        </span>
      </div>

      <input
        id={`rollout-${flag._id}`}
        aria-label={`Rollout percentage for ${flag.name}`}
        type="range"
        min="0"
        max={maxValue}
        step="5"
        value={Math.min(localValue, maxValue)}
        disabled={disabled || committing}
        onChange={(event) => setLocalValue(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={handleKeyUp}
        className="w-full cursor-pointer accent-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
      />

      <div className="mt-1 flex justify-between text-[11px] text-slate-600">
        <span>0%</span>
        <span>50%</span>
        <span>100%</span>
      </div>
    </div>
  );
}


function FeatureFlagCard({
  flag,
  onToggle,
  onRollout,
  onTargeting,
  onRollback,
  onCopyEnvironment,
  onUpdate,
  onDelete,
  canManage,
  canConfigure,
  canToggle,
  canCopy,
  canDelete,
}) {
  const [roles, setRoles] = useState((flag.targeting?.explicit?.roles || []).join(", "));
  const [userIds, setUserIds] = useState((flag.targeting?.explicit?.userIds || []).join(", "));
  const [rulesText, setRulesText] = useState(
    (flag.targeting?.rules || []).map((rule) => `${rule.field} = ${rule.value}`).join("\n")
  );
  const [targetingSaving, setTargetingSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyNextPage, setHistoryNextPage] = useState(null);
  const [rollbackVersion, setRollbackVersion] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setRoles((flag.targeting?.explicit?.roles || []).join(", "));
    setUserIds((flag.targeting?.explicit?.userIds || []).join(", "));
    setRulesText((flag.targeting?.rules || []).map((rule) => `${rule.field} = ${rule.value}`).join("\n"));
  }, [flag.targeting, flag._id]);

  const saveTargeting = async () => {
    const rules = [];
    const lines = rulesText.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);

    for (const line of lines) {
      const separator = line.indexOf("=");
      const field = line.slice(0, separator).trim();
      const value = line.slice(separator + 1).trim();

      if (separator < 1 || !field || !value) {
        toast.error(`Invalid rule: "${line}". Use field = value.`);
        return;
      }

      rules.push({ field, operator: "equals", value });
    }

    setTargetingSaving(true);
    try {
      const saved = await onTargeting(flag, {
        roles: roles.split(",").map((value) => value.trim()).filter(Boolean),
        userIds: userIds.split(",").map((value) => value.trim()).filter(Boolean),
        rules,
      });

      // A Production approval request is pending, not applied configuration.
      if (saved === false) {
        setRoles((flag.targeting?.explicit?.roles || []).join(", "));
        setUserIds((flag.targeting?.explicit?.userIds || []).join(", "));
        setRulesText((flag.targeting?.rules || []).map((rule) => `${rule.field} = ${rule.value}`).join("\n"));
      }
    } catch {
      // The parent displays the API error.
    } finally {
      setTargetingSaving(false);
    }
  };

  const loadHistory = async (page = 1) => {
    const loadingMore = page > 1;
    loadingMore ? setHistoryLoadingMore(true) : setHistoryLoading(true);

    try {
      const response = await API.get(`/feature-flags/${flag._id}/versions`, {
        params: { page, limit: 10 },
      });
      const data = response.data?.data || {};
      const versions = Array.isArray(data.items) ? data.items : [];

      setHistory((current) => loadingMore ? [...current, ...versions] : versions);
      setHistoryNextPage(data.nextPage || null);
      setHistoryOpen(true);
    } catch (error) {
      toast.error(getErrorMessage(error, "Couldn't load flag history"));
    } finally {
      setHistoryLoading(false);
      setHistoryLoadingMore(false);
    }
  };

  const deleteFlag = async () => {
    const confirmed = window.confirm(`Delete ${flag.name}? This cannot be undone.`);
    if (!confirmed) return;

    setDeleting(true);
    try {
      await onDelete(flag);
    } catch {
      // The parent displays the API error.
    } finally {
      setDeleting(false);
    }
  };

  const restoreVersion = async (version) => {
    const date = new Date(version.createdAt).toLocaleString();
    const confirmed = window.confirm(`Restore ${flag.key} to the snapshot from ${date}?`);
    if (!confirmed) return;

    setRollbackVersion(version.versionId);
    try {
      await onRollback(flag, version.versionId);
      await loadHistory();
    } catch {

    } finally {
      setRollbackVersion("");
    }
  };

  return (
    <article
      className="surface p-5 transition hover:border-white/[0.14] sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${flag.enabled
                ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,.55)]"
                : "bg-slate-600"}`}
            />
            <h3 className="truncate text-base font-semibold text-slate-100">
              {flag.name}
            </h3>
          </div>
          <p className="mt-2 break-all font-mono text-xs text-indigo-300">
            {flag.key}
          </p>
        </div>

        <button
          type="button"
          disabled={!canToggle}
          title={canToggle
            ? (flag.environment === "prod"
              ? "Production toggle requires approval for Developers"
              : (flag.enabled ? "Disable flag" : "Enable flag"))
            : "Your role cannot toggle this flag"}
          aria-label={`${flag.enabled ? "Disable" : "Enable"} ${flag.name}`}
          aria-pressed={flag.enabled}
          onClick={() => onToggle(flag)}
          className={
            `relative h-6 w-11 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${flag.enabled ? "bg-emerald-500" : "bg-slate-700"}`
          }
        >
          <span
            className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${flag.enabled ? "left-6" : "left-1"}`}
          />
        </button>
      </div>

      <p className="mt-4 min-h-10 text-sm leading-5 text-slate-500">
        {flag.description || "No description added for this flag."}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-secondary !py-1.5 text-[11px]"
          disabled={!canCopy}
          onClick={() => onCopyEnvironment(flag)}
          title="Create a disabled copy in the other environment"
        >
          Copy to {flag.environment === "prod" ? "Development" : "Production"}
        </button>

        {canConfigure && (
          <button
            type="button"
            className="btn-secondary !py-1.5 text-[11px]"
            onClick={() => setEditOpen(true)}
          >
            Edit details
          </button>
        )}

        {canDelete && (
          <button
            type="button"
            className="btn-secondary !py-1.5 text-[11px] text-red-300"
            disabled={deleting}
            onClick={deleteFlag}
          >
            {deleting ? "Deleting…" : "Delete"}
          </button>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className={`rounded-md border px-2 py-1 text-[11px] font-semibold uppercase tracking-wider ${flag.environment === "prod"
          ? "border-amber-400/20 bg-amber-400/[0.06] text-amber-200"
          : "border-sky-400/20 bg-sky-400/[0.06] text-sky-200"}`}>
          {flag.environment || "dev"}
        </span>
        <span className="rounded-md border border-white/[0.08] px-2 py-1 text-[11px] text-slate-500">
          {flag.type || "boolean"}
        </span>
        <span className="ml-auto text-xs text-slate-500">
          {flag.enabled ? "Enabled" : "Disabled"}
        </span>
      </div>

      <RolloutSlider flag={flag} onCommit={onRollout} disabled={!canConfigure} />

      {flag.enabled && Number(flag.rolloutPercentage || 0) === 0 && (
        <p className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2 text-xs leading-5 text-amber-100">
          Rollout is 0%, so percentage-based delivery is off. Explicit User ID or Role
          targets can still receive the flag; attribute rules only filter percentage
          rollout and do not bypass 0%.
        </p>
      )}

      <div className="mt-5 border-t border-white/[0.07] pt-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-xs font-semibold text-slate-300">Targeting</p>
          <span className="text-right text-[11px] text-slate-600">
            Roles / IDs: comma separated · Rules: one per line
          </span>
        </div>

        <label className="mb-1 block text-[11px] text-slate-500" htmlFor={`roles-${flag._id}`}>
          Explicit role targets
        </label>
        <input
          id={`roles-${flag._id}`}
          className="input-control !py-2 font-mono text-xs"
          placeholder="e.g. beta_tester, admin"
          disabled={!canConfigure}
          value={roles}
          onChange={(event) => setRoles(event.target.value)}
        />
        <p className="mt-1 text-[11px] leading-4 text-slate-600">
          Examples only. Leave blank when no role override is needed.
        </p>

        <label className="mb-1 mt-3 block text-[11px] text-slate-500" htmlFor={`users-${flag._id}`}>
          Explicit user ID targets
        </label>
        <input
          id={`users-${flag._id}`}
          className="input-control !py-2 font-mono text-xs"
          placeholder="e.g. user_123, user_456"
          disabled={!canConfigure}
          value={userIds}
          onChange={(event) => setUserIds(event.target.value)}
        />
        <p className="mt-1 text-[11px] leading-4 text-slate-600">
          Examples only. Leave blank when no user override is needed.
        </p>

        <label className="mb-1 mt-3 block text-[11px] text-slate-500" htmlFor={`rules-${flag._id}`}>
          Attribute rules <span className="text-slate-600">(all lines must match)</span>
        </label>
        <textarea
          id={`rules-${flag._id}`}
          rows={2}
          className="input-control resize-y !py-2 font-mono text-xs"
          placeholder={"country = IN\nplan.tier = pro"}
          disabled={!canConfigure}
          value={rulesText}
          onChange={(event) => setRulesText(event.target.value)}
        />
        <p className="mt-1 text-[11px] leading-4 text-slate-600">
          All rules must match. Equality checks support nested attributes, for example
          <code> plan.tier = pro</code>. Rules narrow percentage rollout; they do not
          override a 0% rollout.
        </p>

        {canConfigure && (
          <button
            type="button"
            disabled={targetingSaving}
            onClick={saveTargeting}
            className="btn-secondary mt-3 w-full !py-2 text-xs"
          >
            {targetingSaving ? "Saving targeting…" : "Save targeting"}
          </button>
        )}

        <div className="mt-4 border-t border-white/[0.07] pt-3">
          <button
            type="button"
            disabled={historyLoading || historyLoadingMore}
            onClick={historyOpen ? () => setHistoryOpen(false) : () => loadHistory(1)}
            className="btn-secondary w-full !py-2 text-xs"
          >
            {historyLoading
              ? "Loading history…"
              : historyOpen ? "Hide version history" : "View version history"}
          </button>

          {historyOpen && (
            <div className="mt-3 space-y-2">
              {history.length === 0 ? (
                <p className="rounded-lg border border-dashed border-white/10 p-3 text-xs text-slate-500">
                  No history recorded yet.
                </p>
              ) : (
                history.map((version) => {
                  const restorable = version.restorable === true;
                  const actorName = version.actor?.name || version.actor?.email || version.changedBy || "System";

                  return (
                    <div
                      key={version.versionId}
                      className="rounded-xl border border-white/[0.07] bg-[#0e0e10] p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-200">
                            {version.action.replaceAll("_", " ")}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {version.createdAt
                              ? new Date(version.createdAt).toLocaleString()
                              : "Unknown time"}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-500">
                            by {actorName} · {version.actorRole || "unknown"}
                          </p>
                        </div>

                        <button
                          type="button"
                          disabled={!canManage || !restorable || historyLoading || historyLoadingMore || Boolean(rollbackVersion)}
                          title={!restorable
                            ? "This legacy entry has no full flag snapshot"
                            : !canManage ? "Only Owners and Admins can restore a version" : "Restore this snapshot"}
                          onClick={() => restoreVersion(version)}
                          className="rounded-lg border border-white/10 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {rollbackVersion === version.versionId ? "Restoring…" : "Restore"}
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-500">
                        <span>{version.snapshot?.enabled ? "Enabled" : "Disabled"}</span>
                        <span>·</span>
                        <span>{version.snapshot?.rolloutPercentage ?? "—"}% rollout</span>
                      </div>
                    </div>
                  );
                })
              )}
              {historyNextPage && (
                <button
                  type="button"
                  disabled={historyLoadingMore}
                  onClick={() => loadHistory(historyNextPage)}
                  className="btn-secondary w-full !py-2 text-xs"
                >
                  {historyLoadingMore ? "Loading older versions…" : "Load older versions"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {editOpen && (
        <EditFlagModal
          flag={flag}
          onClose={() => setEditOpen(false)}
          onUpdate={onUpdate}
        />
      )}
    </article>
  );
}




export default FeatureFlagCard;
