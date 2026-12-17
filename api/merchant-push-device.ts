import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { createHmac, timingSafeEqual } from 'node:crypto'

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false })
  }

  const secret =
    process.env.MERCHANT_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() || ''

  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.VITE_SUPABASE_URL?.trim() || ''

  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || ''

  if (!secret || !url || !key) {
    return res.status(503).json({ success: false })
  }

  try {
    const token = String(req.headers.authorization || '')
      .replace(/^Bearer\s+/i, '')

    const parts = token.split('.')

    if (parts.length !== 2 || token.length > 4096) {
      return res.status(401).json({ success: false })
    }

    const [body, signature] = parts

    const expected = createHmac('sha256', secret)
      .update(body)
      .digest('base64url')

    const actualBuffer = Buffer.from(signature)
    const expectedBuffer = Buffer.from(expected)

    if (
      actualBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(actualBuffer, expectedBuffer)
    ) {
      return res.status(401).json({ success: false })
    }

    const session = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    )

    const merchantId = Number(session.id)
    const expiresAt = Number(session.exp)

    if (
      !Number.isSafeInteger(merchantId) ||
      merchantId <= 0 ||
      !session.login_id ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= Date.now()
    ) {
      return res.status(401).json({ success: false })
    }

    const db = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    })

    const merchant = await db
      .from('merchants')
      .select('id')
      .eq('id', merchantId)
      .eq('merchant_login_id', String(session.login_id))
      .eq('status', '운영')
      .maybeSingle()

    if (merchant.error || !merchant.data) {
      return res.status(403).json({ success: false })
    }

    const action = String(req.body?.action || '')
    const installationId =
      String(req.body?.installationId || '').trim()

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(installationId)) {
      return res.status(400).json({ success: false })
    }

    if (action === 'unregister') {
      const result = await db
        .from('merchant_push_devices')
        .delete()
        .eq('installation_id', installationId)
        .eq('merchant_id', merchantId)

      return res.status(result.error ? 500 : 200)
        .json({ success: !result.error })
    }

    if (action !== 'register') {
      return res.status(400).json({ success: false })
    }

    const fcmToken =
      String(req.body?.fcmToken || '').trim()

    if (fcmToken.length < 20 || fcmToken.length > 4096) {
      return res.status(400).json({ success: false })
    }

    const result = await db
      .from('merchant_push_devices')
      .upsert({
        installation_id: installationId,
        merchant_id: merchantId,
        fcm_token: fcmToken,
        enabled: true,
        updated_at: new Date().toISOString(),
        expires_at: new Date(expiresAt).toISOString()
      }, {
        onConflict: 'installation_id'
      })

    if (result.error) {
      return res.status(500).json({ success: false })
    }

    return res.status(200).json({ success: true })

  } catch {
    return res.status(400).json({ success: false })
  }
}