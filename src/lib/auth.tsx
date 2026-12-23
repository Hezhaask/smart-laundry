import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { qc, run, sb, useQ, type Role, type Row } from './db'
type Auth = { session: Session | null; ready: boolean; me: Row | null; role: Role | null; front: boolean; mgmt: boolean; failed: (() => void) | null }
const Ctx = createContext<Auth>({ session: null, ready: false, me: null, role: null, front: false, mgmt: false, failed: null })
export const useAuth = () => useContext(Ctx)
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, set] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    sb.auth.getSession().then(({ data }) => set(data.session))
    const { data } = sb.auth.onAuthStateChange((e, s) => { if (e === 'SIGNED_OUT') qc.clear(); set(s) })
    return () => data.subscription.unsubscribe()
  }, [])
  const id = session?.user.id
  const q = useQ<Row | null>(['me', id], () => run<Row | null>(sb.from('profiles').select('*').eq('id', id!).maybeSingle()), { enabled: Boolean(id), every: 60_000 })
  const me = id ? q.data ?? null : null, role = me?.active ? me.role as Role : null
  return <Ctx.Provider value={{ session: session ?? null, ready: session !== undefined && (!id || !q.isPending), me, role, front: ['owner', 'manager', 'receptionist'].includes(role ?? ''), mgmt: ['owner', 'manager'].includes(role ?? ''), failed: id && q.error && !q.data ? () => { q.refetch() } : null }}>{children}</Ctx.Provider>
}
