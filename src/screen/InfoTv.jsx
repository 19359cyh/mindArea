import { useEffect, useRef, useState } from 'react'
import { loadSchedule, refreshInterval } from '../js/sheet'
import { GlbViewer } from '../threed/V_glbMind'
import './InfoTv.css'

export function Infotv() {
  const [displayMind, setDisplayMind] = useState(null)
  const [animation, setAnimation] = useState('')
  const latestSchedule = useRef('')
  const displayMindRef = useRef(null)
  const pendingMind = useRef(undefined)

  const showMind = (mind) => {
    displayMindRef.current = mind
    setDisplayMind(mind)
  }

  useEffect(() => {
    let active = true

    // 偵測 Mind 資料更新
    const checkUpdate = async () => {
      try {
        const minds = await loadSchedule()
        if (!active) return
        const schedule = JSON.stringify(minds)
        const latestMind = [...minds].sort((a, b) => b.time - a.time)[0]

        if (latestSchedule.current && schedule !== latestSchedule.current) {
          latestSchedule.current = schedule
          pendingMind.current = latestMind ?? null
          if (displayMindRef.current) {
            setAnimation('zoomOutDown')
          } else {
            showMind(pendingMind.current)
            pendingMind.current = undefined
            if (latestMind) setAnimation('bounceIn')
          }
        } else if (!latestSchedule.current) {
          latestSchedule.current = schedule
          showMind(latestMind ?? null)
        }
      } catch (error) {
        if (active) {
          console.error('Unable to update mind schedule from Google Sheet.', error)
        }
      }
    }

    checkUpdate()
    const intervalId = window.setInterval(checkUpdate, refreshInterval)

    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [])

  // 切換動畫狀態
  const nextAnimation = (event) => {
    if (event.target !== event.currentTarget) return

    if (animation === 'bounceIn') {
      setAnimation('')
    } else if (animation === 'zoomOutDown') {
      const nextMind = pendingMind.current
      pendingMind.current = undefined
      showMind(nextMind)
      setAnimation(nextMind ? 'bounceIn' : '')
    }
  }

  return (
    <main
      className="info-tv"
      aria-label="Mind 更新顯示"
    >
      <div className="info-tv_toptitle">
        <img
          src={`${import.meta.env.BASE_URL}newin.svg`}
          aria-hidden="true"
        />
      </div>
      {displayMind && (
        <div
          className={`info-tv_composition${animation ? ` animate__animated animate__${animation}` : ''}`}
          onAnimationEnd={nextAnimation}
        >

          <img
            className="info-tv_boom"
            src={`${import.meta.env.BASE_URL}boom2.svg`}
            aria-hidden="true"
          />
          <div className="info-tv_model">
            <GlbViewer
              src={displayMind.models}
              alt={`new Mind ${displayMind.id}`}
            />
          </div>
        </div>
      )}
      <h1 className="info-tv_downtitle">最新熱賣</h1>
    </main>
  )
}
