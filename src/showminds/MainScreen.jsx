import { useCallback, useEffect, useRef, useState } from 'react'
import { loadSchedule, refreshInterval } from '../js/sheet'
import mindColors from '../json/mindColors.json'
import { TbShoppingCartShare, TbShoppingCartDown, TbShoppingBag } from 'react-icons/tb'
import { getGlbSnapshot, GlbViewer } from '../threed/V_glbMind'
import { toPng } from 'html-to-image'
import Barcode from 'react-barcode';
import { ReceiptPaper } from './ReceiptPaper'
import { createReceiptPaperBackground } from '../js/receiptPaperBackground'
import './MainScreen.css'

function getMindsetRowFromHash() {
  const match = window.location.hash.match(/^#0(?:\/mindset=(\d+))?$/)
  if (!match) return null
  if (match[1] === undefined) return undefined

  const rowNumber = Number(match[1])
  return Number.isSafeInteger(rowNumber) && rowNumber > 0 ? rowNumber : null
}

const RECEIPT_PAPER_STORAGE_KEY = 'mindArea.receiptPocketState'
const LEGACY_RECEIPT_PAPER_STORAGE_KEY = 'mindArea.receiptPaperAfterDownload'

async function clearFoldedReceiptCorner(dataUrl, cutout) {
  const image = new Image()
  image.src = dataUrl
  await image.decode()

  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Unable to prepare the transparent receipt corner.')
  }

  context.drawImage(image, 0, 0)
  const cutWidth = canvas.width * (cutout.size / 100)
  const cutHeight = canvas.height * (cutout.size / 100)
  context.globalCompositeOperation = 'destination-out'
  context.beginPath()

  if (cutout.corner === 'top left') {
    context.moveTo(0, 0)
    context.lineTo(cutWidth, 0)
    context.lineTo(0, cutHeight)
  } else if (cutout.corner === 'top right') {
    context.moveTo(canvas.width, 0)
    context.lineTo(canvas.width - cutWidth, 0)
    context.lineTo(canvas.width, cutHeight)
  } else if (cutout.corner === 'bottom left') {
    context.moveTo(0, canvas.height)
    context.lineTo(cutWidth, canvas.height)
    context.lineTo(0, canvas.height - cutHeight)
  } else if (cutout.corner === 'bottom right') {
    context.moveTo(canvas.width, canvas.height)
    context.lineTo(canvas.width - cutWidth, canvas.height)
    context.lineTo(canvas.width, canvas.height - cutHeight)
  } else {
    throw new Error('The folded receipt corner is invalid.')
  }

  context.closePath()
  context.fill()
  return canvas.toDataURL('image/png')
}

