import { createHmac, timingSafeEqual } from 'node:crypto'
import { getPopbillCashbill } from '../server/popbill-cash-receipt.js'

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store')

    if (req.method !== 'GET') {
        return res.status(405).end()
    }

    try {
        const secret = process.env.ADMIN_SESSION_SECRET?.trim()

        const token = String(req.headers.cookie || '')
            .split(';')
            .map(v => v.trim())
            .find(v => v.startsWith('nxg_admin_session='))
            ?.split('=')[1]

        if (!secret || !token) {
            return res.status(401).json({success:false})
        }

        const parts = token.split('.')

        if (parts.length !== 2) {
            return res.status(401).json({success:false})
        }

        const [body, signature] = parts

        const expected = Buffer.from(
            createHmac('sha256', secret)
                .update(body).digest('base64url')
        )

        const received = Buffer.from(signature)

        if (
            expected.length !== received.length ||
            !timingSafeEqual(expected, received)
        ) {
            return res.status(401).json({success:false})
        }

        const session = JSON.parse(
            Buffer.from(body, 'base64url').toString('utf8')
        )

        if (
            !session.id ||
            !session.login_id ||
            !Number.isFinite(Number(session.exp)) ||
            Number(session.exp) <= Date.now() ||
            session.role !== 'MASTER'
        ) {
            return res.status(403).json({success:false})
        }

        if (process.env.POPBILL_IS_TEST !== 'true') {
            return res.status(403).json({success:false})
        }

        const {service, corpNum} = getPopbillCashbill()

        await new Promise((resolve, reject) => {
            service.getBalance(corpNum, resolve, reject)
        })

        return res.json({
            success: true,
            mode: 'TEST',
            message: 'NXG POPBILL CONNECTION SUCCESS'
        })

    } catch (error) {
        return res.status(500).json({
            success: false,
            code: Number(error?.code) || null,
            message: 'POPBILL CONNECTION FAILED'
        })
    }
}