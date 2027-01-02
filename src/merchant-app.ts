import { openNxgMallOrders } from './nxg-mall-orders'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app';
import { nxgNotifyCustomerPickup } from './nxg-customer-pickup'
import { nxgStartPush, nxgStopPush, nxgPresentPushOrder, nxgTestPush } from './nxg-push-device'
import { nxgCheckForAppUpdate } from './nxg-app-update'
import { mountNxgMerchantNotices } from './nxg-notice-ui'
import './merchant-app.css'
import { mountNxgReceiptShare } from './nxg-receipt-share'

function nxgCancelUrl(url: string): string {
  return (window as any).Capacitor?.isNativePlatform?.()
    ? 'https://app.nxgsoft.co.kr' + url
    : url
}

type NxgSecureBridge = {
  nativePromise?: (
    plugin: string,
    method: string,
    data: Record<string, string>
  ) => Promise<any>
}

async function nxgClearNativeSession(): Promise<void> {
  await nxgStopPush(nxgCancelHeaders)
  if ((window as any).Capacitor?.isNativePlatform?.()) {
    await nxgSecureSession('clear')
  }

  sessionStorage.removeItem('nxg_native_merchant_session')
}
async function nxgSecureSession(
  method: 'save' | 'load' | 'clear',
  token = ''
): Promise<any> {
  const capacitor = (window as any).Capacitor as NxgSecureBridge

  if (typeof capacitor?.nativePromise !== 'function') {
    throw new Error('Android secure session unavailable')
  }

  return capacitor.nativePromise(
    'NxgSecureSession',
    method,
    method === 'save' ? { token } : {}
  )
}
function nxgIsSessionExpired(token: string): boolean {
  try {
    const payloadPart = token.split('.')[0]
    const base64 = payloadPart
      .replace(/-/g, '+')
      .replace(/_/g, '/')

    const payload = JSON.parse(atob(base64))
    const expiresAt = Number(payload.exp)

    return !Number.isFinite(expiresAt) ||
      Date.now() >= expiresAt
  } catch {
    return true
  }
}

async function nxgCancelHeaders(): Promise<Record<string, string>> {
  if (!(window as any).Capacitor?.isNativePlatform?.()) {
    return {}
  }

  let token = sessionStorage.getItem(
    'nxg_native_merchant_session'
  ) || ''

  if (!token) {
    try {
      const saved = await nxgSecureSession('load')
      token = String(saved?.token || '')

      if (token) {
        sessionStorage.setItem(
          'nxg_native_merchant_session',
          token
        )
      }
    } catch (error) {
      console.error('취소 인증 복구 실패:', error)
    }
  }

  if (!token) {
    throw new Error(
      '취소 인증정보가 없습니다. 로그아웃 후 다시 로그인해 주세요.'
    )
  }

  if (nxgIsSessionExpired(token)) {
    sessionStorage.removeItem('nxg_native_merchant_session')

    try {
      await nxgSecureSession('clear')
    } catch (error) {
      console.error('만료 인증정보 삭제 실패:', error)
    }

    throw new Error(
      '취소 인증이 만료되었습니다. 로그아웃 후 다시 로그인해 주세요.'
    )
  }

  return { Authorization: 'Bearer ' + token }
}

type NxgTtsBridge = {
  getPlatform?: () => string
  nativePromise?: (
    plugin: string,
    method: string,
    data: { text: string }
  ) => Promise<unknown>
}

async function nxgSpeak(text: string): Promise<void> {
  const bridge = (window as Window & {
    Capacitor?: NxgTtsBridge
  }).Capacitor

  if (bridge?.getPlatform?.() === 'android') {
    if (typeof bridge.nativePromise !== 'function') {
      throw new Error('Android TTS bridge unavailable')
    }

    await bridge.nativePromise('NxgTts', 'speak', { text })
    return
  }

  if (!('speechSynthesis' in window)) {
    throw new Error('Speech synthesis unavailable')
  }

  window.speechSynthesis.cancel()

  const speech = new SpeechSynthesisUtterance(text)
  speech.lang = 'ko-KR'
  speech.rate = 0.95
  speech.volume = 1
  window.speechSynthesis.speak(speech)
}



import {
    createClient
  } from '@supabase/supabase-js'
  import {
    loadTossPayments
  } from '@tosspayments/payment-sdk'
  import QRCode from 'qrcode'
  import {
    createWorker,
    PSM
  } from 'tesseract.js'

  const supabaseUrl = 'https://rnmptlxdeihvfwegoqnf.supabase.co'
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJubXB0bHhkZWlodmZ3ZWdvcW5mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg2MzcwMDMsImV4cCI6MjA5NDIxMzAwM30.5SeOiuZgFmU7RUu5kzLpLBUwC91SYI3WxqRFoafMrG8'

const supabase = createClient(supabaseUrl, supabaseKey)
// Merchant convenience cancellation PIN; payment authorization is unchanged.
async function nxgCancelPinVerifier(pin: string, providedSalt?: string): Promise<string> {
  const salt = providedSalt
    ? Uint8Array.from(providedSalt.match(/.{2}/g)!.map(byte => parseInt(byte, 16)))
    : crypto.getRandomValues(new Uint8Array(16))
  const secret = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']
  )
  const hash = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, secret, 256
  )
  const hex = (bytes: Uint8Array) =>
    Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `v1.${hex(salt)}.${hex(new Uint8Array(hash))}`
}

async function nxgCancelPinMatches(pin: string): Promise<boolean> {
  const response = await fetch(nxgCancelUrl('/api/cancel-pin-settings'), {
    credentials: 'include', headers: await nxgCancelHeaders()
  })
  if (!response.ok) throw new Error('취소 비밀번호 설정을 불러올 수 없습니다.')
  const result = await response.json()
  if (!result?.success) throw new Error('취소 비밀번호 설정을 불러올 수 없습니다.')
  if (!result.pinVerifier) return pin === '1234'
  const verifier = String(result.pinVerifier)
  if (!/^v1\.[0-9a-f]{32}\.[0-9a-f]{64}$/.test(verifier)) {
    throw new Error('지원하지 않는 비밀번호 설정 형식입니다.')
  }
  const salt = verifier.split('.')[1]
  return (await nxgCancelPinVerifier(pin, salt)) === verifier
}

document.addEventListener('click', async event => {
  const element = event.target
  if (!(element instanceof Element) || !element.closest('#merchant-mobile-cancel-pin-open')) return
  const current = window.prompt('현재 취소 비밀번호 4자리를 입력해 주세요.')
  if (current === null) return
  const next = window.prompt('새 취소 비밀번호 4자리를 입력해 주세요.')
  if (next === null) return
  const confirm = window.prompt('새 취소 비밀번호를 다시 입력해 주세요.')
  if (confirm === null) return
  if (!/^\d{4}$/.test(current) || !/^\d{4}$/.test(next)) {
    alert('취소 비밀번호는 숫자 4자리여야 합니다.')
    return
  }
  if (next !== confirm) { alert('새 비밀번호 확인이 일치하지 않습니다.'); return }
  if (next === current) { alert('기존 비밀번호와 다른 번호를 입력해 주세요.'); return }
  try {
    if (!(await nxgCancelPinMatches(current))) {
      alert('현재 취소 비밀번호가 일치하지 않습니다.')
      return
    }
    const pinVerifier = await nxgCancelPinVerifier(next)
    const response = await fetch(nxgCancelUrl('/api/cancel-pin-settings'), {
      method: 'POST', credentials: 'include',
      headers: { ...(await nxgCancelHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinVerifier })
    })
    if (!response.ok || !(await response.json())?.success) {
      throw new Error('취소 비밀번호 저장에 실패했습니다.')
    }
    alert('취소 비밀번호가 변경되었습니다.')
  } catch (error) {
    alert(error instanceof Error ? error.message : '비밀번호 변경 중 오류가 발생했습니다.')
  }
})


const clientKey = 'live_ck_GjLJoQ1aVZ2QXB2vMWyPVw6KYe2R'

const apiBaseUrl =
  'https://payment-app-ybtf.vercel.app'

  function getKorpayEdiDate() {

    const now =
      new Date()
  
    const yyyy =
      String(
        now.getFullYear()
      )
  
    const MM =
      String(
        now.getMonth() + 1
      ).padStart(
        2,
        '0'
      )
  
    const dd =
      String(
        now.getDate()
      ).padStart(
        2,
        '0'
      )
  
    const HH =
      String(
        now.getHours()
      ).padStart(
        2,
        '0'
      )
  
    const mm =
      String(
        now.getMinutes()
      ).padStart(
        2,
        '0'
      )
  
    const ss =
      String(
        now.getSeconds()
      ).padStart(
        2,
        '0'
      )
  
    return (
      yyyy +
      MM +
      dd +
      HH +
      mm +
      ss
    )
  }
  
  
  async function createKorpayHash(
    merchantId: string,
    ediDate: string,
    amount: number,
    mKey: string
  ) {
  
    const text =
      merchantId +
      ediDate +
      String(amount) +
      mKey
  
    const encoder =
      new TextEncoder()
  
    const data =
      encoder.encode(
        text
      )
  
    const hashBuffer =
      await crypto.subtle.digest(
        'SHA-256',
        data
      )
  
    const hashArray =
      Array.from(
        new Uint8Array(
          hashBuffer
        )
      )
  
    return hashArray
      .map(
        (byte) =>
          byte
            .toString(16)
            .padStart(2, '0')
      )
      .join('')
  }

const app =
  document.querySelector<HTMLDivElement>('#app')!

const path =
  window.location.pathname

/* NXG_ANDROID_BACK_HANDLER */
if ((window as any).Capacitor?.isNativePlatform?.()) {
  void CapacitorApp.addListener('backButton', () => {
    const currentPath = window.location.pathname

    if (
      currentPath === '/merchant-app' ||
      currentPath === '/merchant-app/home'
    ) {
      // NXG ANDROID EXIT CONFIRM
      if (
        currentPath === '/merchant-app/home' &&
        Capacitor.getPlatform() === 'android'
      ) {
        if (window.confirm('종료하시겠습니까?')) {
          void CapacitorApp.exitApp()
        }
      }

      return
    }

    
    if (currentPath.startsWith('/merchant-app/card/')) {
      const merchantType =
        sessionStorage.getItem('login_merchant_type') ||
        localStorage.getItem('login_merchant_type') || ''

      const isManualOcr =
        (merchantType === '온라인 쇼핑몰' &&
          currentPath === '/merchant-app/card/sms') ||

        merchantType === '수기결제' &&
        (
          currentPath === '/merchant-app/card/manual' ||
          currentPath === '/merchant-app/card/ocr'
        )

      window.location.replace(
        isManualOcr
          ? '/merchant-app/home'
          : '/merchant-app/card'
      )
      return
    }

    window.location.replace('/merchant-app/home')
  })
}


  type NxgBeforeInstallPromptEvent =
  Event & {
    prompt: () => Promise<void>
    userChoice: Promise<{
      outcome: 'accepted' | 'dismissed'
      platform: string
    }>
  }

let nxgDeferredInstallPrompt:
  NxgBeforeInstallPromptEvent | null =
  null


  const isNxgMobileOrTablet = () => {

    const userAgent =
      navigator.userAgent.toLowerCase()
  
    const isAndroid =
      userAgent.includes('android')
  
    const isIOS =
      /iphone|ipad|ipod/.test(
        userAgent
      )
  
    const isIPadDesktopMode =
      navigator.platform === 'MacIntel' &&
      navigator.maxTouchPoints > 1
  
    return (
      isAndroid ||
      isIOS ||
      isIPadDesktopMode
    )
  }
  
  
  const isNxgInstalledApp = () => {
  
    const navigatorWithStandalone =
      navigator as Navigator & {
        standalone?: boolean
      }
  
    return (
      window.matchMedia(
        '(display-mode: standalone)'
      ).matches ||
      navigatorWithStandalone
        .standalone === true
    )
  }
  
  
  
  
  
  window.addEventListener(
    'beforeinstallprompt',
    (event) => {
  
      event.preventDefault()
  
      nxgDeferredInstallPrompt =
        event as
          NxgBeforeInstallPromptEvent
  
  
    }
  )
  
  
  window.addEventListener(
    'beforeinstallprompt',
    (event) => {
  
      event.preventDefault()
  
      nxgDeferredInstallPrompt =
        event as NxgBeforeInstallPromptEvent
  
      const installButton =
        document.querySelector<HTMLButtonElement>(
          '#nxg-login-install-button'
        )
  
      if (
        installButton &&
        isNxgMobileOrTablet() &&
        !isNxgInstalledApp()
      ) {
        installButton.style.display =
          'block'
      }
    }
  )


window.addEventListener(
  'appinstalled',
  () => {

    nxgDeferredInstallPrompt =
      null

    const installButton =
      document.querySelector<HTMLButtonElement>(
        '#nxg-login-install-button'
      )

    if (installButton) {
      installButton.style.display =
        'none'
    }
  }
)



/* NXG 1.18 - Android-native QR save/share/print. Browser behavior untouched. */
function nxgQrIsNative(): boolean {
  return !!(window as any).Capacitor?.isNativePlatform?.()
}
async function nxgQrNative(action: 'saveImage' | 'shareImage' | 'printImage', dataUrl: string, fileName: string): Promise<void> {
  const bridge=(window as any).Capacitor
  if (!nxgQrIsNative() || typeof bridge?.nativePromise !== 'function') throw new Error('Android QR 기능을 사용할 수 없습니다.')
  await bridge.nativePromise('NxgQr',action,{dataUrl,fileName})
}

function nxgMerchantStoreHeading(merchantName: string): string {
  const ownerName = (
    sessionStorage.getItem('login_merchant_owner_name') ||
    localStorage.getItem('login_merchant_owner_name') ||
    ''
  ).trim()
  const escapeText = (value: string): string =>
    String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')

  return escapeText(merchantName) + (
    ownerName
      ? ' <span style="font-size:0.78em;font-weight:500;white-space:nowrap">' +
          escapeText(ownerName) + '</span>'
      : ''
  )
}

  const merchantLoginKeys = [
    'login_merchant_id',
    'login_merchant_code',
    'login_merchant_name',
    'login_merchant_owner_name',
    'login_merchant_type',
  
    'hotel_staff_mode',
    'hotel_staff_id',
    'hotel_staff_name',
    'hotel_staff_login_id',
    'hotel_staff_role'
  ]

  const clearMerchantServerSession = () => {
    void fetch(
      '/api/merchant-logout',
      {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
      }
    ).catch((error) => {
      console.error(
        '가맹점 로그아웃 API 오류:',
        error
      )
    })
  }

/* =========================================
   무선단말기 모바일
========================================= */

async function renderMerchantWirelessTerminal() {

  const merchantId =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    )

  if (!merchantId) {
    location.replace(
      '/merchant-app'
    )
    return
  }


  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) ||
    localStorage.getItem(
      'login_merchant_name'
    ) ||
    '가맹점'


  const getLocalDateValue =
    (date: Date) => {

      const year =
        date.getFullYear()

      const month =
        String(
          date.getMonth() + 1
        ).padStart(2, '0')

      const day =
        String(
          date.getDate()
        ).padStart(2, '0')

      return (
        year +
        '-' +
        month +
        '-' +
        day
      )
    }


  const today =
    getLocalDateValue(
      new Date()
    )


  const dateParams =
    new URLSearchParams(
      window.location.search
    )


  const selectedStartDate =
    dateParams.get(
      'terminal_start_date'
    ) || today


  const selectedEndDate =
    dateParams.get(
      'terminal_end_date'
    ) || today


  const {
    data: terminalPayments,
    error: terminalPaymentError
  } =
    await supabase
      .from('payments')
      .select(`
        id,
        created_at,
        approved_at,
        canceled_at,
        approval_number,
        order_id,
        payment_key,
        amount,
        settlement_amount,
        status,
        payout_status,
        settlement_status,
        pg_company
      `)
      .eq(
        'merchant_id',
        merchantId
      )
      .order(
        'created_at',
        {
          ascending: false
        }
      )
      .limit(500)


  if (terminalPaymentError) {
    console.error(
      '무선단말기 거래내역 조회 실패:',
      terminalPaymentError
    )
  }


  const allPayments =
    terminalPayments || []


  const selectedDatePayments =
    allPayments.filter(
      (payment: any) => {

        const dateText =
          payment.status === 'cancel'
            ? (
                payment.canceled_at ||
                payment.approved_at ||
                payment.created_at
              )
            : (
                payment.approved_at ||
                payment.created_at
              )

        if (!dateText) {
          return false
        }

        const paymentDate =
          getLocalDateValue(
            new Date(dateText)
          )

        return (
          paymentDate >=
            selectedStartDate &&
          paymentDate <=
            selectedEndDate
        )
      }
    )


  const paidPayments =
    selectedDatePayments.filter(
      (payment: any) =>
        payment.status === 'paid'
    )


  const cancelPayments =
    selectedDatePayments.filter(
      (payment: any) =>
        payment.status === 'cancel'
    )


  const approvedAmount =
    paidPayments.reduce(
      (
        sum: number,
        payment: any
      ) =>
        sum +
        Number(
          payment.amount || 0
        ),
      0
    )


  const canceledAmount =
    cancelPayments.reduce(
      (
        sum: number,
        payment: any
      ) =>
        sum +
        Number(
          payment.amount || 0
        ),
      0
    )


  const netAmount =
    approvedAmount -
    canceledAmount


  /* =========================================
     정산일 계산
  ========================================= */

  const {
    data: settlementMerchant
  } =
    await supabase
      .from('merchants')
      .select(
        'settlement_cycle'
      )
      .eq(
        'id',
        merchantId
      )
      .single()


  const settlementCycle =
    String(
      settlementMerchant
        ?.settlement_cycle ||
      '1일'
    )


  const {
    data: holidayData
  } =
    await supabase
      .from('holidays')
      .select(
        'holiday_date'
      )


  const holidaySet =
    new Set(
      (holidayData || [])
        .map(
          (holiday: any) =>
            String(
              holiday.holiday_date
            )
        )
    )

    const isTerminalSelectedHoliday =
  selectedStartDate ===
    selectedEndDate &&
  holidaySet.has(
    selectedStartDate
  )

  const getPayoutDate =
    (
      createdAt: string
    ) => {

      const payoutDate =
        new Date(createdAt)


      const cycleMatch =
        settlementCycle.match(
          /\d+/
        )


      const cycleDays =
        cycleMatch
          ? Number(
              cycleMatch[0]
            )
          : 1


      let addedDays = 0


      while (
        addedDays <
        cycleDays
      ) {

        payoutDate.setDate(
          payoutDate.getDate() + 1
        )


        const dateValue =
          getLocalDateValue(
            payoutDate
          )


        const day =
          payoutDate.getDay()


        const isWeekend =
          day === 0 ||
          day === 6


        const isHoliday =
          holidaySet.has(
            dateValue
          )


        if (
          isWeekend ||
          isHoliday
        ) {
          continue
        }


        addedDays += 1
      }


      return getLocalDateValue(
        payoutDate
      )
    }


  const settlementPayments =
    allPayments.filter(
      (payment: any) => {

        if (
          payment.status !==
          'paid'
        ) {
          return false
        }


        const dateText =
          payment.approved_at ||
          payment.created_at


        if (!dateText) {
          return false
        }


        const payoutDate =
          getPayoutDate(
            dateText
          )


        return (
          payoutDate >=
            selectedStartDate &&
          payoutDate <=
            selectedEndDate
        )
      }
    )


  const settlementAmount =
    settlementPayments.reduce(
      (
        sum: number,
        payment: any
      ) =>
        sum +
        Number(
          payment
            .settlement_amount ||
          0
        ),
      0
    )

    const terminalSettlementPaymentDates =
    settlementPayments
      .map(
        (payment: any) => {

          const dateText =
            payment.approved_at ||
            payment.created_at

          if (!dateText) {
            return ''
          }

          return getLocalDateValue(
            new Date(dateText)
          )
        }
      )
      .filter(Boolean)
      .sort()


  let terminalSettlementPaymentDateLabel =
    ''


  if (
    terminalSettlementPaymentDates.length > 0
  ) {

    const firstDate =
      terminalSettlementPaymentDates[0]

    const lastDate =
      terminalSettlementPaymentDates[
        terminalSettlementPaymentDates.length - 1
      ]


    const formatShortDate =
      (dateValue: string) => {

        const [
          year,
          month,
          day
        ] =
          dateValue.split('-')

        return (
          year.slice(2) +
          '.' +
          month +
          '.' +
          day
        )
      }


    terminalSettlementPaymentDateLabel =
      firstDate === lastDate
        ? formatShortDate(
            firstDate
          )
        : (
            formatShortDate(
              firstDate
            ) +
            '~' +
            formatShortDate(
              lastDate
            )
          )
  }

    const page =
    Math.max(
      1,
      Number(
        dateParams.get(
          'terminal_page'
        ) || 1
      )
    )


  const pageSize =
    Math.max(
      1,
      Number(
        dateParams.get(
          'terminal_page_size'
        ) || 10
      )
    )


  const totalPages =
    Math.max(
      1,
      Math.ceil(
        selectedDatePayments.length /
        pageSize
      )
    )


  const safePage =
    Math.min(
      page,
      totalPages
    )


  const startIndex =
    (safePage - 1) *
    pageSize


  const pagedPayments =
    selectedDatePayments.slice(
      startIndex,
      startIndex +
      pageSize
    )


  const getStatusText =
    (status: string) => {

      if (status === 'paid') {
        return '승인'
      }

      if (status === 'cancel') {
        return '취소'
      }

      if (status === 'ready') {
        return '대기'
      }

      return status || '-'
    }


  const getDateText =
    (payment: any) => {

      const dateText =
        payment.status === 'cancel'
          ? (
              payment.canceled_at ||
              payment.approved_at ||
              payment.created_at
            )
          : (
              payment.approved_at ||
              payment.created_at
            )

      if (!dateText) {
        return '-'
      }

      return new Date(
        dateText
      ).toLocaleString(
        'ko-KR'
      )
    }

  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>

          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>

        </div>

        <button
          id="merchant-mobile-logout"
          class="merchant-mobile-logout"
          type="button"
        >
          로그아웃
        </button>

      </header>


      <main class="merchant-mobile-content">

        <section class="merchant-mobile-welcome">

          <div class="merchant-mobile-welcome-label">
            무선단말기
          </div>

          <h1>
            거래내역
          </h1>

          <div class="merchant-mobile-type">
            ${merchantName}
          </div>

        </section>


        <section class="terminal-mobile-date">

          <div class="terminal-mobile-date-inputs">

            <input
              type="date"
              id="terminal-mobile-start-date"
              value="${selectedStartDate}"
            />

            <span>
              ~
            </span>

            <input
              type="date"
              id="terminal-mobile-end-date"
              value="${selectedEndDate}"
            />

          </div>


          <div class="terminal-mobile-date-buttons">

            <button
              id="terminal-mobile-prev"
              type="button"
            >
              이전
            </button>

            <button
              id="terminal-mobile-today"
              type="button"
            >
              오늘
            </button>

            <button
              id="terminal-mobile-next"
              type="button"
            >
              다음
            </button>

            <button
              id="terminal-mobile-month"
              type="button"
            >
              당월
            </button>

            <button
              id="terminal-mobile-search"
              type="button"
            >
              조회
            </button>

          </div>

        </section>


        <section class="terminal-mobile-dashboard">

          <div class="terminal-mobile-card">

            <span>
              총매출
            </span>

            <strong>
              ${approvedAmount.toLocaleString()}원
            </strong>

            <small>
              승인 ${paidPayments.length.toLocaleString()}건
            </small>

          </div>


          <div class="terminal-mobile-card">

            <span>
              취소금액
            </span>

            <strong>
              ${canceledAmount.toLocaleString()}원
            </strong>

            <small>
              취소 ${cancelPayments.length.toLocaleString()}건
            </small>

          </div>


          <div class="terminal-mobile-card">

            <span>
              순매출
            </span>

            <strong>
              ${netAmount.toLocaleString()}원
            </strong>

            <small>
              총 거래 ${selectedDatePayments.length.toLocaleString()}건
            </small>

          </div>


          <div class="terminal-mobile-card">

            <span>
              정산금액
            </span>

            <strong>
              ${settlementAmount.toLocaleString()}원
            </strong>

            <small
  style="
    display:block;
    margin-top:5px;
    color:#d93025;
    font-weight:700;
  "
>
  ${
    isTerminalSelectedHoliday
      ? '공휴일'
      : `정산대상 ${settlementPayments.length.toLocaleString()}건${
          terminalSettlementPaymentDateLabel
            ? ' · ' +
              terminalSettlementPaymentDateLabel +
              ' 결제건'
            : ''
        }`
  }
</small>

          </div>

        </section>

                <section class="terminal-mobile-history">

          <div class="terminal-mobile-history-top">

            <strong>
              거래내역
            </strong>

            <select
              id="terminal-mobile-page-size"
            >
              <option
                value="10"
                ${pageSize === 10 ? 'selected' : ''}
              >
                10개씩
              </option>

              <option
                value="20"
                ${pageSize === 20 ? 'selected' : ''}
              >
                20개씩
              </option>

              <option
                value="50"
                ${pageSize === 50 ? 'selected' : ''}
              >
                50개씩
              </option>

            </select>

          </div>


          <div class="terminal-mobile-history-list">

            ${
              pagedPayments.length === 0

                ? `
                  <div class="terminal-mobile-empty">
                    등록된 무선단말기 거래내역이 없습니다.
                  </div>
                `

                : pagedPayments
                    .map(
                      (payment: any) => `

                        <div class="terminal-mobile-history-card">

                          <div class="terminal-mobile-history-head">

                            <strong>
                              ${Number(
                                payment.amount || 0
                              ).toLocaleString()}원
                            </strong>

                            <span
                              class="${
                                payment.status === 'cancel'
                                  ? 'cancel'
                                  : 'paid'
                              }"
                            >
                              ${getStatusText(
                                payment.status
                              )}
                            </span>

                          </div>


                          <div class="terminal-mobile-history-row">

                            <span>
                              거래일시
                            </span>

                            <strong>
                              ${getDateText(
                                payment
                              )}
                            </strong>

                          </div>


                          <div class="terminal-mobile-history-row">

                            <span>
                              승인번호
                            </span>

                            <strong>
                              ${
                                payment.approval_number ||
                                '-'
                              }
                            </strong>

                          </div>


                          <div class="terminal-mobile-history-row">

                            <span>
                              거래번호
                            </span>

                            <strong>
                              ${
                                payment.order_id ||
                                payment.payment_key ||
                                '-'
                              }
                            </strong>

                          </div>


                          <div class="terminal-mobile-history-row">

                            <span>
                              정산상태
                            </span>

                            <strong>
                              ${
                                payment.payout_status ||
                                payment.settlement_status ||
                                '정산대기'
                              }
                            </strong>

                          </div>

                        </div>

                      `
                    )
                    .join('')
            }

          </div>


          <div class="terminal-mobile-pagination">

            <button
              id="terminal-mobile-page-prev"
              type="button"
              ${safePage <= 1 ? 'disabled' : ''}
            >
              이전
            </button>

            <strong>
              ${safePage} / ${totalPages}
            </strong>

            <button
              id="terminal-mobile-page-next"
              type="button"
              ${safePage >= totalPages ? 'disabled' : ''}
            >
              다음
            </button>

          </div>

        </section>

      </main>

    </div>
  `


  const moveDate =
    (
      dateText: string,
      amount: number
    ) => {

      const date =
        new Date(
          dateText +
          'T00:00:00'
        )

      date.setDate(
        date.getDate() +
        amount
      )

      return getLocalDateValue(
        date
      )
    }


  const applyDate =
    (
      startDate: string,
      endDate: string
    ) => {

      const params =
        new URLSearchParams(
          window.location.search
        )

      params.set(
        'terminal_start_date',
        startDate
      )

      params.set(
        'terminal_end_date',
        endDate
      )

      location.href =
        window.location.pathname +
        '?' +
        params.toString()
    }


  document
    .querySelector(
      '#terminal-mobile-search'
    )
    ?.addEventListener(
      'click',
      () => {

        const startInput =
          document.querySelector<HTMLInputElement>(
            '#terminal-mobile-start-date'
          )

        const endInput =
          document.querySelector<HTMLInputElement>(
            '#terminal-mobile-end-date'
          )

        if (
          !startInput?.value ||
          !endInput?.value
        ) {
          return
        }

        applyDate(
          startInput.value,
          endInput.value
        )
      }
    )


  document
    .querySelector(
      '#terminal-mobile-today'
    )
    ?.addEventListener(
      'click',
      () => {

        applyDate(
          today,
          today
        )
      }
    )


  document
    .querySelector(
      '#terminal-mobile-prev'
    )
    ?.addEventListener(
      'click',
      () => {

        applyDate(
          moveDate(
            selectedStartDate,
            -1
          ),
          moveDate(
            selectedEndDate,
            -1
          )
        )
      }
    )


  document
    .querySelector(
      '#terminal-mobile-next'
    )
    ?.addEventListener(
      'click',
      () => {

        applyDate(
          moveDate(
            selectedStartDate,
            1
          ),
          moveDate(
            selectedEndDate,
            1
          )
        )
      }
    )


  document
    .querySelector(
      '#terminal-mobile-month'
    )
    ?.addEventListener(
      'click',
      () => {

        const now =
          new Date()

        const monthStart =
          new Date(
            now.getFullYear(),
            now.getMonth(),
            1
          )

        const monthEnd =
          new Date(
            now.getFullYear(),
            now.getMonth() + 1,
            0
          )

        applyDate(
          getLocalDateValue(
            monthStart
          ),
          getLocalDateValue(
            monthEnd
          )
        )
      }
    )

    document
    .querySelector(
      '#terminal-mobile-page-prev'
    )
    ?.addEventListener(
      'click',
      () => {

        const params =
          new URLSearchParams(
            window.location.search
          )

        params.set(
          'terminal_page',
          String(
            Math.max(
              1,
              safePage - 1
            )
          )
        )

        location.href =
          window.location.pathname +
          '?' +
          params.toString()
      }
    )


  document
    .querySelector(
      '#terminal-mobile-page-next'
    )
    ?.addEventListener(
      'click',
      () => {

        const params =
          new URLSearchParams(
            window.location.search
          )

        params.set(
          'terminal_page',
          String(
            Math.min(
              totalPages,
              safePage + 1
            )
          )
        )

        location.href =
          window.location.pathname +
          '?' +
          params.toString()
      }
    )


  document
    .querySelector(
      '#terminal-mobile-page-size'
    )
    ?.addEventListener(
      'change',
      (event) => {

        const select =
          event.target as HTMLSelectElement

        const params =
          new URLSearchParams(
            window.location.search
          )

        params.set(
          'terminal_page_size',
          select.value
        )

        params.set(
          'terminal_page',
          '1'
        )

        location.href =
          window.location.pathname +
          '?' +
          params.toString()
      }
    )


  

  document
    .querySelector(
      '#merchant-mobile-logout'
    )
    ?.addEventListener(
      'click',
      async () => {
    
        try {
          await nxgClearNativeSession()
        } catch (error) {
          console.error('로그아웃 인증정보 삭제 실패:', error)
          alert('인증정보 삭제에 실패했습니다. 다시 시도해 주세요.')
          return
        }
        clearMerchantServerSession()
    
        merchantLoginKeys.forEach(
          (key) => {

            sessionStorage
              .removeItem(key)

            localStorage
              .removeItem(key)

          }
        )

        location.replace(
          '/merchant-app'
        )
      }
    )
}

/* =========================================
   모바일 홈
========================================= */

function renderMerchantHome() {

  const merchantId =
  sessionStorage.getItem(
    'login_merchant_id'
  )

  if (!merchantId) {
    location.replace(
      '/merchant-app'
    )
    return
  }

  const hotelStaffMode =
  sessionStorage.getItem(
    'hotel_staff_mode'
  )


if (
  hotelStaffMode ===
  'true'
) {

  location.replace(
    '/merchant-app/hotel/orders'
  )

  return
}

 


  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) || '가맹점'

    const merchantType =
  sessionStorage.getItem(
    'login_merchant_type'
  ) ||
  '일반매장'


  const isNormalStore =
    merchantType === '일반매장'

  const isWirelessTerminal =
    merchantType === '무선단말기'

  const isAcademy =
    merchantType === '아카데미'

  const isBeauty =
    merchantType === '뷰티'

    const isHotel =
  merchantType === '호텔'

const isTableOrder =
  merchantType === '테이블오더'

const isManualPayment =
  merchantType === '수기결제'
  
  
  if (isWirelessTerminal) {
    void renderMerchantWirelessTerminal()
    return
  }

  let merchantHomeMenu = ''


if (merchantType === '온라인 쇼핑몰') {
  // NXG_MALL_MOBILE_MENU
  merchantHomeMenu = `
    <button type="button" class="merchant-mobile-menu-card" data-menu="sms-payment">
      <span class="merchant-mobile-menu-icon">&#128279;</span>
      <strong>SMS결제</strong>
      <small>주문별 결제링크 생성</small>
    </button>
    <button type="button" class="merchant-mobile-menu-card" data-menu="orders">
      <span class="merchant-mobile-menu-icon">&#128203;</span>
      <strong>결제내역 관리</strong>
      <small>결제조회 · 취소관리</small>
    </button>

    <button type="button"
      class="merchant-mobile-menu-card"
      data-menu="mall-payment-copy">
      <span class="merchant-mobile-menu-icon">&#128279;</span>
      <strong>고객 주문조회 링크</strong>
    </button>
    <button type="button"
      class="merchant-mobile-menu-card"
      data-menu="mall-cancel-copy">
      <span class="merchant-mobile-menu-icon">&#128203;</span>
      <strong>취소관리 링크 복사</strong>
    </button>
    <button type="button"
      class="merchant-mobile-menu-card"
      data-menu="mall-orders">
      <span class="merchant-mobile-menu-icon">&#128230;</span>
      <strong>쇼핑몰 주문관리</strong>
      <small>상품 및 배송정보</small>
    </button>
  `

} else if (isManualPayment) {

  merchantHomeMenu = `
    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="ocr-payment"
      style="grid-column: 1 / -1;"
    >
      <span class="merchant-mobile-menu-icon">📷</span>
      <strong>OCR 카드결제</strong>
      <small>카메라 자동 인식</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="manual-payment"
    >
      <span class="merchant-mobile-menu-icon">💳</span>
      <strong>수기결제</strong>
      <small>카드정보 직접 입력</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="sms-payment"
    >
      <span class="merchant-mobile-menu-icon">📨</span>
      <strong>SMS결제</strong>
      <small>결제링크 문자 발송</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="cash-receipt"
    >
      <span class="merchant-mobile-menu-icon">🧾</span>
      <strong>현금영수증</strong>
      <small>현금영수증 발급</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="cash-history"
    >
      <span class="merchant-mobile-menu-icon">📄</span>
      <strong>현금영수증내역</strong>
      <small>승인 및 취소내역</small>
    </button>

    <button
  type="button"
  class="merchant-mobile-menu-card"
  data-menu="orders"
  style="grid-column: 1 / -1;"
>
  <span class="merchant-mobile-menu-icon">📋</span>
  <strong>주문관리</strong>
  <small>주문 및 결제내역 관리</small>
</button>
  `

} else if (isTableOrder) {

  merchantHomeMenu = `
    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="orders"
    >
      <span class="merchant-mobile-menu-icon">📋</span>
      <strong>주문관리</strong>
      <small>테이블 주문 및 결제내역</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="products"
    >
      <span class="merchant-mobile-menu-icon">🛍️</span>
      <strong>상품관리</strong>
      <small>메뉴 등록 및 수정</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="tables"
    >
      <span class="merchant-mobile-menu-icon">🍽️</span>
      <strong>테이블관리</strong>
      <small>테이블 등록 및 QR · NFC 관리</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="card"
    >
      <span class="merchant-mobile-menu-icon">💳</span>
      <strong>카드결제</strong>
      <small>카드 결제 관리</small>
    </button>
  `


} else if (isNormalStore) {

    merchantHomeMenu = `
    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="card"
    >
      <span class="merchant-mobile-menu-icon">💳</span>
      <strong>카드결제</strong>
      <small>OCR · 수기 · 현금영수증</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="orders"
    >
      <span class="merchant-mobile-menu-icon">📋</span>
      <strong>주문관리</strong>
      <small>주문 및 결제내역 관리</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="products"
    >
      <span class="merchant-mobile-menu-icon">🛍️</span>
      <strong>상품관리</strong>
      <small>상품 등록 및 수정</small>
    </button>

    <button
      type="button"
      class="merchant-mobile-menu-card"
      data-menu="qr"
    >
      <span class="merchant-mobile-menu-icon">📱</span>
      <strong>QR관리</strong>
      <small>가맹점 QR 확인 및 관리</small>
    </button>
  `

  } else if (isAcademy) {

    merchantHomeMenu = `
      <button type="button" class="merchant-mobile-menu-card" data-menu="members">
        <span class="merchant-mobile-menu-icon">👥</span>
        <strong>회원관리</strong>
        <small>회원 등록 및 관리</small>
      </button>

      <button type="button" class="merchant-mobile-menu-card" data-menu="billings">
        <span class="merchant-mobile-menu-icon">🧾</span>
        <strong>청구관리</strong>
        <small>청구 및 납부 관리</small>
      </button>

      <button type="button" class="merchant-mobile-menu-card" data-menu="academy-card">
        <span class="merchant-mobile-menu-icon">💳</span>
        <strong>수기결제</strong>
<small>일괄 수기결제</small>
      </button>


      <button type="button" class="merchant-mobile-menu-card" data-menu="sms-payment">
        <span class="merchant-mobile-menu-icon">📨</span>
        <strong>SMS결제</strong>
        <small>문자 · 카카오톡 결제요청</small>
      </button>

      <button type="button" class="merchant-mobile-menu-card" data-menu="academy-payments" style="grid-column:1 / -1">
        <span class="merchant-mobile-menu-icon">📋</span>
        <strong>결제내역</strong>
        <small>결제 및 취소내역</small>
      </button>
    `

  } else if (isBeauty) {

    merchantHomeMenu = `
      <button type="button" class="merchant-mobile-menu-card" data-menu="beauty-orders">
        <span class="merchant-mobile-menu-icon">📋</span>
        <strong>주문관리</strong>
        <small>예약 및 결제내역</small>
      </button>

      <button type="button" class="merchant-mobile-menu-card" data-menu="beauty-staff">
        <span class="merchant-mobile-menu-icon">👤</span>
        <strong>직원관리</strong>
        <small>직원 및 서비스 관리</small>
      </button>

      <button type="button" class="merchant-mobile-menu-card" data-menu="beauty-products">
        <span class="merchant-mobile-menu-icon">✂️</span>
        <strong>서비스관리</strong>
        <small>서비스 등록 및 수정</small>
      </button>

      <button type="button" class="merchant-mobile-menu-card" data-menu="beauty-hours">
        <span class="merchant-mobile-menu-icon">🕒</span>
        <strong>영업시간</strong>
        <small>영업시간 및 스케줄</small>
      </button>

      <button type="button" class="merchant-mobile-menu-card" data-menu="qr">
        <span class="merchant-mobile-menu-icon">📱</span>
        <strong>PICK QR</strong>
        <small>가맹점 QR 확인 및 관리</small>
      </button>

      <button type="button" class="merchant-mobile-menu-card" data-menu="card">
        <span class="merchant-mobile-menu-icon">💳</span>
        <strong>카드결제</strong>
        <small>카드 결제 관리</small>
      </button>
    `

  } else if (isHotel) {

    app.innerHTML = `
      <div class="merchant-mobile-home">

        <header class="merchant-mobile-header">

          <div>

            <div class="merchant-mobile-brand">
              NXG PICK
            </div>

            <div class="merchant-mobile-store">
              ${nxgMerchantStoreHeading(merchantName)}
            </div>

          </div>


          <button
            id="hotel-admin-mobile-logout"
            class="merchant-mobile-logout"
            type="button"
          >
            로그아웃
          </button>

        </header>


        <main
          class="merchant-mobile-content"
          style="
            max-width:760px;
            margin:0 auto;
          "
        >

          <section
            style="
              margin-top:34px;
              background:#ffffff;
              border:1px solid #dbe3ee;
              border-radius:18px;
              padding:34px 28px;
              text-align:center;
              box-shadow:0 8px 24px rgba(15,35,60,0.05);
            "
          >

            <div
              style="
                display:inline-flex;
                align-items:center;
                justify-content:center;
                padding:7px 13px;
                border-radius:999px;
                background:#eef4fb;
                color:#174981;
                font-size:13px;
                font-weight:800;
                margin-bottom:18px;
              "
            >
              호텔 관리자 계정
            </div>


            <h1
              style="
                margin:0;
                font-size:27px;
                font-weight:900;
                color:#0b2342;
              "
            >
              ${merchantName}
            </h1>


            <p
              style="
                margin:20px 0 0;
                font-size:17px;
                font-weight:800;
                color:#172033;
                line-height:1.7;
              "
            >
              호텔 모바일 서비스는<br>
              직원 전용 서비스입니다.
            </p>


            <p
              style="
                margin:14px 0 0;
                font-size:14px;
                color:#667085;
                line-height:1.8;
              "
            >
              상품관리, 객실관리, 직원관리 등<br>
              호텔 관리 기능은 PC 관리자에서 이용해주세요.
            </p>


            <div
              style="
                margin-top:26px;
                padding:18px;
                border-radius:12px;
                background:#f7f9fc;
                text-align:left;
                line-height:1.8;
                font-size:14px;
                color:#475467;
              "
            >
              <strong
                style="
                  display:block;
                  margin-bottom:5px;
                  color:#172033;
                "
              >
                직원 모바일 사용방법
              </strong>

              PC 관리자 → 직원관리에서 직원 계정을 등록한 후,
              직원별 아이디로 모바일에 로그인하면 객실 주문을
              접수하고 처리할 수 있습니다.
            </div>


            <button
              id="hotel-admin-open-pc"
              type="button"
              style="
                width:100%;
                margin-top:24px;
                padding:15px;
                border:0;
                border-radius:10px;
                background:#174981;
                color:#ffffff;
                font-size:15px;
                font-weight:800;
                cursor:pointer;
              "
            >
              PC 관리자 페이지 열기
            </button>


            <button
              id="hotel-admin-other-login"
              type="button"
              style="
                width:100%;
                margin-top:10px;
                padding:15px;
                border:1px solid #d0d7e2;
                border-radius:10px;
                background:#ffffff;
                color:#172033;
                font-size:15px;
                font-weight:800;
                cursor:pointer;
              "
            >
              다른 계정으로 로그인
            </button>

          </section>

        </main>

      </div>
    `


    document
      .querySelector(
        '#hotel-admin-open-pc'
      )
      ?.addEventListener(
        'click',
        () => {

          location.href =
            '/merchant-admin'

        }
      )


    const hotelAdminLogout = async () => {

      try {
          await nxgClearNativeSession()
        } catch (error) {
          console.error('로그아웃 인증정보 삭제 실패:', error)
          alert('인증정보 삭제에 실패했습니다. 다시 시도해 주세요.')
          return
        }
        clearMerchantServerSession()

      merchantLoginKeys.forEach(
        (key) => {

          sessionStorage.removeItem(
            key
          )

          localStorage.removeItem(
            key
          )

        }
      )


      location.replace(
        '/merchant-app'
      )
    }


    document
      .querySelector(
        '#hotel-admin-other-login'
      )
      ?.addEventListener(
        'click',
        hotelAdminLogout
      )


    document
      .querySelector(
        '#hotel-admin-mobile-logout'
      )
      ?.addEventListener(
        'click',
        hotelAdminLogout
      )


    return
  }

  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>
          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>
        </div>

        <button
          id="merchant-mobile-logout"
          class="merchant-mobile-logout"
          type="button"
        >
          로그아웃
        </button>

      </header>


      <main class="merchant-mobile-content">

                ${
                  (isNormalStore || isManualPayment)
            ? `
              <section class="merchant-mobile-welcome merchant-mobile-qr-welcome">

                <div class="merchant-mobile-qr-guide">

                  <div class="merchant-mobile-qr-guide-title">
                    휴대폰으로<br>
                    촬영 해주세요.
                  </div>

                  <div class="merchant-mobile-qr-guide-type">
                    (${merchantType})
                  </div>

                </div>

                <div
                  id="merchant-home-qr"
                  class="merchant-home-qr"
                ></div>

              </section>
           `
  : (isManualPayment || isAcademy)
    ? ''
    : `
      <section class="merchant-mobile-welcome">

                <div class="merchant-mobile-welcome-label">
                  가맹점 모바일
                </div>

                <h1>
                  ${merchantName}
                </h1>

                <div class="merchant-mobile-type">
                  ${merchantType}
                </div>

              </section>
            `
        }


                <section class="merchant-mobile-menu">
          ${merchantHomeMenu}
        </section>

        <section
  style="
    margin-top:16px;
  "
>
  <button
    id="merchant-mobile-password-open"
    type="button"
    style="
      width:100%;
      height:50px;
      border:1px solid #d7e0eb;
      border-radius:12px;
      background:#ffffff;
      color:#172033;
      font-size:15px;
      font-weight:800;
      cursor:pointer;
    "
  >
    🔒 비밀번호 변경
  </button>
  <button id="merchant-mobile-cancel-pin-open" type="button" style="width:100%;height:46px;margin-top:8px;border:1px solid #d7e0eb;border-radius:12px;background:#ffffff;color:#172033;font-weight:800;">🔒 취소 비밀번호 변경</button>
</section>

      </main>

    </div>
  `


  /* NXG_PHONE_SETTINGS_V1 */
  const passwordButton =
    app.querySelector<HTMLButtonElement>(
      '#merchant-mobile-password-open'
    );

  const cancelPinButton =
    app.querySelector<HTMLButtonElement>(
      '#merchant-mobile-cancel-pin-open'
    );

  if (
    passwordButton &&
    cancelPinButton &&
    passwordButton.parentElement === cancelPinButton.parentElement
  ) {
    const section = passwordButton.parentElement!;

    section.style.display = 'grid';
    section.style.gridTemplateColumns =
      'repeat(2, minmax(0, 1fr))';
    section.style.gap = '8px';

    for (const button of [passwordButton, cancelPinButton]) {
      button.style.height = '46px';
      button.style.marginTop = '0';
      button.style.minWidth = '0';
      button.style.padding = '4px';
      button.style.fontSize = 'clamp(11px, 3.5vw, 14px)';
      button.style.whiteSpace = 'normal';
    }
  }

  if (
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('NxgPhoneSettings')
  ) {
    const menu =
      app.querySelector<HTMLElement>('.merchant-mobile-menu');

    if (menu) {
      const settings = registerPlugin<{
        open(): Promise<void>
        addListener(
          event: string,
          callback: () => void
        ): Promise<unknown>
      }>('NxgPhoneSettings');

      void settings.addListener(
        'testRequested',
        () => {
          void nxgTestPush(nxgCancelHeaders).catch(() => {
            console.warn('NXG push test failed');
          });
        }
      ).catch(() => {});

      const button = document.createElement('button');

      button.type = 'button';
      button.id = 'nxg-phone-settings';

      if (isManualPayment) {
        const orders = menu.querySelector<HTMLElement>(
          '[data-menu="orders"]'
        );

        if (orders) orders.style.gridColumn = 'auto';

        button.className = 'merchant-mobile-menu-card';
        button.innerHTML =
  '<span class="merchant-mobile-menu-icon">⚙️</span>' +
  '<strong>휴대폰 설정</strong>' +
  '<small>알림 및 필수 권한 설정</small>';

        if (orders) orders.after(button);
        else menu.append(button);

      } else {
        button.textContent = '⚙️ 휴대폰 설정';

        button.style.cssText =
          'width:100%;height:46px;margin-top:12px;' +
          'border:1px solid #d7e0eb;border-radius:12px;' +
          'background:#fff;color:#17365d;' +
          'font-size:15px;font-weight:800;';

        menu.after(button);
      }

      button.addEventListener('click', () => {
        void settings.open().catch(() => {
          alert('휴대폰 설정을 열지 못했습니다.');
        });
      });
    }
  }

  if (isNormalStore || isManualPayment) {

    const homeQrBox =
      document.querySelector<HTMLDivElement>(
        '#merchant-home-qr'
      )

    const homeQrUrl =
      'https://nxgsoft.co.kr/pay/?merchant_id=' +
      merchantId

    if (homeQrBox) {

      QRCode.toCanvas(
        homeQrUrl,
        {
          width: 500,
          margin: 1
        },
        (
          error,
          canvas
        ) => {

          if (error) {
            console.error(
              '홈 QR 생성 실패',
              error
            )
            return
          }

          canvas.className =
            'merchant-home-qr-canvas'

          homeQrBox.replaceChildren(
            canvas
          )

        }
      )

    }

  }

  document
    .querySelector(
      '#merchant-mobile-logout'
    )
    ?.addEventListener(
      'click',
      async () => {
    
        try {
          await nxgClearNativeSession()
        } catch (error) {
          console.error('로그아웃 인증정보 삭제 실패:', error)
          alert('인증정보 삭제에 실패했습니다. 다시 시도해 주세요.')
          return
        }
        clearMerchantServerSession()
    
        merchantLoginKeys.forEach(
          (key) => {

            sessionStorage.removeItem(key)
            localStorage.removeItem(key)

          }
        )

        location.replace(
          '/merchant-app'
        )

      }
    )

    document.addEventListener(
    'click',
    (event) => {
      if (location.pathname !== '/merchant-app/home') return

      const target = event.target

      if (
        !(target instanceof Element) ||
        !target.closest('#merchant-mobile-password-open')
      ) return


      document
        .querySelector(
          '#merchant-mobile-password-modal'
        )
        ?.remove()


      document.body.insertAdjacentHTML(
        'beforeend',
        `
          <div
            id="merchant-mobile-password-modal"
            style="
              position:fixed;
              inset:0;
              z-index:99999;
              display:flex;
              align-items:center;
              justify-content:center;
              padding:20px;
              background:rgba(0,0,0,0.45);
              box-sizing:border-box;
            "
          >

            <div
              style="
                width:100%;
                max-width:420px;
                padding:24px;
                border-radius:16px;
                background:#ffffff;
                box-sizing:border-box;
              "
            >

              <h2
                style="
                  margin:0 0 22px;
                  font-size:21px;
                "
              >
                🔒 비밀번호 변경
              </h2>


              <label
                style="
                  display:block;
                  margin-bottom:7px;
                  font-weight:700;
                "
              >
                현재 비밀번호
              </label>

              <input
                id="merchant-mobile-current-password"
                type="password"
                autocomplete="current-password"
                style="
                  width:100%;
                  height:46px;
                  padding:0 12px;
                  margin-bottom:16px;
                  border:1px solid #d7e0eb;
                  border-radius:10px;
                  box-sizing:border-box;
                "
              >


              <label
                style="
                  display:block;
                  margin-bottom:7px;
                  font-weight:700;
                "
              >
                새 비밀번호
              </label>

              <input
                id="merchant-mobile-new-password"
                type="password"
                autocomplete="new-password"
                placeholder="영문/숫자 포함 8자리 이상"
                style="
                  width:100%;
                  height:46px;
                  padding:0 12px;
                  margin-bottom:16px;
                  border:1px solid #d7e0eb;
                  border-radius:10px;
                  box-sizing:border-box;
                "
              >


              <label
                style="
                  display:block;
                  margin-bottom:7px;
                  font-weight:700;
                "
              >
                새 비밀번호 확인
              </label>

              <input
                id="merchant-mobile-new-password-confirm"
                type="password"
                autocomplete="new-password"
                style="
                  width:100%;
                  height:46px;
                  padding:0 12px;
                  margin-bottom:20px;
                  border:1px solid #d7e0eb;
                  border-radius:10px;
                  box-sizing:border-box;
                "
              >


              <div
                style="
                  display:grid;
                  grid-template-columns:1fr 1fr;
                  gap:8px;
                "
              >

                <button
                  id="merchant-mobile-password-save"
                  type="button"
                  style="
                    height:46px;
                    border:0;
                    border-radius:10px;
                    background:#174981;
                    color:#ffffff;
                    font-weight:800;
                    cursor:pointer;
                  "
                >
                  변경
                </button>


                <button
                  id="merchant-mobile-password-cancel"
                  type="button"
                  style="
                    height:46px;
                    border:1px solid #d7e0eb;
                    border-radius:10px;
                    background:#ffffff;
                    font-weight:800;
                    cursor:pointer;
                  "
                >
                  취소
                </button>

              </div>

            </div>

          </div>
        `
      )


      document
        .querySelector(
          '#merchant-mobile-password-cancel'
        )
        ?.addEventListener(
          'click',
          () => {

            document
              .querySelector(
                '#merchant-mobile-password-modal'
              )
              ?.remove()

          }
        )


      document
        .querySelector(
          '#merchant-mobile-password-save'
        )
        ?.addEventListener(
          'click',
          async () => {

            const currentPassword =
              (
                document.querySelector<HTMLInputElement>(
                  '#merchant-mobile-current-password'
                )?.value || ''
              ).trim()


            const newPassword =
              (
                document.querySelector<HTMLInputElement>(
                  '#merchant-mobile-new-password'
                )?.value || ''
              ).trim()


            const newPasswordConfirm =
              (
                document.querySelector<HTMLInputElement>(
                  '#merchant-mobile-new-password-confirm'
                )?.value || ''
              ).trim()


            if (
              !currentPassword ||
              !newPassword ||
              !newPasswordConfirm
            ) {

              alert(
                '비밀번호를 모두 입력해주세요.'
              )

              return
            }


            if (
              newPassword.length < 8
            ) {

              alert(
                '새 비밀번호는 8자리 이상 입력해주세요.'
              )

              return
            }


            if (
              !/[A-Za-z]/.test(
                newPassword
              ) ||
              !/[0-9]/.test(
                newPassword
              )
            ) {

              alert(
                '새 비밀번호는 영문과 숫자를 모두 포함해주세요.'
              )

              return
            }


            if (
              newPassword !==
              newPasswordConfirm
            ) {

              alert(
                '새 비밀번호 확인이 일치하지 않습니다.'
              )

              return
            }


            if (
              currentPassword ===
              newPassword
            ) {

              alert(
                '현재 비밀번호와 다른 비밀번호를 입력해주세요.'
              )

              return
            }


            const saveButton =
  document.querySelector<HTMLButtonElement>(
    '#merchant-mobile-password-save'
  )

if (saveButton?.disabled) return
if (saveButton) saveButton.disabled = true

try {
  const passwordResponse = await fetch(
    nxgCancelUrl('/api/merchant-password-change'),
    {
      method: 'POST',
      credentials: (window as any).Capacitor?.isNativePlatform?.()
        ? 'omit'
        : 'include',
      headers: {
        ...(await nxgCancelHeaders()),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        currentPassword,
        newPassword
      })
    }
  )

  const passwordResult =
    await passwordResponse.json().catch(() => null)

  if (!passwordResponse.ok || !passwordResult?.success) {
    alert(
      passwordResult?.message ||
      '비밀번호 변경에 실패했습니다.'
    )
    return
  }

  alert('비밀번호가 변경되었습니다.')

  document.querySelector(
    '#merchant-mobile-password-modal'
  )?.remove()

} catch (error) {
  alert(
    '비밀번호 변경 요청을 확인하지 못했습니다. 로그인 상태와 인터넷 연결을 확인해 주세요.'
  )
} finally {
  if (saveButton) saveButton.disabled = false
}

          }
        )

    }
  )
  
    document
    .querySelector(
      '.merchant-mobile-menu'
    )
    ?.addEventListener(
      'click',
      (event) => {

        const button =
          (
            event.target as HTMLElement
          ).closest<HTMLButtonElement>(
            '[data-menu]'
          )

        if (!button) {
          return
        }

        const menu =
          button.dataset.menu || ''


        
        if (menu === 'mall-orders') {
          void openNxgMallOrders(nxgCancelHeaders)
          return
        }

        if (menu === 'mall-payment-copy') {
          const link = 'https://app.nxgsoft.co.kr/mall-checkout?merchant_id=' + merchantId

          void (async () => {
            try {
              await navigator.clipboard.writeText(link)
              alert('결제주소가 복사되었습니다.')
            } catch {
              alert(link)
            }
          })()

          return
        }

        if (menu === 'mall-cancel-copy') {
          void navigator.clipboard.writeText('https://app.nxgsoft.co.kr/merchant-login')
            .then(() => alert('취소관리 주소가 복사되었습니다.'))
            .catch(() => alert('https://app.nxgsoft.co.kr/merchant-login'))
          return
        }



          const menuRoutes:
          Record<string, string> = {
        
            
            'ocr-payment':
              '/merchant-app/card/ocr',

            'manual-payment':
              '/merchant-app/card/manual',
        
            'sms-payment':
              '/merchant-app/card/sms',
        
            'cash-receipt':
              '/merchant-app/card/cash',
        
            'cash-history':
              '/merchant-app/card/cash-history',
        
            orders:
              '/merchant-app/orders',
        
              products:
              '/merchant-app/products',
            
            tables:
              '/merchant-app/tables',
            
            qr:
              '/merchant-app/qr',

            card:
              '/merchant-app/card',


              members:
              '/merchant-app/academy/members',
            
            billings:
              '/merchant-app/academy/billings',
            
            'academy-card':
              '/merchant-app/academy/batch',
            
            'academy-payments':
              '/merchant-app/academy/payments',


            'beauty-orders':
              '/merchant-app/beauty/orders',

            'beauty-staff':
              '/merchant-app/beauty/staff',

            'beauty-products':
              '/merchant-app/beauty/products',

            'beauty-hours':
              '/merchant-app/beauty/hours',


            'hotel-orders':
              '/merchant-app/hotel/orders',

            'hotel-products':
              '/merchant-app/hotel/products',

            'hotel-rooms':
              '/merchant-app/hotel/rooms',

            'hotel-preview':
              '/merchant-app/hotel/preview'
          }


        const targetRoute =
          menuRoutes[menu]


        if (!targetRoute) {
          return
        }


        location.href =
          targetRoute
      }
    )
  }

 
/* =========================================
   모바일 주문관리
========================================= */

let merchantOrdersAutoRefreshTimer: number | null = null

let merchantOrderVoiceState: {
  merchantId: number
  orderMessage: string
  callMessage: string
  revision: number
} | null = null

async function renderMerchantOrders(latestRows?: any[]): Promise<{ enabled: boolean; orderMessage: string } | undefined> {

  if (merchantOrdersAutoRefreshTimer !== null) {
    window.clearInterval(merchantOrdersAutoRefreshTimer)
    merchantOrdersAutoRefreshTimer = null
  }

    const merchantIdText =
      sessionStorage.getItem(
        'login_merchant_id'
      ) ||
      localStorage.getItem(
        'login_merchant_id'
      )
  
    if (!merchantIdText) {
      location.replace(
        '/merchant-app'
      )
      return
    }
  
    const merchantId =
      Number(merchantIdText)

      const isTableOrderOrders =
  (
    sessionStorage.getItem('login_merchant_type') ||
    localStorage.getItem('login_merchant_type') ||
    ''
  ) === '테이블오더'
  
    const merchantName =
      sessionStorage.getItem(
        'login_merchant_name'
      ) ||
      localStorage.getItem(
        'login_merchant_name'
      ) ||
      '가맹점'
  
  
    const params =
      new URLSearchParams(
        location.search
      )
  
  
    const getKoreaDate = (
      date: Date
    ) => {
  
      return new Intl.DateTimeFormat(
        'en-CA',
        {
          timeZone: 'Asia/Seoul',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }
      ).format(date)
    }
  
  
    const todayDate =
  getKoreaDate(new Date())

const startDate =
  params.get('start') ||
  todayDate

const endDate =
  params.get('end') ||
  todayDate
  
  
  const startIso =
  new Date(
    startDate +
    'T00:00:00+09:00'
  ).toISOString()

const endIso =
  new Date(
    endDate +
    'T23:59:59.999+09:00'
  ).toISOString()
  
  
    app.innerHTML = `
      <div class="merchant-mobile-home">
  
        <header class="merchant-mobile-header">
  
          <div>
            <div class="merchant-mobile-brand">
              NXG PICK
            </div>
  
            <div class="merchant-mobile-store">
              ${nxgMerchantStoreHeading(merchantName)}
            </div>
          </div>
  
          <button
            id="mobile-order-home"
            class="merchant-mobile-logout"
            type="button"
          >
            홈
          </button>
  
        </header>
  
  
        <main class="merchant-mobile-content">
  
          <div class="merchant-mobile-page-title">
            <h1>주문관리</h1>
  
            <span>
              주문접수
            </span>
          </div>
  
  
          <div class="merchant-mobile-date-nav">

  <button
    id="mobile-order-prev"
    type="button"
  >
    이전
  </button>

  <button
    id="mobile-order-today"
    type="button"
  >
    오늘
  </button>

  <button
    id="mobile-order-next"
    type="button"
  >
    다음
  </button>

  <button
    id="mobile-order-month"
    type="button"
  >
    당월
  </button>

</div>


<div class="merchant-mobile-date-range">

  <div>
    <label>시작일</label>

    <input
      id="mobile-order-start-date"
      type="date"
      value="${startDate}"
    >
  </div>

  <div>
    <label>종료일</label>

    <input
      id="mobile-order-end-date"
      type="date"
      value="${endDate}"
    >
  </div>
</div>

          <div
            id="mobile-order-summary"
            class="merchant-mobile-order-summary"
          >
            주문을 불러오는 중입니다.
          </div>
  
          <div class="merchant-mobile-order-filter">

  <button type="button" data-status="전체">
    전체
  </button>

  <button type="button" data-status="접수">
    접수
  </button>

  <button type="button" data-status="완료">
    완료
  </button>

  <button type="button" data-status="취소요청">
    취소요청
  </button>

  <button type="button" data-status="취소완료">
    취소완료
  </button>

</div>
  
          <div
            id="mobile-order-list"
            class="merchant-mobile-order-list"
          ></div>

          <div
  id="mobile-order-pagination"
  class="merchant-mobile-order-pagination"
></div>
  
        </main>
  
      </div>
    `
  
    // 테이블오더 모바일 신규 주문 음성 설정

    document
      .querySelector(
        '#mobile-order-home'
      )
      ?.addEventListener(
        'click',
        () => {
          location.href =
            '/merchant-app/home'
        }
      )
  
  
      const moveDateRange = (
        amount: number
      ) => {
      
        const start =
          new Date(
            startDate +
            'T00:00:00+09:00'
          )
      
        const end =
          new Date(
            endDate +
            'T00:00:00+09:00'
          )
      
        start.setDate(
          start.getDate() + amount
        )
      
        end.setDate(
          end.getDate() + amount
        )
      
        location.href =
          '/merchant-app/orders?start=' +
          getKoreaDate(start) +
          '&end=' +
          getKoreaDate(end)
      }
      
      
      document
        .querySelector(
          '#mobile-order-prev'
        )
        ?.addEventListener(
          'click',
          () => {
            moveDateRange(-1)
          }
        )
      
      
      document
        .querySelector(
          '#mobile-order-today'
        )
        ?.addEventListener(
          'click',
          () => {
      
            const today =
              getKoreaDate(
                new Date()
              )
      
            location.href =
              '/merchant-app/orders?start=' +
              today +
              '&end=' +
              today
          }
        )
      
      
      document
        .querySelector(
          '#mobile-order-next'
        )
        ?.addEventListener(
          'click',
          () => {
            moveDateRange(1)
          }
        )
      
      
      document
        .querySelector(
          '#mobile-order-month'
        )
        ?.addEventListener(
          'click',
          () => {
      
            const today =
              getKoreaDate(
                new Date()
              )
      
            const monthStart =
              today.slice(0, 7) +
              '-01'
      
            location.href =
              '/merchant-app/orders?start=' +
              monthStart +
              '&end=' +
              today
          }
        )
      
      
      const autoSearchOrderDate = () => {
      
        const startInput =
          document.querySelector<HTMLInputElement>(
            '#mobile-order-start-date'
          )
      
        const endInput =
          document.querySelector<HTMLInputElement>(
            '#mobile-order-end-date'
          )
      
        const selectedStart =
          startInput?.value || ''
      
        const selectedEnd =
          endInput?.value || ''
      
        if (
          !selectedStart ||
          !selectedEnd
        ) {
          return
        }
      
        if (
          selectedStart >
          selectedEnd
        ) {
          return
        }
      
        location.href =
          '/merchant-app/orders?start=' +
          selectedStart +
          '&end=' +
          selectedEnd
      }
      
      
      document
        .querySelector(
          '#mobile-order-start-date'
        )
        ?.addEventListener(
          'change',
          autoSearchOrderDate
        )
      
      
        document
        .querySelector(
          '#mobile-order-end-date'
        )
        ?.addEventListener(
          'change',
          autoSearchOrderDate
        )

        const [
          orderResult,
          merchantResult,
          paymentResult,
          settlementPaymentResult,
          holidayResult
        ] =
          await Promise.all([
        
            latestRows !== undefined
              ? Promise.resolve({ data: latestRows, error: null })
              : supabase
              .from('orders')
              .select('*')
              .eq(
                'merchant_id',
                merchantId
              )
              .gte(
                'created_at',
                startIso
              )
              .lte(
                'created_at',
                endIso
              )
              .order(
                'created_at',
                {
                  ascending: false
                }
              ),
        
            supabase
              .from('merchants')
              .select(`
                voice_enabled,
                call_message,
                merchant_name,
                owner_name,
                business_number,
                corporate_number,
                phone,
                address,
                address_detail,
                toss_mid,
                korpay_mid,
                settlement_cycle
              `)
              .eq(
                'id',
                merchantId
              )
              .maybeSingle(),
        
            supabase
              .from('payments')
              .select(`
                id,
                order_id,
                payment_key,
                amount,
                settlement_amount,
                approval_number,
                nxg_event_allocation_id,
                nxg_event_shared_approval_number,
                card_number,
                card_company,
                installment_months,
                sender_name,
                pg_company,
                approved_at,
                created_at,
                status,
                canceled_at
              `)
              .eq(
                'merchant_id',
                merchantId
              )
              .gte(
                'created_at',
                startIso
              )
              .lte(
                'created_at',
                endIso
              ),
        
            supabase
              .from('payments')
              .select(`
                settlement_amount,
                approved_at,
                created_at,
                status,
                payout_status
              `)
              .eq(
                'merchant_id',
                merchantId
              ),
        
            supabase
              .from('holidays')
              .select(
                'holiday_date'
              )
        
          ])
  
  
    const orderList =
      document.querySelector<HTMLDivElement>(
        '#mobile-order-list'
      )
  
    const summary =
      document.querySelector<HTMLDivElement>(
        '#mobile-order-summary'
      )
  
    if (!orderList || !summary) {
      return
    }
  
  
    if (orderResult.error) {
  
      summary.textContent =
        '주문 조회 실패'
  
      orderList.innerHTML = `
        <div class="merchant-mobile-order-empty">
          ${orderResult.error.message}
        </div>
      `
  
      return
    }
  
  
    const orders =
  orderResult.data || []


const selectedStatus =
  params.get('status') ||
  '전체'


const requestedPage =
  Math.max(
    1,
    Number(
      params.get('page') || 1
    )
  )


const pageSize =
  Math.max(
    1,
    Number(
      params.get('size') || 10
    )
  )


const getOrderStatus = (
  order: any
) => {

  if (
    order.cancel_status ===
    '취소요청'
  ) {
    return '취소요청'
  }

  if (
    order.order_status ===
    '취소완료' ||
    order.cancel_status ===
    '취소완료'
  ) {
    return '취소완료'
  }

  if (
    order.order_status ===
    '완료'
  ) {
    return '완료'
  }

  return '접수'
}


const baseFilteredOrders =
  selectedStatus === '전체'
    ? orders
    : orders.filter(
        (order: any) =>
          getOrderStatus(order) === selectedStatus
      )

const orderMerchantType =
  sessionStorage.getItem('login_merchant_type') ||
  localStorage.getItem('login_merchant_type') || ''

const useOrderSorting =
  orderMerchantType === '일반매장' ||
  orderMerchantType === '테이블오더'

const filteredOrders = useOrderSorting
  ? [...baseFilteredOrders].sort((a: any, b: any) => {
      const aDone = ['완료', '취소완료'].includes(getOrderStatus(a))
      const bDone = ['완료', '취소완료'].includes(getOrderStatus(b))

      if (aDone !== bDone) {
        return Number(aDone) - Number(bDone)
      }

      return (
        new Date(a.created_at).getTime() -
        new Date(b.created_at).getTime()
      ) || (Number(a.id) - Number(b.id))
    })
  : baseFilteredOrders

const totalPages =
  Math.max(
    1,
    Math.ceil(
      filteredOrders.length /
      pageSize
    )
  )


const currentPage =
  Math.min(
    requestedPage,
    totalPages
  )


const pageOrders =
  filteredOrders.slice(
    (currentPage - 1) *
      pageSize,

    currentPage *
      pageSize
  )


const merchantSetting =
  merchantResult.data

const orderVoiceSupported = [
  '일반매장', '수기결제', '테이블오더'
].includes(orderMerchantType)

const orderVoiceKey = isTableOrderOrders
  ? 'nxg_table_order_voice_' + merchantId
  : 'nxg_order_voice_' + merchantId


if (!merchantOrderVoiceState ||
    merchantOrderVoiceState.merchantId !== merchantId) {

  merchantOrderVoiceState = {
    merchantId,
    orderMessage: '새 주문이 접수되었습니다.',
    callMessage: '주문이 준비되었습니다.',
    revision: 0
  }
}

const voiceState = merchantOrderVoiceState
let voiceSettingAvailable = false

if (orderVoiceSupported) {
  const revision = voiceState.revision

  const voiceResult = await supabase
    .from('merchants')
    .select('order_message,call_message')
    .eq('id', merchantId)
    .maybeSingle()

  if (!voiceResult.error && voiceResult.data) {
    voiceSettingAvailable = true

    if (voiceState.revision === revision) {
      voiceState.orderMessage =
        String(voiceResult.data.order_message || '').trim() ||
        '새 주문이 접수되었습니다.'

      voiceState.callMessage =
        String(voiceResult.data.call_message || '').trim() ||
        '주문이 준비되었습니다.'
    }
  }
}

const getOrderVoiceEnabled = () => {
  if (!orderVoiceSupported) {
    return merchantSetting?.voice_enabled === true
  }

  const local = localStorage.getItem(orderVoiceKey)

  if (local !== null) return local === '1'

  return isTableOrderOrders
    ? false
    : merchantSetting?.voice_enabled === true
}

if (orderVoiceSupported) {
  const panel = document.createElement('div')
  panel.style.cssText =
    'display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 14px;'

  const makeButton = (label: string) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.style.cssText =
      'flex:1;padding:12px;border:1px solid #d7e0eb;' +
      'border-radius:10px;font-weight:700;cursor:pointer;' +
      'background:#fff;color:#174981;'
    panel.appendChild(button)
    return button
  }

  const preview = async (message: string) => {
    try {
      await nxgSpeak(message)
    } catch (error) {
      console.error('Voice preview failed:', error)
      alert('음성 출력 실패: ' + String(error))
    }
  }

  const toggle = makeButton('')

  const updateToggle = () => {
    const enabled = getOrderVoiceEnabled()

    toggle.textContent = enabled
      ? '🔔 음성 ON'
      : '🔕 음성 OFF'

    toggle.style.background = enabled ? '#174981' : '#64748b'
    toggle.style.color = '#fff'
  }

  updateToggle()

  toggle.addEventListener('click', async () => {
    const enabled = !getOrderVoiceEnabled()

    localStorage.setItem(orderVoiceKey, enabled ? '1' : '0')
    updateToggle()

    if (enabled) {
      await preview(voiceState.orderMessage)
    } else if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  })


  makeButton('⚙️ 음성 설정')
    .addEventListener('click', () => {

      if (!voiceSettingAvailable) {
        alert('음성 설정을 불러오지 못했습니다.')
        return
      }

      if (document.querySelector('#nxg-order-voice-dialog')) return

      const dialog = document.createElement('dialog')
      dialog.id = 'nxg-order-voice-dialog'

      dialog.style.cssText =
        'width:min(92vw,440px);max-height:85vh;overflow:auto;' +
        'box-sizing:border-box;padding:20px;border:1px solid #ddd;' +
        'border-radius:16px;background:#fff;color:#172b4d;'

      dialog.innerHTML =
        '<h2 style="margin:0 0 20px">음성 설정</h2>' +
        '<label>신규 주문 안내 멘트</label>' +
        '<textarea id="nxg-order-message" rows="3"></textarea>' +
        '<button type="button" id="nxg-preview-order">🔊 주문음성 듣기</button>' +
        (isTableOrderOrders ? '' :
          '<label>고객호출 안내 멘트</label>' +
          '<textarea id="nxg-call-message" rows="3"></textarea>' +
          '<button type="button" id="nxg-preview-call">🔊 호출음성 듣기</button>'
        ) +
        '<div style="display:flex;gap:8px;margin-top:16px">' +
        '<button type="button" id="nxg-voice-close">닫기</button>' +
        '<button type="button" id="nxg-voice-save">설정 저장</button>' +
        '</div>'

      dialog.querySelectorAll('textarea').forEach(el => {
        el.style.cssText =
          'width:100%;box-sizing:border-box;padding:12px;' +
          'margin:8px 0;border:1px solid #cbd5e1;' +
          'border-radius:8px;font-size:16px;'
      })

      dialog.querySelectorAll('button').forEach(el => {
        el.style.cssText =
          'width:100%;padding:12px;margin:0 0 14px;' +
          'border:1px solid #d7e0eb;border-radius:8px;' +
          'background:#f1f5f9;color:#174981;font-weight:700;'
      })

      const orderInput = dialog.querySelector<HTMLTextAreaElement>(
        '#nxg-order-message'
      )!

      const callInput = dialog.querySelector<HTMLTextAreaElement>(
        '#nxg-call-message'
      )

      const save = dialog.querySelector<HTMLButtonElement>(
        '#nxg-voice-save'
      )!

      const close = dialog.querySelector<HTMLButtonElement>(
        '#nxg-voice-close'
      )!

      orderInput.value = voiceState.orderMessage

      if (callInput) {
        callInput.value = voiceState.callMessage
      }

      save.style.background = '#174981'
      save.style.color = '#fff'

      dialog.querySelector('#nxg-preview-order')
        ?.addEventListener('click', () => {
          void preview(
            orderInput.value.trim() ||
            '새 주문이 접수되었습니다.'
          )
        })

      dialog.querySelector('#nxg-preview-call')
        ?.addEventListener('click', () => {
          void preview(
            '일 번 고객님 ' +
            (callInput?.value.trim() ||
             '주문이 준비되었습니다.')
          )
        })

      close.addEventListener('click', () => dialog.close())

      dialog.addEventListener('close', () => dialog.remove())

      dialog.addEventListener('cancel', event => {
        if (save.disabled) event.preventDefault()
      })

      save.addEventListener('click', async () => {

        const activeMerchantId = Number(
          sessionStorage.getItem('login_merchant_id') ||
          localStorage.getItem('login_merchant_id')
        )

        if (activeMerchantId !== merchantId ||
            location.pathname !== '/merchant-app/orders') {
          dialog.close()
          return
        }

        save.disabled = true
        close.disabled = true

        try {
          const values: {
            order_message: string
            call_message?: string
          } = {
            order_message: orderInput.value.trim()
          }

          if (callInput) {
            values.call_message = callInput.value.trim()
          }

          const result = await supabase
            .from('merchants')
            .update(values)
            .eq('id', merchantId)
            .select('order_message,call_message')
            .maybeSingle()

          if (result.error || !result.data) {
            throw new Error(
              result.error?.message || 'No saved row'
            )
          }

          voiceState.revision += 1

          voiceState.orderMessage =
            result.data.order_message ||
            '새 주문이 접수되었습니다.'

          voiceState.callMessage =
            result.data.call_message ||
            '주문이 준비되었습니다.'

          dialog.close()
          alert('음성 설정이 저장되었습니다.')

        } catch (error) {
          alert('음성 설정 저장 실패: ' + String(error))
        } finally {
          save.disabled = false
          close.disabled = false
        }
      })

      document.body.appendChild(dialog)
      dialog.showModal()
    })

  document.querySelector('.merchant-mobile-page-title')
    ?.insertAdjacentElement('afterend', panel)
}


  const {
    data: mobileHolidayData
  } =
    await supabase
      .from('holidays')
      .select('holiday_date')
  
  
  const mobileHolidaySet =
    new Set(
      (mobileHolidayData || [])
        .map(
          (holiday: any) =>
            String(
              holiday.holiday_date
            )
        )
    )
  
  
  const isMobileSelectedHoliday =
    startDate === endDate &&
    mobileHolidaySet.has(
      startDate
    )

      const payments =
  paymentResult.data || []


const paidPayments =
  payments.filter(
    (payment: any) =>
      payment.status === 'paid'
  )


const salesTotal =
  paidPayments.reduce(
    (
      sum: number,
      payment: any
    ) =>
      sum +
      Number(
        payment.amount || 0
      ),
    0
  )


  const settlementCycle =
  String(
    merchantResult.data
      ?.settlement_cycle ||
    '1일'
  )


const holidaySet =
  new Set(
    (
      holidayResult.data ||
      []
    ).map(
      (holiday: any) =>
        String(
          holiday.holiday_date
        )
    )
  )


const getSettlementPayoutDate =
  (
    dateText: string
  ) => {

    const payoutDate =
      new Date(dateText)


    const cycleMatch =
      settlementCycle.match(
        /\d+/
      )


    const cycleDays =
      cycleMatch
        ? Number(
            cycleMatch[0]
          )
        : 1


    let addedDays = 0


    while (
      addedDays <
      cycleDays
    ) {

      payoutDate.setDate(
        payoutDate.getDate() + 1
      )


      const dateValue =
        getKoreaDate(
          payoutDate
        )


      const day =
        new Date(
          dateValue +
          'T12:00:00+09:00'
        ).getDay()


      const isWeekend =
        day === 0 ||
        day === 6


      const isHoliday =
        holidaySet.has(
          dateValue
        )


      if (
        isWeekend ||
        isHoliday
      ) {
        continue
      }


      addedDays += 1
    }


    return getKoreaDate(
      payoutDate
    )
  }


const settlementTargetPayments =
  (
    settlementPaymentResult.data ||
    []
  ).filter(
    (payment: any) => {

      if (
        payment.status !==
        'paid'
      ) {
        return false
      }


      const dateText =
        payment.approved_at ||
        payment.created_at


      if (!dateText) {
        return false
      }


      const payoutDate =
        getSettlementPayoutDate(
          dateText
        )


      return (
        payoutDate >=
          startDate &&
        payoutDate <=
          endDate
      )
    }
  )


const settlementTotal =
  settlementTargetPayments.reduce(
    (
      sum: number,
      payment: any
    ) =>
      sum +
      Number(
        payment
          .settlement_amount ||
        0
      ),
    0
  )

  const settlementPaymentDates =
  settlementTargetPayments
    .map(
      (payment: any) => {

        const dateText =
          payment.approved_at ||
          payment.created_at

        if (!dateText) {
          return ''
        }

        return getKoreaDate(
          new Date(dateText)
        )
      }
    )
    .filter(Boolean)
    .sort()


let settlementPaymentDateLabel =
  ''


if (
  settlementPaymentDates.length > 0
) {

  const firstDate =
    settlementPaymentDates[0]

  const lastDate =
    settlementPaymentDates[
      settlementPaymentDates.length - 1
    ]


  const formatShortDate =
    (dateValue: string) => {

      const [
        year,
        month,
        day
      ] =
        dateValue.split('-')

      return (
        year.slice(2) +
        '.' +
        month +
        '.' +
        day
      )
    }


  settlementPaymentDateLabel =
    firstDate === lastDate
      ? formatShortDate(
          firstDate
        )
      : (
          formatShortDate(
            firstDate
          ) +
          '~' +
          formatShortDate(
            lastDate
          )
        )
}

  const receivedCount =
  orders.filter(
    (order: any) =>
      order.order_status === '접수' &&
      order.cancel_status !== '취소요청'
  ).length


const completedCount =
  orders.filter(
    (order: any) =>
      order.order_status === '완료' &&
      order.cancel_status !== '취소요청'
  ).length


const averageAmount =
  orders.length > 0
    ? Math.floor(
        salesTotal /
        orders.length
      )
    : 0


summary.innerHTML = `

  <div class="beauty-mobile-order-summary-grid">

    <div>
      <strong>
        주문수
      </strong>

      <span>
        ${orders.length}건
      </span>
    </div>


    <div>
      <strong>
        접수
      </strong>

      <span>
        ${receivedCount}건
      </span>
    </div>


    <div>
      <strong>
        완료
      </strong>

      <span>
        ${completedCount}건
      </span>
    </div>


    <div>
      <strong>
        매출합계
      </strong>

      <span>
        ${salesTotal.toLocaleString()}원
      </span>
    </div>


    <div>
      <strong>
        평균객단가
      </strong>

      <span>
        ${averageAmount.toLocaleString()}원
      </span>
    </div>


    <div>
  <strong>
    정산예정금액
  </strong>

  <span>
    ${settlementTotal.toLocaleString()}원
  </span>

  <small
  class="beauty-mobile-settlement-wait"
  style="${
    isMobileSelectedHoliday
      ? 'color:#d93025;font-weight:700;'
      : ''
  }"
>
  ${
    isMobileSelectedHoliday
      ? '공휴일'
      : '대기'
  }
</small>

  ${
    settlementTargetPayments.length > 0
      ? `
        <em>
          정산대상 ${settlementTargetPayments.length.toLocaleString()}건${
            settlementPaymentDateLabel
              ? ' · ' +
                settlementPaymentDateLabel +
                ' 결제건'
              : ''
          }
        </em>
      `
      : ''
  }
</div>

  </div>
`
  
  
if (filteredOrders.length === 0) {

    orderList.innerHTML = `
      <div class="merchant-mobile-order-empty">
        주문내역이 없습니다.
      </div>
    `
  
  }
  
  
    pageOrders.forEach(
      (order: any, index: number) => {
  
        const orderNumber =
          order.order_no
            ?.split('-')[1] ||
          order.order_no ||
          index + 1
  
  
        const orderItems =
          Array.isArray(order.items)
            ? order.items
                .map(
                  (item: any) =>
                    (
                      item.name ||
                      item.product_name ||
                      '-'
                    ) +
                    ' x ' +
                    Number(
                      item.quantity || 1
                    )
                )
                .join(', ')
            : '-'

            const servedOrderItemsHtml =
  (
    isTableOrderOrders ||
    (
      sessionStorage.getItem('login_merchant_type') ||
      localStorage.getItem('login_merchant_type')
    ) === '일반매장'
  ) && Array.isArray(order.items)
    ? order.items.map((item: any, itemIndex: number) => {

        const servedIndices =
          Array.isArray(order.served_item_indices)
            ? order.served_item_indices
            : []

        const isServed =
          servedIndices.includes(itemIndex)

        const itemName =
          String(item.name || item.product_name || '-')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;')

        return `
          <span
            class="merchant-served-item"
            data-item-index="${itemIndex}"
            style="
              cursor:pointer;
              text-decoration:${isServed ? 'line-through' : 'none'};
              color:${isServed ? '#9ca3af' : 'inherit'};
            "
          >${itemName} x ${Number(item.quantity || 1)}</span>
        `
      }).join(', ')
    : orderItems
  
            const paymentForOrder =
            payments.find(
              (payment: any) => {
                if (order.nxg_event_allocation_id) return Number(payment.id) === Number(order.payment_id) && payment.nxg_event_allocation_id === order.nxg_event_allocation_id
          
                const paymentOrderId =
                  String(
                    payment.order_id || ''
                  ).replace(
                    /[^a-zA-Z0-9]/g,
                    ''
                  )
          
                  

                const orderPgId =
                  String(
                    order.pg_order_id || ''
                  ).replace(
                    /[^a-zA-Z0-9]/g,
                    ''
                  )
          
                const sameOrderId =
                  paymentOrderId &&
                  orderPgId &&
                  paymentOrderId ===
                    orderPgId
          
                const samePaymentKey =
                  order.payment_key &&
                  payment.payment_key &&
                  String(
                    order.payment_key
                  ) ===
                  String(
                    payment.payment_key
                  )
          
                return Boolean(
                  sameOrderId ||
                  samePaymentKey
                )
              }
            ) 
            
           
  
            const statusText =
            getOrderStatus(order)
  
  
        const card =
          document.createElement(
            'div'
          )
  
        card.className =
          'merchant-mobile-order-card'
  
  
        card.innerHTML = `
  
          <div class="merchant-mobile-order-card-top">
  
            <button
  type="button"
  class="merchant-mobile-receipt-button"
  data-order-id="${order.id}"
>
${
  isTableOrderOrders
    ? (
        order.table_number
          ? 'TABLE ' + order.table_number
          : '테이블번호 미확인'
      )
    : `${orderNumber}번`
}
  <span
    style="
      margin-left:8px;
      font-size:13px;
      font-weight:700;
      color:#6b7280;
    "
  >
    &lt;&lt; 영수증
  </span>
</button>
  
            <span>
              ${Number(
                order.total_amount || 0
              ).toLocaleString()}원
            </span>
  
          </div>
  
  
          <div class="merchant-mobile-order-date">
  
            ${new Date(
              order.created_at
            ).toLocaleString(
              'ko-KR'
            )}
  
          </div>

          <button
  type="button"
  class="merchant-mobile-cancel-open"
  data-order-id="${order.id}"
>
  ${order.nxg_event_allocation_id ? '공동 승인번호' : '승인번호'} ${
    paymentForOrder?.nxg_event_shared_approval_number || paymentForOrder?.approval_number || '-'
  }

  <span
    style="
      margin-left:8px;
      font-size:13px;
      font-weight:700;
      color:#d93025;
    "
  >
    &lt;&lt; 결제취소
  </span>
</button>
  
  
          <div class="merchant-mobile-order-items">

  ${servedOrderItemsHtml}

</div>
  
  
          <div class="merchant-mobile-order-bottom">
  
           <span
  class="merchant-mobile-order-status"
  data-status="${statusText}"
>
  ${statusText}
</span>
  
  
${
  statusText === '취소완료'
    ? ''
    : isTableOrderOrders
      ? (
          statusText === '완료'
            ? ''
            : `
              <button
                type="button"
                class="merchant-mobile-table-complete"
                data-id="${order.id}"
              >
                완료처리
              </button>
            `
        )
      : `
          <button
            type="button"
            class="merchant-mobile-call-button"
            data-id="${order.id}"
            data-number="${orderNumber}"
          >
            ${
              statusText === '완료'
                ? '재호출'
                : '고객호출'
            }
          </button>
        `
}
  
          </div>
        `
  
  
        orderList.appendChild(
          card
        )

        // 일반매장 / 테이블오더 상품별 제공 체크
let servedSavePending = false

card.querySelectorAll<HTMLElement>(
  '.merchant-served-item'
).forEach((itemElement) => {

  itemElement.addEventListener('click', async () => {

    if (servedSavePending) return

    const itemIndex =
      Number(itemElement.dataset.itemIndex)

    if (!Number.isInteger(itemIndex)) return

    const previousIndices: number[] =
      Array.isArray(order.served_item_indices)
        ? [...order.served_item_indices]
        : []

    const nextIndices =
      previousIndices.includes(itemIndex)
        ? previousIndices.filter(
            (index) => index !== itemIndex
          )
        : [...previousIndices, itemIndex]

    servedSavePending = true

    const { data, error } = await supabase
      .from('orders')
      .update({
        served_item_indices: nextIndices
      })
      .eq('id', order.id)
      .eq('merchant_id', merchantId)
      .select('id')

    servedSavePending = false

    if (error || !data?.length) {
      alert(
        '상품 제공 상태 저장 실패: ' +
        (error?.message || '저장 권한을 확인해주세요.')
      )
      return
    }

    order.served_item_indices = nextIndices

    const isServed =
      nextIndices.includes(itemIndex)

    itemElement.style.textDecoration =
      isServed ? 'line-through' : 'none'

    itemElement.style.color =
      isServed ? '#9ca3af' : 'inherit'

  })

})

        const cancelOpenButton =
  card.querySelector<HTMLButtonElement>(
    '.merchant-mobile-cancel-open'
  )

cancelOpenButton
  ?.addEventListener(
    'click',
    () => {

      document
        .querySelector(
          '#merchant-mobile-cancel-modal'
        )
        ?.remove()


      document.body.insertAdjacentHTML(
        'beforeend',
        `
          <div
            id="merchant-mobile-cancel-modal"
            class="merchant-mobile-cancel-modal"
            data-order-id="${order.id}"
            data-created-at="${order.created_at || ''}"
            data-payment-id="${paymentForOrder?.id || ''}"
          >

            <div
              class="merchant-mobile-cancel-box"
            >

              <h2>
                결제 취소
              </h2>

              <p>
                주문번호
                <strong>
                  ${orderNumber}번
                </strong>
              </p>

              <p>
                결제금액
                <strong>
                  ${Number(
                    order.total_amount || 0
                  ).toLocaleString()}원
                </strong>
              </p>

              <input
                id="merchant-mobile-cancel-password"
                type="password"
                placeholder="취소 비밀번호 입력"
              >

              <textarea
                id="merchant-mobile-cancel-reason"
                placeholder="취소 사유 입력"
              ></textarea>


              <div
                class="merchant-mobile-cancel-actions"
              >

                <button
                  id="merchant-mobile-direct-cancel"
                  type="button"
                  ${order.nxg_event_allocation_id ? 'hidden style="display:none" disabled' : ''}
                >
                  직접 취소
                </button>

                <button
                  id="merchant-mobile-request-cancel"
                  type="button"
                >
                  본사 승인요청
                </button>

                <button
                  id="merchant-mobile-close-cancel"
                  type="button"
                >
                  닫기
                </button>

              </div>

            </div>

          </div>
        `
      )


      document
        .querySelector(
          '#merchant-mobile-close-cancel'
        )
        ?.addEventListener(
          'click',
          () => {

            document
              .querySelector(
                '#merchant-mobile-cancel-modal'
              )
              ?.remove()
          }
        )

        document
        .querySelector(
          '#merchant-mobile-direct-cancel'
        )
        ?.addEventListener(
          'click',
          async () => {
      
            const modal =
              document.querySelector<HTMLElement>(
                '#merchant-mobile-cancel-modal'
              )
      
            if (!modal) {
              return
            }
      
      
            const paymentId =
              Number(
                modal.dataset.paymentId || 0
              )
      
            const orderId =
              Number(
                modal.dataset.orderId || 0
              )
      
      
            const password =
              (
                document.querySelector<HTMLInputElement>(
                  '#merchant-mobile-cancel-password'
                )?.value || ''
              ).trim()
      
      
            const reason =
              (
                document.querySelector<HTMLTextAreaElement>(
                  '#merchant-mobile-cancel-reason'
                )?.value || ''
              ).trim()
      
      
            if (!paymentId) {
              alert(
                '취소할 결제정보를 찾을 수 없습니다.'
              )
              return
            }
      
      
            let cancelPinOk = false
            try {
              cancelPinOk = await nxgCancelPinMatches(password)
            } catch (error) {
              alert('취소 비밀번호 설정을 불러오지 못했습니다. 다시 시도해 주세요.')
              return
            }
            if (!cancelPinOk) {
              alert(
                '취소 비밀번호가 일치하지 않습니다.'
              )
              return
            }
      
      
            if (!reason) {
              alert(
                '취소 사유를 입력해주세요.'
              )
              return
            }


      
      
            const {
              data: payment,
              error: paymentError
            } =
              await supabase
                .from('payments')
                .select(`
                  id,
                  pg_company,
                  payment_key,
                  status
                `)
                .eq(
                  'id',
                  paymentId
                )
                .single()
      
      
            if (
              paymentError ||
              !payment
            ) {
      
              alert(
                '결제정보를 불러오지 못했습니다.'
              )
      
              return
            }
      
      
            if (
              payment.status === 'cancel'
            ) {
      
              alert(
                '이미 취소된 결제입니다.'
              )
      
              return
            }
      
      
            const directButton =
              document.querySelector<HTMLButtonElement>(
                '#merchant-mobile-direct-cancel'
              )
      
      
            if (directButton) {
      
              directButton.disabled =
                true
      
              directButton.textContent =
                '취소 중...'
            }
      
      
            try {
      
              if (
                payment.pg_company ===
                '코페이'
              ) {
      
                const response =
                await fetch(
                  nxgCancelUrl('/api/korpay-cancel'),
                  {
                    method: 'POST',
                
                    credentials: 'include',
                
                    headers: { ...(await nxgCancelHeaders()),
                      'Content-Type':
                        'application/json'
                    },
      
                      body:
                        JSON.stringify({
                          paymentId:
                            payment.id,
      
                          cancelName:
                            merchantName,
      
                          cancelMessage:
                            reason
                        })
                    }
                  )
      
      
                const data =
                  await response.json()
      
      
                if (
                  !response.ok ||
                  !data.success
                ) {
      
                  alert(
                    '코페이 실제 취소에 실패했습니다.\n\n' +
                    (
                      data.message ||
                      '알 수 없는 오류'
                    )
                  )
      
                  return
                }
      
              } else if (
                payment.pg_company ===
                '토스페이먼츠'
              ) {
      
                if (
                  !payment.payment_key
                ) {
      
                  alert(
                    '토스 paymentKey가 없습니다.'
                  )
      
                  return
                }
      
      
                const response =
                await fetch(
                  nxgCancelUrl('/api/toss-cancel'),
                  {
                    method: 'POST',
                
                    credentials: 'include',
                
                    headers: { ...(await nxgCancelHeaders()),
                      'Content-Type':
                        'application/json'
                    },
      
                      body:
                        JSON.stringify({
                          paymentKey:
                            payment.payment_key,
      
                          cancelReason:
                            reason
                        })
                    }
                  )
      
      
                const data =
                  await response.json()
      
      
                if (
                  !response.ok ||
                  !data.success
                ) {
      
                  alert(
                    '토스 실제 취소에 실패했습니다.\n\n' +
                    (
                      data.message ||
                      '알 수 없는 오류'
                    )
                  )
      
                  return
                }
      
              } else {
      
                alert(
                  '직접 취소를 지원하지 않는 PG사입니다.\n' +
                  'PG사: ' +
                  (
                    payment.pg_company ||
                    '-'
                  )
                )
      
                return
              }
      
      
              const {
                error: orderUpdateError
              } =
                await supabase
                  .from('orders')
                  .update({
                    order_status:
                      '취소완료',
      
                    cancel_status:
                      '취소완료',
      
                    cancel_reason:
                      reason,
      
                    cancel_requested_at:
                      new Date()
                        .toISOString()
                  })
                  .eq(
                    'id',
                    orderId
                  )
      
      
              if (orderUpdateError) {
      
                alert(
                  '결제 취소는 성공했지만 주문상태 변경에 실패했습니다.\n' +
                  orderUpdateError.message
                )
      
                return
              }
      
      
              alert(
                '결제가 취소되었습니다.'
              )
      
              location.reload()
      
            } catch (error) {
      
              console.error(error)
      
              alert(
                (error instanceof Error ? '앱 취소 오류: ' + error.message : '앱 취소 오류: ' + String(error))
              )
      
            } finally {
      
              if (directButton) {
      
                directButton.disabled =
                  false
      
                directButton.textContent =
                  '직접 취소'
              }
            }
      
          }
        )   
        
        document
  .querySelector(
    '#merchant-mobile-request-cancel'
  )
  ?.addEventListener(
    'click',
    async () => {

      const modal =
        document.querySelector<HTMLElement>(
          '#merchant-mobile-cancel-modal'
        )

      if (!modal) {
        return
      }


      const paymentId =
        Number(
          modal.dataset.paymentId || 0
        )

      const orderId =
        Number(
          modal.dataset.orderId || 0
        )


      const reason =
        (
          document.querySelector<HTMLTextAreaElement>(
            '#merchant-mobile-cancel-reason'
          )?.value || ''
        ).trim()


      if (!paymentId) {
        alert(
          '취소할 결제정보를 찾을 수 없습니다.'
        )
        return
      }


      if (!reason) {
        alert(
          '취소 사유를 입력해주세요.'
        )
        return
      }


      const requestButton =
        document.querySelector<HTMLButtonElement>(
          '#merchant-mobile-request-cancel'
        )


      if (requestButton) {
        requestButton.disabled = true
        requestButton.textContent =
          '요청 처리 중...'
      }


      try {

        const {
          data: payment,
          error: paymentError
        } =
          await supabase
            .from('payments')
            .select(`
              id,
              merchant_id,
              merchant_name,
              amount,
              settlement_amount,
              manager_admin_id,
              manager_admin_name,
              status
            `)
            .eq(
              'id',
              paymentId
            )
            .single()


        if (
          paymentError ||
          !payment
        ) {

          alert(
            '결제정보를 불러오지 못했습니다.'
          )

          return
        }


        if (
          payment.status === 'cancel'
        ) {

          alert(
            '이미 취소된 결제입니다.'
          )

          return
        }


        const {
          data: existingRequest
        } =
          await supabase
            .from('cancel_requests')
            .select('id')
            .eq(
              'payment_id',
              paymentId
            )
            .eq(
              'status',
              '요청중'
            )
            .maybeSingle()


        if (existingRequest) {

          alert(
            '이미 본사 승인요청이 접수된 거래입니다.'
          )

          return
        }


        const {
          error: requestError
        } =
          await supabase
            .from('cancel_requests')
            .insert({
              payment_id:
                paymentId,

              merchant_id:
                Number(
                  payment.merchant_id
                ),

              manager_admin_id:
                payment.manager_admin_id ||
                null,

              manager_admin_name:
                payment.manager_admin_name ||
                null,

              reason:
                reason,

              status:
                '요청중'
            })


        if (requestError) {

          alert(
            '본사 승인요청 저장에 실패했습니다.\n' +
            requestError.message
          )

          return
        }


        const {
          error: holdError
        } =
          await supabase
            .from('payments')
            .update({
              payout_hold:
                true,

              payout_hold_reason:
                '익일 취소 본사 승인요청: ' +
                reason,

              payout_hold_at:
                new Date()
                  .toISOString(),

              payout_status:
                '지급정지'
            })
            .eq(
              'id',
              paymentId
            )


        if (holdError) {

          alert(
            '취소요청은 접수됐지만 지급정지 처리에 실패했습니다.\n' +
            holdError.message
          )

          return
        }


        const {
          error: orderError
        } =
          await supabase
            .from('orders')
            .update({
              cancel_status:
                '취소요청',

              cancel_reason:
                reason,

              cancel_requested_at:
                new Date()
                  .toISOString()
            })
            .eq(
              'id',
              orderId
            )


        if (orderError) {

          alert(
            '본사 승인요청은 접수됐지만 주문상태 변경에 실패했습니다.\n' +
            orderError.message
          )

          return
        }


        alert(
          '본사 승인요청이 접수되었습니다.'
        )

        location.reload()

      } catch (error) {

        console.error(error)

        alert(
          '본사 승인요청 중 오류가 발생했습니다.'
        )

      } finally {

        if (requestButton) {
          requestButton.disabled = false
          requestButton.textContent =
            '본사 승인요청'
        }
      }

    }
  )
    }
  )

        const receiptButton =
  card.querySelector<HTMLButtonElement>(
    '.merchant-mobile-receipt-button'
  )

receiptButton?.addEventListener(
  'click',
  () => {
    if (order.nxg_event_allocation_id) {
      alert('행사장 통합결제는 본사에서 실제 원거래 영수증을 확인해 주세요.')
      return
    }

    const paymentDate =
      paymentForOrder?.approved_at ||
      paymentForOrder?.created_at ||
      order.created_at

    const approvalNumber =
      paymentForOrder?.approval_number ||
      '-'

    
      '-'

    const cardNumber =
      paymentForOrder?.card_number ||
      '-'

    const cardCompany =
      paymentForOrder?.card_company ||
      '신용카드'

    const pgCompany =
      paymentForOrder?.pg_company ||
      '-'

    const isCanceled =
      order.cancel_status ===
        '취소완료' ||
      order.order_status ===
        '취소완료' ||
      paymentForOrder?.status ===
        'cancel'

    const canceledAt =
      paymentForOrder?.canceled_at || ''

    const amount =
      Number(
        order.total_amount || 0
      )

    const taxableAmount =
      Math.floor(
        (amount * 10) / 11
      )

    const vatAmount =
      amount -
      taxableAmount


    document
      .querySelector(
        '#merchant-mobile-receipt-modal'
      )
      ?.remove()



    const receiptEscape = (v: any) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')

    const receiptDate = (v: any) =>
      v && Number.isFinite(Date.parse(v))
        ? new Date(v).toLocaleString('ko-KR')
        : '-'

    const date = receiptDate(paymentDate)

    const sender = receiptEscape(
      paymentForOrder?.sender_name ||
      order.customer_name ||
      '-'
    )

    const merchant = receiptEscape(merchantName)

    const receiptMerchant = {
      merchant_name: receiptEscape(merchantSetting?.merchant_name),
      owner_name: receiptEscape(merchantSetting?.owner_name),
      business_number: receiptEscape(
        merchantSetting?.business_number ||
        merchantSetting?.corporate_number
      ),
      phone: receiptEscape(merchantSetting?.phone),
      address: receiptEscape(merchantSetting?.address),
      address_detail: receiptEscape(merchantSetting?.address_detail)
    }

const rawCard = String(cardNumber).trim()
      const cardDigits = rawCard.replace(/\D/g, '')
      const compactCard = rawCard.replace(/[\s-]/g, '')

      const receiptCardNumber =
        /^\d{0,8}\*+\d{0,4}$/.test(compactCard) && cardDigits.length > 0
          ? rawCard
          : cardDigits.length >= 4
            ? '****' + cardDigits.slice(-4)
            : '-'

      const rawMonths = String(paymentForOrder?.installment_months ?? '').trim()

      const receiptMonths =
        rawMonths === '일시불'
          ? '일시불'
          : /^\d{1,2}$/.test(rawMonths)
            ? Number(rawMonths) <= 1
              ? '일시불'
              : Number(rawMonths) + '개월'
            : '확인불가'

      
const receiptPgInfo =
  String(pgCompany).includes('코페이')
    ? {
        businessNumber: '206-81-90716',
        ownerName: '채수철',
        phone: '1644-5145',
        address: '서울 성동구 성수일로 77 서울숲IT밸리 608-611호'
      }
    : String(pgCompany).includes('토스')
      ? {
          businessNumber: '411-86-01799',
          ownerName: '임한욱',
          phone: '1544-7772',
          address: '서울특별시 강남구 테헤란로 131, 14층'
        }
      : null

  
    document.body.insertAdjacentHTML('beforeend', `
        <div id="merchant-mobile-receipt-modal" class="merchant-mobile-receipt-modal">
          <div class="receipt-box receipt-approve merchant-mobile-receipt-box nxg-mobile-pc-receipt">
      
            <div class="receipt-header ${isCanceled ? 'receipt-cancel-mode' : 'receipt-approve-mode'}">
              <h2>NXG PICK</h2>
              <h3 class="${isCanceled ? 'receipt-cancel-title' : 'receipt-approve-title'}">
  신용카드 매출전표
  <span>${isCanceled ? '(취소)' : '(승인)'}</span>
</h3>
            </div>
      
            <section>
              <h4>결제정보</h4>
              <table>
                <tr>
                  <th>카드번호</th>
                  <td data-nxg-card-number>${receiptCardNumber}</td>
                  <th>카드종류</th>
                  <td>신용카드</td>
                </tr>
                <tr>
                  <th>거래종류</th>
                  <td class="${isCanceled ? 'receipt-cancel-text' : 'receipt-approve-text'}">
  ${isCanceled ? '취소완료' : '승인성공'}
</td>
                  <th>할부개월</th>
                  <td>${receiptMonths}</td>
                </tr>
                <tr>
                  <th>카드사</th>
     <td colspan="3">${receiptEscape(cardCompany)}</td>
     </tr>
     <tr>
     <th>거래일시</th>
                  <td colspan="3">${date}</td>
                </tr>
                ${isCanceled ? `
                <tr>
                  <th>취소일시</th>
                  <td colspan="3">${receiptDate(canceledAt)}</td>
                </tr>
                ` : ''}
              </table>
            </section>
      
            <div class="receipt-grid">
              <section>
                <h4>구매정보</h4>
                <table>
                  <tr><th>주문자명</th><td>${sender}</td></tr>
                  <tr><th>승인번호</th><td>${receiptEscape(approvalNumber)}</td></tr>
                  <tr><th>주문번호</th><td>${receiptEscape(orderNumber)}</td></tr>
                  <tr><th>상품명 / 구매자</th><td>${receiptEscape(orderItems)}</td></tr>
                </table>
              </section>
      
              <section>
                <h4>결제금액정보</h4>
                <table>
                  <tr><th>과세금액</th><td>${taxableAmount.toLocaleString()}원</td></tr>
                  <tr><th>비과세금액</th><td>0원</td></tr>
                  <tr><th>부가세</th><td>${vatAmount.toLocaleString()}원</td></tr>
                  <tr><th>주문금액</th><td>${amount.toLocaleString()}원</td></tr>
                  <tr><th>할인금액</th><td>0원</td></tr>
                  <tr class="${isCanceled ? 'receipt-total receipt-total-cancel' : 'receipt-total'}">
  <th>총 결제금액</th>
  <td>${isCanceled ? '-' : ''}${amount.toLocaleString()}원</td>
</tr>
                </table>
              </section>
            </div>
      
            <section>
  <h4>상점정보</h4>
  <table>
    <tr>
      <th>상점명</th>
      <td>${receiptMerchant?.merchant_name || merchant}</td>
      <th>대표자명</th>
      <td>${receiptMerchant?.owner_name || '-'}</td>
    </tr>
    <tr>
      <th>URL주소</th>
      <td>-</td>
      <th>사업자번호</th>
      <td>${receiptMerchant?.business_number || '-'}</td>
    </tr>
    <tr>
      <th>이용문의</th>
      <td colspan="3">${receiptMerchant?.phone || '-'}</td>
    </tr>
    <tr>
      <th>주소</th>
      <td colspan="3">
        ${
          [
            receiptMerchant?.address,
            receiptMerchant?.address_detail
          ].filter(Boolean).join(' ') || '-'
        }
      </td>
    </tr>
  </table>
</section>
      
            <section>
              <h4>결제서비스업체(PG)정보</h4>
              <table>
                <tr>
  <th>카드사 가맹점명</th>
  <td>${receiptEscape(pgCompany)}</td>
  <th>사업자번호</th>
  <td>${receiptPgInfo?.businessNumber || '-'}</td>
</tr>
<tr>
  <th>대표자명</th>
  <td>${receiptPgInfo?.ownerName || '-'}</td>
  <th>대표전화</th>
  <td>${receiptPgInfo?.phone || '-'}</td>
</tr>
<tr>
  <th>주소</th>
  <td colspan="3">${receiptPgInfo?.address || '-'}</td>
</tr>
              </table>
            </section>
      
            <div class="receipt-notice">
              * 신용카드 청구서에는 실제 결제 PG사명으로 표시됩니다.<br>
              * 본 매출전표는 부가가치세법 기준에 따라 발행되었습니다.
            </div>
      
            <div class="merchant-mobile-receipt-actions">
              <button id="merchant-mobile-receipt-share" type="button">공유</button>
              <button id="merchant-mobile-receipt-print" type="button">인쇄</button>
              <button id="merchant-mobile-receipt-close">닫기</button>
            </div>
      
          </div>
        </div>
      `)

    document
      .querySelector(
        '#merchant-mobile-receipt-close'
      )
      ?.addEventListener(
        'click',
        () => {

          document
            .querySelector(
              '#merchant-mobile-receipt-modal'
            )
            ?.remove()

        }
      )


    document
      .querySelector(
        '#merchant-mobile-receipt-print'
      )
      ?.addEventListener(
        'click',
        () => {
          window.print()
        }
      )


    const receiptModal = document.querySelector<HTMLElement>('#merchant-mobile-receipt-modal')
    if (receiptModal) mountNxgReceiptShare(receiptModal)

  }
)
      }
    )
  
    const changeOrderParams = (
        values: Record<string, string>
      ) => {
      
        const newParams =
          new URLSearchParams(
            location.search
          )
      
        Object.entries(values)
          .forEach(
            ([key, value]) => {
      
              newParams.set(
                key,
                value
              )
      
            }
          )
      
      
        const nextUrl =
          '/merchant-app/orders?' +
          newParams.toString()
      
      
        window.history.replaceState(
          null,
          '',
          nextUrl
        )
      
      
        void renderMerchantOrders()
      }
      
      
      document
        .querySelectorAll<HTMLButtonElement>(
          '.merchant-mobile-order-filter button'
        )
        .forEach(
          (button) => {
      
            const status =
              button.dataset.status ||
              '전체'
      
            if (
              status === selectedStatus
            ) {
              button.classList.add(
                'active'
              )
            }
      
      
            button.addEventListener(
                'click',
                (event) => {
              
                  const target =
                    event.currentTarget as HTMLButtonElement
              
                  changeOrderParams({
                    status:
                      target.dataset.status || '전체',
              
                    page:
                      '1'
                  })
                }
              )
          }
        )
      
      
      const pagination =
        document.querySelector<HTMLDivElement>(
          '#mobile-order-pagination'
        )
      
      
      if (pagination) {
      
        pagination.innerHTML = `
      
          <select
            id="mobile-order-page-size"
          >
      
            <option
              value="10"
              ${
                pageSize === 10
                  ? 'selected'
                  : ''
              }
            >
              10개씩 보기
            </option>
      
            <option
              value="20"
              ${
                pageSize === 20
                  ? 'selected'
                  : ''
              }
            >
              20개씩 보기
            </option>
      
            <option
              value="30"
              ${
                pageSize === 30
                  ? 'selected'
                  : ''
              }
            >
              30개씩 보기
            </option>
      
          </select>
      
      
          <div
            class="merchant-mobile-order-page-buttons"
          >
      
            <button
              id="mobile-order-page-prev"
              type="button"
              ${
                currentPage <= 1
                  ? 'disabled'
                  : ''
              }
            >
              이전
            </button>
      
      
            <strong>
              ${currentPage} / ${totalPages}
            </strong>
      
      
            <button
              id="mobile-order-page-next"
              type="button"
              ${
                currentPage >= totalPages
                  ? 'disabled'
                  : ''
              }
            >
              다음
            </button>
      
          </div>
        `
      
      
        document
          .querySelector<HTMLSelectElement>(
            '#mobile-order-page-size'
          )
          ?.addEventListener(
            'change',
            (event) => {
      
              changeOrderParams({
                size:
                  (
                    event.target as HTMLSelectElement
                  ).value,
      
                page:
                  '1'
              })
            }
          )
      
      
        document
          .querySelector(
            '#mobile-order-page-prev'
          )
          ?.addEventListener(
            'click',
            () => {
      
              if (
                currentPage <= 1
              ) {
                return
              }
      
              changeOrderParams({
                page:
                  String(
                    currentPage - 1
                  )
              })
            }
          )
      
      
        document
          .querySelector(
            '#mobile-order-page-next'
          )
          ?.addEventListener(
            'click',
            () => {
      
              if (
                currentPage >=
                totalPages
              ) {
                return
              }
      
              changeOrderParams({
                page:
                  String(
                    currentPage + 1
                  )
              })
            }
          )
      }

      document
  .querySelectorAll<HTMLButtonElement>(
    '.merchant-mobile-table-complete'
  )
  .forEach((button) => {
    button.addEventListener('click', async () => {
      const orderId = Number(button.dataset.id)

      if (!orderId) return

      if (!confirm('주문을 완료처리 하시겠습니까?')) {
        return
      }

      button.disabled = true

      const { data, error } = await supabase
        .from('orders')
        .update({
          order_status: '완료'
        })
        .eq('id', orderId)
        .eq('merchant_id', merchantId)
        .select('id')

      if (error || !data?.length) {
        alert(
          '완료처리 실패: ' +
          (error?.message || '변경된 주문이 없습니다.')
        )

        button.disabled = false
        return
      }

      const card = button.closest(
        '.merchant-mobile-order-card'
      )

      const status = card?.querySelector(
        '.merchant-mobile-order-status'
      )

      if (status) {
        status.textContent = '완료'
        status.setAttribute('data-status', '완료')
      }

      button.remove()
      void renderMerchantOrders()
    })
  })
  
    document
      .querySelectorAll<HTMLButtonElement>(
        '.merchant-mobile-call-button'
      )
      .forEach(
        (button) => {
  
          button.addEventListener(
            'click',
            async () => {
  
              if (
                !getOrderVoiceEnabled()
              ) {
  
                alert(
                  '음성 호출 사용이 꺼져 있습니다.\n' +
                  '주문관리의 음성 ON/OFF 설정을 확인해주세요.'
                )
  
                return
              }
  
  
              const orderNumber =
                button.dataset.number ||
                '0'
  
              const orderId =
                Number(
                  button.dataset.id
                )
  
  
                const numberToKorean = (value: string) => {
                  const num = Number(value)
                
                  if (
                    !Number.isSafeInteger(num) ||
                    num < 1 ||
                    num > 9999
                  ) {
                    return value
                  }
                
                  const digits = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구']
                  const units = ['', '십', '백', '천']
                
                  const text = String(num)
                  let result = ''
                
                  for (let i = 0; i < text.length; i++) {
                    const digit = Number(text[i])
                    const unitIndex = text.length - i - 1
                
                    if (digit === 0) continue
                
                    result +=
                      (digit === 1 && unitIndex > 0 ? '' : digits[digit]) +
                      units[unitIndex]
                  }
                
                  return result
                }
                
                const callMessage =
                  numberToKorean(orderNumber) +
                  ' 번 고객님 ' +
                  (
                    (orderVoiceSupported
                      ? voiceState.callMessage
                      : merchantSetting?.call_message) ||
                    '주문이 준비되었습니다.'
                  )
  
  
              try {
  await nxgSpeak(callMessage)
} catch (speechError) {
  console.error('Customer TTS failed:', speechError)
  alert('고객호출 음성 출력에 실패했습니다.')
  return
}
  
  
              const {
                error
              } =
                await supabase
                  .from('orders')
                  .update({
                    order_status:
                      '완료',
                  
                    last_called_at:
                      new Date().toISOString(),
                  
                    customer_acknowledged_at:
                      null
                  })
                  .eq(
                    'id',
                    orderId
                  )
  
  
              if (error) {
  
                alert(
                  '주문상태 변경 실패: ' +
                  error.message
                )
  
                return
              }
  
  
              if (Number(merchantId) > 0) {
                void (async () => {
                  try {
                    await nxgNotifyCustomerPickup(orderId, await nxgCancelHeaders(), Boolean((window as any).Capacitor?.isNativePlatform?.()))
                  } catch { /* existing customer call remains successful */ }
                })()
              }

              button.textContent =
                '호출완료'
  
  
              const card =
                button.closest(
                  '.merchant-mobile-order-card'
                )
  
              const status =
                card?.querySelector(
                  '.merchant-mobile-order-status'
                )
  
              if (status) {
                status.textContent =
                  '완료'
              }

              if (orderMerchantType === '일반매장') {
                void renderMerchantOrders()
              }
  
            }
          )
  
        }
      )

        // 테이블오더 신규 주문 자동 감지
  if (isTableOrderOrders || orderMerchantType === '일반매장' || orderMerchantType === '수기결제') {

    let lastKnownOrderId = Math.max(
      0,
      ...orders.map(
        (order: any) => Number(order.id) || 0
      )
    )

    let previousOrderState = JSON.stringify(
      orders.map((row: any) => [row.id, row.order_status, row.cancel_status])
        .sort((a: any, b: any) => Number(a[0]) - Number(b[0]))
    )
    let checkingOrders = false

    merchantOrdersAutoRefreshTimer =
      window.setInterval(async () => {

        if (
          document.visibilityState !== 'visible' ||
          location.pathname !== '/merchant-app/orders' ||
          checkingOrders
        ) {
          return
        }

        const activeTimer = merchantOrdersAutoRefreshTimer
        checkingOrders = true

        try {

          const { data, error } = await supabase
            .from('orders')
            .select('id,order_status,cancel_status')
            .eq('merchant_id', merchantId)
            .gte('created_at', startIso)
            .lte('created_at', endIso)
            .order('id', { ascending: false })
            

          if (error) {
            console.error('신규 주문 확인 실패:', error)
            return
          }

          const newestId =
            Number(data?.[0]?.id || 0)

            const currentOrderState = JSON.stringify(
              (data || []).map((row: any) => [
                row.id, row.order_status, row.cancel_status
              ]).sort((a: any, b: any) => Number(a[0]) - Number(b[0]))
            )
            const newOrderArrived = newestId > lastKnownOrderId

            if (currentOrderState !== previousOrderState) {
              const latestResult = await supabase
                .from('orders')
                .select('*')
                .eq('merchant_id', merchantId)
                .gte('created_at', startIso)
                .lte('created_at', endIso)
                .order('id', { ascending: false })

              if (latestResult.error) {
                console.error('Latest order refresh failed:', latestResult.error)
                return
              }

              const latestRows = latestResult.data || []

              const latestState = JSON.stringify(
                latestRows.map((row: any) => [
                  row.id, row.order_status, row.cancel_status
                ]).sort((a: any, b: any) => Number(a[0]) - Number(b[0]))
              )

              if (latestState !== currentOrderState) return

              if (
                merchantOrdersAutoRefreshTimer !== activeTimer ||
                location.pathname !== '/merchant-app/orders'
              ) return

              latestRows.sort((a: any, b: any) =>
                Date.parse(b.created_at) - Date.parse(a.created_at)
              )

              previousOrderState = currentOrderState

              lastKnownOrderId = newestId
            
              const latestVoice = await renderMerchantOrders(latestRows)

              // 신규 주문일 때만 음성 안내
              const voiceEnabled = latestVoice?.enabled === true

              if (newOrderArrived &&
                  (window as any).Capacitor?.getPlatform?.() === 'android') {

                await nxgPresentPushOrder(
                  merchantId,
                  newestId,
                  async () => {
                    if (voiceEnabled) {
                      await nxgSpeak(
                        latestVoice?.orderMessage ||
                        '새 주문이 접수되었습니다.'
                      );
                    }
                  }
                );

              } else if (newOrderArrived && voiceEnabled) {
  try {
    await nxgSpeak(latestVoice?.orderMessage || '새 주문이 접수되었습니다.')
  } catch (speechError) {
    console.error('New order TTS failed:', speechError)
  }
}
            
            }

        } catch (error) {

          console.error('주문 자동갱신 오류:', error)

        } finally {

          checkingOrders = false

        }

      }, 5000)

  }
      
    return { enabled: getOrderVoiceEnabled(), orderMessage: voiceState.orderMessage }

  }

   

  /* =========================================
   뷰티 모바일 주문관리
========================================= */

async function renderBeautyOrders() {

  const merchantIdText =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    )


  if (!merchantIdText) {

    location.replace(
      '/merchant-app'
    )

    return
  }


  const merchantId =
    Number(
      merchantIdText
    )


  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) ||
    localStorage.getItem(
      'login_merchant_name'
    ) ||
    '가맹점'

    const params =
    new URLSearchParams(
      location.search
    )


  const getBeautyKoreaDate = (
    date: Date
  ) => {

    return new Intl.DateTimeFormat(
      'en-CA',
      {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }
    ).format(date)

  }


  const beautyToday =
    getBeautyKoreaDate(
      new Date()
    )


  const beautyStartDate =
    params.get('start') ||
    beautyToday


  const beautyEndDate =
    params.get('end') ||
    beautyToday

    const beautyViewMode =
    params.get('view') ||
    'schedule'

  const isBeautySalesView =
    beautyViewMode ===
    'sales'
  

  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>

          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>

        </div>

        <button
          id="beauty-mobile-order-home"
          class="merchant-mobile-logout"
          type="button"
        >
          홈
        </button>

      </header>


      <main class="merchant-mobile-content">

        <div class="merchant-mobile-page-title">

          <h1>
            뷰티 주문관리
          </h1>

          <span>
            예약접수
          </span>

        </div>

        <div class="merchant-mobile-date-nav beauty-mobile-date-nav">

  <button
    id="beauty-mobile-order-date-prev"
    type="button"
  >
    이전
  </button>

  <button
    id="beauty-mobile-order-date-today"
    type="button"
  >
    오늘
  </button>

  <button
    id="beauty-mobile-order-date-next"
    type="button"
  >
    다음
  </button>

  <button
    id="beauty-mobile-order-date-month"
    type="button"
  >
    당월
  </button>

  <button
  id="beauty-mobile-order-excel"
  type="button"
>
  엑셀 다운로드
</button>

</div>


<div class="merchant-mobile-date-range">

  <div>
    <label>시작일</label>

    <input
      id="beauty-mobile-order-start"
      type="date"
      value="${beautyStartDate}"
    >
  </div>

  <div>
    <label>종료일</label>

    <input
      id="beauty-mobile-order-end"
      type="date"
      value="${beautyEndDate}"
    >
  </div>
<button
  id="beauty-mobile-order-date-search"
  type="button"
>
  조회
</button>
</div>

        <div class="merchant-mobile-order-filter beauty-mobile-order-filter">

  <button
    type="button"
    data-beauty-status="전체"
  >
    전체
  </button>

  <button
    type="button"
    data-beauty-status="준비중"
  >
    준비중
  </button>

  <button
    type="button"
    data-beauty-status="완료"
  >
    완료
  </button>

</div>

        <div
          id="beauty-mobile-order-summary"
          class="merchant-mobile-order-summary"
        >
          주문을 불러오는 중입니다.
        </div>

                <div class="beauty-mobile-order-view">

          <button
            id="beauty-mobile-schedule-view"
            type="button"
            class="${
              !isBeautySalesView
                ? 'active'
                : ''
            }"
          >
            예약 스케줄
          </button>

          <button
            id="beauty-mobile-sales-view"
            type="button"
            class="${
              isBeautySalesView
                ? 'active'
                : ''
            }"
          >
            전체 매출
          </button>

        </div>

        <div
          id="beauty-mobile-order-list"
          class="merchant-mobile-order-list"
        ></div>

        <div
  id="beauty-mobile-order-pagination"
  class="merchant-mobile-order-pagination"
></div>

      </main>

    </div>
  `


  document
    .querySelector(
      '#beauty-mobile-order-home'
    )
    ?.addEventListener(
      'click',
      () => {

        location.href =
          '/merchant-app/home'

      }
    )

    document
    .querySelector(
      '#beauty-mobile-schedule-view'
    )
    ?.addEventListener(
      'click',
      () => {

        const nextParams =
          new URLSearchParams(
            window.location.search
          )

        nextParams.delete(
          'view'
        )

        const queryText =
          nextParams.toString()

        location.href =
          '/merchant-app/beauty/orders' +
          (
            queryText
              ? '?' + queryText
              : ''
          )

      }
    )


  document
    .querySelector(
      '#beauty-mobile-sales-view'
    )
    ?.addEventListener(
      'click',
      () => {

        const nextParams =
          new URLSearchParams(
            window.location.search
          )

        nextParams.set(
          'view',
          'sales'
        )

        location.href =
          '/merchant-app/beauty/orders?' +
          nextParams.toString()

      }
    )

    const moveBeautyOrderDate = (
      amount: number
    ) => {
  
      const start =
        new Date(
          beautyStartDate +
          'T00:00:00+09:00'
        )
  
      const end =
        new Date(
          beautyEndDate +
          'T00:00:00+09:00'
        )
  
      start.setDate(
        start.getDate() + amount
      )
  
      end.setDate(
        end.getDate() + amount
      )
  
      const nextParams =
  new URLSearchParams(
    window.location.search
  )

nextParams.set(
  'start',
  getBeautyKoreaDate(start)
)

nextParams.set(
  'end',
  getBeautyKoreaDate(end)
)

location.href =
  '/merchant-app/beauty/orders?' +
  nextParams.toString()
    }
  
  
    document
      .querySelector(
        '#beauty-mobile-order-date-prev'
      )
      ?.addEventListener(
        'click',
        () => {
  
          moveBeautyOrderDate(-1)
  
        }
      )
  
  
    document
      .querySelector(
        '#beauty-mobile-order-date-today'
      )
      ?.addEventListener(
        'click',
        () => {
  
          const nextParams =
  new URLSearchParams(
    window.location.search
  )

nextParams.set(
  'start',
  beautyToday
)

nextParams.set(
  'end',
  beautyToday
)

location.href =
  '/merchant-app/beauty/orders?' +
  nextParams.toString()
  
        }
      )
  
  
    document
      .querySelector(
        '#beauty-mobile-order-date-next'
      )
      ?.addEventListener(
        'click',
        () => {
  
          moveBeautyOrderDate(1)
  
        }
      )
  
  
    document
      .querySelector(
        '#beauty-mobile-order-date-month'
      )
      ?.addEventListener(
        'click',
        () => {
  
          const monthStart =
            beautyToday.slice(
              0,
              7
            ) +
            '-01'
  
            const nextParams =
            new URLSearchParams(
              window.location.search
            )
          
          nextParams.set(
            'start',
            monthStart
          )
          
          nextParams.set(
            'end',
            beautyToday
          )
          
          location.href =
            '/merchant-app/beauty/orders?' +
            nextParams.toString()
  
        }
      )
  
  
    document
      .querySelector(
        '#beauty-mobile-order-date-search'
      )
      ?.addEventListener(
        'click',
        () => {
  
          const start =
            document.querySelector<HTMLInputElement>(
              '#beauty-mobile-order-start'
            )?.value || ''
  
          const end =
            document.querySelector<HTMLInputElement>(
              '#beauty-mobile-order-end'
            )?.value || ''
  
  
          if (
            !start ||
            !end
          ) {
            return
          }
  
  
          if (
            start > end
          ) {
  
            alert(
              '시작일이 종료일보다 늦을 수 없습니다.'
            )
  
            return
          }
  
  
          const nextParams =
          new URLSearchParams(
            window.location.search
          )
        
        nextParams.set(
          'start',
          start
        )
        
        nextParams.set(
          'end',
          end
        )
        
        location.href =
          '/merchant-app/beauty/orders?' +
          nextParams.toString()
  
        }
      )
  
  
    let beautyOrderQuery =
      supabase
        .from('orders')
        .select('*')
        .eq(
          'merchant_id',
          merchantId
        )
  
  
    if (
      isBeautySalesView
    ) {
  
      beautyOrderQuery =
        beautyOrderQuery
          .gte(
            'created_at',
            beautyStartDate +
            'T00:00:00'
          )
          .lte(
            'created_at',
            beautyEndDate +
            'T23:59:59'
          )
  
    }
  
  
    const {
      data,
      error
    } =
      await beautyOrderQuery
        .order(
          'created_at',
          {
            ascending: false
          }
        )


  const summary =
    document.querySelector<HTMLDivElement>(
      '#beauty-mobile-order-summary'
    )


  const orderList =
    document.querySelector<HTMLDivElement>(
      '#beauty-mobile-order-list'
    )


  if (
    !summary ||
    !orderList
  ) {
    return
  }


  if (error) {

    summary.textContent =
      '주문 조회 실패'

    orderList.innerHTML = `
      <div class="merchant-mobile-order-empty">
        ${error.message}
      </div>
    `

    return
  }


  const beautySearchStartDate =
  beautyStartDate

  const beautySearchEndDate =
  beautyEndDate


const orders =
  isBeautySalesView
    ? (data || [])
    : (data || []).filter(
        (order: any) => {

          const beautyItemDates =
            Array.isArray(
              order.items
            )
              ? order.items
                  .map(
                    (item: any) =>
                      item.reservation_date ||
                      ''
                  )
                  .filter(
                    (date: string) =>
                      !!date
                  )
              : []

          const checkDates =
            beautyItemDates.length > 0
              ? beautyItemDates
              : [
                  order.reservation_date ||
                  ''
                ]

          return checkDates.some(
            (date: string) =>
              date >=
                beautySearchStartDate &&
              date <=
                beautySearchEndDate
          )

        }
      )

      const receivedOrders =
      orders.filter(
        (order: any) =>
          order.order_status !==
          '완료'
      )

const completedOrders =
  orders.filter(
    (order: any) =>
      order.order_status ===
      '완료'
  )

const totalSales =
  orders.reduce(
    (
      sum: number,
      order: any
    ) => {

      return (
        sum +
        Number(
          order.total_amount ||
          0
        )
      )

    },
    0
  )

const averageAmount =
  orders.length > 0
    ? Math.floor(
        totalSales /
        orders.length
      )
    : 0

    const {
      data: settlementMerchant,
      error: settlementMerchantError
    } =
      await supabase
        .from('merchants')
        .select('settlement_cycle')
        .eq(
          'id',
          merchantId
        )
        .single()
  
  
    if (settlementMerchantError) {
  
      console.error(
        '정산주기 조회 실패:',
        settlementMerchantError
      )
  
    }
  
  
    const settlementCycle =
      String(
        settlementMerchant
          ?.settlement_cycle ||
        '1일'
      )
  
  
    const {
      data: settlementHolidayData,
      error: settlementHolidayError
    } =
      await supabase
        .from('holidays')
        .select('holiday_date')
  
  
    if (settlementHolidayError) {
  
      console.error(
        '공휴일 조회 실패:',
        settlementHolidayError
      )
  
    }
  
  
    const settlementHolidaySet =
      new Set(
        (
          settlementHolidayData ||
          []
        ).map(
          (holiday: any) =>
            String(
              holiday.holiday_date
            )
        )
      )
  
      const isBeautySelectedHoliday =
  beautyStartDate ===
    beautyEndDate &&
  settlementHolidaySet.has(
    beautyStartDate
  )
  
    const formatSettlementDate =
      (date: Date) => {
  
        const year =
          date.getFullYear()
  
        const month =
          String(
            date.getMonth() + 1
          ).padStart(
            2,
            '0'
          )
  
        const day =
          String(
            date.getDate()
          ).padStart(
            2,
            '0'
          )
  
        return (
          year +
          '-' +
          month +
          '-' +
          day
        )
  
      }
  
  
    const getSettlementPayoutDate =
      (
        createdAt: string
      ) => {
  
        const payoutDate =
          new Date(
            createdAt
          )
  
        const cycleNumberMatch =
          settlementCycle.match(
            /\d+/
          )
  
        const cycleDays =
          cycleNumberMatch
            ? Number(
                cycleNumberMatch[0]
              )
            : 1
  
  
        if (
          cycleDays === 0
        ) {
  
          while (true) {
  
            const dateText =
              formatSettlementDate(
                payoutDate
              )
  
            const dayOfWeek =
              payoutDate.getDay()
  
            const isWeekend =
              dayOfWeek === 0 ||
              dayOfWeek === 6
  
            const isHoliday =
              settlementHolidaySet.has(
                dateText
              )
  
            if (
              !isWeekend &&
              !isHoliday
            ) {
              return dateText
            }
  
            payoutDate.setDate(
              payoutDate.getDate() +
              1
            )
  
          }
  
        }
  
  
        let addedBusinessDays =
          0
  
  
        while (
          addedBusinessDays <
          cycleDays
        ) {
  
          payoutDate.setDate(
            payoutDate.getDate() +
            1
          )
  
          const dateText =
            formatSettlementDate(
              payoutDate
            )
  
          const dayOfWeek =
            payoutDate.getDay()
  
          const isWeekend =
            dayOfWeek === 0 ||
            dayOfWeek === 6
  
          const isHoliday =
            settlementHolidaySet.has(
              dateText
            )
  
          if (
            isWeekend ||
            isHoliday
          ) {
            continue
          }
  
          addedBusinessDays +=
            1
  
        }
  
  
        return formatSettlementDate(
          payoutDate
        )
  
      }

      const {
        data: settlementPayments,
        error: settlementError
      } =
        await supabase
          .from('payments')
          .select(`
            settlement_amount,
            payout_status,
            created_at,
            status
          `)
          .eq(
            'merchant_id',
            merchantId
          )
    
    
      if (settlementError) {
    
        console.error(
          '정산예정금액 조회 실패:',
          settlementError
        )
    
      }
    
    
      const settlementTargetPayments =
        (
          settlementPayments ||
          []
        ).filter(
          (payment: any) => {
    
            if (
              payment.status !==
              'paid'
            ) {
              return false
            }
    
            if (
              !payment.created_at
            ) {
              return false
            }
    
            const payoutDate =
              getSettlementPayoutDate(
                payment.created_at
              )
    
              if (
                beautyStartDate &&
                beautyEndDate
              ) {
                return (
                  payoutDate >=
                    beautyStartDate &&
                  payoutDate <=
                    beautyEndDate
                )
              }
              
              return true
    
          }
        )
    
    
      const settlementAmount =
        settlementTargetPayments.reduce(
          (
            sum: number,
            payment: any
          ) => {
    
            return (
              sum +
              Number(
                payment
                  .settlement_amount ||
                0
              )
            )
    
          },
          0
        )

        const settlementComplete =
        settlementTargetPayments.length > 0 &&
        settlementTargetPayments.every(
          (payment: any) =>
            payment.payout_status ===
            '출금완료'
        )
    
    
      const settlementPaymentDates =
        settlementTargetPayments
          .map(
            (payment: any) => {
    
              if (
                !payment.created_at
              ) {
                return ''
              }
    
              return formatSettlementDate(
                new Date(
                  payment.created_at
                )
              )
    
            }
          )
          .filter(Boolean)
          .sort()
    
    
      let settlementPaymentDateLabel =
        ''
    
    
      if (
        settlementPaymentDates.length >
        0
      ) {
    
        const firstDate =
          settlementPaymentDates[0]
    
        const lastDate =
          settlementPaymentDates[
            settlementPaymentDates.length -
            1
          ]
    
    
        const formatShortSettlementDate =
          (
            dateText: string
          ) => {
    
            const [
              year,
              month,
              day
            ] =
              dateText.split('-')
    
            return (
              year.slice(-2) +
              '.' +
              month +
              '.' +
              day
            )
    
          }
    
    
        settlementPaymentDateLabel =
          firstDate === lastDate
            ? formatShortSettlementDate(
                firstDate
              )
            : formatShortSettlementDate(
                firstDate
              ) +
              '~' +
              formatShortSettlementDate(
                lastDate
              )
    
      }

      summary.innerHTML = `

      <div class="beauty-mobile-order-summary-grid">
  
        <div>
          <strong>
            주문수
          </strong>
  
          <span>
            ${orders.length}건
          </span>
        </div>
  
  
        <div>
          <strong>
            접수
          </strong>
  
          <span>
            ${receivedOrders.length}건
          </span>
        </div>
  
  
        <div>
          <strong>
            완료
          </strong>
  
          <span>
            ${completedOrders.length}건
          </span>
        </div>
  
  
        <div>
          <strong>
            매출합계
          </strong>
  
          <span>
            ${totalSales.toLocaleString()}원
          </span>
        </div>
  
  
        <div>
          <strong>
            평균객단가
          </strong>
  
          <span>
            ${averageAmount.toLocaleString()}원
          </span>
        </div>
  
  
        <div>
          <strong>
            정산예정금액
          </strong>
  
          <span>
            ${settlementAmount.toLocaleString()}원
          </span>
  
          <small
            class="${
              settlementComplete
                ? 'beauty-mobile-settlement-complete'
                : 'beauty-mobile-settlement-wait'
            }"
          >
            ${
              settlementComplete
                ? '완료'
                : '대기'
            }
          </small>
  
          ${
            isBeautySelectedHoliday
              ? `
                <em
                  style="
                    color:#d93025;
                    font-weight:700;
                  "
                >
                  공휴일
                </em>
              `
              : settlementTargetPayments.length > 0
                ? `
                  <em>
                    정산대상 ${settlementTargetPayments.length.toLocaleString()}건${
                      settlementPaymentDateLabel
                        ? ' · ' +
                          settlementPaymentDateLabel +
                          ' 결제건'
                        : ''
                    }
                  </em>
                `
                : ''
          }
  
        </div>
  
      </div>
    `


  if (
    orders.length === 0
  ) {

    orderList.innerHTML = `
      <div class="merchant-mobile-order-empty">
        예약 주문내역이 없습니다.
      </div>
    `

    return
  }


  orderList.innerHTML =
    orders
      .map(
        (
          order: any,
          index: number
        ) => {

          const orderNumber =
            order.order_no
              ?.split('-')[1] ||
            order.order_no ||
            index + 1


          const reservationDates =
            Array.isArray(
              order.items
            )
              ? Array.from(
                  new Set(
                    order.items.map(
                      (item: any) =>
                        item.reservation_date ||
                        order.reservation_date ||
                        '-'
                    )
                  )
                ).join('<br>')
              : (
                  order.reservation_date ||
                  '-'
                )


          const reservationTimes =
            Array.isArray(
              order.items
            )
              ? order.items
                  .map(
                    (item: any) =>
                      item.reservation_time ||
                      order.reservation_time ||
                      '-'
                  )
                  .join('<br>')
              : (
                  order.reservation_time ||
                  '-'
                )


          const beautyItems =
            Array.isArray(
              order.items
            )
              ? order.items
                  .map(
                    (item: any) => {

                      const staffName =
                        item.beauty_staff_name ||
                        (
                          item.beauty_staff_id ||
                          order.beauty_staff_id
                            ? '직원ID ' +
                              (
                                item.beauty_staff_id ||
                                order.beauty_staff_id
                              )
                            : '-'
                        )


                      return (
                        (
                          item.name ||
                          item.product_name ||
                          '-'
                        ) +
                        ' / ' +
                        staffName +
                        ' x ' +
                        Number(
                          item.quantity || 1
                        )
                      )

                    }
                  )
                  .join('<br>')
              : '-'


          const statusText =
            order.cancel_status ===
              '취소요청'
              ? '취소요청'
              : order.order_status ===
                  '취소완료'
                ? '취소완료'
                : order.order_status ===
                    '완료'
                  ? '완료'
                  : '접수'


          return `
            <div
              class="merchant-mobile-order-card beauty-mobile-order-card"
              data-status="${order.order_status || '접수'}"
            >

              <div class="merchant-mobile-order-card-top">

                <strong>
                  ${orderNumber}번
                </strong>

                <span>
                  ${Number(
                    order.total_amount || 0
                  ).toLocaleString()}원
                </span>

              </div>


              <div class="beauty-mobile-order-row">

                <span>
                  예약자
                </span>

                <strong>
                  ${order.customer_name || '-'}
                </strong>

              </div>


              <div class="beauty-mobile-order-row">

                <span>
                  연락처
                </span>

                <strong>
                  ${order.customer_phone || '-'}
                </strong>

              </div>


              <div class="beauty-mobile-order-row">

                <span>
                  예약일
                </span>

                <strong>
                  ${reservationDates}
                </strong>

              </div>


              <div class="beauty-mobile-order-row">

                <span>
                  예약시간
                </span>

                <strong>
                  ${reservationTimes}
                </strong>

              </div>


              <div class="beauty-mobile-order-service">

                <span>
                  서비스 / 직원
                </span>

                <strong>
                  ${beautyItems}
                </strong>

              </div>


              <div class="merchant-mobile-order-bottom">

                <span
                  class="merchant-mobile-order-status"
                  data-status="${statusText}"
                >
                  ${statusText}
                </span>


                ${
                  order.order_status ===
                  '완료'

                    ? `
                      <strong>
                        완료
                      </strong>
                    `

                    : `
                      <button
                        type="button"
                        class="beauty-mobile-order-complete"
                        data-id="${order.id}"
                      >
                        완료처리
                      </button>
                    `
                }

              </div>

            </div>
          `

        }
      )
      .join('')


  document
    .querySelectorAll<HTMLButtonElement>(
      '.beauty-mobile-order-complete'
    )
    .forEach(
      (button) => {

        button.addEventListener(
          'click',
          async () => {

            const orderId =
              Number(
                button.dataset.id ||
                0
              )


            if (!orderId) {
              return
            }


            const {
              error
            } =
              await supabase
                .from('orders')
                .update({
                  order_status:
                    '완료'
                })
                .eq(
                  'id',
                  orderId
                )


            if (error) {

              alert(
                '완료 처리 실패: ' +
                error.message
              )

              return
            }


            void renderBeautyOrders()

          }
        )

      }
    )

    let currentBeautyOrderFilter =
    '전체'

  let currentBeautyPage =
    1

  let currentBeautyPageSize =
    10


  const applyBeautyOrderView =
    () => {

      const cards =
        Array.from(
          document.querySelectorAll<HTMLElement>(
            '.beauty-mobile-order-card'
          )
        )


      const filteredCards =
        cards.filter(
          (card) => {

            const status =
              card.dataset.status ||
              '접수'


            if (
              currentBeautyOrderFilter ===
              '전체'
            ) {
              return true
            }


            if (
              currentBeautyOrderFilter ===
              '준비중'
            ) {
              return status !==
                '완료'
            }


            return status ===
              '완료'

          }
        )


      const totalPages =
        Math.max(
          1,
          Math.ceil(
            filteredCards.length /
            currentBeautyPageSize
          )
        )


      currentBeautyPage =
        Math.min(
          currentBeautyPage,
          totalPages
        )


      cards.forEach(
        (card) => {

          card.style.display =
            'none'

        }
      )


      const startIndex =
        (
          currentBeautyPage - 1
        ) *
        currentBeautyPageSize


      filteredCards
        .slice(
          startIndex,
          startIndex +
            currentBeautyPageSize
        )
        .forEach(
          (card) => {

            card.style.display =
              ''

          }
        )


      const pagination =
        document.querySelector<HTMLDivElement>(
          '#beauty-mobile-order-pagination'
        )


      if (!pagination) {
        return
      }


      pagination.innerHTML = `

        <select
          id="beauty-mobile-order-page-size"
        >

          <option value="10">
            10개씩 보기
          </option>

          <option value="20">
            20개씩 보기
          </option>

          <option value="30">
            30개씩 보기
          </option>
          <option value="50">
  50개씩 보기
</option>

<option value="100">
  100개씩 보기
</option>

        </select>


        <div
          class="merchant-mobile-order-page-buttons"
        >

          <button
            id="beauty-mobile-order-prev"
            type="button"
            ${
              currentBeautyPage <= 1
                ? 'disabled'
                : ''
            }
          >
            이전
          </button>

          <strong>
            ${currentBeautyPage} / ${totalPages}
          </strong>

          <button
            id="beauty-mobile-order-next"
            type="button"
            ${
              currentBeautyPage >= totalPages
                ? 'disabled'
                : ''
            }
          >
            다음
          </button>

        </div>
      `


      const sizeSelect =
        document.querySelector<HTMLSelectElement>(
          '#beauty-mobile-order-page-size'
        )


      if (sizeSelect) {

        sizeSelect.value =
          String(
            currentBeautyPageSize
          )


        sizeSelect.addEventListener(
          'change',
          () => {

            currentBeautyPageSize =
              Number(
                sizeSelect.value
              )

            currentBeautyPage =
              1

            applyBeautyOrderView()

          }
        )

      }


      document
        .querySelector(
          '#beauty-mobile-order-prev'
        )
        ?.addEventListener(
          'click',
          () => {

            if (
              currentBeautyPage <= 1
            ) {
              return
            }

            currentBeautyPage -= 1

            applyBeautyOrderView()

          }
        )


      document
        .querySelector(
          '#beauty-mobile-order-next'
        )
        ?.addEventListener(
          'click',
          () => {

            if (
              currentBeautyPage >=
              totalPages
            ) {
              return
            }

            currentBeautyPage += 1

            applyBeautyOrderView()

          }
        )

    }


  document
    .querySelectorAll<HTMLButtonElement>(
      '[data-beauty-status]'
    )
    .forEach(
      (button) => {

        button.addEventListener(
          'click',
          () => {

            currentBeautyOrderFilter =
              button.dataset
                .beautyStatus ||
              '전체'

            currentBeautyPage =
              1


            document
              .querySelectorAll<HTMLButtonElement>(
                '[data-beauty-status]'
              )
              .forEach(
                (item) => {

                  item.classList.remove(
                    'active'
                  )

                }
              )


            button.classList.add(
              'active'
            )


            applyBeautyOrderView()

          }
        )

      }
    )


  document
    .querySelector<HTMLButtonElement>(
      '[data-beauty-status="전체"]'
    )
    ?.classList.add(
      'active'
    )


  applyBeautyOrderView()
}

/* =========================================
   뷰티 모바일 직원관리
========================================= */

async function renderBeautyStaffMobile() {

  const merchantIdText =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    )


  if (!merchantIdText) {

    location.replace(
      '/merchant-app'
    )

    return
  }


  const merchantId =
    Number(
      merchantIdText
    )


  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) ||
    localStorage.getItem(
      'login_merchant_name'
    ) ||
    '가맹점'


  const {
    data,
    error
  } =
    await supabase
      .from('beauty_staff')
      .select('*')
      .eq(
        'merchant_id',
        merchantId
      )
      .order(
        'id',
        {
          ascending: false
        }
      )


  const staffList =
    data || []

    const workingCount =
    staffList.filter(
      (staff: any) =>
        (
          staff.status ||
          '근무중'
        ) === '근무중'
    ).length

  const stoppedCount =
    staffList.length -
    workingCount

    const beautyStaffToday =
    new Date()

  const beautyStaffWeekOffset =
    Number(
      sessionStorage.getItem(
        'beauty_mobile_staff_week_offset'
      ) || '0'
    )

  const beautyStaffMonday =
    new Date(
      beautyStaffToday
    )

  const beautyStaffCurrentDay =
    beautyStaffToday.getDay()

  const beautyStaffMondayOffset =
    beautyStaffCurrentDay === 0
      ? -6
      : 1 -
        beautyStaffCurrentDay

  beautyStaffMonday.setDate(
    beautyStaffToday.getDate() +
    beautyStaffMondayOffset +
    beautyStaffWeekOffset * 7
  )

  beautyStaffMonday.setHours(
    0,
    0,
    0,
    0
  )

  const beautyStaffWeekDates =
    Array.from(
      {
        length: 7
      },
      (_, index) => {

        const date =
          new Date(
            beautyStaffMonday
          )

        date.setDate(
          beautyStaffMonday.getDate() +
          index
        )

        const dateValue =
          date.getFullYear() +
          '-' +
          String(
            date.getMonth() + 1
          ).padStart(
            2,
            '0'
          ) +
          '-' +
          String(
            date.getDate()
          ).padStart(
            2,
            '0'
          )

        return {
          dateValue,

          dayLabel:
            [
              '월',
              '화',
              '수',
              '목',
              '금',
              '토',
              '일'
            ][index],

          dateLabel:
            String(
              date.getMonth() + 1
            ) +
            '/' +
            String(
              date.getDate()
            )
        }

      }
    )

  const beautyStaffWeekRangeText =
    beautyStaffWeekDates[0].dateLabel +
    ' ~ ' +
    beautyStaffWeekDates[6].dateLabel

    const beautyStaffWeekStart =
    beautyStaffWeekDates[0].dateValue

  const beautyStaffWeekEnd =
    beautyStaffWeekDates[6].dateValue


  const {
    data: beautyStaffWeeklyRows,
    error: beautyStaffWeeklyError
  } =
    await supabase
      .from(
        'beauty_staff_schedule'
      )
      .select(`
        staff_id,
        schedule_date,
        schedule_time,
        status,
        order_id
      `)
      .eq(
        'merchant_id',
        merchantId
      )
      .gte(
        'schedule_date',
        beautyStaffWeekStart
      )
      .lte(
        'schedule_date',
        beautyStaffWeekEnd
      )


  if (
    beautyStaffWeeklyError
  ) {

    alert(
      '주간 스케줄 조회 실패: ' +
      beautyStaffWeeklyError.message
    )

  }

  const beautyStaffDayTimes: string[] =
  []

for (
  let minutes = 0;
  minutes < 24 * 60;
  minutes += 30
) {

  const hour =
    String(
      Math.floor(
        minutes / 60
      )
    ).padStart(
      2,
      '0'
    )

  const minute =
    String(
      minutes % 60
    ).padStart(
      2,
      '0'
    )

  beautyStaffDayTimes.push(
    `${hour}:${minute}`
  )

}


const isBeautyMobileStaffDayOff = (
  staffId: number,
  dateValue: string
) => {

  return beautyStaffDayTimes.every(
    (time) => {

      const row =
        (
          beautyStaffWeeklyRows ||
          []
        ).find(
          (item: any) =>
            Number(
              item.staff_id
            ) === staffId &&
            String(
              item.schedule_date
            ) === dateValue &&
            String(
              item.schedule_time ||
              ''
            ).slice(
              0,
              5
            ) === time
        )

      if (
        row?.order_id ||
        row?.status ===
          '예약완료'
      ) {
        return true
      }

      return (
        row?.status ===
        '예약불가'
      )

    }
  )

}

  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>

          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>

        </div>

        <button
          id="beauty-mobile-staff-home"
          class="merchant-mobile-logout"
          type="button"
        >
          홈
        </button>

      </header>


      <main class="merchant-mobile-content">

        <div class="merchant-mobile-page-title">

          <h1>
            직원관리
          </h1>

          <span>
            등록 직원 ${staffList.length}명
          </span>

        </div>

        <button
  id="beauty-mobile-staff-create-open"
  type="button"
  class="merchant-mobile-product-create-open"
>
  + 직원 등록
</button>

<div class="merchant-mobile-order-summary">

  <span>
    총 직원 :
    <strong>
      ${staffList.length}명
    </strong>
  </span>

  <span>
    근무중 :
    <strong>
      ${workingCount}명
    </strong>
  </span>

  <span>
    근무중지 :
    <strong>
      ${stoppedCount}명
    </strong>
  </span>

</div>

        <div
          id="beauty-mobile-staff-list"
          class="merchant-mobile-order-list"
        >

          ${
            error

              ? `
                <div class="merchant-mobile-order-empty">
                  직원 조회 실패 :
                  ${error.message}
                </div>
              `

              : staffList.length === 0

                ? `
                  <div class="merchant-mobile-order-empty">
                    등록된 직원이 없습니다.
                  </div>
                `

                : staffList
                    .map(
                      (staff: any) => `

                        <div
                          class="merchant-mobile-order-card"
                        >

                          <div
                            class="merchant-mobile-order-card-top"
                          >

                            <strong>
                              ${
                                staff.staff_name ||
                                '이름 없음'
                              }
                            </strong>

                            <span>
                              ${
                                staff.status ||
                                '근무중'
                              }
                            </span>

                          </div>


                          ${
                            staff.photo_url
                              ? `
                                <div
                                  style="
                                    margin:12px 0;
                                    text-align:center;
                                  "
                                >
                                  <img
                                    src="${staff.photo_url}"
                                    alt=""
                                    style="
                                      width:90px;
                                      height:90px;
                                      object-fit:cover;
                                      border-radius:14px;
                                    "
                                  >
                                </div>
                              `
                              : ''
                          }


                          <div
                            class="beauty-mobile-order-row"
                          >

                            <span>
                              직원명
                            </span>

                            <strong>
                              ${
                                staff.staff_name ||
                                '-'
                              }
                            </strong>

                          </div>


                          <div
  class="beauty-mobile-order-row"
>

  <span>
    직급
  </span>

  <strong>
    ${
      staff.position ||
      '-'
    }
  </strong>

</div>


<button
  type="button"
  class="beauty-mobile-staff-schedule"
  data-staff-id="${staff.id}"
>
  스케줄관리
</button>

                        </div>

                      `
                    )
                    .join('')
          }

              </div>


        <div
          class="beauty-mobile-staff-weekly"
        >

          <div
            class="beauty-mobile-staff-weekly-head"
          >

            <h2>
              주간 근무표
            </h2>

            <div
              class="beauty-mobile-staff-week-nav"
            >

              <button
                id="beauty-mobile-staff-prev-week"
                type="button"
              >
                이전주
              </button>

              <strong>
                ${beautyStaffWeekRangeText}
              </strong>

              <button
                id="beauty-mobile-staff-next-week"
                type="button"
              >
                다음주
              </button>

            </div>

          </div>


          <div
            class="beauty-mobile-staff-week-scroll"
          >

            
  <div
  class="beauty-mobile-staff-week-list"
>

  ${
    beautyStaffWeekDates
      .map(
        (date) => `

          <div
            class="beauty-mobile-staff-day"
          >

            <div
              class="beauty-mobile-staff-day-title"
            >
              <strong>
                ${date.dayLabel}
              </strong>

              <span>
                ${date.dateLabel}
              </span>
            </div>


            <div
              class="beauty-mobile-staff-day-workers"
            >

              ${
                staffList
                  .map(
                    (staff: any) => {

                      const isDayOff =
                        isBeautyMobileStaffDayOff(
                          Number(
                            staff.id
                          ),
                          date.dateValue
                        )


                      return `
                        <button
                          type="button"
                          class="
                            beauty-mobile-staff-day-worker
                            beauty-mobile-staff-week-button
                            ${
                              isDayOff
                                ? 'beauty-mobile-staff-week-off'
                                : ''
                            }
                          "
                          data-staff-id="${staff.id}"
                          data-date="${date.dateValue}"
                          data-current-status="${
                            isDayOff
                              ? 'OFF'
                              : 'WORK'
                          }"
                        >

                          <strong>
                            ${
                              staff.staff_name ||
                              '이름 없음'
                            }
                          </strong>

                          <span>
                            ${
                              isDayOff
                                ? 'OFF'
                                : '근무'
                            }
                          </span>

                        </button>
                      `

                    }
                  )
                  .join('')
              }

            </div>

          </div>

        `
      )
      .join('')
  }

</div>

          </div>

        </div>


      </main>

    </div>
  `


  document
    .querySelector(
      '#beauty-mobile-staff-home'
    )
    ?.addEventListener(
      'click',
      () => {

        location.href =
          '/merchant-app/home'

      }
    )

    document
    .querySelectorAll<HTMLButtonElement>(
      '.beauty-mobile-staff-schedule'
    )
    .forEach(
      (button) => {

        button.addEventListener(
          'click',
          () => {

            const staffId =
              button.dataset.staffId

            if (!staffId) {
              return
            }

            location.href =
  '/merchant-app/beauty/schedule?staff_id=' +
  encodeURIComponent(
    staffId
  )

          }
        )

      }
    )

    document
    .querySelectorAll<HTMLButtonElement>(
      '.beauty-mobile-staff-week-button'
    )
    .forEach(
      (button) => {

        button.addEventListener(
          'click',
          async () => {

            const staffId =
              Number(
                button.dataset.staffId ||
                0
              )

            const scheduleDate =
              button.dataset.date ||
              ''

            const currentStatus =
              button.dataset.currentStatus ||
              'WORK'


            if (
              !staffId ||
              !scheduleDate
            ) {
              return
            }


            button.disabled =
              true


            /* =========================
               OFF → 근무
            ========================= */

            if (
              currentStatus ===
              'OFF'
            ) {

              const {
                error: workError
              } =
                await supabase
                  .from(
                    'beauty_staff_schedule'
                  )
                  .delete()
                  .eq(
                    'merchant_id',
                    merchantId
                  )
                  .eq(
                    'staff_id',
                    staffId
                  )
                  .eq(
                    'schedule_date',
                    scheduleDate
                  )
                  .is(
                    'order_id',
                    null
                  )


              if (workError) {

                alert(
                  '근무 전환 실패: ' +
                  workError.message
                )

                button.disabled =
                  false

                return
              }


              button.dataset.currentStatus =
                'WORK'

                const statusText =
                button.querySelector<HTMLSpanElement>(
                  'span'
                )
              
              if (statusText) {
                statusText.textContent =
                  '근무'
              }

              button.classList.remove(
                'beauty-mobile-staff-week-off'
              )

              button.disabled =
                false

              return
            }


            /* =========================
               근무 → OFF
            ========================= */

            const {
              data: dayScheduleRows,
              error: dayScheduleError
            } =
              await supabase
                .from(
                  'beauty_staff_schedule'
                )
                .select(`
                  schedule_time,
                  status,
                  order_id
                `)
                .eq(
                  'merchant_id',
                  merchantId
                )
                .eq(
                  'staff_id',
                  staffId
                )
                .eq(
                  'schedule_date',
                  scheduleDate
                )


            if (dayScheduleError) {

              alert(
                '직원 스케줄 조회 실패: ' +
                dayScheduleError.message
              )

              button.disabled =
                false

              return
            }


            const reservationTimes =
              new Set<string>()


            ;(
              dayScheduleRows ||
              []
            ).forEach(
              (row: any) => {

                if (
                  row.order_id ||
                  row.status ===
                    '예약완료'
                ) {

                  reservationTimes.add(
                    String(
                      row.schedule_time ||
                      ''
                    ).slice(
                      0,
                      5
                    )
                  )

                }

              }
            )


            const offRows =
              beautyStaffDayTimes
                .filter(
                  (time) =>
                    !reservationTimes.has(
                      time
                    )
                )
                .map(
                  (time) => ({
                    merchant_id:
                      merchantId,

                    staff_id:
                      staffId,

                    schedule_date:
                      scheduleDate,

                    schedule_time:
                      time,

                    status:
                      '예약불가'
                  })
                )


            const {
              error: offError
            } =
              await supabase
                .from(
                  'beauty_staff_schedule'
                )
                .upsert(
                  offRows,
                  {
                    onConflict:
                      'staff_id,schedule_date,schedule_time'
                  }
                )


            if (offError) {

              alert(
                'OFF 설정 실패: ' +
                offError.message
              )

              button.disabled =
                false

              return
            }


            button.dataset.currentStatus =
              'OFF'

              const statusText =
              button.querySelector<HTMLSpanElement>(
                'span'
              )
            
            if (statusText) {
              statusText.textContent =
                'OFF'
            }

            button.classList.add(
              'beauty-mobile-staff-week-off'
            )

            button.disabled =
              false

          }
        )

      }
    )

    document
    .querySelector(
      '#beauty-mobile-staff-prev-week'
    )
    ?.addEventListener(
      'click',
      () => {

        sessionStorage.setItem(
          'beauty_mobile_staff_week_offset',
          String(
            beautyStaffWeekOffset - 1
          )
        )

        void renderBeautyStaffMobile()

      }
    )


  document
    .querySelector(
      '#beauty-mobile-staff-next-week'
    )
    ?.addEventListener(
      'click',
      () => {

        sessionStorage.setItem(
          'beauty_mobile_staff_week_offset',
          String(
            beautyStaffWeekOffset + 1
          )
        )

        void renderBeautyStaffMobile()

      }
    )

    document
  .querySelector(
    '#beauty-mobile-staff-create-open'
  )
  ?.addEventListener(
    'click',
    () => {

      document
        .querySelector(
          '#beauty-mobile-staff-create-modal'
        )
        ?.remove()

      document.body.insertAdjacentHTML(
        'beforeend',
        `
          <div
            id="beauty-mobile-staff-create-modal"
            class="merchant-mobile-product-modal"
          >

            <div
              class="merchant-mobile-product-modal-box"
            >

              <h2>
                직원 등록
              </h2>

              <label>
                직원 사진
              </label>

              <input
                id="beauty-mobile-staff-photo"
                type="file"
                accept="image/*"
              >

              <div
                id="beauty-mobile-staff-photo-preview"
                class="merchant-mobile-product-preview"
              >
                <span>
                  사진 미리보기
                </span>
              </div>

              <label>
                직원명
              </label>

              <input
                id="beauty-mobile-staff-name"
                type="text"
                placeholder="예: 김민지"
              >

              <label>
                직급
              </label>

              <select
                id="beauty-mobile-staff-position"
              >
                <option value="원장">원장</option>
                <option value="실장">실장</option>
                <option value="디자이너" selected>디자이너</option>
                <option value="네일리스트">네일리스트</option>
                <option value="관리사">관리사</option>
                <option value="타투이스트">타투이스트</option>
                <option value="기타">기타</option>
              </select>

              <div
                class="merchant-mobile-product-modal-actions"
              >

                <button
                  id="beauty-mobile-staff-create-save"
                  type="button"
                >
                  직원 등록
                </button>

                <button
                  id="beauty-mobile-staff-create-close"
                  type="button"
                >
                  닫기
                </button>

              </div>

            </div>

          </div>
        `
      )

      document
        .querySelector(
          '#beauty-mobile-staff-create-close'
        )
        ?.addEventListener(
          'click',
          () => {

            document
              .querySelector(
                '#beauty-mobile-staff-create-modal'
              )
              ?.remove()

          }
        )

        const photoInput =
        document.querySelector<HTMLInputElement>(
          '#beauty-mobile-staff-photo'
        )

      const photoPreview =
        document.querySelector<HTMLDivElement>(
          '#beauty-mobile-staff-photo-preview'
        )


      photoInput
        ?.addEventListener(
          'change',
          () => {

            const file =
              photoInput.files?.[0]

            if (
              !file ||
              !photoPreview
            ) {
              return
            }


            if (
              !file.type.startsWith(
                'image/'
              )
            ) {

              alert(
                '이미지 파일만 선택할 수 있습니다.'
              )

              photoInput.value = ''

              return
            }


            const previewUrl =
              URL.createObjectURL(
                file
              )


            photoPreview.innerHTML = `
              <img
                src="${previewUrl}"
                alt=""
                style="
                  width:100%;
                  height:100%;
                  object-fit:cover;
                "
              >
            `

          }
        )


      document
        .querySelector(
          '#beauty-mobile-staff-create-save'
        )
        ?.addEventListener(
          'click',
          async () => {

            const staffName =
              (
                document.querySelector<HTMLInputElement>(
                  '#beauty-mobile-staff-name'
                )?.value || ''
              ).trim()


            const position =
              document.querySelector<HTMLSelectElement>(
                '#beauty-mobile-staff-position'
              )?.value ||
              '디자이너'


            const photoFile =
              photoInput?.files?.[0]


            if (!staffName) {

              alert(
                '직원명을 입력해주세요.'
              )

              return
            }


            if (!photoFile) {

              alert(
                '직원 사진을 선택해주세요.'
              )

              return
            }


            const saveButton =
              document.querySelector<HTMLButtonElement>(
                '#beauty-mobile-staff-create-save'
              )


            if (saveButton) {

              saveButton.disabled =
                true

              saveButton.textContent =
                '등록 중...'

            }


            const extension =
              photoFile.name
                .split('.')
                .pop()
                ?.toLowerCase() ||
              'jpg'


            const filePath =
              merchantId +
              '/' +
              Date.now() +
              '-' +
              crypto.randomUUID() +
              '.' +
              extension


            const {
              error: uploadError
            } =
              await supabase.storage
                .from(
                  'beauty-staff'
                )
                .upload(
                  filePath,
                  photoFile,
                  {
                    cacheControl:
                      '3600',

                    upsert:
                      false
                  }
                )


            if (uploadError) {

              alert(
                '직원 사진 업로드 실패: ' +
                uploadError.message
              )


              if (saveButton) {

                saveButton.disabled =
                  false

                saveButton.textContent =
                  '직원 등록'

              }

              return
            }


            const {
              data: publicUrlData
            } =
              supabase.storage
                .from(
                  'beauty-staff'
                )
                .getPublicUrl(
                  filePath
                )


            const photoUrl =
              publicUrlData.publicUrl


            const {
              error: insertError
            } =
              await supabase
                .from(
                  'beauty_staff'
                )
                .insert({
                  merchant_id:
                    merchantId,

                  staff_name:
                    staffName,

                  position:
                    position,

                  photo_url:
                    photoUrl,

                  phone:
                    '',

                  work_start:
                    '10:00',

                  work_end:
                    '19:00',

                  break_start:
                    null,

                  break_end:
                    null,

                  off_days:
                    [],

                  status:
                    '근무중'
                })


            if (insertError) {

              await supabase.storage
                .from(
                  'beauty-staff'
                )
                .remove([
                  filePath
                ])


              alert(
                '직원 등록 실패: ' +
                insertError.message
              )


              if (saveButton) {

                saveButton.disabled =
                  false

                saveButton.textContent =
                  '직원 등록'

              }

              return
            }


            alert(
              '직원이 등록되었습니다.'
            )


            document
              .querySelector(
                '#beauty-mobile-staff-create-modal'
              )
              ?.remove()


            void renderBeautyStaffMobile()

          }
        )

    }
  )

}

/* =========================================
   뷰티 모바일 직원 스케줄관리
========================================= */

async function renderBeautyScheduleMobile() {

  const merchantIdText =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    )

  if (!merchantIdText) {

    location.replace(
      '/merchant-app'
    )

    return
  }


  const merchantId =
    Number(
      merchantIdText
    )


  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) ||
    localStorage.getItem(
      'login_merchant_name'
    ) ||
    '가맹점'


  const params =
    new URLSearchParams(
      window.location.search
    )


  const staffId =
    Number(
      params.get(
        'staff_id'
      ) || 0
    )


  if (!staffId) {

    location.href =
      '/merchant-app/beauty/staff'

    return
  }


  const getBeautyMobileDate =
    (
      date: Date
    ) => {

      return new Intl.DateTimeFormat(
        'en-CA',
        {
          timeZone:
            'Asia/Seoul',

          year:
            'numeric',

          month:
            '2-digit',

          day:
            '2-digit'
        }
      ).format(
        date
      )

    }


  const today =
    getBeautyMobileDate(
      new Date()
    )


  const scheduleDate =
    params.get(
      'date'
    ) ||
    today


  const {
    data: staff,
    error: staffError
  } =
    await supabase
      .from(
        'beauty_staff'
      )
      .select(
        'id, staff_name, position, photo_url'
      )
      .eq(
        'merchant_id',
        merchantId
      )
      .eq(
        'id',
        staffId
      )
      .single()


  if (
    staffError ||
    !staff
  ) {

    alert(
      '직원 정보를 불러오지 못했습니다.'
    )

    location.href =
      '/merchant-app/beauty/staff'

    return
  }


  const {
    data: scheduleRows,
    error: scheduleError
  } =
    await supabase
      .from(
        'beauty_staff_schedule'
      )
      .select(`
        schedule_time,
        status,
        order_id
      `)
      .eq(
        'merchant_id',
        merchantId
      )
      .eq(
        'staff_id',
        staffId
      )
      .eq(
        'schedule_date',
        scheduleDate
      )


  if (scheduleError) {

    alert(
      '스케줄 조회 실패: ' +
      scheduleError.message
    )

    return
  }


  const scheduleMap =
    new Map<
      string,
      any
    >()


  ;(
    scheduleRows || []
  ).forEach(
    (
      row: any
    ) => {

      const time =
        String(
          row.schedule_time ||
          ''
        ).slice(
          0,
          5
        )

      if (time) {

        scheduleMap.set(
          time,
          row
        )

      }

    }
  )


  const times: string[] =
    []


  for (
    let minutes = 0;
    minutes < 24 * 60;
    minutes += 30
  ) {

    const hour =
      String(
        Math.floor(
          minutes / 60
        )
      ).padStart(
        2,
        '0'
      )


    const minute =
      String(
        minutes % 60
      ).padStart(
        2,
        '0'
      )


    times.push(
      hour +
      ':' +
      minute
    )

  }


  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>

          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>

        </div>


        <button
          id="beauty-mobile-schedule-back"
          class="merchant-mobile-logout"
          type="button"
        >
          이전
        </button>

      </header>


      <main class="merchant-mobile-content">

        <div class="merchant-mobile-page-title">

          <h1>
            스케줄관리
          </h1>

          <span>
            ${staff.staff_name}
          </span>

        </div>


        <div
          style="
            background:#ffffff;
            border:1px solid #e0e6ef;
            border-radius:16px;
            padding:16px;
            margin-bottom:14px;
          "
        >

          <strong
            style="
              display:block;
              font-size:18px;
              margin-bottom:4px;
            "
          >
            ${staff.staff_name}
          </strong>

          <span
            style="
              color:#7a8595;
              font-size:13px;
            "
          >
            ${staff.position || '-'}
          </span>

        </div>


        <div
          class="merchant-mobile-date-nav"
        >

          <button
            id="beauty-mobile-schedule-prev"
            type="button"
          >
            이전
          </button>

          <button
            id="beauty-mobile-schedule-today"
            type="button"
          >
            오늘
          </button>

          <button
            id="beauty-mobile-schedule-next"
            type="button"
          >
            다음
          </button>

          <button
            id="beauty-mobile-schedule-reset"
            type="button"
          >
            리셋
          </button>

        </div>


        <input
          id="beauty-mobile-schedule-date"
          type="date"
          value="${scheduleDate}"
          style="
            width:100%;
            height:44px;
            margin-top:10px;
            padding:0 12px;
            border:1px solid #d7e0eb;
            border-radius:10px;
            background:#ffffff;
            box-sizing:border-box;
          "
        >


        <div
          style="
            display:grid;
            grid-template-columns:1fr 1fr;
            gap:8px;
            margin:14px 0;
          "
        >

          <button
            id="beauty-mobile-schedule-all-on"
            type="button"
            class="merchant-mobile-btn-primary"
          >
            전체 ON
          </button>

          <button
            id="beauty-mobile-schedule-all-off"
            type="button"
            class="merchant-mobile-btn-secondary"
          >
            전체 OFF
          </button>

        </div>


        <div
  style="
    display:grid;
    grid-template-columns:repeat(2, minmax(0, 1fr));
    gap:7px;
    padding-bottom:30px;
  "
>

          ${
            times
              .map(
                (
                  time
                ) => {

                  const row =
                    scheduleMap.get(
                      time
                    )


                  const status =
                    String(
                      row?.status ||
                      '예약가능'
                    )


                  const orderLinked =
                    !!row?.order_id


                  const statusColor =
                    status ===
                    '예약가능'
                      ? '#15803d'
                      : status ===
                          '예약불가'
                        ? '#dc2626'
                        : status ===
                            '예약완료'
                          ? '#2563eb'
                          : '#ca8a04'


                  return `
                    <div
  style="
    display:grid;
    grid-template-columns:48px minmax(0, 1fr);
    align-items:center;
    gap:5px;
    min-height:50px;
    padding:6px 7px;
    background:#ffffff;
    border:1px solid #e0e6ef;
    border-radius:10px;
  "
>

                      <strong
  style="
    text-align:center;
    font-size:12px;
  "
>
  ${time}
</strong>


                      <select
                        class="beauty-mobile-schedule-status"
                        data-time="${time}"
                        data-order-linked="${
                          orderLinked
                            ? 'true'
                            : 'false'
                        }"
                        style="
                          width:100%;
                          height:40px;
                          padding:0 10px;
                          border:1px solid #d7e0eb;
                          border-radius:9px;
                          background:#ffffff;
                          color:${statusColor};
                          font-size:11px;
                          font-weight:800;
                        "
                      >

                        <option
                          value="예약가능"
                          ${
                            status ===
                            '예약가능'
                              ? 'selected'
                              : ''
                          }
                        >
                          예약가능
                        </option>

                        <option
                          value="예약불가"
                          ${
                            status ===
                            '예약불가'
                              ? 'selected'
                              : ''
                          }
                        >
                          예약불가
                        </option>

                        <option
                          value="휴게"
                          ${
                            status ===
                            '휴게'
                              ? 'selected'
                              : ''
                          }
                        >
                          휴게
                        </option>

                        <option
                          value="예약완료"
                          ${
                            status ===
                            '예약완료'
                              ? 'selected'
                              : ''
                          }
                        >
                          예약완료
                        </option>

                      </select>

                    </div>
                  `

                }
              )
              .join('')
          }

        </div>

      </main>

    </div>
  `


  const moveScheduleDate =
    (
      amount: number
    ) => {

      const date =
        new Date(
          scheduleDate +
          'T00:00:00+09:00'
        )

      date.setDate(
        date.getDate() +
        amount
      )

      const nextDate =
        getBeautyMobileDate(
          date
        )

      location.href =
        '/merchant-app/beauty/schedule' +
        '?staff_id=' +
        encodeURIComponent(
          String(
            staffId
          )
        ) +
        '&date=' +
        encodeURIComponent(
          nextDate
        )

    }


  document
    .querySelector(
      '#beauty-mobile-schedule-back'
    )
    ?.addEventListener(
      'click',
      () => {

        location.href =
          '/merchant-app/beauty/staff'

      }
    )


  document
    .querySelector(
      '#beauty-mobile-schedule-prev'
    )
    ?.addEventListener(
      'click',
      () => {

        moveScheduleDate(
          -1
        )

      }
    )


  document
    .querySelector(
      '#beauty-mobile-schedule-next'
    )
    ?.addEventListener(
      'click',
      () => {

        moveScheduleDate(
          1
        )

      }
    )


  document
    .querySelector(
      '#beauty-mobile-schedule-today'
    )
    ?.addEventListener(
      'click',
      () => {

        location.href =
          '/merchant-app/beauty/schedule' +
          '?staff_id=' +
          encodeURIComponent(
            String(
              staffId
            )
          ) +
          '&date=' +
          encodeURIComponent(
            today
          )

      }
    )


  document
    .querySelector<HTMLInputElement>(
      '#beauty-mobile-schedule-date'
    )
    ?.addEventListener(
      'change',
      (
        event
      ) => {

        const date =
          (
            event.target as HTMLInputElement
          ).value

        if (!date) {
          return
        }

        location.href =
          '/merchant-app/beauty/schedule' +
          '?staff_id=' +
          encodeURIComponent(
            String(
              staffId
            )
          ) +
          '&date=' +
          encodeURIComponent(
            date
          )

      }
    )


  const getStatusColor =
    (
      status: string
    ) => {

      if (
        status ===
        '예약가능'
      ) {
        return '#15803d'
      }

      if (
        status ===
        '예약불가'
      ) {
        return '#dc2626'
      }

      if (
        status ===
        '예약완료'
      ) {
        return '#2563eb'
      }

      return '#ca8a04'

    }


  document
    .querySelectorAll<HTMLSelectElement>(
      '.beauty-mobile-schedule-status'
    )
    .forEach(
      (
        select
      ) => {

        select.addEventListener(
          'change',
          async () => {

            const time =
              select.dataset.time ||
              ''

            const status =
              select.value


            if (!time) {
              return
            }


            select.disabled =
              true


            const {
              error
            } =
              await supabase
                .from(
                  'beauty_staff_schedule'
                )
                .upsert(
                  {
                    merchant_id:
                      merchantId,

                    staff_id:
                      staffId,

                    schedule_date:
                      scheduleDate,

                    schedule_time:
                      time,

                    status:
                      status
                  },
                  {
                    onConflict:
                      'staff_id,schedule_date,schedule_time'
                  }
                )


            if (error) {

              alert(
                '스케줄 저장 실패: ' +
                error.message
              )

              select.disabled =
                false

              return
            }


            select.style.color =
              getStatusColor(
                status
              )


            select.disabled =
              false

          }
        )

      }
    )


  const setAllSchedule =
    async (
      status:
        '예약가능' |
        '예약불가'
    ) => {

      const selects =
        Array.from(
          document.querySelectorAll<HTMLSelectElement>(
            '.beauty-mobile-schedule-status'
          )
        )


      const editableSelects =
        selects.filter(
          (
            select
          ) =>
            select.dataset
              .orderLinked !==
            'true'
        )


      if (
        editableSelects.length ===
        0
      ) {
        return
      }


      const rows =
        editableSelects.map(
          (
            select
          ) => ({

            merchant_id:
              merchantId,

            staff_id:
              staffId,

            schedule_date:
              scheduleDate,

            schedule_time:
              select.dataset.time,

            status:
              status

          })
        )


      const {
        error
      } =
        await supabase
          .from(
            'beauty_staff_schedule'
          )
          .upsert(
            rows,
            {
              onConflict:
                'staff_id,schedule_date,schedule_time'
            }
          )


      if (error) {

        alert(
          '전체 스케줄 저장 실패: ' +
          error.message
        )

        return
      }


      editableSelects.forEach(
        (
          select
        ) => {

          select.value =
            status

          select.style.color =
            getStatusColor(
              status
            )

        }
      )

    }


  document
    .querySelector(
      '#beauty-mobile-schedule-all-on'
    )
    ?.addEventListener(
      'click',
      async () => {

        await setAllSchedule(
          '예약가능'
        )

      }
    )


  document
    .querySelector(
      '#beauty-mobile-schedule-all-off'
    )
    ?.addEventListener(
      'click',
      async () => {

        await setAllSchedule(
          '예약불가'
        )

      }
    )


  document
    .querySelector(
      '#beauty-mobile-schedule-reset'
    )
    ?.addEventListener(
      'click',
      async () => {

        if (
          !confirm(
            '예약완료 시간을 제외하고 스케줄을 초기화할까요?'
          )
        ) {
          return
        }


        const {
          error
        } =
          await supabase
            .from(
              'beauty_staff_schedule'
            )
            .delete()
            .eq(
              'merchant_id',
              merchantId
            )
            .eq(
              'staff_id',
              staffId
            )
            .eq(
              'schedule_date',
              scheduleDate
            )
            .is(
              'order_id',
              null
            )


        if (error) {

          alert(
            '스케줄 초기화 실패: ' +
            error.message
          )

          return
        }


        document
          .querySelectorAll<HTMLSelectElement>(
            '.beauty-mobile-schedule-status'
          )
          .forEach(
            (
              select
            ) => {

              if (
                select.dataset
                  .orderLinked ===
                'true'
              ) {
                return
              }

              select.value =
                '예약가능'

              select.style.color =
                '#15803d'

            }
          )

      }
    )

}

/* =========================================
   뷰티 모바일 영업시간관리
========================================= */

async function renderBeautyHoursMobile() {

  const merchantIdText =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    ) ||
    ''

  const merchantId =
    Number(
      merchantIdText
    )

    const merchantName =
  sessionStorage.getItem(
    'login_merchant_name'
  ) ||
  localStorage.getItem(
    'login_merchant_name'
  ) ||
  '가맹점'

  if (!merchantId) {

    alert(
      '가맹점 정보를 찾을 수 없습니다.'
    )

    return
  }


  const {
    data: businessHoursData,
    error: businessHoursError
  } =
    await supabase
      .from(
        'beauty_business_hours'
      )
      .select(`
        id,
        weekday,
        open_time,
        close_time,
        is_closed,
        is_24_hours
      `)
      .eq(
        'merchant_id',
        merchantId
      )
      .order(
        'weekday',
        {
          ascending: true
        }
      )


  if (businessHoursError) {

    alert(
      '영업시간 조회 실패: ' +
      businessHoursError.message
    )

    return
  }


  const weekdayList = [
    {
      value: 1,
      label: '월요일'
    },
    {
      value: 2,
      label: '화요일'
    },
    {
      value: 3,
      label: '수요일'
    },
    {
      value: 4,
      label: '목요일'
    },
    {
      value: 5,
      label: '금요일'
    },
    {
      value: 6,
      label: '토요일'
    },
    {
      value: 0,
      label: '일요일'
    }
  ]


  const businessHoursMap =
    new Map<number, any>()


  ;(
    businessHoursData || []
  ).forEach(
    (row: any) => {

      businessHoursMap.set(
        Number(
          row.weekday
        ),
        row
      )

    }
  )


  const beautyBusinessTimes:
    string[] = []


  for (
    let minutes = 0;
    minutes < 24 * 60;
    minutes += 30
  ) {

    const hour =
      String(
        Math.floor(
          minutes / 60
        )
      ).padStart(
        2,
        '0'
      )

    const minute =
      String(
        minutes % 60
      ).padStart(
        2,
        '0'
      )

    beautyBusinessTimes.push(
      `${hour}:${minute}`
    )

  }


  app.innerHTML = `
  <div class="merchant-mobile-home">

    <header class="merchant-mobile-header">

      <div>

        <div class="merchant-mobile-brand">
          NXG PICK
        </div>

        <div class="merchant-mobile-store">
          ${nxgMerchantStoreHeading(merchantName)}
        </div>

      </div>

      <button
        id="beauty-mobile-hours-home"
        class="merchant-mobile-logout"
        type="button"
      >
        홈
      </button>

    </header>


    <main class="merchant-mobile-content">

      <div class="merchant-mobile-page-title">

        <h1>
          영업시간
        </h1>

        <span>
          영업시간 및 휴무 설정
        </span>

      </div>


      <div
        id="beauty-mobile-hours-list"
        style="
          display:flex;
          flex-direction:column;
          gap:12px;
        "
      >

        ${
          weekdayList
            .map(
              (day) => {

                const saved =
                  businessHoursMap.get(
                    day.value
                  )

                const openTime =
                  String(
                    saved?.open_time ||
                    '10:00'
                  ).slice(
                    0,
                    5
                  )

                const closeTime =
                  String(
                    saved?.close_time ||
                    '21:00'
                  ).slice(
                    0,
                    5
                  )

                const isClosed =
                  saved?.is_closed ===
                  true

                const is24Hours =
                  saved?.is_24_hours ===
                  true


                return `
                  <div
                    class="beauty-mobile-hours-row"
                    data-weekday="${day.value}"
                    style="
                      padding:16px;
                      background:#ffffff;
                      border:1px solid #e2e8f0;
                      border-radius:14px;
                      box-sizing:border-box;
                    "
                  >

                    <strong
                      style="
                        display:block;
                        margin-bottom:12px;
                        font-size:17px;
                      "
                    >
                      ${day.label}
                    </strong>


                    <div
                      style="
                        display:grid;
                        grid-template-columns:
                          minmax(0,1fr)
                          minmax(0,1fr);
                        gap:8px;
                      "
                    >

                      <select
                        class="beauty-mobile-hours-open"
                        ${
                          isClosed ||
                          is24Hours
                            ? 'disabled'
                            : ''
                        }
                        style="
                          width:100%;
                          min-width:0;
                          height:42px;
                          border:1px solid #cbd5e1;
                          border-radius:8px;
                          padding:0 8px;
                          box-sizing:border-box;
                        "
                      >

                        ${
                          beautyBusinessTimes
                            .map(
                              (time) => `
                                <option
                                  value="${time}"
                                  ${
                                    time === openTime
                                      ? 'selected'
                                      : ''
                                  }
                                >
                                  ${time}
                                </option>
                              `
                            )
                            .join('')
                        }

                      </select>


                      <select
                        class="beauty-mobile-hours-close"
                        ${
                          isClosed ||
                          is24Hours
                            ? 'disabled'
                            : ''
                        }
                        style="
                          width:100%;
                          min-width:0;
                          height:42px;
                          border:1px solid #cbd5e1;
                          border-radius:8px;
                          padding:0 8px;
                          box-sizing:border-box;
                        "
                      >

                        ${
                          beautyBusinessTimes
                            .map(
                              (time) => `
                                <option
                                  value="${time}"
                                  ${
                                    time === closeTime
                                      ? 'selected'
                                      : ''
                                  }
                                >
                                  ${time}
                                </option>
                              `
                            )
                            .join('')
                        }

                      </select>

                    </div>


                    <div
                      style="
                        display:flex;
                        align-items:center;
                        gap:20px;
                        margin-top:12px;
                      "
                    >

                      <label
                        style="
                          display:flex;
                          align-items:center;
                          gap:6px;
                          cursor:pointer;
                        "
                      >

                        <input
                          class="beauty-mobile-hours-closed"
                          type="checkbox"
                          ${
                            isClosed
                              ? 'checked'
                              : ''
                          }
                        >

                        휴무

                      </label>


                      <label
                        style="
                          display:flex;
                          align-items:center;
                          gap:6px;
                          cursor:pointer;
                        "
                      >

                        <input
                          class="beauty-mobile-hours-24"
                          type="checkbox"
                          ${
                            is24Hours
                              ? 'checked'
                              : ''
                          }
                        >

                        24시간

                      </label>

                    </div>

                  </div>
                `
              }
            )
            .join('')
        }

      </div>


      <button
        id="beauty-mobile-hours-save"
        type="button"
        style="
          width:100%;
          height:50px;
          margin-top:20px;
          border:0;
          border-radius:12px;
          background:#111827;
          color:#ffffff;
          font-size:16px;
          font-weight:800;
          cursor:pointer;
        "
      >
        영업시간 저장
      </button>

        </main>

  </div>
`

  document
  .querySelector(
    '#beauty-mobile-hours-home'
  )
  ?.addEventListener(
    'click',
    () => {
      location.href =
        '/merchant-app/home'
    }
  )

  document
    .querySelectorAll<HTMLElement>(
      '.beauty-mobile-hours-row'
    )
    .forEach(
      (row) => {

        const openSelect =
          row.querySelector<HTMLSelectElement>(
            '.beauty-mobile-hours-open'
          )

        const closeSelect =
          row.querySelector<HTMLSelectElement>(
            '.beauty-mobile-hours-close'
          )

        const closedCheckbox =
          row.querySelector<HTMLInputElement>(
            '.beauty-mobile-hours-closed'
          )

        const hours24Checkbox =
          row.querySelector<HTMLInputElement>(
            '.beauty-mobile-hours-24'
          )


        const updateState =
          () => {

            if (
              !openSelect ||
              !closeSelect ||
              !closedCheckbox ||
              !hours24Checkbox
            ) {
              return
            }


            openSelect.disabled =
              closedCheckbox.checked ||
              hours24Checkbox.checked


            closeSelect.disabled =
              closedCheckbox.checked ||
              hours24Checkbox.checked

          }


        closedCheckbox
          ?.addEventListener(
            'change',
            updateState
          )


        hours24Checkbox
          ?.addEventListener(
            'change',
            updateState
          )

      }
    )


  document
    .querySelector(
      '#beauty-mobile-hours-save'
    )
    ?.addEventListener(
      'click',
      async () => {

        const rows =
          Array.from(
            document.querySelectorAll<HTMLElement>(
              '.beauty-mobile-hours-row'
            )
          )


        const saveRows =
          rows.map(
            (row) => {

              const weekday =
                Number(
                  row.dataset.weekday
                )


              const openTime =
                row.querySelector<HTMLSelectElement>(
                  '.beauty-mobile-hours-open'
                )?.value ||
                '10:00'


              const closeTime =
                row.querySelector<HTMLSelectElement>(
                  '.beauty-mobile-hours-close'
                )?.value ||
                '21:00'


              const isClosed =
                row.querySelector<HTMLInputElement>(
                  '.beauty-mobile-hours-closed'
                )?.checked ||
                false


              const is24Hours =
                row.querySelector<HTMLInputElement>(
                  '.beauty-mobile-hours-24'
                )?.checked ||
                false


              return {

                merchant_id:
                  merchantId,

                weekday:
                  weekday,

                open_time:
                  isClosed ||
                  is24Hours
                    ? null
                    : openTime,

                close_time:
                  isClosed ||
                  is24Hours
                    ? null
                    : closeTime,

                is_closed:
                  isClosed,

                is_24_hours:
                  is24Hours

              }

            }
          )


        const {
          error: saveHoursError
        } =
          await supabase
            .from(
              'beauty_business_hours'
            )
            .upsert(
              saveRows,
              {
                onConflict:
                  'merchant_id,weekday'
              }
            )


        if (saveHoursError) {

          alert(
            '영업시간 저장 실패: ' +
            saveHoursError.message
          )

          return
        }


        alert(
          '영업시간이 저장되었습니다.'
        )

      }
    )

}

/* =========================================
   호텔 직원 모바일 주문관리
========================================= */

async function renderHotelOrdersMobile() {

  const merchantIdText =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    )


  const hotelStaffMode =
    sessionStorage.getItem(
      'hotel_staff_mode'
    ) ||
    localStorage.getItem(
      'hotel_staff_mode'
    )


  const staffId =
    Number(
      sessionStorage.getItem(
        'hotel_staff_id'
      ) ||
      localStorage.getItem(
        'hotel_staff_id'
      ) ||
      0
    )


  const staffName =
    sessionStorage.getItem(
      'hotel_staff_name'
    ) ||
    localStorage.getItem(
      'hotel_staff_name'
    ) ||
    ''


  if (
    !merchantIdText ||
    hotelStaffMode !== 'true' ||
    !staffId ||
    !staffName
  ) {

    location.replace(
      '/merchant-app'
    )

    return
  }


  const merchantId =
    Number(
      merchantIdText
    )


  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) ||
    localStorage.getItem(
      'login_merchant_name'
    ) ||
    '호텔'


  const params =
    new URLSearchParams(
      location.search
    )


  const getKoreaDate = (
    date: Date
  ) => {

    return new Intl.DateTimeFormat(
      'en-CA',
      {
        timeZone:
          'Asia/Seoul',

        year:
          'numeric',

        month:
          '2-digit',

        day:
          '2-digit'
      }
    ).format(
      date
    )
  }


  const today =
    getKoreaDate(
      new Date()
    )


  const selectedDate =
    params.get(
      'date'
    ) ||
    today


  const startIso =
    new Date(
      selectedDate +
      'T00:00:00+09:00'
    ).toISOString()


  const endIso =
    new Date(
      selectedDate +
      'T23:59:59.999+09:00'
    ).toISOString()


  const {
    data: orderData,
    error: orderError
  } =
    await supabase
      .from(
        'orders'
      )
      .select('*')
      .eq(
        'merchant_id',
        merchantId
      )
      .gte(
        'created_at',
        startIso
      )
      .lte(
        'created_at',
        endIso
      )
      .order(
        'created_at',
        {
          ascending:
            false
        }
      )


  if (orderError) {

    alert(
      '호텔 주문 조회 실패: ' +
      orderError.message
    )

    return
  }


  const orders =
    orderData ||
    []


  const newCount =
    orders.filter(
      (order: any) =>
        (
          order.hotel_service_status ||
          '신규'
        ) === '신규'
    ).length


  const processingCount =
    orders.filter(
      (order: any) =>
        order.hotel_service_status ===
        '처리중'
    ).length


  const completedCount =
    orders.filter(
      (order: any) =>
        order.hotel_service_status ===
        '완료'
    ).length


  const formatTime =
    (
      value:
        string |
        null |
        undefined
    ) => {

      if (!value) {
        return '-'
      }


      return new Date(
        value
      ).toLocaleTimeString(
        'ko-KR',
        {
          hour:
            '2-digit',

          minute:
            '2-digit'
        }
      )
    }


  const moveDate =
    (
      amount: number
    ) => {

      const date =
        new Date(
          selectedDate +
          'T00:00:00+09:00'
        )


      date.setDate(
        date.getDate() +
        amount
      )


      return getKoreaDate(
        date
      )
    }


  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>

          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>

        </div>


        <button
          id="hotel-staff-mobile-logout"
          class="merchant-mobile-logout"
          type="button"
        >
          로그아웃
        </button>

      </header>


      <main class="merchant-mobile-content">

        <div class="merchant-mobile-page-title">

          <div>

            <h1>
              호텔 주문
            </h1>

            <span>
              ${staffName} 직원
            </span>

          </div>

        </div>


        <div
  class="merchant-mobile-date-nav"
  style="
    width:100%;
    max-width:none;
    display:grid;
    grid-template-columns:repeat(3, minmax(0, 1fr));
    gap:6px;
  "
>

          <button
            id="hotel-staff-order-prev"
            type="button"
            style="width:100%;"
          >
            이전
          </button>


          <button
            id="hotel-staff-order-today"
            type="button"
            style="width:100%;"
          >
            오늘
          </button>


          <button
            id="hotel-staff-order-next"
            type="button"
            style="width:100%;"
          >
            다음
          </button>

        </div>


        <div
          style="
            text-align:center;
            font-size:15px;
            font-weight:700;
            margin:14px 0;
          "
        >
          ${selectedDate}
        </div>


        <div
          class="beauty-mobile-order-summary-grid"
        >

          <div
            class="merchant-mobile-order-summary-card"
          >

            <span>
              신규
            </span>

            <strong>
              ${newCount}건
            </strong>

          </div>


          <div
            class="merchant-mobile-order-summary-card"
          >

            <span>
              처리중
            </span>

            <strong>
              ${processingCount}건
            </strong>

          </div>


          <div
            class="merchant-mobile-order-summary-card"
          >

            <span>
              완료
            </span>

            <strong>
              ${completedCount}건
            </strong>

          </div>

        </div>


        <div
          class="merchant-mobile-order-list"
          style="margin-top:18px;"
        >

          ${
            orders.length === 0

              ? `
                <div
                  class="merchant-mobile-order-empty"
                >
                  오늘 접수된 객실 주문이 없습니다.
                </div>
              `

              : orders
                  .map(
                    (
                      order:
                        any
                    ) => {

                      const status =
                        order.hotel_service_status ||
                        '신규'


                      const roomNumber =
                        order.room_number ||
                        '-'


                      const items =
                        Array.isArray(
                          order.items
                        )
                          ? order.items
                          : []


                      const itemText =
                        items.length > 0

                          ? items
                              .map(
                                (
                                  item:
                                    any
                                ) => {

                                  const name =
                                    item.name ||
                                    item.product_name ||
                                    '-'


                                  const quantity =
                                    Number(
                                      item.quantity ||
                                      item.qty ||
                                      1
                                    )


                                  return (
                                    name +
                                    ' × ' +
                                    quantity
                                  )
                                }
                              )
                              .join(
                                '<br>'
                              )

                          : '-'


                      const acceptedName =
                        order
                          .hotel_accepted_by_staff_name ||
                        ''


                      const completedName =
                        order
                          .hotel_completed_by_staff_name ||
                        ''


                      const isMyOrder =
                        Number(
                          order
                            .hotel_accepted_by_staff_id ||
                          0
                        ) ===
                        staffId


                      let actionHtml =
                        ''


                      if (
                        status ===
                        '신규'
                      ) {

                        actionHtml = `
                          <button
                            type="button"
                            class="hotel-staff-order-start"
                            data-id="${order.id}"
                            style="
                              width:100%;
                              margin-top:14px;
                              padding:14px;
                              border:0;
                              border-radius:10px;
                              font-weight:800;
                              cursor:pointer;
                            "
                          >
                            처리 시작
                          </button>
                        `

                      } else if (
                        status ===
                        '처리중' &&
                        isMyOrder
                      ) {

                        actionHtml = `
                          <button
                            type="button"
                            class="hotel-staff-order-complete"
                            data-id="${order.id}"
                            style="
                              width:100%;
                              margin-top:14px;
                              padding:14px;
                              border:0;
                              border-radius:10px;
                              font-weight:800;
                              cursor:pointer;
                            "
                          >
                            처리 완료
                          </button>
                        `

                      } else if (
                        status ===
                        '처리중'
                      ) {

                        actionHtml = `
                          <div
                            style="
                              margin-top:14px;
                              padding:13px;
                              border-radius:10px;
                              text-align:center;
                              font-weight:800;
                              background:#f3f4f6;
                            "
                          >
                            ${
                              acceptedName ||
                              '다른 직원'
                            } 처리중
                          </div>
                        `

                      } else {

                        actionHtml = `
                          <div
                            style="
                              margin-top:14px;
                              padding:13px;
                              border-radius:10px;
                              text-align:center;
                              font-weight:800;
                              background:#f3f4f6;
                            "
                          >
                            ${
                              completedName ||
                              acceptedName ||
                              '직원'
                            } 처리완료
                          </div>
                        `
                      }


                      return `
                        <article
                          class="merchant-mobile-order-card"
                        >

                          <div
                            style="
                              display:flex;
                              align-items:flex-start;
                              justify-content:space-between;
                              gap:12px;
                              margin-bottom:14px;
                            "
                          >

                            <div>

                              <div
                                style="
                                  font-size:12px;
                                  opacity:.65;
                                  margin-bottom:3px;
                                "
                              >
                                객실
                              </div>

                              <strong
                                style="
                                  font-size:28px;
                                  line-height:1;
                                "
                              >
                                ROOM ${roomNumber}
                              </strong>

                            </div>


                            <span
                              style="
                                padding:7px 11px;
                                border-radius:999px;
                                font-size:13px;
                                font-weight:800;
                                background:#f3f4f6;
                              "
                            >
                              ${status}
                            </span>

                          </div>


                          <div
                            class="beauty-mobile-order-row"
                          >

                            <span>
                              주문시간
                            </span>

                            <strong>
                              ${
                                formatTime(
                                  order.created_at
                                )
                              }
                            </strong>

                          </div>


                          <div
                            class="beauty-mobile-order-row"
                          >

                            <span>
                              주문내용
                            </span>

                            <strong
                              style="
                                text-align:right;
                                line-height:1.6;
                              "
                            >
                              ${itemText}
                            </strong>

                          </div>


                          ${
                            order.customer_request

                              ? `
                                <div
                                  class="beauty-mobile-order-row"
                                >

                                  <span>
                                    요청사항
                                  </span>

                                  <strong
                                    style="
                                      text-align:right;
                                    "
                                  >
                                    ${order.customer_request}
                                  </strong>

                                </div>
                              `

                              : ''
                          }


                          ${
                            status === '처리중'

                              ? `
                                <div
                                  class="beauty-mobile-order-row"
                                >

                                  <span>
                                    담당직원
                                  </span>

                                  <strong>
                                    ${
                                      acceptedName ||
                                      '-'
                                    }
                                  </strong>

                                </div>


                                <div
                                  class="beauty-mobile-order-row"
                                >

                                  <span>
                                    처리시작
                                  </span>

                                  <strong>
                                    ${
                                      formatTime(
                                        order
                                          .hotel_accepted_at
                                      )
                                    }
                                  </strong>

                                </div>
                              `

                              : ''
                          }


                          ${
                            status === '완료'

                              ? `
                                <div
                                  class="beauty-mobile-order-row"
                                >

                                  <span>
                                    완료직원
                                  </span>

                                  <strong>
                                    ${
                                      completedName ||
                                      acceptedName ||
                                      '-'
                                    }
                                  </strong>

                                </div>


                                <div
                                  class="beauty-mobile-order-row"
                                >

                                  <span>
                                    완료시간
                                  </span>

                                  <strong>
                                    ${
                                      formatTime(
                                        order
                                          .hotel_completed_at
                                      )
                                    }
                                  </strong>

                                </div>
                              `

                              : ''
                          }


                          ${actionHtml}

                        </article>
                      `
                    }
                  )
                  .join('')
          }

        </div>

      </main>

    </div>
  `


  document
    .querySelector(
      '#hotel-staff-order-prev'
    )
    ?.addEventListener(
      'click',
      () => {

        location.href =
          '/merchant-app/hotel/orders?date=' +
          moveDate(-1)
      }
    )


  document
    .querySelector(
      '#hotel-staff-order-today'
    )
    ?.addEventListener(
      'click',
      () => {

        location.href =
          '/merchant-app/hotel/orders?date=' +
          today
      }
    )


  document
    .querySelector(
      '#hotel-staff-order-next'
    )
    ?.addEventListener(
      'click',
      () => {

        location.href =
          '/merchant-app/hotel/orders?date=' +
          moveDate(1)
      }
    )


  document
    .querySelectorAll<HTMLButtonElement>(
      '.hotel-staff-order-start'
    )
    .forEach(
      (
        button
      ) => {

        button.addEventListener(
          'click',
          async () => {

            const orderId =
              Number(
                button.dataset.id ||
                0
              )


            if (!orderId) {
              return
            }


            button.disabled =
              true


            const {
              data,
              error
            } =
              await supabase
                .from(
                  'orders'
                )
                .update({
                  hotel_service_status:
                    '처리중',

                  hotel_accepted_by_staff_id:
                    staffId,

                  hotel_accepted_by_staff_name:
                    staffName,

                  hotel_accepted_at:
                    new Date()
                      .toISOString()
                })
                .eq(
                  'id',
                  orderId
                )
                .eq(
                  'merchant_id',
                  merchantId
                )
                .eq(
                  'hotel_service_status',
                  '신규'
                )
                .select(
                  'id'
                )


            if (error) {

              alert(
                '처리 시작 실패: ' +
                error.message
              )

              button.disabled =
                false

              return
            }


            if (
              !data ||
              data.length === 0
            ) {

              alert(
                '다른 직원이 먼저 이 주문을 처리했습니다.'
              )

              location.reload()

              return
            }


            void renderHotelOrdersMobile()

          }
        )

      }
    )


  document
    .querySelectorAll<HTMLButtonElement>(
      '.hotel-staff-order-complete'
    )
    .forEach(
      (
        button
      ) => {

        button.addEventListener(
          'click',
          async () => {

            const orderId =
              Number(
                button.dataset.id ||
                0
              )


            if (!orderId) {
              return
            }


            button.disabled =
              true


            const {
              data,
              error
            } =
              await supabase
                .from(
                  'orders'
                )
                .update({
                  hotel_service_status:
                    '완료',
                
                  order_status:
                    '완료',
                
                  hotel_completed_by_staff_id:
                    staffId,
                
                  hotel_completed_by_staff_name:
                    staffName,
                
                  hotel_completed_at:
                    new Date()
                      .toISOString()
                })
                .eq(
                  'id',
                  orderId
                )
                .eq(
                  'merchant_id',
                  merchantId
                )
                .eq(
                  'hotel_service_status',
                  '처리중'
                )
                .eq(
                  'hotel_accepted_by_staff_id',
                  staffId
                )
                .select(
                  'id'
                )


            if (error) {

              alert(
                '처리 완료 실패: ' +
                error.message
              )

              button.disabled =
                false

              return
            }


            if (
              !data ||
              data.length === 0
            ) {

              alert(
                '이 주문은 현재 직원이 처리 중인 주문이 아닙니다.'
              )

              location.reload()

              return
            }


            void renderHotelOrdersMobile()

          }
        )

      }
    )


  document
    .querySelector(
      '#hotel-staff-mobile-logout'
    )
    ?.addEventListener(
      'click',
      () => {

        merchantLoginKeys.forEach(
          (
            key
          ) => {

            sessionStorage
              .removeItem(
                key
              )

            localStorage
              .removeItem(
                key
              )

          }
        )


        location.replace(
          '/merchant-app'
        )

      }
    )
}

/* =========================================
   테이블오더 고객 주문화면
========================================= */

async function renderTableOrderCustomer() {

  const token =
    location.pathname
      .replace('/table/', '')
      .trim()

  if (!token) {
    app.innerHTML = `
      <div style="
        padding:40px 20px;
        text-align:center;
      ">
        잘못된 테이블 주소입니다.
      </div>
    `
    return
  }

  const {
    data: table,
    error: tableError
  } =
    await supabase
      .from('merchant_tables')
      .select(
        'id, merchant_id, table_number, table_name, status, public_token'
      )
      .eq(
        'public_token',
        token
      )
      .maybeSingle()

  if (
    tableError ||
    !table
  ) {

    console.error(
      tableError
    )

    app.innerHTML = `
      <div style="
        padding:40px 20px;
        text-align:center;
      ">
        사용할 수 없는 테이블입니다.
      </div>
    `

    return
  }

  if (
    table.status !== '사용'
  ) {

    app.innerHTML = `
      <div style="
        padding:40px 20px;
        text-align:center;
      ">
        현재 사용할 수 없는 테이블입니다.
      </div>
    `

    return
  }

  const {
    data: merchant,
    error: merchantError
  } =
    await supabase
      .from('merchants')
      .select(
        'id, merchant_name, merchant_type'
      )
      .eq(
        'id',
        table.merchant_id
      )
      .maybeSingle()

  if (
    merchantError ||
    !merchant
  ) {

    console.error(
      merchantError
    )

    app.innerHTML = `
      <div style="
        padding:40px 20px;
        text-align:center;
      ">
        가맹점 정보를 불러오지 못했습니다.
      </div>
    `

    return
  }

  app.innerHTML = `
    <div
      style="
        max-width:600px;
        margin:0 auto;
        min-height:100vh;
        padding:24px 18px;
        background:#f5f7fa;
      "
    >

      <div
        style="
          padding:24px 20px;
          background:#ffffff;
          border-radius:16px;
          border:1px solid #e4e7ec;
        "
      >

        <div
          style="
            font-size:13px;
            font-weight:800;
            color:#174981;
          "
        >
          NXG PICK
        </div>

        <h1
          style="
            margin:8px 0 0;
            font-size:24px;
            color:#172033;
          "
        >
          ${merchant.merchant_name}
        </h1>

        <div
          style="
            margin-top:8px;
            font-size:16px;
            font-weight:800;
            color:#475467;
          "
        >
          ${
            table.table_name ||
            table.table_number +
              '번 테이블'
          }
        </div>

      </div>

      <div
        style="
          margin-top:16px;
          padding:30px 20px;
          background:#ffffff;
          border-radius:16px;
          border:1px solid #e4e7ec;
          text-align:center;
        "
      >

        <div
          style="
            font-size:18px;
            font-weight:900;
            color:#172033;
          "
        >
          메뉴를 준비하고 있습니다.
        </div>

        <div
          style="
            margin-top:8px;
            font-size:14px;
            color:#667085;
          "
        >
          테이블 주문 화면 연결 테스트
        </div>

      </div>

    </div>
  `
}

/* =========================================
   테이블오더 QR 인쇄화면
========================================= */

async function renderMerchantTableQr() {

  const tableNumber =
    sessionStorage.getItem(
      'table_qr_number'
    )

  const qrUrl =
    sessionStorage.getItem(
      'table_qr_url'
    )

  if (
    !tableNumber ||
    !qrUrl
  ) {

    alert(
      'QR 정보를 불러오지 못했습니다.'
    )

    location.href =
      '/merchant-app/tables'

    return
  }

  app.innerHTML = `
    <div
      style="
        max-width:500px;
        margin:0 auto;
        padding:24px 18px;
      "
    >

      <button
        id="table-qr-back"
        type="button"
        style="
          height:40px;
          padding:0 18px;
          border:1px solid #d0d5dd;
          border-radius:8px;
          background:#ffffff;
          font-weight:800;
          cursor:pointer;
        "
      >
        ← 테이블관리
      </button>

      
<style>
  #table-qr-print-area {
    position: relative;
    width: 320px;
    max-width: 100%;
    aspect-ratio: 54 / 85.6;
    margin: 20px auto 0;
    overflow: hidden;
    box-sizing: border-box;
  }

  #table-qr-print-area .nfc-card-background {
    display: block;
    width: 100%;
    height: 100%;
  }

  #table-qr-canvas {
    position: absolute;
    left: 50%;
    top: 79.5%;
    width: 25%;
    transform: translate(-50%, -50%);
    background: white;
  }

  #table-qr-canvas canvas {
    display: block;
    width: 100% !important;
    height: auto !important;
  }

  .nfc-table-number {
    position: absolute;
    top: 93.7%;
    left: 50%;
    transform: translate(-50%, -50%);
    color: #ffffff;
    font-size: 16px;
    font-weight: 800;
    white-space: nowrap;
    text-align: center;
  }

  @page {
    size: A4 portrait;
    margin: 10mm;
  }

  @media print {
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      #table-qr-canvas {
  top: 79.9% !important;
}
    }

    body * {
      visibility: hidden !important;
    }

    #table-qr-print-area,
    #table-qr-print-area * {
      visibility: visible !important;
    }

    #table-qr-print-area {
      position: fixed !important;
      left: 0 !important;
      top: 0 !important;
      width: 54mm !important;
      height: 85.6mm !important;
      max-width: none !important;
      margin: 0 !important;
    }

    .nfc-table-number {
      font-size: 9pt !important;
    }
  }
</style>

<div id="table-qr-print-area">

  <img
    class="nfc-card-background"
    src="/nxg-pick-nfc.png"
    alt="NXG PICK NFC 카드"
  >

  <div id="table-qr-canvas"></div>

  <div class="nfc-table-number">
    TABLE ${tableNumber}
  </div>

</div>



      <button
        id="table-qr-print"
        type="button"
        style="
          width:100%;
          height:48px;
          margin-top:16px;
          border:0;
          border-radius:8px;
          background:#174981;
          color:#ffffff;
          font-size:16px;
          font-weight:900;
          cursor:pointer;
        "
      >
        인쇄
      </button>

    </div>
  `

  const qrBox =
    document.querySelector<HTMLDivElement>(
      '#table-qr-canvas'
    )

  if (qrBox) {

    QRCode.toCanvas(
      qrUrl,
      {
        width: 280,
        margin: 1
      },
      (
        error,
        canvas
      ) => {

        if (error) {
          console.error(error)
          return
        }

        qrBox.innerHTML = ''

        qrBox.appendChild(
          canvas
        )

      }
    )

  }

  document
    .querySelector(
      '#table-qr-back'
    )
    ?.addEventListener(
      'click',
      () => {

        location.href =
          '/merchant-app/tables'

      }
    )

  document
    .querySelector(
      '#table-qr-print'
    )
    ?.addEventListener(
      'click',
      () => {

        window.print()

      }
    )

}


/* =========================================
   NFC 테이블 선택 일괄인쇄
========================================= */

function bindNfcTableBatchPrint(
  tables: any[],
  merchantId: number
) {

  const addButton =
    document.querySelector(
      '#merchant-table-add'
    )

  if (!addButton) return

  const escapeText = (value: any) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (char) => (
        {
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;'
        } as Record<string, string>
      )[char] || char
    )

  addButton.insertAdjacentHTML(
    'afterend',
    `
    <button
      id="nfc-batch-open"
      type="button"
      style="
        width:100%;
        height:48px;
        margin-top:10px;
        border:1px solid #174981;
        border-radius:10px;
        background:#ffffff;
        color:#174981;
        font-weight:800;
        cursor:pointer;
      "
    >
      NFC 스티커 선택인쇄
    </button>

    <div
      id="nfc-batch-panel"
      style="
        display:none;
        padding:18px;
        margin-top:12px;
        background:#ffffff;
        border:1px solid #dbe3ee;
        border-radius:12px;
      "
    >
      <h3 style="margin:0 0 12px;">
        인쇄할 테이블 선택
      </h3>

      <label style="font-weight:800;">
        <input id="nfc-batch-all" type="checkbox">
        전체 선택
      </label>

      <div style="
        display:grid;
        grid-template-columns:repeat(2,1fr);
        gap:12px;
        margin:16px 0;
      ">
        ${tables.map((table: any) => `
          <label style="
            padding:12px;
            border:1px solid #dbe3ee;
            border-radius:8px;
          ">
            <input
              class="nfc-batch-check"
              type="checkbox"
              value="${table.id}"
            >
            ${escapeText(table.table_number)}번 테이블
          </label>
        `).join('')}
      </div>

      <button
        id="nfc-batch-print"
        type="button"
        style="
          width:100%;
          height:48px;
          border:0;
          border-radius:8px;
          background:#174981;
          color:#ffffff;
          font-weight:800;
          cursor:pointer;
        "
      >
        선택한 테이블 인쇄
      </button>
    </div>
    `
  )

  const panel =
    document.querySelector<HTMLElement>(
      '#nfc-batch-panel'
    )

  document.querySelector(
    '#nfc-batch-open'
  )?.addEventListener('click', () => {
    if (!panel) return

    panel.style.display =
      panel.style.display === 'none'
        ? 'block'
        : 'none'
  })

  const allCheckbox =
    document.querySelector<HTMLInputElement>(
      '#nfc-batch-all'
    )

  const checkboxes = Array.from(
    document.querySelectorAll<HTMLInputElement>(
      '.nfc-batch-check'
    )
  )

  allCheckbox?.addEventListener(
    'change',
    () => {
      checkboxes.forEach((checkbox) => {
        checkbox.checked =
          allCheckbox.checked
      })
    }
  )

  checkboxes.forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      if (allCheckbox) {
        allCheckbox.checked =
          checkboxes.length > 0 &&
          checkboxes.every((item) => item.checked)
      }
    })
  })

  document.querySelector(
    '#nfc-batch-print'
  )?.addEventListener('click', async () => {

    const selectedIds = new Set(
      checkboxes
        .filter((checkbox) => checkbox.checked)
        .map((checkbox) => checkbox.value)
    )

    const selectedTables = tables
      .filter((table: any) =>
        selectedIds.has(String(table.id))
      )
      .sort((a: any, b: any) =>
        String(a.table_number).localeCompare(
          String(b.table_number),
          'ko',
          { numeric: true }
        )
      )

    if (selectedTables.length === 0) {
      alert('인쇄할 테이블을 선택해주세요.')
      return
    }

    if (selectedTables.some(
      (table: any) => !table.public_token
    )) {
      alert('QR 정보가 없는 테이블이 있습니다.')
      return
    }

    const popup =
      window.open('', '_blank')

    if (!popup) {
      alert('팝업 차단을 해제해주세요.')
      return
    }

    popup.document.write(
      '<h3 style="font-family:sans-serif;padding:24px;">' +
      'NFC 스티커를 준비하고 있습니다...' +
      '</h3>'
    )
    popup.document.close()

    try {

      const cards = await Promise.all(
        selectedTables.map(
          async (table: any) => {

            const qrUrl =
              'https://nxgsoft.co.kr/pay/?merchant_id=' +
              merchantId +
              '&table_token=' +
              table.public_token

            const qrImage =
              await QRCode.toDataURL(
                qrUrl,
                {
                  width: 400,
                  margin: 1,
                  errorCorrectionLevel: 'M'
                }
              )

            return {
              number: escapeText(
                table.table_number
              ),
              qrImage
            }
          }
        )
      )

      const pages: typeof cards[] = []

      for (let i = 0; i < cards.length; i += 10) {
        pages.push(cards.slice(i, i + 10))
      }

      const cardHtml = pages.map(
        (page) => `
          <section class="nfc-print-sheet">
            ${page.map((card) => `
              <div class="nfc-print-slot">
                <div class="nfc-print-card">

                  <img
                    class="nfc-print-bg"
                    src="${window.location.origin}/nxg-pick-nfc.png"
                  >

                  <img
                    class="nfc-print-qr"
                    src="${card.qrImage}"
                  >

                  <div class="nfc-print-number">
                    TABLE ${card.number}
                  </div>

                </div>
              </div>
            `).join('')}
          </section>
        `
      ).join('')

      popup.document.open()
      popup.document.write(`
        <!DOCTYPE html>
        <html lang="ko">
        <head>
          <meta charset="UTF-8">
          <title>NXG PICK NFC 스티커 인쇄</title>

          <style>
            * {
              box-sizing: border-box;
            }

            body {
              margin: 0;
              background: #f1f3f6;
              font-family: Arial, sans-serif;
            }

            .nfc-print-toolbar {
              padding: 16px;
              text-align: center;
            }

            .nfc-print-toolbar button {
              padding: 12px 36px;
              border: 0;
              border-radius: 8px;
              background: #174981;
              color: white;
              font-weight: 800;
              cursor: pointer;
            }

            .nfc-print-sheet {
              width: 194mm;
              height: 281mm;
              margin: 12px auto;
              background: white;
              display: grid;
              grid-template-columns: repeat(2, 85.6mm);
              grid-template-rows: repeat(5, 54mm);
              column-gap: 4mm;
              row-gap: 2mm;
              align-content: center;
              justify-content: center;
            }

            .nfc-print-slot {
              position: relative;
              width: 85.6mm;
              height: 54mm;
              overflow: hidden;
            }

            .nfc-print-card {
              position: absolute;
              left: 50%;
              top: 50%;
              width: 54mm;
              height: 85.6mm;
              transform:
                translate(-50%, -50%)
                rotate(-90deg);
              overflow: hidden;
            }

            .nfc-print-bg {
              position: absolute;
              inset: 0;
              width: 100%;
              height: 100%;
            }

            .nfc-print-qr {
              position: absolute;
              left: 50%;
              top: 79.8%;
              width: 25%;
              height: auto;
              transform: translate(-50%, -50%);
              background: white;
            }

            .nfc-print-number {
              position: absolute;
              left: 50%;
              top: 93.2%;
              transform: translate(-50%, -50%);
              color: white;
              font-size: 9pt;
              font-weight: 800;
              white-space: nowrap;
            }

            @page {
              size: A4 portrait;
              margin: 8mm;
            }

            @media print {
              body {
                margin: 0 !important;
                background: white !important;
              }

              .nfc-print-toolbar {
                display: none !important;
              }

              .nfc-print-sheet {
                margin: 0 !important;
                break-inside: avoid;
                page-break-inside: avoid;
              }

              .nfc-print-sheet:not(:last-child) {
                break-after: page;
                page-break-after: always;
              }

              * {
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }
            }
          </style>
        </head>

        <body>
          <div class="nfc-print-toolbar">
            <p>
              ${cards.length}개 스티커 /
              A4 ${pages.length}장
            </p>

            <p>
              실제 크기 100%로 인쇄해주세요.
            </p>

            <button id="nfc-start-print">
              인쇄하기
            </button>
          </div>

          ${cardHtml}

        </body>
        </html>
      `)

      popup.document.close()

      popup.document.querySelector(
        '#nfc-start-print'
      )?.addEventListener('click', () => {
        popup.print()
      })

    } catch (error) {
      console.error('NFC 일괄인쇄 오류:', error)
      popup.document.body.textContent =
        'QR 생성에 실패했습니다.'
    }

  })

}


/* =========================================
   모바일 테이블관리
========================================= */

async function renderMerchantTables() {

  const merchantIdText =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    )

  if (!merchantIdText) {
    location.replace(
      '/merchant-app'
    )
    return
  }

  const merchantId =
    Number(merchantIdText)

  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) ||
    localStorage.getItem(
      'login_merchant_name'
    ) ||
    ''

  const {
    data: tables,
    error
  } =
    await supabase
      .from('merchant_tables')
      .select('*')
      .eq(
        'merchant_id',
        merchantId
      )
      .order(
        'id',
        {
          ascending: true
        }
      )

  if (error) {
    console.error(error)

    alert(
      '테이블 정보를 불러오지 못했습니다.'
    )

    return
  }

  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>
          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>
        </div>

        <button
          id="merchant-table-back"
          class="merchant-mobile-logout"
          type="button"
        >
          이전
        </button>

      </header>

      <main class="merchant-mobile-content">

        <section class="merchant-mobile-welcome">

          <div class="merchant-mobile-welcome-label">
            테이블오더
          </div>

          <h1>
            테이블관리
          </h1>

          <div class="merchant-mobile-type">
            테이블을 등록하고 관리합니다.
          </div>

        </section>


        <section
          style="
            margin-top:16px;
          "
        >

          <button
            id="merchant-table-add"
            type="button"
            style="
              width:100%;
              height:52px;
              border:0;
              border-radius:12px;
              background:#174981;
              color:#ffffff;
              font-size:16px;
              font-weight:800;
              cursor:pointer;
            "
          >
            + 테이블 등록
          </button>

        </section>


        <section
          style="
            margin-top:18px;
            display:grid;
            gap:12px;
          "
        >

                    ${
            tables &&
            tables.length > 0
              ? tables
                  .map(
                    (table: any) => `
                      <div
                        style="
                          display:flex;
                          align-items:center;
                          gap:10px;
                          padding:12px 14px;
                          background:#ffffff;
                          border:1px solid #dbe3ee;
                          border-radius:10px;
                        "
                      >

                        <div
                          style="
                            flex:1;
                            min-width:0;
                          "
                        >
                          <div
                            style="
                              font-size:15px;
                              font-weight:900;
                              color:#172033;
                            "
                          >
                            ${table.table_number}번 테이블
                          </div>

                          <div
                            style="
                              margin-top:3px;
                              font-size:12px;
                              color:#667085;
                            "
                          >
                            ${table.status}
                          </div>
                        </div>

                        <button
                          type="button"
                          data-table-qr-view="${table.id}"
                          data-table-number="${table.table_number}"
                          data-table-qr-url="https://nxgsoft.co.kr/pay/?merchant_id=${merchantId}&table_token=${table.public_token}"
                          style="
                            width:82px;
                            height:38px;
                            flex-shrink:0;
                            border:0;
                            border-radius:8px;
                            background:#174981;
                            color:#ffffff;
                            font-size:13px;
                            font-weight:800;
                            cursor:pointer;
                          "
                        >
                          QR 보기
                        </button>

                        <button
  type="button"
  data-table-url-copy="https://nxgsoft.co.kr/pay/?merchant_id=${merchantId}&table_token=${table.public_token}"
  style="
    width:82px;
    height:38px;
    flex-shrink:0;
    border:1px solid #174981;
    border-radius:8px;
    background:#ffffff;
    color:#174981;
    font-size:13px;
    font-weight:800;
    cursor:pointer;
  "
>
  주소 복사
</button>

                        <button
                          type="button"
                          data-table-delete="${table.id}"
                          style="
                            width:58px;
                            height:38px;
                            flex-shrink:0;
                            border:1px solid #dc2626;
                            border-radius:8px;
                            background:#ffffff;
                            color:#dc2626;
                            font-size:13px;
                            font-weight:800;
                            cursor:pointer;
                          "
                        >
                          삭제
                        </button>

                      </div>
                    `
                  )
                  .join('')
              : `
                <div
                  style="
                    padding:30px 20px;
                    background:#ffffff;
                    border:1px solid #dbe3ee;
                    border-radius:14px;
                    text-align:center;
                    color:#667085;
                  "
                >
                  등록된 테이블이 없습니다.
                </div>
              `
          }

        </section>

      </main>

    </div>
  `

  bindNfcTableBatchPrint(tables || [], merchantId)

  document
    .querySelector(
      '#merchant-table-back'
    )
    ?.addEventListener(
      'click',
      () => {

        location.href =
          '/merchant-app/home'

      }
    )


  document
    .querySelector(
      '#merchant-table-add'
    )
    ?.addEventListener(
      'click',
      async () => {

        const tableNumber =
          prompt(
            '테이블 번호를 입력해주세요.\n예: 1'
          )

        if (!tableNumber) {
          return
        }

        const normalizedTableNumber =
          tableNumber.trim()

        if (!normalizedTableNumber) {
          return
        }

        

        const {
          error: insertError
        } =
          await supabase
            .from('merchant_tables')
            .insert({
              merchant_id:
                merchantId,

              table_number:
                normalizedTableNumber,

                table_name: null,

              status:
                '사용'
            })

        if (insertError) {

          console.error(
            insertError
          )

          alert(
            '테이블 등록에 실패했습니다.'
          )

          return
        }

        alert(
          '테이블이 등록되었습니다.'
        )

        void renderMerchantTables()

      }
    )

    document
    .querySelectorAll(
      '[data-table-delete]'
    )
    .forEach(
      (button) => {

        button.addEventListener(
          'click',
          async () => {

            const tableId =
              button.getAttribute(
                'data-table-delete'
              )

            if (!tableId) {
              return
            }

            const confirmed =
              confirm(
                '이 테이블을 삭제하시겠습니까?'
              )

            if (!confirmed) {
              return
            }

            const {
              error: deleteError
            } =
              await supabase
                .from('merchant_tables')
                .delete()
                .eq(
                  'id',
                  tableId
                )

            if (deleteError) {

              console.error(
                deleteError
              )

              alert(
                '테이블 삭제에 실패했습니다.'
              )

              return
            }

            alert(
              '테이블이 삭제되었습니다.'
            )

            void renderMerchantTables()

          }
        )

      }
    )

    document
    .querySelectorAll<HTMLButtonElement>(
      '[data-table-qr-view]'
    )
    .forEach(
      (button) => {

        button.addEventListener(
          'click',
          () => {

            const tableNumber =
              button.getAttribute(
                'data-table-number'
              )

            const qrUrl =
              button.getAttribute(
                'data-table-qr-url'
              )

            if (
              !tableNumber ||
              !qrUrl
            ) {
              return
            }

            sessionStorage.setItem(
              'table_qr_number',
              tableNumber
            )

            sessionStorage.setItem(
              'table_qr_url',
              qrUrl
            )

            location.href =
              '/merchant-app/table-qr'

          }
        )

      }
    )

    document
    .querySelectorAll<HTMLButtonElement>(
      '[data-table-url-copy]'
    )
    .forEach(
      (button) => {

        button.addEventListener(
          'click',
          async () => {

            const url =
              button.getAttribute(
                'data-table-url-copy'
              )

            if (!url) {
              return
            }

            try {

              await navigator.clipboard.writeText(
                url
              )

              alert(
                '주문주소가 복사되었습니다.'
              )

            } catch (error) {

              console.error(
                error
              )

              alert(
                '주소 복사에 실패했습니다.'
              )

            }

          }
        )

      }
    )

}

  /* =========================================
   모바일 상품관리
========================================= */

async function renderMerchantProducts() {

    const merchantIdText =
      sessionStorage.getItem(
        'login_merchant_id'
      ) ||
      localStorage.getItem(
        'login_merchant_id'
      )
  
    if (!merchantIdText) {
      location.replace(
        '/merchant-app'
      )
      return
    }
  
  
    const merchantId =
      Number(
        merchantIdText
      )
  
  
    const merchantName =
      sessionStorage.getItem(
        'login_merchant_name'
      ) ||
      localStorage.getItem(
        'login_merchant_name'
      ) ||
      '가맹점'
      const merchantType =
  sessionStorage.getItem(
    'login_merchant_type'
  ) ||
  localStorage.getItem(
    'login_merchant_type'
  ) ||
  '일반매장'

const isBeauty =
  merchantType === '뷰티'
  
  
    app.innerHTML = `
      <div class="merchant-mobile-home">
  
        <header class="merchant-mobile-header">
  
          <div>
  
            <div class="merchant-mobile-brand">
              NXG PICK
            </div>
  
            <div class="merchant-mobile-store">
              ${nxgMerchantStoreHeading(merchantName)}
            </div>
  
          </div>
  
          <button
            id="mobile-product-home"
            class="merchant-mobile-logout"
            type="button"
          >
            홈
          </button>
  
        </header>
  
  
        <main class="merchant-mobile-content">
  
          <div class="merchant-mobile-page-title">
  
            <h1>
  ${
    isBeauty
      ? '서비스관리'
      : '상품관리'
  }
</h1>

<span>
  ${
    isBeauty
      ? '서비스 등록 및 수정'
      : '상품 등록 및 수정'
  }
</span>
  
          </div>
  
          <button
  id="mobile-product-create-open"
  type="button"
  class="merchant-mobile-product-create-open"
>
${
  isBeauty
    ? '+ 서비스 등록'
    : '+ 상품 등록'
}
</button>

          <div
            id="mobile-product-list"
          >
            상품을 불러오는 중입니다.
          </div>
  
        </main>
  
      </div>
    `
  
  
    document
      .querySelector(
        '#mobile-product-home'
      )
      ?.addEventListener(
        'click',
        () => {
          location.href =
            '/merchant-app/home'
        }
      )
  
      document
  .querySelector(
    '#mobile-product-create-open'
  )
  ?.addEventListener(
    'click',
    () => {

      document
        .querySelector(
          '#merchant-mobile-product-modal'
        )
        ?.remove()


      document.body.insertAdjacentHTML(
        'beforeend',
        `
          <div
            id="merchant-mobile-product-modal"
            class="merchant-mobile-product-modal"
          >

            <div
              class="merchant-mobile-product-modal-box"
            >

              <h2>
  ${
    isBeauty
      ? '서비스 등록'
      : '상품 등록'
  }
</h2>


              <label>
  ${
    isBeauty
      ? '서비스명'
      : '상품명'
  }
</label>

              <input
                id="mobile-product-name"
                type="text"
                placeholder="상품명"
              >


              <label>
  가격
</label>

<input
  id="mobile-product-price"
  type="number"
  placeholder="가격"
>


${
  isBeauty
    ? `
      <label>
        소요시간
      </label>

      <select
        id="mobile-product-duration"
      >
        <option value="15">15분</option>
        <option value="30" selected>30분</option>
        <option value="45">45분</option>
        <option value="60">60분</option>
        <option value="90">90분</option>
        <option value="120">120분</option>
        <option value="150">150분</option>
        <option value="180">180분</option>
      </select>
    `
    : ''
}


${
  isBeauty
    ? ''
    : `
      <label>
        카테고리
      </label>
              
                    <input
                      id="mobile-product-category"
                      type="text"
                      placeholder="카테고리 직접 입력"
                    >
                  `
              }


              <label>
                상품 이미지
              </label>

              <input
                id="mobile-product-image-file"
                type="file"
                accept="image/*"
              >


              <div
                class="merchant-mobile-product-preview"
              >
                <span
                  id="mobile-product-preview-text"
                >
                  이미지 미리보기
                </span>

                <img
                  id="mobile-product-preview"
                  alt=""
                  style="display:none;"
                >
              </div>


              <div
                class="merchant-mobile-product-modal-actions"
              >

                <button
                  id="mobile-product-create"
                  type="button"
                >
                  등록
                </button>

                <button
                  id="mobile-product-create-close"
                  type="button"
                >
                  닫기
                </button>

              </div>

            </div>

          </div>
        `
      )


      const imageInput =
        document.querySelector<HTMLInputElement>(
          '#mobile-product-image-file'
        )


      imageInput
        ?.addEventListener(
          'change',
          () => {

            const file =
              imageInput.files?.[0]

            if (!file) {
              return
            }


            const preview =
              document.querySelector<HTMLImageElement>(
                '#mobile-product-preview'
              )

            const previewText =
              document.querySelector<HTMLElement>(
                '#mobile-product-preview-text'
              )


            if (preview) {

              preview.src =
                URL.createObjectURL(
                  file
                )

              preview.style.display =
                'block'

            }


            if (previewText) {

              previewText.style.display =
                'none'

            }

          }
        )


      document
        .querySelector(
          '#mobile-product-create-close'
        )
        ?.addEventListener(
          'click',
          () => {

            document
              .querySelector(
                '#merchant-mobile-product-modal'
              )
              ?.remove()

          }
        )


      document
        .querySelector(
          '#mobile-product-create'
        )
        ?.addEventListener(
          'click',
          async () => {

            const productName =
              (
                document.querySelector<HTMLInputElement>(
                  '#mobile-product-name'
                )?.value || ''
              ).trim()


            const price =
              Number(
                document.querySelector<HTMLInputElement>(
                  '#mobile-product-price'
                )?.value || 0
              )

              const durationMinutes =
  isBeauty
    ? Number(
        document.querySelector<HTMLSelectElement>(
          '#mobile-product-duration'
        )?.value || 30
      )
    : null

              const category =
              isBeauty
                ? '뷰티서비스'
                : (
                    document.querySelector<HTMLInputElement>(
                      '#mobile-product-category'
                    )?.value.trim() ||
                    '기타'
                  )


            const imageFile =
              document.querySelector<HTMLInputElement>(
                '#mobile-product-image-file'
              )?.files?.[0]


            if (
              !productName ||
              !price
            ) {

              alert(
                '상품명과 가격을 입력해주세요.'
              )

              return
            }


            let imageUrl = ''


            if (imageFile) {

              const fileExt =
                imageFile.name
                  .split('.')
                  .pop() ||
                'png'


              const fileName =
                Date.now() +
                '_product.' +
                fileExt


              const {
                error: uploadError
              } =
                await supabase.storage
                  .from(
                    'merchant-files'
                  )
                  .upload(
                    fileName,
                    imageFile
                  )


              if (uploadError) {

                alert(
                  '상품 이미지 업로드 실패: ' +
                  uploadError.message
                )

                return
              }


              const {
                data
              } =
                supabase.storage
                  .from(
                    'merchant-files'
                  )
                  .getPublicUrl(
                    fileName
                  )


              imageUrl =
                data.publicUrl

            }


            const {
              error
            } =
              await supabase
                .from(
                  'products'
                )
                .insert({
                  merchant_id:
                    merchantId,

                  product_name:
                    productName,

                  price:
                    price,

                  category:
                    category,

                    image_url:
                    imageUrl,
                  
                  duration_minutes:
                    isBeauty
                      ? durationMinutes
                      : null,
                  
                  status:
                    '판매중'
                })


            if (error) {

              alert(
                '상품 등록 실패: ' +
                error.message
              )

              return
            }


            alert(
              '상품이 등록되었습니다.'
            )

            document
              .querySelector(
                '#merchant-mobile-product-modal'
              )
              ?.remove()


            void renderMerchantProducts()

          }
        )

    }
  )
  
    const {
      data,
      error
    } =
      await supabase
        .from('products')
        .select('*')
        .eq(
          'merchant_id',
          merchantId
        )
        .order(
          'sort_order',
          {
            ascending: true
          }
        )
        .order(
          'id',
          {
            ascending: true
          }
        )
  
  
    const productList =
      document.querySelector<HTMLDivElement>(
        '#mobile-product-list'
      )
  
  
    if (!productList) {
      return
    }
  
  
    if (error) {
  
      productList.innerHTML = `
        상품 조회 실패 :
        ${error.message}
      `
  
      return
    }
  
  
    const products =
      data || []
  
      let beautyStaff: any[] = []
let beautyStaffServiceRows: any[] = []

if (isBeauty) {

  const {
    data: staffData,
    error: staffError
  } =
    await supabase
      .from('beauty_staff')
      .select(`
        id,
        staff_name,
        position,
        status
      `)
      .eq(
        'merchant_id',
        merchantId
      )
      .order(
        'id',
        {
          ascending: true
        }
      )

  if (staffError) {

    alert(
      '직원 조회 실패: ' +
      staffError.message
    )

    return
  }

  beautyStaff =
    staffData || []


  const {
    data: staffServiceData,
    error: staffServiceError
  } =
    await supabase
      .from(
        'beauty_staff_services'
      )
      .select(
        'staff_id, service_id'
      )
      .eq(
        'merchant_id',
        merchantId
      )

  if (staffServiceError) {

    alert(
      '담당직원 연결 조회 실패: ' +
      staffServiceError.message
    )

    return
  }

  beautyStaffServiceRows =
    staffServiceData || []

}
  
    if (
      products.length === 0
    ) {
  
      productList.innerHTML = `
        등록된 상품이 없습니다.
      `
  
      return
    }
  
  
    productList.innerHTML =
  products
    .map(
      (product: any) => {

        const status =
          product.status ||
          '판매중'

          const assignedStaffIds =
  beautyStaffServiceRows
    .filter(
      (row: any) =>
        Number(
          row.service_id
        ) ===
        Number(
          product.id
        )
    )
    .map(
      (row: any) =>
        Number(
          row.staff_id
        )
    )

const assignedStaff =
  beautyStaff.filter(
    (staff: any) =>
      assignedStaffIds.includes(
        Number(
          staff.id
        )
      )
  )

const assignedStaffText =
  assignedStaff.length > 0
    ? assignedStaff
        .map(
          (staff: any) =>
            staff.staff_name || '-'
        )
        .join(', ')
    : '미설정'

        return `
          <div
            class="merchant-mobile-product-card"
          >

            <div
              class="merchant-mobile-product-image"
            >
              ${
                product.image_url
                  ? `
                    <img
                      src="${product.image_url}"
                      alt="${product.product_name || ''}"
                    >
                  `
                  : `
                    <span>
                      이미지 없음
                    </span>
                  `
              }
            </div>


            <div
              class="merchant-mobile-product-info"
            >

              <strong
                class="merchant-mobile-product-name"
              >
                ${
                  product.product_name ||
                  '-'
                }
              </strong>

              <span
  class="merchant-mobile-product-category"
>
  ${
    isBeauty
      ? (
          '소요시간 ' +
          Number(
            product.duration_minutes || 30
          ) +
          '분'
        )
      : (
          product.category ||
          '기타'
        )
  }
</span>

${
  isBeauty
    ? `
      <span
        style="
          font-size:13px;
          color:#475569;
          margin-top:4px;
        "
      >
        담당직원 : ${assignedStaffText}
      </span>

      <button
        type="button"
        class="beauty-mobile-service-staff-setting"
        data-id="${product.id}"
        style="
          margin-top:8px;
          width:100%;
          height:38px;
        "
      >
        담당직원 설정
      </button>
    `
    : ''
}

              <strong
                class="merchant-mobile-product-price"
              >
                ${
                  Number(
                    product.price || 0
                  ).toLocaleString()
                }원
              </strong>


      <div
  class="merchant-mobile-product-actions"
>

  <button
    type="button"
    class="merchant-mobile-product-edit"
    data-id="${product.id}"
  >
    수정
  </button>

  <button
    type="button"
    class="
      merchant-mobile-product-status
      ${
        status === '판매중'
          ? 'active'
          : 'stop'
      }
    "
    data-id="${product.id}"
    data-status="${status}"
  >
    ${status}
  </button>

</div>


<div
  class="merchant-mobile-product-order-actions"
>

  <button
    type="button"
    class="merchant-mobile-product-up"
    data-id="${product.id}"
  >
    ▲ 위
  </button>

  <button
    type="button"
    class="merchant-mobile-product-down"
    data-id="${product.id}"
  >
    ▼ 아래
  </button>

  <button
    type="button"
    class="merchant-mobile-product-delete"
    data-id="${product.id}"
  >
    삭제
  </button>

</div>

            </div>

          </div>
        `
      }
    )
    .join('')

    document
  .querySelectorAll<HTMLButtonElement>(
    '.beauty-mobile-service-staff-setting'
  )
  .forEach(
    (button) => {

      button.addEventListener(
        'click',
        async () => {

          const productId =
            Number(
              button.dataset.id || 0
            )

          const product =
            products.find(
              (item: any) =>
                Number(item.id) ===
                productId
            )

          if (!product) {
            return
          }


          const connectedStaffIds =
            beautyStaffServiceRows
              .filter(
                (row: any) =>
                  Number(
                    row.service_id
                  ) ===
                  productId
              )
              .map(
                (row: any) =>
                  Number(
                    row.staff_id
                  )
              )


          document
            .querySelector(
              '#beauty-mobile-service-staff-modal'
            )
            ?.remove()


          document.body.insertAdjacentHTML(
            'beforeend',
            `
              <div
                id="beauty-mobile-service-staff-modal"
                class="merchant-mobile-product-modal"
              >

                <div
                  class="merchant-mobile-product-modal-box"
                >

                  <h2>
                    담당직원 설정
                  </h2>

                  <p
                    style="
                      margin:0 0 18px;
                      color:#64748b;
                      font-size:14px;
                    "
                  >
                    ${product.product_name || '서비스'}
                  </p>


                  <div
                    style="
                      display:flex;
                      flex-direction:column;
                      gap:10px;
                      margin-bottom:20px;
                    "
                  >

                    ${
                      beautyStaff.length > 0
                        ? beautyStaff
                            .map(
                              (staff: any) => {

                                const checked =
                                  connectedStaffIds.includes(
                                    Number(
                                      staff.id
                                    )
                                  )

                                return `
                                  <label
                                    style="
                                      display:flex;
                                      align-items:center;
                                      gap:10px;
                                      min-height:44px;
                                      padding:10px 12px;
                                      border:1px solid #e2e8f0;
                                      border-radius:10px;
                                      box-sizing:border-box;
                                    "
                                  >

                                    <input
                                      type="checkbox"
                                      class="beauty-mobile-service-staff-checkbox"
                                      value="${staff.id}"
                                      ${
                                        checked
                                          ? 'checked'
                                          : ''
                                      }
                                    >

                                    <span>
                                      ${
                                        staff.staff_name ||
                                        '-'
                                      }
                                      ${
                                        staff.position
                                          ? ' / ' +
                                            staff.position
                                          : ''
                                      }
                                    </span>

                                  </label>
                                `
                              }
                            )
                            .join('')
                        : `
                          <div
                            style="
                              padding:20px 0;
                              text-align:center;
                              color:#94a3b8;
                            "
                          >
                            등록된 직원이 없습니다.
                          </div>
                        `
                    }

                  </div>


                  <div
                    class="merchant-mobile-product-modal-actions"
                  >

                    <button
                      id="beauty-mobile-service-staff-save"
                      type="button"
                    >
                      저장
                    </button>

                    <button
                      id="beauty-mobile-service-staff-close"
                      type="button"
                    >
                      닫기
                    </button>

                  </div>

                </div>

              </div>
            `
          )


          document
            .querySelector(
              '#beauty-mobile-service-staff-close'
            )
            ?.addEventListener(
              'click',
              () => {

                document
                  .querySelector(
                    '#beauty-mobile-service-staff-modal'
                  )
                  ?.remove()

              }
            )


          document
            .querySelector(
              '#beauty-mobile-service-staff-save'
            )
            ?.addEventListener(
              'click',
              async () => {

                const selectedStaffIds =
                  Array.from(
                    document.querySelectorAll<HTMLInputElement>(
                      '.beauty-mobile-service-staff-checkbox'
                    )
                  )
                    .filter(
                      (checkbox) =>
                        checkbox.checked
                    )
                    .map(
                      (checkbox) =>
                        Number(
                          checkbox.value
                        )
                    )


                const {
                  error: deleteError
                } =
                  await supabase
                    .from(
                      'beauty_staff_services'
                    )
                    .delete()
                    .eq(
                      'merchant_id',
                      merchantId
                    )
                    .eq(
                      'service_id',
                      productId
                    )


                if (deleteError) {

                  alert(
                    '기존 담당직원 삭제 실패: ' +
                    deleteError.message
                  )

                  return
                }


                if (
                  selectedStaffIds.length >
                  0
                ) {

                  const rows =
                    selectedStaffIds.map(
                      (staffId) => ({

                        merchant_id:
                          merchantId,

                        staff_id:
                          staffId,

                        service_id:
                          productId

                      })
                    )


                  const {
                    error: insertError
                  } =
                    await supabase
                      .from(
                        'beauty_staff_services'
                      )
                      .insert(
                        rows
                      )


                  if (insertError) {

                    alert(
                      '담당직원 저장 실패: ' +
                      insertError.message
                    )

                    return
                  }

                }


                alert(
                  '담당직원이 저장되었습니다.'
                )


                document
                  .querySelector(
                    '#beauty-mobile-service-staff-modal'
                  )
                  ?.remove()


                void renderMerchantProducts()

              }
            )

        }
      )

    }
  )

    document
  .querySelectorAll<HTMLButtonElement>(
    '.merchant-mobile-product-status'
  )
  .forEach(
    (button) => {

      button.addEventListener(
        'click',
        async () => {

          const productId =
            Number(
              button.dataset.id || 0
            )

          const currentStatus =
            button.dataset.status ||
            '판매중'

          const nextStatus =
            currentStatus ===
            '판매중'
              ? '판매중지'
              : '판매중'


          const {
            error
          } =
            await supabase
              .from('products')
              .update({
                status:
                  nextStatus
              })
              .eq(
                'id',
                productId
              )


          if (error) {

            alert(
              '상태 변경 실패: ' +
              error.message
            )

            return
          }


          button.dataset.status =
            nextStatus

          button.textContent =
            nextStatus

          button.classList.toggle(
            'active',
            nextStatus === '판매중'
          )

          button.classList.toggle(
            'stop',
            nextStatus === '판매중지'
          )

        }
      )

    }
  )
  document
  .querySelectorAll<HTMLButtonElement>(
    '.merchant-mobile-product-edit'
  )
  .forEach(
    (button) => {

      button.addEventListener(
        'click',
        () => {

          const productId =
            Number(
              button.dataset.id || 0
            )

          const product =
            products.find(
              (item: any) =>
                Number(item.id) ===
                productId
            )


          if (!product) {
            return
          }


          document
            .querySelector(
              '#merchant-mobile-product-edit-modal'
            )
            ?.remove()


          document.body.insertAdjacentHTML(
            'beforeend',
            `
              <div
                id="merchant-mobile-product-edit-modal"
                class="merchant-mobile-product-modal"
              >

                <div
                  class="merchant-mobile-product-modal-box"
                >

                  <h2>
  ${
    isBeauty
      ? '서비스 수정'
      : '상품 수정'
  }
</h2>


                  <label>
                    상품명
                  </label>

                  <input
                    id="mobile-product-edit-name"
                    type="text"
                    value="${product.product_name || ''}"
                  >


                  <label>
                    가격
                  </label>

                  <input
                    id="mobile-product-edit-price"
                    type="number"
                    value="${Number(
                      product.price || 0
                    )}"
                  >

                  ${
                    isBeauty
                      ? `
                        <label>
                          소요시간
                        </label>
                  
                        <select
                          id="mobile-product-edit-duration"
                        >
                          <option
                            value="15"
                            ${
                              Number(
                                product.duration_minutes || 30
                              ) === 15
                                ? 'selected'
                                : ''
                            }
                          >
                            15분
                          </option>
                  
                          <option
                            value="30"
                            ${
                              Number(
                                product.duration_minutes || 30
                              ) === 30
                                ? 'selected'
                                : ''
                            }
                          >
                            30분
                          </option>
                  
                          <option
                            value="45"
                            ${
                              Number(
                                product.duration_minutes || 30
                              ) === 45
                                ? 'selected'
                                : ''
                            }
                          >
                            45분
                          </option>
                  
                          <option
                            value="60"
                            ${
                              Number(
                                product.duration_minutes || 30
                              ) === 60
                                ? 'selected'
                                : ''
                            }
                          >
                            60분
                          </option>
                  
                          <option
                            value="90"
                            ${
                              Number(
                                product.duration_minutes || 30
                              ) === 90
                                ? 'selected'
                                : ''
                            }
                          >
                            90분
                          </option>
                  
                          <option
                            value="120"
                            ${
                              Number(
                                product.duration_minutes || 30
                              ) === 120
                                ? 'selected'
                                : ''
                            }
                          >
                            120분
                          </option>
                  
                          <option
                            value="150"
                            ${
                              Number(
                                product.duration_minutes || 30
                              ) === 150
                                ? 'selected'
                                : ''
                            }
                          >
                            150분
                          </option>
                  
                          <option
                            value="180"
                            ${
                              Number(
                                product.duration_minutes || 30
                              ) === 180
                                ? 'selected'
                                : ''
                            }
                          >
                            180분
                          </option>
                        </select>
                      `
                      : ''
                  }

                  ${
                    isBeauty
                      ? ''
                      : `
                        <label>
                          카테고리
                        </label>

                        <input
                          id="mobile-product-edit-category"
                          type="text"
                          value="${product.category || ''}"
                        >
                      `
                  }


                  <label>
                    상품 이미지
                  </label>

                  <input
                    id="mobile-product-edit-image-file"
                    type="file"
                    accept="image/*"
                  >


                  <div
                    class="merchant-mobile-product-preview"
                  >

                    ${
                      product.image_url
                        ? `
                          <img
                            id="mobile-product-edit-preview"
                            src="${product.image_url}"
                            alt=""
                          >
                        `
                        : `
                          <span
                            id="mobile-product-edit-preview-text"
                          >
                            이미지 미리보기
                          </span>

                          <img
                            id="mobile-product-edit-preview"
                            alt=""
                            style="display:none;"
                          >
                        `
                    }

                  </div>


                  <div
                    class="merchant-mobile-product-modal-actions"
                  >

                    <button
                      id="mobile-product-edit-save"
                      type="button"
                    >
                      저장
                    </button>

                    <button
                      id="mobile-product-edit-close"
                      type="button"
                    >
                      닫기
                    </button>

                  </div>

                </div>

              </div>
            `
          )


          const imageInput =
            document.querySelector<HTMLInputElement>(
              '#mobile-product-edit-image-file'
            )


          imageInput
            ?.addEventListener(
              'change',
              () => {

                const file =
                  imageInput.files?.[0]

                if (!file) {
                  return
                }


                const preview =
                  document.querySelector<HTMLImageElement>(
                    '#mobile-product-edit-preview'
                  )

                const previewText =
                  document.querySelector<HTMLElement>(
                    '#mobile-product-edit-preview-text'
                  )


                if (preview) {

                  preview.src =
                    URL.createObjectURL(
                      file
                    )

                  preview.style.display =
                    'block'

                }


                if (previewText) {

                  previewText.style.display =
                    'none'

                }

              }
            )


          document
            .querySelector(
              '#mobile-product-edit-close'
            )
            ?.addEventListener(
              'click',
              () => {

                document
                  .querySelector(
                    '#merchant-mobile-product-edit-modal'
                  )
                  ?.remove()

              }
            )


          document
            .querySelector(
              '#mobile-product-edit-save'
            )
            ?.addEventListener(
              'click',
              async () => {

                const productName =
                  (
                    document.querySelector<HTMLInputElement>(
                      '#mobile-product-edit-name'
                    )?.value || ''
                  ).trim()


                const price =
                  Number(
                    document.querySelector<HTMLInputElement>(
                      '#mobile-product-edit-price'
                    )?.value || 0
                  )

                  const durationMinutes =
  isBeauty
    ? Number(
        document.querySelector<HTMLSelectElement>(
          '#mobile-product-edit-duration'
        )?.value || 30
      )
    : null

                const category =
                  isBeauty
                    ? (
                        product.category ||
                        '뷰티서비스'
                      )
                    : (
                        document.querySelector<HTMLInputElement>(
                          '#mobile-product-edit-category'
                        )?.value.trim() ||
                        '기타'
                      )


                if (
                  !productName ||
                  !price
                ) {

                  alert(
                    '상품명과 가격을 입력해주세요.'
                  )

                  return
                }


                let imageUrl =
                  product.image_url || ''


                const newImageFile =
                  document.querySelector<HTMLInputElement>(
                    '#mobile-product-edit-image-file'
                  )?.files?.[0]


                if (newImageFile) {

                  const fileExt =
                    newImageFile.name
                      .split('.')
                      .pop() ||
                    'png'


                  const fileName =
                    Date.now() +
                    '_product_edit.' +
                    fileExt


                  const {
                    error: uploadError
                  } =
                    await supabase.storage
                      .from(
                        'merchant-files'
                      )
                      .upload(
                        fileName,
                        newImageFile
                      )


                  if (uploadError) {

                    alert(
                      '이미지 업로드 실패: ' +
                      uploadError.message
                    )

                    return
                  }


                  const {
                    data
                  } =
                    supabase.storage
                      .from(
                        'merchant-files'
                      )
                      .getPublicUrl(
                        fileName
                      )


                  imageUrl =
                    data.publicUrl

                }


                const {
                  error
                } =
                  await supabase
                    .from(
                      'products'
                    )
                    .update({
                      product_name:
                        productName,
                
                      price:
                        price,
                
                      category:
                        category,
                
                      image_url:
                        imageUrl,
                
                      duration_minutes:
                        isBeauty
                          ? durationMinutes
                          : product.duration_minutes
                    })
                    .eq(
                      'id',
                      productId
                    )


                if (error) {

                  alert(
                    '상품 수정 실패: ' +
                    error.message
                  )

                  return
                }


                alert(
                  '상품이 수정되었습니다.'
                )


                document
                  .querySelector(
                    '#merchant-mobile-product-edit-modal'
                  )
                  ?.remove()


                void renderMerchantProducts()

              }
            )

        }
      )

    }
  )
  const moveMobileProduct = async (
    productId: number,
    direction: 'up' | 'down'
  ) => {
  
    const currentIndex =
      products.findIndex(
        (product: any) =>
          Number(product.id) ===
          productId
      )
  
  
    if (currentIndex < 0) {
      return
    }
  
  
    const targetIndex =
      direction === 'up'
        ? currentIndex - 1
        : currentIndex + 1
  
  
    if (
      targetIndex < 0 ||
      targetIndex >= products.length
    ) {
      return
    }
  
  
    const reordered =
      [...products]
  
  
    const temp =
      reordered[currentIndex]
  
    reordered[currentIndex] =
      reordered[targetIndex]
  
    reordered[targetIndex] =
      temp
  
  
    for (
      let i = 0;
      i < reordered.length;
      i++
    ) {
  
      const {
        error
      } =
        await supabase
          .from('products')
          .update({
            sort_order:
              i + 1
          })
          .eq(
            'id',
            reordered[i].id
          )
  
  
      if (error) {
  
        alert(
          '상품 순서 변경 실패: ' +
          error.message
        )
  
        return
      }
  
    }
  
  
    void renderMerchantProducts()
  }
  
  
  document
    .querySelectorAll<HTMLButtonElement>(
      '.merchant-mobile-product-up'
    )
    .forEach(
      (button) => {
  
        button.addEventListener(
          'click',
          async () => {
  
            await moveMobileProduct(
              Number(
                button.dataset.id || 0
              ),
              'up'
            )
  
          }
        )
  
      }
    )
  
  
  document
    .querySelectorAll<HTMLButtonElement>(
      '.merchant-mobile-product-down'
    )
    .forEach(
      (button) => {
  
        button.addEventListener(
          'click',
          async () => {
  
            await moveMobileProduct(
              Number(
                button.dataset.id || 0
              ),
              'down'
            )
  
          }
        )
  
      }
    )
  
  
  document
    .querySelectorAll<HTMLButtonElement>(
      '.merchant-mobile-product-delete'
    )
    .forEach(
      (button) => {
  
        button.addEventListener(
          'click',
          async () => {
  
            const productId =
              Number(
                button.dataset.id || 0
              )
  
  
            if (
              !confirm(
                '정말 이 상품을 삭제할까요?'
              )
            ) {
              return
            }
  
  
            const {
              error
            } =
              await supabase
                .from('products')
                .delete()
                .eq(
                  'id',
                  productId
                )
  
  
            if (error) {
  
              alert(
                '상품 삭제 실패: ' +
                error.message
              )
  
              return
            }
  
  
            alert(
              '상품이 삭제되었습니다.'
            )
  
  
            void renderMerchantProducts()
  
          }
        )
  
      }
    )
  }

  /* =========================================
   모바일 PICK QR
========================================= */

async function renderMerchantQr() {

    const merchantIdText =
      sessionStorage.getItem(
        'login_merchant_id'
      ) ||
      localStorage.getItem(
        'login_merchant_id'
      )
  
  
    if (!merchantIdText) {
  
      location.replace(
        '/merchant-app'
      )
  
      return
    }
  
  
    const merchantId =
      Number(
        merchantIdText
      )
  
  
    const merchantName =
      sessionStorage.getItem(
        'login_merchant_name'
      ) ||
      localStorage.getItem(
        'login_merchant_name'
      ) ||
      '가맹점'
  
  
    const merchantType =
      sessionStorage.getItem(
        'login_merchant_type'
      ) ||
      localStorage.getItem(
        'login_merchant_type'
      ) ||
      '일반매장'
  
  
    const kioskUrl =
      merchantType === '아카데미'
        ? (
            apiBaseUrl +
            '/academy-chrome?merchant_id=' +
            merchantId
          )
        : (
            'https://nxgsoft.co.kr/pay/?merchant_id=' +
            merchantId
          )

          const {
            data: qrTemplateMerchant,
            error: qrTemplateError
          } =
            await supabase
              .from('merchants')
              .select('qr_template_key')
              .eq(
                'id',
                merchantId
              )
              .maybeSingle()
          
          
          if (qrTemplateError) {
          
            console.error(
              'QR 디자인 조회 실패:',
              qrTemplateError
            )
          
          }
          
          
          const selectedQrTemplateKey =
            qrTemplateMerchant?.qr_template_key ||
            'default'

            const selectedQrPosterSrc =
  selectedQrTemplateKey === 'default'
    ? '/qr-guide-poster.png'
    : `/qr-templates/${selectedQrTemplateKey}.png`
          
          
          const qrTemplateList = [
            {
              key: 'default',
              name: '기본형',
              image: '/qr-guide-poster.png'
            },
          
            ...Array.from(
              {
                length: 11
              },
              (_, index) => {
          
                const number =
                  String(
                    index + 1
                  ).padStart(
                    2,
                    '0'
                  )
          
                return {
                  key:
                    `qr-design-${number}`,
          
                  name:
                    `디자인 ${index + 1}`,
          
                  image:
                    `/qr-templates/qr-design-${number}.png`
                }
          
              }
            )
          ]
  
  
    app.innerHTML = `
      <div class="merchant-mobile-home">
  
        <header class="merchant-mobile-header">
  
          <div>
  
            <div class="merchant-mobile-brand">
              NXG PICK
            </div>
  
            <div class="merchant-mobile-store">
              ${nxgMerchantStoreHeading(merchantName)}
            </div>
  
          </div>
  
          <button
            id="mobile-qr-home"
            class="merchant-mobile-logout"
            type="button"
          >
            홈
          </button>
  
        </header>
  
  
        <main class="merchant-mobile-content">
  
          <div class="merchant-mobile-page-title">
  
            <h1>
              PICK QR
            </h1>
  
            <span>
              가맹점 주문 QR
            </span>
  
          </div>
  
          <div
  class="merchant-mobile-qr-template-section"
>

  <h2>
    QR 디자인 선택
  </h2>

  <div
    class="merchant-mobile-qr-template-grid"
  >

    ${
      qrTemplateList
        .map(
          (template) => {

            const isSelected =
              template.key ===
              selectedQrTemplateKey

            return `
              <button
                type="button"
                class="
                  merchant-mobile-qr-template
                  ${
                    isSelected
                      ? 'active'
                      : ''
                  }
                "
                data-template-key="${template.key}"
              >

                <img
                  src="${template.image}"
                  alt="${template.name}"
                >

                <strong>
                  ${template.name}
                  ${
                    isSelected
                      ? ' ✓'
                      : ''
                  }
                </strong>

              </button>
            `
          }
        )
        .join('')
    }

  </div>

</div>
  
          <div
            class="merchant-mobile-qr-card"
          >
  
            <strong
              class="merchant-mobile-qr-store"
            >
              ${merchantName}
            </strong>
  
  
            <div
  class="
    merchant-mobile-qr-poster
    ${
      selectedQrTemplateKey === 'default'
        ? 'default'
        : 'design'
    }
  "
  data-template="${selectedQrTemplateKey}"
>

  <img
    src="${selectedQrPosterSrc}"
    alt="QR 안내 디자인"
  >

  <div
    id="mobile-merchant-qr-box"
    class="merchant-mobile-qr-box"
  ></div>

</div>
  
  
            <div
              class="merchant-mobile-qr-message"
            >
              QR코드를 스캔해 주문해주세요
            </div>
  
  
            <div
              class="merchant-mobile-qr-url"
            >
              ${kioskUrl}
            </div>
  
  
            <div
              class="merchant-mobile-qr-actions"
            >
  
              <button
                id="mobile-qr-copy"
                type="button"
              >
                주소 복사
              </button>
  
              <button
                id="mobile-qr-open"
                type="button"
              >
                결제창 열기
              </button>

              <button
  id="mobile-qr-save"
  type="button"
>
  이미지 저장
</button>

<button
  id="mobile-qr-share"
  type="button"
>
  공유
</button>

<button
  id="mobile-qr-print"
  type="button"
>
  인쇄
</button>
  
            </div>
  
          </div>
  
        </main>
  
      </div>
    `
  
  
    document
      .querySelector(
        '#mobile-qr-home'
      )
      ?.addEventListener(
        'click',
        () => {
  
          location.href =
            '/merchant-app/home'
  
        }
      )
  
  
    const qrBox =
      document.querySelector<HTMLDivElement>(
        '#mobile-merchant-qr-box'
      )
  
  
    if (qrBox) {
  
        QRCode.toCanvas(
            kioskUrl,
            {
              width: 600,
              margin: 1
            },
        (
          error,
          canvas
        ) => {
  
          if (error) {
  
            alert(
              'QR 생성 실패'
            )
  
            return
          }
  
  
          qrBox.innerHTML = ''
  
          qrBox.appendChild(
            canvas
          )
  
        }
      )
  
    }
  
    document
  .querySelectorAll<HTMLButtonElement>(
    '.merchant-mobile-qr-template'
  )
  .forEach(
    (button) => {

      button.addEventListener(
        'click',
        async () => {

          const templateKey =
            button.dataset.templateKey

          if (!templateKey) {
            return
          }


          const {
            error
          } =
            await supabase
              .from('merchants')
              .update({
                qr_template_key:
                  templateKey
              })
              .eq(
                'id',
                merchantId
              )


          if (error) {

            alert(
              'QR 디자인 저장 실패: ' +
              error.message
            )

            return
          }


          void renderMerchantQr()

        }
      )

    }
  )

  const createMobileQrPosterCanvas =
  async () => {

    const placementMap:
      Record<
        string,
        {
          left: number
          top: number
          width: number
          rotate?: number
        }
      > = {

        default: {
          left: 86,
          top: 59,
          width: 22
        },

        'qr-design-01': {
          left: 70.5,
          top: 53.5,
          width: 35.9
        },

        'qr-design-02': {
          left: 47,
          top: 67,
          width: 32.1
        },

        'qr-design-03': {
          left: 49,
          top: 68.5,
          width: 29.5
        },

        'qr-design-04': {
          left: 49,
          top: 61,
          width: 28.2
        },

        'qr-design-05': {
          left: 50,
          top: 61,
          width: 28.2
        },

        'qr-design-06': {
          left: 50,
          top: 49,
          width: 22.4
        },

        'qr-design-07': {
          left: 49,
          top: 69,
          width: 19.2,
          rotate: -18
        },

        'qr-design-08': {
          left: 50,
          top: 68,
          width: 43.6
        },

        'qr-design-09': {
          left: 50,
          top: 72,
          width: 43.6
        },

        'qr-design-10': {
          left: 50,
          top: 70,
          width: 43.6
        },

        'qr-design-11': {
          left: 50,
          top: 53,
          width: 19.2
        }

      }


    const posterImage =
      new Image()


    await new Promise<void>(
      (
        resolve,
        reject
      ) => {

        posterImage.onload =
          () => resolve()

        posterImage.onerror =
          () => reject(
            new Error(
              'QR 디자인 이미지를 불러오지 못했습니다.'
            )
          )

        posterImage.src =
          selectedQrPosterSrc

      }
    )


    const canvas =
      document.createElement(
        'canvas'
      )


    canvas.width =
      posterImage.naturalWidth

    canvas.height =
      posterImage.naturalHeight


    const ctx =
      canvas.getContext(
        '2d'
      )


    if (!ctx) {

      throw new Error(
        '이미지 생성에 실패했습니다.'
      )

    }


    ctx.drawImage(
      posterImage,
      0,
      0,
      canvas.width,
      canvas.height
    )


    const qrCanvas =
      document.createElement(
        'canvas'
      )


    await QRCode.toCanvas(
      qrCanvas,
      kioskUrl,
      {
        width: 900,
        margin: 1
      }
    )


    const placement =
      placementMap[
        selectedQrTemplateKey
      ] ||
      placementMap.default


    const qrSize =
      canvas.width *
      (
        placement.width /
        100
      )


    const qrCenterX =
      canvas.width *
      (
        placement.left /
        100
      )


    const qrCenterY =
      canvas.height *
      (
        placement.top /
        100
      )


    ctx.save()


    ctx.translate(
      qrCenterX,
      qrCenterY
    )


    if (placement.rotate) {

      ctx.rotate(
        placement.rotate *
        Math.PI /
        180
      )

    }


    ctx.drawImage(
      qrCanvas,
      -qrSize / 2,
      -qrSize / 2,
      qrSize,
      qrSize
    )


    ctx.restore()


    return canvas

  }
  
    document
      .querySelector(
        '#mobile-qr-copy'
      )
      ?.addEventListener(
        'click',
        async () => {
  
          await navigator.clipboard
            .writeText(
              kioskUrl
            )
  
          alert(
            '주소가 복사되었습니다.'
          )
  
        }
      )
  
  
    document
      .querySelector(
        '#mobile-qr-open'
      )
      ?.addEventListener(
        'click',
        () => {
  
          window.open(
            kioskUrl,
            '_blank'
          )
  
        }
      )

      document
  .querySelector(
    '#mobile-qr-save'
  )
  ?.addEventListener(
    'click',
    async () => {

      try {

        const canvas =
          await createMobileQrPosterCanvas()


        if (nxgQrIsNative()) {
          const safeName = merchantName.replace(/[\\/:*?"<>|]/g, '_') + '_PICK_QR.png'
          await nxgQrNative('saveImage',canvas.toDataURL('image/png'),safeName)
          alert('QR 이미지가 저장되었습니다.')
          return
        }

        const blob =
          await new Promise<Blob | null>(
            (resolve) => {

              canvas.toBlob(
                resolve,
                'image/png'
              )

            }
          )


        if (!blob) {

          alert(
            '이미지 생성에 실패했습니다.'
          )

          return
        }


        const url =
          URL.createObjectURL(
            blob
          )


        const link =
          document.createElement(
            'a'
          )


        const safeMerchantName =
          merchantName.replace(
            /[\\/:*?"<>|]/g,
            '_'
          )


        link.href =
          url

        link.download =
          safeMerchantName +
          '_PICK_QR.png'


        document.body.appendChild(
          link
        )

        link.click()

        link.remove()


        URL.revokeObjectURL(
          url
        )

      } catch (error) {

        console.error(error)

        alert(
          'QR 이미지 저장에 실패했습니다.'
        )

      }

    }
  )


document
  .querySelector(
    '#mobile-qr-share'
  )
  ?.addEventListener(
    'click',
    async () => {

      try {

        const canvas =
          await createMobileQrPosterCanvas()


        if (nxgQrIsNative()) {
          await nxgQrNative('shareImage',canvas.toDataURL('image/png'),'NXG_PICK_QR.png')
          return
        }

        const blob =
          await new Promise<Blob | null>(
            (resolve) => {

              canvas.toBlob(
                resolve,
                'image/png'
              )

            }
          )


        if (!blob) {
          return
        }


        const file =
          new File(
            [
              blob
            ],
            'NXG_PICK_QR.png',
            {
              type:
                'image/png'
            }
          )


        if (
          navigator.share &&
          (
            !navigator.canShare ||
            navigator.canShare({
              files: [
                file
              ]
            })
          )
        ) {

          await navigator.share({
            title:
              merchantName +
              ' PICK QR',

            text:
              merchantName +
              ' 주문 QR',

            files: [
              file
            ]
          })

          return
        }


        alert(
          '이 기기에서는 이미지 공유를 지원하지 않습니다.'
        )

      } catch (error: any) {

        if (
          error?.name ===
          'AbortError'
        ) {
          return
        }


        console.error(error)

        alert(
          'QR 공유에 실패했습니다.'
        )

      }

    }
  )


document
  .querySelector(
    '#mobile-qr-print'
  )
  ?.addEventListener(
    'click',
    async () => {

      if (nxgQrIsNative()) {
        try {
          const canvas=await createMobileQrPosterCanvas()
          await nxgQrNative('printImage',canvas.toDataURL('image/png'),'NXG_PICK_QR.png')
        } catch(error) {
          console.error(error)
          alert('안드로이드 인쇄창을 열지 못했습니다.')
        }
        return
      }

      const printWindow =
        window.open(
          '',
          '_blank'
        )


      if (!printWindow) {

        alert(
          '인쇄창을 열 수 없습니다.'
        )

        return
      }


      try {

        const canvas =
          await createMobileQrPosterCanvas()


        const imageUrl =
          canvas.toDataURL(
            'image/png'
          )


        const orientation =
          selectedQrTemplateKey ===
          'default'
            ? 'landscape'
            : 'portrait'


        printWindow.document.write(`
          <!doctype html>

          <html>

            <head>

              <title>
                ${merchantName} PICK QR
              </title>

              <style>

                @page {
                  size: A4 ${orientation};
                  margin: 0;
                }

                html,
                body {
                  margin: 0;
                  padding: 0;
                  width: 100%;
                  height: 100%;
                }

                body {
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  background: #ffffff;
                }

                img {
                  display: block;
                  max-width: 100%;
                  max-height: 100vh;
                  object-fit: contain;
                }

              </style>

            </head>

            <body>

              <img
                src="${imageUrl}"
                onload="
                  window.print();
                  window.onafterprint = function () {
                    window.close();
                  };
                "
              >

            </body>

          </html>
        `)


        printWindow.document.close()

      } catch (error) {

        printWindow.close()

        console.error(error)

        alert(
          'QR 인쇄 준비에 실패했습니다.'
        )

      }

    }
  )
  }

  /* =========================================
   모바일 카드결제
========================================= */

function renderMerchantCard() {

    const merchantId =
      sessionStorage.getItem(
        'login_merchant_id'
      ) ||
      localStorage.getItem(
        'login_merchant_id'
      )
  
  
    if (!merchantId) {
  
      location.replace(
        '/merchant-app'
      )
  
      return
    }
  
  
    const merchantName =
      sessionStorage.getItem(
        'login_merchant_name'
      ) ||
      localStorage.getItem(
        'login_merchant_name'
      ) ||
      '가맹점'
  
  
    app.innerHTML = `
      <div class="merchant-mobile-home">
  
        <header class="merchant-mobile-header">
  
          <div>
  
            <div class="merchant-mobile-brand">
              NXG PICK
            </div>
  
            <div class="merchant-mobile-store">
              ${nxgMerchantStoreHeading(merchantName)}
            </div>
  
          </div>
  
  
          <button
            id="mobile-card-home"
            class="merchant-mobile-logout"
            type="button"
          >
            홈
          </button>
  
        </header>
  
  
        <main class="merchant-mobile-content">
  
          <div
            class="merchant-mobile-page-title"
          >
  
            <h1>
              카드결제
            </h1>
  
            <span>
              결제방식 선택
            </span>
  
          </div>
  
  
          <div
            class="merchant-mobile-card-menu"
          >
  
            <button
              type="button"
              class="merchant-mobile-card-menu-item"
              data-card-menu="ocr"
            >
  
              <span>
                📷
              </span>
  
              <strong>
                OCR 카드결제
              </strong>
  
              <small>
                카드 촬영 후 결제
              </small>
  
            </button>
  
  
            <button
              type="button"
              class="merchant-mobile-card-menu-item"
              data-card-menu="manual"
            >
  
              <span>
                💳
              </span>
  
              <strong>
                수기 카드결제
              </strong>
  
              <small>
                카드정보 직접 입력
              </small>
  
            </button>
  
            <button
  type="button"
  class="merchant-mobile-card-menu-item"
  data-card-menu="sms"
>

  <span>
    📩
  </span>

  <strong>
    SMS결제
  </strong>

  <small>
    결제링크 문자 발송
  </small>

</button>
  
            
  
  
            <button
              type="button"
              class="merchant-mobile-card-menu-item"
              data-card-menu="cash"
            >
  
              <span>
                🧾
              </span>
  
              <strong>
                현금영수증
              </strong>
  
              <small>
                현금영수증 발급
              </small>
  
            </button>

            <button
  type="button"
  class="merchant-mobile-card-menu-item"
  data-card-menu="cash-history"
>

  <span>
    📄
  </span>

  <strong>
    현금영수증 내역
  </strong>

  <small>
    승인내역 · 취소 · 영수증
  </small>

</button>
  
          </div>
  
        </main>
  
      </div>
    `
  
  
    document
      .querySelector(
        '#mobile-card-home'
      )
      ?.addEventListener(
        'click',
        () => {
  
          location.href =
            '/merchant-app/home'
  
        }
      )
  
  
      document
  .querySelector(
    '[data-card-menu="ocr"]'
  )
  ?.addEventListener(
    'click',
    () => {

      location.href =
        '/merchant-app/card/ocr'

    }
  )
  
  
    document
      .querySelector(
        '[data-card-menu="manual"]'
      )
      ?.addEventListener(
        'click',
        () => {
  
          location.href =
            '/merchant-app/card/manual'
  
        }
      )
  
      document
  .querySelector(
    '[data-card-menu="sms"]'
  )
  ?.addEventListener(
    'click',
    () => {

      location.href =
        '/merchant-app/card/sms'

    }
  )
  
  document
  .querySelector(
    '[data-card-menu="menu"]'
  )
  ?.addEventListener(
    'click',
    () => {

      location.href =
        '/merchant-app/card/menu'

    }
  )
  
  
    document
      .querySelector(
        '[data-card-menu="cash"]'
      )
      ?.addEventListener(
        'click',
        () => {
  
          location.href =
            '/merchant-app/card/cash'
  
        }
      )

      document
  .querySelector(
    '[data-card-menu="cash-history"]'
  )
  ?.addEventListener(
    'click',
    () => {

      location.href =
        '/merchant-app/card/cash-history'

    }
  )
  }

  /* =========================================
   모바일 OCR V2 카드결제
========================================= */

function renderMerchantOcrCard() {

  const ocrMerchantType =
    sessionStorage.getItem('login_merchant_type') ||
    localStorage.getItem('login_merchant_type') || ''

  const ocrReturnPath =
    ocrMerchantType === '수기결제'
      ? '/merchant-app/home'
      : '/merchant-app/card'


  const merchantId =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    )

  if (!merchantId) {

    location.replace(
      '/merchant-app'
    )

    return
  }


  const nxgOcrBridge = (window as any).Capacitor

  const nxgOcrTestOnly =
    nxgOcrBridge?.isPluginAvailable?.('NxgOcrTest') === true

  const nxgOcrPlugin =
    nxgOcrTestOnly ? 'NxgOcrTest' : 'NxgOcr'

  if (
    nxgOcrBridge?.getPlatform?.() === 'android' &&
    nxgOcrBridge?.isPluginAvailable?.(nxgOcrPlugin)
  ) {
    app.innerHTML = '<div style="padding:30px">Google OCR 인식 중</div>'

    void (async () => {
      try {
        const scan = await nxgOcrBridge.nativePromise(
          nxgOcrPlugin, 'scan', {}
        )

        if (location.pathname !== '/merchant-app/card/ocr') return

        if (scan?.cancelled) {
          location.href = ocrReturnPath
          return
        }

        const number = String(scan?.cardNumber || '')
        const expiry = String(scan?.expiry || '')

        if (
          !/^\d{16}$/.test(number) ||
          /^(\d)\1{15}$/.test(number) ||
          number.split('').reduce((sum, value, index) => {
            let digit = Number(value)
            if (index % 2 === 0) {
              digit *= 2
              if (digit > 9) digit -= 9
            }
            return sum + digit
          }, 0) % 10 !== 0 ||
          !/^(0[1-9]|1[0-2])\/[0-9]{2}$/.test(expiry)
        ) {
          throw new Error('Invalid OCR result')
        }

        ocrV2RecognizedCardNumber = number

        history.pushState({}, '', '/merchant-app/card/manual')

        renderMerchantManualCard(nxgOcrTestOnly)

        const input = document.querySelector<HTMLInputElement>(
          '#mobile-manual-expiry'
        )

        if (input) input.value = expiry

      } catch {
        ocrV2RecognizedCardNumber = ''
        alert('OCR 인식 실패')
        location.href = ocrReturnPath
      }
    })()

    return
  }

  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) ||
    localStorage.getItem(
      'login_merchant_name'
    ) ||
    '가맹점'

  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>

          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>

        </div>

        <button
          id="mobile-ocr-card-back"
          class="merchant-mobile-logout"
          type="button"
        >
          이전
        </button>

      </header>


      <main class="merchant-mobile-content">

        <div class="merchant-mobile-page-title">

          <h1>
            OCR 카드결제
          </h1>

          <span>
            카드 촬영 인식 테스트 V2
          </span>

        </div>


        <div class="merchant-mobile-manual-card">

  <div
    style="
      padding: 16px;
      text-align: center;
    "
  >

    <strong
      style="
        display: block;
        font-size: 18px;
        margin-bottom: 6px;
      "
    >
      카드를 가이드 안에 맞춰주세요
    </strong>

    <div
  style="
    font-size: 13px;
    margin-bottom: 14px;
  "
>
  카드번호와 유효기간이 잘 보이도록 맞춰주세요.
</div>


  


<div
  id="ocr-v2-camera-wrap"
  style="
    position: relative;
    width: 100%;
    max-width: 560px;
    height: min(68vh, 620px);
    min-height: 420px;
    margin: 0 auto;
    overflow: hidden;
    border-radius: 14px;
    background: #111;
  "
>

  <video
    id="ocr-v2-video"
    autoplay
    playsinline
    muted
    style="
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    "
  ></video>

  <div
  style="
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 10;
    display: flex;
    gap: 8px;
  "
>
  <button
    id="ocr-v2-guide-landscape"
    type="button"
    style="
      padding: 7px 14px;
      border: 0;
      border-radius: 18px;
      font-weight: 700;
    "
  >
    가로형
  </button>

  <button
    id="ocr-v2-guide-portrait"
    type="button"
    style="
      padding: 7px 14px;
      border: 0;
      border-radius: 18px;
      font-weight: 700;
    "
  >
    세로형
  </button>
</div>

  <div
  id="ocr-v2-card-guide"
  style="
    position: absolute;
    left: 50%;
    top: 50%;
    width: 90%;
    aspect-ratio: 1.586 / 1;
    transform: translate(-50%, -50%);
    border: 3px solid #fff;
    border-radius: 14px;
    box-sizing: border-box;
    pointer-events: none;
    box-shadow:
      0 0 0 9999px rgba(0,0,0,0.82);
  "
>


</div>


  <div
    id="ocr-v2-guide-label"
    style="
      position: absolute;
      left: 50%;
      bottom: 12px;
      transform: translateX(-50%);
      padding: 6px 12px;
      border-radius: 20px;
      background: rgba(0,0,0,0.65);
      color: #fff;
      font-size: 12px;
      white-space: nowrap;
      pointer-events: none;
    "
  >
    가로형 카드를 흰색 선에 맞춰주세요
  </div>

</div>


<canvas
  id="ocr-v2-canvas"
  style="display:none;"
></canvas>


    <button
      id="ocr-v2-capture"
      type="button"
      disabled
      style="
        width: 100%;
        margin-top: 10px;
      "
    >
      카드 촬영
    </button>


    <div
      id="ocr-v2-status"
      style="
        margin-top: 14px;
        font-size: 13px;
        line-height: 1.5;
      "
    >
      카메라를 켜주세요.
    </div>

  </div>

</div>

      </main>

    </div>
  `

  let ocrV2CameraStream:
  MediaStream | null =
  null


const ocrV2Video =
  document.querySelector<HTMLVideoElement>(
    '#ocr-v2-video'
  )


  





const ocrV2CardGuide =
  document.querySelector<HTMLDivElement>(
    '#ocr-v2-card-guide'
  )

  const ocrV2GuideLandscape =
  document.querySelector<HTMLButtonElement>(
    '#ocr-v2-guide-landscape'
  )

const ocrV2GuidePortrait =
  document.querySelector<HTMLButtonElement>(
    '#ocr-v2-guide-portrait'
  )

  let ocrV2PortraitMode = false

ocrV2GuideLandscape?.addEventListener(
  'click',
  () => {
    if (!ocrV2CardGuide) return

    ocrV2PortraitMode = false

    ocrV2CardGuide.style.width =
      '90%'

    ocrV2CardGuide.style.height =
      'auto'

    ocrV2CardGuide.style.aspectRatio =
      '1.586 / 1'
  }
)

ocrV2GuidePortrait?.addEventListener(
  'click',
  () => {
    if (!ocrV2CardGuide) return

    ocrV2PortraitMode = true

    ocrV2CardGuide.style.width =
  '68%'

    ocrV2CardGuide.style.height =
      'auto'

    ocrV2CardGuide.style.aspectRatio =
      '1 / 1.586'
  }
)


const ocrV2CaptureButton =
  document.querySelector<HTMLButtonElement>(
    '#ocr-v2-capture'
  )

  const ocrV2Canvas =
  document.querySelector<HTMLCanvasElement>(
    '#ocr-v2-canvas'
  )

const ocrV2Status =
  document.querySelector<HTMLDivElement>(
    '#ocr-v2-status'
  )

  const startOcrV2Camera =
  async () => {

    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {

      alert(
        '이 기기에서는 카메라를 사용할 수 없습니다.'
      )

      return
    }


    try {

      if (ocrV2Status) {

        ocrV2Status.textContent =
          '카메라를 연결하고 있습니다...'

      }


      if (ocrV2CameraStream) {

        ocrV2CameraStream
          .getTracks()
          .forEach(
            (track) => {

              track.stop()

            }
          )

      }


      ocrV2CameraStream =
        await navigator.mediaDevices.getUserMedia({

          audio: false,

          video: {

            facingMode: {
              ideal: 'environment'
            },

            width: {
              ideal: 1920
            },

            height: {
              ideal: 1080
            }

          }

        })


      if (!ocrV2Video) {

        throw new Error(
          '카메라 화면을 찾을 수 없습니다.'
        )

      }


      ocrV2Video.srcObject =
        ocrV2CameraStream


      await ocrV2Video.play()


      if (ocrV2CaptureButton) {

        ocrV2CaptureButton.disabled =
          false

      }


      if (ocrV2Status) {

        ocrV2Status.textContent =
          '카드를 흰색 가이드에 맞춰주세요.'

      }


    } catch (error) {

      if (ocrV2Status) {

        ocrV2Status.textContent =
          '카메라를 실행하지 못했습니다.'

      }


      alert(
        '카메라 권한을 허용해주세요.'
      )

    }

  }

  

  
/*
  OCR Worker 사전 준비

  사용자가 카드 위치를 맞추는 동안
  Tesseract를 미리 로딩한다.
*/

let ocrV2PreparedWorker:
  Awaited<
    ReturnType<
      typeof createWorker
    >
  > | null =
  null

let ocrV2WorkerPreparing:
  Promise<void> | null =
  null


const prepareOcrV2Worker =
  () => {

    if (
      ocrV2PreparedWorker ||
      ocrV2WorkerPreparing
    ) {
      return
    }

    ocrV2WorkerPreparing =
      (
        async () => {

          try {

            const preparedWorker =
              await createWorker(
                'eng'
              )

            await preparedWorker.setParameters({
              tessedit_char_whitelist:
                '0123456789',

              preserve_interword_spaces:
                '1',

              tessedit_pageseg_mode:
                PSM.SINGLE_LINE
            })

            ocrV2PreparedWorker =
              preparedWorker

          } catch (error) {

            console.error(
              'OCR Worker 준비 실패',
              error
            )

          } finally {

            ocrV2WorkerPreparing =
              null

          }

        }
      )()
  }


prepareOcrV2Worker()

  void startOcrV2Camera()

  ocrV2CaptureButton
    ?.addEventListener(
      'click',
      async () => {

        const ocrCaptureStartedAt =
          performance.now()
      
        if (
          !ocrV2Video ||
          !ocrV2Canvas
        ) {

        alert(
          '촬영 화면을 준비하지 못했습니다.'
        )

        return
      }


      if (
        ocrV2Video.readyState < 2 ||
        !ocrV2Video.videoWidth ||
        !ocrV2Video.videoHeight
      ) {

        alert(
          '카메라 화면이 준비되지 않았습니다.'
        )

        return
      }


      const context =
        ocrV2Canvas.getContext(
          '2d',
          {
            willReadFrequently: true
          }
        )


      if (!context) {

        alert(
          '촬영 이미지를 처리하지 못했습니다.'
        )

        return
      }


      const videoWidth =
  ocrV2Video.videoWidth

const videoHeight =
  ocrV2Video.videoHeight


const displayWidth =
  ocrV2Video.clientWidth

const displayHeight =
  ocrV2Video.clientHeight


if (
  !displayWidth ||
  !displayHeight
) {

  alert(
    '카메라 화면 크기를 확인하지 못했습니다.'
  )

  return
}


/*
  video는 object-fit: cover 상태이므로
  실제 원본 영상에서 화면 밖으로 잘려나간
  영역까지 계산한다.
*/

const videoRatio =
  videoWidth /
  videoHeight

const displayRatio =
  displayWidth /
  displayHeight


let visibleSourceWidth =
  videoWidth

let visibleSourceHeight =
  videoHeight

let sourceOffsetX =
  0

let sourceOffsetY =
  0


if (
  videoRatio >
  displayRatio
) {

  /*
    원본 영상이 더 가로로 넓음
    좌우가 잘려서 표시됨
  */

  visibleSourceWidth =
    videoHeight *
    displayRatio

  sourceOffsetX =
    (
      videoWidth -
      visibleSourceWidth
    ) / 2

} else {

  /*
    원본 영상이 더 세로로 김
    위아래가 잘려서 표시됨
  */

  visibleSourceHeight =
    videoWidth /
    displayRatio

  sourceOffsetY =
    (
      videoHeight -
      visibleSourceHeight
    ) / 2

}


/*
  선택한 가로형 / 세로형 카드 가이드의
  실제 화면 위치를 기준으로
  원본 카메라 좌표를 계산한다.
*/

if (!ocrV2CardGuide) {

  alert(
    '카드 가이드 영역을 찾지 못했습니다.'
  )

  return
}


const videoRect =
  ocrV2Video.getBoundingClientRect()

const guideRect =
  ocrV2CardGuide.getBoundingClientRect()


/*
  video 화면 안에서
  카드 가이드가 차지하는 위치
*/

const guideDisplayX =
  guideRect.left -
  videoRect.left

const guideDisplayY =
  guideRect.top -
  videoRect.top




/*
  화면 좌표를
  object-fit: cover가 적용된
  실제 원본 카메라 좌표로 변환한다.
*/

const sourceScaleX =
  visibleSourceWidth /
  displayWidth

const sourceScaleY =
  visibleSourceHeight /
  displayHeight


const sourceX =
  sourceOffsetX +
  guideDisplayX *
  sourceScaleX

const sourceY =
  sourceOffsetY +
  guideDisplayY *
  sourceScaleY




  /*
  OCR V2

  카드번호 위치가 카드 디자인마다 다르기 때문에
  특정 점선 영역만 자르지 않고
  흰색 카드 가이드 전체를 OCR 원본으로 사용한다.
*/

const cardSourceWidth =
guideRect.width *
sourceScaleX

const cardSourceHeight =
guideRect.height *
sourceScaleY


ocrV2Canvas.width =
Math.max(
  1,
  Math.round(
    cardSourceWidth
  )
)

ocrV2Canvas.height =
Math.max(
  1,
  Math.round(
    cardSourceHeight
  )
)


context.clearRect(
0,
0,
ocrV2Canvas.width,
ocrV2Canvas.height
)


context.drawImage(
ocrV2Video,

sourceX,
sourceY,
cardSourceWidth,
cardSourceHeight,

0,
0,
ocrV2Canvas.width,
ocrV2Canvas.height
)

/*
  한 장 촬영 완료 후 카메라 즉시 종료

  촬영 이미지는 갤러리나 서버에 저장하지 않고
  메모리의 canvas에서만 OCR 처리한다.
*/

if (ocrV2CameraStream) {

  ocrV2CameraStream
    .getTracks()
    .forEach(
      track =>
        track.stop()
    )

  ocrV2CameraStream =
    null
}

ocrV2Video.pause()
ocrV2Video.srcObject =
  null

if (ocrV2Status) {
  ocrV2Status.textContent =
    '사진 촬영 완료 · 카드번호 분석 중...'
}

await new Promise<void>(
  resolve =>
    requestAnimationFrame(
      () =>
        requestAnimationFrame(
          () => resolve()
        )
    )
)

/*
  OCR 방향 후보 생성

  카드 방향에 관계없이 인식할 수 있도록
  0 / 90 / 180 / 270도 이미지를
  메모리에서만 생성한다.

  파일 저장 / 업로드는 하지 않는다.
*/

const createRotatedOcrCanvas =
  (
    sourceCanvas:
      HTMLCanvasElement,

    degree:
      0 | 90 | 180 | 270

  ) => {

    const rotatedCanvas =
      document.createElement(
        'canvas'
      )


    const rotatedContext =
      rotatedCanvas.getContext(
        '2d',
        {
          willReadFrequently: true
        }
      )


    if (!rotatedContext) {

      return null

    }


    const sourceCanvasWidth =
      sourceCanvas.width

    const sourceCanvasHeight =
      sourceCanvas.height


    if (
      degree === 90 ||
      degree === 270
    ) {

      rotatedCanvas.width =
        sourceCanvasHeight

      rotatedCanvas.height =
        sourceCanvasWidth

    } else {

      rotatedCanvas.width =
        sourceCanvasWidth

      rotatedCanvas.height =
        sourceCanvasHeight

    }


    rotatedContext.save()


    rotatedContext.translate(
      rotatedCanvas.width / 2,
      rotatedCanvas.height / 2
    )


    rotatedContext.rotate(
      degree *
      Math.PI /
      180
    )


    rotatedContext.drawImage(
      sourceCanvas,
      -sourceCanvasWidth / 2,
      -sourceCanvasHeight / 2
    )


    rotatedContext.restore()


    return rotatedCanvas

  }

  const ocrV2NumberSource =
  ocrV2Canvas

 /*
  카드번호 전용 OCR 영역

  화면의 카드번호 점선 영역과 동일하게
  카드 전체 중 가운데 숫자 영역만 잘라낸다.
*/




const ocrV2NumberAreas =
(
  ocrV2PortraitMode
    ? [
        {
          y: 0.05,
          height: 0.38
        },
        {
          y: 0.22,
          height: 0.38
        },
        {
          y: 0.39,
          height: 0.38
        },
        {
          y: 0.56,
          height: 0.38
        }
      ]
    : [
        {
          y: 0.16,
          height: 0.30
        },
        {
          y: 0.28,
          height: 0.30
        },
        {
          y: 0.40,
          height: 0.30
        }
      ]
)
.map(
  ({
    y,
    height
  }) => {

    const canvas =
      document.createElement(
        'canvas'
      )

    const context =
      canvas.getContext(
        '2d',
        {
          willReadFrequently: true
        }
      )

    if (!context) {
      return null
    }

    const sourceX =
  Math.round(
    ocrV2NumberSource.width *
    0.02
  )

  const sourceY =
  Math.round(
    ocrV2NumberSource.height *
    y
  )

  const sourceWidth =
  Math.round(
    ocrV2NumberSource.width *
    0.96
  )

  const sourceHeight =
  Math.round(
    ocrV2NumberSource.height *
    height
  )

    canvas.width =
      Math.max(
        1,
        sourceWidth
      )

    canvas.height =
      Math.max(
        1,
        sourceHeight
      )

      context.drawImage(
        ocrV2NumberSource,
      
        sourceX,
        sourceY,
        sourceWidth,
        sourceHeight,

      0,
      0,
      canvas.width,
      canvas.height
    )

    return canvas
  }
)
.filter(
  (
    canvas
  ): canvas is HTMLCanvasElement =>
    canvas !== null
)



/*
  유효기간 OCR 영역

  촬영은 한 번만 한다.
  이미 촬영된 카드 이미지에서
  카드 하단 영역을 별도로 잘라
  유효기간 OCR에 사용한다.

  카드마다 유효기간 위치가 다르므로
  너무 좁게 자르지 않고
  카드 하단의 넓은 영역을 확보한다.
*/

const createCardExpiryArea =
(
  sourceCanvas: HTMLCanvasElement
) => {

  const canvas =
    document.createElement(
      'canvas'
    )

  const context =
    canvas.getContext(
      '2d',
      {
        willReadFrequently: true
      }
    )

  if (!context) {
    return null
  }


  const sourceX =
    Math.round(
      sourceCanvas.width *
      0.02
    )

  const sourceY =
    Math.round(
      sourceCanvas.height *
      0.52
    )

  const sourceWidth =
    Math.round(
      sourceCanvas.width *
      0.96
    )

  const sourceHeight =
    Math.round(
      sourceCanvas.height *
      0.42
    )


  canvas.width =
    Math.max(
      1,
      sourceWidth
    )

  canvas.height =
    Math.max(
      1,
      sourceHeight
    )


  context.drawImage(
    sourceCanvas,

    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,

    0,
    0,
    canvas.width,
    canvas.height
  )


  return canvas
}


const ocrV2ExpiryArea =
  createCardExpiryArea(
    ocrV2Canvas
  )

  

  const ocrV2RotationCandidates =
  ocrV2NumberAreas.flatMap(
    (numberArea) =>
      [
        createRotatedOcrCanvas(
          numberArea,
          0
        ),

        createRotatedOcrCanvas(
          numberArea,
          90
        ),

        createRotatedOcrCanvas(
          numberArea,
          180
        ),

        createRotatedOcrCanvas(
          numberArea,
          270
        )
      ].filter(
        (
          canvas
        ): canvas is HTMLCanvasElement =>
          canvas !== null
      )
  )

/*
  OCR 다중 전처리

  카드 색상 / 음각 / 반사광에 대응하기 위해
  한 장을 여러 형태로 변환한다.
*/

const createOcrProcessedCanvases =
  (
    sourceCanvas:
      HTMLCanvasElement
  ) => {

    const results:
      HTMLCanvasElement[] =
      []


      const createCopy = () => {

        const canvas =
          document.createElement(
            'canvas'
          )

          canvas.width =
          sourceCanvas.width * 2
        
        canvas.height =
          sourceCanvas.height * 2


        const context =
          canvas.getContext(
            '2d',
            {
              willReadFrequently: true
            }
          )


        if (!context) {

          return null

        }
       
        context.imageSmoothingEnabled =
        true

      context.imageSmoothingQuality =
        'high'

      context.globalCompositeOperation =
        'copy'

      context.filter =
        'contrast(1.2) brightness(1.05)'

      context.drawImage(
        sourceCanvas,
        0,
        0,
        canvas.width,
        canvas.height
      )

      context.filter =
        'none'

      context.globalCompositeOperation =
        'source-over'


        return {
          canvas,
          context
        }

      }


    /*
      1. 원본
    */

    const original =
      createCopy()


    if (original) {

      results.push(
        original.canvas
      )

    }


    /*
      나머지 전처리에서 사용할
      평균 밝기 계산
    */

    const brightnessSource =
      createCopy()


    if (!brightnessSource) {

      return results

    }


    const brightnessImageData =
      brightnessSource.context
        .getImageData(
          0,
          0,
          brightnessSource.canvas.width,
          brightnessSource.canvas.height
        )


    const brightnessPixels =
      brightnessImageData.data


    let brightnessTotal =
      0


    for (
      let i = 0;
      i < brightnessPixels.length;
      i += 4
    ) {

      brightnessTotal +=
        brightnessPixels[i] *
          0.299 +
        brightnessPixels[i + 1] *
          0.587 +
        brightnessPixels[i + 2] *
          0.114

    }


    const pixelCount =
      brightnessPixels.length / 4


    const averageBrightness =
      pixelCount > 0
        ? brightnessTotal /
          pixelCount
        : 128


    const threshold =
      Math.max(
        70,
        Math.min(
          195,
          averageBrightness *
            0.92
        )
      )


    /*
      전처리 이미지 생성 함수
    */

      const createVariant =
      (
        mode:
          'gray' |
          'contrast' |
          'binary' |
          'inverse' |
          'strongContrast'
      ) => {

        const copy =
          createCopy()


        if (!copy) {

          return

        }


        const imageData =
          copy.context.getImageData(
            0,
            0,
            copy.canvas.width,
            copy.canvas.height
          )


        const pixels =
          imageData.data


        for (
          let i = 0;
          i < pixels.length;
          i += 4
        ) {

          let gray =
            pixels[i] *
              0.299 +
            pixels[i + 1] *
              0.587 +
            pixels[i + 2] *
              0.114


          let value =
            gray

            if (
              mode === 'strongContrast'
            ) {
              gray =
                Math.max(
                  0,
                  Math.min(
                    255,
                    (gray - 128) *
                      2.2 +
                      128
                  )
                )
            
              value =
                gray
            }

          if (
            mode ===
            'contrast'
          ) {

            value =
              Math.max(
                0,
                Math.min(
                  255,
                  (
                    gray -
                    128
                  ) *
                    1.6 +
                  128
                )
              )

          }


          if (
            mode ===
            'binary'
          ) {

            value =
              gray >
              threshold
                ? 255
                : 0

          }


          if (
            mode ===
            'inverse'
          ) {

            value =
              gray >
              threshold
                ? 0
                : 255

          }


          pixels[i] =
            value

          pixels[i + 1] =
            value

          pixels[i + 2] =
            value

        }


        copy.context.putImageData(
          imageData,
          0,
          0
        )


        results.push(
          copy.canvas
        )

      }


    /*
      2. 그레이스케일
      3. 대비 강화
      4. 흑백
      5. 반전 흑백
    */

      createVariant('contrast')

      


    /*
      평균 밝기 계산용 임시 canvas 정리
    */

    brightnessSource.canvas.width =
      0

    brightnessSource.canvas.height =
      0


    return results

  }


/*
  카드번호 OCR 후보
*/

const ocrV2ProcessedCandidates =
  ocrV2RotationCandidates
    .flatMap(
      (canvas) =>
        createOcrProcessedCanvases(
          canvas
        )
    )

  /*
  카드 이미지에서 카드번호 후보 줄 탐색

  기존처럼 단순히 픽셀 변화가 많은 영역을 찾지 않고,
  세로 방향으로 이어지는 문자 높이와
  가로 방향으로 길게 배열된 영역을 함께 검사한다.
*/

const findLargestTextBand =
(
  sourceCanvas: HTMLCanvasElement
): HTMLCanvasElement | null => {

  const context =
    sourceCanvas.getContext(
      '2d',
      {
        willReadFrequently: true
      }
    )

  if (!context) {
    return null
  }

  const width =
    sourceCanvas.width

  const height =
    sourceCanvas.height

  if (
    width < 10 ||
    height < 10
  ) {
    return null
  }

  const imageData =
    context.getImageData(
      0,
      0,
      width,
      height
    )

  const data =
    imageData.data

  /*
    카드 테두리 / 칩 영향을 줄이기 위해
    좌우 가장자리는 검사에서 제외
  */

  const startX =
    Math.round(
      width * 0.06
    )

  const endX =
    Math.round(
      width * 0.94
    )

  const rowScores =
    new Array<number>(
      height
    ).fill(0)

  /*
    각 행에서 문자처럼 반복되는
    밝기 경계를 계산
  */

  for (
    let y = 2;
    y < height - 2;
    y++
  ) {

    let edgeCount = 0

    for (
      let x = startX + 2;
      x < endX - 2;
      x += 2
    ) {

      const index =
        (
          y * width +
          x
        ) * 4

      const leftIndex =
        (
          y * width +
          x - 2
        ) * 4

      const gray =
        (
          data[index] * 0.299 +
          data[index + 1] * 0.587 +
          data[index + 2] * 0.114
        )

      const leftGray =
        (
          data[leftIndex] * 0.299 +
          data[leftIndex + 1] * 0.587 +
          data[leftIndex + 2] * 0.114
        )

      if (
        Math.abs(
          gray -
          leftGray
        ) > 32
      ) {
        edgeCount++
      }
    }

    rowScores[y] =
      edgeCount
  }

  /*
    한 행에서 의미 있는 글자 경계가
    얼마나 있어야 하는지 결정

    작은 로고나 짧은 문구는 제외하고
    카드번호처럼 가로로 긴 문자열을 우선한다.
  */

  const minimumEdges =
    Math.max(
      8,
      Math.round(
        (
          endX -
          startX
        ) / 55
      )
    )

  const activeRows =
    rowScores.map(
      score =>
        score >=
        minimumEdges
    )

  /*
    중간에 1~2픽셀 끊긴 부분 연결
  */

  for (
    let y = 2;
    y < height - 2;
    y++
  ) {

    if (
      !activeRows[y] &&
      (
        activeRows[y - 1] ||
        activeRows[y - 2]
      ) &&
      (
        activeRows[y + 1] ||
        activeRows[y + 2]
      )
    ) {
      activeRows[y] =
        true
    }
  }

  type TextBand = {
    top: number
    bottom: number
    bandHeight: number
    score: number
  }

  const bands:
    TextBand[] =
    []

  let bandStart =
    -1

  for (
    let y = 0;
    y <= height;
    y++
  ) {

    const active =
      y < height &&
      activeRows[y]

    if (
      active &&
      bandStart < 0
    ) {
      bandStart =
        y
    }

    if (
      !active &&
      bandStart >= 0
    ) {

      const bandEnd =
        y - 1

      const bandHeight =
        bandEnd -
        bandStart +
        1

      /*
        너무 얇은 선과
        지나치게 큰 그림 영역 제외
      */

      if (
        bandHeight >=
          height * 0.025 &&
        bandHeight <=
          height * 0.22
      ) {

        let totalScore =
          0

        for (
          let row =
            bandStart;
          row <=
            bandEnd;
          row++
        ) {
          totalScore +=
            rowScores[row]
        }

        /*
          큰 글자일수록 높이가 크고,
          카드번호처럼 긴 문자열일수록
          edge 점수가 높다.
        */

        const score =
          totalScore *
          Math.pow(
            bandHeight,
            1.35
          )

        bands.push({
          top:
            bandStart,

          bottom:
            bandEnd,

          bandHeight,

          score
        })
      }

      bandStart =
        -1
    }
  }

  if (
    bands.length === 0
  ) {
    return null
  }

  bands.sort(
    (a, b) =>
      b.score -
      a.score
  )

  const bestBand =
    bands[0]

  /*
    카드번호 위/아래 여유
  */

    const paddingY =
    Math.max(
      8,
      Math.round(
        bestBand.bandHeight *
        0.65
      )
    )

  const cropTop =
    Math.max(
      0,
      bestBand.top -
      paddingY
    )

  const cropBottom =
    Math.min(
      height,
      bestBand.bottom +
      paddingY
    )

    const cropX =
  Math.round(
    width * 0.01
  )

const cropWidth =
  Math.round(
    width * 0.98
  )

  const cropHeight =
    cropBottom -
    cropTop

  const outputCanvas =
    document.createElement(
      'canvas'
    )

  outputCanvas.width =
    Math.max(
      1,
      cropWidth
    )

  outputCanvas.height =
    Math.max(
      1,
      cropHeight
    )

  const outputContext =
    outputCanvas.getContext(
      '2d',
      {
        willReadFrequently: true
      }
    )

  if (!outputContext) {
    return null
  }

  outputContext.drawImage(
    sourceCanvas,

    cropX,
    cropTop,
    cropWidth,
    cropHeight,

    0,
    0,
    outputCanvas.width,
    outputCanvas.height
  )

  return outputCanvas
}


const ocrV2LargestTextBand =
  findLargestTextBand(
    ocrV2NumberSource
  ) ||
  ocrV2RotationCandidates
    .map(
      canvas =>
        findLargestTextBand(
          canvas
        )
    )
    .find(
      (
        canvas
      ): canvas is HTMLCanvasElement =>
        canvas !== null
    ) ||
  null

const ocrV2RecognitionCandidates =
  ocrV2LargestTextBand
    ? createOcrProcessedCanvases(
        ocrV2LargestTextBand
      ).filter(
        (_, index) =>
          index === 0 ||
          index === 1
      )
  : ocrV2ProcessedCandidates.filter(
      (_, index) => {
        const variantIndex =
  index % 2

return (
  variantIndex === 0 ||
  variantIndex === 1
)
      }
    )


/*
  유효기간 OCR 후보

  카드 촬영은 다시 하지 않는다.
  같은 촬영 이미지에서 잘라둔
  ocrV2ExpiryArea를 사용한다.

  카드 방향이 반대인 경우까지 고려해
  0도 / 180도 두 방향을 검사한다.
*/

const ocrV2ExpiryRotationCandidates =
  ocrV2ExpiryArea
    ? [
        createRotatedOcrCanvas(
          ocrV2ExpiryArea,
          0
        ),

        createRotatedOcrCanvas(
          ocrV2ExpiryArea,
          180
        )
      ].filter(
        (
          canvas
        ): canvas is HTMLCanvasElement =>
          canvas !== null
      )
    : []


const ocrV2ExpiryProcessedCandidates =
  ocrV2ExpiryRotationCandidates
    .flatMap(
      (canvas) =>
        createOcrProcessedCanvases(
          canvas
        )
    )


/*
  유효기간은 카드번호보다 짧기 때문에
  모든 전처리를 돌리지 않는다.

  각 방향에서 필요한 후보만 사용해
  OCR 시간을 줄인다.
*/

const ocrV2ExpiryRecognitionCandidates =
  ocrV2ExpiryProcessedCandidates.filter(
    (_, index) =>
      index === 0 ||
      index === 1 ||
      index === 5 ||
      index === 6
  )

    /*
  Tesseract OCR 실행

  현재 단계에서는
  카드번호 후보를 화면에 표시만 한다.
  저장 / 업로드 / 결제 전송은 하지 않는다.
*/

if (ocrV2Status) {

  ocrV2Status.textContent =
    '카드번호를 분석하고 있습니다...'

}


ocrV2CaptureButton.disabled =
  true


void (
  async () => {

    let worker:
      Awaited<
        ReturnType<
          typeof createWorker
        >
      > | null =
      null


    try {

      if (ocrV2WorkerPreparing) {
        await ocrV2WorkerPreparing
      }
      
      worker =
        ocrV2PreparedWorker
      
      ocrV2PreparedWorker =
        null
      
      if (!worker) {
      
        worker =
          await createWorker(
            'eng'
          )
      
        await worker.setParameters({
          tessedit_char_whitelist: '0123456789',
          preserve_interword_spaces: '1',
          tessedit_pageseg_mode: PSM.SINGLE_LINE
        })
      
      }


      const detectedCandidates:
        string[] =
        []

        const isValidLuhn =
  (
    value: string
  ) => {

    let sum = 0
    let doubleDigit = false

    for (
      let i =
        value.length - 1;
      i >= 0;
      i--
    ) {

      let digit =
        Number(
          value[i]
        )

      if (doubleDigit) {

        digit *= 2

        if (digit > 9) {
          digit -= 9
        }
      }

      sum += digit

      doubleDigit =
        !doubleDigit
    }

    return (
      sum % 10 === 0
    )
  }


const earlyCandidateCounts =
  new Map<
    string,
    number
  >()

  const primaryOcrCandidates =
  ocrV2RecognitionCandidates.slice(
    0,
    1
  )

const fallbackOcrCandidates =
  ocrV2RecognitionCandidates.slice(
    1
  )

const orderedOcrCandidates =
  [
    ...primaryOcrCandidates,
    ...fallbackOcrCandidates
  ]

  

const ocrPassTimes:
  number[] =
  []

  let ocrPassNumber =
  0

for (
  const candidateCanvas
  of orderedOcrCandidates
) {

  ocrPassNumber++

  const candidateStartIndex =
    detectedCandidates.length

    

  const ocrStartedAt =
    performance.now()

  const result =
    await worker.recognize(
      candidateCanvas
    )

  const ocrElapsedSeconds =
    (
      performance.now() -
      ocrStartedAt
    ) / 1000

  console.log(
    `[OCR ${ocrPassNumber}]`,
    ocrElapsedSeconds.toFixed(2) +
      '초'
  )

  ocrPassTimes.push(
    ocrElapsedSeconds
  )

        /*
          OCR 원문은 로그로 남기지 않는다.
          숫자만 메모리에서 추출한다.
        */

          const rawLines =
          result.data.text
            .split(/\r?\n/)
            .map(
              line =>
                line.trim()
            )
            .filter(Boolean)
        
        const digitLines =
          rawLines
            .map(
              line =>
                line.replace(
                  /\D/g,
                  ''
                )
            )
            .filter(Boolean)
        
        const fullDigits =
          result.data.text.replace(
            /\D/g,
            ''
          )
        
          for (
            let length = 19;
            length >= 13;
            length--
          ) {
          
            if (
              fullDigits.length < length
            ) {
              continue
            }
          
            for (
              let start = 0;
              start <=
                fullDigits.length - length;
              start++
            ) {
          
              detectedCandidates.push(
                fullDigits.slice(
                  start,
                  start + length
                )
              )
          
            }
          
          }
        
        


        /*
          카드번호는 일반적으로
          13~19자리 범위에서 검사한다.
        */

          for (
            let start = 0;
            start < digitLines.length;
            start++
          ) {
  
            let combined = ''
  
            for (
              let end = start;
              end < Math.min(
                start + 5,
                digitLines.length
              );
              end++
            ) {
  
              combined +=
                digitLines[end]
  
              if (
                combined.length > 19
              ) {
                break
              }
  
              if (
                combined.length >= 13 &&
                combined.length <= 19
              ) {
  
                detectedCandidates.push(
                  combined
                )
  
              }
  
            }
  
          }

          const currentRecognitionCandidates =
  Array.from(
    new Set(
      detectedCandidates
        .slice(
          candidateStartIndex
        )
        .filter(
          value =>
            isValidLuhn(
              value
            )
        )
    )
  )

for (
  const candidate
  of currentRecognitionCandidates
) {

  earlyCandidateCounts.set(
    candidate,
    (
      earlyCandidateCounts.get(
        candidate
      ) || 0
    ) + 1
  )
}

const earlyConfirmedCandidate =
  Array.from(
    earlyCandidateCounts.entries()
  )
    .find(
      ([, count]) =>
        count >= 2
    )

if (earlyConfirmedCandidate) {

  break

}

      }

      /*
  유효기간 OCR

  카드 촬영은 다시 하지 않는다.
  같은 촬영 이미지에서 만들어둔
  유효기간 후보 영역만 OCR 한다.
*/

const detectedExpiryCandidates:
string[] =
[]

const skipExpiryOcr =
  true

if (ocrV2Status) {

ocrV2Status.textContent =
  '카드번호 확인 완료 · 유효기간 분석 중...'

}


/*
유효기간은 숫자와 / 만 인식한다.
*/

await worker.setParameters({
tessedit_char_whitelist:
  '0123456789/',
preserve_interword_spaces:
  '1',
tessedit_pageseg_mode:
  PSM.SINGLE_LINE
})


for (
  const candidateCanvas
  of skipExpiryOcr
    ? []
    : ocrV2ExpiryRecognitionCandidates
  ) {

const result =
  await worker.recognize(
    candidateCanvas
  )


/*
  OCR 원문은 저장하거나
  로그로 남기지 않는다.
*/

const expiryDigits =
  result.data.text.replace(
    /\D/g,
    ''
  )


/*
  OCR 결과 안에서 MMYY 형태의
  4자리 후보를 모두 검사한다.
*/

for (
  let index = 0;
  index <=
    expiryDigits.length - 4;
  index++
) {

  const candidate =
    expiryDigits.slice(
      index,
      index + 4
    )


  const month =
    Number(
      candidate.slice(
        0,
        2
      )
    )


  const year =
    Number(
      candidate.slice(
        2,
        4
      )
    )


  /*
    월은 01 ~ 12만 허용한다.
  */

  if (
    month < 1 ||
    month > 12
  ) {
    continue
  }


  /*
    이미 만료된 카드는
    유효기간 후보에서 제외한다.
  */

  const now =
    new Date()

  const currentYear =
    now.getFullYear() %
    100

  const currentMonth =
    now.getMonth() + 1


  const isExpired =
    year < currentYear ||
    (
      year === currentYear &&
      month < currentMonth
    )


  if (isExpired) {
    continue
  }


  detectedExpiryCandidates.push(
    candidate
  )

}

}


/*
같은 유효기간이 여러 OCR 후보에서
반복 검출됐는지 계산한다.
*/

const expiryCandidateCounts =
new Map<
  string,
  number
>()


for (
const candidate
of detectedExpiryCandidates
) {

expiryCandidateCounts.set(
  candidate,
  (
    expiryCandidateCounts.get(
      candidate
    ) || 0
  ) + 1
)

}


const rankedExpiryCandidates =
Array.from(
  expiryCandidateCounts.entries()
)
  .sort(
    (
      first,
      second
    ) =>
      second[1] -
      first[1]
  )


const bestExpiryCandidate =
rankedExpiryCandidates[0]


const expiryDate =
bestExpiryCandidate
  ? bestExpiryCandidate[0]
  : null

      /*
        Luhn 검사
      */

     


      /*
  Luhn을 통과한 후보만 남긴다.

  같은 번호가 여러 OCR 방향에서
  반복 검출되었는지도 함께 계산한다.
*/



const validCandidates =
  detectedCandidates.filter(
  (value) =>
    isValidLuhn(
      value
    )
)


const candidateCounts =
new Map<
  string,
  number
>()


for (
const candidate
of validCandidates
) {

candidateCounts.set(
  candidate,
  (
    candidateCounts.get(
      candidate
    ) || 0
  ) + 1
)

}


/*
반복 검출 횟수가 높은 순서대로 정렬
*/

const rankedCandidates =
Array.from(
  candidateCounts.entries()
)
  .sort(
    (
      first,
      second
    ) =>
      second[1] -
      first[1]
  )


const bestCandidate =
rankedCandidates[0]

const secondCandidate =
  rankedCandidates[1]

/*
성공 조건

1. Luhn 통과
2. 같은 번호가 최소 2회 이상 검출
3. 2위 후보보다 더 많이 검출

애매한 결과는 자동 성공시키지 않는다.
*/

const hasReliableCandidate =
  Boolean(
    bestCandidate &&
    bestCandidate[1] >= 2 &&
    (
      !secondCandidate ||
      bestCandidate[1] >
        secondCandidate[1]
    )
  )
  


if (
hasReliableCandidate &&
bestCandidate
) {

const cardNumber =
  bestCandidate[0]


  const formattedCardNumber =
  cardNumber.replace(
    /(\d{4})(?=\d)/g,
    '$1 '
  )


const formattedExpiryDate =
  expiryDate
    ? (
        expiryDate.slice(
          0,
          2
        ) +
        ' / ' +
        expiryDate.slice(
          2,
          4
        )
      )
    : '인식 실패'

    ocrV2RecognizedCardNumber =
  cardNumber

  if (ocrV2Status) {

  ocrV2Status.textContent =
  '카드번호 : ' +
  formattedCardNumber +
  '\n' +
  '유효기간 : ' +
  formattedExpiryDate +
  '\n\n' +
  'OCR 전처리 : ' +
(
  (
    performance.now() -
    ocrCaptureStartedAt
  ) / 1000 -
  ocrPassTimes.reduce(
    (sum, seconds) =>
      sum + seconds,
    0
  )
).toFixed(2) +
'초' +
'\n' +
  'OCR 1차 : ' +
  (
    ocrPassTimes[0] ??
    0
  ).toFixed(2) +
  '초' +
  '\n' +
  'OCR 2차 : ' +
  (
    ocrPassTimes[1] ??
    0
  ).toFixed(2) +
  '초'

  ocrV2Status.style.whiteSpace =
  'pre-line'

}

history.pushState(
{},
'',
'/merchant-app/card/manual'
)

renderMerchantManualCard()


} else if (
rankedCandidates.length > 0
) {

if (ocrV2Status) {

  ocrV2Status.textContent =
    '카드번호 후보는 감지했지만 정확도가 부족합니다. 다시 촬영해주세요.'

}

void startOcrV2Camera()

} else {

if (ocrV2Status) {

  ocrV2Status.textContent =
    '카드번호를 정확히 읽지 못했습니다. 빛 반사를 피해서 다시 촬영해주세요.'

}
void startOcrV2Camera()
}


    } catch (error) {

      if (ocrV2Status) {

        ocrV2Status.textContent =
          'OCR 분석 중 오류가 발생했습니다.'

      }

    } finally {

      if (worker) {

        await worker.terminate()

      }


      /*
        전처리 후보 canvas 메모리 정리
      */

      for (
        const canvas
        of ocrV2ProcessedCandidates
      ) {

        canvas.width =
          0

        canvas.height =
          0

      }


      for (
        const canvas
        of ocrV2RotationCandidates
      ) {

        canvas.width =
          0

        canvas.height =
          0

      }


      if (ocrV2Canvas) {

        const clearContext =
          ocrV2Canvas.getContext(
            '2d'
          )


        clearContext?.clearRect(
          0,
          0,
          ocrV2Canvas.width,
          ocrV2Canvas.height
        )

      }


      ocrV2CaptureButton.disabled =
        false

    }

  }
)()

     

    }
  )

  document
  .querySelector(
    '#mobile-ocr-card-back'
  )
  ?.addEventListener(
    'click',
    () => {

      if (ocrV2CameraStream) {

        ocrV2CameraStream
          .getTracks()
          .forEach(
            (track) => {

              track.stop()

            }
          )

        ocrV2CameraStream =
          null

      }


      if (ocrV2Video) {

        ocrV2Video.srcObject =
          null

      }


      location.href = ocrReturnPath

    }
  )

}

 /* =========================================
   모바일 수기 카드결제
========================================= */

let ocrV2RecognizedCardNumber = ''

function renderMerchantManualCard(ocrTestOnly = false) {

    const merchantIdText =
      sessionStorage.getItem(
        'login_merchant_id'
      ) ||
      localStorage.getItem(
        'login_merchant_id'
      )
  
  
    if (!merchantIdText) {
  
      location.replace(
        '/merchant-app'
      )
  
      return
    }
  
  
    const merchantId =
      Number(
        merchantIdText
      )
  
  
    const merchantName =
      sessionStorage.getItem(
        'login_merchant_name'
      ) ||
      localStorage.getItem(
        'login_merchant_name'
      ) ||
      '가맹점'
  
  
    app.innerHTML = `
      <div class="merchant-mobile-home">
  
        <header class="merchant-mobile-header">
  
          <div>
  
            <div class="merchant-mobile-brand">
              NXG PICK
            </div>
  
            <div class="merchant-mobile-store">
              ${nxgMerchantStoreHeading(merchantName)}
            </div>
  
          </div>
  
          <button
            id="mobile-manual-card-back"
            class="merchant-mobile-logout"
            type="button"
          >
            이전
          </button>
  
        </header>
  
  
        <main class="merchant-mobile-content">
  
          <div class="merchant-mobile-page-title">
  
            <h1>
              수기 카드결제
            </h1>
  
            <span>
              카드정보 직접 입력
            </span>
  
          </div>
  
  
          <div
            class="merchant-mobile-manual-card"
          >
  
            <label>
  결제금액 <span class="manual-required">필수</span>
</label>
  
            <input
              id="mobile-manual-amount"
              type="number"
              inputmode="numeric"
              min="100"
              placeholder="결제금액"
            >
  
  
            <label>
              상품명
            </label>
  
            <input
              id="mobile-manual-goods-name"
              type="text"
              placeholder="상품명"
            >
  
  
            <label>
  카드번호
  <span class="manual-required">필수</span>
  <span class="manual-card-check">카드번호를 재확인 해주세요.</span>
</label>
  
            <div class="mobile-manual-card-number-row">

  <input
    id="mobile-manual-card-number-1"
    type="text"
    inputmode="numeric"
    maxlength="4"
    autocomplete="off"
    placeholder="0000"
  >

  <input
    id="mobile-manual-card-number-2"
    type="text"
    inputmode="numeric"
    maxlength="4"
    autocomplete="off"
    placeholder="0000"
  >

  <input
    id="mobile-manual-card-number-3"
    type="text"
    inputmode="numeric"
    maxlength="4"
    autocomplete="off"
    placeholder="0000"
  >

  <input
    id="mobile-manual-card-number-4"
    type="text"
    inputmode="numeric"
    maxlength="4"
    autocomplete="off"
    placeholder="0000"
  >

</div>
  
  
            <label>
  유효기간 <span class="manual-required">필수</span>
</label>
  
            <input
              id="mobile-manual-expiry"
              type="text"
              inputmode="numeric"
              maxlength="5"
              autocomplete="off"
              placeholder="MM/YY"
            >
  
  
            <label>
              할부개월
            </label>
  
            <select
              id="mobile-manual-installment"
            >
  
              <option value="0">
                일시불
              </option>
  
              <option value="2">
                2개월
              </option>
  
              <option value="3">
                3개월
              </option>
  
              <option value="4">
                4개월
              </option>
  
              <option value="5">
                5개월
              </option>
  
              <option value="6">
                6개월
              </option>
  
            
  
            </select>
  
  
            <label>
              구매자명
            </label>
  
            <input
              id="mobile-manual-buyer-name"
              type="text"
              placeholder="선택 입력"
            >
  
  
            <label>
              구매자 연락처
            </label>
  
            <input
              id="mobile-manual-phone"
              type="tel"
              inputmode="numeric"
              maxlength="13"
              placeholder="선택 입력"
            >
  
  
            <button
              id="mobile-manual-submit"
              type="button"
            >
              결제 요청
            </button>
  
          </div>
  
        </main>
  
      </div>
    `
  
  
    document
  .querySelector(
    '#mobile-manual-card-back'
  )
  ?.addEventListener(
    'click',
    () => {

      const merchantType =
        sessionStorage.getItem(
          'login_merchant_type'
        ) ||
        localStorage.getItem(
          'login_merchant_type'
        ) ||
        ''

      location.href =
        merchantType === '아카데미' &&
        !(window as any).Capacitor?.isNativePlatform?.()
          ? '/merchant-app/academy/batch'
          : merchantType === '수기결제'
            ? '/merchant-app/home'
            : '/merchant-app/card'

    }
  )
  
  
  const cardNumberInputs = [
    document.querySelector<HTMLInputElement>(
      '#mobile-manual-card-number-1'
    ),
    document.querySelector<HTMLInputElement>(
      '#mobile-manual-card-number-2'
    ),
    document.querySelector<HTMLInputElement>(
      '#mobile-manual-card-number-3'
    ),
    document.querySelector<HTMLInputElement>(
      '#mobile-manual-card-number-4'
    )
  ]
  
  if (
    ocrV2RecognizedCardNumber
  ) {
  
    const recognizedNumber =
      ocrV2RecognizedCardNumber
        .replace(
          /[^0-9]/g,
          ''
        )
        .slice(
          0,
          16
        )
  
    cardNumberInputs.forEach(
      (
        input,
        index
      ) => {
  
        if (input) {
          input.value =
            recognizedNumber.slice(
              index * 4,
              index * 4 + 4
            )
        }
  
      }
    )
  
    ocrV2RecognizedCardNumber = ''
  
  }
  
  cardNumberInputs.forEach(
    (
      input,
      index
    ) => {
  
      input?.addEventListener(
        'input',
        () => {
  
          input.value =
            input.value
              .replace(
                /[^0-9]/g,
                ''
              )
              .slice(
                0,
                4
              )
  
          if (
            input.value.length === 4 &&
            index < 3
          ) {
  
            cardNumberInputs[
              index + 1
            ]?.focus()
  
          }
  
        }
      )
  
    }
  )
  
  

  
  
    const expiryInput =
      document.querySelector<HTMLInputElement>(
        '#mobile-manual-expiry'
      )
  
  
    expiryInput
      ?.addEventListener(
        'input',
        () => {
  
          const value =
            expiryInput.value
              .replace(
                /[^0-9]/g,
                ''
              )
              .slice(
                0,
                4
              )
  
  
          if (
            value.length > 2
          ) {
  
            expiryInput.value =
              value.slice(
                0,
                2
              ) +
              '/' +
              value.slice(
                2
              )
  
          } else {
  
            expiryInput.value =
              value
  
          }
  
        }
      )
  
  
    if (
      ocrTestOnly ||
      (window as any).Capacitor?.isPluginAvailable?.('NxgOcrTest')
    ) {
      const button = document.querySelector<HTMLButtonElement>(
        '#mobile-manual-submit'
      )

      if (button) {
        button.disabled = true
        button.textContent = 'OCR 테스트 - 실제 결제 차단'
      }

      return
    }

    document
      .querySelector(
        '#mobile-manual-submit'
      )
      ?.addEventListener(
        'click',
        async () => {
  
          const amount =
            Number(
              document.querySelector<HTMLInputElement>(
                '#mobile-manual-amount'
              )?.value || 0
            )
  
  
          const goodsName =
            (
              document.querySelector<HTMLInputElement>(
                '#mobile-manual-goods-name'
              )?.value ||
              '일반 카드결제'
            ).trim()
  
  
            const cardNumber =
            [
              '#mobile-manual-card-number-1',
              '#mobile-manual-card-number-2',
              '#mobile-manual-card-number-3',
              '#mobile-manual-card-number-4'
            ]
              .map(
                selector =>
                  document.querySelector<HTMLInputElement>(
                    selector
                  )?.value || ''
              )
              .join('')
              .replace(
                /[^0-9]/g,
                ''
              )
  
  
          const expiryText =
            (
              document.querySelector<HTMLInputElement>(
                '#mobile-manual-expiry'
              )?.value || ''
            )
              .replace(
                /[^0-9]/g,
                ''
              )
  
  
          const installment =
            document.querySelector<HTMLSelectElement>(
              '#mobile-manual-installment'
            )?.value ||
            '0'
  
  
          const buyerName =
            (
              document.querySelector<HTMLInputElement>(
                '#mobile-manual-buyer-name'
              )?.value ||
              '구매자'
            ).trim()
  
  
          const customerPhone =
            (
              document.querySelector<HTMLInputElement>(
                '#mobile-manual-phone'
              )?.value || ''
            )
              .replace(
                /[^0-9]/g,
                ''
              )
  
  
          if (
            !amount ||
            amount < 100
          ) {
  
            alert(
              '결제금액을 확인해주세요.'
            )
  
            return
          }
  
  
          if (
            cardNumber.length < 13 ||
            cardNumber.length > 19
          ) {
  
            alert(
              '카드번호를 확인해주세요.'
            )
  
            return
          }
  
  
          if (
            expiryText.length !== 4
          ) {
  
            alert(
              '유효기간을 MM/YY 형식으로 입력해주세요.'
            )
  
            return
          }
  
  
          const expiryMonth =
            expiryText.slice(
              0,
              2
            )
  
  
          const expiryYear =
            expiryText.slice(
              2,
              4
            )
  
  
          if (
            Number(expiryMonth) < 1 ||
            Number(expiryMonth) > 12
          ) {
  
            alert(
              '유효기간 월을 확인해주세요.'
            )
  
            return
          }
  
  
          const expiryYymm =
            expiryYear +
            expiryMonth
  
  
          if (
            !confirm(
              goodsName +
              '\n' +
              amount.toLocaleString() +
              '원을 결제할까요?'
            )
          ) {
            return
          }
  
  
          const submitButton =
            document.querySelector<HTMLButtonElement>(
              '#mobile-manual-submit'
            )
  
  
          if (submitButton) {
  
            submitButton.disabled =
              true
  
            submitButton.textContent =
              '결제 처리 중...'
  
          }
  
  
          try {
  
            const response =
              await fetch(
                nxgCancelUrl('/api/korpay-manual-pay'),
                {
                  method:
                    'POST',
  
                  headers: {
                    'Content-Type':
                      'application/json'
                  },
  
                  body:
                    JSON.stringify({
                      merchantId,
                      amount,
                      cardNumber,
                      expiryYymm,
                      installment,
                      buyerName,
                      billingIds: [],
                      goodsName,
                      customerPhone
                    })
                }
              )
  
  
            const data =
              await response.json()
  
  
            if (
              !response.ok ||
              !data.success
            ) {
  
              alert(
                '결제 실패\n\n' +
                (
                  data.message ||
                  '카드결제가 승인되지 않았습니다.'
                )
              )
  
              return
            }
  
  
            const manualOrderNo =
  String(
    data.orderId || ''
  ).trim()


if (!manualOrderNo) {

  alert(
    '결제는 승인됐지만 주문번호를 받지 못했습니다.\n' +
    '승인번호: ' +
    (
      data.approvalNumber ||
      '-'
    )
  )

  return
}


const {
  data: nextManualCallNumber,
  error: manualCallNumberError
} =
  await supabase.rpc(
    'get_next_call_number',
    {
      target_merchant_id:
        merchantId
    }
  )


if (
  manualCallNumberError ||
  !nextManualCallNumber
) {

  alert(
    '결제는 승인됐지만 주문 대기번호 생성에 실패했습니다.\n' +
    (
      manualCallNumberError?.message ||
      '번호를 받지 못했습니다.'
    )
  )

  return
}


const manualCallNumber =
  Number(
    nextManualCallNumber
  )


const rawApprovalNumber =
  String(
    data.approvalNumber || ''
  ).trim()


const approvalNumber =
  /^\d{8}$/.test(
    rawApprovalNumber
  )
    ? rawApprovalNumber
    : null


const {
  error: orderSaveError
} =
  await supabase
    .from('orders')
    .insert({
      merchant_id:
        merchantId,

        

      order_no:
        String(
          manualCallNumber
        ),

      call_number:
        manualCallNumber,

      pg_order_id:
        manualOrderNo,

      payment_key:
        data.tid || null,

      approval_number:
        approvalNumber,

      items: [
        {
          name:
            goodsName ||
            '수기결제',

          price:
            Number(amount),

          quantity:
            1
        }
      ],

      total_amount:
        Number(amount),

      order_status:
        '접수',

      payment_status:
        '결제완료'
    })


if (orderSaveError) {

  alert(
    '결제는 승인됐지만 주문 저장에 실패했습니다.\n' +
    orderSaveError.message
  )

  return
}


alert(
  '결제가 승인되었습니다.\n\n' +
  '주문번호: ' +
  manualCallNumber +
  '번\n' +
  '승인번호: ' +
  (
    data.approvalNumber ||
    '-'
  )
)
  
  
const cardInputs = [
  '#mobile-manual-card-number-1',
  '#mobile-manual-card-number-2',
  '#mobile-manual-card-number-3',
  '#mobile-manual-card-number-4'
]
  .map(
    selector =>
      document.querySelector<HTMLInputElement>(
        selector
      )
  )

const expiryField =
  document.querySelector<HTMLInputElement>(
    '#mobile-manual-expiry'
  )


cardInputs.forEach(
  input => {
    if (input) {
      input.value = ''
    }
  }
)
  
            if (expiryField) {
              expiryField.value = ''
            }
  
  
          } catch (error) {
  
            console.error(
              '모바일 수기결제 오류:',
              error
            )
  
            alert(
              '결제 요청 중 오류가 발생했습니다.'
            )
  
  
          } finally {
  
            if (submitButton) {
  
              submitButton.disabled =
                false
  
              submitButton.textContent =
                '결제 요청'
  
            }
  
          }
  
        }
      )
  }

  /* =========================================
   모바일 SMS 결제
========================================= */


// NXG_ACADEMY_SMS

function nxgAcademyMobileMenu(active: string) {
  const menus = [
    ['home', '관리홈', '/merchant-app/home'],
    ['members', '회원관리', '/merchant-app/academy/members'],
    ['billings', '청구관리', '/merchant-app/academy/billings'],
    ['batch', '수기결제', '/merchant-app/academy/batch'],
    ['sms', 'SMS결제', '/merchant-app/card/sms'],
    ['payments', '결제내역', '/merchant-app/academy/payments']
  ]

  return '<nav aria-label="아카데미 메뉴" style="' +
    'display:grid!important;' +
    'grid-template-columns:repeat(3,minmax(0,1fr))!important;' +
    'gap:6px!important;width:100%!important;' +
    'margin:0 0 16px!important;padding:0!important;' +
    'box-sizing:border-box!important;">' +
    menus.map(([key, label, url]) =>
      '<a href="' + url + '"' +
      (active === key ? ' aria-current="page"' : '') +
      ' style="display:flex!important;' +
      'align-items:center!important;' +
      'justify-content:center!important;' +
      'width:100%!important;min-width:0!important;' +
      'max-width:none!important;height:44px!important;' +
      'margin:0!important;padding:0 3px!important;' +
      'box-sizing:border-box!important;' +
      'border-radius:8px!important;' +
      'text-decoration:none!important;' +
      'font-size:13px!important;font-weight:700!important;' +
      'color:#ffffff!important;background:' +
      (active === key ? '#10365e' : '#174981') +
      '!important;">' + label + '</a>'
    ).join('') + '</nav>'
}


function renderAcademyMobileSms() {
  const merchantId = Number(
    sessionStorage.getItem('login_merchant_id') || 0
  )

  if (!merchantId) {
    location.replace('/merchant-app')
    return
  }

  const merchantName =
    sessionStorage.getItem('login_merchant_name') || '가맹점'

  app.innerHTML = [
    '<div class="merchant-mobile-home">',
    '<main class="merchant-mobile-content" style="width:100%!important;max-width:760px!important;margin:0 auto!important;padding:12px!important">',
    '<h1 style="font-size:23px;color:#174981;margin:10px 0 16px">SMS결제</h1>',
    nxgAcademyMobileMenu('sms'),

    '<div class="merchant-mobile-manual-card">',

    '<button id="academy-sms-member" class="merchant-mobile-btn-secondary" style="width:100%;margin-bottom:12px">등록회원 선택</button>',

    '<div id="academy-sms-members"></div>',

    '<div style="display:grid;gap:8px">',
    '<input id="academy-sms-name" placeholder="고객명 (선택)">',
    '<input id="academy-sms-phone" type="tel" placeholder="연락처 (선택)">',
    '<input id="academy-sms-product" placeholder="상품명">',
    '<input id="academy-sms-amount" type="number" inputmode="numeric" min="100" step="1" placeholder="결제금액">',
    '</div>',

    '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:16px">',
    '<button id="academy-sms-send" class="merchant-mobile-btn-primary" style="width:100%;background:#174981;color:white">문자발송</button>',
    '<button id="academy-sms-share" class="merchant-mobile-btn-secondary" style="width:100%;background:#FEE500;color:#191919">카카오톡 공유</button>',
    '</div>',

    '<button id="academy-sms-copy" class="merchant-mobile-btn-secondary" style="width:100%;margin-top:8px">결제링크 복사</button>',

    '<p id="academy-sms-status" style="font-size:13px;color:#174981"></p>',
    '<p style="font-size:12px;color:#64748b">결제링크는 당일 유효합니다.</p>',

    '</div></main></div>'
  ].join('')

  const input = (id: string) =>
    document.getElementById(id) as HTMLInputElement

  const name = input('academy-sms-name')
  const phone = input('academy-sms-phone')
  const product = input('academy-sms-product')
  const amount = input('academy-sms-amount')

  const memberButton = document.getElementById(
    'academy-sms-member'
  ) as HTMLButtonElement

  const send = document.getElementById(
    'academy-sms-send'
  ) as HTMLButtonElement

  const share = document.getElementById(
    'academy-sms-share'
  ) as HTMLButtonElement

  const copy = document.getElementById(
    'academy-sms-copy'
  ) as HTMLButtonElement

  const status = document.getElementById(
    'academy-sms-status'
  )!

  let busy = false
  let paymentLink = ''
  let expiresAt = ''
  let savedKey = ''


  memberButton.onclick = async () => {
    if (busy) return

    const panel = document.getElementById(
      'academy-sms-members'
    )!

    if (panel.childElementCount) {
      panel.replaceChildren()
      return
    }

    memberButton.disabled = true

    try {
      const { data, error } = await supabase
        .from('members')
        .select('member_name,phone,monthly_fee')
        .eq('merchant_id', merchantId)
        .order('member_name')

      if (error) {
        throw new Error('회원 조회 실패')
      }

      if (!data?.length) {
        alert('등록된 회원이 없습니다.')
        return
      }

      const select = document.createElement('select')
      select.style.cssText =
        'width:100%;padding:12px;margin-bottom:12px'

      select.add(new Option('회원을 선택해주세요', ''))

      data.forEach((member, index) => {
        select.add(new Option(
          String(member.member_name || '') + ' / ' +
          String(member.phone || ''),
          String(index)
        ))
      })

      select.onchange = () => {
        if (busy || select.value === '') return

        const member = data[Number(select.value)]
        if (!member) return

        name.value = String(member.member_name || '')
        phone.value = String(member.phone || '')
        product.value = '결제요청'
        amount.value = String(member.monthly_fee || '')

        panel.replaceChildren()
      }

      panel.append(select)

    } catch (error) {
      alert((error as Error).message)
    } finally {
      memberButton.disabled = false
    }
  }

  async function dispatch(
    mode: 'sms' | 'share' | 'copy'
  ) {
    if (busy) return

    const goods = product.value.trim()
    const price = Number(amount.value)

    const recipient =
      phone.value.trim().replace(/[\s()-]/g, '')

    if (
      !goods || goods.length > 100 ||
      !Number.isSafeInteger(price) || price < 100
    ) {
      alert('상품명과 결제금액을 확인해주세요.')
      return
    }

    if (
      mode === 'sms' && recipient &&
      !/^\+?\d{7,15}$/.test(recipient)
    ) {
      alert('연락처를 확인해주세요.')
      return
    }

    const key = JSON.stringify([
      name.value.trim(), recipient, goods, price
    ])



    busy = true

    const controls = [
      name, phone, product, amount,
      memberButton, send, share, copy
    ]

    controls.forEach(item => {
      item.disabled = true
    })

    try {
      if (
        !paymentLink ||
        savedKey !== key ||
        !(Date.now() < Date.parse(expiresAt))
      ) {
        status.textContent = '결제링크 생성 중...'

        const response = await fetch(
          '/api/sms-payment-create',
          {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              productName: goods,
              amount: price
            })
          }
        )

        const result = await response.json()

        if (
          !response.ok || !result.success ||
          !result.paymentLink ||
          !(Date.now() < Date.parse(result.expiresAt))
        ) {
          throw new Error(
            result.message || '결제링크 생성 실패'
          )
        }

        paymentLink = result.paymentLink
        expiresAt = result.expiresAt
        savedKey = key
      }

      const message = [
        '[NXG PICK]',
        merchantName + ' 결제요청',
        name.value.trim(),
        goods,
        '결제금액: ' + price.toLocaleString() + '원',
        '',
        paymentLink
      ].join('\n')

      status.textContent = ''

      if (mode === 'sms') {

        const ios =
          /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' &&
           navigator.maxTouchPoints > 1)

        window.location.href =
          'sms:' + recipient +
          (ios ? '&body=' : '?body=') +
          encodeURIComponent(message)

      } else if (mode === 'share') {
        if (!navigator.share) {
          alert('공유를 지원하지 않는 브라우저입니다. 링크 복사를 이용해주세요.')
          return
        }

        try {
          await navigator.share({ text: message })
        } catch (error) {
          if ((error as Error).name !== 'AbortError') {
            status.textContent =
              '결제링크 생성 완료. 카카오톡 공유 버튼을 다시 눌러주세요.'
          }
        }

      } else {
        try {
          await navigator.clipboard.writeText(paymentLink)
          alert('결제링크가 복사되었습니다.')
        } catch {
          window.prompt('결제링크를 복사해주세요.', paymentLink)
        }
      }

    } catch (error) {
      status.textContent = (error as Error).message
    } finally {
      busy = false
      controls.forEach(item => {
        item.disabled = false
      })
    }
  }

  send.onclick = () => { void dispatch('sms') }
  share.onclick = () => { void dispatch('share') }
  copy.onclick = () => { void dispatch('copy') }
}

function renderMerchantSmsCard() {
  if (
    sessionStorage.getItem('login_merchant_type') === '아카데미' &&
    !(window as any).Capacitor?.isNativePlatform?.()
  ) {
    renderAcademyMobileSms()
    return
  }


    const merchantId =
      sessionStorage.getItem(
        'login_merchant_id'
      ) ||
      localStorage.getItem(
        'login_merchant_id'
      )
  
  
    if (!merchantId) {
  
      location.replace(
        '/merchant-app'
      )
  
      return
    }
  
  
    const merchantName =
      sessionStorage.getItem(
        'login_merchant_name'
      ) ||
      localStorage.getItem(
        'login_merchant_name'
      ) ||
      '가맹점'
  
  
    app.innerHTML = `
      <div class="merchant-mobile-home">
  
        <header class="merchant-mobile-header">
  
          <div>
  
            <div class="merchant-mobile-brand">
              NXG PICK
            </div>
  
            <div class="merchant-mobile-store">
              ${nxgMerchantStoreHeading(merchantName)}
            </div>
  
          </div>
  
          <button
            id="mobile-sms-card-back"
            class="merchant-mobile-logout"
            type="button"
          >
            이전
          </button>
  
        </header>
  
  
        <main class="merchant-mobile-content">
  
          <div class="merchant-mobile-page-title">
  
            <h1>
              SMS결제
            </h1>
  
            <span>
              결제링크 문자 발송
            </span>
  
          </div>
  
  
          <div
  class="merchant-mobile-manual-card"
>

  <label>
    상품명
  </label>

  <input
    id="mobile-sms-product-name"
    type="text"
    placeholder="상품명"
  >


  <label>
    결제금액
  </label>

  <input
    id="mobile-sms-amount"
    type="number"
    inputmode="numeric"
    min="100"
    placeholder="결제금액"
  >


  <label>
    고객 휴대폰번호
  </label>

  <input
    id="mobile-sms-phone"
    type="tel"
    inputmode="numeric"
    placeholder="01012345678"
  >


  <div class="merchant-mobile-btn-row">

  <button
    id="mobile-sms-send"
    type="button"
    class="merchant-mobile-btn-primary"
  >
    결제링크 문자 발송
  </button>

  <button
    id="mobile-sms-copy"
    type="button"
    class="merchant-mobile-btn-secondary"
  >
    결제링크 복사
  </button>

</div>

</div>
  
        </main>
  
      </div>
    `
  
  
    document
  .querySelector(
    '#mobile-sms-card-back'
  )
  ?.addEventListener(
    'click',
    () => {

      const merchantType =
        sessionStorage.getItem(
          'login_merchant_type'
        ) ||
        localStorage.getItem(
          'login_merchant_type'
        ) ||
        ''

      location.href =
        (merchantType === '수기결제' || merchantType === '온라인 쇼핑몰')
          ? '/merchant-app/home'
          : '/merchant-app/card'

    }
  )

      const createSmsPaymentLink = async (): Promise<string> => {

  const productName = (
    document.querySelector<HTMLInputElement>(
      '#mobile-sms-product-name'
    )?.value || ''
  ).trim()

  const amount = Number(
    document.querySelector<HTMLInputElement>(
      '#mobile-sms-amount'
    )?.value || 0
  )

  if (!productName) {
    alert('상품명을 입력해주세요.')
    return ''
  }

  if (!Number.isSafeInteger(amount) || amount < 100) {
    alert('결제금액을 확인해주세요.')
    return ''
  }

  try {
    const url =
      (window as any).Capacitor?.isNativePlatform?.()
        ? 'https://app.nxgsoft.co.kr/api/sms-payment-create'
        : '/api/sms-payment-create'

    const response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(await nxgCancelHeaders())
      },
      body: JSON.stringify({
        productName,
        amount
      })
    })

    const data = await response.json()

    if (
      !response.ok ||
      !data?.success ||
      !data?.paymentLink
    ) {
      throw new Error(
        data?.message ||
        'SMS 결제링크 생성에 실패했습니다.'
      )
    }

    return String(data.paymentLink)

  } catch (error) {
    console.error('SMS 결제링크 생성 오류:', error)

    alert(
      error instanceof Error
        ? error.message
        : 'SMS 결제링크 생성에 실패했습니다.'
    )

    return ''
  }
}

      
      


      const smsSendButton =
        document.querySelector<HTMLButtonElement>(
          '#mobile-sms-send'
        )

      smsSendButton?.addEventListener('click', async () => {
        if (smsSendButton.disabled) return

        const phone = (
          document.querySelector<HTMLInputElement>(
            '#mobile-sms-phone'
          )?.value || ''
        ).replace(/[^0-9]/g, '')

        if (!phone) {
          alert('고객 휴대폰번호를 입력해주세요.')
          return
        }

        const amount = Number(
          document.querySelector<HTMLInputElement>(
            '#mobile-sms-amount'
          )?.value || 0
        )



        smsSendButton.disabled = true

        try {
          const paymentLink = await createSmsPaymentLink()

          if (!paymentLink) return


          const message =
            '[NXG PICK]\n' +
            merchantName +
            ' 결제요청\n' +
            '결제금액: ' +
            amount.toLocaleString() +
            '원\n\n' +
            paymentLink

          if ((window as any).Capacitor?.isNativePlatform?.()) {
            await (window as any).Capacitor.nativePromise(
              'NxgSms',
              'compose',
              { phone, message }
            )
          } else {
            window.location.href =
              'sms:' + phone +
              '?body=' + encodeURIComponent(message)
          }
        } catch (error) {
          console.error('SMS 작성 오류:', error)
          alert('문자 작성 화면을 열지 못했습니다.')
        } finally {
          smsSendButton.disabled = false
        }
      })

      document
        .querySelector(
          '#mobile-sms-copy'
        )
        ?.addEventListener(
          'click',
          async () => {
      
            const paymentLink =
              await createSmsPaymentLink()
      
      
            if (!paymentLink) {
              return
            }
      
      
            await navigator.clipboard
              .writeText(
                paymentLink
              )
      
      
            alert(
              '결제링크가 복사되었습니다.'
            )
      
          }
        )
  }

  /* =========================================
   모바일 현금영수증
========================================= */

function renderMerchantCashReceipt() {

  const merchantIdText =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    )


  if (!merchantIdText) {

    location.replace(
      '/merchant-app'
    )

    return
  }


  const merchantId =
    Number(
      merchantIdText
    )


  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) ||
    localStorage.getItem(
      'login_merchant_name'
    ) ||
    '가맹점'


  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>

          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>

        </div>


        <button
          id="mobile-cash-back"
          class="merchant-mobile-logout"
          type="button"
        >
          이전
        </button>

      </header>


      <main class="merchant-mobile-content">

        <div class="merchant-mobile-page-title">

          <h1>
            현금영수증
          </h1>

          <span>
            현금영수증 발급
          </span>

        </div>


        <div
          class="merchant-mobile-manual-card"
        >

          <label>
            구분
          </label>

          <select
            id="mobile-cash-type"
          >
            <option value="소득공제">
              소득공제
            </option>

            <option value="지출증빙">
              지출증빙
            </option>
          </select>


          <label>
            결제금액
          </label>

          <input
            id="mobile-cash-amount"
            type="number"
            inputmode="numeric"
            min="1"
            placeholder="결제금액"
          >


          <label>
            상품명
          </label>

          <input
            id="mobile-cash-order-name"
            type="text"
            placeholder="현금결제"
          >


          <label
            id="mobile-cash-number-label"
          >
            휴대폰번호
          </label>

          <input
            id="mobile-cash-number"
            type="text"
            inputmode="numeric"
            placeholder="휴대폰번호 또는 현금영수증 카드번호"
          >


   <button
  id="mobile-cash-submit"
  type="button"
  class="merchant-mobile-btn-block"
>
  현금영수증 발급
</button>

        </div>

      </main>

    </div>
  `


  document
  .querySelector(
    '#mobile-cash-back'
  )
  ?.addEventListener(
    'click',
    () => {

      const merchantType =
        sessionStorage.getItem(
          'login_merchant_type'
        ) ||
        localStorage.getItem(
          'login_merchant_type'
        ) ||
        ''

      location.href =
        merchantType === '수기결제'
          ? '/merchant-app/home'
          : '/merchant-app/card'

    }
  )


  const typeSelect =
    document.querySelector<HTMLSelectElement>(
      '#mobile-cash-type'
    )


  const numberInput =
    document.querySelector<HTMLInputElement>(
      '#mobile-cash-number'
    )


  const numberLabel =
    document.querySelector<HTMLElement>(
      '#mobile-cash-number-label'
    )


  typeSelect
    ?.addEventListener(
      'change',
      () => {

        if (
          typeSelect.value ===
          '지출증빙'
        ) {

          if (numberLabel) {
            numberLabel.textContent =
              '사업자번호'
          }

          if (numberInput) {
            numberInput.placeholder =
              '사업자번호 10자리'
          }

        } else {

          if (numberLabel) {
            numberLabel.textContent =
              '휴대폰번호'
          }

          if (numberInput) {
            numberInput.placeholder =
              '휴대폰번호 또는 현금영수증 카드번호'
          }

        }

      }
    )


  document
    .querySelector(
      '#mobile-cash-submit'
    )
    ?.addEventListener(
      'click',
      async () => {

        const type =
          (
            document.querySelector<HTMLSelectElement>(
              '#mobile-cash-type'
            )?.value || ''
          )


        const amount =
          Number(
            document.querySelector<HTMLInputElement>(
              '#mobile-cash-amount'
            )?.value || 0
          )


        const orderName =
          (
            document.querySelector<HTMLInputElement>(
              '#mobile-cash-order-name'
            )?.value ||
            '현금결제'
          ).trim()


        const customerIdentityNumber =
          (
            document.querySelector<HTMLInputElement>(
              '#mobile-cash-number'
            )?.value || ''
          )
            .replace(
              /[^0-9]/g,
              ''
            )


        if (
          !amount ||
          amount <= 0
        ) {

          alert(
            '결제금액을 입력해주세요.'
          )

          return
        }


        if (!customerIdentityNumber) {

          alert(
            type === '지출증빙'
              ? '사업자번호를 입력해주세요.'
              : '휴대폰번호를 입력해주세요.'
          )

          return
        }


        const orderId =
          'CASH-' +
          merchantId +
          '-' +
          Date.now()


        const submitButton =
          document.querySelector<HTMLButtonElement>(
            '#mobile-cash-submit'
          )


        if (submitButton) {

          submitButton.disabled =
            true

          submitButton.textContent =
            '발급 중...'

        }


        try {

          /* NXG_POPBILL_PILOT */
          if (
              Number(merchantId) === 42 &&
              !(window as any).Capacitor?.isNativePlatform?.()
          ) {
              if (!confirm('팝빌 테스트 발급 및 취소를 진행하시겠습니까?')) {
                  return
              }

              const testResponse = await fetch(
                  '/api/popbill-test',
                  {
                      method: 'POST',
                      credentials: 'include',
                      headers: {
                          'Content-Type': 'application/json'
                      },
                      body: JSON.stringify({ orderId })
                  }
              )

              const testResult = await testResponse.json()

              alert(JSON.stringify(testResult, null, 2))

              return
          }

          const response =
            await fetch(
              apiBaseUrl + '/api/toss-cash-receipt',
              {
                method:
                  'POST',

                headers: {
                  'Content-Type':
                    'application/json'
                },

                body:
                  JSON.stringify({
                    amount,
                    orderId,
                    orderName,
                    type,
                    customerIdentityNumber,
                    taxFreeAmount:
                      0
                  })
              }
            )


          const result =
            await response.json()


          if (
            !response.ok ||
            !result.success
          ) {

            alert(
              '현금영수증 발급 실패: ' +
              (
                result.message ||
                '알 수 없는 오류'
              )
            )

            return
          }

          const receiptData =
  result?.data?.entityBody ||
  result?.data?.cashReceipt ||
  result?.cashReceipt ||
  result?.data ||
  result


  const supplyAmount =
  Math.floor(
    (amount * 10) / 11
  )


const vatAmount =
  amount -
  supplyAmount


const identityDigits =
  customerIdentityNumber.replace(
    /[^0-9]/g,
    ''
  )


const maskedIdentity =
  identityDigits.length >= 7
    ? (
        identityDigits.slice(0, 3) +
        '****' +
        identityDigits.slice(-4)
      )
    : identityDigits


const issueStatus =
  String(
    receiptData?.issueStatus ||
    ''
  )


  const cashReceiptStatus =
  receiptData?.issueNumber ||
  receiptData?.approvalNumber
    ? '발급완료'
    : issueStatus === 'FAILED'
      ? '발급실패'
      : '발급요청'


const {
  error: cashReceiptSaveError
} =
  await supabase
    .from('cash_receipts')
    .insert({
      merchant_id:
        merchantId,

      merchant_name:
        merchantName,

      order_id:
        orderId,

      order_name:
        orderName,

      receipt_type:
        type,

      identity_number_masked:
        maskedIdentity,

      amount:
        amount,

      supply_amount:
        supplyAmount,

      vat_amount:
        vatAmount,

      tax_free_amount:
        0,

      approval_number:
        receiptData?.issueNumber ||
        receiptData?.approvalNumber ||
        null,

      receipt_key:
        receiptData?.receiptKey ||
        null,

      pg_company:
        '토스페이먼츠',

      status:
        cashReceiptStatus,

      issued_at:
        new Date()
          .toISOString(),

      raw_response:
        result
    })


if (cashReceiptSaveError) {

  alert(
    '현금영수증은 발급됐지만 내역 저장에 실패했습니다.\n' +
    cashReceiptSaveError.message
  )

  return
}

          alert(
            '현금영수증 발급이 완료되었습니다.'
          )


          const amountInput =
            document.querySelector<HTMLInputElement>(
              '#mobile-cash-amount'
            )

          const nameInput =
            document.querySelector<HTMLInputElement>(
              '#mobile-cash-order-name'
            )

          const identityInput =
            document.querySelector<HTMLInputElement>(
              '#mobile-cash-number'
            )


          if (amountInput) {
            amountInput.value = ''
          }

          if (nameInput) {
            nameInput.value = ''
          }

          if (identityInput) {
            identityInput.value = ''
          }


        } catch (error) {

          console.error(
            '모바일 현금영수증 오류:',
            error
          )

          alert(
            '현금영수증 발급 중 오류가 발생했습니다.'
          )


        } finally {

          if (submitButton) {

            submitButton.disabled =
              false

            submitButton.textContent =
              '현금영수증 발급'

          }

        }

      }
    )

}

/* =========================================
   모바일 현금영수증 내역
========================================= */

async function renderMerchantCashReceiptHistory() {

  const merchantIdText =
    sessionStorage.getItem(
      'login_merchant_id'
    ) ||
    localStorage.getItem(
      'login_merchant_id'
    )


  if (!merchantIdText) {

    location.replace(
      '/merchant-app'
    )

    return
  }


  const merchantId =
    Number(
      merchantIdText
    )


  const merchantName =
    sessionStorage.getItem(
      'login_merchant_name'
    ) ||
    localStorage.getItem(
      'login_merchant_name'
    ) ||
    '가맹점'


  const params =
    new URLSearchParams(
      location.search
    )


  const getKoreaDate = (
    date: Date
  ) => {

    return new Intl.DateTimeFormat(
      'en-CA',
      {
        timeZone:
          'Asia/Seoul',

        year:
          'numeric',

        month:
          '2-digit',

        day:
          '2-digit'
      }
    ).format(date)
  }


  const today =
    getKoreaDate(
      new Date()
    )


  const startDate =
    params.get('start') ||
    today


  const endDate =
    params.get('end') ||
    today


  const startIso =
    new Date(
      startDate +
      'T00:00:00+09:00'
    ).toISOString()


  const endIso =
    new Date(
      endDate +
      'T23:59:59.999+09:00'
    ).toISOString()


  const {
    data,
    error
  } =
    await supabase
      .from(
        'cash_receipts'
      )
      .select('*')
      .eq(
        'merchant_id',
        merchantId
      )
      .gte(
        'issued_at',
        startIso
      )
      .lte(
        'issued_at',
        endIso
      )
      .order(
        'issued_at',
        {
          ascending:
            false
        }
      )


  if (error) {

    alert(
      '현금영수증 내역 조회 실패: ' +
      error.message
    )

    return
  }


  const receipts =
    data || []


  const normalReceipts =
    receipts.filter(
      (receipt: any) =>
        receipt.status !==
        '취소완료'
    )


  const normalAmount =
    normalReceipts.reduce(
      (
        sum: number,
        receipt: any
      ) =>
        sum +
        Number(
          receipt.amount || 0
        ),
      0
    )


  app.innerHTML = `
    <div class="merchant-mobile-home">

      <header class="merchant-mobile-header">

        <div>

          <div class="merchant-mobile-brand">
            NXG PICK
          </div>

          <div class="merchant-mobile-store">
            ${nxgMerchantStoreHeading(merchantName)}
          </div>

        </div>


        <button
          id="mobile-cash-history-back"
          class="merchant-mobile-logout"
          type="button"
        >
          이전
        </button>

      </header>


      <main class="merchant-mobile-content">

        <div class="merchant-mobile-page-title">

          <h1>
            현금영수증 내역
          </h1>

          <span>
            승인 · 취소 · 영수증
          </span>

        </div>


        <div class="merchant-mobile-date-range">

          <div>

            <label>
              시작일
            </label>

            <input
              id="mobile-cash-history-start"
              type="date"
              value="${startDate}"
            >

          </div>


          <div>

            <label>
              종료일
            </label>

            <input
              id="mobile-cash-history-end"
              type="date"
              value="${endDate}"
            >

          </div>

        </div>


        <button
          id="mobile-cash-history-search"
          type="button"
          style="
            width:100%;
            margin:10px 0 16px;
          "
        >
          조회
        </button>


        <div
          class="merchant-mobile-order-summary"
        >

          <span>
            정상 승인 :
            <strong>
              ${normalReceipts.length}건
            </strong>
          </span>

          <span>
            승인금액 :
            <strong>
              ${normalAmount.toLocaleString()}원
            </strong>
          </span>

        </div>


        <div
          id="mobile-cash-history-list"
          class="merchant-mobile-order-list"
        >

          ${
            receipts.length === 0

              ? `
                <div
                  class="merchant-mobile-order-empty"
                >
                  현금영수증 내역이 없습니다.
                </div>
              `

              :

              receipts
                .map(
                  (
                    receipt: any
                  ) => {

                    const issuedAt =
                      receipt.issued_at
                        ? new Date(
                            receipt.issued_at
                          )
                            .toLocaleString(
                              'ko-KR',
                              {
                                timeZone:
                                  'Asia/Seoul'
                              }
                            )
                        : '-'


                    return `
                      <div
                        class="merchant-mobile-order-card"
                      >

                        <div
                          class="merchant-mobile-order-card-top"
                        >

                          <strong>
                            ${
                              receipt.order_name ||
                              '현금결제'
                            }
                          </strong>

                          <span>
                            ${Number(
                              receipt.amount || 0
                            ).toLocaleString()}원
                          </span>

                        </div>


                        <div
                          class="merchant-mobile-order-date"
                        >
                          ${issuedAt}
                        </div>


                        <div
                          style="
                            margin-top:10px;
                            line-height:1.8;
                            font-size:14px;
                          "
                        >

                          <div>
                            승인번호 :
                            <strong>
                              ${
                                receipt.approval_number ||
                                '-'
                              }
                            </strong>
                          </div>

                          <div>
                            승인구분 :
                            ${
                              receipt.receipt_type ||
                              '-'
                            }
                          </div>

                          <div>
                            증빙번호 :
                            ${
                              receipt.identity_number_masked ||
                              '-'
                            }
                          </div>

                          <div>
                            물품가액 :
                            ${Number(
                              receipt.supply_amount || 0
                            ).toLocaleString()}원
                          </div>

                          <div>
                            부가세 :
                            ${Number(
                              receipt.vat_amount || 0
                            ).toLocaleString()}원
                          </div>

                        </div>


                        <div
                          class="merchant-mobile-order-bottom"
                          style="
                            margin-top:14px;
                          "
                        >

                          <span
                            class="merchant-mobile-order-status"
                          >
                            ${
                              receipt.status ||
                              '-'
                            }
                          </span>

                        </div>


                        <div
                          style="
                            display:flex;
                            flex-wrap:wrap;
                            gap:8px;
                            margin-top:10px;
                          "
                        >

                          <button
                            type="button"
                            class="mobile-cash-approval-receipt"
                            data-id="${receipt.id}"
                          >
                            승인영수증
                          </button>


                          ${
                            receipt.status ===
                            '취소완료'

                              ? `
                                <button
                                  type="button"
                                  class="mobile-cash-cancel-receipt"
                                  data-id="${receipt.id}"
                                >
                                  취소영수증
                                </button>
                              `

                              : ''
                          }


                          ${
                            receipt.status !==
                              '취소완료' &&
                            receipt.receipt_key

                              ? `
                                <button
                                  type="button"
                                  class="mobile-cash-cancel"
                                  data-id="${receipt.id}"
                                >
                                  취소처리
                                </button>
                              `

                              : ''
                          }

                        </div>

                      </div>
                    `
                  }
                )
                .join('')
          }

        </div>

      </main>

    </div>
  `


  document
  .querySelector(
    '#mobile-cash-history-back'
  )
  ?.addEventListener(
    'click',
    () => {

      const merchantType =
        sessionStorage.getItem(
          'login_merchant_type'
        ) ||
        localStorage.getItem(
          'login_merchant_type'
        ) ||
        ''

      location.href =
        merchantType === '수기결제'
          ? '/merchant-app/home'
          : '/merchant-app/card'

    }
  )


  document
    .querySelector(
      '#mobile-cash-history-search'
    )
    ?.addEventListener(
      'click',
      () => {

        const start =
          document
            .querySelector<HTMLInputElement>(
              '#mobile-cash-history-start'
            )
            ?.value || today


        const end =
          document
            .querySelector<HTMLInputElement>(
              '#mobile-cash-history-end'
            )
            ?.value || today


        location.href =
          '/merchant-app/card/cash-history' +
          '?start=' +
          encodeURIComponent(
            start
          ) +
          '&end=' +
          encodeURIComponent(
            end
          )

      }
    )


  const openReceipt =
    (
      receipt: any,
      cancelMode:
        boolean
    ) => {

      document
        .querySelector(
          '#merchant-mobile-receipt-modal'
        )
        ?.remove()


      const transactionDate =
        cancelMode
          ? receipt.canceled_at
          : receipt.issued_at


      const transactionDateText =
        transactionDate
          ? new Date(
              transactionDate
            )
              .toLocaleString(
                'ko-KR',
                {
                  timeZone:
                    'Asia/Seoul'
                }
              )
          : '-'


      const cancelData =
        receipt
          .cancel_response
          ?.data
          ?.entityBody ||

        receipt
          .cancel_response
          ?.data
          ?.cashReceipt ||

        receipt
          .cancel_response
          ?.data ||

        {}


      const cancelNumber =
        cancelData
          ?.issueNumber ||

        cancelData
          ?.approvalNumber ||

        receipt
          .cancel_receipt_key ||

        '-'


      document.body
        .insertAdjacentHTML(
          'beforeend',
          `
            <div
              id="merchant-mobile-receipt-modal"
              class="merchant-mobile-receipt-modal"
            >

              <div
                class="merchant-mobile-receipt-box"
              >

                <div
                  class="merchant-mobile-receipt-header"
                >

                  <strong>
                    NXG PICK
                  </strong>

                  <h2>
                    현금영수증
                    ${
                      cancelMode
                        ? '(취소)'
                        : '(승인)'
                    }
                  </h2>

                </div>


                <section
                  class="merchant-mobile-receipt-section"
                >

                  <h3>
                    ${
                      cancelMode
                        ? '취소정보'
                        : '승인정보'
                    }
                  </h3>


                  <div
                    class="merchant-mobile-receipt-row"
                  >
                    <span>
                      가맹점
                    </span>

                    <strong>
                      ${merchantName}
                    </strong>
                  </div>


                  <div
                    class="merchant-mobile-receipt-row"
                  >
                    <span>
                      거래일시
                    </span>

                    <strong>
                      ${transactionDateText}
                    </strong>
                  </div>


                  <div
                    class="merchant-mobile-receipt-row"
                  >
                    <span>
                      ${
                        cancelMode
                          ? '취소처리번호'
                          : '승인번호'
                      }
                    </span>

                    <strong>
                      ${
                        cancelMode
                          ? cancelNumber
                          : (
                              receipt.approval_number ||
                              '-'
                            )
                      }
                    </strong>
                  </div>


                  ${
                    cancelMode
                      ? `
                        <div
                          class="merchant-mobile-receipt-row"
                        >

                          <span>
                            원승인번호
                          </span>

                          <strong>
                            ${
                              receipt.approval_number ||
                              '-'
                            }
                          </strong>

                        </div>
                      `
                      : ''
                  }


                  <div
                    class="merchant-mobile-receipt-row"
                  >

                    <span>
                      승인구분
                    </span>

                    <strong>
                      ${
                        receipt.receipt_type ||
                        '-'
                      }
                    </strong>

                  </div>


                  <div
                    class="merchant-mobile-receipt-row"
                  >

                    <span>
                      증빙번호
                    </span>

                    <strong>
                      ${
                        receipt.identity_number_masked ||
                        '-'
                      }
                    </strong>

                  </div>


                  <div
                    class="merchant-mobile-receipt-row"
                  >

                    <span>
                      품목명
                    </span>

                    <strong>
                      ${
                        receipt.order_name ||
                        '-'
                      }
                    </strong>

                  </div>


                  <div
                    class="merchant-mobile-receipt-row"
                  >

                    <span>
                      물품가액
                    </span>

                    <strong>
                      ${Number(
                        receipt.supply_amount || 0
                      ).toLocaleString()}원
                    </strong>

                  </div>


                  <div
                    class="merchant-mobile-receipt-row"
                  >

                    <span>
                      부가세
                    </span>

                    <strong>
                      ${Number(
                        receipt.vat_amount || 0
                      ).toLocaleString()}원
                    </strong>

                  </div>


                  <div
                    class="merchant-mobile-receipt-row"
                  >

                    <span>
                      ${
                        cancelMode
                          ? '취소금액'
                          : '승인금액'
                      }
                    </span>

                    <strong>
                      ${Number(
                        cancelMode
                          ? (
                              receipt.cancel_amount ||
                              receipt.amount ||
                              0
                            )
                          : (
                              receipt.amount ||
                              0
                            )
                      ).toLocaleString()}원
                    </strong>

                  </div>

                </section>


                <div
                  class="merchant-mobile-receipt-actions"
                >

                  <button
                    id="mobile-cash-receipt-print"
                    type="button"
                  >
                    인쇄
                  </button>

                  <button
                    id="mobile-cash-receipt-close"
                    type="button"
                  >
                    닫기
                  </button>

                </div>

              </div>

            </div>
          `
        )


      document
        .querySelector(
          '#mobile-cash-receipt-close'
        )
        ?.addEventListener(
          'click',
          () => {

            document
              .querySelector(
                '#merchant-mobile-receipt-modal'
              )
              ?.remove()

          }
        )


      document
        .querySelector(
          '#mobile-cash-receipt-print'
        )
        ?.addEventListener(
          'click',
          () => {

            window.print()

          }
        )

    }


  document
    .querySelectorAll<HTMLButtonElement>(
      '.mobile-cash-approval-receipt'
    )
    .forEach(
      (
        button
      ) => {

        button
          .addEventListener(
            'click',
            () => {

              const id =
                Number(
                  button.dataset.id ||
                  0
                )


              const receipt =
                receipts.find(
                  (
                    item: any
                  ) =>
                    Number(
                      item.id
                    ) === id
                )


              if (receipt) {

                openReceipt(
                  receipt,
                  false
                )

              }

            }
          )

      }
    )


  document
    .querySelectorAll<HTMLButtonElement>(
      '.mobile-cash-cancel-receipt'
    )
    .forEach(
      (
        button
      ) => {

        button
          .addEventListener(
            'click',
            () => {

              const id =
                Number(
                  button.dataset.id ||
                  0
                )


              const receipt =
                receipts.find(
                  (
                    item: any
                  ) =>
                    Number(
                      item.id
                    ) === id
                )


              if (receipt) {

                openReceipt(
                  receipt,
                  true
                )

              }

            }
          )

      }
    )


  document
    .querySelectorAll<HTMLButtonElement>(
      '.mobile-cash-cancel'
    )
    .forEach(
      (
        button
      ) => {

        button
          .addEventListener(
            'click',
            async () => {

              const id =
                Number(
                  button.dataset.id ||
                  0
                )


              const receipt =
                receipts.find(
                  (
                    item: any
                  ) =>
                    Number(
                      item.id
                    ) === id
                )


              if (
                !receipt ||
                !receipt.receipt_key
              ) {

                alert(
                  '취소할 현금영수증 정보가 없습니다.'
                )

                return
              }


              const amount =
                Number(
                  receipt.amount ||
                  0
                )


              if (
                !confirm(
                  `현금영수증 ${amount.toLocaleString()}원을 취소하시겠습니까?`
                )
              ) {

                return
              }


              button.disabled =
                true

              button.textContent =
                '취소 중...'


              try {

                const response =
                  await fetch(
                    apiBaseUrl + '/api/toss-cash-receipt-cancel',
                    {
                      method:
                        'POST',

                      headers: {
                        'Content-Type':
                          'application/json'
                      },

                      body:
                        JSON.stringify({
                          receiptKey:
                            receipt.receipt_key
                        })
                    }
                  )


                const result =
                  await response.json()


                if (
                  !response.ok ||
                  !result.success
                ) {

                  alert(
                    '현금영수증 취소 실패: ' +
                    (
                      result.message ||
                      '알 수 없는 오류'
                    )
                  )

                  return
                }


                const cancelData =
                  result
                    ?.data
                    ?.entityBody ||

                  result
                    ?.data
                    ?.cashReceipt ||

                  result
                    ?.data ||

                  result


                const {
                  error:
                    updateError
                } =
                  await supabase
                    .from(
                      'cash_receipts'
                    )
                    .update({
                      status:
                        '취소완료',

                      canceled_at:
                        new Date()
                          .toISOString(),

                      cancel_amount:
                        amount,

                      cancel_receipt_key:
                        cancelData
                          ?.receiptKey ||
                        null,

                      cancel_response:
                        result
                    })
                    .eq(
                      'id',
                      id
                    )
                    .eq(
                      'merchant_id',
                      merchantId
                    )


                if (updateError) {

                  alert(
                    '현금영수증은 취소됐지만 내역 저장에 실패했습니다.\n' +
                    updateError.message
                  )

                  return
                }


                alert(
                  '현금영수증 취소가 완료되었습니다.'
                )


                location.reload()


              } catch (error) {

                console.error(
                  '모바일 현금영수증 취소 오류:',
                  error
                )


                alert(
                  '현금영수증 취소 중 오류가 발생했습니다.'
                )


              } finally {

                button.disabled =
                  false

                button.textContent =
                  '취소처리'

              }

            }
          )

      }
    )

}

  /* =========================================
   모바일 메뉴 카드결제
========================================= */

async function renderMerchantMenuCard() {

    const merchantIdText =
      sessionStorage.getItem(
        'login_merchant_id'
      ) ||
      localStorage.getItem(
        'login_merchant_id'
      )
  
  
    if (!merchantIdText) {
  
      location.replace(
        '/merchant-app'
      )
  
      return
    }
  
  
    const merchantId =
      Number(
        merchantIdText
      )
  
  
    const merchantName =
      sessionStorage.getItem(
        'login_merchant_name'
      ) ||
      localStorage.getItem(
        'login_merchant_name'
      ) ||
      '가맹점'
  
  
    app.innerHTML = `
      <div class="merchant-mobile-home">
  
        <header class="merchant-mobile-header">
  
          <div>
  
            <div class="merchant-mobile-brand">
              NXG PICK
            </div>
  
            <div class="merchant-mobile-store">
              ${nxgMerchantStoreHeading(merchantName)}
            </div>
  
          </div>
  
          <button
            id="mobile-menu-card-back"
            class="merchant-mobile-logout"
            type="button"
          >
            이전
          </button>
  
        </header>
  
  
        <main class="merchant-mobile-content">
  
          <div class="merchant-mobile-page-title">
  
            <h1>
              메뉴결제
            </h1>
  
            <span>
              상품 선택 후 카드결제
            </span>
  
          </div>
  
  
          <div
            id="mobile-menu-product-list"
            class="merchant-mobile-menu-product-list"
          >
            상품을 불러오는 중입니다.
          </div>
  
  
          <div
            class="merchant-mobile-menu-total"
          >
            <span>
              결제금액
            </span>
  
            <strong
              id="mobile-menu-total-amount"
            >
              0원
            </strong>
          </div>
  
  
          <div
            class="merchant-mobile-manual-card"
          >
  
           <button
  id="mobile-menu-payment-submit"
  type="button"
  class="merchant-mobile-menu-pay-button"
>
  카드 결제
</button>
  
          </div>
  
        </main>
  
      </div>
    `
  
  
    document
      .querySelector(
        '#mobile-menu-card-back'
      )
      ?.addEventListener(
        'click',
        () => {
  
          location.href =
            '/merchant-app/card'
  
        }
      )
  
  
    const {
      data,
      error
    } =
      await supabase
        .from('products')
        .select('*')
        .eq(
          'merchant_id',
          merchantId
        )
        .eq(
          'status',
          '판매중'
        )
        .order(
          'sort_order',
          {
            ascending: true
          }
        )
        .order(
          'id',
          {
            ascending: true
          }
        )
  
  
    const productList =
      document.querySelector<HTMLDivElement>(
        '#mobile-menu-product-list'
      )
  
  
    if (!productList) {
      return
    }
  
  
    if (error) {
  
      productList.innerHTML =
        '상품 조회 실패: ' +
        error.message
  
      return
    }
  
  
    const products =
      data || []
  
  
    if (
      products.length === 0
    ) {
  
      productList.innerHTML = `
        <div class="merchant-mobile-order-empty">
          판매중인 상품이 없습니다.
        </div>
      `
  
      return
    }
  
  
    const cart =
      new Map<number, number>()
  
  
    const updateTotal = () => {
  
      let total = 0
  
  
      products.forEach(
        (product: any) => {
  
          const quantity =
            cart.get(
              Number(product.id)
            ) || 0
  
  
          total +=
            Number(
              product.price || 0
            ) *
            quantity
  
        }
      )
  
  
      const totalElement =
        document.querySelector<HTMLElement>(
          '#mobile-menu-total-amount'
        )
  
  
      if (totalElement) {
  
        totalElement.textContent =
          total.toLocaleString() +
          '원'
  
      }
  
  
      return total
    }
  
  
    productList.innerHTML =
      products
        .map(
          (product: any) => `
            <div
              class="merchant-mobile-menu-product"
            >
  
              <div
                class="merchant-mobile-menu-product-image"
              >
  
                ${
                  product.image_url
                    ? `
                      <img
                        src="${product.image_url}"
                        alt=""
                      >
                    `
                    : `
                      <span>
                        이미지 없음
                      </span>
                    `
                }
  
              </div>
  
  
              <div
                class="merchant-mobile-menu-product-info"
              >
  
                <strong>
                  ${product.product_name || '-'}
                </strong>
  
                <span>
                  ${Number(
                    product.price || 0
                  ).toLocaleString()}원
                </span>
  
  
                <div
                  class="merchant-mobile-menu-quantity"
                >
  
                  <button
                    type="button"
                    data-menu-minus="${product.id}"
                  >
                    −
                  </button>
  
                  <strong
                    id="mobile-menu-quantity-${product.id}"
                  >
                    0
                  </strong>
  
                  <button
                    type="button"
                    data-menu-plus="${product.id}"
                  >
                    +
                  </button>
  
                </div>
  
              </div>
  
            </div>
          `
        )
        .join('')
  
  
    document
      .querySelectorAll<HTMLButtonElement>(
        '[data-menu-plus]'
      )
      .forEach(
        (button) => {
  
          button.addEventListener(
            'click',
            () => {
  
              const productId =
                Number(
                  button.dataset.menuPlus || 0
                )
  
  
              const quantity =
                (
                  cart.get(
                    productId
                  ) || 0
                ) + 1
  
  
              cart.set(
                productId,
                quantity
              )
  
  
              const quantityElement =
                document.querySelector(
                  '#mobile-menu-quantity-' +
                  productId
                )
  
  
              if (quantityElement) {
  
                quantityElement.textContent =
                  String(
                    quantity
                  )
  
              }
  
  
              updateTotal()
  
            }
          )
  
        }
      )
  
  
    document
      .querySelectorAll<HTMLButtonElement>(
        '[data-menu-minus]'
      )
      .forEach(
        (button) => {
  
          button.addEventListener(
            'click',
            () => {
  
              const productId =
                Number(
                  button.dataset.menuMinus || 0
                )
  
  
              const currentQuantity =
                cart.get(
                  productId
                ) || 0
  
  
              const quantity =
                Math.max(
                  0,
                  currentQuantity - 1
                )
  
  
              cart.set(
                productId,
                quantity
              )
  
  
              const quantityElement =
                document.querySelector(
                  '#mobile-menu-quantity-' +
                  productId
                )
  
  
              if (quantityElement) {
  
                quantityElement.textContent =
                  String(
                    quantity
                  )
  
              }
  
  
              updateTotal()
  
            }
          )
  
        }
      )
  
  
    
  
  
      document
      .querySelector(
        '#mobile-menu-payment-submit'
      )
      ?.addEventListener(
        'click',
        async () => {
    
          const selectedItems =
            products
              .map(
                (product: any) => {
    
                  const quantity =
                    cart.get(
                      Number(
                        product.id
                      )
                    ) || 0
    
                  return {
                    id:
                      product.id,
    
                    name:
                      product.product_name,
    
                    product_name:
                      product.product_name,
    
                    price:
                      Number(
                        product.price || 0
                      ),
    
                    quantity:
                      quantity
                  }
    
                }
              )
              .filter(
                (item: any) =>
                  item.quantity > 0
              )
    
    
          const totalPrice =
            selectedItems.reduce(
              (
                sum: number,
                item: any
              ) =>
                sum +
                (
                  Number(item.price) *
                  Number(item.quantity)
                ),
              0
            )
    
    
          if (
            selectedItems.length === 0 ||
            totalPrice <= 0
          ) {
    
            alert(
              '결제할 상품을 선택해주세요.'
            )
    
            return
          }
    
    
          const {
            data: paymentMerchant,
            error: paymentMerchantError
          } =
            await supabase
              .from('merchants')
              .select(`
                merchant_name,
                online_pg_company_1,
                toss_client_key,
                korpay_pg_mid,
                korpay_pg_mkey
              `)
              .eq(
                'id',
                merchantId
              )
              .single()


          if (
            paymentMerchantError ||
            !paymentMerchant
          ) {

            alert(
              '가맹점 결제정보를 불러오지 못했습니다.'
            )

            return
          }


          const selectedOnlinePg =
            String(
              paymentMerchant
                .online_pg_company_1 ||
              ''
            ).trim()


          if (
            selectedOnlinePg !==
              '토스페이먼츠' &&
            selectedOnlinePg !==
              '코페이'
          ) {

            alert(
              '온라인결제 1 PG사를 확인해주세요.'
            )

            return
          }


          const {
            data: nextCallNumber,
            error: callNumberError
          } =
            await supabase.rpc(
              'get_next_call_number',
              {
                target_merchant_id:
                  merchantId
              }
            )


          if (
            callNumberError ||
            !nextCallNumber
          ) {

            alert(
              '주문번호 생성에 실패했습니다.'
            )

            return
          }


          const callNumber =
            Number(
              nextCallNumber
            )


          const orderNo =
            (
              selectedOnlinePg ===
                '코페이'
                ? 'KORPAY-'
                : 'TOSS-'
            ) +
            callNumber +
            '-' +
            Date.now()


          sessionStorage.setItem(
            'kiosk_call_number',
            String(
              callNumber
            )
          )

          sessionStorage.setItem(
            'kiosk_order_no',
            orderNo
          )

          sessionStorage.setItem(
            'kiosk_merchant_id',
            String(
              merchantId
            )
          )

          sessionStorage.setItem(
            'kiosk_items',
            JSON.stringify(
              selectedItems
            )
          )

          sessionStorage.setItem(
            'kiosk_total_amount',
            String(
              totalPrice
            )
          )

          const tableToken =
  new URLSearchParams(
    window.location.search
  ).get(
    'table_token'
  ) || ''


if (tableToken) {

  const {
    data: tableData,
    error: tableError
  } =
    await supabase
      .from(
        'merchant_tables'
      )
      .select(
        'id, merchant_id, table_number, public_token, status'
      )
      .eq(
        'public_token',
        tableToken
      )
      .eq(
        'merchant_id',
        merchantId
      )
      .eq(
        'status',
        '사용'
      )
      .maybeSingle()


  if (
    tableError ||
    !tableData
  ) {

    alert(
      '테이블 정보를 확인할 수 없습니다.'
    )

    return
  }


  sessionStorage.setItem(
    'kiosk_table_id',
    String(
      tableData.id
    )
  )

  sessionStorage.setItem(
    'kiosk_table_number',
    String(
      tableData.table_number
    )
  )

  sessionStorage.setItem(
    'kiosk_table_token',
    String(
      tableData.public_token
    )
  )

} else {

  sessionStorage.removeItem(
    'kiosk_table_id'
  )

  sessionStorage.removeItem(
    'kiosk_table_number'
  )

  sessionStorage.removeItem(
    'kiosk_table_token'
  )

}

          sessionStorage.setItem(
            'merchantId',
            String(
              merchantId
            )
          )

          sessionStorage.setItem(
            'merchantName',
            paymentMerchant
              .merchant_name ||
              merchantName
          )

          sessionStorage.setItem(
            'message',
            '모바일 메뉴결제'
          )

          sessionStorage.setItem(
            'selected_pg_company',
            selectedOnlinePg
          )


          if (
            selectedOnlinePg ===
            '코페이'
          ) {

            if (
              !paymentMerchant
                .korpay_pg_mid ||
              !paymentMerchant
                .korpay_pg_mkey
            ) {

              alert(
                '코페이 PG MID 또는 MKEY가 등록되지 않았습니다.'
              )

              return
            }


            const ediDate =
              getKorpayEdiDate()


            const hashKey =
              await createKorpayHash(
                String(
                  paymentMerchant
                    .korpay_pg_mid
                ),
                ediDate,
                totalPrice,
                String(
                  paymentMerchant
                    .korpay_pg_mkey
                )
              )


            const paymentData = {

              merchantId:
                paymentMerchant
                  .korpay_pg_mid,

              productName:
                selectedItems.length === 1
                  ? selectedItems[0].name
                  : (
                      selectedItems[0].name +
                      ' 외 ' +
                      (
                        selectedItems.length -
                        1
                      ) +
                      '건'
                    ),

              orderNumber:
                orderNo.replace(
                  /[^a-zA-Z0-9]/g,
                  ''
                ),

              amount:
                totalPrice,

              payMethod:
                'card',

              returnUrl:
                apiBaseUrl +
                '/api/korpay-return',

              ediDate:
                ediDate,

              hashKey:
                hashKey,

              customerName:
                paymentMerchant
                  .merchant_name ||
                merchantName,

              reserved:
                String(
                  merchantId
                ),

              language:
                'ko'
            }


            const korpay =
              (window as any)
                .KorpaySdk


            if (!korpay) {

              alert(
                'Korpay SDK를 찾을 수 없습니다.'
              )

              return
            }


            korpay.paymentTimeout =
              30000


            korpay.payment(
              'https://staging-payments.korpay.com/v1',
              paymentData,
              {

                onStart: () => {

                  const payButton =
                    document.querySelector<HTMLButtonElement>(
                      '#mobile-menu-payment-submit'
                    )

                  if (payButton) {

                    payButton.disabled =
                      true

                    payButton.innerText =
                      '결제창 호출 중...'
                  }
                },


                onError: (
                  error: any
                ) => {

                  alert(
                    String(
                      error
                    )
                  )

                  const payButton =
                    document.querySelector<HTMLButtonElement>(
                      '#mobile-menu-payment-submit'
                    )

                  if (payButton) {

                    payButton.disabled =
                      false

                    payButton.innerText =
                      '카드 결제'
                  }
                },


                onClose: () => {

                  const payButton =
                    document.querySelector<HTMLButtonElement>(
                      '#mobile-menu-payment-submit'
                    )

                  if (payButton) {

                    payButton.disabled =
                      false

                    payButton.innerText =
                      '카드 결제'
                  }
                }

              }
            )

            return
          }


          if (
            selectedOnlinePg ===
            '토스페이먼츠'
          ) {

            const tossClientKey =
              String(
                paymentMerchant
                  .toss_client_key ||
                clientKey
              ).trim()


            if (!tossClientKey) {

              alert(
                '토스 Client Key가 등록되지 않았습니다.'
              )

              return
            }


            const tossPayments =
              await loadTossPayments(
                tossClientKey
              )


            await tossPayments
              .requestPayment(
                '카드',
                {

                  amount:
                    totalPrice,

                  orderId:
                    orderNo.replace(
                      /[^a-zA-Z0-9]/g,
                      ''
                    ),

                  orderName:
                    selectedItems.length === 1
                      ? selectedItems[0].name
                      : (
                          selectedItems[0].name +
                          ' 외 ' +
                          (
                            selectedItems.length -
                            1
                          ) +
                          '건'
                        ),

                  customerName:
                    paymentMerchant
                      .merchant_name ||
                    merchantName,

                  successUrl:
                    window.location.origin +
                    '/merchant-app/success?source=kiosk' +
                    '&pg=토스페이먼츠' +
                    '&merchantId=' +
                    merchantId +
                    '&merchantName=' +
                    encodeURIComponent(
                      paymentMerchant
                        .merchant_name ||
                      merchantName
                    ),

                  failUrl:
                    window.location.origin +
                    '/fail'
                }
              )

            return
          }

        }
      )
        
    }
      
    /* =========================================
   모바일 메뉴결제 성공
========================================= */

async function renderMerchantPaymentSuccess() {

    const params =
      new URLSearchParams(
        window.location.search
      )
  
  
    const orderId =
      params.get('orderId') || ''
  
    const paymentKey =
      params.get('paymentKey') || ''
  
    const amountText =
      params.get('amount') || ''
  
    const merchantIdText =
      params.get('merchantId') ||
      sessionStorage.getItem(
        'kiosk_merchant_id'
      ) ||
      sessionStorage.getItem(
        'login_merchant_id'
      ) ||
      ''
  
  
    const merchantName =
      params.get('merchantName') ||
      sessionStorage.getItem(
        'merchantName'
      ) ||
      sessionStorage.getItem(
        'login_merchant_name'
      ) ||
      '가맹점'
  
  
    if (
      !orderId ||
      !paymentKey ||
      !amountText ||
      !merchantIdText
    ) {
  
      app.innerHTML = `
        <div class="merchant-mobile-home">
  
          <main class="merchant-mobile-content">
  
            <div class="merchant-mobile-manual-card">
  
              <h2>
                결제정보를 확인할 수 없습니다.
              </h2>
  
              <button
                id="mobile-success-orders"
                type="button"
                class="merchant-mobile-menu-pay-button"
              >
                주문관리로 이동
              </button>
  
            </div>
  
          </main>
  
        </div>
      `
  
  
      document
        .querySelector(
          '#mobile-success-orders'
        )
        ?.addEventListener(
          'click',
          () => {
  
            location.href =
              '/merchant-app/orders'
  
          }
        )
  
      return
    }
  
  
    const merchantId =
      Number(
        merchantIdText
      )
  
  
    const paymentAmount =
      Number(
        amountText
      )
  
  
    app.innerHTML = `
      <div class="merchant-mobile-home">
  
        <main class="merchant-mobile-content">
  
          <div class="merchant-mobile-manual-card">
  
            <h2>
              결제 처리 중입니다.
            </h2>
  
            <p>
              잠시만 기다려주세요.
            </p>
  
          </div>
  
        </main>
  
      </div>
    `
  
  
    try {
  
      const {
        data: merchantData,
        error: merchantError
      } =
        await supabase
          .from('merchants')
          .select(`
            merchant_name,
            fee_rate
          `)
          .eq(
            'id',
            merchantId
          )
          .maybeSingle()
  
  
      if (
        merchantError ||
        !merchantData
      ) {
  
        throw new Error(
          '가맹점 정보를 불러오지 못했습니다.'
        )
  
      }
  
  
      const feeRate =
        Number(
          merchantData.fee_rate || 0
        )
  
  
      const feeAmount =
        Math.floor(
          paymentAmount *
          feeRate /
          100
        )
  
  
      const settlementAmount =
        paymentAmount -
        feeAmount
  
  
      const {
        data: existingPayment
      } =
        await supabase
          .from('payments')
          .select('id')
          .eq(
            'order_id',
            orderId
          )
          .maybeSingle()
  
  
      let confirmResult: any =
        null
  
  
      if (!existingPayment) {
  
        const confirmResponse =
          await fetch(
            apiBaseUrl + '/api/toss-confirm',
            {
              method:
                'POST',
  
              headers: {
                'Content-Type':
                  'application/json'
              },
  
              body:
                JSON.stringify({
                  paymentKey,
                  orderId,
                  amount:
                    amountText
                })
            }
          )
  
  
        if (!confirmResponse.ok) {
  
          const confirmError =
            await confirmResponse.json()
  
          throw new Error(
            confirmError.message ||
            '토스 결제 승인에 실패했습니다.'
          )
  
        }
  
  
        confirmResult =
          await confirmResponse.json()
  
  
        const tossCardCompanyMap:
          Record<string, string> = {
  
            '3K': '기업비씨',
            '46': '광주',
            '71': '롯데',
            '30': '산업',
            '31': 'BC',
            '51': '삼성',
            '38': '새마을',
            '41': '신한',
            '62': '신협',
            '36': '씨티',
            '33': '우리',
            'W1': '우리',
            '37': '우체국',
            '39': '저축',
            '35': '전북',
            '42': '제주',
            '15': '카카오뱅크',
            '3A': '케이뱅크',
            '24': '토스뱅크',
            '21': '하나',
            '61': '현대',
            '11': '국민',
            '91': '농협',
            '34': '수협'
          }
  
  
        const tossCardCompanyCode =
          confirmResult.card?.acquirerCode ||
          confirmResult.card?.issuerCode ||
          ''
  
  
        const tossCardCompany =
          tossCardCompanyMap[
            tossCardCompanyCode
          ] ||
          tossCardCompanyCode
  
  
        const {
          count
        } =
          await supabase
            .from('payments')
            .select(
              '*',
              {
                count:
                  'exact',
  
                head:
                  true
              }
            )
  
  
        const nextOrderNumber =
          (count || 0) + 1
  
  
        const {
          error: paymentSaveError
        } =
          await supabase
            .from('payments')
            .insert({
              order_number:
                nextOrderNumber,
  
              order_id:
                orderId,
  
              payment_key:
                paymentKey,
  
              amount:
                paymentAmount,
  
              fee_rate:
                feeRate,
  
              fee_amount:
                feeAmount,
  
              settlement_amount:
                settlementAmount,
  
              status:
                'paid',
  
              message:
                sessionStorage.getItem(
                  'message'
                ) ||
                '모바일 메뉴결제',
  
              merchant_id:
                merchantId,
  
              merchant_name:
                merchantData
                  .merchant_name ||
                merchantName,
  
              pg_company:
                '토스페이먼츠',
  
              payment_method:
                confirmResult.method ||
                '카드',
  
              approval_number:
                confirmResult.card?.approveNo ||
                '',
  
              card_company:
                tossCardCompany,
  
              card_number:
                confirmResult.card?.number ||
                '',
  
              installment_months:
                confirmResult.card
                  ?.installmentPlanMonths
                  ? String(
                      confirmResult.card
                        .installmentPlanMonths
                    )
                  : '일시불',
  
              approved_at:
                confirmResult.approvedAt ||
                new Date()
                  .toISOString()
            })
  
  
        if (paymentSaveError) {
  
          throw new Error(
            '결제내역 저장 실패: ' +
            paymentSaveError.message
          )
  
        }
  
      }
  
  
      const kioskOrderNo =
        sessionStorage.getItem(
          'kiosk_order_no'
        ) || ''
  
  
      const kioskItemsText =
        sessionStorage.getItem(
          'kiosk_items'
        )
  
  
      const kioskTotalAmount =
        sessionStorage.getItem(
          'kiosk_total_amount'
        )
  
  
      const callNumber =
        sessionStorage.getItem(
          'kiosk_call_number'
        )
  
        const tableId =
  sessionStorage.getItem(
    'kiosk_table_id'
  )

const tableNumber =
  sessionStorage.getItem(
    'kiosk_table_number'
  )

const tableToken =
  sessionStorage.getItem(
    'kiosk_table_token'
  )
  
      const pgOrderId =
        kioskOrderNo
          ? kioskOrderNo.replace(
              /[^a-zA-Z0-9]/g,
              ''
            )
          : orderId
  
  
      const {
        data: existingOrder
      } =
        await supabase
          .from('orders')
          .select('id')
          .eq(
            'merchant_id',
            merchantId
          )
          .eq(
            'pg_order_id',
            pgOrderId
          )
          .maybeSingle()
  
  
      if (
        !existingOrder &&
        kioskItemsText &&
        kioskTotalAmount
      ) {
  
        const items =
          JSON.parse(
            kioskItemsText
          )
  
  
        const {
          error: orderSaveError
        } =
          await supabase
            .from('orders')
            .insert({
              merchant_id:
                merchantId,
            
              table_id:
                tableId
                  ? Number(tableId)
                  : null,
            
              table_number:
                tableNumber || null,
            
              table_token:
                tableToken || null,
            
              order_no:
                callNumber ||
                '-',
  
              call_number:
                callNumber
                  ? Number(
                      callNumber
                    )
                  : null,
  
              pg_order_id:
                pgOrderId,
  
              payment_key:
                paymentKey,
  
              items:
                items,
  
              total_amount:
                Number(
                  kioskTotalAmount
                ),
  
              order_status:
                '접수',
  
              payment_status:
                '결제완료'
            })
  
  
        if (orderSaveError) {
  
          throw new Error(
            '주문 저장 실패: ' +
            orderSaveError.message
          )
  
        }
  
      }
  
  
      sessionStorage.removeItem(
        'kiosk_order_no'
      )
  
      sessionStorage.removeItem(
        'kiosk_merchant_id'
      )
  
      sessionStorage.removeItem(
        'kiosk_items'
      )
  
      sessionStorage.removeItem(
        'kiosk_total_amount'
      )
  
      sessionStorage.removeItem(
        'kiosk_call_number'
      )
  
  
      window.history.replaceState(
        {},
        '',
        '/merchant-app/success'
      )
  
  
      app.innerHTML = `
        <div class="merchant-mobile-home">
  
          <header class="merchant-mobile-header">
  
            <div>
  
              <div class="merchant-mobile-brand">
                NXG PICK
              </div>
  
              <div class="merchant-mobile-store">
                ${nxgMerchantStoreHeading(merchantName)}
              </div>
  
            </div>
  
          </header>
  
  
          <main class="merchant-mobile-content">
  
            <div class="merchant-mobile-manual-card">
  
              <h2>
                결제가 완료되었습니다.
              </h2>
  
              <p>
                ${paymentAmount.toLocaleString()}원
              </p>
  
              <button
                id="mobile-success-orders"
                type="button"
                class="merchant-mobile-menu-pay-button"
              >
                주문관리 확인
              </button>
  
              <button
                id="mobile-success-card"
                type="button"
                class="merchant-mobile-menu-pay-button"
              >
                카드결제로 돌아가기
              </button>
  
            </div>
  
          </main>
  
        </div>
      `
  
  
      document
        .querySelector(
          '#mobile-success-orders'
        )
        ?.addEventListener(
          'click',
          () => {
  
            location.href =
              '/merchant-app/orders'
  
          }
        )
  
  
      document
        .querySelector(
          '#mobile-success-card'
        )
        ?.addEventListener(
          'click',
          () => {
  
            location.href =
              '/merchant-app/card'
  
          }
        )
  
  
    } catch (error: any) {
  
      console.error(
        '모바일 결제 완료 처리 오류:',
        error
      )
  
  
      app.innerHTML = `
        <div class="merchant-mobile-home">
  
          <main class="merchant-mobile-content">
  
            <div class="merchant-mobile-manual-card">
  
              <h2>
                결제 처리 오류
              </h2>
  
              <p>
                ${
                  error?.message ||
                  '결제 처리 중 오류가 발생했습니다.'
                }
              </p>
  
              <button
                id="mobile-success-orders"
                type="button"
                class="merchant-mobile-menu-pay-button"
              >
                주문관리로 이동
              </button>
  
            </div>
  
          </main>
  
        </div>
      `
  
  
      document
        .querySelector(
          '#mobile-success-orders'
        )
        ?.addEventListener(
          'click',
          () => {
  
            location.href =
              '/merchant-app/orders'
  
          }
        )
  
    }
  }

/* =========================================
   모바일 로그인
========================================= */

function renderMerchantLogin() {

 /* =========================================
   설치된 앱에서만 저장 로그인 복구
========================================= */

const isMerchantStandaloneApp =
window.matchMedia(
  '(display-mode: standalone)'
).matches ||
(
  navigator as Navigator & {
    standalone?: boolean
  }
).standalone === true


if (
(
  path === '/merchant-app' ||
  path === '/merchant-app/'
) &&
isMerchantStandaloneApp
) {

merchantLoginKeys.forEach(
  (key) => {

    const savedValue =
      localStorage.getItem(key)

    if (savedValue !== null) {

      sessionStorage.setItem(
        key,
        savedValue
      )

    }

  }
)


if (
  sessionStorage.getItem(
    'login_merchant_id'
  )
) {

  location.replace(
    '/merchant-app/home'
  )

  return
}
}


  app.innerHTML = `
    <div class="merchant-app-login-page">

      <section class="merchant-app-login-card">

        <div class="merchant-app-login-badge">
          NXG PICK ADMIN
        </div>

        <h1 class="merchant-app-login-title">
          가맹점 로그인
        </h1>

        <form id="mobile-merchant-login">

          <input
            id="mobile-login-id"
            class="merchant-app-login-input"
            type="text"
            autocomplete="username"
            placeholder="아이디"
          />

          <input
            id="mobile-login-password"
            class="merchant-app-login-input"
            type="password"
            autocomplete="current-password"
            placeholder="비밀번호"
          />

          <button
            type="submit"
            class="merchant-app-login-button"
          >
            로그인
          </button>

          <div
            id="mobile-login-message"
            class="merchant-app-login-message"
          ></div>

        </form>

        <button
  id="nxg-login-install-button"
  type="button"
  style="
    display:none;
    width:100%;
    height:48px;
    margin-top:12px;
    border:1px solid #174981;
    border-radius:10px;
    background:#ffffff;
    color:#174981;
    font-size:15px;
    font-weight:800;
    cursor:pointer;
  "
>
 앱 설치 
</button>

        <div class="merchant-app-login-footer">
          NXG PICK Merchant System
        </div>

      </section>

    </div>
  `

  const nxgInstallButton =
  document.querySelector<HTMLButtonElement>(
    '#nxg-login-install-button'
  )


  if (
    nxgInstallButton &&
    isNxgMobileOrTablet() &&
    !isNxgInstalledApp()
  ) {
  
    nxgInstallButton.style.display =
      'block'


  nxgInstallButton.addEventListener(
    'click',
    async () => {

      const userAgent =
        navigator.userAgent


      const isIOS =
        /iphone|ipad|ipod/i.test(
          userAgent
        ) ||
        (
          navigator.platform === 'MacIntel' &&
          navigator.maxTouchPoints > 1
        )


      if (isIOS) {

        alert(
          'Safari의 공유 버튼을 누른 후\n' +
          '"홈 화면에 추가"를 선택해주세요.'
        )

        return
      }


      const isSamsung =
        /SamsungBrowser/i.test(
          userAgent
        )


      const isNaver =
        /NAVER/i.test(
          userAgent
        )


      const isKakao =
        /KAKAOTALK/i.test(
          userAgent
        )


      const isChrome =
        /Chrome/i.test(
          userAgent
        ) &&
        !isSamsung &&
        !isNaver &&
        !isKakao


      if (
        isChrome &&
        nxgDeferredInstallPrompt
      ) {

        await nxgDeferredInstallPrompt
          .prompt()


        const choice =
          await nxgDeferredInstallPrompt
            .userChoice


        if (
          choice.outcome ===
          'accepted'
        ) {

          nxgInstallButton.style.display =
            'none'
        }


        nxgDeferredInstallPrompt =
          null

        return
      }


      if (isChrome) {

        alert(
          'Chrome 오른쪽 위 메뉴에서\n' +
          '"앱 설치" 또는 "홈 화면에 추가"를 눌러주세요.'
        )

        return
      }


      const chromeIntent =
        'intent://app.nxgsoft.co.kr/merchant-app' +
        '#Intent;' +
        'scheme=https;' +
        'package=com.android.chrome;' +
        'S.browser_fallback_url=' +
        encodeURIComponent(
          'https://app.nxgsoft.co.kr/merchant-app'
        ) +
        ';end'


      window.location.href =
        chromeIntent
    }
  )
}



  document
    .querySelector(
      '#mobile-merchant-login'
    )
    ?.addEventListener(
      'submit',
      async (event) => {

        event.preventDefault()


        const loginIdInput =
          document.querySelector<HTMLInputElement>(
            '#mobile-login-id'
          )

        const passwordInput =
          document.querySelector<HTMLInputElement>(
            '#mobile-login-password'
          )

        const message =
          document.querySelector<HTMLDivElement>(
            '#mobile-login-message'
          )

        const submitButton =
          document.querySelector<HTMLButtonElement>(
            '.merchant-app-login-button'
          )


          const loginId =
          (
            loginIdInput?.value || ''
          )
            .trim()
            .toUpperCase()

        const password =
          passwordInput?.value.trim() || ''


        if (!loginId || !password) {

          if (message) {
            message.textContent =
              '아이디와 비밀번호를 입력해주세요.'
          }

          return
        }


        if (submitButton) {
          submitButton.disabled = true
          submitButton.textContent =
            '로그인 중...'
        }

        if (message) {
          message.textContent = ''
        }


        try {

          sessionStorage.removeItem('nxg_native_merchant_session');
const merchantResponse =
          await fetch(
            ((window as any).Capacitor?.isNativePlatform?.() ? 'https://app.nxgsoft.co.kr/api/merchant-login' : '/api/merchant-login'),
            {
              method: 'POST',

              headers: {
                'Content-Type':
                  'application/json', ...((window as any).Capacitor?.isNativePlatform?.() ? {'X-NXG-NATIVE-APP':'1'} : {})
              },

              body:
                JSON.stringify({
                  loginId:
                    loginId,

                  password:
                    password
                })
            }
          )


        const merchantResult =
          await merchantResponse.json()


        /* =========================================
           일반 가맹점 로그인 성공
        ========================================= */

        if (
          merchantResponse.ok &&
          merchantResult.success
        ) {

          const merchant =
            merchantResult.merchant
if ((window as any).Capacitor?.isNativePlatform?.()) {
  if (!merchantResult.nativeSessionToken) {
    throw new Error('Native session unavailable')
  }
  const nativeToken = String(merchantResult.nativeSessionToken)

  await nxgSecureSession('save', nativeToken)

  sessionStorage.setItem(
    'nxg_native_merchant_session',
    nativeToken
  )
}



          const merchantLoginData:
            Record<string, string> = {

              login_merchant_id:
                String(
                  merchant.id ||
                  ''
                ),

              login_merchant_code:
                String(
                  merchant.loginId ||
                  ''
                ),

              login_merchant_name:
                String(
                  merchant.name ||
                  ''
                ),

              login_merchant_owner_name:
                String(merchant.ownerName || ''),

              login_merchant_type:
                String(
                  merchant.type ||
                  '일반매장'
                )
            }


            Object.entries(
              merchantLoginData
            ).forEach(
              ([key, value]) => {
            
                sessionStorage.setItem(
                  key,
                  value
                )
            
                localStorage.setItem(
                  key,
                  value
                )
            
              }
            )


          /*
 * 이전 호텔 직원 로그인 정보 제거
 */
;[
            'hotel_staff_mode',
            'hotel_staff_id',
            'hotel_staff_name',
            'hotel_staff_login_id',
            'hotel_staff_role'
          ].forEach(
            (key) => {

              sessionStorage.removeItem(
                key
              )

              localStorage.removeItem(
                key
              )

            }
          )


          location.href =
            '/merchant-app/home'

          return
        }


        /*
         * 가맹점 계정을 찾았지만
         * 운영상태 등의 이유로 거절된 경우
         */
        if (
          merchantResponse.status !== 401
        ) {

          if (message) {

            message.textContent =
              merchantResult?.message ||
              '로그인할 수 없습니다.'

          }

          return
        }


        /* =========================================
           호텔 직원 계정 확인
        ========================================= */

        const staffResponse =
          await fetch(
            ((window as any).Capacitor?.isNativePlatform?.() ? 'https://app.nxgsoft.co.kr/api/hotel-staff-login' : '/api/hotel-staff-login'),
            {
              method: 'POST',

              headers: {
                'Content-Type':
                  'application/json'
              },

              body:
                JSON.stringify({
                  loginId:
                    loginId,

                  password:
                    password
                })
            }
          )


        const staffResult =
          await staffResponse.json()


        if (
          staffResponse.ok &&
          staffResult.success
        ) {

          const staffLoginData:
            Record<string, string> = {

              login_merchant_id:
                String(
                  staffResult.merchant.id
                ),

              login_merchant_code:
                '',

              login_merchant_name:
                String(
                  staffResult.merchant.name ||
                  ''
                ),

              login_merchant_owner_name: '',

              login_merchant_type:
                '호텔',

              hotel_staff_mode:
                'true',

              hotel_staff_id:
                String(
                  staffResult.staff.id
                ),

              hotel_staff_name:
                String(
                  staffResult.staff.staffName ||
                  ''
                ),

              hotel_staff_login_id:
                String(
                  staffResult.staff.loginId ||
                  ''
                ),

              hotel_staff_role:
                String(
                  staffResult.staff.role ||
                  'STAFF'
                )
            }


            Object.entries(
              staffLoginData
            ).forEach(
              ([key, value]) => {
            
                sessionStorage.setItem(
                  key,
                  value
                )
            
                localStorage.setItem(
                  key,
                  value
                )
            
              }
            )


          location.href =
            '/merchant-app/hotel/orders'

          return
        }


        if (message) {

          message.textContent =
            staffResult?.message ||
            merchantResult?.message ||
            '아이디 또는 비밀번호가 올바르지 않습니다.'

        }

        return


        } catch (error) {

          console.error(
            '모바일 로그인 오류:',
            error
          )

          if (message) {
            message.textContent =
              '로그인 중 오류가 발생했습니다.'
          }


        } finally {

          if (submitButton) {
            submitButton.disabled = false
            submitButton.textContent =
              '로그인'
          }

        }

      }
    )
}


/* =========================================
   모바일 앱 경로
========================================= */


function nxgStartForegroundOrderWatch() {

  if (
    (window as any).Capacitor?.getPlatform?.() !== 'android' ||
    !location.pathname.startsWith('/merchant-app/') ||
    location.pathname === '/merchant-app/orders'
  ) return;

  const merchantId = Number(
    sessionStorage.getItem('login_merchant_id') ||
    localStorage.getItem('login_merchant_id')
  );

  const merchantType =
    sessionStorage.getItem('login_merchant_type') ||
    localStorage.getItem('login_merchant_type') || '';

  if (
    !merchantId ||
    !['일반매장', '수기결제', '테이블오더'].includes(merchantType)
  ) return;

  let lastOrderId: number | null = null;
  let checking = false;
  let revision = 0;

  document.addEventListener('visibilitychange', () => {
    revision++;
    lastOrderId = null;

    if (document.visibilityState === 'visible') {
      void checkOrders();
    }
  });

  async function checkOrders() {

    if (
      checking ||
      document.visibilityState !== 'visible'
    ) return;

    const currentMerchant = Number(
      sessionStorage.getItem('login_merchant_id') ||
      localStorage.getItem('login_merchant_id')
    );

    if (currentMerchant !== merchantId) return;

    checking = true;

    const activeRevision = revision;

    try {

      if (lastOrderId === null) {

        const initial = await supabase
          .from('orders')
          .select('id')
          .eq('merchant_id', merchantId)
          .order('id', { ascending: false })
          .limit(1);

        if (!initial.error &&
            activeRevision === revision &&
            document.visibilityState === 'visible') {
          lastOrderId = Number(initial.data?.[0]?.id || 0);
        }

        return;
      }

      const result = await supabase
        .from('orders')
        .select('id')
        .eq('merchant_id', merchantId)
        .eq('payment_status', '결제완료')
        .gt('id', lastOrderId)
        .order('id', { ascending: true })
        .limit(100);

      if (
        result.error ||
        activeRevision !== revision ||
        document.visibilityState !== 'visible'
      ) return;

      for (const order of result.data || []) {

        if (
          activeRevision !== revision ||
          document.visibilityState !== 'visible'
        ) break;

        const orderId = Number(order.id);

        lastOrderId = orderId;

        await nxgHandleNativeOrder(orderId);
      }

    } catch {
      console.warn('NXG foreground order check failed');
    } finally {
      checking = false;
    }
  }

  void checkOrders();

  window.setInterval(checkOrders, 5000);
}

nxgStartForegroundOrderWatch();

async function nxgHandleNativeOrder(orderId: number) {

  const merchantId = Number(
    sessionStorage.getItem('login_merchant_id') ||
    localStorage.getItem('login_merchant_id')
  );

  const merchantType =
    sessionStorage.getItem('login_merchant_type') ||
    localStorage.getItem('login_merchant_type') || '';

  if (!merchantId) return;

  await nxgPresentPushOrder(
    merchantId,
    orderId,
    async () => {

      const tableOrder = merchantType === '테이블오더';

      const voiceKey =
        (tableOrder
          ? 'nxg_table_order_voice_'
          : 'nxg_order_voice_') + merchantId;

      const local = localStorage.getItem(voiceKey);

      if (local === '0' ||
          (tableOrder && local === null)) return;

      const result = await supabase
        .from('merchants')
        .select('voice_enabled,order_message')
        .eq('id', merchantId)
        .maybeSingle();

      if (result.error) return;

      const enabled = local === '1' ||
        (local === null &&
         result.data?.voice_enabled === true);

      const currentMerchant = Number(
        sessionStorage.getItem('login_merchant_id') ||
        localStorage.getItem('login_merchant_id')
      );

      if (enabled && currentMerchant === merchantId &&
          document.visibilityState === 'visible') {
        await nxgSpeak(
          result.data?.order_message ||
          '새 주문이 접수되었습니다.'
        );
      }
    }
  );
}

if (
    path === '/merchant-app' ||
    path.startsWith('/merchant-app/')
) {
    void nxgStartPush(
      nxgCancelHeaders,
      nxgHandleNativeOrder
    );
}

if (
    path === '/merchant-app/home'
  ) {
  
    renderMerchantHome()
    const refreshNxgNotices = mountNxgMerchantNotices(app, nxgCancelHeaders, nxgCheckForAppUpdate)
    if ((window as any).Capacitor?.isNativePlatform?.()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive && location.pathname === '/merchant-app/home') refreshNxgNotices()
      })
    }
  
  } else if (
    path === '/merchant-app/orders'
  ) {
  
    void renderMerchantOrders()

  } else if (
    path === '/merchant-app/hotel/orders'
  ) {

    void renderHotelOrdersMobile()

  } else if (
    path === '/merchant-app/beauty/orders'
  ) {

    void renderBeautyOrders()

  } else if (
    path === '/merchant-app/beauty/staff'
  ) {
  
    void renderBeautyStaffMobile()

  } else if (
    path === '/merchant-app/beauty/schedule'
  ) {
  
    void renderBeautyScheduleMobile()
  
  } else if (
    path === '/merchant-app/beauty/products'
  ) {
    void renderMerchantProducts()
  
  } else if (
    path === '/merchant-app/beauty/hours'
  ) {
    void renderBeautyHoursMobile()
  
  } else if (
    path.startsWith('/table/')
  ) {
    void renderTableOrderCustomer()
  

  } else if (
    path === '/merchant-app/products'
  ) {
    void renderMerchantProducts()

  } else if (
    path === '/merchant-app/tables'
  ) {
    void renderMerchantTables()

  } else if (
    path === '/merchant-app/table-qr'
  ) {
    void renderMerchantTableQr()
  
  } else if (
    path === '/merchant-app/qr'
  ) {
  
    void renderMerchantQr()
  
  } else if (
    path === '/merchant-app/card'
  ) {
  
    renderMerchantCard()

  } else if (
    path === '/merchant-app/card/ocr'
  ) {

    renderMerchantOcrCard()

  
} else if (
    path === '/merchant-app/card/manual'
  ) {
  
    renderMerchantManualCard()
  
  } else if (
    path === '/merchant-app/card/sms'
  ) {
  
    renderMerchantSmsCard()

  } else if (
    path === '/merchant-app/card/cash'
  ) {
  
    renderMerchantCashReceipt()

  } else if (
    path === '/merchant-app/card/cash-history'
  ) {
  
    void renderMerchantCashReceiptHistory()
  
    
  
} else if (
    path === '/merchant-app/card/menu'
  ) {
  
    void renderMerchantMenuCard()
  
  } else if (
    path === '/merchant-app/success'
  ) {
  
    void renderMerchantPaymentSuccess()
  
  } else {
  
    renderMerchantLogin()
  
  }
