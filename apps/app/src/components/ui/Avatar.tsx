/** Avatar and CursorDot: a person's mark, from their initial and their presence colour. */
export type AvatarSize = "xs" | "sm" | "md";

const PRESENCE = ["--presence-1", "--presence-2", "--presence-3", "--presence-4", "--presence-5", "--presence-6", "--presence-7", "--presence-8"];

/** The same person always gets the same colour, without a table to keep in sync. */
export function presenceFor(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) % 100000;
  return `var(${PRESENCE[hash % PRESENCE.length]})`;
}

export function Avatar({ name, colour, size = "sm", title }: { name: string; colour?: string; size?: AvatarSize; title?: string }) {
  const initial = name.trim().slice(0, 1).toUpperCase() || "?";
  return (
    <span className="ui-avatar" data-size={size} style={{ background: colour ?? presenceFor(name) }} title={title ?? name}>
      {initial}
    </span>
  );
}

export function AvatarStack({ people, max = 4 }: { people: Array<{ name: string; colour?: string }>; max?: number }) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span className="ui-avatar-stack">
      {shown.map((person) => (
        <Avatar key={person.name} name={person.name} colour={person.colour} size="xs" />
      ))}
      {rest > 0 ? <span className="ui-avatar ui-avatar-rest" data-size="xs">{`+${rest}`}</span> : null}
    </span>
  );
}

export function CursorDot({ colour, label }: { colour: string; label: string }) {
  return (
    <span className="ui-cursor-dot" style={{ background: colour }} role="img" aria-label={label}>
      <span className="ui-cursor-name">{label}</span>
    </span>
  );
}
