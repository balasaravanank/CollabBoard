/**
 * The landing page. Dark, one idea, one action: the app is light and this is the door to it.
 *
 * It is built from the same tokens and primitives as the app, so it cannot drift: the night theme is a
 * scope over the same role names, and the button is the app's own Button.
 */
import { useEffect, useRef } from "react";
import { Button } from "../ui";
import { Character, CharacterRow } from "./Characters";
import { navigate } from "../../lib/router";
import { useAuth } from "../../lib/auth";

function Reveal({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute("data-shown", "");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.2 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="landing-reveal" ref={ref}>
      {children}
    </div>
  );
}

export function Landing() {
  const { status } = useAuth();
  const signedIn = status === "signed-in";

  return (
    <div className="theme-night landing">
      <header className="landing-nav">
        <span className="landing-mark">CollabBoard</span>
        <nav className="landing-nav-actions">
          <Button variant="ghost" size="sm" onClick={() => navigate(signedIn ? "/app" : "/login")}>
            {signedIn ? "Open your workspace" : "Sign in"}
          </Button>
          {signedIn ? null : (
            <Button variant="secondary" size="sm" onClick={() => navigate("/signup")}>
              Create an account
            </Button>
          )}
        </nav>
      </header>

      <section className="landing-hero">
        <h1 className="landing-wordmark">CollabBoard</h1>
        <p className="landing-line">
          A shared canvas for your team.
          <br />
          Say it, and it draws.
        </p>
        <Button variant="primary" size="lg" trailingIcon={<span aria-hidden="true">→</span>} onClick={() => navigate(signedIn ? "/app" : "/signup")}>
          {signedIn ? "Open your workspace" : "Start a workspace"}
        </Button>
      </section>

      <CharacterRow />

      <main className="landing-body">
        <Reveal>
          <section className="landing-section">
            <p className="landing-eyebrow">What it is</p>
            <h2>One sentence becomes a diagram on a board everyone shares.</h2>
            <p className="landing-copy">
              You type or say an idea in the conversation beside the canvas. It becomes a real diagram, laid out, with nodes you can drag and edges you can
              follow. Everyone in the room sees it as it lands, with their own cursor on the board. Nothing to export, nothing to keep in sync by hand.
            </p>
          </section>
        </Reveal>

        <Reveal>
          <figure className="landing-shot">
            <img src="/app-shot.png" alt="The CollabBoard app: a project tree, a conversation, and a canvas with a diagram on it." width={1366} height={860} loading="lazy" />
            <figcaption>The workspace: tree on the left, the conversation in the middle, the board beside it.</figcaption>
          </figure>
        </Reveal>

        <Reveal>
          <section className="landing-threes">
            <article>
              <Character variant="bell" colour="var(--presence-3)" shade="#57309b" size={64} />
              <h3>Live canvas, real cursors</h3>
              <p>Draw and drag together. Each person carries their own colour, so you can see who moved what without asking.</p>
            </article>
            <article>
              <Character variant="tall" colour="var(--presence-5)" shade="#8a6407" size={64} />
              <h3>Your agent in the room</h3>
              <p>A coding agent connects over MCP, claims a task, reports its commits, and shows up on the board beside your work, not in a separate tab.</p>
            </article>
            <article>
              <Character variant="round" colour="var(--presence-4)" shade="#1f6b5c" size={64} />
              <h3>Self-hosted, your own keys</h3>
              <p>Runs on your machine with one command. Model keys stay on the server, encrypted at rest, and never reach the browser.</p>
            </article>
          </section>
        </Reveal>
      </main>

      <footer className="landing-footer">
        <span>CollabBoard</span>
        <nav>
          <a href="https://github.com/balasaravanank/CollabBoard">Repository</a>
          <a href="/docs">Docs</a>
          <a href="/design">Design system</a>
        </nav>
        <span className="landing-fine">MIT licensed. Built to run on your own hardware.</span>
      </footer>
    </div>
  );
}
