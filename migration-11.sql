-- Daybird migration 11: land passes are retired. Closes the three land tables to the website.
-- Safe to re-run. DELETES NOTHING: any rows stay where they are, visible only in the Supabase dashboard, and account
-- deletion (the delete-account function) still clears a person's own rows.
-- Run migrations 1-9 first. To see whether anyone ever used it, before or after:
--   select (select count(*) from listings) as listings, (select count(*) from bookings) as bookings;

drop policy if exists "listings read"      on listings;
drop policy if exists "listings write"     on listings;
drop policy if exists "bookings own"       on bookings;
drop policy if exists "bookings host read" on bookings;
drop policy if exists "private host"       on listing_private;
drop policy if exists "private booked"     on listing_private;

-- Row-level security stays on with no policies, so the public key can neither read nor write these tables.
alter table listings        enable row level security;
alter table bookings        enable row level security;
alter table listing_private enable row level security;
