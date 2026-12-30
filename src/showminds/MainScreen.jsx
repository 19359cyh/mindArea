import { useEffect, useRef, useState } from 'react'
import { loadSchedule, refreshInterval } from '../js/sheet'
import mindColors from '../json/mindColors.json'
import { TbShoppingCartShare, TbShoppingCartDown } from 'react-icons/tb'
import { GlbViewer } from '../threed/V_glbMind'
import { toPng } from 'html-to-image'
import Barcode from 'react-barcode';
import './MainScreen.css'

function getMindsetRowFromHash() {
  const match = window.location.hash.match(/^#0(?:\/mindset=(\d+))?$/)
  if (!match) return null
  if (match[1] === undefined) return undefined

  const rowNumber = Number(match[1])
  return Number.isSafeInteger(rowNumber) && rowNumber > 0 ? rowNumber : null
}

export function MainScreen() {
  const [mindsetRow, setMindsetRow] = useState(getMindsetRowFromHash)
  const [minds, setMinds] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [shareStatus, setShareStatus] = useState('')
  const [isSharing, setIsSharing] = useState(false)

  const receiptRef = useRef(null)

  useEffect(() => {
    const syncMindset = () => setMindsetRow(getMindsetRowFromHash())
    window.addEventListener('hashchange', syncMindset)
    return () => window.removeEventListener('hashchange', syncMindset)
  }, [])

  useEffect(() => {
    let active = true

    const updateSchedule = async () => {
      try {
        const nextMinds = await loadSchedule()
        if (!active) return
        setMinds(nextMinds)
        setLoadError(null)
      } catch (error) {
        if (active) {
          console.error('Unable to load invoice minds from Google Sheet.', error)
          setLoadError('無法載入試算表資料，請稍後再試。')
        }
      } finally {
        if (active) setIsLoading(false)
      }
    }

    updateSchedule()
    const intervalId = window.setInterval(updateSchedule, refreshInterval)

    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [])

  const sortedMinds = [...minds].sort((a, b) => b.time - a.time)
  let selectedMind = mindsetRow === undefined ? sortedMinds[0] : null
  if (mindsetRow !== undefined && mindsetRow !== null) {
    selectedMind = sortedMinds.find((mind) => mind.rowNumber === mindsetRow)
  }

  const shareCurrentPage = async () => {
    const url = window.location.href
    const shareData = {
      title: 'MINDSET',
      text: `mindset ${String(selectedMind.rowNumber).padStart(3, '0')} / ${selectedMind.id}`,
      url,
    }

    setShareStatus('')
    setIsSharing(true)

    try {
      if (navigator.share) {
        try {
          await navigator.share(shareData)
          setShareStatus('分享視窗已開啟。')
          return
        } catch (error) {
          if (error?.name === 'AbortError') return
          console.warn('Native sharing failed; falling back to copying the URL.', error)
        }
      }

      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard access is unavailable.')
      }
      await navigator.clipboard.writeText(url)
      setShareStatus('連結已複製，可貼到其他社群軟體分享。')
    } catch (error) {
      console.error('Unable to share or copy the invoice URL.', error)
      setShareStatus('分享失敗，請手動複製網址列網址。')
    } finally {
      setIsSharing(false)
    }
  }

  const downloadReceipt = async () => {
    const node = receiptRef.current
    if (!node) {
      setShareStatus('收據尚未準備好，也許有網路問題QQ，稍後再試試')
      return
    }

    const modelCanvas = node.querySelector('.mind-invoice-model canvas')
    if (!modelCanvas) {
      setShareStatus('Mind 模型還在載入，也許有網路問題QQ，稍後再試試')
      return
    }

    let modelImage
    let canvasReplaced = false

    try {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      modelImage = new Image()
      modelImage.src = modelCanvas.toDataURL('image/png')
      modelImage.alt = modelCanvas.getAttribute('aria-label') || 'Mind 模型'
      modelImage.style.cssText =
        'display:block;width:100%;height:100%;object-fit:contain'
      await modelImage.decode()

      modelCanvas.replaceWith(modelImage)
      canvasReplaced = true

      const dataUrl = await toPng(node, {
        backgroundColor: '#fff',
        pixelRatio: 2,
        filter: (element) =>
          !element.classList?.contains('mind-invoice-share-container'),
      })

      const link = document.createElement('a')
      link.download = `mindset-${String(selectedMind.rowNumber).padStart(3, '0')}.png`
      link.href = dataUrl
      document.body.append(link)
      link.click()
      link.remove()
    } catch (error) {
      console.error('Unable to download the image.', error)
      setShareStatus('收據下載失敗，也許有網路問題QQ，稍後再試試')
    } finally {
      if (canvasReplaced) {
        modelImage.replaceWith(modelCanvas)
      }
    }
  }

  return (
    <main className="mind-invoice-page">
      {selectedMind ? (
        <div className="mind-invoice-content">
          <article
            ref={receiptRef}
            className="mind-invoice-sheet"
            aria-label="Mind 組合收據"
          >
            <header className="mind-invoice-header">
              <div>
                <p className="mind-invoice-stamp">n-mart</p>
              </div>
              <div>
                <p className="mind-invoice-brand">MINDSET</p>
                <p className="mind-invoice-subtitle">class 112 思慮收據</p>
              </div>
            </header>

            <section className="mind-invoice-meta" aria-label="收據資訊">
              <div>
                <span>開立時間</span>
                <time dateTime={new Date(selectedMind.time).toISOString()}>
                  {selectedMind.timestamp}
                </time>
              </div>
              <div>
                <span>購物場域</span>
                {/* <span>c-lab美援大樓</span> */}
                <span>北藝大研究大樓 2F 國際會議廳前走廊</span>
              </div>
              <div>
                <span>mind 思慮總數</span>
                <span>{selectedMind.id.split('-').length}</span>
              </div>
            </section>

            {/* <div className="mind-invoice-rule" /> */}

            <section className="mind-invoice-composition">
              <div className="mind-invoice-model">
                <p className="mind-invoice-model-title">Mind 組合</p>
                <GlbViewer
                  src={selectedMind.models}
                  alt={`Mind 組合 ${selectedMind.id}`}
                  captureable
                />
              </div>
              <div className="mind-invoice-items">
                <li>
                  <p className="mind-invoice-label">賣的mind</p>
                  <p className="mind-invoice-label">單價</p>
                </li>
                <ul>
                  {selectedMind.id.split('-').map((id, index) => (
                    <li key={`${id}-${index}`}>
                      <span>{mindColors[id]?.name || `${id} no mind`}</span>
                      <strong>{mindColors[id]?.meaning || `${id} 啥的`}</strong>
                    </li>
                  ))}
                </ul>
                <p className="mind-invoice-quantity">
                  總計 <strong>n種可能性</strong>
                </p>
              </div>
            </section>

            <div className="mind-invoice-rule-dashed" />

            <div className="mind-invoice-share-container">
              <button
                className="mind-invoice-share"
                type="button"
                onClick={shareCurrentPage}
                disabled={isSharing}
                aria-label="分享 Mind 收據"
              >
                <TbShoppingCartShare aria-hidden="true" size={20} />
                <span>分享</span>
              </button>
              <button
                className="mind-invoice-download"
                type="button"
                onClick={downloadReceipt}
                aria-label="下載 Mind 收據"
              >
                <TbShoppingCartDown aria-hidden="true" size={20} />
                <span>下載</span>
              </button>
            </div>

            <footer className="mind-invoice-footer">
              <span>We don’t change your mind,<br />We exchange your mindset.</span>
              {/* <span>mindset {String(selectedMind.rowNumber).padStart(3, '0')}</span> */}
            </footer>

            <Barcode
              className="mind-invoice-barcode"
              value={"mindset" + String(selectedMind.rowNumber).padStart(3, '0')}
              height={180}
              width={6}
              margin={0}
              fontSize={30}
            />
          </article>
          <p className="mind-invoice-share-status" aria-live="polite">
            {shareStatus}
          </p>
        </div>
      ) : (
        <p className="mind-invoice-message" role={loadError ? 'alert' : 'status'}>
          {isLoading
            ? '正在載入收據資料…'
            : loadError ??
            (mindsetRow === null
              ? '格式錯誤，使用 #0/mindset=右下角列號 查詢個人mindset'
              : mindsetRow !== undefined
                ? `找不到試算表第 ${String(mindsetRow).padStart(3, '0')} 列。`
                : '目前沒有收據資料')}
        </p>
      )}
      {loadError && selectedMind && (
        <p className="mind-invoice-refresh-error" role="status">
          資料更新失敗，顯示最近一次載入的內容。
        </p>
      )}
    </main>
  )
}
