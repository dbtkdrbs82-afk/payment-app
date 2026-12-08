let receiptImageModule: Promise<typeof import('html2canvas')> | undefined

async function receiptImage(modal: HTMLElement): Promise<File> {
  const box = modal.querySelector<HTMLElement>('.merchant-mobile-receipt-box')
  if (!box || !box.isConnected) throw new Error('영수증을 다시 열어주세요.')
  const width = Math.ceil(box.getBoundingClientRect().width)
  if (width <= 0 || width > 1000) throw new Error('영수증 크기를 확인해주세요.')
  const copy = box.cloneNode(true) as HTMLElement
  copy.querySelector('.merchant-mobile-receipt-actions')?.remove()
  for (const row of copy.querySelectorAll<HTMLElement>('.merchant-mobile-receipt-row')) {
    if (row.querySelector('span')?.textContent?.trim() !== '카드번호') continue
    const value = row.querySelector('strong')
    if (!value) continue
    const digits = (value.textContent || '').replace(/\D/g, '')
    if (digits.length > 10) value.textContent = '****' + digits.slice(-4)
  }
  Object.assign(copy.style, {
    position: 'absolute', left: '0', top: '0', zIndex: '-1',
    width: width + 'px', maxWidth: 'none', boxSizing: 'border-box',
    height: 'auto', maxHeight: 'none', overflow: 'visible', margin: '0',
    pointerEvents: 'none'
  })
  document.body.appendChild(copy)
  try {
    const { default: html2canvas } = await (receiptImageModule ||= import('html2canvas').catch(error => {
      receiptImageModule = undefined
      throw error
    }))
    await document.fonts?.ready
    const height = Math.ceil(copy.getBoundingClientRect().height)
    if (!height || height > 3000) throw new Error('영수증 이미지 크기가 너무 큽니다.')
    for (const scale of [2, 1]) {
      const canvas = await html2canvas(copy, {
        backgroundColor: '#ffffff', scale, width, height,
        logging: false, allowTaint: false, useCORS: false,
        scrollX: 0, scrollY: 0, windowWidth: window.innerWidth,
        windowHeight: Math.max(window.innerHeight, height + 32)
      })
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(value => value ? resolve(value) : reject(new Error('이미지 생성 실패')), 'image/png')
      })
      if (blob.size <= 2 * 1024 * 1024) {
        return new File([blob], 'NXG-PICK-receipt.png', { type: 'image/png' })
      }
    }
    throw new Error('영수증 이미지 용량이 너무 큽니다.')
  } finally {
    copy.remove()
  }
}

function base64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('이미지를 읽지 못했습니다.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.readAsDataURL(file)
  })
}

function saveImage(file: File) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export function mountNxgReceiptShare(modal: HTMLElement) {
  const button = modal.querySelector<HTMLButtonElement>('#merchant-mobile-receipt-share')
  if (!button) return
  let prepared: File | undefined
  let busy = false
  button.addEventListener('click', async () => {
    if (busy) return
    busy = true
    button.disabled = true
    try {
      if (!prepared) {
        button.textContent = '이미지 준비 중'
        prepared = await receiptImage(modal)
      }
      if (!modal.isConnected) return
      const native = (window as any).Capacitor
      if (native?.isNativePlatform?.()) {
        await native.nativePromise('NxgSms', 'shareReceiptImage', { image: await base64(prepared) })
        button.textContent = '공유'
        return
      }
      const data = { files: [prepared] }
      if (!navigator.share || !navigator.canShare?.(data)) {
        button.textContent = '이미지 저장'
        if (navigator.userActivation?.isActive === false) {
          alert('이 브라우저는 이미지 공유를 지원하지 않습니다. 이미지 저장을 눌러주세요.')
          return
        }
        saveImage(prepared)
        alert('이 브라우저는 이미지 공유를 지원하지 않아 영수증 이미지를 저장합니다.')
        return
      }
      // File sharing requires a user gesture. If rendering took too long, reuse the PNG on the next click.
      if (navigator.userActivation?.isActive === false) {
        button.textContent = '다시 공유'
        return
      }
      try {
        await navigator.share(data)
        button.textContent = '공유'
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          button.textContent = '공유'
          return
        }
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          button.textContent = '다시 공유'
          return
        }
        throw error
      }
    } catch (error) {
      button.textContent = '공유'
      alert(error instanceof Error ? error.message : '영수증 이미지 공유에 실패했습니다.')
    } finally {
      busy = false
      button.disabled = false
    }
  })
}
