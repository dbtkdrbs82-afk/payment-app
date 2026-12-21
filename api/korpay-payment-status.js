// 결제완료 화면 진입 전 코페이 승인 저장 여부를 서버에서 확인합니다.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const receiptMode = req.method === 'POST' && req.body?.receipt === true
  if (req.method !== 'GET' && !receiptMode) {
    return res.status(405).json({ verified: false })
  }
  const input = receiptMode ? req.body : req.query

  const orderId = String(input.orderId || '')
  const paymentKey = String(input.paymentKey || '')
  const merchantId = Number(input.merchantId || 0)
  if (!/^[a-zA-Z0-9_-]{6,100}$/.test(orderId) || !paymentKey || paymentKey.length > 200 || !Number.isSafeInteger(merchantId) || merchantId <= 0) {
    return res.status(400).json({ verified: false })
  }

  const receiptAmount = Number(input.amount || 0)
  const receiptPg = String(input.pgCompany || '')

  if (receiptMode && (
    /^SMS/i.test(orderId) ||
    paymentKey.startsWith('kiosk-') ||
    !Number.isSafeInteger(receiptAmount) ||
    receiptAmount <= 0 ||
    !['코페이', '토스페이먼츠'].includes(receiptPg)
  )) {
    return res.status(400).json({ verified: false })
  }

  const base = String(process.env.SUPABASE_URL || '').replace(/\/$/, '')
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!base || !key) return res.status(503).json({ verified: false })

  try {
    const params = new URLSearchParams({
      select: receiptMode ? 'id,amount,status,pg_company,merchant_id,approval_number,card_number,card_company,installment_months,approved_at,created_at,canceled_at' : 'id,amount,status,pg_company,merchant_id',
      order_id: `eq.${orderId}`,
      payment_key: `eq.${paymentKey}`,
      merchant_id: `eq.${merchantId}`,
      limit: '2'
    })
    const response = await fetch(`${base}/rest/v1/payments?${params}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: 'no-store'
    })
    if (!response.ok) return res.status(502).json({ verified: false })

    const rows = await response.json()
    const payment = rows.length === 1 ? rows[0] : null

    if (receiptMode) {

      if (!payment ||
          !['paid', 'cancel'].includes(payment.status) ||
          payment.pg_company !== receiptPg ||
          Number(payment.amount) !== receiptAmount) {
        return res.status(404).json({ verified: false })
      }

      const merchantParams = new URLSearchParams({
        select: 'merchant_name,owner_name,business_number,phone,address,address_detail',
        id: 'eq.' + merchantId,
        limit: '2'
      })

      const merchantResponse = await fetch(
        base + '/rest/v1/merchants?' + merchantParams,
        {
          headers: { apikey: key, Authorization: 'Bearer ' + key },
          cache: 'no-store'
        }
      )

      if (!merchantResponse.ok) {
        return res.status(502).json({ verified: false })
      }

      const merchants = await merchantResponse.json()

      if (merchants.length !== 1) {
        return res.status(404).json({ verified: false })
      }

      const raw = String(payment.card_number || '').trim()
      const compact = raw.replace(/[\s-]/g, '')
      const digits = raw.replace(/\D/g, '')

      const masked =
        /^\d{0,8}\*{2,}\d{0,4}$/.test(compact) && digits.length
          ? raw
          : /^\d{13,19}$/.test(compact)
            ? '****' + digits.slice(-4)
            : '-'

      return res.status(200).json({
        verified: true,
        receipt: {
          ...payment,
          card_number: masked,
          merchant: merchants[0]
        }
      })
    }
    if (!payment || payment.status !== 'paid' || payment.pg_company !== '코페이') {
      return res.status(404).json({ verified: false })
    }
    return res.status(200).json({ verified: true, id: payment.id, amount: Number(payment.amount), merchantId: Number(payment.merchant_id) })
  } catch (error) {
    console.error('[Korpay] 결제조회 오류', error?.message)
    return res.status(502).json({ verified: false })
  }
}
