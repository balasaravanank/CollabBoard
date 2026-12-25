/**
 * The app's routes. Four of them are public (landing, sign in, sign up, invite) and the app itself lives
 * under /app, so a signed-out visit can be sent to sign in and back to where it was going.
 */
import { useEffect, useState } from "react";

export type Route =
  | { name: "landing" }
  | { name: "login" }
  | { name: "signup"; invite?: string }
  | { name: "invite"; token: string }
  | { name: "workspace" }
  | { name: "canvas"; canvasId: string }
  | { name: "design" }
  | { name: "not-found"; path: string };

export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return { name: "landing" };
  if (path === "/login") return { name: "login" };
  if (path === "/signup") return { name: "signup" };
  if (path === "/design") return { name: "design" };
  if (path === "/app") return { name: "workspace" };
  const invite = path.match(/^\/invite\/([^/]+)$/);
  if (invite) return { name: "invite", token: decodeURIComponent(invite[1]) };
  const canvas = path.match(/^\/app\/c\/([^/]+)$/);
  if (canvas) return { name: "canvas", canvasId: decodeURIComponent(canvas[1]) };
  return { name: "not-found", path };
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));
  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return route;
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (window.location.pathname === path) return;
  window.history[options.replace ? "replaceState" : "pushState"](null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function currentPath(): string {
  return `${window.location.pathname}${window.location.search}`;
}
