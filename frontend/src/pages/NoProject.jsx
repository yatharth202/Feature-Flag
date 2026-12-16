import { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { AuthContext } from "../context/AuthContext.jsx";
import { getErrorMessage } from "../api/axios.js";

function NoProject() {
  const { user, createProject, logout } = useContext(AuthContext);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();

  const handleLogout = async () => {
    const serverRevoked = await logout();

    if (!serverRevoked) {
      toast.error("Signed out locally, but the server could not confirm session revocation.");
    }

    navigate("/login", { replace: true });
  };

  const handleCreateProject = async (event) => {
    event.preventDefault();

    if (!name.trim()) {
      toast.error("Enter a project name");
      return;
    }

    setCreating(true);

    try {
      await createProject(name.trim());
      toast.success("Project created");
      navigate("/dashboard", { replace: true });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not create project"));
    } finally {
      setCreating(false);
    }
  };

  return (
    <main className="grid min-h-screen place-items-center bg-[#09090b] px-5 py-10 text-slate-100">
      <section className="surface w-full max-w-lg p-6 sm:p-8">
        <p className="eyebrow">Workspace setup</p>
        <h1 className="mt-2 text-2xl font-semibold text-white">
          No project is connected to your account
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-400">
          You are signed in as {user?.email}. Create a new project or open the invitation link sent by your teammate.
        </p>

        <form onSubmit={handleCreateProject} className="mt-7 space-y-4">
          <div>
            <label htmlFor="project-name" className="mb-2 block text-sm font-medium text-slate-300">
              New project name
            </label>
            <input
              id="project-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              placeholder="My project"
              className="input-control !py-3"
              required
            />
          </div>

          <button type="submit" disabled={creating} className="btn-primary w-full !py-3">
            {creating ? "Creating project…" : "Create project"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-500">
          Have an invitation? Open the invitation link you received.
        </p>

        <button
          type="button"
          onClick={handleLogout}
          className="mt-4 w-full text-center text-sm text-slate-500 hover:text-slate-300"
        >
          Sign out
        </button>

      </section>
    </main>
  );
}

export default NoProject;
