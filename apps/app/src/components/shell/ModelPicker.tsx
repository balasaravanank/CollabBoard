import { useEffect, useState } from "react";
import {
  listProviders,
  removeProviderKey,
  saveProviderKey,
  testProviderKey,
  type ProviderId,
  type ProviderInfo,
} from "../../lib/providers";
import { Button, Input } from "../ui";

interface Props {
  provider: ProviderId;
  onProvider: (id: ProviderId, model: string) => void;
  onClose: () => void;
}

/** The model picker: four providers, which are connected, and a place to add or test a key. */
export function ModelPicker({ provider, onProvider, onClose }: Props) {
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [managing, setManaging] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = async () => setProviders(await listProviders());

  useEffect(() => {
    void refresh();
  }, []);

  const choose = (info: ProviderInfo) => {
    if (info.needsKey && !info.connected) {
      setManaging(true);
      return;
    }
    onProvider(info.id, info.model);
    onClose();
  };

  const save = async (id: ProviderId) => {
    const key = (draft[id] ?? "").trim();
    if (!key) return;
    setBusy(id);
    const result = await saveProviderKey(id, key);
    setStatus((current) => ({ ...current, [id]: result.message }));
    setDraft((current) => ({ ...current, [id]: "" }));
    await refresh();
    setBusy(null);
  };

  const test = async (id: ProviderId) => {
    setBusy(id);
    const result = await testProviderKey(id);
    setStatus((current) => ({ ...current, [id]: result.message }));
    setBusy(null);
  };

  const remove = async (id: ProviderId) => {
    setBusy(id);
    const result = await removeProviderKey(id);
    setStatus((current) => ({ ...current, [id]: result.message }));
    await refresh();
    setBusy(null);
  };

  return (
    <div className="picker" role="dialog" aria-label="Model">
      <header className="picker-head">
        {managing ? (
          <button className="picker-back" onClick={() => setManaging(false)}>
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M15 5l-7 7 7 7" />
            </svg>
            Providers
          </button>
        ) : (
          <span className="picker-title">Model</span>
        )}
      </header>

      {!managing ? (
        <>
          <p className="picker-note">
        A key belongs to you, not to the room: it is stored by the room service for this browser only, it is never written into the
        board or the invite link, and nobody else in the room can see it, use it or remove it. Anyone with this room's link can join and
        draw; they can only spend a key they saved themselves.
      </p>
      <ul className="picker-list">
            {providers.map((info) => (
              <li key={info.id}>
                <button
                  className={`picker-row ${provider === info.id ? "is-active" : ""}`}
                  onClick={() => choose(info)}
                >
                  <span className={`provider-dot tone-${info.id}`} aria-hidden="true" />
                  <span className="picker-name">{info.label}</span>
                  <span className="picker-model">{info.model}</span>
                  <span className={`picker-state ${info.connected ? "is-on" : ""}`}>
                    {info.needsKey ? (info.connected ? `key ····${info.hint ?? ""}` : "needs a key") : "this machine"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <button className="picker-manage" onClick={() => setManaging(true)}>
            Add or test a key
          </button>
        </>
      ) : (
        <div className="picker-manage-list">
          {providers
            .filter((info) => info.needsKey)
            .map((info) => (
              <section key={info.id} className="key-block">
                <header>
                  <span className={`provider-dot tone-${info.id}`} aria-hidden="true" />
                  <span className="picker-name">{info.label}</span>
                  <span className={`picker-state ${info.connected ? "is-on" : ""}`}>
                    {info.connected ? `connected ····${info.hint ?? ""}` : "not connected"}
                  </span>
                </header>
                <div className="key-row">
                  <Input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={info.connected ? "Replace the key" : "Paste the key"}
                    value={draft[info.id] ?? ""}
                    onChange={(event) => setDraft((current) => ({ ...current, [info.id]: event.target.value }))}
                  />
                  <Button variant="ghost" disabled={busy === info.id} onClick={() => void save(info.id)}>
                    Save
                  </Button>
                  <Button variant="ghost" disabled={busy === info.id || !info.connected} onClick={() => void test(info.id)}>
                    Test
                  </Button>
                  {info.connected ? (
                    <Button variant="danger" disabled={busy === info.id} onClick={() => void remove(info.id)}>
                      Remove
                    </Button>
                  ) : null}
                </div>
                {status[info.id] ? <p className="key-status">{status[info.id]}</p> : null}
              </section>
            ))}
          <p className="picker-note">
            Keys are sent once to the room service and stored encrypted there. This page never sees a key again, and no key is
            written into the board or the invite link.
          </p>
        </div>
      )}
    </div>
  );
}
