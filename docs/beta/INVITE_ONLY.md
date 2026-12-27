# Invite-only private beta

While the private beta is on, `prospera.ucsf.edu` opens on a waitlist page. Only people an administrator has approved can use Prospera. Everyone else, signed in or not, sees the waitlist or an "access pending" page and can read nothing.

This page is how to switch it on, run it, and switch it off.

## What a person sees

| Who | What happens |
|---|---|
| A new visitor | The waitlist at `/`. They leave an email address and see "You're on the list." Nothing is emailed to them. |
| Someone with access, signed out | "Already have access? Sign in →" under the button leads to the usual sign-in page at `/login`. |
| Someone with access, signed in | Goes straight into Prospera. They never see the waitlist. |
| Someone signed in without access | The "access pending" page, from any address they try. They can join the waitlist, sign out, or sign in as someone else. |
| Someone whose access was revoked | Shut out on their next click, in a session that is already open too. |
| Someone an administrator invited | Gets the invitation email, opens `/invited`, types the address it was sent to, and receives a one-time sign-in link. First time in, they choose a password. |

## The two switches

There are two, and they should agree. The administrators' page shows both and warns when they differ.

1. **`INVITE_ONLY_MODE`** (an environment variable, read on the server). `true` shows the waitlist at `/` and makes the app check access on every request. Anything else, or leaving it unset, is **off**: the site behaves exactly as it did before, and `/` leads to sign-in.
2. **The database gate** (`beta_settings.invite_only`). While on, an account without access can read and write nothing through the database, whichever address or tool it uses. It starts **off**: applying the migration changes nothing for anyone. The button on `/admin/waitlist` turns it on and off.

Turning either off deletes nothing. The waitlist, the approvals and the history stay as they are.

## Environment variables

| Variable | Needed | What it does |
|---|---|---|
| `INVITE_ONLY_MODE` | to switch on | `true` turns the private beta on. Default off. |
| `BETA_ADMIN_EMAILS` | yes | Who may decide who gets in: sign-in email addresses, separated by commas. Only someone signed in with one of these addresses (confirmed) can open `/admin/waitlist` or use anything behind it. With none listed, nobody can. |
| `BETA_EMAIL_DELIVERY` | no | Invitation emails are really sent only from the production deployment. Set `preview` to stop them there too, or `send` to allow them somewhere else. Leave unset. |
| `BETA_HASH_SECRET` | no | The secret used to count requests per caller without storing their address. Falls back to the service-role key, so it normally needs no value. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | already set | The email provider Prospera already uses. |
| `NEXT_PUBLIC_SITE_URL` | already set | Must be `https://prospera.ucsf.edu` in production: the invitation's button points there. |
| `SUPABASE_SERVICE_ROLE_KEY` | already set | The server's own database key. |

## Switching it on in production

Do these in order. Nothing here has been done yet.

1. **Merge and deploy the code with `INVITE_ONLY_MODE` unset.** Nothing changes for anyone.
2. **Apply the migration** `supabase/migrations/20270106100000_beta_access.sql` (SQL Editor or `supabase db push`). It:
   - creates four tables (`beta_access`, `beta_access_events`, `beta_rate_limits`, `beta_settings`);
   - records every account that exists at that moment, has a confirmed address and belongs to a team as having access, so nobody using Prospera today is locked out later;
   - lists any other existing account as "pending";
   - leaves the database gate **off**. Nothing changes for anyone yet.

   Check it afterwards:

   ```sql
   SELECT status, source, count(*) FROM public.beta_access GROUP BY 1, 2;
   SELECT invite_only FROM public.beta_settings;
   ```

   The first should show the current accounts as `accepted`. The second should be `false`.
3. **Recommended: close public sign-ups in Supabase** (Authentication → Sign In / Providers → turn off "Allow new users to sign up"). See "Known limits" for why. Invitations still create accounts with this off.
4. **Set the variables in Vercel (Production):** `BETA_ADMIN_EMAILS` to your sign-in address (and anyone else who should approve people), and `INVITE_ONLY_MODE=true`.
5. **Redeploy.** Environment variables only take effect on a new deployment. From this moment the website is invite-only.
6. **Open `/admin/waitlist` and press "Turn the database gate on".** The page shows an amber warning until you do. This closes the database itself to accounts without access.
7. **Check it,** in this order:
   - signed in as yourself, Prospera opens as usual;
   - `/admin/waitlist` shows both switches "On";
   - in a private window, `/` shows the waitlist, and joining with a test address adds a row to the administrators' page;
   - "Preview the invitation" on that page shows the email.

