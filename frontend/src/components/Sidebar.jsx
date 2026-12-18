
import { NavLink, useNavigate } from "react-router-dom";
import { useContext, useState } from "react";
import { AuthContext } from "../context/AuthContext.jsx";
import toast from "react-hot-toast";

const navItems = [
  { to: "/dashboard", label: "Feature flags", icon: "◈" },
  { to: "/analytics", label: "Analytics", icon: "▥" },
  { to: "/logs", label: "Event logs", icon: "≋" },
  { to: "/activity", label: "Audit activity", icon: "◷" },
  { to: "/developers", label: "SDK & API", icon: "⌘" },
  { to: "/ai", label: "AI Assistant", icon: "✦", highlight: true },
];

function Sidebar() {
  const {
    user,
    project,
    projects,
    switchProject,
    createProject,
    renameProject,
    archiveProject,
    logout,
  } = useContext(AuthContext);

  const navigate = useNavigate();

  const [switching, setSwitching] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const showProjectError = (error, message) => {
    toast.error(
      error?.response?.data?.message || error.message || message
    );
  };

  const handleProjectChange = async (projectId) => {
    setProjectMenuOpen(false);

    if (!projectId || projectId === project?.id) return;

    setSwitching(true);

    try {
      await switchProject(projectId);
    } catch (error) {
      showProjectError(error, "Could not switch project");
    } finally {
      setSwitching(false);
    }
  };

  const handleCreateProject = async () => {
    const name = window.prompt("Name your new FlagPilot project:");

    if (name === null) return;

    setSwitching(true);

    try {
      await createProject(name);
      toast.success("Project created");
    } catch (error) {
      showProjectError(error, "Could not create project");
    } finally {
      setSwitching(false);
    }
  };

  const handleRenameProject = async () => {
    const name = window.prompt(
      "Rename this project:",
      project?.name || ""
    );

    if (
      name === null ||
      !name.trim() ||
      name.trim() === project?.name
    ) {
      return;
    }

    setSwitching(true);

    try {
      await renameProject(name.trim());
      toast.success("Project renamed");
    } catch (error) {
      showProjectError(error, "Could not rename project");
    } finally {
      setSwitching(false);
    }
  };

  const handleArchiveProject = async () => {
    if (!project) return;

    const confirmed = window.confirm(
      `Archive ${project.name}? Its data and audit history will be retained. You need another active project to continue.`
    );

    if (!confirmed) return;

    setSwitching(true);

    try {
      const nextProject = await archiveProject();

      toast.success(
        nextProject
          ? "Project archived. Switched to another project."
          : "Project archived. Create or join a project to continue."
      );
    } catch (error) {
      showProjectError(error, "Could not archive project");
    } finally {
      setSwitching(false);
    }
  };

  const handleLogout = async () => {
    if (loggingOut) return;

    setLoggingOut(true);

    try {
      const serverRevoked = await logout();

      if (!serverRevoked) {
        toast.error(
          "Signed out locally, but the server could not confirm session revocation. Check your connection and sign out again."
        );
      }

      navigate("/login", { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  const userInitial = (
    user?.name || user?.email || "U"
  ).slice(0, 1).toUpperCase();

  return (
    <aside className="flex min-h-0 w-full shrink-0 flex-col border-b border-white/[0.07] bg-[#0c0c0f] px-4 py-5 md:sticky md:top-0 md:h-screen md:min-h-screen md:w-[250px] md:border-b-0 md:border-r md:border-r-zinc-800/80 md:px-4 md:py-6">

      {/* Brand */}

      <div className="flex items-center gap-3 px-2">
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-lg font-bold text-red-400 shadow-lg shadow-red-950/20">
          F
          <span className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-[#0c0c0f] bg-emerald-400" />
        </div>

        <div className="min-w-0">
          <p className="text-[15px] font-bold tracking-tight text-zinc-100">
            FlagPilot
          </p>
          <p className="mt-0.5 text-[11px] font-medium tracking-wide text-zinc-500">
            RELEASE INTELLIGENCE
          </p>
        </div>
      </div>

      {}

      <div className="mt-8">
        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
            Workspace
          </span>

          <span className="rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[9px] font-medium text-zinc-500">
            PROJECT
          </span>
        </div>

        <div className="rounded-xl border border-zinc-800/90 bg-[#131316] p-2.5 transition hover:border-zinc-700">
          <div className="flex items-center gap-2.5 px-1">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-sm font-semibold text-zinc-300">
              {(project?.name || "P").slice(0, 1).toUpperCase()}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-zinc-200">
                {project?.name || "No active project"}
              </p>
              <p className="mt-0.5 text-[10px] capitalize text-zinc-500">
                {project?.role || "Select a project"}
              </p>
            </div>
          </div>

          <div
            className="relative mt-3"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setProjectMenuOpen(false);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setProjectMenuOpen(false);
            }}
          >
            <span id="active-project-label" className="sr-only">
              Active project
            </span>
            <button
              id="active-project"
              type="button"
              disabled={switching || !projects?.length}
              aria-labelledby="active-project-label active-project-value"
              aria-haspopup="menu"
              aria-expanded={projectMenuOpen}
              aria-controls="active-project-menu"
              onClick={() => setProjectMenuOpen((open) => !open)}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#0c0c0f] px-2.5 py-2.5 text-left text-xs text-zinc-200 outline-none transition hover:border-red-500/35 hover:bg-[#111114] focus-visible:ring-2 focus-visible:ring-red-400/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span id="active-project-value" className="min-w-0 flex-1 truncate font-medium">
                {project ? `${project.name} · ${project.role}` : "Select a project"}
              </span>
              <span
                aria-hidden="true"
                className={`shrink-0 text-[10px] text-zinc-500 transition-transform ${projectMenuOpen ? "rotate-180" : ""}`}
              >
                ▼
              </span>
            </button>

            {projectMenuOpen && (
              <div
                id="active-project-menu"
                role="menu"
                aria-labelledby="active-project-label"
                className="absolute left-0 right-0 top-full z-50 mt-2 max-h-64 overflow-y-auto rounded-xl border border-zinc-700/90 bg-[#111114] p-1.5 shadow-2xl shadow-black/60 ring-1 ring-white/[0.04]"
              >
                {(projects || []).map((item) => {
                  const isActive = item.id === project?.id;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      disabled={switching}
                      onClick={() => void handleProjectChange(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition disabled:opacity-50 ${isActive
                        ? "bg-red-500/[0.09] text-red-200"
                        : "text-zinc-300 hover:bg-white/[0.06] hover:text-white"}`}
                    >
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${isActive
                        ? "bg-red-500/15 text-red-300"
                        : "bg-zinc-800 text-zinc-400"}`}>
                        {(item.name || "P").slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">
                          {item.name}
                        </span>
                        <span className={`mt-0.5 block text-[10px] capitalize ${isActive ? "text-red-300/70" : "text-zinc-500"}`}>
                          {item.role}
                        </span>
                      </span>
                      {isActive && (
                        <span aria-hidden="true" className="shrink-0 text-xs text-red-300">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleCreateProject}
            disabled={switching}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-700/80 px-2 py-2 text-xs font-medium text-zinc-400 transition hover:border-red-500/40 hover:bg-red-500/[0.04] hover:text-red-300 disabled:opacity-50"
          >
            <span className="text-base leading-none">+</span>
            Create project
          </button>

          {project?.role === "owner" && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={switching}
                onClick={handleRenameProject}
                className="rounded-lg border border-zinc-800 px-2 py-2 text-[11px] font-medium text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200 disabled:opacity-50"
              >
                Rename
              </button>

              <button
                type="button"
                disabled={switching}
                onClick={handleArchiveProject}
                className="rounded-lg border border-red-500/20 px-2 py-2 text-[11px] font-medium text-red-400 transition hover:border-red-500/40 hover:bg-red-500/[0.06] disabled:opacity-50"
              >
                Archive
              </button>
            </div>
          )}
        </div>
      </div>

      {}

      <nav
        className="mt-8 flex flex-col gap-1"
        aria-label="Main navigation"
      >
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Platform
        </p>

        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `group relative flex items-center gap-3 rounded-lg border px-3 py-2.5 text-[13px] transition-all duration-200 ${
                isActive
                  ? "border-red-500/20 bg-red-500/[0.09] font-semibold text-red-300"
                  : "border-transparent text-zinc-400 hover:border-zinc-800/80 hover:bg-white/[0.035] hover:text-zinc-100"
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span className="absolute bottom-2 left-0 top-2 w-[2px] rounded-r-full bg-red-500" />
                )}

                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-base transition ${
                    isActive
                      ? "bg-red-500/10 text-red-400"
                      : "text-zinc-500 group-hover:bg-zinc-800/70 group-hover:text-zinc-200"
                  }`}
                  aria-hidden="true"
                >
                  {item.icon}
                </span>

                <span className="flex-1">
                  {item.label}
                </span>

                {item.highlight && (
                  <span className="rounded-md border border-red-500/20 bg-red-500/[0.08] px-1.5 py-0.5 text-[9px] font-semibold text-red-300">
                    AI
                  </span>
                )}

                {isActive && (
                  <span className="h-1.5 w-1.5 rounded-full bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.6)]" />
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {}

      <div className="mt-8 rounded-xl border border-zinc-800/80 bg-gradient-to-br from-[#171719] to-[#101012] p-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/15 bg-emerald-500/[0.08] text-sm text-emerald-400">
            ✓
          </div>

          <div>
            <p className="text-xs font-semibold text-zinc-200">
              Release workflow
            </p>
            <p className="mt-0.5 text-[10px] text-zinc-500">
              Development first
            </p>
          </div>
        </div>

        <p className="mt-3 text-[11px] leading-[1.7] text-zinc-500">
          Test changes in Development first. Use approvals for Production changes and audit activity for server-recorded history.
        </p>
      </div>

     

      <div className="mt-auto pt-6">
        <div className="mb-3 h-px bg-zinc-800/80" />

        <div className="flex items-center gap-2.5 rounded-xl border border-transparent px-2 py-2 transition hover:border-zinc-800 hover:bg-white/[0.025]">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-gradient-to-br from-zinc-700 to-zinc-900 text-xs font-bold text-zinc-100">
            {userInitial}
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-zinc-200">
              {user?.name || user?.email || "Signed-in user"}
            </p>

            <p className="mt-0.5 text-[10px] capitalize text-zinc-500">
              {project?.role || "member"}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            aria-label="Log out of FlagPilot"
            title="Log out"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-sm text-zinc-500 transition hover:border-red-500/30 hover:bg-red-500/[0.08] hover:text-red-400 disabled:cursor-wait disabled:opacity-50"
          >
            {loggingOut ? "…" : "↗"}
          </button>
        </div>
      </div>
    </aside>
  );
}

export default Sidebar;
