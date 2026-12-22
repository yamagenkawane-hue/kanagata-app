begin;
-- Only the private functions, executing as the table owner, may use these tables.
create policy no_direct_sessions on app_private.operator_sessions
  as restrictive for all to public using (false) with check (false);
create policy no_direct_changes on app_private.operator_changes
  as restrictive for all to public using (false) with check (false);
commit;
