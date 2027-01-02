import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { sign, timingSafeEqual } from 'node:crypto'

function equal(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)

  return x.length === y.length &&
    timingSafeEqual(x, y)
}

async function getFirebaseAccessToken() {
  const config = JSON.parse(
    process.env.NXG_FCM_SERVICE_ACCOUNT_JSON || '{}'
  )

  if (
    config.project_id !== 'nxg-pick' ||
    config.client_email !==
      'nxg-push@nxg-pick.iam.gserviceaccount.com' ||
    !config.private_key
  ) {
    throw new Error('Invalid Firebase configuration')
  }

  const now = Math.floor(Date.now() / 1000)

  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value))
      .toString('base64url')

  const unsigned =
    encode({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    encode({
      iss: config.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600
    })

  const signature = sign(
    'RSA-SHA256',
    Buffer.from(unsigned),
    config.private_key
  ).toString('base64url')

  const response = await fetch(
    'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        grant_type:
          'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: unsigned + '.' + signature
      }),
      signal: AbortSignal.timeout(8000)
    }
  )

  const result = await response.json()

  if (!response.ok || !result.access_token) {
    throw new Error('Firebase authentication failed')
  }

  return String(result.access_token)
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false })
  }

  const secret =
    process.env.NXG_PUSH_WEBHOOK_SECRET || ''

  const supplied =
    String(req.headers['x-nxg-push-secret'] || '')

  if (!secret || !equal(secret, supplied)) {
    return res.status(401).json({ success: false })
  }

  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.VITE_SUPABASE_URL?.trim() || ''

  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || ''

  if (!url || !key) {
    return res.status(503).json({ success: false })
  }

  try {
    const orderId = Number(req.body?.orderId)

    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ success: false })
    }

    const db = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    })

    const orderResult = await db
      .from('orders')
      .select('id,merchant_id,payment_status,payment_key,pg_order_id,created_at,total_amount,payment_id,nxg_event_allocation_id')
      .eq('id', orderId)
      .maybeSingle()

    if (orderResult.error) {
      throw new Error('Order lookup failed')
    }

    const order = orderResult.data
    const age = order
      ? Date.now() - Date.parse(order.created_at)
      : Infinity

    if (
      !order ||
      order.payment_status !== '결제완료' ||
      !Number.isFinite(age) ||
      age < -60000 ||
      age > 15 * 60 * 1000
    ) {
      return res.status(200).json({
        success: true,
        skipped: true
      })
    }

    let merchantQuery = db.from('merchants').select('id').eq('id', order.merchant_id).eq('status', '운영')
    // Event merchants can have different merchant types; only the exact linked
    // allocation payment qualifies for the existing merchant notification.
    if (!order.nxg_event_allocation_id) {
      merchantQuery = merchantQuery.in('merchant_type', ['일반매장','수기결제','테이블오더'])
    }
    const merchant = await merchantQuery.maybeSingle()

    if (merchant.error) {
      throw new Error('Merchant lookup failed')
    }

    if (!merchant.data) {
      return res.status(200).json({
        success: true,
        skipped: true
      })
    }

    let paid = false
    if (order.nxg_event_allocation_id) {
      const linked = await db.from('payments').select('id')
        .eq('id', Number(order.payment_id)).eq('merchant_id', order.merchant_id)
        .eq('nxg_event_allocation_id', order.nxg_event_allocation_id).eq('order_id', String(order.pg_order_id))
        .eq('amount', Number(order.total_amount)).eq('status','paid').limit(2)
      if(linked.error) throw new Error('Event allocation payment lookup failed')
      paid = linked.data?.length === 1
    }

    if (!order.nxg_event_allocation_id) for (const [column, value] of [
      ['payment_key', order.payment_key],
      ['order_id', order.pg_order_id]
    ]) {
      if (!value) continue

      const result = await db
        .from('payments')
        .select('id')
        .eq('merchant_id', order.merchant_id)
        .eq('status', 'paid')
        .eq(column as 'payment_key' | 'order_id', String(value))
        .limit(1)

      if (result.error) {
        throw new Error('Payment lookup failed')
      }

      if (result.data?.length) {
        paid = true
        break
      }
    }

    if (!paid) {
      return res.status(200).json({
        success: true,
        skipped: true
      })
    }

    const amount = Number(order.total_amount);

    const notificationBody =
      Number.isSafeInteger(amount) && amount > 0
        ? amount.toLocaleString('ko-KR') + '원 결제완료'
        : '새 주문이 접수되었습니다.';

    const devices = await db
      .from('merchant_push_devices')
      .select('installation_id,fcm_token')
      .eq('merchant_id', order.merchant_id)
      .eq('enabled', true)
      .gt('expires_at', new Date().toISOString())

    if (devices.error) {
      throw new Error('Device lookup failed')
    }

    if (!devices.data?.length) {
      return res.status(200).json({
        success: true,
        sent: 0
      })
    }

    const accessToken = await getFirebaseAccessToken()

    let sent = 0
    let failed = 0

    for (const device of devices.data) {
      const claim = await db
        .from('merchant_push_deliveries')
        .insert({
          order_id: orderId,
          installation_id: device.installation_id,
          merchant_id: order.merchant_id,
          status: 'pending',
          attempts: 1
        })

      if (claim.error?.code === '23505') continue

      if (claim.error) {
        failed++
        continue
      }

      let accepted = false

      try {
        const current = await db
          .from('merchant_push_devices')
          .select('installation_id')
          .eq('installation_id', device.installation_id)
          .eq('merchant_id', order.merchant_id)
          .eq('fcm_token', device.fcm_token)
          .eq('enabled', true)
          .gt('expires_at', new Date().toISOString())
          .maybeSingle()

        if (current.error || !current.data) {
          throw new Error('Device unavailable')
        }

        const response = await fetch(
          'https://fcm.googleapis.com/v1/projects/nxg-pick/messages:send',
          {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + accessToken,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              message: {
                token: device.fcm_token,
                notification: {
                  title: 'NXG PICK',
                  body: notificationBody
                },
                data: {
                  type: 'new_order',
                  orderId: String(orderId),
                  merchantId: String(order.merchant_id)
                },
                android: {
                  priority: 'HIGH',
                  ttl: '300s',
                  notification: {
                    channel_id: 'nxg_orders_high',
                    sound: 'default',
                    default_vibrate_timings: true,
                    tag: 'nxg-order-' + orderId,
                    visibility: 'PRIVATE'
                  }
                }
              }
            }),
            signal: AbortSignal.timeout(8000)
          }
        )

        accepted = response.ok

      } catch {
        accepted = false
      }

      if (accepted) sent++
      else failed++

      const updated = await db
        .from('merchant_push_deliveries')
        .update({
          status: accepted ? 'sent' : 'failed',
          updated_at: new Date().toISOString(),
          sent_at: accepted
            ? new Date().toISOString()
            : null
        })
        .eq('order_id', orderId)
        .eq('installation_id', device.installation_id)

      if (updated.error) {
        console.warn('NXG push delivery log update failed')
      }
    }

    return res.status(200).json({
      success: failed === 0,
      sent,
      failed
    })

  } catch {
    return res.status(500).json({ success: false })
  }
}