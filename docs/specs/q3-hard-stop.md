# Q3: Budget hard stop and daily job limits

Charter rule 5: the ₹1000 a month budget is a hard stop, and no server tool ships before reaching it switches server tools off by itself. This is that switch, and the gate every server job passes. No tool uses it yet; the first server tool (Word to PDF, F14) calls it before it accepts an upload. Nothing on a page changes in this version, so there is no mockup.

Not in this version, and why: the job queue with its live position (it needs a worker to queue for, so it comes with F14); a CDN for static files (a separate infra change); setting a worker's instance count to zero (there is no worker service yet: F14 adds its service to the stop).

## 1. The hard stop

- Cloud Billing publishes the month's spend to a Pub/Sub topic several times a day, whether a threshold was crossed or not. A push subscription per environment delivers each reading to that environment's web service at `/api/internal/budget`, which stores the newest one in Firestore.
- From **90% of the budget** in the stored reading, every server job is refused until the next month's reading arrives. Billing figures are hours old, so the stop comes before the last rupee; the share is a setting (`SERVER_TOOLS_STOP_AT`).
- It **fails closed**. No reading yet, no reading for 48 hours, a reading whose numbers or dates cannot be trusted, or a store that cannot be read all mean paused. So does a service that does not know its environment: on Cloud Run, anything but `APP_ENV` staging or prod refuses every job (and asks Pub/Sub to bring the reading again). Removing or breaking any part of the pipeline switches server tools off, never on.
- It opens again by itself: the first reading of the new month is under the budget.
- Two switches by hand: `manualPause` on the budget document in the Firestore console (takes effect within 30 seconds, no deploy; any value but the boolean `false` pauses, so a slip of type still stops), and `SERVER_TOOLS=off` on the service.
- Of two readings arriving together, the older can never replace the newer: the write goes through only if the stored reading has not changed since it was compared.
- The delivery address is public like the rest of the site, so each delivery must carry Google's signature, made as the `budget-push` service account for this environment's audience, and name this environment's subscription. Anything else gets 403. A staging delivery is refused by prod and the other way round.
- Browser tools are not touched by any of this: they cost nothing and keep working.

## 2. Daily limits

Counted on the UTC clock, before any upload is accepted:

| Limit | Default | Setting |
|---|---|---|
| One browser, per clock hour | 6 jobs | `SERVER_JOBS_PER_VISITOR_HOUR` |
| One browser, per day | 20 jobs | `SERVER_JOBS_PER_VISITOR_DAY` |
| One network (address), per clock hour | 30 jobs | `SERVER_JOBS_PER_NETWORK_HOUR` |
| One network (address), per day | 60 jobs | `SERVER_JOBS_PER_NETWORK_DAY` |
| The whole site, per day | 150 jobs | `SERVER_JOBS_PER_DAY` |

