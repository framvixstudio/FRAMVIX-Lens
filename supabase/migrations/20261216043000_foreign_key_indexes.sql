-- FRAMVIX Lens — add missing indexes for foreign-key columns.
-- Preserve any existing B-tree index whose leading key columns already cover a foreign key.

do $index_foreign_keys$
declare
  v_fk record;
  v_columns text;
  v_index_name text;
  v_key_count integer;
begin
  for v_fk in
    select
      con.oid as constraint_oid,
      con.conrelid as table_oid,
      con.conkey as key_attnums,
      ns.nspname as schema_name,
      tbl.relname as table_name,
      array_agg(att.attname order by key_column.ordinality) as column_names
    from pg_constraint con
    join pg_class tbl on tbl.oid = con.conrelid
    join pg_namespace ns on ns.oid = tbl.relnamespace
    cross join lateral unnest(con.conkey) with ordinality as key_column(attnum, ordinality)
    join pg_attribute att
      on att.attrelid = con.conrelid
     and att.attnum = key_column.attnum
     and not att.attisdropped
    where con.contype = 'f'
      and ns.nspname in ('public', 'private')
    group by con.oid, con.conrelid, con.conkey, ns.nspname, tbl.relname
  loop
    v_key_count := cardinality(v_fk.key_attnums);

    if not exists (
      select 1
      from pg_index idx
      where idx.indrelid = v_fk.table_oid
        and idx.indisvalid
        and idx.indnkeyatts >= v_key_count
        and (
          select array_agg(index_column.attnum::smallint order by index_column.ordinality)
          from unnest(idx.indkey::smallint[]) with ordinality as index_column(attnum, ordinality)
          where index_column.ordinality <= v_key_count
        ) = v_fk.key_attnums
    ) then
      select string_agg(format('%I', column_name), ', ' order by ordinality)
        into v_columns
      from unnest(v_fk.column_names) with ordinality as fk_column(column_name, ordinality);

      v_index_name :=
        left('idx_' || v_fk.table_name || '_' || array_to_string(v_fk.column_names, '_'), 45)
        || '_' || substr(md5(v_fk.schema_name || '.' || v_fk.table_name || ':' || v_fk.constraint_oid::text), 1, 8);

      execute format(
        'create index if not exists %I on %I.%I (%s)',
        v_index_name,
        v_fk.schema_name,
        v_fk.table_name,
        v_columns
      );
    end if;
  end loop;
end;
$index_foreign_keys$;
