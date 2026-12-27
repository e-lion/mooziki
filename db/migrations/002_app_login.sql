-- The app's own login: Mooziki's two tables, and only what the app does to them.
-- It has no password, so nobody can use it until `npm run db:password` is followed.
create role mooziki_app login noinherit nocreatedb nocreaterole;
alter role mooziki_app set statement_timeout = '10s';

grant usage on schema public to mooziki_app;
grant select, insert, update (is_open) on public.mooziki_booths to mooziki_app;
grant select, insert, update (status, updated_at) on public.mooziki_song_requests to mooziki_app;

create policy "app reads booths" on public.mooziki_booths
  for select to mooziki_app using (true);
create policy "app opens booths" on public.mooziki_booths
  for insert to mooziki_app with check (true);
create policy "app pauses booths" on public.mooziki_booths
  for update to mooziki_app using (true) with check (true);

create policy "app reads requests" on public.mooziki_song_requests
  for select to mooziki_app using (true);
create policy "app adds requests" on public.mooziki_song_requests
  for insert to mooziki_app with check (true);
create policy "app moves requests" on public.mooziki_song_requests
  for update to mooziki_app using (true) with check (true);
