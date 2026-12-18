# LocumStaff CRM: going live

This is [wacrm](https://github.com/ArnasDon/wacrm) (MIT licence) with shifts, locums and WhatsApp shift offers added.
Follow the steps in order. Never paste keys into chats, emails or the code.

## 1. Database (Supabase)

1. Create a Supabase project. Ask a POPIA adviser which region to use before you add real people.
2. From this folder, link the project and create the tables:

   ```bash
   npx supabase link --project-ref YOUR_PROJECT_REF
   ```
   ```bash
   npx supabase db push
   ```
3. Set up sign-in emails: see [auth-emails.md](auth-emails.md).

All migrations must run, in order. `071_locum_shifts.sql` adds the shift tables and rules.

## 2. Hosting

Use any host that runs Next.js, or Docker ([docker.md](docker.md)). Copy the names from `.env.example` and set at least:

| Setting | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase project settings |
| `ENCRYPTION_KEY` | Run `openssl rand -hex 32` and keep a safe copy |
| `META_APP_SECRET` | Meta app, App settings, Basic |
| `NEXT_PUBLIC_SITE_URL` | The CRM's own web address |

The `NEXT_PUBLIC_` values are built into the app, so rebuild after changing them.

## 3. WhatsApp (Meta Cloud API)

1. Create a Meta business app with WhatsApp, verify the business, and add a phone number for the CRM.
2. Sign in to the CRM and enter the number's details under Settings, WhatsApp.
3. In the Meta app, set the webhook address to `https://YOUR-CRM/api/whatsapp/webhook`, use the same verify token, and subscribe to `messages`.
4. If something does not connect, see [whatsapp-connection-troubleshooting.md](whatsapp-connection-troubleshooting.md).

## 4. The shift offer template

In Settings, Templates, create this and submit it to Meta. Offers stay blocked until it is approved.

| Field | Value |
|---|---|
| Name | `shift_offer` |
| Category | Utility (Meta may change it to Marketing, which can cost more) |
| Body | `{{1}} shift in {{2}}: {{3}}. Can you take it?` |
| Sample values | `GP`, `Pretoria`, `Mon, 28 Dec, 08:00 to 17:00` |
| Quick-reply buttons | `Yes` and `No`, exactly |

## 5. Add your team and locums

1. Invite coordinators under Settings, Members. Viewers can look but not send.
2. Add each locum on the Locums page. Tick the opt-in box only if they agreed, and keep a record of when and how.
3. Check each registration on the HPCSA's own register, then tick the box. The CRM does not contact the HPCSA.

## 6. Try it with one coordinator first

Use two staff phones as locums, then check:

- [ ] Both phones get the offer. The first Yes holds the shift and the second is told it was taken.
- [ ] The Shifts page moves the card to "Confirm now" without a refresh.
- [ ] Confirming sends the practice name and arrival details.
- [ ] Releasing puts the shift back on offer. Cancelling tells the locum.
- [ ] Replying STOP turns off offers for that person.

## How it behaves

- **GPs only, for now:** the forms offer no other profession. The database already allows nurses, pharmacists, dentists and specialists, so adding one later needs no database change.
- **Who can be offered a shift:** GPs in the same province, registration checked, registration and indemnity valid on the day the shift ends, opted in, and not already booked then. This is checked when the offer goes out and again when they say yes.
- **Typed answers:** "Yes", "Ja", "Yebo", "No", "Nee" and "Cha" count only straight after an offer. Anything longer waits in the inbox for a person.
- **24-hour rule:** WhatsApp allows ordinary messages only within 24 hours of the locum's last message. If a confirmation can't be sent, the booking stays and the CRM asks you to phone.
- **Privacy:** typed chat messages containing a South African ID number are blocked. Photos, files and broadcasts are not checked.

## Not included

- Reminders before a shift, and automatic messages about expiring documents. Expiry dates turn red on the Locums page 30 days ahead.
- STOP covers shift offers only. Don't send wacrm broadcasts to people who opted out.
