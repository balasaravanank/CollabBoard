/**
 * Sign in, sign up, and the invite door.
 *
 * One screen with two modes rather than two near-identical pages: the fields are the same, the words
 * change, and the invite mode adds the workspace it is joining. The form says what went wrong in the
 * server's own words, because "invalid credentials" hides the one thing a person needs to know.
 */
import { useEffect, useState, type FormEvent } from "react";
import { Banner, Button, Field, Input, Spinner } from "../ui";
import { Character } from "../marketing/Characters";
import { navigate } from "../../lib/router";
import { useAuth } from "../../lib/auth";
import { api, ApiError } from "../../lib/api";

interface Props {
  mode: "login" | "signup";
  inviteToken?: string;
}

export function AuthScreen({ mode, inviteToken }: Props) {
  const { status, signIn, signUp } = useAuth();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ workspaceName: string; invitedBy: string; used: boolean; expired: boolean } | null>(null);
  const [inviteProblem, setInviteProblem] = useState<string | null>(null);

  useEffect(() => {
    if (status === "signed-in") navigate("/app", { replace: true });
  }, [status]);

  useEffect(() => {
    if (!inviteToken) return;
    let live = true;
    api
      .invite(inviteToken)
      .then((info) => {
        if (live) setInvite(info);
      })
      .catch((problem: ApiError) => {
        if (live) setInviteProblem(problem.message);
      });
    return () => {
      live = false;
    };
  }, [inviteToken]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") {
        await signIn(email.trim(), password);
      } else {
        await signUp({ email: email.trim(), name: name.trim(), password, invite: inviteToken, workspaceName: workspaceName.trim() || undefined });
      }
      navigate("/app", { replace: true });
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const title = mode === "login" ? "Sign in" : invite ? `Join ${invite.workspaceName}` : "Create your workspace";
  const subtitle =
    mode === "login"
      ? "Your canvases, your team and your agent, where you left them."
      : invite
        ? `${invite.invitedBy} invited you. Your account joins their workspace, not an empty one.`
        : "You need an invite link to join. Only the first account on a new server can be made without one.";

  return (
    <div className="auth">
      <header className="auth-top">
        <button type="button" className="auth-mark" onClick={() => navigate("/")}>
          CollabBoard
        </button>
        <div className="auth-top-link">
          {mode === "login" ? (
            <>
              <span>New here?</span>
              <Button variant="link" size="sm" onClick={() => navigate("/signup")}>
                Create an account
              </Button>
            </>
          ) : (
            <>
              <span>Already have an account?</span>
              <Button variant="link" size="sm" onClick={() => navigate("/login")}>
                Sign in
              </Button>
            </>
          )}
        </div>
      </header>

      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-cast" aria-hidden="true">
            <Character variant="bell" colour="var(--presence-3)" shade="#57309b" size={54} />
            <Character variant="round" colour="var(--presence-4)" shade="#1f6b5c" size={46} />
            <Character variant="drop" colour="var(--presence-6)" shade="#1d5a78" size={50} />
          </div>

          <div className="auth-head">
            <h1 className="auth-title">{title}</h1>
            <p className="auth-sub">{subtitle}</p>
          </div>

          {inviteProblem ? <Banner tone="danger" title="This invite link does not work">{inviteProblem}</Banner> : null}
          {invite && (invite.used || invite.expired) ? (
            <Banner tone="warning" title={invite.used ? "This invite was already used" : "This invite has expired"}>
              Ask an owner of {invite.workspaceName} for a new link.
            </Banner>
          ) : null}
          {error ? <Banner tone="danger">{error}</Banner> : null}

          <form className="auth-form" onSubmit={submit} noValidate>
            {mode === "signup" ? (
              <Field label="Your name" hint="This is what your teammates see on your cursor.">
                {(props) => <Input {...props} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" placeholder="Bala" required autoFocus />}
              </Field>
            ) : null}

            <Field label="Email">
              {(props) => <Input {...props} type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" required autoFocus={mode === "login"} />}
            </Field>

            <Field label="Password" hint={mode === "signup" ? "At least 10 characters, with a letter and a number." : undefined}>
              {(props) => (
                <Input
                  {...props}
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  placeholder="••••••••••"
                  required
                />
              )}
            </Field>

            {mode === "signup" && !inviteToken ? (
              <Field label="Workspace name" optional hint="You can rename it later.">
                {(props) => <Input {...props} value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} placeholder="Studio" />}
              </Field>
            ) : null}

            <Button type="submit" variant="primary" size="lg" full loading={busy} disabled={!email || !password || (mode === "signup" && !name)}>
              {mode === "login" ? "Sign in" : invite ? `Join ${invite?.workspaceName ?? "workspace"}` : "Create workspace"}
            </Button>
          </form>

          <p className="auth-hint">
            {mode === "login"
              ? "Forgotten your password? There is no mail server on a self-hosted box, so an owner of your workspace resets it for you from Members."
              : "Passwords are stored with Argon2id. Your session is a cookie the browser cannot read."}
          </p>
        </div>
      </main>
    </div>
  );
}

/** The invite door: shows what you were invited to, then takes you in. */
export function InviteScreen({ token }: { token: string }) {
  const { status, refresh } = useAuth();
  const [invite, setInvite] = useState<{ workspaceName: string; invitedBy: string; used: boolean; expired: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .invite(token)
      .then(setInvite)
      .catch((error: ApiError) => setProblem(error.message));
  }, [token]);

  const accept = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.acceptInvite(token);
      await refresh();
      navigate("/app", { replace: true });
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (status === "loading" || (!invite && !problem)) {
    return (
      <div className="auth">
        <main className="auth-main">
          <Spinner label="Loading the invite" />
        </main>
      </div>
    );
  }

  return (
    <div className="auth">
      <header className="auth-top">
        <button type="button" className="auth-mark" onClick={() => navigate("/")}>
          CollabBoard
        </button>
      </header>
      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-head">
            <h1 className="auth-title">{invite ? `Join ${invite.workspaceName}` : "This invite does not work"}</h1>
            <p className="auth-sub">{invite ? `${invite.invitedBy} invited you to their workspace.` : "Ask for a new link."}</p>
          </div>
          {problem ? <Banner tone="danger">{problem}</Banner> : null}
          {invite && (invite.used || invite.expired) ? (
            <Banner tone="warning" title={invite.used ? "Already used" : "Expired"}>
              This link cannot be used again. Ask an owner of {invite.workspaceName} for a new one.
            </Banner>
          ) : null}
          {status === "signed-in" ? (
            <Button variant="primary" size="lg" full loading={busy} onClick={accept} disabled={!invite || invite.used || invite.expired}>
              Join {invite?.workspaceName ?? "workspace"}
            </Button>
          ) : (
            <>
              <Button variant="primary" size="lg" full onClick={() => navigate(`/signup?invite=${encodeURIComponent(token)}`)} disabled={!invite || invite.used || invite.expired}>
                Create an account and join
              </Button>
              <div className="auth-foot">
                <span>Already have an account?</span>
                <Button variant="link" size="sm" onClick={() => navigate("/login")}>
                  Sign in, then open the link again
                </Button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
