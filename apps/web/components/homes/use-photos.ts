import { MAX_PHOTOS } from "@liber/validators";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useMemo, useOptimistic, useRef, useState, useSyncExternalStore } from "react";
import type { ActionResult } from "../../lib/action-result";
import { createUpload, UploadError, type SavedPhoto } from "../../lib/direct-upload";
import { countOf } from "../../lib/format";
import { photoId, preparePhoto } from "../../lib/property-photo-file";
import { changed, inOrder, missing, type PhotoChange } from "../../lib/property-photo-list";
import { createPhotoQueue } from "../../lib/property-photo-queue";
import { captionPhoto, deletePhotos, orderPhotos, returnPhotos } from "../../server/homes/actions";
import { call } from "../ui/call";
import { toast, toastRefusal } from "../ui/toast";
import type { HomeTarget } from "./part";
import { useUnsaved } from "./unsaved";

/** The photos of a home: the saved ones, the ones on their way, and everything one can do with them. Each change saves itself. */
export function usePhotos(saved: SavedPhoto[], target: HomeTarget) {
  const router = useRouter();
  const { keep } = useUnsaved();
  /** The address can be written right while photos are on their way. */
  const version = useRef(target.version);
  useEffect(() => { version.current = target.version; }, [target.version]);
  /** Stored since this page was loaded, with the version of the address they were stored for. */
  const [arrived, setArrived] = useState<(SavedPhoto & { version: number })[]>([]);
  const [leftOut, setLeftOut] = useState({ here: 0, tooMany: 0 });
  const nextOrder = useRef(0);

  const known = useMemo(() => inOrder([
    ...saved, ...arrived.filter((photo) => photo.version === target.version && !saved.some(({ id }) => id === photo.id)),
  ]), [arrived, saved, target.version]);
  const [photos, show] = useOptimistic(known, changed);
  const newest = useRef(photos);
  useEffect(() => { newest.current = photos; }, [photos]);

  const [queue] = useState(() => createPhotoQueue({
    onArrived: (photo) => setArrived((list) => [...list.filter(({ id }) => id !== photo.id), { ...photo, version: version.current }]),
    // The page knows them now, and one deleted on another device meanwhile does not come back.
    onIdle: () => startTransition(() => { router.refresh(); setArrived([]); }),
    prepare: preparePhoto,
    send: (options) => {
      // Read at every try.
      const upload = createUpload({ ...options, purpose: { homeId: target.homeId, kind: "PHOTO", get version() { return version.current; } } });
      return async () => {
        const result = await upload();
        if (!("photo" in result)) throw new UploadError("This photo could not be sent.");
        return result.photo;
      };
    },
  }));
  const uploads = useSyncExternalStore(queue.subscribe, queue.snapshot, queue.snapshot);
  const onTheirWay = uploads.items.filter(({ state }) => state !== "failed").length;
  // The first one is enough for the page to go on to the next step. All of them can take minutes.
  const isFirst = !saved.length && known.length > 0 && onTheirWay > 0;
  useEffect(() => { if (isFirst) router.refresh(); }, [isFirst, router]);

  // What held them up may be over: the connection is back, or somebody has logged in again in another tab.
  useEffect(() => {
    const goOn = () => { if (navigator.onLine) queue.wake(); };
    window.addEventListener("focus", goOn);
    window.addEventListener("online", goOn);
    return () => { window.removeEventListener("focus", goOn); window.removeEventListener("online", goOn); };
  }, [queue]);
  useEffect(() => () => queue.stop(), [queue]);
  useEffect(() => {
    keep("photos", onTheirWay ? "sending" : null);
    return () => keep("photos", null);
  }, [keep, onTheirWay]);

  // Another address, and the photos did not come along: it is another home, and what is still on its way shows the former one.
  const before = useRef({ count: 0, version: target.version });
  useEffect(() => {
    const was = before.current;
    before.current = { count: known.length, version: target.version };
    if (was.version !== target.version && was.count && !saved.length) queue.stop();
  }, [known, queue, saved, target.version]);

  /** Shows the change at once and saves it. When that is refused, the list is as before by itself. */
  function save(change: PhotoChange, run: () => Promise<ActionResult<unknown>>, then?: () => void) {
    const answered = (result: ActionResult<unknown>) => {
      if (result.ok) return then?.();
      toastRefusal(result);
      // The reason may be that the home is another one by now. Offline the page would wait; without a session it would lead to
      // the login, and what is typed here would be gone.
      if (navigator.onLine && result.code !== "SIGNED_OUT") router.refresh();
    };
    // Not an asynchronous transition: until such a one is over React lets nobody leave the page. The action begins in the same
    // moment, so the change is shown until the list it brings is here.
    startTransition(() => {
      show(change);
      void run().then(answered);
    });
  }

  return {
    async add(files: File[]) {
      const chosen = await Promise.all(files.map(async (file) => ({ file, id: await photoId(file, { homeId: target.homeId, version: version.current }) })));
      // Choosing one again that has failed is another try.
      const again = queue.snapshot().items.filter(({ id, state }) => state === "failed" && chosen.some((one) => one.id === id)).map(({ id }) => id);
      if (again.length) queue.drop(again);
      const coming = queue.snapshot().items.filter(({ state }) => state !== "failed").map(({ id }) => id);
      const there = [...newest.current.map(({ id }) => id), ...coming];
      const { fresh, ...rest } = missing(chosen, { room: MAX_PHOTOS - there.length, there });
      setLeftOut(rest);
      const first = Math.max(nextOrder.current, ...newest.current.map(({ order }) => order + 1));
      nextOrder.current = first + fresh.length;
      if (fresh.length) queue.add(fresh, first);
    },
    caption(id: string, typed: string) {
      const caption = typed.replace(/\s+/g, " ").trim() || null;
      if (caption === (photos.find((photo) => photo.id === id)?.caption ?? null)) return;
      save({ caption, id }, () => call(captionPhoto, { ...target, caption: caption ?? "", photoId: id }));
    },
    notice: [
      leftOut.here ? `${countOf(leftOut.here, "photo was", "photos were")} here already.` : "",
      leftOut.tooMany ? `A home can have ${MAX_PHOTOS} photos. ${countOf(leftOut.tooMany, "photo was", "photos were")} left out.` : "",
    ].filter(Boolean).join(" ") || null,
    photos,
    queue,
    remove(gone: SavedPhoto[]) {
      const photoIds = gone.map(({ id }) => id);
      save({ gone: photoIds }, () => call(deletePhotos, { ...target, photoIds }), () => {
        setArrived((list) => list.filter(({ id }) => !photoIds.includes(id)));
        toast(gone.length === 1 ? "Photo deleted" : `${countOf(gone.length, "photo")} deleted`, {
          label: "Undo", onClick: () => save({ back: gone }, () => call(returnPhotos, { ...target, photoIds })),
        });
      });
    },
    sort(photoIds: string[]) { save({ order: photoIds }, () => call(orderPhotos, { ...target, photoIds })); },
    uploads,
  };
}
