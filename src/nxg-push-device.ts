import { Capacitor } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'

type GetHeaders = () => Promise<Record<string, string>>

const deviceKey = 'nxg_push_installation_id'

let started = false
let stopping = false
let pending: Promise<void> = Promise.resolve()

function getMerchantId() {
  return sessionStorage.getItem('login_merchant_id') ||
    localStorage.getItem('login_merchant_id') || ''
}

function supportedMerchant() {
  const type =
    sessionStorage.getItem('login_merchant_type') ||
    localStorage.getItem('login_merchant_type') || ''

  return [
    '일반매장',
    '수기결제',
    '테이블오더'
  ].includes(type)
}

function bounded<T>(task: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error('Push request timeout')),
      4000
    )

    task.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      error => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

async function sendDeviceRequest(
  getHeaders: GetHeaders,
  action: string,
  installationId: string,
  fcmToken?: string
) {
  const response = await bounded(fetch(
    'https://app.nxgsoft.co.kr/api/merchant-push-device',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...await getHeaders()
      },
      body: JSON.stringify({
        action,
        installationId,
        fcmToken
      })
    }
  ))

  if (!response.ok) {
    throw new Error('Push device request failed')
  }
}

export async function nxgStartPush(
  getHeaders: GetHeaders,
  onOrder: (orderId: number) => Promise<void>
): Promise<void> {

  if (
    Capacitor.getPlatform() !== 'android' ||
    started ||
    stopping ||
    !getMerchantId() ||
    !supportedMerchant()
  ) return

  started = true

  try {
    await PushNotifications.addListener(
      'pushNotificationReceived',
      notification => {
        const data = notification.data || {};
        const orderId = Number(data.orderId);

        if (
          stopping ||
          document.visibilityState !== 'visible' ||
          data.type !== 'new_order' ||
          String(data.merchantId) !== getMerchantId() ||
          !Number.isSafeInteger(orderId) ||
          orderId <= 0
        ) return;

        void onOrder(orderId).catch(() => {
          console.warn('NXG order alert failed');
        });
      }
    );

    await PushNotifications.addListener(
      'pushNotificationActionPerformed',
      event => {
        const data = event.notification.data || {};

        if (
          stopping ||
          data.type !== 'new_order' ||
          String(data.merchantId) !== getMerchantId()
        ) return;

        void getHeaders().then(() => {
          if (!stopping &&
              String(data.merchantId) === getMerchantId()) {
            location.href = '/merchant-app/orders';
          }
        }).catch(() => {});
      }
    );

    let permission =
      await PushNotifications.checkPermissions()

    if (
      permission.receive === 'prompt' ||
      permission.receive === 'prompt-with-rationale'
    ) {
      permission =
        await PushNotifications.requestPermissions()
    }

    if (permission.receive !== 'granted') return

    try {
      await PushNotifications.createChannel({
        id: 'nxg_orders_high',
        name: 'NXG PICK 신규 주문',
        description: '결제완료 및 신규 주문 알림',
        importance: 4,
        visibility: 0,
        vibration: true
      })
    } catch {
      console.warn('NXG notification channel setup failed')
    }

    const merchantId = getMerchantId()

    let installationId =
      localStorage.getItem(deviceKey)

    if (!installationId) {
      installationId = crypto.randomUUID()
      localStorage.setItem(deviceKey, installationId)
    }

    const id = installationId

    await PushNotifications.addListener(
      'registration',
      token => {

        if (
          stopping ||
          getMerchantId() !== merchantId
        ) return

        pending = sendDeviceRequest(
          getHeaders,
          'register',
          id,
          token.value
        ).catch(() => {
          console.warn('NXG push registration failed')
        })
      }
    )

    await PushNotifications.addListener(
      'registrationError',
      () => {
        console.warn('NXG Firebase registration failed')
      }
    )

    await PushNotifications.register()

  } catch {
    console.warn('NXG push setup failed')
  }
}

export async function nxgStopPush(
  getHeaders: GetHeaders
): Promise<void> {

  if (Capacitor.getPlatform() !== 'android') return

  stopping = true

  try {
    await bounded(pending)

    const id = localStorage.getItem(deviceKey)

    if (id) {
      await sendDeviceRequest(
        getHeaders,
        'unregister',
        id
      )
    }
  } catch {
    console.warn('NXG push unlink failed')
  }

  try {
    await bounded(PushNotifications.unregister())
  } catch {
    console.warn('NXG token removal failed')
  }

  try {
    await bounded(
      PushNotifications.removeAllDeliveredNotifications()
    )
  } catch {
    console.warn('NXG notification cleanup failed')
  }
}

export async function nxgPresentPushOrder(
  merchantId: number,
  orderId: number,
  speak: () => Promise<void>
): Promise<void> {

  if (
    Capacitor.getPlatform() !== 'android' ||
    stopping ||
    !supportedMerchant() ||
    String(merchantId) !== getMerchantId() ||
    document.visibilityState !== 'visible' ||
    !Number.isSafeInteger(orderId) ||
    orderId <= 0
  ) return;

  const key = 'nxg_seen_orders_' + merchantId;

  let seen: number[] = [];

  try {
    const saved = JSON.parse(
      sessionStorage.getItem(key) || '[]'
    );

    if (Array.isArray(saved)) seen = saved;
  } catch {}

  if (seen.includes(orderId)) return;

  seen.push(orderId);

  sessionStorage.setItem(
    key,
    JSON.stringify(seen.slice(-200))
  );

  document.getElementById(
    'nxg-new-order-banner'
  )?.remove();

  const banner = document.createElement('div');

  banner.id = 'nxg-new-order-banner';
  banner.setAttribute('role', 'status');

  banner.style.cssText =
    'position:fixed;top:calc(env(safe-area-inset-top,0px) + 12px);' +
    'left:12px;right:12px;z-index:2147483647;' +
    'background:#164b91;color:white;padding:14px;' +
    'border-radius:12px;display:flex;align-items:center;' +
    'justify-content:space-between;gap:10px;' +
    'box-shadow:0 4px 18px #0003;';

  const text = document.createElement('strong');
  text.textContent = '새 주문이 접수되었습니다.';

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '주문 확인';

  button.style.cssText =
    'background:white;color:#164b91;border:0;' +
    'border-radius:8px;padding:9px 12px;' +
    'font-weight:700;white-space:nowrap;';

  button.onclick = () => {
    if (!stopping &&
        String(merchantId) === getMerchantId()) {
      location.href = '/merchant-app/orders';
    }
  };

  banner.append(text, button);
  document.body.appendChild(banner);

  window.setTimeout(() => banner.remove(), 8000);

  await speak();
}
