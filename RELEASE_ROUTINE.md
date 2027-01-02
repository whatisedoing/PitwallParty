# Pitwall release routine

`main` is the live site (pitwall.party). `staging` is the test copy. Nothing reaches `main` without Ethan's OK.

1. Build the change on the `staging` branch only. Bump the version (menu shows it). Database changes must only ADD things (new function, column or view) so the old app keeps working.
2. Test locally first (copy of the database plus browser tests), including the money pages and Preview.
3. Push to `staging`. The test copy (any address other than pitwall.party) is READ-ONLY: it can look at real data but cannot save, sign up, upload or send. Check the change there.
4. Ethan says "release it". Then, in this order:
   a. Run any database migration on Supabase (additive only).
   b. Merge `staging` into `main` and push.
   c. Tag the release on `main` (e.g. `v1.7.0`).
   d. Check the live site loads and signs in.
5. To undo: re-upload the previous tag's app files (`git revert` the merge). Database additions can stay; the old app ignores them.
6. Log every Supabase and GitHub action in the activity log (Change log + Other activity).

Read-only rule: the app is read-only whenever its address is not pitwall.party or www.pitwall.party. If the live domain ever changes, update PROD_HOSTS near the top of app.js.
