import popbill from 'popbill'

let service

export function getPopbillCashbill() {
    const LinkID = process.env.POPBILL_LINK_ID?.trim()
    const SecretKey = process.env.POPBILL_SECRET_KEY?.trim()
    const corpNum = process.env.POPBILL_CORP_NUM?.trim()
    const mode = process.env.POPBILL_IS_TEST?.trim()

    if (!LinkID || !SecretKey || !/^\d{10}$/.test(corpNum || '')) {
        throw new Error('팝빌 환경변수를 확인해주세요.')
    }

    if (mode !== 'true' && mode !== 'false') {
        throw new Error('팝빌 테스트 환경 설정을 확인해주세요.')
    }

    if (!service) {
        popbill.config({
            LinkID,
            SecretKey,
            IsTest: mode === 'true',
            IPRestrictOnOff: true,
            UseStaticIP: false,
            UseLocalTimeYN: true,
            defaultErrorHandler(error) {
                console.error('[POPBILL]', error.code)
            }
        })

        service = popbill.CashbillService()
    }

    return {
        service,
        corpNum,
        isTest: mode === 'true'
    }
}

/* NXG_POPBILL_ISSUE_CANCEL */

import { createHash } from 'node:crypto'

function documentKey(prefix, value) {
    return prefix + createHash('sha256')
        .update(String(value))
        .digest('hex')
        .slice(0, 21)
}

function callPopbill(service, method, args) {
    return new Promise((resolve, reject) => {
        service[method](
            ...args,
            resolve,
            reject
        )
    })
}

function normalizeReceipt(result, receiptKey, isTest) {
    const approvalNumber = String(result?.confirmNum || '')
    const tradeDate = String(result?.tradeDate || '')

    if (
        Number(result?.code) !== 1 ||
        !/^[A-Za-z0-9]{9}$/.test(approvalNumber) ||
        !/^\d{8}$/.test(tradeDate)
    ) {
        throw new Error('팝빌 발행 결과 확인이 필요합니다.')
    }

    return {
        receiptKey,
        approvalNumber,
        issueNumber: approvalNumber,
        tradeDate,
        issueStatus: 'DONE',
        pgCompany: '팝빌',
        isTest
    }
}

export async function issuePopbillCashReceipt(
    input,
    context = getPopbillCashbill()
) {
    const { service, corpNum, isTest } = context

    const amount = Number(input.amount)
    const taxFreeAmount = Number(input.taxFreeAmount || 0)
    const orderId = String(input.orderId || '').trim()
    const orderName = String(input.orderName || '').trim()
    const type = String(input.type || '')
    const identity = String(input.customerIdentityNumber || '')
        .replace(/\D/g, '')

    if (
        !Number.isSafeInteger(amount) ||
        amount <= 0 ||
        amount > 999999999 ||
        !/^[A-Za-z0-9_-]{6,64}$/.test(orderId) ||
        !orderName ||
        !['소득공제', '지출증빙'].includes(type)
    ) {
        throw new Error('현금영수증 발급정보를 확인해주세요.')
    }

    if (
        type === '지출증빙'
            ? !/^\d{10}$/.test(identity)
            : !/^(?:\d{10,11}|\d{13,19})$/.test(identity)
    ) {
        throw new Error('현금영수증 식별번호를 확인해주세요.')
    }

    if (taxFreeAmount !== 0 && taxFreeAmount !== amount) {
        throw new Error('과세 및 면세 혼합금액은 지원하지 않습니다.')
    }

    const exempt = taxFreeAmount === amount

    const supply = exempt
        ? amount
        : Math.floor(amount * 10 / 11)

    if (supply <= 0) {
        throw new Error('발급금액을 확인해주세요.')
    }

    const mgtKey = documentKey(
        isTest ? 'PBT' : 'PBL',
        orderId
    )

    const cashbill = {
        mgtKey,
        tradeType: '승인거래',
        tradeUsage: type === '지출증빙'
            ? '지출증빙용'
            : '소득공제용',
        taxationType: exempt ? '비과세' : '과세',
        totalAmount: String(amount),
        supplyCost: String(supply),
        tax: String(amount - supply),
        serviceFee: '0',
        franchiseCorpNum: corpNum,
        identityNum: identity,
        itemName: orderName.slice(0, 70),
        orderNumber: orderId,
        smssendYN: false
    }

    const result = await callPopbill(
        service,
        'registIssue',
        [corpNum, cashbill, '', '', '']
    )

    return normalizeReceipt(result, mgtKey, isTest)
}

export async function cancelPopbillCashReceipt(
    receiptKey,
    context = getPopbillCashbill()
) {
    const { service, corpNum, isTest } = context

    const originalKey = String(receiptKey || '')
    const expectedPrefix = isTest ? 'PBT' : 'PBL'

    if (
        !originalKey.startsWith(expectedPrefix) ||
        !/^[A-Za-z0-9]{24}$/.test(originalKey)
    ) {
        throw new Error('팝빌 발급내역을 확인해주세요.')
    }

    const original = await callPopbill(
        service,
        'getInfo',
        [corpNum, originalKey, '']
    )

    if (
        original?.tradeType !== '승인거래' ||
        !original?.confirmNum ||
        !/^\d{8}$/.test(String(original?.tradeDate || ''))
    ) {
        throw new Error('원본 현금영수증 정보를 확인해주세요.')
    }

    const cancelKey = documentKey(
        isTest ? 'PCT' : 'PCL',
        originalKey
    )

    const result = await callPopbill(
        service,
        'revokeRegistIssue',
        [
            corpNum,
            cancelKey,
            original.confirmNum,
            original.tradeDate,
            false,
            '',
            '',
            false,
            1,
            '',
            '',
            '',
            '',
            '',
            ''
        ]
    )

    return normalizeReceipt(result, cancelKey, isTest)
}
