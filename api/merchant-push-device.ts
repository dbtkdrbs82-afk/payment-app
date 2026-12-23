import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import { createHmac, timingSafeEqual, sign } from 'node:crypto'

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


    /* NXG_PUSH_TEST_V1 */
    if (action === 'test') {
      const testId = String(req.body?.testId || '');

      if (!/^[0-9a-f-]{36}$/.test(testId)) {
        return res.status(400).json({ success: false });
      }

      const now = new Date();
      const cutoff = new Date(
        now.getTime() - 60000
      ).toISOString();

      const claim = await db
        .from('merchant_push_devices')
        .update({
          last_push_test_at: now.toISOString()
        })
        .eq('installation_id', installationId)
        .eq('merchant_id', merchantId)
        .eq('enabled', true)
        .gt('expires_at', now.toISOString())
        .or(
          'last_push_test_at.is.null,last_push_test_at.lt.' +
          cutoff
        )
        .select('fcm_token')
        .maybeSingle();

      if (claim.error) {
        return res.status(500).json({ success: false });
      }

      if (!claim.data) {
        return res.status(409).json({ success: false });
      }

      const accessToken = await getFirebaseAccessToken();

      const current = await db
        .from('merchant_push_devices')
        .select('installation_id')
        .eq('installation_id', installationId)
        .eq('merchant_id', merchantId)
        .eq('fcm_token', claim.data.fcm_token)
        .eq('enabled', true)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();

      if (current.error || !current.data) {
        return res.status(409).json({ success: false });
      }

      const result = await fetch(
        'https://fcm.googleapis.com/v1/projects/nxg-pick/messages:send',
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + accessToken,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            message: {
              token: claim.data.fcm_token,
              notification: {
                title: 'NXG PICK',
                body: '\uc54c\ub9bc \uc218\uc2e0 \ud14c\uc2a4\ud2b8\uc785\ub2c8\ub2e4.'
              },
              data: {
                type: 'push_test',
                merchantId: String(merchantId),
                testId
              },
              android: {
                priority: 'HIGH',
                ttl: '60s',
                notification: {
                  channel_id: 'nxg_orders_high',
                  sound: 'default',
                  visibility: 'PRIVATE'
                }
              }
            }
          }),
          signal: AbortSignal.timeout(8000)
        }
      );

      return res.status(result.ok ? 200 : 502)
        .json({ success: result.ok });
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