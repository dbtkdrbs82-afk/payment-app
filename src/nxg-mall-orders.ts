export async function openNxgMallOrders(
  headers: () => Promise<Record<string, string>> =
    async () => ({})
) {
  const dialog = document.createElement('dialog')

  dialog.style.cssText =
    'width:calc(100% - 24px);max-width:650px;' +
    'max-height:85vh;padding:20px;border:0;border-radius:14px;' +
    'box-sizing:border-box;overflow:auto;background:white;color:#222'

  dialog.innerHTML =
    '<h2>쇼핑몰 주문관리</h2>' +
    '<button id="nxg-mall-close">닫기</button>' +
    '<p id="nxg-mall-status"></p>' +
    '<div id="nxg-mall-orders"></div>' +
    '<button id="nxg-mall-more" hidden>더 보기</button>'

  document.body.appendChild(dialog)

  dialog.addEventListener('close', () => dialog.remove())

  dialog.querySelector('#nxg-mall-close')
    ?.addEventListener('click', () => dialog.close())

  dialog.showModal()

  const list = dialog.querySelector<HTMLElement>('#nxg-mall-orders')!
  const status = dialog.querySelector<HTMLElement>('#nxg-mall-status')!
  const more = dialog.querySelector<HTMLButtonElement>('#nxg-mall-more')!

  let offset = 0
  let busy = false

  const load = async () => {

    if (busy) return

    busy = true
    more.disabled = true
    status.textContent = '주문내역 확인중입니다.'

    try {
      const url = (window as any).Capacitor?.isNativePlatform?.()
        ? 'https://app.nxgsoft.co.kr/api/mall-checkout'
        : '/api/mall-checkout'

      const response = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(await headers())
        },
        body: JSON.stringify({
          action: 'merchant-orders',
          offset
        })
      })

      const data = await response.json()

      if (!response.ok || !data.success) {
        throw new Error(data.message || '조회 실패')
      }

      const orders = data.orders || []

      for (const order of orders) {

        const card = document.createElement('div')

        card.style.cssText =
          'border:1px solid #ddd;border-radius:10px;' +
          'padding:15px;margin:12px 0;text-align:left'

        const add = (label: string, value: any) => {
          const p = document.createElement('p')
          p.textContent = label + ': ' + String(value ?? '-')
          card.appendChild(p)
        }

        add('주문번호', order.orderId)
        add('주문일', new Date(order.createdAt).toLocaleString('ko-KR'))

        for (const item of order.items || []) {
          add('상품', item.name + ' × ' + item.quantity)
        }

        add('결제금액', Number(order.amount).toLocaleString() + '원')

        const states: Record<string, string> = {
          paid: '결제완료',
          pending: '결제대기',
          processing: '확인중',
          canceled: '취소완료',
          cancelled: '취소완료'
        }

        add('결제상태', states[order.status] || order.status)

        const d = order.deliveryInfo

        if (d) {
          card.appendChild(document.createElement('hr'))

          add('주문자', d.buyerName)
          add('주문자 연락처', d.buyerPhone)
          add('수령인', d.receiverName)
          add('수령인 연락처', d.receiverPhone)
          add('우편번호', d.postcode)
          add('배송주소', d.address)
          add('상세주소', d.detailAddress)
          add('배송 요청사항', d.request)
        }

        list.appendChild(card)
      }

      offset += orders.length

      status.textContent = offset
        ? '' : '등록된 주문내역이 없습니다.'

      more.hidden = !data.hasMore

    } catch (error) {
      status.textContent = error instanceof Error
        ? error.message : '조회 실패'
    } finally {
      busy = false
      more.disabled = false
    }
  }

  more.addEventListener('click', () => void load())

  await load()
}
