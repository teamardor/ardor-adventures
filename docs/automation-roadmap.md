# Automation roadmap (2027: "let's do things different")

Goal: automate as much of Ardor Adventures' routine work as possible, with one approval step on the phone.

## Design
- **AWS is the always-on part** (site, start lists, photo search already live there): scheduled posts, reminders,
  emails/texts, results, the Monday brief. If the home box or home internet is down, nothing time-critical is missed.
- **Social Box at home** (tiny business PC, modern Intel, 32 GB, 2 TB, Ubuntu): heavy work only, i.e. video rendering,
  reels, photo culling. It takes jobs from AWS (S3) and puts finished files back.
- **Race-day hub** (trailer, Windows, RACE|RESULT 14): timing, finish-line camera recording, 5-second finish clips
  (cut without re-encoding) uploaded to S3 and texted to runners as links. Separate box from the Social Box.
- **One approval inbox** on the phone: every draft (post, reel, email) is a card: approve, edit, schedule or skip.
  Categories that prove reliable (e.g. "results posted") can later go out on their own.
- Old OptiPlex 3020M: test bench for the Social Box pipeline, then a spare.

## Areas
1. **Photos:** ingest (card or upload link), cull (blur, closed eyes, duplicates), auto-tag bibs and faces (Rekognition;
   Kids Run bib-only), watermark, credit, publish to the gallery, "your photos are ready" per runner, best-of carousel
   drafts, remaining SmugMug years moved to S3.
2. **Video:** Team Ardor run reels (GoPro HERO10 GPS or Strava overlays), finish-line clips (race-day hub), personal
   finisher reels (photos + course flyover + time), course flyover promos, YouTube recaps and Shorts.
3. **Content engine:** each event's data drives a calendar (registration opens, price changes, milestones, race week,
   race morning, results, photos, thank-yous), adapted per channel (size, caption length, hashtags, sponsor tags).

   | Channel | Gets | Automated? |
   |---|---|---|
   | Ardor Adventures Facebook + Instagram | everything, brand voice | yes (Meta Graph API, one Meta app for all Pages) |
   | Each event's Facebook Page | that event only | yes (same app, one Page token each) |
   | Event Instagram accounts (few) | that event's posts | yes, if Business accounts linked to their Page |
   | Threads | adapted Instagram posts | yes (Threads API) |
   | YouTube | Shorts, flyovers, recaps | yes (YouTube Data API) |
   | X | short versions | draft only (API limited) |
   | Team Ardor private Facebook Group | reminders, recaps | draft only (Meta removed group posting for apps) |
   | Team Ardor Strava Club | data source (miles, turnout) | read only |
4. **Team Ardor:** weekly run reminder (route from the course editor, sunset, tide, weather), weekly Strava recap
   graphic and shout-outs, new-member welcome drafts, group-run reels.
5. **Runner messages:** confirmation and update emails for every event, race-week text, finish text (clip + result),
   photos-ready and finisher-reel messages, "next race" invite with a returning-runner code.
6. **Results:** archive automatically when RACE|RESULT marks results final; podium, course-record and Largest Team graphics.
7. **Monday brief:** registrations vs goal and vs last year's pace, deadlines (prices, medals, shirts, permits),
   open volunteer slots, last week's posts and reach; alerts (stalled registrations, site down, unconfirmed courses).
8. **Sponsors:** post-event report (reach, photos with their banner, mentions), thank-you posts.
9. **Behind the scenes:** nightly backups, footage to S3 Glacier, site checks (links, certificate, speed).

## Stays manual (on purpose)
Final approval of posts (at first), anything showing a minor's face, music choices, posts to the private Facebook
group and X.

## Order (by race date)
1. **Before Resolution (Jan 2, 2027):** Resolution social kit and content calendar (graphics + captions, scheduled in
   Meta Business Suite), photo automation v2, Monday brief. All without the Social Box.
2. **January:** Social Box hardware and setup; Team Ardor reels, weekly reminder and Strava recap; finish-clip test at
   Perpetua (Jan 9).
3. **Before Shamrock (Mar 13):** finish clips and personal finisher reels for the 10th, automatic posting to Facebook
   Pages and Instagram (Meta app), "next race" invites.
4. **Spring on:** sponsor reports; per-channel auto-posting where drafts have proven reliable.

## Open decisions
- Music license: Epidemic Sound or Artlist business plan now; commissioned Oregon Coast musicians over time.
- Remote access to the Social Box: Tailscale, NetBird or Cloudflare Tunnel (decide at setup). RustDesk stays for the Windows hub.
- Who besides Ed approves posts.
