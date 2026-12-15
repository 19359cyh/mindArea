import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import mindColors from '../json/mindColors.json'
import {
  getColoredMaterial,
  getGlbSnapshot,
  isCachedGeometry,
  isCachedMaterial,
  loadCachedModel,
  setGlbSnapshot,
} from '../js/glbModel'
import { addMindLights, applyMindRenderer } from '../js/threeLight'

export { getGlbSnapshot } from '../js/glbModel'

const HAND_POINTER_ID = -1

export function GlbViewer({
  src,
  fallback,
  alt,
  interactive = false,
  color = null,
  animated = true,
  snapshot = false,
  onSnapshot = null,
}) {
  const containerRef = useRef(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const sources = Array.isArray(src) ? src : [src]
  const sourcesKey = sources.join('|')
  const [isVisible, setIsVisible] = useState(interactive || snapshot)
  const [snapshotUrl, setSnapshotUrl] = useState(() =>
    snapshot ? getGlbSnapshot(sources, color) : null,
  )

  useEffect(() => {
    if (interactive || snapshot) return

    const container = containerRef.current
    if (!container) return

    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting),
      { rootMargin: snapshot ? '0px' : '150px 0px' },
    )
    observer.observe(container)
    return () => observer.disconnect()
  }, [interactive, snapshot])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !isVisible) return
    if (snapshot && snapshotUrl) {
      onSnapshot?.(snapshotUrl)
      return
    }
    const stableSources = sourcesKey ? sourcesKey.split('|') : []

    // 場景：包含所有 GLB 模型與光源
    const scene = new THREE.Scene()

    // 攝影機：35 度視角、近裁面 0.1、遠裁面 100
    // 初始位置在 (0, 1.5, 5)，由後面的尺寸計算更新成合適距離
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100)
    camera.position.set(0, 1.5, 5)

    // 渲染器：抗鋸齒、透明背景、支援 Android/iPhone 高解析度螢幕
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: snapshot,
    })
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, interactive ? 1.5 : 1),
    )
    applyMindRenderer(renderer, { shadow: interactive })
    renderer.domElement.setAttribute('aria-label', alt)
    container.appendChild(renderer.domElement)
    addMindLights(scene, {
      shadow: interactive,
      shadowMapSize: interactive ? 1024 : 256,
    })

    let modelGroup
    let pairPivot
    let animationFrame
    let disposed = false
    let controls
    let restorePointerCapture = () => {}

    if (interactive) {
      // OrbitControls：讓彈窗模型可由滑鼠或手機手指旋轉
      const dom = renderer.domElement
      const setPointerCapture = dom.setPointerCapture
      const releasePointerCapture = dom.releasePointerCapture
      // 合成手勢 pointer ID 不由瀏覽器建立，因此略過原生 pointer capture。
      dom.setPointerCapture = function (pointerId) {
        if (pointerId !== HAND_POINTER_ID) {
          return setPointerCapture.call(this, pointerId)
        }
      }
      dom.releasePointerCapture = function (pointerId) {
        if (pointerId !== HAND_POINTER_ID) {
          return releasePointerCapture.call(this, pointerId)
        }
      }
      restorePointerCapture = () => {
        // 還原原生方法，避免控制器卸載後影響渲染器。
        dom.setPointerCapture = setPointerCapture
        dom.releasePointerCapture = releasePointerCapture
      }

      controls = new OrbitControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.dampingFactor = 0.08
      controls.enablePan = false
      controls.enableZoom = false
      controls.minDistance = 1
      controls.maxDistance = 5
      controls.target.set(0, 0, 0)
      controls.update()
    }

    const resize = () => {
      const width = container.clientWidth
      const height = container.clientHeight
      if (!width || !height) return

      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      if (!animated) renderer.render(scene, camera)
    }

    Promise.all(
      stableSources.map((source) =>
        loadCachedModel(source).then((scene) => scene.clone(true)),
      ),
    )
      .then((models) => {
        if (disposed) return
        models.forEach((model, index) => {
          // GLB 子網格：設定投影與接受陰影
          model.traverse((object) => {
            if (!object.isMesh) return
            object.castShadow = interactive
            object.receiveShadow = false

            // 依 GLB 檔名名稱（例如 001.glb）查 JSON 顏色表
            const fileName = stableSources[index]
              ?.split(/[?#/]/)
              .filter(Boolean)
              .pop()
            const modelName = fileName?.replace(/\.[^/.]+$/, '')
            const mindColor = color ?? mindColors[modelName]

            // 未找到名稱或未傳 color 時，保留 GLB 原始材質與貼圖顏色
            if (mindColor) {
              const materials = Array.isArray(object.material)
                ? object.material
                : [object.material]
              const coloredMaterials = materials.map((material) =>
                getColoredMaterial(material, mindColor),
              )
              object.material = Array.isArray(object.material)
                ? coloredMaterials
                : coloredMaterials[0]
            }
          })
        })
        modelGroup = new THREE.Group()
        const maxModelDimension = Math.max(
          ...models.map((model) => {
            const size = new THREE.Box3()
              .setFromObject(model)
              .getSize(new THREE.Vector3())
            return Math.max(size.x, size.y, size.z)
          }),
        )
        //轉方向
        if (models.length === 2) {
          pairPivot = new THREE.Group()
          pairPivot.position.set(0, 0, 0)
          modelGroup.add(pairPivot)
        }

        const rowWidths = []
        let remainingModels = models.length
        let rowNumber = 0

        while (remainingModels > 0) {
          const modelsInRow = rowNumber % 2 === 0 ? 3 : 2
          const rowWidth = Math.min(modelsInRow, remainingModels)
          rowWidths.push(rowWidth)
          remainingModels -= rowWidth
          rowNumber += 1
        }

        models.forEach((model, index) => {
          let rowIndex = 0
          let columnIndex = index

          while (columnIndex >= rowWidths[rowIndex]) {
            columnIndex -= rowWidths[rowIndex]
            rowIndex += 1
          }

          const nominalModelsInRow = rowIndex % 2 === 0 ? 3 : 2
          const isOnlyTwoModels = models.length === 2
          const isOnlyOneModel = models.length === 1
          const rowOffset =
            (rowIndex - (rowWidths.length - 1) / 2) *
            maxModelDimension *
            0.65
          const isTwoModelRow =
            nominalModelsInRow === 2 && !isOnlyTwoModels
          const zOffset = isTwoModelRow && !isOnlyTwoModels
            ? (columnIndex === 0 ? -1 : 1) *
            maxModelDimension *
            0.65
            : (columnIndex - (nominalModelsInRow - 1) / 2) *
            maxModelDimension *
            0.65

          const zRotation = isOnlyOneModel
            ? 0
            : isOnlyTwoModels
              ? THREE.MathUtils.degToRad(columnIndex === 0 ? 45 : -45)
              : isTwoModelRow
                ? 0
                : THREE.MathUtils.degToRad(columnIndex * 90)
          const yRotation = isTwoModelRow && !isOnlyTwoModels
            ? THREE.MathUtils.degToRad(90)
            : 0

          model.position.y = isOnlyOneModel ? 0 : -rowOffset
          model.position.z = isOnlyOneModel ? 0 : zOffset
          model.rotation.z = zRotation
          model.rotation.y = yRotation
          if (pairPivot) {
            pairPivot.add(model)
          } else {
            modelGroup.add(model)
          }
        })

        if (pairPivot) {
          pairPivot.updateMatrixWorld(true)
          const pairBox = new THREE.Box3().setFromObject(pairPivot)
          const pairCenter = pairBox.getCenter(new THREE.Vector3())

          pairPivot.position.copy(pairCenter)
          pairPivot.children.forEach((model) => {
            model.position.sub(pairCenter)
          })
        }

        scene.add(modelGroup)

        const box = new THREE.Box3().setFromObject(modelGroup)
        const size = box.getSize(new THREE.Vector3())
        const center = box.getCenter(new THREE.Vector3())
        const horizontalFov = 2 * Math.atan(
          Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) *
          camera.aspect,
        )
        const fittingFov = Math.min(
          THREE.MathUtils.degToRad(camera.fov),
          horizontalFov,
        )
        const boxRadius = size.length() / 2
        const fitDistance = (boxRadius / Math.sin(fittingFov / 2)) * 1.18

        modelGroup.position.sub(center)
        camera.position.set(-fitDistance, fitDistance * 0.08, fitDistance)
        if (controls) {
          controls.minDistance = fitDistance * 0.65
          controls.maxDistance = fitDistance * 3
          controls.target.set(0, 0, 0)
          controls.update()
        }
        camera.lookAt(0, 0, 0)
        resize()
        if (snapshot) {
          const cachedSnapshot = getGlbSnapshot(sources, color)

          if (cachedSnapshot) {
            setSnapshotUrl(cachedSnapshot)
          } else {
            renderer.render(scene, camera)
            try {
              const url = renderer.domElement.toDataURL('image/png')
              setGlbSnapshot(sources, url, color)
              setSnapshotUrl(url)
              onSnapshot?.(url)
            } catch {
              setLoadFailed(true)
            } finally {
              renderer.dispose()
              const loseContext = renderer
                .getContext()
                .getExtension('WEBGL_lose_context')
              loseContext?.loseContext()
              renderer.domElement.remove()
            }
          }
        }
      })
      .catch(() => {
        if (!disposed) setLoadFailed(true)
      })

    const animate = () => {
      if (!interactive) {
        if (pairPivot) {
          pairPivot.rotation.y += 0.006
          pairPivot.rotation.z = THREE.MathUtils.degToRad(15)
        } else if (modelGroup) {
          modelGroup.rotation.y += 0.006
          modelGroup.rotation.z = THREE.MathUtils.degToRad(15)
        }
      }
      controls?.update()
      if (interactive || isVisible) renderer.render(scene, camera)
      animationFrame = requestAnimationFrame(animate)
    }

    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(container)
    resize()
    if (animated && !snapshot) animate()

    return () => {
      disposed = true
      cancelAnimationFrame(animationFrame)
      controls?.dispose()
      restorePointerCapture()
      resizeObserver.disconnect()
      renderer.dispose()
      if (!snapshot) {
        const loseContext = renderer
          .getContext()
          .getExtension('WEBGL_lose_context')
        loseContext?.loseContext()
      }
      renderer.domElement.remove()
      scene.traverse((object) => {
        if (object.geometry && !isCachedGeometry(object.geometry)) {
          object.geometry.dispose()
        }
        if (object.material) {
          const materials = Array.isArray(object.material)
            ? object.material
            : [object.material]
          materials.forEach((material) => {
            if (!isCachedMaterial(material)) material.dispose()
          })
        }
      })
    }
  }, [
    sourcesKey,
    alt,
    interactive,
    color,
    isVisible,
    animated,
    snapshot,
    snapshotUrl,
    onSnapshot,
  ])

  if (loadFailed && fallback) {
    return fallback
  }

  if (snapshot && snapshotUrl) {
    return (
      <img
        className="mind-glb-snapshot"
        src={snapshotUrl}
        alt={alt}
      />
    )
  }

  return (
    <div
      ref={containerRef}
      className="mind-glb"
      role="img"
      aria-label={alt}
    />
  )
}
