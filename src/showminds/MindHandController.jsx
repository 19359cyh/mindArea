import { useEffect, useRef, useState } from 'react'
import './MindHandController.css'

const WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm'
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'
const HAND_POINTER_ID = -1
const HAND_RANGE = [0.1, 0.9]
const HAND_ANCHOR_OFFSET = 120
const CLICK_SLOP = 6
const DETECTION_INTERVAL = 33
const HAND_LOST_GRACE = 500
const POSITION_SMOOTHING = 0.8
const FIST_CONFIDENCE = 0.4
const MOUSE_EVENTS = [
  'pointermove',
  'pointerdown',
  'pointerup',
  'pointercancel',
  'pointerover',
  'pointerout',
  'pointerenter',
  'pointerleave',
  'mousemove',
  'mousedown',
  'mouseup',
  'mouseover',
  'mouseout',
  'mouseenter',
  'mouseleave',
  'click',
  'auxclick',
  'dblclick',
  'contextmenu',
]

function dispatch(target, type, x, y, buttons) {
  if (!target) return

  const options = {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
    buttons,
  }
  const event = type.startsWith('pointer')
    ? new PointerEvent(type, {
        ...options,
        pointerId: HAND_POINTER_ID,
        pointerType: 'mouse',
        isPrimary: true,
      })
    : new MouseEvent(type, { ...options, view: window })
  target.dispatchEvent(event)
}

function clickAt(target, x, y) {
  dispatch(target, 'pointerdown', x, y, 1)
  dispatch(target, 'mousedown', x, y, 1)
  dispatch(target, 'pointerup', x, y, 0)
  dispatch(target, 'mouseup', x, y, 0)
  dispatch(target, 'click', x, y, 0)
}

function mapHandCoordinate(value, screenLength) {
  const [min, max] = HAND_RANGE
  return Math.max(0, Math.min(1, (value - min) / (max - min))) * screenLength
}

function blockNativeMouse(event) {
  if (!event.isTrusted) return
  if (event instanceof PointerEvent && event.pointerType !== 'mouse') return
  if (event.sourceCapabilities?.firesTouchEvents) return

  event.preventDefault()
  event.stopImmediatePropagation()
}

