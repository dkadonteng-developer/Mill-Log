# Equipment Handover — Supabase activation

Use a GHACEM-approved Supabase project. Do not use the obsolete daily-log schema or merge the older shared-storage PR.

1. Run `supabase/handover-schema.sql` once in SQL Editor.
2. In Authentication, disable public signups and create or invite named staff accounts. Use strong individual passwords; do not share accounts. In SQL Editor insert their memberships using the example at the bottom of the schema. Staff memberships can include milling, packing, or both; admins have both sections. Account and membership administration stays outside the public site.
3. Set the project HTTPS URL and public publishable key (sb_publishable_...) in `handover-config.js`. Never use a secret/service_role key, database password, personal credential, or actual staff IDs in the repository.
4. Test before merging. Use separate test accounts for milling, packing, admin, and a nonmember. Verify anonymous/nonmember access denied, sections isolated, staff cannot delete or restore, admin can manage both, cross-device save/read/update, stale revision conflict, offline save preserving unsaved input, CSV/PDF masking, and logout. Check RLS with direct authenticated API calls, not just UI. Verify audit rows through the SQL editor.
5. Merge the configured branch and verify GitHub Pages. On each original device/browser, an administrator can use History > Import device records. The importer skips duplicate IDs, preserves local copies and trash status, and may partially succeed; retry safely. Import only approved organizational records. Verify counts and back up securely before removing any device data.

## Security and scope
The application requires sign-in, stores sessions in memory and does not silently save to localStorage. Submitted records are shared by authorized section members. Sign-off IDs remain self-attested, not identity-verified. A signed-in user can enter another person's ID. Full IDs are in the stored payload and accessible via the API to authorized users of the record's section, even though staff exports are masked in the UI. Obtain organizational approval for that data access before deploying; stronger sign-off requires a verified directory and separate signer authentication. Audit history retains previous and current record snapshots including IDs even after purge; define access, retention and backup policy before production use. Imported records are attributed to the importing account and historical sign-off timestamps remain self-reported. Unsaved forms are not synced. No real credentials or records have been committed.

## Verification
JavaScript parses successfully. No live Supabase project has been connected; SQL execution, RLS tests, end-to-end tests and browser testing are pending.
