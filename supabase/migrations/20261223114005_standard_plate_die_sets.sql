begin;

-- Update only the list used by the existing atomic standardPlates operation.
-- Existing BOM rows are left untouched until the user requests a bulk save.
do $migration$
declare
  definition text := pg_get_functiondef('public.manage_entity(text,jsonb,bigint)'::regprocedure);
  original constant text := $old$'DB1ダイバッキング','DPダイプレート'] loop$old$;
  expanded constant text := $new$'DB1ダイバッキング','DPダイプレート','DS1ダイセット','DS2ダイセット'] loop$new$;
begin
  if position(expanded in definition)>0 then return; end if;
  if position('standardPlates' in definition)=0 or position(original in definition)=0 then
    raise exception 'Unexpected standardPlates definition';
  end if;
  execute replace(definition,original,expanded);
end $migration$;

commit;
