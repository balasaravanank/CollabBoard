/**
 * The signed-in person, for the whole app.
 *
 * It holds the answer to one question - who is signed in, and which workspaces they belong to - and it
 * is read once on load. Screens never guess: a signed-out visitor gets the landing or sign in, and a
 * screen that needs an account waits for this to settle rather than flashing an empty shell.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, type ApiUser, type ApiWorkspace } from "./api";

type Status = "loading" | "signed-out" | "signed-in";

interface AuthState {
  status: Status;
  user: ApiUser | null;
  workspaces: ApiWorkspace[];
  activeWorkspace: ApiWorkspace | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: { email: string; name: string; password: string; invite?: string; workspaceName?: string }) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  setActiveWorkspace: (id: string) => void;
  updateUser: (user: ApiUser) => void;
}

const AuthContext = createContext<AuthState | null>(null);
const ACTIVE_KEY = "collabboard.activeWorkspace";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<ApiUser | null>(null);
  const [workspaces, setWorkspaces] = useState<ApiWorkspace[]>([]);
  const [activeId, setActiveId] = useState<string | null>(() => localStorage.getItem(ACTIVE_KEY));

  const apply = useCallback((payload: { user: ApiUser; workspaces: ApiWorkspace[] }) => {
    setUser(payload.user);
    setWorkspaces(payload.workspaces);
    setStatus("signed-in");
    const stored = localStorage.getItem(ACTIVE_KEY);
    const chosen = payload.workspaces.find((workspace) => workspace.id === stored) ?? payload.workspaces[0];
    if (chosen) {
      setActiveId(chosen.id);
      localStorage.setItem(ACTIVE_KEY, chosen.id);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      apply(await api.me());
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null);
        setWorkspaces([]);
        setStatus("signed-out");
        return;
      }
      setStatus("signed-out");
    }
  }, [apply]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      apply(await api.login({ email, password }));
    },
    [apply],
  );

  const signUp = useCallback(
    async (input: { email: string; name: string; password: string; invite?: string; workspaceName?: string }) => {
      apply(await api.signup(input));
    },
    [apply],
  );

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      localStorage.removeItem(ACTIVE_KEY);
      setUser(null);
      setWorkspaces([]);
      setStatus("signed-out");
    }
  }, []);

  const setActiveWorkspace = useCallback((id: string) => {
    localStorage.setItem(ACTIVE_KEY, id);
    setActiveId(id);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      workspaces,
      activeWorkspace: workspaces.find((workspace) => workspace.id === activeId) ?? workspaces[0] ?? null,
      signIn,
      signUp,
      signOut,
      refresh,
      setActiveWorkspace,
      updateUser: setUser,
    }),
    [status, user, workspaces, activeId, signIn, signUp, signOut, refresh, setActiveWorkspace],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
