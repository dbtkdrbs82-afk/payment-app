import { createHmac, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import {
    issuePopbillCashReceipt,
    cancelPopbillCashReceipt
} from '../server/popbill-cash-receipt.js'

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')

    if (req.method !== 'POST') {
        return res.status(405).end()
    }

    if (process.env.POPBILL_IS_TEST !== 'true') {
        return res.status(403).json({
            success: false,
            message: 'TEST MODE REQUIRED'
        })
    }

    let stage = 'AUTH'
    let issued

    try {
        const secret =
            process.env.MERCHANT_SESSION_SECRET?.trim() ||
            process.env.ADMIN_SESSION_SECRET?.trim()

        const token = String(req.headers.cookie || '')
            .split(';')
            .map(v => v.trim())
            .find(v => v.startsWith('nxg_merchant_session='))
            ?.split('=')[1]

        if (!secret || !token) {
            return res.status(401).json({
                success: false,
                message: 'MERCHANT LOGIN REQUIRED'
            })
        }

        const parts = token.split('.')

        if (parts.length !== 2) {
            return res.status(401).end()
        }

        const [body, signature] = parts

        const expected = Buffer.from(
            createHmac('sha256', secret)
                .update(body)
                .digest('base64url')
        )

        const received = Buffer.from(signature)

        if (
            expected.length !== received.length ||
            !timingSafeEqual(expected, received)
        ) {
            return res.status(401).end()
        }

        const session = JSON.parse(
            Buffer.from(body, 'base64url').toString('utf8')
        )

        if (
            Number(session.id) !== 42 ||
            !session.login_id ||
            !Number.isFinite(Number(session.exp)) ||
            Number(session.exp) <= Date.now()
        ) {
            return res.status(403).json({
                success: false,
                message: 'TEST MERCHANT ONLY'
            })
        }

        const db = createClient(
            process.env.SUPABASE_URL ||
            process.env.VITE_SUPABASE_URL,
            process.env.SUPABASE_SERVICE_ROLE_KEY,
            { auth: { persistSession: false } }
        )

        const { data: merchant, error } = await db
            .from('merchants')
            .select('id')
            .eq('id', session.id)
            .eq('merchant_login_id', session.login_id)
            .eq('status', '\uC6B4\uC601')
            .maybeSingle()

        if (error || !merchant) {
            return res.status(403).json({
                success: false,
                message: 'MERCHANT VERIFICATION FAILED'
            })
        }

        const orderId = String(req.body?.orderId || '')

        if (!new RegExp(
            '^CASH-' + session.id + '-[0-9]{13}$'
        ).test(orderId)) {
            return res.status(400).end()
        }

        stage = 'ISSUE'

        issued = await issuePopbillCashReceipt({
            amount: 1100,
            orderId,
            orderName: 'NXG POPBILL TEST',
            type: '\uC18C\uB4DD\uACF5\uC81C',
            customerIdentityNumber: '0100001234',
            taxFreeAmount: 0
        })

        stage = 'CANCEL'

        const canceled = await cancelPopbillCashReceipt(
            issued.receiptKey
        )

        return res.json({
            success: true,
            mode: 'TEST',
            issued,
            canceled
        })

    } catch (error) {
        return res.status(500).json({
            success: false,
            stage,
            issued: issued || null,
            code: Number(error?.code) || null,
            message: 'POPBILL TEST FAILED'
        })
    }
}