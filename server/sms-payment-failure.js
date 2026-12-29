
const messages = {
  merchant_limit: '승인초과. 가맹점에 문의해 주세요.',
  card_limit: '카드 이용한도를 초과했습니다.',
  card_info: '카드정보를 확인해 주세요.',
  card_declined: '카드사에서 승인을 거절했습니다.',
  limit_unknown: '결제한도를 초과했습니다. 가맹점에 문의해 주세요.'
};

export function smsFailureMessage(reason) {
  return Object.hasOwn(messages, reason)
    ? messages[reason] : '';
}

export function classifySmsFailure(result, httpStatus) {
  if (!result || ![200, 400, 402, 422].includes(httpStatus)) {
    return null;
  }

  const code = String(
    result.resultCode ?? result.res_code ?? result.resCode ?? ''
  ).trim();

  if (
    !/^[a-zA-Z0-9_-]{1,32}$/.test(code) ||
    ['0000', '3001'].includes(code)
  ) return null;

  if (
    result.tid || result.TID ||
    result.approvalNumber || result.approval_number ||
    result.approval_no || result.authNo ||
    result.auth_no || result.approvedAt ||
    result.card?.approvalNumber ||
    result.success === true
  ) return null;

  const msg = String(
    result.resultMsg || result.resultMessage ||
    result.res_msg || result.resMsg ||
    result.message || ''
  ).replace(/\s/g, '').replace(/[.!。]+$/, '');

  let reason = '';

  if (
    /^(가맹점|상점|MID)(의)?(1회|건당|월|월간|일일|일)?(결제|승인|거래|이용)?한도초과$/i.test(msg)
  ) {
    reason = 'merchant_limit';
  } else if (
    /^(고객카드|고객|카드사|카드|신용카드)(의)?(이용|사용|결제|승인)?한도초과$/.test(msg)
  ) {
    reason = 'card_limit';
  } else if (
    ['카드번호오류','유효기간오류','카드정보오류',
     '카드번호불일치','유효기간불일치'].includes(msg)
  ) {
    reason = 'card_info';
  } else if (
    ['카드사승인거절','카드사결제거절',
     '카드승인거절','승인거절'].includes(msg)
  ) {
    reason = 'card_declined';
  } else if (
    ['한도초과','결제한도초과','승인한도초과'].includes(msg)
  ) {
    reason = 'limit_unknown';
  }

  return reason
    ? { reason, message: messages[reason] }
    : null;
}

export async function releaseSmsFailure({
  base, headers, orderId, merchantId, amount,
  method, reason
}) {
  if (
    !smsFailureMessage(reason) ||
    !/^SMSKORPAY[0-9a-f]{24}$/.test(orderId) ||
    !['manual','mobile'].includes(method)
  ) return false;

  try {
    const paymentQuery = new URLSearchParams({
      select: 'id',
      order_id: 'eq.' + orderId,
      merchant_id: 'eq.' + merchantId,
      limit: '1'
    });

    const check = await fetch(
      base + '/payments?' + paymentQuery,
      { headers, cache: 'no-store' }
    );

    if (!check.ok) return false;

    const payments = await check.json();

    if (!Array.isArray(payments) || payments.length) {
      return false;
    }

    const query = new URLSearchParams({
      pg_order_id: 'eq.' + orderId,
      merchant_id: 'eq.' + merchantId,
      amount: 'eq.' + amount,
      payment_method: 'eq.' + method,
      status: 'eq.processing',
      select: 'id'
    });

    const response = await fetch(
      base + '/sms_payment_requests?' + query,
      {
        method: 'PATCH',
        headers: {
          ...headers,
          Prefer: 'return=representation'
        },
        body: JSON.stringify({
          status: 'pending',
          pg_order_id: null,
          payment_method: null,
          payment_started_at: null,
          last_failure_reason: reason
        })
      }
    );

    if (!response.ok) return false;

    const rows = await response.json();

    return Array.isArray(rows) && rows.length === 1;

  } catch {
    return false;
  }
}
