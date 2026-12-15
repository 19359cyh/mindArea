import { useEffect, useRef, useState } from 'react'
import { createGeo } from './js/zdog'
import { loadSchedule, refreshInterval } from './js/sheet'
// import { Image, Masonry } from 'antd'
import { GlbViewer } from './threed/V_glbMind'
import { HourglassMindBox } from './threed/MindBox'
import { ArchivePage } from './threed/ArchivePage'
import 'animate.css';
import './App.css'

function App({
  showPureMindButton = true,
  enableMindDragging = false,
}) {
  const svgRef = useRef(null)
  const [selectedMind, setSelectedMind] = useState(null)
  const [archiveOpen, setArchiveOpen] = useState(
    () => window.location.hash === '#archive',
  )
  const [mind, setMind] = useState([])
  const previousLatestMindId = useRef(null)
  const sortedMinds = [...mind]
    .sort((a, b) => b.time - a.time)
    .map((item, idx) => ({
      ...item,
      originalId: item.id,
      id: `${item.time ?? idx}-${item.id}`,
    }))
  const mainMinds = sortedMinds.slice(0, 31) // 首頁顯示
  const archivedMinds = sortedMinds.slice(31) // 超過數量圖鑑顯示
  const selectedMindId = selectedMind?.originalId ?? selectedMind?.id

  const resolveAsset = (asset) => asset
  const resolveModels = (item) => {
    if (item.models) return item.models
    if (item.model) return [item.model]
    if (!item.img) return null

    const path = String(item.img).split(/[?#]/)[0]
    const fileName = path.substring(path.lastIndexOf('/') + 1)
    const stem = fileName.replace(/\.[^/.]+$/, '')
    return stem ? [`${import.meta.env.BASE_URL}model/${stem}.glb`] : null
  }

  useEffect(() => {
    if (archiveOpen) return
    return createGeo(svgRef.current)
  }, [archiveOpen])

  useEffect(() => {
    let active = true

    const loadMindSchedule = async () => {
      try {
        const nextMind = await loadSchedule()
        if (!active) return

        setMind(nextMind)
        setSelectedMind((currentMind) => {
          if (!currentMind) return null
          const updated = nextMind.find(
            (item) =>
              String(item.id) === String(currentMind.id) &&
              item.time === currentMind.time,
          )
          return updated ? { ...updated, uid: currentMind.uid } : currentMind
        })
      } catch (error) {
        if (active) {
          console.error('Unable to load mind schedule from Google Sheet.', error)
        }
      }
    }

    loadMindSchedule()
    const intervalId = window.setInterval(
      loadMindSchedule,
      refreshInterval,
    )

    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [])

  useEffect(() => {
    const syncArchiveRoute = () => {
      setArchiveOpen(window.location.hash === '#archive')
      setSelectedMind(null)
    }

    window.addEventListener('hashchange', syncArchiveRoute)
    return () => window.removeEventListener('hashchange', syncArchiveRoute)
  }, [])

  const openArchive = () => {
    window.location.hash = 'archive'
  }

  const closeArchive = () => {
    window.history.pushState(null, '', `${window.location.pathname}${window.location.search}`)
    setArchiveOpen(false)
  }

  return (
    <>
      {!archiveOpen && (
        <>
          <svg
            className="zdog-canvas"
            ref={svgRef}
            width="320"
            height="320"
            aria-label="Rotating text"
          />
          <section id="mind" className="mind">
            {/* 單一 Box 裝所有主畫面模型 */}
            <HourglassMindBox
              minds={mainMinds}
              resolveModels={resolveModels}
              onSelect={setSelectedMind}
              enableMindDragging={enableMindDragging}
            />
          </section>
        </>
      )}
      {selectedMind && (
        <div
          className="mind-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`放大檢視 mind ${selectedMindId}`}
          onClick={() => setSelectedMind(null)}
        >
          <div
            className="mind-lightbox-content"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="mind-lightbox-close"
              type="button"
              aria-label="關閉"
              onClick={() => setSelectedMind(null)}
            >
              ×
            </button>
            <GlbViewer
              src={resolveModels(selectedMind)}
              alt={`Mind ${selectedMindId}`}
              interactive
            />
            <img
              className="mind-sale-badge"
              src={`${import.meta.env.BASE_URL}boom.svg`}
              alt="特價"
            />
            <p className="mind-sale-title">
              {selectedMind.timestamp.replace(' ', '\n')}
            </p>
            <p className="mind-sale-p">連想型號：{selectedMindId}</p>
          </div>
        </div>
      )}
      {archiveOpen && (
        <ArchivePage
          minds={archivedMinds}
          resolveModels={resolveModels}
          resolveAsset={resolveAsset}
          onSelect={setSelectedMind}
          onClose={closeArchive}
        />
      )}
      {!archiveOpen && (
        <>
          {showPureMindButton && archivedMinds.length > 0 && (
            <button
              className="mind-archive-close"
              type="button"
              aria-label="開啟 Mind 圖鑑"
              onClick={openArchive}
            >
              <img
                className="mind-archive-close-badge"
                src={`${import.meta.env.BASE_URL}boom.svg`}
                alt=""
              />
              <span className="mind-archive-close-title">PURE MIND</span>
            </button>
          )}
        </>
      )}
    </>
  )
}

export default App