export function MainScreen() {
  const [mindsetRow, setMindsetRow] = useState(getMindsetRowFromHash)
  const [minds, setMinds] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [shareStatus, setShareStatus] = useState('')
  const [isSharing, setIsSharing] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [snapshotRequest, setSnapshotRequest] = useState(null)

  const receiptRef = useRef(null)
  const receiptSnapshotRef = useRef(null)
  const snapshotRequestRef = useRef(null)
  // 收口袋判定（db）
  const [receiptState, setReceiptState] = useState(() => {
    try {
      const savedState = localStorage.getItem(RECEIPT_PAPER_STORAGE_KEY)
      if (savedState === 'downloaded' || savedState === 'pocketed') {
        return savedState
      }
      if (
        savedState === 'true' ||
        localStorage.getItem(LEGACY_RECEIPT_PAPER_STORAGE_KEY) === 'true'
      ) {
        return 'downloaded'
      }
      return 'new'
    } catch (error) {
      console.warn('Unable to read the saved receipt paper state.', error)
      return 'new'
    }
  })
  const [paperBackground, setPaperBackground] = useState(null)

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
  const selectedModelsKey = selectedMind
    ? (Array.isArray(selectedMind.models)
      ? selectedMind.models
      : [selectedMind.models]
    ).join('|')
    : ''
  const saveReceiptSnapshot = useCallback(
    (url) => {
      receiptSnapshotRef.current = { modelsKey: selectedModelsKey, url }
      const request = snapshotRequestRef.current
      if (request?.modelsKey === selectedModelsKey) {
        snapshotRequestRef.current = null
        setSnapshotRequest(null)
        request.resolve(url)
      }
    },
    [selectedModelsKey],
  )
  const failReceiptSnapshot = useCallback(
    (error) => {
      const request = snapshotRequestRef.current
      if (request?.modelsKey === selectedModelsKey) {
        snapshotRequestRef.current = null
        setSnapshotRequest(null)
        request.reject(error)
      }
    },
    [selectedModelsKey],
  )

  const getReceiptSnapshot = () => {
    const cachedReceiptSnapshot = receiptSnapshotRef.current
    if (cachedReceiptSnapshot?.modelsKey === selectedModelsKey) {
      return Promise.resolve(cachedReceiptSnapshot.url)
    }

    const cachedArchiveSnapshot = getGlbSnapshot(selectedMind.models)
    if (cachedArchiveSnapshot) {
      receiptSnapshotRef.current = {
        modelsKey: selectedModelsKey,
        url: cachedArchiveSnapshot,
      }
      return Promise.resolve(cachedArchiveSnapshot)
    }

    return new Promise((resolve, reject) => {
      snapshotRequestRef.current = {
        modelsKey: selectedModelsKey,
        resolve,
        reject,
      }
      setSnapshotRequest({
        modelsKey: selectedModelsKey,
        models: selectedMind.models,
      })
    })
  }

  const createReceiptPngFile = async ({
    folded = false,
    paperBackground: requestedPaperBackground,
  } = {}) => {
    const node = receiptRef.current
    if (!node) {
      throw new Error('The receipt is not ready.')
    }

    const paperNode = node.querySelector('.mind-invoice-sheet')
    if (!paperNode) {
      throw new Error('The receipt paper is not ready.')
    }

    const modelCanvas = node.querySelector('.mind-invoice-model canvas')
    if (!modelCanvas) {
      throw new Error('The Mind model is not ready.')
    }

    let modelImage
    let canvasReplaced = false
    const originalBackground = {
      image: paperNode.style.backgroundImage,
      position: paperNode.style.backgroundPosition,
      size: paperNode.style.backgroundSize,
      repeat: paperNode.style.backgroundRepeat,
      color: paperNode.style.backgroundColor,
      clipPath: paperNode.style.clipPath,
    }
    const originalFilter = node.style.filter
    const computedBackground = folded ? getComputedStyle(paperNode) : null
    const foldedBackground = folded
      ? requestedPaperBackground ?? {
          image: computedBackground.backgroundImage,
          position: computedBackground.backgroundPosition,
          size: computedBackground.backgroundSize,
          repeat: computedBackground.backgroundRepeat,
          clipPath: computedBackground.clipPath,
          filter: getComputedStyle(node).filter,
          cutout: paperNode.dataset.foldCorner
            ? {
                corner: paperNode.dataset.foldCorner,
                size: Number(paperNode.dataset.foldSize),
              }
            : null,
        }
      : null

    try {
      const fixedAngleSnapshot = await getReceiptSnapshot()
      await new Promise((resolve) => requestAnimationFrame(resolve))
      modelImage = new Image()
      modelImage.src = fixedAngleSnapshot
      modelImage.alt = modelCanvas.getAttribute('aria-label') || 'Mind 模型'
      modelImage.style.cssText =
        'display:block;width:100%;height:100%;object-fit:contain'
      await modelImage.decode()

      modelCanvas.replaceWith(modelImage)
      canvasReplaced = true
      if (foldedBackground) {
        paperNode.style.backgroundImage = foldedBackground.image
        paperNode.style.backgroundPosition = foldedBackground.position
        paperNode.style.backgroundSize = foldedBackground.size
        paperNode.style.backgroundRepeat = foldedBackground.repeat
        paperNode.style.backgroundColor = '#f6f6f6'
        paperNode.style.clipPath = foldedBackground.clipPath
        node.style.filter = foldedBackground.filter
      }

      const dataUrl = await toPng(node, {
        backgroundColor: folded ? 'transparent' : '#f6f6f6',
        pixelRatio: 2,
        filter: (element) =>
          !element.classList?.contains('mind-invoice-share-container'),
      })
      const cutout = foldedBackground?.cutout
      if (folded && (!cutout || !Number.isFinite(cutout.size))) {
        throw new Error('The folded receipt corner is unavailable.')
      }
      const finalDataUrl = folded
        ? await clearFoldedReceiptCorner(dataUrl, cutout)
        : dataUrl
      const blob = await (await fetch(finalDataUrl)).blob()
      const fileName = `mindset-${String(selectedMind.rowNumber).padStart(3, '0')}.png`
      return {
        file: new File([blob], fileName, { type: 'image/png' }),
        paperBackground: foldedBackground,
      }
    } finally {
      if (canvasReplaced) {
        modelImage.replaceWith(modelCanvas)
      }
      paperNode.style.backgroundImage = originalBackground.image
      paperNode.style.backgroundPosition = originalBackground.position
      paperNode.style.backgroundSize = originalBackground.size
      paperNode.style.backgroundRepeat = originalBackground.repeat
      paperNode.style.backgroundColor = originalBackground.color
      paperNode.style.clipPath = originalBackground.clipPath
      node.style.filter = originalFilter
      snapshotRequestRef.current = null
      setSnapshotRequest(null)
    }
  }

  const saveReceiptState = (nextState) => {
    setReceiptState(nextState)
    try {
      localStorage.setItem(RECEIPT_PAPER_STORAGE_KEY, nextState)
    } catch (error) {
      console.warn('Unable to save the receipt paper state.', error)
    }
  }

  const shareCurrentPage = async () => {
    if (isSharing || isDownloading) return

    const url = window.location.href
    const shareData = {
      title: 'MINDSET',
      text: `你的mindset號碼： ${String(selectedMind.rowNumber).padStart(3, '0')}`,
      url,
    }
    const fileName = `mindset-${String(selectedMind.rowNumber).padStart(3, '0')}.png`

    setShareStatus('')
    setIsSharing(true)

    try {
      let receiptFile = null
      let supportsFileShare = false

      if (
        navigator.share &&
        typeof navigator.canShare === 'function' &&
        typeof File !== 'undefined'
      ) {
        try {
          supportsFileShare = navigator.canShare({
            files: [new File([], fileName, { type: 'image/png' })],
          })
        } catch (error) {
          console.warn('Unable to check image sharing support.', error)
        }
      }

      if (supportsFileShare) {
        try {
          const result = await createReceiptPngFile({
            folded: receiptState === 'pocketed',
            paperBackground,
          })
          receiptFile = result.file
        } catch (error) {
          console.error('Unable to prepare the receipt image for sharing.', error)
          setShareStatus('圖片製作失敗，改為分享收據連結。')
        }
      }

      if (navigator.share) {
        try {
          await navigator.share(
            receiptFile
              ? { ...shareData, files: [receiptFile] }
              : shareData,
          )
          if (receiptFile) {
          } else if (supportsFileShare) {
            setShareStatus('圖片製作失敗，已分享收據連結。')
          } else {
            setShareStatus('此瀏覽器不支援分享圖片，已分享收據連結。')
          }
          return
        } catch (error) {
          if (error?.name === 'AbortError') return
          console.warn('Native sharing failed; falling back to copying the URL.', error)
          if (receiptFile) {
            try {
              await navigator.share(shareData)
              setShareStatus('圖片無法附加，已改為分享收據連結。')
              return
            } catch (linkError) {
              if (linkError?.name === 'AbortError') return
              console.warn('Native link sharing failed; falling back to copying the URL.', linkError)
            }
          }
        }
      }

      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard access is unavailable.')
      }
      await navigator.clipboard.writeText(url)
      setShareStatus(
        receiptFile
          ? '無法透過分享面板傳送圖片，已複製收據連結。'
          : supportsFileShare
            ? '圖片製作失敗，已複製收據連結。'
            : navigator.share
              ? '分享面板無法使用，已複製收據連結。'
              : '此瀏覽器不支援分享圖片，已複製收據連結。',
      )
    } catch (error) {
      console.error('Unable to share or copy the invoice URL.', error)
      setShareStatus('分享失敗，請手動複製網址列網址。')
    } finally {
      snapshotRequestRef.current = null
      setSnapshotRequest(null)
      setIsSharing(false)
    }
  }

  const downloadReceipt = async () => {
    if (isDownloading || isSharing) return

    setIsDownloading(true)

    try {
      const shouldPocket = receiptState === 'downloaded'
      const nextPaperBackground = shouldPocket
        ? createReceiptPaperBackground()
        : null
      const { file: receiptFile } = await createReceiptPngFile({
        folded: shouldPocket,
        paperBackground: nextPaperBackground,
      })
      const downloadUrl = URL.createObjectURL(receiptFile)
      const link = document.createElement('a')
      link.download = receiptFile.name
      link.href = downloadUrl
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000)
      if (shouldPocket) {
        setPaperBackground(nextPaperBackground)
        saveReceiptState('pocketed')
      } else if (receiptState === 'new') {
        saveReceiptState('downloaded')
      }
    } catch (error) {
      console.error('Unable to download the image.', error)
      setShareStatus('收據下載失敗，也許有網路問題QQ，稍後再試試')
    } finally {
      snapshotRequestRef.current = null
      setSnapshotRequest(null)
      setIsDownloading(false)
    }
  }

  const ReceiptWrapper = receiptState === 'pocketed' ? ReceiptPaper : 'article'

  return (
    <main className="mind-invoice-page">
      {selectedMind ? (
        <div className="mind-invoice-content">
          {snapshotRequest?.modelsKey === selectedModelsKey && (
            <div
              className="mind-invoice-snapshot-generator"
              aria-hidden="true"
            >
              <GlbViewer
                key={snapshotRequest.modelsKey}
                src={snapshotRequest.models}
                alt=""
                animated={false}
                snapshot
                captureable
                onSnapshot={saveReceiptSnapshot}
                onSnapshotError={failReceiptSnapshot}
              />
            </div>
          )}
          {/* <article> */}
          <div
            ref={receiptRef}
            className={
              receiptState === 'pocketed'
                ? 'mind-invoice-paper-frame mind-invoice-paper-frame-folded'
                : 'mind-invoice-paper-frame'
            }
          >
            <ReceiptWrapper
              className="mind-invoice-sheet"
              aria-label="Mind 組合收據"
              {...(receiptState === 'pocketed'
                ? { paperBackground: paperBackground ?? undefined }
                : {})}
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
                <p className="mind-invoice-model-title">Mind組合</p>
                <GlbViewer
                  src={selectedMind.models}
                  alt={`Mind 組合 ${selectedMind.id}`}
                />
              </div>
              <div className="mind-invoice-items">
                <li>
                  <p className="mind-invoice-label">賣的mind</p>
                  <p className="mind-invoice-label">單價</p>
                </li>
                <div className="mind-invoice-rule-dashed" />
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
                disabled={isSharing || isDownloading}
                aria-label={isSharing ? '正在準備分享收據' : '分享 Mind 收據'}
              >
                <TbShoppingCartShare aria-hidden="true" size={20} />
                <span>分享</span>
              </button>
              <button
                className="mind-invoice-download"
                type="button"
                onClick={downloadReceipt}
                disabled={isDownloading || isSharing}
                aria-label={
                  isDownloading || isSharing
                    ? '正在準備收據'
                    : receiptState === 'new'
                      ? '下載 Mind 收據'
                      : receiptState === 'downloaded'
                      ? '收進口袋'
                      : '收進口袋'
                }
              >
                {receiptState !== 'new' ? (
                  <TbShoppingBag aria-hidden="true" size={20} />
                ) : (
                  <TbShoppingCartDown aria-hidden="true" size={20} />
                )}
                <span>
                  {isDownloading
                    ? '準備中…'
                    : receiptState === 'new'
                      ? '下載'
                      : receiptState === 'downloaded'
                      ? '收進口袋'
                      : '收進口袋'}
                </span>
              </button>
            </div>

            <footer className="mind-invoice-footer">
              <span>We don’t change your mind,<br />We exchange your mindset.</span>
              {/* <span>mindset {String(selectedMind.rowNumber).padStart(3, '0')}</span> */}
            </footer>

            <section className="mind-invoice-barcode">
              <Barcode
                value={"mindset" + String(selectedMind.rowNumber).padStart(3, '0')}
                height={80}
                width={2}
                margin={0}
                fontSize={30}
                background="transparent"
                displayValue={false}
              />
              <p>mindset{String(selectedMind.rowNumber).padStart(3, '0')}</p>
            </section>
            {/* </article> */}
            </ReceiptWrapper>
          </div>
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
              ? '網址格式錯誤，使用 #0/mindset=條碼編號 查詢個人mindset'
              : mindsetRow !== undefined
                ? `找不到 ${String(mindsetRow).padStart(3, '0')} 號收據，未有資料`
                : '目前沒有收據資料')}
        </p>
      )}
    </main>
  )
}
