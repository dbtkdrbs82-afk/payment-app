let receiptImageModule: Promise<typeof import('html2canvas')> | undefined

async function receiptImage(modal: HTMLElement): Promise<File> {
  const box = modal.querySelector<HTMLElement>('.merchant-mobile-receipt-box')
  if (!box || !box.isConnected) throw new Error('영수증을 다시 열어주세요.')
  const width = Math.ceil(box.getBoundingClientRect().width)
  if (width <= 0 || width > 1000) throw new Error('영수증 크기를 확인해주세요.')
  const copy = box.cloneNode(true) as HTMLElement
  copy.querySelector('.merchant-mobile-receipt-actions')?.remove()
  for (const cell of copy.querySelectorAll<HTMLElement>('[data-nxg-card-number]')) {
    const digits = (cell.textContent || '').replace(/\D/g, '')
    if (digits.length > 10) cell.textContent = '****' + digits.slice(-4)
  }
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
  const academy =
    modal.id === 'academy-receipt-modal' &&
    document.body.classList.contains('nxg-academy-mobile')

  if (academy) {
    copy.style.position = 'fixed'
    copy.style.setProperty('width', width + 'px', 'important')
    copy.style.setProperty('max-width', 'none', 'important')
    copy.style.setProperty('max-height', 'none', 'important')
    copy.style.setProperty('overflow', 'visible', 'important')
  }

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
        scrollX: academy ? window.scrollX : 0,
        scrollY: academy ? window.scrollY : 0,
        windowWidth: window.innerWidth,
        windowHeight: academy
          ? window.innerHeight
          : Math.max(window.innerHeight, height + 32),
        ignoreElements: element => academy && (
          element.id === 'app' ||
          element.id === 'academy-receipt-modal' ||
          element.tagName === 'IFRAME'
        )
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
  let preparing = false

  const prepare = async () => {
    if (preparing || prepared) return
    preparing = true
    button.disabled = true
    button.textContent = '이미지 준비 중'

    try {
      prepared = await receiptImage(modal)
      button.textContent = '공유'
    } catch (error) {
      console.error('Receipt image preparation failed:', error)
      button.textContent = '다시 준비'
    } finally {
      preparing = false
      button.disabled = false
    }
  }

  button.addEventListener('click', async () => {
    if (busy || preparing) return

    if (!prepared) {
      void prepare()
      return
    }

    busy = true

    try {
      const native = (window as any).Capacitor

      if (native?.isNativePlatform?.()) {
        await native.nativePromise('NxgSms', 'shareReceiptImage', {
          image: await base64(prepared)
        })
        return
      }

      const data = { files: [prepared] }

      if (!navigator.share || !navigator.canShare?.(data)) {
        saveImage(prepared)
        return
      }

      await navigator.share(data)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }

      console.error('Receipt share failed:', error)
      alert('영수증 공유 실패: ' +
        (error instanceof Error ? error.name + ' - ' + error.message : String(error)))
    } finally {
      busy = false
    }
  })

  void prepare()
}
