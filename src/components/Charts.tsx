import { useState, type ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BarChart3, Table2 } from 'lucide-react'
import { compact, money, numf } from '../lib/format'
import { t } from '../lib/i18n'
import type { Row } from '../lib/db'
import { IconBtn, Panel } from './ui'

type Series = { key: string; name: string; color: string }
/** Every chart can be switched to a table with the same numbers. */
function Frame({ title, data, series, label, isMoney, children }: { title: string; data: Row[]; series: Series[]; label: (r: Row) => string; isMoney?: boolean; children: ReactNode }) {
  const [tbl, set] = useState(false), empty = !data.some(r => series.some(s => +r[s.key]))
  return <Panel title={title} pad={false} action={!empty && <IconBtn label={t(tbl ? 'show_chart' : 'show_table')} onClick={() => set(!tbl)}>{tbl ? <BarChart3 size={18} /> : <Table2 size={18} />}</IconBtn>}>
    {empty ? <p className="px-4 pb-10 pt-8 text-center text-mute">{t('no_data_chart')}</p> : tbl ? <div className="max-h-72 overflow-auto"><table className="tbl"><thead><tr><th />{series.map(s => <th key={s.key}>{s.name}</th>)}</tr></thead><tbody>{data.map((r, i) => <tr key={i}><td>{label(r)}</td>{series.map(s => <td key={s.key} className="num">{isMoney ? money(r[s.key]) : numf(r[s.key])}</td>)}</tr>)}</tbody></table></div> : <div className="px-2 pb-3 pt-2" dir="ltr">{children}</div>}
  </Panel>
}
const ax = { stroke: 'var(--line)', tick: { fill: 'var(--mute)', fontSize: 12 }, tickLine: false } as const
const tip = (isMoney?: boolean) => <Tooltip cursor={{ fill: 'var(--sunk)' }} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10, color: 'var(--ink)', fontSize: 13 }} labelStyle={{ color: 'var(--mute)' }} itemStyle={{ color: 'var(--ink)' }} formatter={v => isMoney ? money(v) : numf(v)} />
const legend = <Legend iconType="square" iconSize={10} formatter={v => <span style={{ color: 'var(--ink)', fontSize: 13, marginInline: 5 }}>{v}</span>} />

export const RevenueBars = ({ title, data, fmt }: { title: string; data: Row[]; fmt: (d: string) => string }) => {
  const series = [{ key: 'collected', name: t('collected'), color: 'var(--c1)' }, { key: 'value', name: t('order_value'), color: 'var(--c2)' }]
  return <Frame title={title} data={data} series={series} label={r => fmt(r.d)} isMoney><ResponsiveContainer width="100%" height={240}><BarChart data={data} barGap={2} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="d" tickFormatter={fmt} {...ax} minTickGap={14} /><YAxis {...ax} axisLine={false} tickFormatter={compact} width={52} />{tip(true)}{legend}{series.map(s => <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} maxBarSize={20} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}</BarChart></ResponsiveContainer></Frame>
}
export const GrowthArea = ({ title, data, fmt }: { title: string; data: Row[]; fmt: (d: string) => string }) =>
  <Frame title={title} data={data} series={[{ key: 'n', name: t('customers'), color: 'var(--c1)' }]} label={r => fmt(r.d)}><ResponsiveContainer width="100%" height={220}><AreaChart data={data} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey="d" tickFormatter={fmt} {...ax} minTickGap={14} /><YAxis {...ax} axisLine={false} allowDecimals={false} width={52} />{tip()}<Area dataKey="n" name={t('customers')} type="monotone" stroke="var(--c1)" strokeWidth={2} fill="var(--c1)" fillOpacity={0.1} isAnimationActive={false} activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }} /></AreaChart></ResponsiveContainer></Frame>

