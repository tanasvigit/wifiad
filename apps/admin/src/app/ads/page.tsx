"use client";

import { FormEvent, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AdminShell } from "../../components/admin-shell";
import { apiClient, apiErrorMessage } from "../../lib/api-client";

type MediaType = "VIDEO" | "IMAGE";
type AdStatus = "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "ARCHIVED";

interface Advertisement {
  id: string;
  name: string;
  mediaType: MediaType;
  mediaUrl: string;
  durationSeconds: number;
  status: AdStatus;
  campaign?: { id: string; name: string } | null;
  locations: Array<{
    id: string;
    priority: number;
    isActive: boolean;
    location: { id: string; name: string; code: string };
  }>;
  _count: { playbacks: number };
}

interface SlotBudget {
  locationId: string | null;
  adSlotSeconds: number;
  sessionIntervalSeconds: number;
  usedSeconds: number;
  remainingSeconds: number;
  totalAds: number;
  batchesPerFullRotation: number;
  nextCycleAds: number;
  nextCycleSeconds: number;
  advertisements: Array<{ id: string; name: string; durationSeconds: number }>;
}

interface LocationOption {
  id: string;
  name: string;
  code: string;
}

type EditorMode = "closed" | "create" | "edit";

type EditorDraft = {
  id?: string;
  name: string;
  mediaType: MediaType;
  mediaUrl: string;
  durationSeconds: number;
  status: AdStatus;
  playlistActive: boolean;
  locationId: string;
};

function emptyDraft(locationId: string, maxDuration: number): EditorDraft {
  return {
    name: "",
    mediaType: "IMAGE",
    mediaUrl: "",
    durationSeconds: Math.min(15, maxDuration),
    status: "APPROVED",
    playlistActive: true,
    locationId,
  };
}

