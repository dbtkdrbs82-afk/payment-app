import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createHash, randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const MALL_TYPE = '\uc628\ub77c\uc778 \uc1fc\ud551\ubab0'
const ACTIVE_STATUS = '\uc6b4\uc601'
const KORPAY = '\ucf54\ud398\uc774'
const BASE_URL = 'https://app.nxgsoft.co.kr'

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')

  if (
    process.env.NXG_MALL_CHECKOUT_ENABLED !== 'true' ||
    process.env.NXG_SMS_MANUAL_ENABLED === 'true'
  ) {
    return res.status(503).json({
      success: false,
      message: 'MALL_CHECKOUT_DISABLED'
    })
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ success: false })
  }

  if (
    req.method === 'POST' &&
    req.headers.origin !== BASE_URL
  ) {
    return res.status(403).json({ success: false })
  }

  const merchantId = Number(
    req.method === 'GET'
      ? req.query.merchantId
      : req.body?.merchantId
  )

  if (!Number.isSafeInteger(merchantId) || merchantId <= 0) {
    return res.status(400).json({ success: false })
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
    const db = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    })

    const { data: merchant, error: merchantError } =
      await db.from('merchants')
        .select('id,merchant_name')
        .eq('id', merchantId)
        .eq('merchant_type', MALL_TYPE)
        .eq('status', ACTIVE_STATUS)
        .eq('online_pg_company_1', KORPAY)
        .maybeSingle()

    if (merchantError || !merchant) {
      return res.status(403).json({ success: false })
    }

    if (req.method === 'GET') {
      const { data: products, error } =
        await db.from('nxg_mall_products')
          .select('id,product_name,price')
          .eq('merchant_id', merchantId)
          .eq('active', true)
          .order('created_at')
          .limit(100)

      if (error) {
        return res.status(500).json({ success: false })
      }

      return res.status(200).json({
        success: true,
        merchantName: merchant.merchant_name,
        products: products || []
      })
    }

    const productId = String(req.body?.productId || '')

    if (!/^[0-9a-f-]{36}$/i.test(productId)) {
      return res.status(400).json({ success: false })
    }

    const { data: product, error: productError } =
      await db.from('nxg_mall_products')
        .select('product_name,price')
        .eq('id', productId)
        .eq('merchant_id', merchantId)
        .eq('active', true)
        .maybeSingle()

    if (productError || !product) {
      return res.status(404).json({ success: false })
    }

    const amount = Number(product.price)
    const productName = String(product.product_name || '').trim()

    if (
      !Number.isSafeInteger(amount) ||
      amount < 100 ||
      !productName ||
      productName.length > 100
    ) {
      return res.status(400).json({ success: false })
    }

    const token = randomBytes(24).toString('base64url')

    const tokenHash = createHash('sha256')
      .update(token)
      .digest('hex')

    const { error } =
      await db.from('sms_payment_requests').insert({
        token_hash: tokenHash,
        merchant_id: merchantId,
        product_name: productName,
        amount,
        status: 'pending',
        expires_at: new Date(
          Date.now() + 30 * 60 * 1000
        ).toISOString()
      })

    if (error) {
      return res.status(500).json({ success: false })
    }

    return res.status(200).json({
      success: true,
      paymentLink: '/pay?t=' + token
    })

  } catch {
    return res.status(500).json({ success: false })
  }
}
