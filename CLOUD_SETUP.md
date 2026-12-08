# Mill Log — cloud activation

The GitHub Pages frontend remains static. Supabase stores every **submitted** entry and its stoppages in PostgreSQL. No device fallback is used on this branch, so a failed cloud save leaves the form intact.

## Set up before merging this branch
1. Create an organization-owned Supabase project. Run `supabase/schema.sql` in its SQL editor once.
2. Disable public signups. Create/invite staff in Authentication > Users. Add each approved user to `public.mill_members` as `operator` or `admin` (see the example in schema.sql). Operators see their own active records; administrators see all records and can restore/delete.
3. In `cloud-config.js`, set the HTTPS project URL and **publishable** key (starts with `sb_publishable_`). Never commit a secret/service-role key, database password, or individual credentials.
4. Before merging, verify with separate operator and admin test accounts: save and read from two browsers; unauthenticated and unauthorized access denied; operator cannot see other operators' records or mutate trash; admin can review all records, move to trash, restore, and export. Test disconnected saves (must not report success or discard form). Test on iOS Safari.
5. Merge the configured branch and publish through GitHub Pages.

## Migrate existing device logs
Sign in as an administrator on the original GitHub Pages URL, on each device/browser that contains old records, and choose **History > Import device logs**. Only submitted records stored under the original localStorage prefix are imported. The import preserves the entire record, including stoppages and deletion status, skips existing IDs and does not erase device records. Imported records belong to the importing admin, as historical operator accounts cannot be inferred reliably. Verify counts and export a backup before clearing any device data.

Authentication sessions are kept in memory for shared workstations. Refreshing the page requires sign-in again. Data remains in PostgreSQL after logout. Configure organization-approved backups, retention, and access review before production use. Unsaved form inputs are not cloud-synced.
