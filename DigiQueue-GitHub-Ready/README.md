# DigiQueue

**Smart Digital Queue Management System**

## Screenshots

Screenshots can be added here after capturing the discovery page, customer token dashboard, and owner workspace.

| Discovery | Customer dashboard | Owner workspace |
| --- | --- | --- |
| Screenshot placeholder | Screenshot placeholder | Screenshot placeholder |

DigiQueue is a responsive queue management app for discovering participating businesses, joining their live queues, and managing an establishment from an owner workspace.

## Run locally

1. Copy `.env.example` to `.env.local` and set your Supabase URL, public anon/publishable key, and Google Maps JavaScript API key.
2. Install packages and start Vite:

   ```sh
   pnpm install
   pnpm dev
   ```

3. Open the local URL printed by Vite (usually `http://localhost:5173`).

The app requires the SQL migrations below before Supabase-backed flows will work. Without credentials, the discovery screen remains viewable and displays setup guidance.

## Supabase setup

Run the SQL files in `supabase/migrations` in filename order in Supabase Dashboard → SQL Editor:

1. `202611290001_core_tables.sql`
2. `202611290002_queue_functions.sql`
3. `202611290003_security_storage.sql`
4. `202611290004_import_legacy_queuelocal.sql`

The migrations create profiles, business listings, service and product items, opening hours, business images, queue settings, queue tokens and notifications. They also create the public image bucket and add the queue tables to Supabase Realtime. The final migration conditionally carries forward non-demo `venues` and `queue_entries` from the earlier QueueLocal schema; it safely does nothing on a fresh project.

In Authentication → Providers, enable Email and Google. The earlier QueueLocal setup reported that Google was missing its OAuth client secret, so Google sign-in will stay unavailable until the provider's client ID and secret are configured in Supabase. Keep the secret in Supabase and out of this project. Add your development URL and production URL to Supabase Auth's Site URL and allowed redirect URLs. In Google Cloud, add Supabase's OAuth callback URL to the OAuth client's authorized redirect URIs.

Use only the Supabase anon or publishable key in `VITE_SUPABASE_ANON_KEY`. Never put a service-role key in a `VITE_` variable or browser code. Database access is protected by row-level security and owner/customer checks in the RPC functions. New accounts start as customers; a signed-in user may explicitly register as a business owner from Owner studio.

## Maps setup

Enable the Google Maps JavaScript API in Google Cloud, create a browser key, and restrict the key by allowed website referrers and enabled APIs. Set it as `VITE_GOOGLE_MAPS_API_KEY`. Business addresses still link to Google Maps directions if the API key is not configured.

## Queue behavior

- The `join_queue` RPC takes a per-business database row lock while checking capacity, preventing duplicate active bookings and assigning token numbers safely under concurrent requests.
- Owners call the next waiting customer, mark the called token served, skip a token, cancel a token, or pause/close the queue. Serving, skipping, or cancelling the called token automatically advances the next customer when the queue is open.
- Customers can track active and past tokens. Supabase Realtime refreshes customer and owner queues, public wait counts, and in-app notifications.
- Owners can create multiple listings, edit business details and hours, publish or hide listings, manage capacity, upload images, and add priced services or menu items with estimated durations.
- Owner analytics show completed customers, current wait count, daily bookings, average wait, and a seven-day bookings/served chart.

The discovery directory contains businesses that have published a DigiQueue profile. It does not import unregistered third-party business listings.

## Build

```sh
pnpm build
pnpm preview
```
