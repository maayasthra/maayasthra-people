export const PHOTO_BUCKET = 'staff-photos';
export const PHOTO_PREFIX = 'storage:staff-photos/';

async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

// A retry reuses the same immutable object. Verify an existing object before linking it.
export async function storeStaffPhoto(client, photo) {
  if (!photo || photo.startsWith(PHOTO_PREFIX)) return photo || '';
  const match = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(photo);
  if (!match || photo.length > 400000) throw Error('Choose a supported staff picture under 300 KB.');
  const bytes = Uint8Array.from(atob(match[2]), ch => ch.charCodeAt(0));
  const { data, error: authError } = await client.auth.getSession();
  const uid = data.session?.user.id;
  if (authError || !uid) throw Error('Sign in again to save this picture.');
  const hash = await digest(bytes);
  const path = uid + '/' + hash + '.' + match[1];
  const bucket = client.storage.from(PHOTO_BUCKET);
  const upload = name => bucket.upload(name, bytes, { contentType: 'image/' + match[1], cacheControl: '3600', upsert: false });
  const { error } = await upload(path);
  if (error) {
    const duplicate = String(error.statusCode) === '409' || error.error === 'Duplicate';
    const retired = await client.rpc('staff_photo_retired', { p_path: path });
    if (retired.error || (!retired.data && !duplicate)) throw Error('Could not upload the staff picture.');
    if (!retired.data) {
      const existing = await bucket.download(path);
      if (!existing.error) {
        if (await digest(await existing.data.arrayBuffer()) !== hash) throw Error('Could not verify the stored picture.');
        return PHOTO_PREFIX + path;
      }
    }
    // A detached or expired private upload cannot be reused. Upload the supplied bytes afresh.
    const freshPath = uid + '/' + crypto.randomUUID() + '/' + hash + '.' + match[1];
    if ((await upload(freshPath)).error) throw Error('Could not upload the staff picture.');
    return PHOTO_PREFIX + freshPath;
  }
  return PHOTO_PREFIX + path;
}

const downloads = new Map();

export function clearPhotoCache() {
  for (const entry of downloads.values()) if (entry.url) URL.revokeObjectURL(entry.url);
  downloads.clear();
}

export function cachedPhoto(client, ref) {
  if (!downloads.has(ref)) {
    const entry = {};
    downloads.set(ref, entry);
    entry.promise = client.storage.from(PHOTO_BUCKET).download(ref.slice(PHOTO_PREFIX.length))
      .then(({ data, error }) => {
        if (error || downloads.get(ref) !== entry) throw Error('Could not load the staff picture.');
        entry.url = URL.createObjectURL(data);
        return entry.url;
      }).catch(error => {
        if (downloads.get(ref) === entry) downloads.delete(ref);
        throw error;
      });
  }
  return downloads.get(ref).promise;
}

// Storage removes both metadata and bytes. SQL selects only expired, unreferenced photos.
export async function cleanRetiredPhotos(client) {
  const { data, error } = await client.rpc('claim_retired_staff_photos');
  if (error) throw error;
  if (data.length) {
    const removal = await client.storage.from(PHOTO_BUCKET).remove(data);
    if (removal.error) throw removal.error;
  }
}
