import { useCallback, useContext, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import Sidebar from "../components/Sidebar.jsx";
import FeatureFlagCard from "../components/FeatureFlagCard.jsx";
import { CreateFlagModal } from "../components/FeatureFlagModals.jsx";
import API, { getErrorMessage } from "../api/axios.js";
import { AuthContext } from "../context/AuthContext.jsx";

function Dashboard() {
  const { project, projectLoading } = useContext(AuthContext);
  const [flags, setFlags] = useState([]);
  const [env, setEnv] = useState("dev");
  const [environmentMenuOpen, setEnvironmentMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const flagsRequestId = useRef(0);

  const canManage = project?.role === "owner" || project?.role === "admin";
  const isDeveloper = project?.role === "developer";
  const canConfigure = canManage || isDeveloper;
  const canToggle = canManage || isDeveloper;
  const canCreate = canManage || (isDeveloper && env === "dev");
  const canCopy = canManage || isDeveloper;

  const fetchFlags = useCallback(async () => {
    const requestId = flagsRequestId.current + 1;
    flagsRequestId.current = requestId;

  
    if (!project?.id || projectLoading) {
      setFlags([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const response = await API.get("/feature-flags", { params: { environment: env } });
      if (requestId !== flagsRequestId.current) return;

      const data = Array.isArray(response.data?.data) ? response.data.data : [];
      setFlags(data);
    } catch (error) {
      if (requestId === flagsRequestId.current) {
        toast.error(getErrorMessage(error, "Failed to load feature flags"));
      }
    } finally {
      if (requestId === flagsRequestId.current) {
        setLoading(false);
      }
    }
  }, [env, project?.id, projectLoading]);


  useEffect(() => {
    setFlags([]);
  }, [project?.id, env]);

  useEffect(() => {
    fetchFlags();
  }, [fetchFlags]);
  const counts = {
    total: flags.length,
    enabled: flags.filter((flag) => flag.enabled).length,
    rollout: flags.filter((flag) => flag.rolloutPercentage > 0 && flag.rolloutPercentage < 100).length,
    disabled: flags.filter((flag) => !flag.enabled).length,
  };

  const filteredFlags = flags.filter((flag) => {
    const searchText = `${flag.name} ${flag.key} ${flag.description || ""}`.toLowerCase();
    return searchText.includes(search.toLowerCase().trim());
  });

  const patchFlagFromServer = (serverFlag) => {
    setFlags((previous) => previous.map((flag) => (
      flag._id === serverFlag._id ? serverFlag : flag
    )));
  };

  const createFlag = async (form) => {
    try {
      await API.post("/feature-flags", {
        ...form,
        rolloutPercentage: Number(form.rolloutPercentage),
        enabled: false,
      });
      toast.success("Feature flag created");
      setShowCreate(false);
      await fetchFlags();
    } catch (error) {
      toast.error(getErrorMessage(error, "Couldn't create feature flag"));
      throw error;
    }
  };

  const updateFlag = async (flag, updates) => {
    try {
      const response = await API.patch(`/feature-flags/${flag._id}/settings`, updates);

      if (response.status === 202) {
        toast.success("Production changes submitted for approval");
        return false;
      }

      patchFlagFromServer(response.data.data);
      toast.success("Feature flag updated");
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Couldn't update feature flag"));
      throw error;
    }
  };

  const deleteFlag = async (flag) => {
    try {
      await API.delete(`/feature-flags/${flag._id}`);
      setFlags((previous) => previous.filter((item) => item._id !== flag._id));
      toast.success("Feature flag deleted");
    } catch (error) {
      toast.error(getErrorMessage(error, "Couldn't delete feature flag"));
      throw error;
    }
  };

  const toggleFlag = async (flag) => {
    try {
      const response = await API.put(`/feature-flags/${flag._id}`, {
        enabled: !flag.enabled,
      });

      if (response.status === 202) {
        toast.success("Production toggle submitted for approval");
        return;
      }

      patchFlagFromServer(response.data.data);
      toast.success(`Flag ${!flag.enabled ? "enabled" : "disabled"}`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Couldn't update flag"));
    }
  };

  const updateRollout = async (flag, rolloutPercentage) => {
    try {
      const response = await API.patch(`/feature-flags/${flag._id}/settings`, {
        rolloutPercentage,
      });

      if (response.status === 202) {
        toast.success("Production rollout change submitted for approval");
        return false;
      }

      patchFlagFromServer(response.data.data);
      toast.success("Rollout updated");
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Couldn't update rollout"));
      throw error;
    }
  };

  const updateTargeting = async (flag, targeting) => {
    try {
      const response = await API.put(`/feature-flags/${flag._id}/targeting`, {
        explicit: {
          roles: targeting.roles,
          userIds: targeting.userIds,
        },
        rules: targeting.rules,
      });

      if (response.status === 202) {
        toast.success("Production targeting submitted for approval");
        return false;
      }

      patchFlagFromServer(response.data.data);
      toast.success("Targeting rules saved");
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Couldn't save targeting"));
      throw error;
    }
  };

  const copyFlagToOtherEnvironment = async (flag) => {
    const targetEnvironment = flag.environment === "prod" ? "dev" : "prod";
    const label = targetEnvironment === "dev" ? "Development" : "Production";

    try {
      const response = await API.post(`/feature-flags/${flag._id}/copy-environment`, {
        environment: targetEnvironment,
      });

      if (response.status === 202) {
        toast.success("Production copy submitted for approval");
        return;
      }

      toast.success(`Created a disabled copy in ${label}`);
      setEnv(targetEnvironment);
    } catch (error) {
      toast.error(getErrorMessage(error, `Couldn't copy flag to ${label}`));
    }
  };

  const rollbackFlag = async (flag, versionId) => {
    try {
      const response = await API.post(`/feature-flags/${flag._id}/rollback`, { versionId });
      patchFlagFromServer(response.data.data);
      toast.success("Feature flag restored to the selected version");
    } catch (error) {
      toast.error(getErrorMessage(error, "Couldn't restore flag version"));
      throw error;
    }
  };

  const flagSummary = [
    { label: "Total flags", value: counts.total, icon: "◈", accent: "text-indigo-300", note: "In this environment" },
    { label: "Enabled", value: counts.enabled, icon: "●", accent: "text-emerald-300", note: "Currently switched on" },
    { label: "Partial rollout", value: counts.rollout, icon: "◌", accent: "text-red-300", note: "Between 1% and 99%" },
    { label: "Disabled", value: counts.disabled, icon: "○", accent: "text-slate-300", note: "Currently switched off" },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-slate-100 md:flex-row">
      <Sidebar />

      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
        <div className="mx-auto max-w-[1500px]">
          <header className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div>
              <div className="eyebrow">Project / Flags</div>
              <h1 className="page-title mt-2">Feature flags</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
                Create flags, choose who gets a feature, and change the rollout without rebuilding your app.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="relative"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) {
                    setEnvironmentMenuOpen(false);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setEnvironmentMenuOpen(false);
                }}
              >
                <span className="sr-only" id="environment-label">Environment</span>
                <button
                  id="environment-select"
                  type="button"
                  aria-labelledby="environment-label environment-value"
                  aria-haspopup="menu"
                  aria-expanded={environmentMenuOpen}
                  aria-controls="environment-menu"
                  onClick={() => setEnvironmentMenuOpen((open) => !open)}
                  className="inline-flex h-10 min-w-[164px] items-center justify-between gap-4 rounded-lg border border-white/[0.09] bg-[#121216] px-3.5 text-sm font-medium text-slate-200 shadow-sm transition hover:border-red-400/30 hover:bg-[#17171b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/60"
                >
                  <span id="environment-value" className="flex items-center gap-2.5">
                    <span className={`h-1.5 w-1.5 rounded-full ${env === "dev" ? "bg-sky-400" : "bg-amber-400"}`} />
                    {env === "dev" ? "Development" : "Production"}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`text-xs text-slate-500 transition-transform ${environmentMenuOpen ? "rotate-180" : ""}`}
                  >
                    ▼
                  </span>
                </button>

                {environmentMenuOpen && (
                  <div
                    id="environment-menu"
                    role="menu"
                    aria-labelledby="environment-label"
                    className="absolute right-0 top-full z-40 mt-2 w-full overflow-hidden rounded-xl border border-white/10 bg-[#111114] p-1.5 shadow-2xl shadow-black/50 ring-1 ring-white/5"
                  >
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={env === "dev"}
                      onClick={() => {
                        setEnv("dev");
                        setEnvironmentMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition ${env === "dev" ? "bg-sky-400/10 text-sky-200" : "text-slate-300 hover:bg-white/[0.06] hover:text-white"}`}
                    >
                      Development
                      {env === "dev" && <span aria-hidden="true" className="text-xs">✓</span>}
                    </button>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={env === "prod"}
                      onClick={() => {
                        setEnv("prod");
                        setEnvironmentMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm transition ${env === "prod" ? "bg-amber-400/10 text-amber-200" : "text-slate-300 hover:bg-white/[0.06] hover:text-white"}`}
                    >
                      Production
                      {env === "prod" && <span aria-hidden="true" className="text-xs">✓</span>}
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="btn-primary"
                disabled={!canCreate}
                title={!canCreate ? "Developers can create flags only in Development" : "Create a feature flag"}
              >
                <span aria-hidden="true">＋</span> New flag
              </button>
            </div>
          </header>

          <section
            className="mt-8 grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4"
            aria-label="Flag overview"
          >
            {flagSummary.map((item) => (
              <div key={item.label} className="surface p-4 sm:p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-400">{item.label}</span>
                  <span className={`text-lg ${item.accent}`} aria-hidden="true">
                    {item.icon}
                  </span>
                </div>
                <p className="mt-3 text-3xl font-semibold tracking-tight text-white">
                  {item.value}
                </p>
                <p className="mt-1 text-[11px] text-slate-600">{item.note}</p>
              </div>
            ))}
          </section>

          <section className="mt-8">
            <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  Your flags
                  <span className="ml-1.5 rounded-md bg-white/[0.06] px-2 py-0.5 text-xs font-medium text-slate-400">
                    {filteredFlags.length}
                  </span>
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Update the flag, then check the result below.
                </p>
              </div>

              <div className="flex gap-2">
                <label className="relative block min-w-0 flex-1 sm:w-72 sm:flex-none">
                  <span className="absolute left-3 top-2.5 text-slate-500" aria-hidden="true">⌕</span>
                  <input
                    className="input-control !pl-9"
                    type="search"
                    placeholder="Search flags or keys…"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  onClick={fetchFlags}
                  disabled={loading}
                  className="btn-secondary"
                  aria-label="Refresh flags"
                >
                  ↻
                </button>
              </div>
            </div>

            {loading ? (
              <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {[1, 2, 3].map((item) => (
                  <div key={item} className="surface h-[360px] animate-pulse p-6">
                    <div className="h-4 w-1/3 rounded bg-white/5" />
                    <div className="mt-4 h-3 w-2/3 rounded bg-white/5" />
                    <div className="mt-12 h-2 rounded bg-white/5" />
                    <div className="mt-14 h-20 rounded bg-white/5" />
                  </div>
                ))}
              </div>
            ) : filteredFlags.length > 0 ? (
              <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                {filteredFlags.map((flag) => (
                  <FeatureFlagCard
                    key={flag._id}
                    flag={flag}
                    onToggle={toggleFlag}
                    onRollout={updateRollout}
                    onTargeting={updateTargeting}
                    onRollback={rollbackFlag}
                    onCopyEnvironment={copyFlagToOtherEnvironment}
                    onUpdate={updateFlag}
                    onDelete={deleteFlag}
                    canManage={canManage}
                    canConfigure={canConfigure}
                    canToggle={canToggle}
                    canCopy={canCopy}
                    canDelete={canManage || (isDeveloper && flag.environment === "dev")}
                  />
                ))}
              </div>
            ) : (
              <div className="surface flex min-h-64 flex-col items-center justify-center px-6 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-400/10 text-2xl text-indigo-300">
                  ◈
                </div>
                <h3 className="mt-4 text-base font-semibold text-slate-100">
                  {search ? "No matching flags" : "No flags in this environment yet"}
                </h3>
                <p className="mt-2 max-w-md text-sm leading-6 text-slate-500">
                  {search
                    ? "Try another name or key."
                    : "Create a flag for a feature you want to release gradually."}
                </p>
                {!search && canCreate && (
                  <button
                    type="button"
                    className="btn-primary mt-5"
                    onClick={() => setShowCreate(true)}
                  >
                    ＋ Create your first flag
                  </button>
                )}
              </div>
            )}
          </section>

          <footer className="mt-8 border-t border-white/[0.06] pt-4 text-[11px] text-slate-600">
            FlagPilot · Feature flag controls · Environment: {env}
          </footer>
        </div>
      </main>

      {showCreate && (
        <CreateFlagModal
          onClose={() => setShowCreate(false)}
          onCreate={createFlag}
          canCreate={canCreate}
          isDeveloper={isDeveloper}
          defaultEnvironment={env}
        />
      )}
    </div>
  );
}


export default Dashboard;