export function MindHandController() {
  const videoRef = useRef(null)
  const cursorRef = useRef(null)
  const streamRef = useRef(null)
  const recognizerRef = useRef(null)
  const frameRef = useRef(null)
  const gestureRef = useRef('none')
  const [gesture, setGesture] = useState('none')
  const [error, setError] = useState('')

  useEffect(() => {
    let disposed = false
    let startupTimer
    let lastDetectionTime = 0
    let lastHandSeenTime = 0
    let position = null
    let pressedTarget = null
    let pressPosition = null

    document.body.classList.add('mind-hand-mode')
    MOUSE_EVENTS.forEach((type) =>
      window.addEventListener(type, blockNativeMouse, true),
    )

    const setGestureState = (next) => {
      if (gestureRef.current === next) return
      gestureRef.current = next
      setGesture(next)
    }

    const releasePointer = (x, y, click = false) => {
      if (!pressedTarget) return
      dispatch(pressedTarget, 'pointerup', x, y, 0)
      dispatch(pressedTarget, 'mouseup', x, y, 0)

      if (
        click &&
        pressPosition &&
        Math.hypot(x - pressPosition.x, y - pressPosition.y) <= CLICK_SLOP
      ) {
        dispatch(
          pressedTarget,
          'click',
          pressPosition.x,
          pressPosition.y,
          0,
        )
      }

      pressedTarget = null
      pressPosition = null
    }

    const stopMedia = () => {
      releasePointer(position?.x ?? 0, position?.y ?? 0)
      cancelAnimationFrame(frameRef.current)
      frameRef.current = null
      recognizerRef.current?.close()
      recognizerRef.current = null
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
    }

    const updateCursor = (x, y, nextGesture) => {
      const cursor = cursorRef.current
      if (!cursor) return

      cursor.style.left = `${x}px`
      cursor.style.top = `${y}px`
      cursor.classList.add('is-tracked')
      cursor.classList.toggle('is-open-palm', nextGesture === 'open')
      cursor.classList.toggle('is-fist', nextGesture === 'fist')
    }

    const detectFrame = (time) => {
      const video = videoRef.current
      const recognizer = recognizerRef.current
      if (disposed || !video || !recognizer) return

      if (
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        time - lastDetectionTime >= DETECTION_INTERVAL
      ) {
        lastDetectionTime = time
        let result
        try {
          result = recognizer.recognizeForVideo(video, time)
        } catch (trackingError) {
          console.error('Hand tracking frame failed.', trackingError)
          setError(
            `手勢辨識中斷：${trackingError instanceof Error ? trackingError.message : String(trackingError)}`,
          )
          stopMedia()
          return
        }

        const landmarks = result.landmarks?.[0]
        const category = result.gestures?.[0]?.[0]
        const detectedGesture =
          category?.categoryName === 'Closed_Fist' &&
          category.score >= FIST_CONFIDENCE
            ? 'fist'
            : 'open'

        if (landmarks) {
          lastHandSeenTime = time
          const nextGesture = detectedGesture
          const palm = landmarks[9]
          const x = mapHandCoordinate(1 - palm.x, window.innerWidth)
          const y = Math.max(
            0,
            mapHandCoordinate(palm.y, window.innerHeight) - HAND_ANCHOR_OFFSET,
          )
          position = position
            ? {
                x: position.x * (1 - POSITION_SMOOTHING) +
                  x * POSITION_SMOOTHING,
                y: position.y * (1 - POSITION_SMOOTHING) +
                  y * POSITION_SMOOTHING,
              }
            : { x, y }

          updateCursor(position.x, position.y, nextGesture)
          const target = document.elementFromPoint(position.x, position.y)
          const wasFist = gestureRef.current === 'fist'
          let clicked = false

          if (nextGesture === 'fist' && !wasFist) {
            const lightboxCanvas =
              target instanceof HTMLCanvasElement &&
              target.closest('.mind-lightbox-content')

            if (lightboxCanvas) {
              pressedTarget = target
              pressPosition = { ...position }
              dispatch(target, 'pointerdown', position.x, position.y, 1)
              dispatch(target, 'mousedown', position.x, position.y, 1)
            } else {
              clicked = true
              clickAt(target, position.x, position.y)
            }
          }

          if (!clicked && (nextGesture !== 'fist' || pressedTarget)) {
            const eventTarget = pressedTarget || target
            const buttons = pressedTarget ? 1 : 0
            dispatch(eventTarget, 'pointermove', position.x, position.y, buttons)
            dispatch(eventTarget, 'mousemove', position.x, position.y, buttons)
          }

          if (nextGesture === 'open' && wasFist) {
            releasePointer(position.x, position.y, true)
          }
          setGestureState(nextGesture)
        } else if (time - lastHandSeenTime >= HAND_LOST_GRACE) {
          releasePointer(position?.x ?? 0, position?.y ?? 0)
          position = null
          setGestureState('none')
          if (cursorRef.current) {
            cursorRef.current.style.left = '50%'
            cursorRef.current.style.top = '50%'
            cursorRef.current.classList.remove(
              'is-tracked',
              'is-open-palm',
              'is-fist',
            )
          }
        }
      }

      frameRef.current = requestAnimationFrame(detectFrame)
    }

    const startMedia = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('需要使用 HTTPS 或 localhost 才能開啟攝影機。')
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
        })
        if (disposed) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }

        streamRef.current = stream
        const video = videoRef.current
        if (!video) throw new Error('找不到攝影機影像元件。')
        video.srcObject = stream
        await video.play()

        const { FilesetResolver, GestureRecognizer } = await import(
          '@mediapipe/tasks-vision'
        )
        const vision = await FilesetResolver.forVisionTasks(WASM_URL)
        if (disposed) return

        const recognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.3,
          minHandPresenceConfidence: 0.3,
          minTrackingConfidence: 0.3,
        })
        if (disposed) {
          recognizer.close()
          return
        }

        recognizerRef.current = recognizer
        frameRef.current = requestAnimationFrame(detectFrame)
      } catch (trackingError) {
        if (disposed) return
        console.error('Unable to start local hand tracking.', trackingError)
        stopMedia()
        setError(
          `無法開啟 Chrome 攝影機：${trackingError instanceof Error ? trackingError.message : String(trackingError)}`,
        )
      }
    }

    startupTimer = window.setTimeout(startMedia, 0)
    return () => {
      disposed = true
      window.clearTimeout(startupTimer)
      stopMedia()
      MOUSE_EVENTS.forEach((type) =>
        window.removeEventListener(type, blockNativeMouse, true),
      )
      document.body.classList.remove('mind-hand-mode')
    }
  }, [])

  const cursorNumber = gesture === 'fist' ? 3 : gesture === 'open' ? 2 : 1

  return (
    <>
      <video
        ref={videoRef}
        className="mind-hand-video"
        autoPlay
        muted
        playsInline
        aria-hidden="true"
      />
      <img
        ref={cursorRef}
        className="mind-hand-cursor"
        src={`${import.meta.env.BASE_URL}cursor/hand${cursorNumber}.svg`}
        alt=""
        aria-hidden="true"
        draggable="false"
      />
      {error && (
        <div className="mind-hand-error" role="alert">
          {error}
        </div>
      )}
    </>
  )
}