- The site-wide cap is what bounds spend between two budget readings: at about ₹0.30 for a heavy job (60 s of OCR), a full day costs at most about ₹45.
- A heavy tool may count as more than one job against the site's day.
- A refused attempt uses up as little as can be: an attempt refused for the browser's hour does not count against its day, a browser past its own hour or day does not use up its network's allowance, and neither uses up the site's day. (A browser stopped by its network's limit has used one of its own.)
- A refusal costs us nothing either: a visitor past a limit is remembered on the instance until that limit resets, so repeated attempts are answered without a read or a write. Without this, one client hammering the address could spend the budget on database writes alone.
- Each count is one atomic add in Firestore that returns the new total, so two instances cannot both hand out the last job. If the count cannot be written, the job is refused.
- A visitor is their address as Google's front end saw it (a header a visitor sets cannot change it), an IPv6 visitor their /64. No usable address counts as one shared network, never as unlimited.
- **People behind one shared address** (a college, an office, a phone network's NAT, a VPN) each get their own allowance (owner, 5 Dec 2026). Two layers:
  - **The browser.** When a server job starts, and never on page load, the page works out a browser fingerprint with the open-source FingerprintJS (v5, MIT, about 16 KB gzipped in its own chunk, its usage ping switched off) and sends its 32-character code with the job calls to our own origin, in the `X-Browser-Key` header. The details it is made from never leave the browser, and nothing is stored on the device. The paid service, which sends visitor data to a third party, is not used. One browser is the pair (address, code): the same code on another address is another visitor, because two phones of one model can have the same code.
  - **The network.** The address as a whole has a ceiling of five browsers' worth an hour, and 60 a day, which is 40% of the site's day. The code is whatever the caller sends, so a script can make up as many as it likes; the network ceiling is what holds then, with the site's day and the budget stop behind it. Nothing here weakens the bound on spend.
  - A browser that sends no code, or one of the wrong shape, shares one browser's allowance with the others on its address that send none: what every visitor had before. A job is never held up or refused because the code could not be made (it is given 1.5 seconds).
  - Known limit: fingerprints are not unique. Identical devices on one network (a lab of the same PCs, phones of one model on one carrier address) can share a code and so share an allowance. That is still never worse than before.
  - The library's `cookiesEnabled` source sets a test cookie for an instant; it is left out, so the pages' "no cookies" stays true to the letter.
  - **Following a job.** The job routes' per-minute call limit stays per address and takes no notice of the browser's code, so nothing a caller sends raises it. "Where is my job" (`GET /api/jobs/{id}`, asked every 1.5 s by a page following a job) has its own limit of 1,200 a minute per address, room for 30 people each following a job, where all calls shared 240 before. It can be that high because the answer is kept: for one second while a job is moving, so the store is read at most 60 times a minute for one job however many ask; for a minute once it is done; and for an hour once it is gone or failed, which never change. A job made and not started within 30 minutes is ended when asked about, so a job is moving for 50 minutes at most (30 to start, 15 in line, 5 working), and the number of jobs an address has is what the gate limits (60 a day). A job that is over costs a read an hour, not a read a second for the day its record lasts. Every other call (create, start, result, delete) keeps the limit of 240.
- **Privacy:** the counters hold no addresses and no browser codes. A counter is named by a keyed hash of the address, or of the address and the browser's code; the key is made fresh each day and expires, with that day's counters, one day after the day ends. Firestore's TTL then deletes them, typically within another day, so they are gone about two days after their day; after that the hashes cannot be traced back. This is about the counters only: Cloud Run's request logs record the caller's address like any web server's, for 30 days. Page copy must not say "we never see your address".
- **The wake call** (`POST /api/jobs/wake`, which starts the worker ahead of a job) is not a job and counts against none of the numbers above. It passes this gate all the same: nothing is woken while server tools are paused, for a network this instance knows is past its limit, or once the site's day is spent, and it has its own ceilings (6 a minute per address, one call to the worker per 20 s per instance, 300 a day for the site). The limits, and what a flood of wakes can cost at worst (about ₹27 a day), are in `f14-word-to-pdf.md` §4.
- A mistyped setting falls back to its default, never to "no limit", and no setting raises a daily limit past 500.
- Accepted risk: Firestore has no per-document IAM, so the staging service's account could write prod's documents. The code keeps each environment to `env/<env>/`; both services are ours and deploy the same code.

## 3. What a visitor is told

Our words, sent by the job API as `{ code, message, retryAt }` and shown as they are (`Retry-After` is set when the time is known):

| Case | Status | Message |
|---|---|---|
| Budget used | 503 | Server tools are paused until 1 January: this month's free server budget is used up. Tools that run in your browser still work. |
| Paused for any other reason | 503 | Server tools are paused for now. Tools that run in your browser still work. |
| Site's day used | 429 | Today's free server jobs are all used. They come back tomorrow. Tools that run in your browser still work. |
| Visitor's day used | 429 | You've used today's 20 free server jobs. They come back tomorrow. Tools that run in your browser still work. |
| Visitor's hour used | 429 | You've used this hour's 6 free server jobs. Try again in 50 minutes. |
| Network's day used | 429 | Your network has used today's free server jobs. They come back tomorrow. Tools that run in your browser still work. |
| Network's hour used | 429 | Your network has used this hour's free server jobs. Try again in 50 minutes. |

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
- AC-1717 (unit): a delivery end to end: unsigned is 403 and stores nothing; a signed reading is stored and the gate reads it at once; an older, repeated, other-environment or unreadable delivery is acknowledged and changes nothing; a store failure is not acknowledged.
- AC-1718 (unit): on Cloud Run or a production build, a missing or mistyped `APP_ENV` closes the gate; a refused visitor causes no further read or write; a reading with bad numbers or a future date is paused; of two readings at once the older gives way.
- AC-1719 (unit): two browsers on one address each get the full hourly and daily allowance; the same code on another address is another visitor; browsers with no code share one allowance on their address; made-up codes stop at the network's hour or day with its own message and no further write; a browser past its own limit does not use up its network's.
- AC-1720 (unit): the visitor is the address Google saw plus the code the page sent; a code of any other shape counts as none; the code is stored only inside the daily keyed hash.
- AC-1721 (unit): "where is my job" is read from the store once a second per job however many ask and whatever they send; a failed read is not kept; a job that is done, failed or gone is read once a minute or once an hour however often it is asked about; a job never started is ended when asked about after 30 minutes; the call limits are per address only.
- AC-1722 (unit and e2e): every job call to our origin carries the code, asked for once per job; the upload to the bucket does not; with no code the job still runs. In a real browser under the production CSP, the library loads only when a job starts, makes a code, writes no cookie even for an instant, and no request leaves for any other origin.
- AC-1716 (staging, by hand after `terraform apply`, steps in `infra/README.md`): a test reading at 95% published to the topic turns `/api/server-tools` to `{ "available": false, "reason": "budget" }` within a minute; one at 10% turns it back; an unsigned POST to `/api/internal/budget` gets 403.
