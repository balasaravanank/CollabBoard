/**
 * The five characters. One construction, five bodies: the same soft silhouette, the same two eyes, the
 * same dark line weight on every accessory, so they read as a set rather than five drawings.
 *
 * They are the brand, so they appear on the landing page, beside the sign-in form and in empty states.
 * Drawn in the app's presence colours; no image assets, no external fonts.
 */
import { useId } from "react";

export type CharacterVariant = "round" | "tall" | "wide" | "drop" | "bell";
export type CharacterAccessory = "sprout" | "phones" | "cap" | "glasses" | "scarf";

/** One silhouette, scaled: a rounded body whose sides bow out slightly and whose base sits flat. */
const BODY = "M64 6c22 0 38 14 38 40 0 30-16 48-38 48S26 76 26 46C26 20 42 6 64 6Z";

const SHAPE: Record<CharacterVariant, { sx: number; sy: number; tilt: number }> = {
  round: { sx: 0.94, sy: 0.9, tilt: -2 },
  tall: { sx: 0.82, sy: 1.1, tilt: 1 },
  wide: { sx: 1.12, sy: 0.82, tilt: 0 },
  drop: { sx: 0.9, sy: 1.02, tilt: 3 },
  bell: { sx: 1.02, sy: 1.0, tilt: -1 },
};

const INK = "#171614";
// Hats, glasses and scarves sit half on the body and half on the page, and the page is near-black on the
// landing and white in the app, so the gear is a light warm grey with a dark outline: it reads on both.
const GEAR = "#d8d5cc";
const GEAR_EDGE = "rgba(23, 22, 20, 0.55)";

/* Everything below is drawn in the body's own coordinate space and scaled with it, so a hat sits on the
   head and a pair of glasses sits over the eyes on every one of the five bodies. */
function Accessory({ kind }: { kind: CharacterAccessory }) {
  switch (kind) {
    case "sprout":
      return (
        <g fill={GEAR} stroke={GEAR_EDGE} strokeWidth="1.4">
          <path d="M64 8C64 2 64 -1 64 -4" fill="none" stroke={GEAR} strokeWidth="3.2" strokeLinecap="round" />
          <ellipse cx="55" cy="-5" rx="8" ry="5" transform="rotate(-24 55 -5)" />
          <ellipse cx="73" cy="-5" rx="8" ry="5" transform="rotate(24 73 -5)" />
        </g>
      );
    case "phones":
      return (
        <g fill={GEAR} stroke={GEAR_EDGE} strokeWidth="1.4">
          <path d="M30 30C30 10 45 0 64 0s34 10 34 30" fill="none" stroke={GEAR} strokeWidth="5" strokeLinecap="round" />
          <path d="M30 30C30 10 45 0 64 0s34 10 34 30" fill="none" stroke={GEAR_EDGE} strokeWidth="6.4" strokeLinecap="round" opacity="0.35" />
          <rect x="22" y="26" width="15" height="24" rx="7.5" />
          <rect x="91" y="26" width="15" height="24" rx="7.5" />
        </g>
      );
    case "cap":
      return (
        <g transform="rotate(-6 64 12)" fill={GEAR} stroke={GEAR_EDGE} strokeWidth="1.4">
          <path d="M32 14C32 4 46 -2 64 -2s32 6 32 16c-9-5-19-7-32-7s-23 2-32 7Z" />
          <path d="M96 8c10 1 16 5 16 9s-8 6-19 3l3-12Z" />
          <circle cx="64" cy="-4" r="4" />
        </g>
      );
    case "glasses":
      return (
        <g fill="none" stroke={GEAR} strokeWidth="3.4">
          <circle cx="54" cy="51" r="10" />
          <circle cx="74" cy="51" r="10" />
          <path d="M44 51h-7M84 51h7" strokeLinecap="round" />
        </g>
      );
    case "scarf":
      return (
        <g fill={GEAR} stroke={GEAR_EDGE} strokeWidth="1.4">
          <path d="M31 74c10 6 21 9 33 9s23-3 33-9c1 7-1 11-6 13-8 3-17 4-27 4s-19-1-27-4c-5-2-7-6-6-13Z" />
          <path d="M88 86c6 3 8 9 7 15-6-1-10-5-11-9 1-3 2-5 4-6Z" />
        </g>
      );
  }
}

export function Character({
  variant,
  colour,
  shade,
  accessory,
  size = 160,
}: {
  variant: CharacterVariant;
  colour: string;
  shade: string;
  accessory?: CharacterAccessory;
  size?: number;
}) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const shape = SHAPE[variant];
  const transform = `translate(64 52) scale(${shape.sx} ${shape.sy}) translate(-64 -52)`;
  return (
    <svg viewBox="-6 -18 140 132" width={size} height={(size * 132) / 140} role="presentation" aria-hidden="true">
      <defs>
        <radialGradient id={`body${raw}`} cx="34%" cy="18%" r="88%">
          <stop offset="0%" stopColor={colour} />
          <stop offset="58%" stopColor={colour} />
          <stop offset="100%" stopColor={shade} />
        </radialGradient>
        <linearGradient id={`ground${raw}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="40%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.24" />
        </linearGradient>
        <clipPath id={`clip${raw}`}>
          <path d={BODY} transform={transform} />
        </clipPath>
      </defs>
      <g transform={`rotate(${shape.tilt} 64 58)`}>
        <path d={BODY} transform={transform} fill={`url(#body${raw})`} />
        <g clipPath={`url(#clip${raw})`}>
          <rect x="-10" y="54" width="148" height="60" fill={`url(#ground${raw})`} />
        </g>
        <g transform={transform}>
          <path d={BODY} fill="none" stroke="#000" strokeOpacity="0.12" strokeWidth="1.4" />
          <g fill={INK}>
            <rect x="50" y="44" width="8" height="15" rx="4" />
            <rect x="70" y="44" width="8" height="15" rx="4" />
          </g>
          {accessory ? <Accessory kind={accessory} /> : null}
        </g>
      </g>
    </svg>
  );
}

/** The row on the landing page: five characters, shoulder to shoulder, cropped by the fold. */
export function CharacterRow() {
  return (
    <div className="landing-cast" aria-hidden="true">
      <Character variant="round" colour="var(--presence-4)" shade="#1f6b5c" accessory="sprout" size={150} />
      <Character variant="tall" colour="var(--presence-5)" shade="#8a6407" accessory="phones" size={196} />
      <Character variant="bell" colour="var(--presence-3)" shade="#57309b" accessory="cap" size={228} />
      <Character variant="wide" colour="var(--presence-1)" shade="#a83a1c" accessory="glasses" size={190} />
      <Character variant="drop" colour="var(--presence-6)" shade="#1d5a78" accessory="scarf" size={204} />
    </div>
  );
}
