/**
 * /design: the whole system on one page.
 *
 * It renders from the tokens themselves, so if a value here looks wrong, the token is wrong. This is
 * the page to open when someone asks what the app is made of.
 */
import { Gallery } from "./design/Gallery";

const COLOURS: Array<{ name: string; token: string; note: string }> = [
  { name: "Canvas", token: "var(--surface-canvas)", note: "the app's base surface" },
  { name: "Panel", token: "var(--surface-panel)", note: "raised surfaces, cards, overlays" },
  { name: "Sunken", token: "var(--surface-sunken)", note: "wells, inputs at rest, hover fills" },
  { name: "Border", token: "var(--border)", note: "hairlines" },
  { name: "Border strong", token: "var(--border-strong)", note: "input borders, dividers that matter" },
  { name: "Ink", token: "var(--ink)", note: "primary text, never pure black" },
  { name: "Muted", token: "var(--muted)", note: "secondary text" },
  { name: "Faint", token: "var(--faint)", note: "metadata, placeholders" },
  { name: "Accent", token: "var(--accent)", note: "one accent, actions and selection" },
  { name: "Accent hover", token: "var(--accent-hover)", note: "pressed and hovered accent" },
  { name: "Accent tint", token: "var(--accent-tint)", note: "selected rows, active tabs" },
  { name: "Success", token: "var(--success)", note: "state only" },
  { name: "Warning", token: "var(--warning)", note: "state only" },
  { name: "Danger", token: "var(--danger)", note: "state only" },
];

const PRESENCE = ["--presence-1", "--presence-2", "--presence-3", "--presence-4", "--presence-5", "--presence-6", "--presence-7", "--presence-8"];

const TYPE = [
  { name: "Page title", size: "var(--text-title)", weight: "var(--weight-semibold)", sample: "Home" },
  { name: "Section", size: "var(--text-section)", weight: "var(--weight-semibold)", sample: "Canvases" },
  { name: "Body", size: "var(--text-body)", weight: "var(--weight-regular)", sample: "One sentence becomes a diagram on the board." },
  { name: "UI", size: "var(--text-ui)", weight: "var(--weight-medium)", sample: "Start a conversation" },
];

const SPACE = ["--space-1", "--space-2", "--space-3", "--space-4", "--space-5", "--space-6", "--space-7"];

export function DesignSystem() {
  return (
    <div className="ds-page">
      <header className="ds-head">
        <h1>CollabBoard design system</h1>
        <p>
          Warm neutral surfaces, one accent, three semantic states, Switzer only, a 4px grid, three radii and three shadows. Every value on
          this page comes from <code>styles/tokens.css</code>; nothing here is typed in by hand.
        </p>
      </header>

      <section className="ds-section">
        <h2>Colour</h2>
        <div className="ds-swatches">
          {COLOURS.map((colour) => (
            <div key={colour.name} className="ds-swatch">
              <span className="ds-chip" style={{ background: colour.token }} />
              <span className="ds-swatch-name">{colour.name}</span>
              <span className="ds-swatch-token">{colour.token}</span>
              <span className="ds-swatch-note">{colour.note}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="ds-section">
        <h2>Presence</h2>
        <p className="ds-note">Eight fixed colours for people and cursors, kept distinct from the accent.</p>
        <div className="ds-presence">
          {PRESENCE.map((token, index) => (
            <span key={token} className="ds-presence-dot" style={{ background: `var(${token})` }} title={`${index + 1}`} />
          ))}
        </div>
      </section>

      <section className="ds-section">
        <h2>Type</h2>
        <div className="ds-type">
          {TYPE.map((entry) => (
            <div key={entry.name} className="ds-type-row">
              <span className="ds-type-meta">
                {entry.name} · {entry.size} · {entry.weight}
              </span>
              <span style={{ fontSize: `var(${entry.size.replace("var(", "").replace(")", "")})`, fontWeight: `var(${entry.weight.replace("var(", "").replace(")", "")})` }}>
                {entry.sample}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="ds-section">
        <h2>Components</h2>
        <p className="ds-note">Every control in the app, with the states that can be shown without a pointer. If a state is missing here, it is missing in the app.</p>
        <Gallery />
      </section>

      <section className="ds-section">
        <h2>Space</h2>
        <div className="ds-space">
          {SPACE.map((token) => (
            <div key={token} className="ds-space-row">
              <span className="ds-space-label">{token}</span>
              <span className="ds-space-bar" style={{ width: `var(${token})` }} />
            </div>
          ))}
        </div>
      </section>

      <section className="ds-section">
        <h2>Radius and shadow</h2>
        <div className="ds-cards">
          <div className="ds-card" style={{ borderRadius: "var(--radius-control)" }}>
            <span>Control · 6</span>
          </div>
          <div className="ds-card" style={{ borderRadius: "var(--radius-card)", boxShadow: "var(--shadow-1)" }}>
            <span>Card · 10 · shadow 1</span>
          </div>
          <div className="ds-card" style={{ borderRadius: "var(--radius-card)", boxShadow: "var(--shadow-2)" }}>
            <span>Raised · shadow 2</span>
          </div>
          <div className="ds-card" style={{ borderRadius: "var(--radius-card)", boxShadow: "var(--shadow-3)" }}>
            <span>Overlay · shadow 3</span>
          </div>
          <div className="ds-card is-pill">
            <span>Pill</span>
          </div>
        </div>
      </section>

    </div>
  );
}
