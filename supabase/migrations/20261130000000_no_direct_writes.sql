-- Requests never go straight into the database (Collins, 30 Nov 2026).
--
-- Every write goes through a server action or job that names its columns, with
-- the service role. The browser's own key (anon, authenticated) may write
-- nothing directly, except a player's own username and club on their profile.
-- So a request with extra fields (is_admin, resolved, someone else's user_id)
-- has nowhere to land. New accounts are normal players: handle_new_user()
-- inserts only the id, and only an admin, through the SQL editor, sets
-- is_admin.

-- The waitlist is over: the games are live (20 Nov 2026). Its emails go with it.
drop table if exists public.waitlist;

-- Players never filed answer reports from the app; the policy let a client
-- insert any column, resolved included.
drop policy if exists "report own guess" on public.answer_reports;

-- No direct writes from the browser's roles, on any table, now or later.
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;

-- The one exception: your own profile's name and club (policy "update own
-- profile"; the once-a-season club rule is the guard_favourite_club trigger).
grant update (username, favourite_club_id, club_asked_at) on public.profiles to authenticated;

-- The launch email's job is gone; its old runs stay in the log.
alter table public.job_runs drop constraint job_runs_job_check;
alter table public.job_runs add constraint job_runs_job_check
  check (job in ('fixtures', 'match-data', 'import-wikidata', 'drafts', 'launch-email', 'whistle-morning', 'whistle-evening', 'posts-morning', 'posts-evening'));
