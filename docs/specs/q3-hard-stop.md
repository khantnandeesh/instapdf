# Q3: Budget hard stop and daily job limits

Charter rule 5: the ₹1000 a month budget is a hard stop, and no server tool ships before reaching it switches server tools off by itself. This is that switch, and the gate every server job passes. No tool uses it yet; the first server tool (Word to PDF, F14) calls it before it accepts an upload. Nothing on a page changes in this version, so there is no mockup.

Not in this version, and why: the job queue with its live position (it needs a worker to queue for, so it comes with F14); a CDN for static files (a separate infra change); setting a worker's instance count to zero (there is no worker service yet: F14 adds its service to the stop).

## 1. The hard stop

- Cloud Billing publishes the month's spend to a Pub/Sub topic several times a day, whether a threshold was crossed or not. A push subscription per environment delivers each reading to that environment's web service at `/api/internal/budget`, which stores the newest one in Firestore.
- From **90% of the budget** in the stored reading, every server job is refused until the next month's reading arrives. Billing figures are hours old, so the stop comes before the last rupee; the share is a setting (`SERVER_TOOLS_STOP_AT`).
- It **fails closed**. No reading yet, no reading for 48 hours, or a store that cannot be read all mean paused. Removing or breaking any part of the pipeline switches server tools off, never on.
- It opens again by itself: the first reading of the new month is under the budget.
- Two switches by hand: `manualPause: true` on the budget document in the Firestore console (takes effect within 30 seconds, no deploy), and `SERVER_TOOLS=off` on the service.
- The delivery address is public like the rest of the site, so each delivery must carry Google's signature, made as the `budget-push` service account for this environment's audience, and name this environment's subscription. Anything else gets 403. A staging delivery is refused by prod and the other way round.
- Browser tools are not touched by any of this: they cost nothing and keep working.

## 2. Daily limits

Counted on the UTC clock, before any upload is accepted:

| Limit | Default | Setting |
|---|---|---|
| One visitor, per clock hour | 6 jobs | `SERVER_JOBS_PER_VISITOR_HOUR` |
| One visitor, per day | 20 jobs | `SERVER_JOBS_PER_VISITOR_DAY` |
| The whole site, per day | 150 jobs | `SERVER_JOBS_PER_DAY` |

- The site-wide cap is what bounds spend between two budget readings: at about ₹0.30 for a heavy job (60 s of OCR), a full day costs at most about ₹45.
- A heavy tool may count as more than one job against the site's day.
- A refused attempt uses up nothing further: an attempt refused for the hour does not count against the visitor's day, and a visitor past their own limit does not use up the site's day.
- Each count is one atomic add in Firestore that returns the new total, so two instances cannot both hand out the last job. If the count cannot be written, the job is refused.
- A visitor is their address as Google's front end saw it (a header a visitor sets cannot change it), an IPv6 visitor their /64. No usable address counts as one shared visitor, never as unlimited.
- **Privacy:** addresses are not stored. A counter is named by a keyed hash of the address; the key is made fresh each day and deleted, with that day's counters, one day after the day ends (Firestore TTL). After that the hashes cannot be traced back.
- A mistyped setting falls back to its default, never to "no limit".

## 3. What a visitor is told

Our words, sent by the job API as `{ code, message, retryAt }` and shown as they are (`Retry-After` is set when the time is known):

| Case | Status | Message |
|---|---|---|
| Budget used | 503 | Server tools are paused until 1 January: this month's free server budget is used up. Tools that run in your browser still work. |
| Paused for any other reason | 503 | Server tools are paused for now. Tools that run in your browser still work. |
| Site's day used | 429 | Today's free server jobs are all used. They come back tomorrow. Tools that run in your browser still work. |
| Visitor's day used | 429 | You've used today's 20 free server jobs. They come back tomorrow. Tools that run in your browser still work. |
| Visitor's hour used | 429 | You've used this hour's 6 free server jobs. Try again in 50 minutes. |

`GET /api/server-tools` answers `{ available, reason?, resumesAt? }` so a server tool's page can say it is paused before a file is picked. It gives no amounts and no cause beyond "budget" or "paused".

Where we differ from the reference: its free tier allows 3 tasks an hour and then asks for payment. Ours allows 6 an hour and 20 a day, never asks for payment, and says when the tool comes back.

## Acceptance criteria

- AC-1700 (unit): a schema 1.0 budget notification is read; anything malformed is dropped, not retried.
- AC-1701…1704 (unit): open below 90% of the budget; paused from 90% with the date it returns; open again on the new month's reading; paused with no reading, a reading older than 48 hours, a manual pause, the off switch or a failing store.
- AC-1705…1707 (unit): the hourly, daily and site-wide limits admit exactly their number, then refuse with the time to come back; the next hour and day start a new count.
- AC-1708 (unit): the visitor is the address Google appended; a visitor's own header cannot change it; no address is one shared visitor.
- AC-1709…1711 (unit): refused attempts use up nothing further; a heavy job counts as several; addresses are stored only as a keyed hash, and counters and the key expire one day after their day.
- AC-1712 (unit): a delivery is accepted only with Google's signature, this environment's audience and the push account; an expired, altered, unsigned or other-environment token is refused.
- AC-1713 (unit): the Firestore calls: this environment's documents only, one commit per add, the reading written without touching `manualPause`, the day's key created only if absent.
- AC-1714 (unit): settings are read; a mistyped one falls back to the default.
- AC-1715 (unit): outside staging and prod the delivery address answers 404 and the status is open, so server tools can be developed without a cloud project.
- AC-1716 (staging, by hand after `terraform apply`, steps in `infra/README.md`): a test reading at 95% published to the topic turns `/api/server-tools` to `{ "available": false, "reason": "budget" }` within a minute; one at 10% turns it back; an unsigned POST to `/api/internal/budget` gets 403.