Do steps 2 to 6 close together. Anyone who gets an account after the migration runs (a new team member, say) is not on the list, and will be shut out at step 5 until you add them with **Invite someone**.

## Administrators

A beta administrator is anyone whose confirmed sign-in address is in `BETA_ADMIN_EMAILS`. This is deliberately separate from the "admin" role on a profile and from owning a team, so that who may approve access is decided in one place, by the people who run the deployment. Adding or removing an administrator is a change to the variable and a redeploy.

An administrator still needs access like everyone else. The migration gives it to existing team members; for anyone new, another administrator invites them first. List only addresses that already have an account: the list names who may approve people, and an address with no account yet is one somebody else could try to register first.

## Running it: `/admin/waitlist`

- **Approve and invite**: approves the request and emails the invitation. Works on one row or on several ticked rows.
- **Invite someone**: gives access to an address that never joined the waitlist. Paste one address or many. Untick "Email them the invitation" to give access quietly; they can then sign in with that address whenever you tell them to.
- **Send / Resend invitation**: sends the email to someone already approved. It also restarts the thirty days (below).
- **Reject**: turns down a request nobody has decided yet.
- **Revoke**: takes access away, immediately. **Restore access** gives it back.
- **History**: everything that has happened to an address, and who did it.
- **Export CSV**: the list as it is filtered. Each export is recorded in the history log.
- Search by email, filter by status, sort by date, 25 to a page.

What to know:

- **An approval lasts 30 days.** If the person has not signed in by then it shows "Invitation expired" and no longer lets them in. Resend to renew it.
- **Access belongs to the account, not the address.** The first time an approved address signs in, the approval is tied to that account. Changing the account's email later neither loses nor transfers it.
- **Joining the waitlist never sends anything**, and never approves anyone. Invitations go out only when an administrator clicks.
- **The same address is stored once**, however it is typed. Joining twice shows the same confirmation and adds nothing.
- **The invitation carries no key.** Its button opens `/invited`, the same page for everyone. Access comes from signing in with the approved address, so a forwarded invitation lets nobody else in.
- **You cannot revoke your own access.**
- **Team invitations are separate.** Inviting someone to a team (Team settings) does not give them beta access. Invite them here too.

## Switching it off

To open Prospera to everyone with an account again:

1. On `/admin/waitlist`, press **Turn the database gate off**.
2. Set `INVITE_ONLY_MODE=false` in Vercel (or remove it) and redeploy.

Do them in that order: the button is on a page that only exists while you can reach it as an administrator. If the app's switch is already off, run this instead:

```sql
UPDATE public.beta_settings SET invite_only = false;
```

The site then behaves as it did before the beta. All records are kept, and switching back on restores every approval.

## Undoing it completely

The quickest safe undo is the two steps above; nothing else is needed for the site to behave as before. To also remove everything from the database (this deletes the waitlist and its history):

```sql
BEGIN;
SELECT public.beta_gate_remove();
DROP FUNCTION IF EXISTS public.beta_gate_apply();
DROP FUNCTION IF EXISTS public.beta_gate_remove();
DROP FUNCTION IF EXISTS public.beta_access_check();
DROP FUNCTION IF EXISTS public.has_beta_access();
DROP FUNCTION IF EXISTS public.beta_waitlist_join(TEXT);
DROP FUNCTION IF EXISTS public.beta_rate_limit_hit(TEXT, TEXT, INTEGER, INTEGER);
DROP TABLE IF EXISTS public.beta_rate_limits;
DROP TABLE IF EXISTS public.beta_access_events;
DROP TABLE IF EXISTS public.beta_access;
DROP TABLE IF EXISTS public.beta_settings;
COMMIT;
NOTIFY pgrst, 'reload schema';
```

Run it only with `INVITE_ONLY_MODE` off: with it on and these gone, the app refuses everyone. The migration can be applied again afterwards.

If a deployment goes wrong, Vercel's "Promote" on the previous deployment brings the old code back at once; the database needs nothing for that.

## Adding a table later

