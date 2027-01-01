# crack-original-thumbnails

A userscript for [Crack](https://crack.wrtn.ai) that, with the user's consent, collects the
thumbnails and videos Crack serves their account for every Crack Original, and sends them to
PostHog. Crack serves different thumbnails to different users.

## Install

Open [the latest release's userscript](https://github.com/hexain99/crack-original-thumbnails/releases/latest/download/crack-original-thumbnails.user.js)
in a browser with a userscript manager. The manager then updates it from GitHub releases.

## Set up

1. Run `npm ci`.
2. In `src/config.ts`, set `POSTHOG_TOKEN` to the project token, and `POSTHOG_HOST` to the project's
   managed reverse proxy, or to `https://us.i.posthog.com` or `https://eu.i.posthog.com` without one.
3. In the PostHog project settings, turn on "Discard client IP data".
4. In PostHog, create the `needs-submission` feature flag described below.
5. Run `npm run build`, and install `dist/crack-original-thumbnails.user.js` in a userscript manager.

| Command | What it does |
| --- | --- |
| `npm run build` | Bundles the userscript with Rolldown. Fails while no token is set. |
| `npm run watch` | Rebuilds on every change. |
| `npm run typecheck` | Checks the types. |
| `npm test` | Runs the tests. |
| `npm run lint` | Lints with oxlint, including its type-aware rules. |
| `npm run fmt` | Formats with oxfmt. |
| `npm run change` | Describes a change for the changelog. |
| `npm run check` | Runs the type check, lint, format check, and tests. |

A build you install yourself also updates from GitHub releases, so turn off updates for it in the
userscript manager while you develop.

## Release

1. With each change users should know about, run `npm run change` and commit the file it adds to
   `.changes/unreleased`.
2. On every push to `main`, the release workflow opens or updates a release pull request. It moves
   those files into `CHANGELOG.md` and sets the version in `package.json`.
3. Merge that pull request. The workflow then publishes a GitHub release with the userscript.

Versions are `YYYY.M.MICRO` in Korean time, such as `2027.1.0`. `MICRO` starts at 0 each month and
goes up by one with each release. Do not edit the version by hand.

The workflow can only open the pull request while "Allow GitHub Actions to create and approve pull
requests" is on in the repository's Settings → Actions → General.

Keep `USER_ID_SALT` as it is: a new salt gives every user a new ID. The salt is readable in the
script, so the hashed IDs are pseudonymous, not anonymous.

Update the consent text in `src/main.tsx` whenever the script sends something new.

## Who is asked to submit

Users are identified by the salted hash of their Crack user ID, which is their PostHog distinct ID.
After a complete submission, the script sets `last_submitted_at` on their person profile. The
`needs-submission` feature flag (`SUBMISSION_FLAG` in `src/config.ts`) decides who needs to submit,
so you can change that in PostHog without a new release. It has two condition sets, each at 100%:

- `last_submitted_at` is not set: the user has never submitted.
- `last_submitted_at` is before `-30d`: the user last submitted more than 30 days ago.

| The account on this browser | When Crack loads |
| --- | --- |
| Has not answered | Asks for consent without contacting PostHog. Checks the flag after consent, and sends nothing if it is off. |
| Submitted | Checks the flag, from an hour after the submission, and asks for consent again only if it is on. |
| Declined | Does nothing. The userscript menu still works. |

If PostHog returns no value for the flag, a user who just agreed submits, and a user who already
submitted is not asked again.

## Data

Each run sends `crack_original_thumbnails` events of up to 100 works. `Work` in `src/collect.ts`
lists the fields of a work. In PostHog's SQL editor, one row per work:

```sql
SELECT distinct_id, timestamp,
  JSONExtractString(work, 'id') AS work_id,
  JSONExtractString(work, 'name') AS name,
  JSONExtractString(work, 'updated_at') AS updated_at,
  JSONExtractString(work, 'portrait_image', 'origin') AS portrait_url,
  JSONExtractString(work, 'portrait_image_md5', 'origin') AS portrait_md5,
  JSONExtractString(work, 'profile_image', 'origin') AS profile_url,
  JSONExtractString(work, 'profile_image_md5', 'origin') AS profile_md5,
  JSONExtractRaw(work, 'video_shown') AS video_shown,
  JSONExtractRaw(work, 'thumbnail_video') AS thumbnail_video
FROM (
  SELECT distinct_id, timestamp,
    arrayJoin(JSONExtractArrayRaw(properties.works ?? '[]')) AS work
  FROM events
  WHERE event = 'crack_original_thumbnails'
)
```
