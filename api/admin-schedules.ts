import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { createHmac, timingSafeEqual } from 'node:crypto'

const ROLES = ['MASTER', 'BRANCH', 'AGENCY', 'MANAGER']
const PAGE_SIZE = 50
const fields = 'id,schedule_date,title,merchant_name,memo,completed,completed_at,created_at,updated_at'

function readSession(req: VercelRequest, secret: string) {
  const cookie = (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith('nxg_admin_session='))
  const parts = (cookie?.slice('nxg_admin_session='.length) || '').split('.')
  if (parts.length !== 2 || !secret) return null
  const [body, signature] = parts
  const expected = createHmac('sha256', secret).update(body).digest('base64url')
  const actual = Buffer.from(signature)
  const check = Buffer.from(expected)
  if (actual.length !== check.length || !timingSafeEqual(actual, check)) return null
  try {
    const session = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    const id = Number(session.id)
    if (!Number.isSafeInteger(id) || id <= 0 || typeof session.login_id !== 'string' || !session.login_id || !Number.isFinite(Number(session.exp)) || Number(session.exp) <= Date.now()) return null
    return { id, loginId: session.login_id }
  } catch { return null }
}

function koreaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  return ['year', 'month', 'day'].map(type => parts.find(p => p.type === type)?.value || '').join('-')
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function validUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function readText(value: unknown, max: number, required = false): string | null {
  if (typeof value !== 'string') return null
  const s = value.trim()
  if ((required && !s) || s.length > max || s.includes('\u0000')) return null
  return s
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store')
  const fail = (status: number, message: string) => res.status(status).json({ success: false, message })
  const ok = (data: Record<string, unknown> = {}) => res.status(200).json({ success: true, ...data })
  if (req.method !== 'POST') return fail(405, 'POST 요청만 가능합니다.')
  if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type'] || ''))) return fail(415, 'JSON 요청만 가능합니다.')
  const origin = req.headers.origin
  if (origin) {
    try {
      const parsed = new URL(origin)
      if (parsed.protocol !== 'https:' || parsed.host !== req.headers.host) return fail(403, '허용되지 않은 요청입니다.')
    } catch { return fail(403, '허용되지 않은 요청입니다.') }
  }
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim()
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const secret = process.env.ADMIN_SESSION_SECRET || ''
  if (!url || !key || !secret) return fail(500, '서버 설정 오류입니다.')
  const session = readSession(req, secret)
  if (!session) return fail(401, '관리자 로그인이 필요합니다.')
  const body = req.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, '요청 형식이 올바르지 않습니다.')
  const action = body.action
  if (!['access', 'list', 'create', 'update', 'complete', 'delete', 'permissions', 'setPermission'].includes(action)) return fail(400, '잘못된 요청입니다.')
  const page = body.page === undefined ? 1 : body.page
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return fail(400, '페이지 번호가 올바르지 않습니다.')
  const start = (page - 1) * PAGE_SIZE
  const today = koreaToday()
  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data: actor, error: actorError } = await db.from('admin_users').select('id,login_id,role,status').eq('id', session.id).eq('login_id', session.loginId).eq('status', '사용중').maybeSingle()
    if (actorError) throw actorError
    if (!actor || !ROLES.includes(actor.role)) return fail(401, '관리자 인증정보를 확인해주세요.')
    const actorId = actor.id
    const master = actor.role === 'MASTER'
    let enabled = master
    if (!master) {
      const { data: permission, error } = await db.from('nxg_admin_schedule_permissions').select('enabled').eq('admin_user_id', actorId).maybeSingle()
      if (error) throw error
      enabled = permission?.enabled === true
    }
    if (action === 'access') {
      let dueCount = 0
      if (enabled) {
        const { count, error } = await db.from('nxg_admin_schedules').select('id', { count: 'exact', head: true }).eq('admin_user_id', actorId).eq('completed', false).lte('schedule_date', today)
        if (error) throw error
        dueCount = count || 0
      }
      return ok({ enabled, canManagePermissions: master, dueCount, today, accountId: actorId })
    }
    if (action === 'permissions' || action === 'setPermission') {
      if (!master) return fail(403, '최고관리자만 권한을 설정할 수 있습니다.')
      if (action === 'permissions') {
        const { data: users, count, error } = await db.from('admin_users').select('id,login_id,admin_name,company_name,role', { count: 'exact' }).eq('status', '사용중').in('role', ['BRANCH', 'AGENCY', 'MANAGER']).order('id').range(start, start + PAGE_SIZE - 1)
        if (error) throw error
        const rows = users || []
        const ids = rows.map(u => u.id)
        let allowed = new Set<string>()
        if (ids.length) {
          const { data: permissions, error: permError } = await db.from('nxg_admin_schedule_permissions').select('admin_user_id').in('admin_user_id', ids).eq('enabled', true)
          if (permError) throw permError
          allowed = new Set((permissions || []).map(p => String(p.admin_user_id)))
        }
        return ok({ users: rows.map(u => ({ ...u, enabled: allowed.has(String(u.id)) })), page, pageSize: PAGE_SIZE, total: count || 0 })
      }
      const targetId = Number(body.adminUserId)
      if (!Number.isSafeInteger(targetId) || targetId <= 0 || typeof body.enabled !== 'boolean') return fail(400, '관리자와 사용 권한을 확인해주세요.')
      const { data: target, error: targetError } = await db.from('admin_users').select('id,role').eq('id', targetId).eq('status', '사용중').in('role', ['BRANCH', 'AGENCY', 'MANAGER']).maybeSingle()
      if (targetError) throw targetError
      if (!target) return fail(404, '사용 중인 지사, 대리점 또는 담당자 계정을 찾을 수 없습니다.')
      const { error } = await db.from('nxg_admin_schedule_permissions').upsert({ admin_user_id: target.id, enabled: body.enabled, updated_at: new Date().toISOString() }, { onConflict: 'admin_user_id' })
      if (error) throw error
      return ok({ enabled: body.enabled })
    }
    if (!enabled) return fail(403, '일정관리 사용 권한이 없습니다.')
    if (action === 'list') {
      const scope = body.scope || 'pending'
      if (!['pending', 'due', 'completed'].includes(scope)) return fail(400, '조회 구분이 올바르지 않습니다.')
      let query = db.from('nxg_admin_schedules').select(fields, { count: 'exact' }).eq('admin_user_id', actorId).eq('completed', scope === 'completed')
      if (scope === 'due') query = query.lte('schedule_date', today)
      const { data, count, error } = await query.order(scope === 'completed' ? 'completed_at' : 'schedule_date', { ascending: scope !== 'completed' }).order('id').range(start, start + PAGE_SIZE - 1)
      if (error) throw error
      return ok({ schedules: data || [], page, pageSize: PAGE_SIZE, total: count || 0, today })
    }
    if (action !== 'create' && !validUuid(body.id)) return fail(400, '일정 번호가 올바르지 않습니다.')
    const now = new Date().toISOString()
    if (action === 'create' || action === 'update') {
      const title = readText(body.title, 200, true)
      const merchantName = readText(body.merchantName ?? '', 200)
      const memo = readText(body.memo ?? '', 2000)
      if (!validDate(body.scheduleDate) || title === null || merchantName === null || memo === null) return fail(400, '날짜, 제목 및 내용을 확인해주세요.')
      const values = { schedule_date: body.scheduleDate, title, merchant_name: merchantName, memo, updated_at: now }
      const query = action === 'create'
        ? db.from('nxg_admin_schedules').insert({ ...values, admin_user_id: actorId })
        : db.from('nxg_admin_schedules').update(values).eq('admin_user_id', actorId).eq('id', body.id)
      const { data, error } = await query.select(fields).maybeSingle()
      if (error) throw error
      if (!data) return fail(404, '일정을 찾을 수 없습니다.')
      return ok({ schedule: data })
    }
    if (action === 'complete') {
      if (typeof body.completed !== 'boolean') return fail(400, '완료 상태를 확인해주세요.')
      const { data, error } = await db.from('nxg_admin_schedules').update({ completed: body.completed, completed_at: body.completed ? now : null, updated_at: now }).eq('admin_user_id', actorId).eq('id', body.id).select(fields).maybeSingle()
      if (error) throw error
      if (!data) return fail(404, '일정을 찾을 수 없습니다.')
      return ok({ schedule: data })
    }
    if (action === 'delete') {
      const { data, error } = await db.from('nxg_admin_schedules').delete().eq('admin_user_id', actorId).eq('id', body.id).select('id').maybeSingle()
      if (error) throw error
      if (!data) return fail(404, '일정을 찾을 수 없습니다.')
      return ok()
    }
    return fail(400, '잘못된 요청입니다.')
  } catch (error) {
    // Do not log schedule contents or return database details to the browser.
    console.error('NXG schedule API failure', action, (error as { code?: string })?.code || 'unknown')
    return fail(500, '일정관리 처리 중 오류가 발생했습니다.')
  }
}