The database gate is a rule added to each table. A table created by a later migration does not have it until that migration ends with:

```sql
SELECT public.beta_gate_apply();
```

A test (`src/lib/beta/migrations.test.ts`) fails if a later migration creates a table without that line.

## What is stored, and for how long

- **`beta_access`**: the email address, where it stands, and the dates. Nothing else is asked for or kept. Kept until someone deletes it.
- **`beta_access_events`**: what happened to each address and which administrator did it. Deleted along with the address.
- **`beta_rate_limits`**: a count of recent requests per caller, keyed by a scrambled form of their network address that cannot be turned back into it. Cleared after a day.

Nothing about a request is written to the server's logs, and no outside analytics or tracking is loaded. No retention period is enforced for the waitlist itself; that is a decision still to make. To remove a person entirely:

```sql
DELETE FROM public.beta_access WHERE normalized_email = 'person@example.edu';
```

## Trying it on your own machine

- `npm test` runs every automated check, including the gate, the form, the administrators' actions and the email.
- The database rules have their own test, run against a local Postgres (never the real project): load `supabase/tests/beta_access.stub.sql`, then the migration, then `supabase/tests/beta_access.test.sql`, into an empty database. It ends with "all checks passed".
- To click through it, put `INVITE_ONLY_MODE=true` and `BETA_ADMIN_EMAILS=<your address>` in `.env.local` and run `npm run dev`. This needs the migration applied to the database that `.env.local` points at.
- **`.env.local` points at the real database.** A local run therefore shows the real waitlist, and approving, revoking or pressing the database-gate button there changes production. Look, do not click, unless you mean it.
- **No email is ever sent from a laptop or a preview build.** The administrators' page says so, the invitation can be seen with "Preview the invitation", and a sign-in link asked for from `/invited` is printed in the terminal running `npm run dev` instead of being emailed.

## How it is built, briefly

- `src/lib/supabase/middleware.ts` asks the database, on every request from a signed-in account, whether that account has access (`beta_access_check()`). Anything but a clear yes is refused: a page is sent to `/access-pending`, an API call or a form submission gets a 403. The rule for which addresses are exempt is `src/lib/beta/gate.ts`.
- The few pages an account without access may open (the waitlist, "access pending", sign-in) can be looked at but not submitted to. In this framework a form submission can run any action in the app whatever page it is sent to, so every submission is checked, except to four plain endpoints: sign out, finish a sign-in link, and the waitlist's two forms.
- The middleware now sees every request. It used to skip any address ending in an image extension, which also skipped pages of the app whose address could be made to end that way. Only real image files are skipped now (`isStaticAssetRequest`).
- The migration adds a restrictive row-level-security policy to every table, and to file storage, that asks the same question. This is what stops someone who skips the website and talks to the database directly.
- Access is decided from the address the sign-in service holds for the account, and only once that address is confirmed. Nothing the browser sends is trusted.
- The public form (`/api/waitlist`) accepts one field, checks it on the server, limits how often one caller can post, ignores programs that fill in a hidden field, refuses posts from other sites, and gives the same answer whatever it knows about the address.
- The administrators' actions (`src/app/actions/beta-access-actions.ts`) each check who is asking before doing anything, and each change is written to the history.

## Known limits

- **Supabase lets anyone create an account** (public sign-ups are open on the project). While the beta is on, such an account gets nothing. Two reasons to close sign-ups anyway (step 3 above):
  - if the beta were switched off, every such account would be let in;
  - an account nobody invited should not exist at all. Prospera's own links (team invitations and the beta's sign-in link) are careful with an account that was started but never confirmed, but Supabase's own confirmation email is outside Prospera's control. With sign-ups closed the question does not arise.
- **Database functions and views that run with the owner's rights** are not covered by the per-table rule. The app's own check in the middleware still stops the pages and API routes that call them.
- **The sign-in-link form answers after a fixed 2.5 seconds** whether or not it sent anything, so the wait does not reveal who has access. If the mail provider is unusually slow, a sent link can take longer than that.
- **UCSF single sign-on is not connected** on the project, so sign-in is by password or one-time link.
- **Not yet tried against the real database or with a real sign-in.** The database rules were tested on a local Postgres with a stand-in schema; the rest by automated tests and by looking at the pages locally. No invitation has been sent.
