-- The reference ingest (service role) inserts into public.documents, whose id is an identity column:
-- inserting needs USAGE on its sequence as well as the table grant added in 202612190001.
grant usage, select on sequence public.documents_id_seq to service_role;
