// Fixed staging-only policy. The migration entry point must validate the
// leased database and owner before invoking this operation.
export const STAGING_AUDIT_ACL_SQL = "REVOKE UPDATE, DELETE, TRUNCATE, TRIGGER ON TABLE public.audit_event FROM trigenys_studio_staging_runtime RESTRICT";
export const STAGING_AUDIT_ACL_CHECK_SQL = `
  SELECT has_table_privilege('trigenys_studio_staging_runtime','public.audit_event','SELECT')
    AND has_table_privilege('trigenys_studio_staging_runtime','public.audit_event','INSERT')
    AND NOT has_any_column_privilege('trigenys_studio_staging_runtime','public.audit_event','UPDATE')
    AND NOT has_table_privilege('trigenys_studio_staging_runtime','public.audit_event','DELETE')
    AND NOT has_table_privilege('trigenys_studio_staging_runtime','public.audit_event','TRUNCATE')
    AND NOT has_table_privilege('trigenys_studio_staging_runtime','public.audit_event','TRIGGER')
    AS qualified
`;
