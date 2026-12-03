// Run after the private bucket and photo-capable app are live. Supply an active
// admin's short-lived JWT through the environment. Restarting safely skips migrated rows.
import { createClient } from '@supabase/supabase-js';
import { storeStaffPhoto, PHOTO_BUCKET, PHOTO_PREFIX } from '../src/staffPhoto.js';
const { SUPABASE_URL, SUPABASE_ANON_KEY, STAFF_ADMIN_JWT } = process.env;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !STAFF_ADMIN_JWT) throw Error('Provide the project URL, publishable key and admin JWT.');
const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: 'Bearer ' + STAFF_ADMIN_JWT } },
  auth: { persistSession: false, autoRefreshToken: false }
});
const { data: { user }, error } = await client.auth.getUser(STAFF_ADMIN_JWT);
const admin = await client.rpc('is_admin');
if (error || !user || admin.error || !admin.data) throw Error('An active admin session is required.');
const uploader = { rpc: client.rpc.bind(client), storage: client.storage, auth: { getSession: async () => ({ data: { session: { user } } }) } };
let after = 0, moved = 0, changed = 0;
for (;;) {
  const { data, error } = await client.from('employees').select('id,photo').like('photo','data:image/%').gt('id',after).order('id').limit(10);
  if (error) throw Error('Could not list remaining images.');
  if (!data.length) break;
  for (const row of data) {
    const ref = await storeStaffPhoto(uploader, row.photo);
    const read = await client.storage.from(PHOTO_BUCKET).download(ref.slice(PHOTO_PREFIX.length));
    if (read.error || !Buffer.from(await read.data.arrayBuffer()).equals(Buffer.from(row.photo.split(',')[1],'base64'))) {
      throw Error('Stored bytes failed verification for employee ' + row.id);
    }
    const result = await client.rpc('migrate_staff_photo', { p_id: row.id, p_previous: row.photo, p_ref: ref });
    if (result.error) throw Error('Could not switch verified photo for employee ' + row.id);
    if (result.data) moved++; else changed++;
    after = row.id;
  }
}
console.log({ moved, concurrentlyChanged: changed });
