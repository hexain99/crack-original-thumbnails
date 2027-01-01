# crack-original-thumbnails

A userscript for [Crack](https://crack.wrtn.ai) that, with the user's consent, collects the
thumbnails and videos Crack serves their account for every Crack Original, and sends them to
PostHog. Crack serves different thumbnails to different users.

## Set up

1. Run `npm ci`.
2. In `src/config.ts`, set `POSTHOG_TOKEN` to the project token, and `POSTHOG_HOST` to the project's
   managed reverse proxy, or to `https://us.i.posthog.com` or `https://eu.i.posthog.com` without one.
3. In the PostHog project settings, turn on "Discard client IP data".
4. Run `npm run build`, and install `dist/crack-original-thumbnails.user.js` in a userscript manager.

| Command | What it does |
| --- | --- |
| `npm run build` | Bundles the userscript with Rolldown. Fails while no token is set. |
| `npm run watch` | Rebuilds on every change. |
| `npm run typecheck` | Checks the types. |
| `npm test` | Runs the tests. |
| `npm run lint` | Lints with oxlint, including its type-aware rules. |
| `npm run fmt` | Formats with oxfmt. |
| `npm run check` | Runs the type check, lint, format check, and tests. |

To release, raise `version` in `package.json`. The userscript's header takes its version, name, and
description from there and from `rolldown.config.ts`.

Keep `USER_ID_SALT` as it is: a new salt gives every user a new ID. The salt is readable in the
script, so the hashed IDs are pseudonymous, not anonymous.

Update the consent text in `src/main.tsx` whenever the script sends something new.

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
