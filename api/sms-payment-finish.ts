import type {
  VercelRequest,
  VercelResponse
} from '@vercel/node'

import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      message: 'POST 요청만 가능합니다.'
    })
  }

  const origin = String(req.headers.origin || '')

  if (
    origin &&
    origin !== 'https://app.nxgsoft.co.kr'
  ) {
    return res.status(403).json({
      success: false,
      message: '허용되지 않은 요청입니다.'
    })
  }

  const token = String(req.body?.token || '')
  const requestedOrderId = String(req.body?.orderId || '')
  const hasOrderId = /^(SMSTOSS|SMSKORPAY)[0-9a-f]{24}$/.test(requestedOrderId)

  if (!hasOrderId && !/^[a-zA-Z0-9_-]{32}$/.test(token)) {
    return res.status(400).json({
      success: false,
      message: '결제요청 번호가 올바르지 않습니다.'
    })
  }

  const url =
    process.env.SUPABASE_URL?.trim() ||
    process.env.VITE_SUPABASE_URL?.trim() ||
    ''

  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    ''

  if (!url || !key) {
    return res.status(500).json({
      success: false,
      message: '서버 설정 오류입니다.'
    })
  }

  try {
    const supabase = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    })

    const tokenHash = createHash('sha256')
      .update(token)
      .digest('hex')

    let lookupHash = tokenHash

    if (hasOrderId) {
      const { data: attempt, error: attemptError } =
        await supabase
          .from('nxg_sms_payment_attempts')
          .select('token_hash,merchant_id,amount')
          .eq('order_id', requestedOrderId)
          .maybeSingle()

      if (attemptError || !attempt) {
        return res.status(404).json({ success: false })
      }

      if (/^[a-zA-Z0-9_-]{32}$/.test(token) &&
          attempt.token_hash !== tokenHash) {
        return res.status(403).json({ success: false })
      }

      lookupHash = attempt.token_hash

      const pgCompany = requestedOrderId.startsWith('SMSKORPAY')
        ? '코페이' : '토스페이먼츠'

      const { data: payment, error: paymentError } =
        await supabase
          .from('payments')
          .select('id')
          .eq('order_id', requestedOrderId)
          .eq('merchant_id', attempt.merchant_id)
          .eq('amount', attempt.amount)
          .eq('pg_company', pgCompany)
          .eq('status', 'paid')
          .maybeSingle()

      if (paymentError || !payment) {
        return res.status(409).json({ success: false })
      }
    }

    const { data: state, error: retryError } =
      await supabase.rpc('nxg_sms_retry_access', {
        p_token_hash: lookupHash
      })

    if (retryError ||
        state?.status !== 'paid' ||
        state.payment_id == null) {
      return res.status(409).json({
        success: false,
        message: '결제 승인내역을 확인해 주세요.'
      })
    }

    return res.status(200).json({
      success: true,
      status: 'paid'
    })

  } catch (error) {
    console.error('SMS 결제 완료 확인 오류:', error)

    return res.status(500).json({
      success: false,
      message: '결제 완료 확인 중 오류가 발생했습니다.'
    })
  }
}