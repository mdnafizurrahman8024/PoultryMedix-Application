import { DATA_SOURCES, dataSourceKey } from '../lib/dataSources.js'

/** All sources / vet prescriptions / contributions / app users. */
export default function SourceFilter({ value, onChange, t }) {
  return (
    <div className="pm-amr-sources" role="group" aria-label={t('dataSourceTitle')}>
      <strong>{t('dataSourceTitle')}</strong>
      {DATA_SOURCES.map((source) => (
        <button key={source} type="button" aria-pressed={value === source} onClick={() => onChange(source)}>{t(dataSourceKey(source))}</button>
      ))}
    </div>
  )
}
