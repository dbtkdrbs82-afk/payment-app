import { App } from '@capacitor/app'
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



/* NXG_PUSH_TEST_V1 */

let activeTest: {
  id: string;
  merchantId: string;
  received: boolean;
} | null = null;

export async function nxgTestPush(
  getHeaders: GetHeaders
): Promise<void> {

  if (activeTest || stopping) return;

  if (!supportedMerchant()) {
    alert('\ud604\uc7ac \uac00\ub9f9\uc810 \uc720\ud615\uc740 \ud14c\uc2a4\ud2b8 \uc9c0\uc6d0 \ub300\uc0c1\uc774 \uc544\ub2d9\ub2c8\ub2e4.');
    return;
  }

  const permission =
    await PushNotifications.checkPermissions();

  if (permission.receive !== 'granted') {
    alert('\uba3c\uc800 \uc54c\ub9bc \uad8c\ud55c\uc744 \ud5c8\uc6a9\ud574 \uc8fc\uc138\uc694.');
    return;
  }

  const installationId = localStorage.getItem(deviceKey);
  const merchantId = getMerchantId();

  if (!installationId || !merchantId) {
    alert('\uc54c\ub9bc \uae30\uae30 \ub4f1\ub85d\uc744 \ud655\uc778\ud574 \uc8fc\uc138\uc694.');
    return;
  }

  const test = {
    id: crypto.randomUUID(),
    merchantId,
    received: false
  };

  activeTest = test;

  const controller = new AbortController();

  const timeout = window.setTimeout(
    () => controller.abort(),
    22000
  );

  try {
    await bounded(pending);

    const response = await fetch(
      'https://app.nxgsoft.co.kr/api/merchant-push-device',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...await getHeaders()
        },
        body: JSON.stringify({
          action: 'test',
          installationId,
          testId: test.id
        }),
        signal: controller.signal
      }
    );

    if (response.status === 409) {
      alert('\uae30\uae30 \ub4f1\ub85d \ub610\ub294 1\ubd84 \ud6c4 \ub2e4\uc2dc \ud655\uc778\ud574 \uc8fc\uc138\uc694.');
      return;
    }

    if (!response.ok) {
      throw new Error('Push test failed');
    }

    const limit = Date.now() + 10000;

    while (!test.received && Date.now() < limit) {
      await new Promise<void>(
        resolve => window.setTimeout(resolve, 250)
      );
    }

    if (stopping || getMerchantId() !== merchantId) return;

    if (test.received) {
      alert('\uc54c\ub9bc \uc218\uc2e0 \uc131\uacf5! \uc815\uc0c1\uc801\uc73c\ub85c \uc54c\ub9bc\uc744 \ubc1b\uc558\uc2b5\ub2c8\ub2e4.');
    } else {
      alert('\uc11c\ubc84 \ubc1c\uc1a1\uc740 \uc131\uacf5\ud588\uc9c0\ub9cc \uc218\uc2e0\uc740 \ud655\uc778\ub418\uc9c0 \uc54a\uc558\uc2b5\ub2c8\ub2e4.');
    }

  } catch {
    if (!stopping && getMerchantId() === merchantId) {
      alert('\uc54c\ub9bc \ud14c\uc2a4\ud2b8\uc5d0 \uc2e4\ud328\ud588\uc2b5\ub2c8\ub2e4.');
    }
  } finally {
    clearTimeout(timeout);
    activeTest = null;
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

        if (data.type === 'push_test') {
          if (
            !stopping &&
            activeTest &&
            activeTest.id === String(data.testId) &&
            activeTest.merchantId === String(data.merchantId) &&
            getMerchantId() === activeTest.merchantId
          ) {
            activeTest.received = true;
          }

          return;
        }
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

    let refreshing = false;

    const refreshRegistration = async (allowPrompt: boolean) => {
      if (
        refreshing ||
        stopping ||
        getMerchantId() !== merchantId
      ) return;

      refreshing = true;

      try {
    let permission =
      await PushNotifications.checkPermissions()

    if (
      allowPrompt && (
      permission.receive === 'prompt' ||
      permission.receive === 'prompt-with-rationale'
    )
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


        if (
          !stopping &&
          getMerchantId() === merchantId
        ) {
          await PushNotifications.register();
        }
      } catch {
        console.warn('NXG push refresh failed');
      } finally {
        refreshing = false;
      }
    };

    await App.addListener(
      'appStateChange',
      ({ isActive }) => {
        if (isActive) {
          void refreshRegistration(false);
        }
      }
    );

    await refreshRegistration(true);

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
