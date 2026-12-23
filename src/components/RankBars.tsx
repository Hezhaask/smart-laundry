import { numf } from '../lib/format'
import { t } from '../lib/i18n'
import { Panel } from './ui'

/** Horizontal bars built in HTML so long Kurdish names keep their full width and direction. */
export function RankBars({ title, rows }: { title: string; rows: { name: string; n: number }[] }) {
  const max = Math.max(...rows.map(r => r.n), 1)
  return <Panel title={title}>{!rows.some(r => r.n) ? <p className="pb-6 pt-4 text-center text-mute">{t('no_data_chart')}</p> : <ul className="space-y-2.5">{rows.map((r, i) => <li key={i} className="grid grid-cols-[minmax(90px,38%)_1fr] items-center gap-3 text-[14px]"><span>{r.name}</span><span className="flex items-center gap-2"><i className="block h-4 rounded-e" style={{ width: `${Math.max(r.n / max * 82, r.n ? 2 : 0)}%`, background: 'var(--c1)' }} /><b className="num">{numf(r.n)}</b></span></li>)}</ul>}</Panel>
}
