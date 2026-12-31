import { unavailable } from "../core/errors";
import { createSupabaseAdminClient } from "../supabase";

/** Both are private and have no rules for people: the server reads and writes them, a browser only through a signed address. */
export const BUCKETS = { document: "verification-documents", photo: "property-images" } as const;

const LIST_PAGE = 100;

function filesOf(bucket: string) {
  const storage = createSupabaseAdminClient()?.storage.from(bucket);
  if (!storage) throw unavailable();
  return storage;
}

/** Whether there is anything to send files to. Not longer than a page can wait for it. */
export async function filesAnswer() {
  const asked = createSupabaseAdminClient()?.storage.from(BUCKETS.photo).list("", { limit: 1 }).then(({ error }) => !error, () => false);
  return Promise.race([asked ?? false, new Promise<boolean>((resolve) => { setTimeout(resolve, 3_000, false).unref(); })]);
}

/** Storage answers some of these as 400 and puts the real code into the body. */
const says = (error: { status?: number; statusCode?: string } | null, status: number) => error?.status === status || error?.statusCode === String(status);

/**
 * An address the browser can send exactly one file to, for two hours. Null when a file is there already: a file is never
 * written over, so what was checked is what is kept.
 */
export async function uploadAddress(bucket: string, path: string) {
  const { data, error } = await filesOf(bucket).createSignedUploadUrl(path);
  if (says(error, 409)) return null;
  if (error || !data) throw unavailable(error);
  return data.signedUrl;
}

/** The bytes of a file, or null when there is none. */
export async function readFile(bucket: string, path: string) {
  const { data, error } = await filesOf(bucket).download(path);
  if (says(error, 404)) return null;
  if (error || !data) throw unavailable(error);
  return new Uint8Array(await data.arrayBuffer());
}

/** Writes a file the server made itself. Doing it twice is fine. */
export async function storeFile(bucket: string, path: string, bytes: Uint8Array<ArrayBuffer>, contentType: string) {
  const { error } = await filesOf(bucket).upload(path, bytes, { contentType, upsert: true });
  if (error) throw unavailable(error);
}

export async function copyFile(bucket: string, from: string, to: string) {
  const { error } = await filesOf(bucket).copy(from, to);
  if (says(error, 404)) return false;
  if (error && !says(error, 409)) throw unavailable(error);
  return true;
}

/** Removing what is not there is fine too. */
export async function removeFiles(bucket: string, paths: string[]) {
  if (!paths.length) return;
  const { error } = await filesOf(bucket).remove(paths);
  if (error) throw unavailable(error);
}

/** Removes everything a path stands for: the file itself, or the files in the folder of that name. */
export async function removeAll(bucket: string, path: string) {
  const { data, error } = await filesOf(bucket).list(path, { limit: LIST_PAGE });
  if (error) throw unavailable(error);
  await removeFiles(bucket, [path, ...(data ?? []).map(({ name }) => `${path}/${name}`)]);
}
