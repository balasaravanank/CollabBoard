/**
 * Dictation. The browser only records; the words come from a speech model behind the room service, so a
 * self-hosted box transcribes locally and the app never calls a browser speech API.
 *
 * Every state says what it is doing: listening, transcribing, or why it cannot (no model configured, no
 * microphone permission, the model unreachable, in the model's own words).
 */
import { useRef, useState } from "react";
import { IconButton, Tooltip } from "../ui";
import { roomServiceHttpUrl } from "../../lib/room";

type Phase = "idle" | "recording" | "transcribing";

const MIC = (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);
const STOP = (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
);

export function MicButton({ canvasId, onText, onError }: { canvasId: string; onText: (text: string) => void; onError: (message: string) => void }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const stop = () => recorder.current?.stop();

  const start = async () => {
    const base = roomServiceHttpUrl();
    if (!base) {
      onError("This canvas has no room service, so there is nowhere to send the recording.");
      return;
    }
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      onError("This browser cannot record audio.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const media = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "" });
      chunks.current = [];
      media.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      media.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setPhase("transcribing");
        const blob = new Blob(chunks.current, { type: media.mimeType || "audio/webm" });
        try {
          const response = await fetch(`${base.replace(/\/+$/, "")}/transcribe?canvas=${encodeURIComponent(canvasId)}`, {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": blob.type || "audio/webm" },
            body: blob,
          });
          const data = (await response.json().catch(() => ({}))) as { text?: string; error?: string };
          if (!response.ok) {
            onError(data.error ?? `The speech service answered ${response.status}.`);
            return;
          }
          const text = (data.text ?? "").trim();
          if (text) onText(text);
          else onError("The speech model returned nothing. Try again, a little closer to the microphone.");
        } catch (problem) {
          onError(problem instanceof Error ? `Could not reach the speech service: ${problem.message}` : "Could not reach the speech service.");
        } finally {
          setPhase("idle");
        }
      };
      recorder.current = media;
      media.start();
      setPhase("recording");
    } catch (problem) {
      onError(problem instanceof Error && problem.name === "NotAllowedError" ? "The browser blocked the microphone. Allow it for this site, then try again." : `Could not start recording: ${String(problem)}`);
    }
  };

  const label = phase === "recording" ? "Stop and transcribe" : phase === "transcribing" ? "Transcribing" : "Dictate a message";

  return (
    <Tooltip label={label}>
      <IconButton
        label={label}
        aria-pressed={phase === "recording"}
        loading={phase === "transcribing"}
        onClick={() => (phase === "recording" ? stop() : void start())}
        icon={phase === "recording" ? STOP : MIC}
      />
    </Tooltip>
  );
}
