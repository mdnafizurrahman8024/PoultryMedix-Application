/**
 * Where the counted data come from. The database keeps each source apart (rx_use_rows, dx_case_rows in
 * supabase/migrations/202701010001_medicine_use_research.sql), so a page can show them together or one
 * at a time. Same codes on Android (lib/ml/data_sources.dart).
 */
export const DATA_SOURCES = ['all', 'vet', 'contribute', 'app']

export const dataSourceKey = (source) => `dataSource_${DATA_SOURCES.includes(source) ? source : 'all'}`
