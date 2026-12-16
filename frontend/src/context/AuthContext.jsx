/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useEffect, useState } from "react";
import API, { getAccessToken, restoreSession, setAccessToken } from "../api/axios.js";

export const AuthContext = createContext();

const ACTIVE_PROJECT_KEY = "flagpilot_active_project_id";

const clearProjectStorage = () => {
  [ACTIVE_PROJECT_KEY, "flagpilot_client_key_dev", "flagpilot_client_key_prod"]
    .forEach((key) => localStorage.removeItem(key));
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [project, setProject] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectLoading, setProjectLoading] = useState(true);

  const loadProjects = useCallback(async () => {
    if (!getAccessToken()) {
      setProjects([]);
      return [];
    }
    const response = await API.get("/projects");
    const items = Array.isArray(response.data?.data) ? response.data.data : [];
    setProjects(items);
    return items;
  }, []);

  const loadProject = useCallback(async (showLoading = true) => {
    if (!getAccessToken()) {
      setProject(null);
      localStorage.removeItem("flagpilot_client_key_dev");
      localStorage.removeItem("flagpilot_client_key_prod");
      if (showLoading) setProjectLoading(false);
      return null;
    }

    if (showLoading) setProjectLoading(true);
    try {
      const response = await API.get("/projects/current");
      const next = response.data?.data || null;
      setProject(next);
      if (next?.role) {
        setUser((current) => current
          ? { ...current, role: next.role, projectId: next.id }
          : current
        );
      }
      if (next?.clientKeys?.dev) localStorage.setItem("flagpilot_client_key_dev", next.clientKeys.dev);
      else localStorage.removeItem("flagpilot_client_key_dev");
      if (next?.clientKeys?.prod) localStorage.setItem("flagpilot_client_key_prod", next.clientKeys.prod);
      else localStorage.removeItem("flagpilot_client_key_prod");
      return next;
    } finally {
      if (showLoading) setProjectLoading(false);
    }
  }, []);

  const chooseInitialProject = useCallback(async (preferredProjectId = null) => {
    const available = await loadProjects();
    const savedId = localStorage.getItem(ACTIVE_PROJECT_KEY);
    const selected = available.find(
      (item) => String(item.id) === String(preferredProjectId || savedId)
    ) || available[0];
    if (!selected) {
      setProject(null);
      clearProjectStorage();
      return null;
    }

    localStorage.setItem(ACTIVE_PROJECT_KEY, selected.id);
    await API.post(`/projects/${selected.id}/select`, {});
    await loadProject(false);
    return selected;
  }, [loadProjects, loadProject]);

  useEffect(() => {
    let active = true;
    localStorage.removeItem("token");
    localStorage.removeItem("refreshToken");

    const bootstrap = async () => {
      const token = await restoreSession();
      if (!active) return;
      if (!token) {
        setUser(null);
        setProject(null);
        setProjects([]);
        clearProjectStorage();
        setProjectLoading(false);
        return;
      }

      try {
        const selectedProject = await chooseInitialProject();
        if (!active) return;

        const me = await API.get("/auth/me");
        const currentUser = me.data?.user || null;

        if (currentUser && selectedProject) {
          currentUser.role = selectedProject.role;
          currentUser.projectId = selectedProject.id;
        }

        if (active) {
          setUser(currentUser);
          setProjectLoading(false);
        }
      } catch {
        if (!active) return;

        await API.post("/auth/logout", {}).catch(() => {});
        setAccessToken(null);
        setUser(null);
        setProject(null);
        setProjects([]);
        clearProjectStorage();
        setProjectLoading(false);
      }
    };

    bootstrap();
    return () => {
      active = false;
    };
  }, [chooseInitialProject]);

  const login = async (data) => {
    setProjectLoading(true);
    setAccessToken(data.accessToken);
    clearProjectStorage();
    setProject(null);
    setProjects([]);
    setUser(data.user || null);

    try {
      await chooseInitialProject(data.user?.projectId || null);
      setProjectLoading(false);
    } catch (error) {
      await API.post("/auth/logout", {}).catch(() => {});
      setAccessToken(null);
      setUser(null);
      setProject(null);
      setProjects([]);
      setProjectLoading(false);
      clearProjectStorage();
      throw error;
    }
  };

  const logout = async () => {
    let serverRevoked = false;

    try {
      await API.post("/auth/logout", {});
      serverRevoked = true;
    } catch {
      // Clear the browser session even when the server cannot be reached.
    }

    setAccessToken(null);
    setUser(null);
    setProject(null);
    setProjects([]);
    clearProjectStorage();
    setProjectLoading(false);

    return serverRevoked;
  };

  const switchProject = async (projectId) => {
    let available = projects;
    let target = available.find((item) => String(item.id) === String(projectId));

    if (!target) {
      available = await loadProjects();
      target = available.find((item) => String(item.id) === String(projectId));
    }
    if (!target) throw new Error("You do not have access to that project");
    const previousId = localStorage.getItem(ACTIVE_PROJECT_KEY);
    localStorage.removeItem("flagpilot_client_key_dev");
    localStorage.removeItem("flagpilot_client_key_prod");
    localStorage.setItem(ACTIVE_PROJECT_KEY, target.id);
    setProjectLoading(true);
    try {
      await API.post(`/projects/${target.id}/select`, {});
      await loadProject();
      return target;
    } catch (error) {
      if (previousId) {
        localStorage.setItem(ACTIVE_PROJECT_KEY, previousId);
        await API.post(`/projects/${previousId}/select`, {}).catch(() => {
          localStorage.removeItem(ACTIVE_PROJECT_KEY);
        });
      } else {
        localStorage.removeItem(ACTIVE_PROJECT_KEY);
      }

      await loadProject().catch(() => {
        setProject(null);
        localStorage.removeItem("flagpilot_client_key_dev");
        localStorage.removeItem("flagpilot_client_key_prod");
        setProjectLoading(false);
      });
      throw error;
    }
  };

  const createProject = async (name) => {
    const response = await API.post("/projects", { name });
    const created = response.data?.data;

    if (!created?.id) {
      throw new Error("The server did not return the new project ID");
    }


    return switchProject(created.id);
  };

  const renameProject = async (name) => {
    const response = await API.patch("/projects/current", { name });
    const updated = response.data?.data;
    setProject((current) => current ? { ...current, name: updated?.name || name } : current);
    setProjects((current) => current.map((item) => (
      String(item.id) === String(project?.id)
        ? { ...item, name: updated?.name || name }
        : item
    )));
    return updated;
  };

  const archiveProject = async () => {
    await API.delete("/projects/current");
    const available = await loadProjects();
    setProject(null);
    if (!available.length) {
      clearProjectStorage();
      setProjectLoading(false);
      return null;
    }

    await switchProject(available[0].id);
    return available[0];
  };

  const rotateClientKey = async (environment) => {
    const response = await API.post("/projects/current/rotate-client-key", { environment });
    const clientKey = response.data?.data?.clientKey;
    if (!clientKey) throw new Error("The server did not return the new client key");
    localStorage.setItem(`flagpilot_client_key_${environment}`, clientKey);
    setProject((current) => current ? { ...current, clientKeys: { ...current.clientKeys, [environment]: clientKey } } : current);
    return clientKey;
  };

  const contextValue = {
    user,
    project,
    projects,
    projectLoading,
    login,
    logout,
    switchProject,
    createProject,
    renameProject,
    archiveProject,
    rotateClientKey,
  };

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};