function formatSeconds(total: number) {
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds}s`;
}

function pickAssignment(ad: Advertisement, locationId: string | null) {
  if (!locationId) return ad.locations[0];
  return (
    ad.locations.find((row) => row.location.id === locationId) ?? ad.locations[0]
  );
}

function isLiveOnPlaylist(ad: Advertisement, locationId: string | null) {
  const assignment = pickAssignment(ad, locationId);
  return ad.status === "APPROVED" && Boolean(assignment?.isActive);
}

function buildRotationCycles(
  ads: Advertisement[],
  locationId: string | null,
  windowSeconds: number,
) {
  const live = ads
    .filter((ad) => isLiveOnPlaylist(ad, locationId))
    .sort((a, b) => {
      const pa = pickAssignment(a, locationId)?.priority ?? 0;
      const pb = pickAssignment(b, locationId)?.priority ?? 0;
      return pb - pa;
    });

  if (live.length === 0) return [] as Array<{ ads: Advertisement[]; seconds: number }>;

  const cycles: Array<{ ads: Advertisement[]; seconds: number }> = [];
  let cursor = 0;
  const guard = live.length * 3;

  for (let n = 0; n < guard; n += 1) {
    const batch: Advertisement[] = [];
    let used = 0;
    let consumed = 0;
    for (let i = 0; i < live.length; i += 1) {
      const ad = live[(cursor + i) % live.length]!;
      if (ad.durationSeconds > windowSeconds) {
        if (batch.length === 0) {
          consumed += 1;
          continue;
        }
        break;
      }
      if (used + ad.durationSeconds > windowSeconds) break;
      batch.push(ad);
      used += ad.durationSeconds;
      consumed += 1;
    }
    if (batch.length === 0) break;
    cycles.push({ ads: batch, seconds: used });
    cursor = (cursor + consumed) % live.length;
    if (cursor === 0) break;
  }
  return cycles;
}

export default function AdsPage() {
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [slotPending, setSlotPending] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [reorderPending, setReorderPending] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode>("closed");
  const [draft, setDraft] = useState<EditorDraft | null>(null);
  const [selectedLocationId, setSelectedLocationId] = useState<string>("");

  const ads = useQuery({
    queryKey: ["advertisements"],
    queryFn: async () => (await apiClient.get<Advertisement[]>("/advertisements")).data,
  });
  const slot = useQuery({
    queryKey: ["advertisements-slot-budget", selectedLocationId || "default"],
    queryFn: async () =>
      (
        await apiClient.get<SlotBudget>("/advertisements/slot-budget", {
          params: selectedLocationId ? { locationId: selectedLocationId } : undefined,
        })
      ).data,
  });
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: async () => (await apiClient.get<LocationOption[]>("/locations")).data,
  });

  const locationId = selectedLocationId || slot.data?.locationId || "";
  const windowSeconds = slot.data?.adSlotSeconds ?? 30;
  const intervalSeconds = slot.data?.sessionIntervalSeconds ?? 120;
  const maxAdDuration = Math.max(5, windowSeconds);

  const playlist = useMemo(() => {
    const list = ads.data ?? [];
    return [...list]
      .filter((ad) => {
        if (!locationId) return true;
        return ad.locations.some((row) => row.location.id === locationId);
      })
      .sort((a, b) => {
        const pa = pickAssignment(a, locationId)?.priority ?? 0;
        const pb = pickAssignment(b, locationId)?.priority ?? 0;
        if (pb !== pa) return pb - pa;
        return a.name.localeCompare(b.name);
      });
  }, [ads.data, locationId]);

  const livePlaylist = useMemo(
    () => playlist.filter((ad) => isLiveOnPlaylist(ad, locationId)),
    [playlist, locationId],
  );

  const cycles = useMemo(
    () => buildRotationCycles(playlist, locationId, windowSeconds),
    [playlist, locationId, windowSeconds],
  );

  function openCreate() {
    setError(undefined);
    setMessage(undefined);
    if (!locationId) {
      setError("Create a location before adding advertisements.");
      return;
    }
    setDraft(emptyDraft(locationId, maxAdDuration));
    setEditorMode("create");
  }

  function openEdit(ad: Advertisement) {
    const assignment = pickAssignment(ad, locationId);
    setError(undefined);
    setMessage(undefined);
    setDraft({
      id: ad.id,
      name: ad.name,
      mediaType: ad.mediaType,
      mediaUrl: ad.mediaUrl,
      durationSeconds: ad.durationSeconds,
      status: ad.status === "ARCHIVED" ? "APPROVED" : ad.status,
      playlistActive: assignment?.isActive ?? true,
      locationId: assignment?.location.id ?? locationId,
    });
    setEditorMode("edit");
  }

  function closeEditor() {
    setEditorMode("closed");
    setDraft(null);
  }

  async function refreshAll() {
    await Promise.all([ads.refetch(), slot.refetch()]);
  }

  async function saveSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(undefined);
    setError(undefined);
    if (!locationId) {
      setError("Create a location before setting guest Wi‑Fi timing.");
      return;
    }
    const form = new FormData(event.currentTarget);
    const adSlotSeconds = Number(form.get("adSlotSeconds"));
    const sessionIntervalSeconds = Number(form.get("sessionIntervalSeconds"));
    setSlotPending(true);
    try {
      await apiClient.patch(`/locations/${locationId}`, {
        adSlotSeconds,
        sessionIntervalSeconds,
      });
      setMessage(
        `Guest timing saved: watch up to ${formatSeconds(adSlotSeconds)}, then Wi‑Fi for ${formatSeconds(sessionIntervalSeconds)}.`,
      );
      await slot.refetch();
    } catch (err: unknown) {
      setError(
        apiErrorMessage(
          err,
          "Unable to save timing. Every live ad must be shorter than the watch limit.",
        ),
      );
    } finally {
      setSlotPending(false);
    }
  }

  async function saveAdvertisement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setError(undefined);
    setMessage(undefined);
    setSavePending(true);
    try {
      if (editorMode === "create") {
        await apiClient.post("/advertisements", {
          name: draft.name.trim(),
          mediaType: draft.mediaType,
          mediaUrl: draft.mediaUrl.trim(),
          durationSeconds: draft.durationSeconds,
          status: draft.status,
          locationId: draft.locationId || undefined,
        });
        setMessage("Advertisement created and added to the playlist.");
      } else if (draft.id) {
        await apiClient.patch(`/advertisements/${draft.id}`, {
          name: draft.name.trim(),
          mediaType: draft.mediaType,
          mediaUrl: draft.mediaUrl.trim(),
          durationSeconds: draft.durationSeconds,
          status: draft.status,
          locationId: draft.locationId || undefined,
          playlistActive: draft.playlistActive,
        });
        setMessage("Advertisement updated.");
      }
      await refreshAll();
      closeEditor();
    } catch (err: unknown) {
      setError(
        apiErrorMessage(
          err,
          "Unable to save advertisement. Check the media URL and duration.",
        ),
      );
    } finally {
      setSavePending(false);
    }
  }

  async function toggleLive(ad: Advertisement) {
    const currentlyLive = isLiveOnPlaylist(ad, locationId);
    setError(undefined);
    try {
      if (currentlyLive) {
        await apiClient.patch(`/advertisements/${ad.id}`, {
          playlistActive: false,
        });
        setMessage(
          `"${ad.name}" paused — guests will not see it until you turn it live again.`,
        );
      } else {
        await apiClient.patch(`/advertisements/${ad.id}`, {
          status: "APPROVED",
          playlistActive: true,
        });
        setMessage(`"${ad.name}" is live in the playlist.`);
      }
      await refreshAll();
    } catch (err: unknown) {
      setError(apiErrorMessage(err, "Unable to change live status."));
    }
  }

  async function archive(ad: Advertisement) {
    if (!window.confirm(`Archive "${ad.name}"? Guests will stop seeing it.`)) return;
    setError(undefined);
    try {
      await apiClient.delete(`/advertisements/${ad.id}`);
      if (draft?.id === ad.id) closeEditor();
      setMessage(`"${ad.name}" archived.`);
      await refreshAll();
    } catch (err: unknown) {
      setError(apiErrorMessage(err, "Unable to archive advertisement."));
    }
  }

  async function moveAd(adId: string, direction: -1 | 1) {
    if (!locationId) return;
    const orderedIds = playlist.map((ad) => ad.id);
    const index = orderedIds.indexOf(adId);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= orderedIds.length) return;
    const swapped = [...orderedIds];
    const tmp = swapped[index]!;
    swapped[index] = swapped[next]!;
    swapped[next] = tmp;
    setReorderPending(true);
    setError(undefined);
    try {
      await apiClient.post("/advertisements/reorder", {
        locationId,
        advertisementIds: swapped,
      });
      setMessage("Playlist order updated.");
      await refreshAll();
    } catch (err: unknown) {
      setError(apiErrorMessage(err, "Unable to reorder playlist."));
    } finally {
      setReorderPending(false);
    }
  }

  const locationOptions = locations.data ?? [];

  return (
    <AdminShell active="/ads">
      <section className="operations-content">
        <header className="operations-header">
          <div>
            <p className="eyebrow">Advertisement management</p>
            <h2>Guest ads &amp; Wi‑Fi timing</h2>
            <p className="muted">
              Set how long guests watch ads, how long Wi‑Fi lasts, then build and edit the
              playlist they rotate through.
            </p>
          </div>
          <button className="button" type="button" onClick={openCreate}>
            Add advertisement
          </button>
        </header>

        {(error || message) && (
          <p className={error ? "form-error" : "status-message"} role="status">
            {error ?? message}
          </p>
        )}

        <ol className="ads-flow-steps">
          <li>
            <strong>1. Timing</strong>
            <span>Watch limit + Wi‑Fi interval</span>
          </li>
          <li>
            <strong>2. Playlist</strong>
            <span>Order, pause, or archive ads</span>
          </li>
          <li>
            <strong>3. Edit</strong>
            <span>Change name, media, duration, status</span>
          </li>
        </ol>

        <section className="activity-panel ads-timing-panel">
          <div className="ads-panel-heading">
            <div>
              <h3>1. Guest timing</h3>
              <p className="muted">
                Guests watch ads (no skip) up to the watch limit, then get Wi‑Fi for the
                interval. If you have more ads than fit in one watch, the next visit plays
                the next batch in order.
              </p>
            </div>
            {locationOptions.length > 1 && (
              <label className="ads-inline-label">
                Location
                <select
                  value={locationId}
                  onChange={(event) => setSelectedLocationId(event.target.value)}
                >
                  {locationOptions.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="ads-timing-grid">
            <form className="management-form" onSubmit={(e) => void saveSchedule(e)}>
              <label>
                Watch limit (seconds)
                <input
                  name="adSlotSeconds"
                  type="number"
                  min={10}
                  max={300}
                  defaultValue={windowSeconds}
                  key={`slot-${windowSeconds}`}
                  required
                />
                <small className="field-hint">
                  Max ad time shown before Wi‑Fi unlocks. Each single ad must be shorter
                  than this.
                </small>
              </label>
              <label>
                Wi‑Fi duration (seconds)
                <input
                  name="sessionIntervalSeconds"
                  type="number"
                  min={30}
                  max={3600}
                  defaultValue={intervalSeconds}
                  key={`interval-${intervalSeconds}`}
                  required
                />
                <small className="field-hint">
                  Free internet time after ads. When it ends, guests watch the next batch.
                </small>
              </label>
              <button className="button" type="submit" disabled={slotPending || !locationId}>
                {slotPending ? "Saving…" : "Save timing"}
              </button>
            </form>

            <div className="ads-flow-preview">
              <h4>What guests experience</h4>
              <ol className="ads-guest-flow">
                <li>
                  Watch ads for up to <strong>{formatSeconds(windowSeconds)}</strong>
                  {cycles[0] ? (
                    <>
                      {" "}
                      (this cycle:{" "}
                      {cycles[0].ads.map((ad) => ad.name).join(" → ") || "—"},{" "}
                      {formatSeconds(cycles[0].seconds)})
                    </>
                  ) : null}
                </li>
                <li>
                  Use Wi‑Fi for <strong>{formatSeconds(intervalSeconds)}</strong>
                </li>
                <li>
                  {cycles.length > 1
                    ? `Next cycle plays: ${cycles[1]?.ads.map((ad) => ad.name).join(" → ")}`
                    : livePlaylist.length === 0
                      ? "Add live ads to start the rotation"
                      : "Same ads repeat each time (they all fit in one watch)"}
                </li>
              </ol>
              <p className="muted">
                {livePlaylist.length} live · {playlist.length} in playlist · full rotation{" "}
                {cycles.length || "—"} cycle{cycles.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>
        </section>

        <div className={`ads-workspace ${editorMode !== "closed" ? "is-editing" : ""}`}>
          <section className="activity-panel">
            <div className="ads-panel-heading">
              <div>
                <h3>2. Playlist order</h3>
                <p className="muted">
                  Top of the list plays first. Use Move up/down to change rotation order.
                  Pause hides an ad without deleting it.
                </p>
              </div>
            </div>

            <div className="ads-playlist">
              {playlist.map((ad, index) => {
                const live = isLiveOnPlaylist(ad, locationId);
                const assignment = pickAssignment(ad, locationId);
                return (
                  <article
                    key={ad.id}
                    className={`ads-playlist-item ${live ? "is-live" : "is-paused"} ${
                      draft?.id === ad.id ? "is-selected" : ""
                    }`}
                  >
                    <div className="ads-playlist-rank">{index + 1}</div>
                    <div className="ads-playlist-preview">
                      {ad.mediaType === "IMAGE" ? (
                        <img src={ad.mediaUrl} alt="" />
                      ) : (
                        <video src={ad.mediaUrl} muted playsInline preload="metadata" />
                      )}
                    </div>
                    <div className="ads-playlist-body">
                      <div className="ads-playlist-title-row">
                        <strong>{ad.name}</strong>
                        <span className={`ads-badge ${live ? "live" : "paused"}`}>
                          {live ? "Live" : "Paused"}
                        </span>
                      </div>
                      <p className="muted">
                        {ad.mediaType} · {ad.durationSeconds}s · {ad._count.playbacks} plays
                        {assignment ? ` · ${assignment.location.name}` : ""}
                      </p>
                      <div className="ads-playlist-actions">
                        <button
                          className="button button-ghost"
                          type="button"
                          disabled={reorderPending || index === 0}
                          onClick={() => void moveAd(ad.id, -1)}
                        >
                          Move up
                        </button>
                        <button
                          className="button button-ghost"
                          type="button"
                          disabled={reorderPending || index === playlist.length - 1}
                          onClick={() => void moveAd(ad.id, 1)}
                        >
                          Move down
                        </button>
                        <button
                          className="button button-ghost"
                          type="button"
                          onClick={() => openEdit(ad)}
                        >
                          Edit
                        </button>
                        <button
                          className="button button-ghost"
                          type="button"
                          onClick={() => void toggleLive(ad)}
                        >
                          {live ? "Pause" : "Make live"}
                        </button>
                        <button
                          className="button button-danger"
                          type="button"
                          onClick={() => void archive(ad)}
                        >
                          Archive
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {ads.isLoading && <p>Loading advertisements…</p>}
            {ads.isError && <p className="form-error">Unable to load advertisements.</p>}
            {!ads.isLoading && playlist.length === 0 && (
              <p className="muted">
                No advertisements yet. Click <strong>Add advertisement</strong> to create
                the first one.
              </p>
            )}
          </section>

          {editorMode !== "closed" && draft && (
            <section className="activity-panel ads-editor-panel">
              <div className="ads-panel-heading">
                <div>
                  <h3>{editorMode === "create" ? "3. New advertisement" : "3. Edit advertisement"}</h3>
                  <p className="muted">
                    Change any field below. Duration must stay within the watch limit (
                    {maxAdDuration}s).
                  </p>
                </div>
                <button className="button button-ghost" type="button" onClick={closeEditor}>
                  Close
                </button>
              </div>

              <form className="management-form" onSubmit={(e) => void saveAdvertisement(e)}>
                <label>
                  Name
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    required
                    maxLength={200}
                    placeholder="Summer offer"
                  />
                </label>

                <label>
                  Media type
                  <select
                    value={draft.mediaType}
                    onChange={(e) =>
                      setDraft({ ...draft, mediaType: e.target.value as MediaType })
                    }
                    required
                  >
                    <option value="IMAGE">Image</option>
                    <option value="VIDEO">Video</option>
                  </select>
                </label>

                <label>
                  Media URL
                  <input
                    value={draft.mediaUrl}
                    onChange={(e) => setDraft({ ...draft, mediaUrl: e.target.value })}
                    required
                    placeholder="https://cdn.example.com/ad.jpg or /portal/ads/welcome.svg"
                  />
                  <small className="field-hint">
                    Absolute https URL or a path starting with /
                  </small>
                </label>

                <label>
                  Duration (seconds)
                  <input
                    type="number"
                    min={5}
                    max={maxAdDuration}
                    value={draft.durationSeconds}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        durationSeconds: Number(e.target.value),
                      })
                    }
                    required
                  />
                </label>

                {locationOptions.length > 0 && (
                  <label>
                    Location playlist
                    <select
                      value={draft.locationId}
                      onChange={(e) => setDraft({ ...draft, locationId: e.target.value })}
                      required
                    >
                      {locationOptions.map((loc) => (
                        <option key={loc.id} value={loc.id}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label>
                  Approval status
                  <select
                    value={draft.status}
                    onChange={(e) =>
                      setDraft({ ...draft, status: e.target.value as AdStatus })
                    }
                  >
                    <option value="APPROVED">Approved (can go live)</option>
                    <option value="DRAFT">Draft</option>
                    <option value="PENDING_REVIEW">Pending review</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </label>

                {editorMode === "edit" && (
                  <label className="ads-checkbox">
                    <input
                      type="checkbox"
                      checked={draft.playlistActive}
                      onChange={(e) =>
                        setDraft({ ...draft, playlistActive: e.target.checked })
                      }
                    />
                    Show in guest playlist (uncheck to pause)
                  </label>
                )}

                <div className="ads-editor-preview">
                  <p className="muted">Preview</p>
                  {draft.mediaUrl ? (
                    draft.mediaType === "IMAGE" ? (
                      <img src={draft.mediaUrl} alt="Advertisement preview" />
                    ) : (
                      <video
                        src={draft.mediaUrl}
                        controls
                        muted
                        playsInline
                        preload="metadata"
                      />
                    )
                  ) : (
                    <p className="muted">Paste a media URL to preview.</p>
                  )}
                </div>

                <div className="ads-editor-actions">
                  <button className="button" type="submit" disabled={savePending}>
                    {savePending
                      ? "Saving…"
                      : editorMode === "create"
                        ? "Create advertisement"
                        : "Save changes"}
                  </button>
                  {editorMode === "edit" && draft.id && (
                    <button
                      className="button button-danger"
                      type="button"
                      onClick={() => {
                        const ad = playlist.find((row) => row.id === draft.id);
                        if (ad) void archive(ad);
                      }}
                    >
                      Archive
                    </button>
                  )}
                </div>
              </form>
            </section>
          )}
        </div>
      </section>
    </AdminShell>
  );
}
