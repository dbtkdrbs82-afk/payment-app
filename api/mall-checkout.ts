import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const BASE_URL = 'https://app.nxgsoft.co.kr'
const MALL = '온라인 쇼핑몰'
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex')

const validToken = (value: string) =>
  /^[A-Za-z0-9_-]{32,64}$/.test(value)

function getCookie(
  header: string | undefined,
  name: string
): string {
  for (const item of (header || '').split(';')) {
    const [key, ...value] = item.trim().split('=')

    if (key === name) {
      return value.join('=')
    }
  }

  return ''
}

function verifySession(
  token: string,
  secret: string
): { id: number; login_id: string } | null {
  if (!token || !secret) return null

  const parts = token.split('.')
  if (parts.length !== 2) return null

  const [body, signature] = parts

  const expected = createHmac('sha256', secret)
    .update(body)
    .digest('base64url')

  const a = Buffer.from(signature)
  const b = Buffer.from(expected)

  if (
    a.length !== b.length ||
    !timingSafeEqual(a, b)
  ) {
    return null
  }

  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    )

    const id = Number(payload.id)
    const loginId = String(payload.login_id || '')
    const expires = Number(payload.exp)

    if (
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      !loginId ||
      !Number.isFinite(expires) ||
      expires <= Date.now()
    ) {
      return null
    }

    return { id, login_id: loginId }
  } catch {
    return null
  }
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')

  const origin = String(req.headers.origin || '')
  const allowed = [
    BASE_URL,
    'https://localhost',
    'http://localhost',
    'capacitor://localhost'
  ]

  res.setHeader('Vary', 'Origin')

  if (allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  }

  if (req.method === 'OPTIONS') {
    return res.status(allowed.includes(origin) ? 204 : 403).end()
  }


  const fail = (code: number, message: string) =>
    res.status(code).json({ success: false, message })

  if (process.env.NXG_MALL_CHECKOUT_ENABLED !== 'true') {
    return fail(503, '현재 결제 서비스 준비중입니다.')
  }

  if (req.method !== 'POST') {
    return fail(405, 'POST 요청만 가능합니다.')
  }

  const url = process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL || ''
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  const secret = process.env.MERCHANT_SESSION_SECRET ||
    process.env.ADMIN_SESSION_SECRET || ''

  if (!url || !key || !secret) {
    return fail(503, '서버 설정 오류입니다.')
  }

  const db = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  })

  const body = req.body || {}
  const action = String(body.action || '')

  const makeToken = (purpose: string, value: string) =>
    createHmac('sha256', secret)
      .update(purpose + ':' + value)
      .digest('base64url')
      .slice(0, 32)

  async function paymentStatus(order: any) {
    if (!order.payment_token_hash) return 'pending'

    const { data: sms, error } = await db
      .from('sms_payment_requests')
      .select('status,payment_id')
      .eq('token_hash', order.payment_token_hash)
      .maybeSingle()

    if (error) throw error
    if (!sms) return 'pending'

    if (sms.payment_id != null) {
      const { data: payment, error: pe } = await db
        .from('payments')
        .select('status')
        .eq('id', sms.payment_id)
        .eq('merchant_id', order.merchant_id)
        .eq('amount', order.amount)
        .maybeSingle()

      if (pe) throw pe
      if (payment) return payment.status
    }

    return sms.status === 'paid' ? 'review' : sms.status
  }

  async function summary(order: any) {
    return {
      merchantId: order.merchant_id,
      orderId: order.external_order_id,
      items: order.order_items,
      productAmount: order.product_amount,
      shippingFee: order.shipping_fee,
      discountAmount: order.discount_amount,
      amount: order.amount,
      status: await paymentStatus(order),
      createdAt: order.created_at
    }
  }

  try {


    if (action === 'merchant-orders') {

      if (origin && !allowed.includes(origin)) {
        return fail(403, '허용되지 않은 요청입니다.')
      }

      const bearer = String(req.headers.authorization || '')
        .replace(/^Bearer\s+/i, '').trim()

      const session =
        verifySession(bearer, secret) ||
        verifySession(
          getCookie(req.headers.cookie, 'nxg_merchant_session'),
          secret
        )

      if (!session) {
        return fail(401, '다시 로그인해주세요.')
      }

      const { data: merchant, error: me } = await db
        .from('merchants')
        .select('id')
        .eq('id', session.id)
        .eq('merchant_login_id', session.login_id)
        .eq('merchant_type', MALL)
        .maybeSingle()

      if (me) throw me

      if (!merchant) {
        return fail(403, '조회 권한이 없습니다.')
      }

      const offset = Number(body.offset || 0)

      if (!Number.isSafeInteger(offset) || offset < 0) {
        return fail(400, '조회정보 오류')
      }

      const { data: orders, error } = await db
        .from('nxg_mall_orders')
        .select('*')
        .eq('merchant_id', session.id)
        .not('payment_token_hash', 'is', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + 19)

      if (error) throw error

      const rows = await Promise.all(
        (orders || []).map(async order => {
          const info = await summary(order)

          return {
            ...info,
            deliveryInfo: [
              'paid', 'canceled', 'cancelled'
            ].includes(info.status)
              ? order.delivery_info : null
          }
        })
      )

      return res.json({
        success: true,
        orders: rows,
        hasMore: rows.length === 20
      })
    }

    if (action === 'create' || action === 'status') {

      const merchantId = Number(body.merchantId)
      const externalId = String(body.orderId || '').trim()
      const apiKey = String(req.headers.authorization || '')
        .replace(/^Bearer\s+/i, '').trim()

      if (!Number.isSafeInteger(merchantId) ||
          merchantId <= 0 || !externalId || !apiKey) {
        return fail(400, '주문정보를 확인해주세요.')
      }

      const { data: integration } = await db
        .from('nxg_mall_integrations')
        .select('merchant_id')
        .eq('merchant_id', merchantId)
        .eq('api_key_hash', hash(apiKey))
        .eq('active', true)
        .maybeSingle()

      if (!integration) {
        return fail(403, '연동 권한이 없습니다.')
      }

      const { data: merchant } = await db
        .from('merchants')
        .select('id,merchant_name,status,merchant_type')
        .eq('id', merchantId)
        .eq('merchant_type', MALL)
        .maybeSingle()

      if (!merchant) {
        return fail(403, '가맹점을 확인해주세요.')
      }

      if (action === 'status') {
        const { data: order } = await db
          .from('nxg_mall_orders')
          .select('*')
          .eq('merchant_id', merchantId)
          .eq('external_order_id', externalId)
          .maybeSingle()

        if (!order) return fail(404, '주문내역이 없습니다.')

        const info = await summary(order)

        return res.json({
          success: true,
          order: info,
          deliveryInfo: info.status === 'paid'
            ? order.delivery_info : null
        })
      }

      if (merchant.status !== '운영') {
        return fail(403, '운영 가맹점이 아닙니다.')
      }

      const items = Array.isArray(body.items)
        ? body.items.map((item: any) => ({
            productId: String(item.productId || ''),
            name: String(item.name || '').trim(),
            quantity: Number(item.quantity),
            price: Number(item.price)
          }))
        : []

      if (!items.length || items.some((item: any) =>
        !item.name ||
        !Number.isSafeInteger(item.quantity) ||
        item.quantity <= 0 ||
        !Number.isSafeInteger(item.price) ||
        item.price < 0
      )) {
        return fail(400, '상품정보를 확인해주세요.')
      }

      const productAmount = items.reduce(
        (sum: number, item: any) =>
          sum + item.quantity * item.price, 0
      )

      const shippingFee = Number(body.shippingFee ?? 0)
      const discountAmount = Number(body.discountAmount ?? 0)

      const amount =
        productAmount + shippingFee - discountAmount

      if (
        !Number.isSafeInteger(productAmount) ||
        !Number.isSafeInteger(shippingFee) ||
        !Number.isSafeInteger(discountAmount) ||
        shippingFee < 0 || discountAmount < 0 ||
        !Number.isSafeInteger(amount) ||
        amount < 100 || amount !== Number(body.amount)
      ) {
        return fail(400, '결제금액이 일치하지 않습니다.')
      }

      const token = makeToken(
        'mall-order',
        JSON.stringify([merchantId, externalId])
      )

      const tokenHash = hash(token)

      const { error } = await db
        .from('nxg_mall_orders')
        .upsert({
          merchant_id: merchantId,
          external_order_id: externalId,
          order_items: items,
          product_amount: productAmount,
          shipping_fee: shippingFee,
          discount_amount: discountAmount,
          amount,
          checkout_token_hash: tokenHash
        }, {
          onConflict: 'merchant_id,external_order_id',
          ignoreDuplicates: true
        })

      if (error) throw error

      const { data: saved } = await db
        .from('nxg_mall_orders')
        .select('*')
        .eq('merchant_id', merchantId)
        .eq('external_order_id', externalId)
        .maybeSingle()

      const normalizeItems = (rows: any[]) =>
        JSON.stringify(rows.map(row => [
          row.productId, row.name, row.quantity, row.price
        ]))

      if (!saved ||
          saved.checkout_token_hash !== tokenHash ||
          Number(saved.amount) !== amount ||
          Number(saved.shipping_fee) !== shippingFee ||
          Number(saved.discount_amount) !== discountAmount ||
          normalizeItems(saved.order_items) !== normalizeItems(items)
      ) {
        return fail(409, '기존 주문정보와 일치하지 않습니다.')
      }

      return res.json({
        success: true,
        checkoutUrl: BASE_URL + '/mall-checkout#t=' + token
      })
    }

    if (req.headers.origin !== BASE_URL) {
      return fail(403, '허용되지 않은 요청입니다.')
    }

    if (action === 'history') {

      const guestToken = String(body.guestToken || '')

      if (!validToken(guestToken)) {
        return fail(400, '조회정보를 확인해주세요.')
      }

      const { data: orders, error } = await db
        .from('nxg_mall_orders')
        .select('*')
        .eq('guest_token_hash', hash(guestToken))
        .order('created_at', { ascending: false })
        .limit(100)

      if (error) throw error

      return res.json({
        success: true,
        orders: await Promise.all((orders || []).map(summary))
      })
    }

    const token = String(body.token || '')

    if (!validToken(token)) {
      return fail(400, '결제주소를 확인해주세요.')
    }

    const { data: order } = await db
      .from('nxg_mall_orders')
      .select('*')
      .eq('checkout_token_hash', hash(token))
      .maybeSingle()

    if (!order) return fail(404, '주문내역이 없습니다.')

    const { data: merchant } = await db
      .from('merchants')
      .select('merchant_name,status,merchant_type')
      .eq('id', order.merchant_id)
      .maybeSingle()

    if (action === 'read') {
      return res.json({
        success: true,
        merchantName: merchant?.merchant_name || '',
        order: await summary(order),
        deliverySaved: !!order.consent_at
      })
    }

    if (action !== 'pay') {
      return fail(400, '요청을 확인해주세요.')
    }

    if (merchant?.status !== '운영' ||
        merchant?.merchant_type !== MALL) {
      return fail(403, '결제 가능한 가맹점이 아닙니다.')
    }

    const paymentToken = makeToken('mall-payment', token)
    const paymentHash = hash(paymentToken)

    if (!order.payment_token_hash) {

      const guestToken = String(body.guestToken || '')
      const input = body.delivery || {}
      const delivery = {
        buyerName: String(input.buyerName || '').trim(),
        buyerPhone: String(input.buyerPhone || '').trim(),
        receiverName: String(input.receiverName || '').trim(),
        receiverPhone: String(input.receiverPhone || '').trim(),
        postcode: String(input.postcode || '').trim(),
        address: String(input.address || '').trim(),
        detailAddress: String(input.detailAddress || '').trim(),
        request: String(input.request || '').trim()
      }

      if (!validToken(guestToken) ||
          body.consent !== true ||
          !delivery.buyerName ||
          !delivery.buyerPhone ||
          !delivery.receiverName ||
          !delivery.receiverPhone ||
          !delivery.postcode ||
          !delivery.address) {
        return fail(400, '배송정보와 동의 여부를 확인해주세요.')
      }

      const { error, data: updated } = await db
        .from('nxg_mall_orders')
        .update({
          delivery_info: delivery,
          consent_at: new Date().toISOString(),
          guest_token_hash: hash(guestToken),
          payment_token_hash: paymentHash
        })
        .eq('id', order.id)
        .is('payment_token_hash', null)
        .select('id')
        .maybeSingle()

      if (error) throw error

      if (!updated) {
        return fail(409, '결제정보를 다시 불러와주세요.')
      }

    } else if (order.payment_token_hash !== paymentHash) {
      return fail(409, '결제정보를 확인해주세요.')
    }

    const items = order.order_items || []

    const productName = (
      String(items[0]?.name || '쇼핑몰 주문') +
      (items.length > 1
        ? ' 외 ' + (items.length - 1) + '건' : '')
    ).slice(0, 100)

    const { error: paymentError } = await db
      .from('sms_payment_requests')
      .upsert({
        token_hash: paymentHash,
        merchant_id: order.merchant_id,
        product_name: productName,
        amount: order.amount,
        status: 'pending',
        expires_at: '2099-12-31T14:59:59.000Z'
      }, {
        onConflict: 'token_hash',
        ignoreDuplicates: true
      })

    if (paymentError) throw paymentError

    return res.json({
      success: true,
      paymentLink: '/pay?t=' + paymentToken
    })

  } catch {
    return fail(500, '쇼핑몰 주문 처리에 실패했습니다.')
  }
}
