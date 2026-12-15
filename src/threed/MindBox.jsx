import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import * as CANNON from 'cannon-es'
import mindColors from '../json/mindColors.json'
import {
    getColoredMaterial,
    isCachedGeometry,
    isCachedMaterial,
    loadCachedModel,
} from '../js/glbModel'
import { addMindLights, applyMindRenderer } from '../js/threeLight'

// 多個 GLB 組成一個 Group
async function buildMindGroup(mind, sources, colorOverride = null, sizeMultiplier = 1) {
    const loadedModels = await Promise.all(
        sources.map((src) => loadCachedModel(src).then((s) => s.clone(true))),
    )

    loadedModels.forEach((model, index) => {
        const fileName = sources[index]?.split(/[?#/]/).filter(Boolean).pop()
        const modelName = fileName?.replace(/\.[^/.]+$/, '')
        const mindColor = colorOverride ?? mindColors[modelName]

        model.traverse((obj) => {
            if (!obj.isMesh) return
            obj.castShadow = true
            obj.receiveShadow = true
            if (mindColor) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
                const colored = mats.map((m) => getColoredMaterial(m, mindColor))
                obj.material = Array.isArray(obj.material) ? colored : colored[0]
            }
        })
    })

    const group = new THREE.Group()
    const maxDim = Math.max(
        ...loadedModels.map((m) => {
            const s = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3())
            return Math.max(s.x, s.y, s.z)
        }),
    )

    const rowWidths = []
    let rem = loadedModels.length
    let r = 0
    while (rem > 0) {
        const w = Math.min(r % 2 === 0 ? 3 : 2, rem)
        rowWidths.push(w)
        rem -= w
        r += 1
    }

    loadedModels.forEach((model, idx) => {
        let rowIdx = 0
        let colIdx = idx
        while (colIdx >= rowWidths[rowIdx]) {
            colIdx -= rowWidths[rowIdx]
            rowIdx += 1
        }
        const nominal = rowIdx % 2 === 0 ? 3 : 2
        const isOnlyTwo = loadedModels.length === 2
        const isOnlyOne = loadedModels.length === 1
        const rowOffset = (rowIdx - (rowWidths.length - 1) / 2) * maxDim * 0.65
        const isTwoRow = nominal === 2 && !isOnlyTwo
        const zOffset = isTwoRow
            ? (colIdx === 0 ? -1 : 1) * maxDim * 0.65
            : (colIdx - (nominal - 1) / 2) * maxDim * 0.65

        model.position.y = isOnlyOne ? 0 : -rowOffset
        model.position.z = isOnlyOne ? 0 : zOffset
        model.rotation.z = isOnlyOne
            ? 0
            : isOnlyTwo
                ? THREE.MathUtils.degToRad(colIdx === 0 ? 45 : -45)
                : isTwoRow
                    ? 0
                    : THREE.MathUtils.degToRad(colIdx * 90)
        model.rotation.y = isTwoRow ? THREE.MathUtils.degToRad(90) : 0
        group.add(model)
    })

    // 正規化大小與中心點，讓碰撞體積一致
    const box = new THREE.Box3().setFromObject(group)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const maxExtent = Math.max(size.x, size.y, size.z) || 1
    const targetDiameter = 2.2 * sizeMultiplier // 單一 Mind 的視覺直徑
    const normalizeScale = targetDiameter / maxExtent

    group.children.forEach((child) => child.position.sub(center))
    group.scale.setScalar(normalizeScale)

    // 包一層外殼 normalizeScale
    const wrapper = new THREE.Group()
    wrapper.add(group)

    wrapper.userData.mind = mind
    wrapper.userData.radius = targetDiameter * 0.3
    return wrapper
}

export function HourglassMindBox({
    minds,
    resolveModels,
    onSelect,
    enableMindDragging = false,
}) {
    const containerRef = useRef(null)
    const syncMindsRef = useRef(null)
    const onSelectRef = useRef(onSelect)
    const resolveModelsRef = useRef(resolveModels)

    onSelectRef.current = onSelect
    resolveModelsRef.current = resolveModels

    useEffect(() => {
        const container = containerRef.current
        if (!container) return

        // 1. Three.js 場景、相機與單一渲染器
        const scene = new THREE.Scene()
        const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
        camera.position.set(0, 1, 17.5)
        camera.lookAt(0, 0.5, 0)

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
        applyMindRenderer(renderer, { shadow: true })
        container.appendChild(renderer.domElement)
        addMindLights(scene, {
            shadow: true,
            shadowMapSize: 1024,
        })

        //暈光
        // 建立柔光徑向漸層光暈（中心亮金黃 -> 外圍完全透明）
        const haloCanvas = document.createElement('canvas')
        haloCanvas.width = 256
        haloCanvas.height = 256
        const hCtx = haloCanvas.getContext('2d')
        const grad = hCtx.createRadialGradient(128, 128, 10, 128, 128, 128)
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)')
        grad.addColorStop(0.4, 'rgba(255, 255, 255, 0.45)')
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
        hCtx.fillStyle = grad
        hCtx.fillRect(0, 0, 256, 256)

        const haloTexture = new THREE.CanvasTexture(haloCanvas)
        const hoverHalo = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: haloTexture,
                transparent: true,
                blending: THREE.AdditiveBlending, // 疊加發光混合模式
                depthWrite: false,                // 不遮擋後方模型
                opacity: 0,
            }),
        )
        hoverHalo.scale.set(4.2, 4.2, 1) // 光暈擴散半徑
        hoverHalo.visible = false
        scene.add(hoverHalo)

        // 2. Cannon-es 物理
        const world = new CANNON.World({
            gravity: new CANNON.Vec3(0, -15, 0), //重力
        })
        world.allowSleep = true // 堆疊穩定後自動休眠

        const defaultMat = new CANNON.Material('mindMat')
        const contactMat = new CANNON.ContactMaterial(defaultMat, defaultMat, {
            friction: 0.45,
            restitution: 0.05,
        })
        world.addContactMaterial(contactMat)

        // Mind 與沙漏壁都採低反彈，避免碰撞後被彈飛。
        const wallMat = new CANNON.Material('wallMat')
        world.addContactMaterial(
            new CANNON.ContactMaterial(defaultMat, wallMat, {
                friction: 0.45,
                restitution: 0.05,
            }),
        )

        const handMat = new CANNON.Material('handMat')
        world.addContactMaterial(
            new CANNON.ContactMaterial(defaultMat, handMat, {
                friction: 0.2,
                restitution: 0.03,
            }),
        )

        // 隱形沙漏底部與四周斜壁
        const addStaticWall = (pos, euler) => {
            const body = new CANNON.Body({ mass: 0, material: wallMat })
            body.addShape(new CANNON.Plane())
            body.position.set(...pos)
            body.quaternion.setFromEuler(...euler)
            world.addBody(body)
            return body
        }
        // 底部承接面
        addStaticWall([0, -5, 0], [-Math.PI / 2, 0, 0])
        // 左側沙漏斜壁（向外傾斜約 20 度，形成沙漏下半部漏斗）
        const leftSideWall = addStaticWall(
            [-7.6, 0, 0],
            [0, Math.PI / 2 - 0.34, 0],
        )
        // 右側沙漏斜壁
        const rightSideWall = addStaticWall(
            [7.6, 0, 0],
            [0, -Math.PI / 2 + 0.34, 0],
        )
        // 前後玻璃擋板（限制堆疊厚度，避免模型前後散開互相遮擋太多）
        addStaticWall([0, 0, 1.1], [0, Math.PI, 0])
        addStaticWall([0, 0, -1.1], [0, 0, 0])

        const handBody = enableMindDragging
            ? new CANNON.Body({
                mass: 0,
                type: CANNON.Body.KINEMATIC,
                material: handMat,
            })
            : null
        if (handBody) {
            handBody.addShape(new CANNON.Sphere(0.2))
            handBody.collisionResponse = false
            world.addBody(handBody)
        }

        // 狀態表：管理目前畫面上的模型實體與泡泡破裂粒子
        const activeEntities = new Map() // id -> { mind, mesh, body, state, popProgress }
        const particles = []
        const particleGeo = new THREE.SphereGeometry(0.08, 8, 8)
        const particleMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.85,
        })

        // 泡泡破裂時粒子
        const spawnBubbleParticles = (origin) => {
            for (let i = 0; i < 14; i++) {
                const pMesh = new THREE.Mesh(particleGeo, particleMat.clone())
                pMesh.position.copy(origin)
                const theta = Math.random() * Math.PI * 2
                const phi = Math.random() * Math.PI
                const speed = 2.2 + Math.random() * 2.8
                const velocity = new THREE.Vector3(
                    Math.sin(phi) * Math.cos(theta) * speed,
                    Math.cos(phi) * speed + 1.2,
                    Math.sin(phi) * Math.sin(theta) * speed,
                )
                scene.add(pMesh)
                particles.push({ mesh: pMesh, velocity, life: 1.0 })
            }
        }

        // 觸發最舊 Mind 泡泡破裂並移除
        const triggerBubblePop = (id) => {
            const entity = activeEntities.get(id)
            if (!entity || entity.state === 'popping') return

            if (!entity.mesh || !entity.body) {
                activeEntities.delete(id)
                return
            }

            entity.state = 'popping'
            entity.popProgress = 0
            // 立刻移除物理碰撞體，避免膨脹時擠飛其他模型
            world.removeBody(entity.body)

            // 複製獨立透明材質準備做淡出
            entity.mesh.traverse((obj) => {
                if (obj.isMesh && obj.material) {
                    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
                    const cloned = mats.map((m) => {
                        const c = m.clone()
                        c.transparent = true
                        return c
                    })
                    obj.material = Array.isArray(obj.material) ? cloned : cloned[0]
                }
            })
        }

        // 同步 React 傳入的最新 mainMinds
        let isFirstBatch = true
        syncMindsRef.current = async (nextMinds) => {
            const nextIds = new Set(nextMinds.map((m) => m.id))

            // 1. 找出被擠出前 x 名的舊 Mind -> 觸發泡泡破掉進圖鑑
            for (const [id] of activeEntities.entries()) {
                if (!nextIds.has(id)) {
                    triggerBubblePop(id)
                }
            }

            // 2. 找出新進來的 Mind -> 從沙漏頂端依序掉落
            // 初次載入時從最舊排到最新依序落下，形成自然堆疊層次
            const incoming = [...nextMinds]
                .reverse()
                .filter((m) => !activeEntities.has(m.id))

            for (let i = 0; i < incoming.length; i++) {
                const item = incoming[i]
                const sources = resolveModelsRef.current(item)
                if (!sources?.length) continue

                // 先佔位避免重複載入
                const loadingEntity = { state: 'loading' }
                activeEntities.set(item.id, loadingEntity)

                try {
                    const mindScale = Number.parseFloat(
                        getComputedStyle(container).getPropertyValue(
                            '--hourglass-mind-scale',
                        ),
                    )
                    const wrapper = await buildMindGroup(
                        item,
                        sources,
                        null,
                        mindScale,
                    )
                    // 若載入期間已被擠出則直接略過
                    if (activeEntities.get(item.id) !== loadingEntity) continue

                    const radius = wrapper.userData.radius
                    const body = new CANNON.Body({
                        mass: 1.2,
                        material: defaultMat,
                        shape: new CANNON.Sphere(radius),
                        // 碰撞後較快消散速度，避免模型持續滑動或旋轉。
                        linearDamping: 0.55,
                        angularDamping: 0.55,
                        sleepSpeedLimit: 0.15,
                        sleepTimeLimit: 0.8,
                    })

                    // 沙漏落點：正中央上方，加上微小水平偏移讓堆疊更像沙漏自然滾落
                    const jitterX = (Math.random() - 0.5) * 3.0
                    const jitterZ = (Math.random() - 0.5) * 1.8
                    const spawnY = isFirstBatch ? 3.5 + (i % 6) * 0.9 + Math.floor(i / 6) * 1.1 : 3.8
                    body.position.set(jitterX, spawnY, jitterZ)
                    body.quaternion.setFromEuler(
                        Math.random() * Math.PI,
                        Math.random() * Math.PI,
                        Math.random() * Math.PI,
                    )

                    if (!isFirstBatch) {
                        wrapper.position.set(-8, spawnY, jitterZ)
                        wrapper.rotation.set(0, 0, -0.45)
                        scene.add(wrapper)

                        activeEntities.set(item.id, {
                            mind: item,
                            mesh: wrapper,
                            body,
                            targetPos: new THREE.Vector3(jitterX, spawnY, jitterZ),
                            state: 'entering',
                            enterTime: 0,
                            popProgress: 0,
                        })
                    } else {

                        wrapper.position.copy(body.position)
                        wrapper.quaternion.copy(body.quaternion)

                        world.addBody(body)
                        scene.add(wrapper)

                        activeEntities.set(item.id, {
                            mind: item,
                            mesh: wrapper,
                            body,
                            state: 'active',
                            popProgress: 0,
                        })
                    }
                } catch (err) {
                    console.error('Failed to load mind model in hourglass:', err)
                    activeEntities.delete(item.id)
                }
            }
            isFirstBatch = false
        }

        // 3. 點擊與 Hover 互動
        const raycaster = new THREE.Raycaster()
        const pointer = new THREE.Vector2()
        let hoveredWrapper = null
        let pointerDownPos = { x: 0, y: 0 }
        let pressedEntity = null
        let isDraggingEntity = false
        const dragPlane = new THREE.Plane()
        const dragOffset = new THREE.Vector3()
        const dragPoint = new THREE.Vector3()
        const handPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
        const handPoint = new THREE.Vector3()
        let lastHandMoveTime = 0
        let handInteractionUntil = 0

        const setRayFromPointer = (clientX, clientY) => {
            const rect = renderer.domElement.getBoundingClientRect()
            pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
            pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
            raycaster.setFromCamera(pointer, camera)
        }

        const getHitWrapper = (clientX, clientY) => {
            setRayFromPointer(clientX, clientY)
            const activeMeshes = []
            activeEntities.forEach((ent) => {
                if (
                    (ent.state === 'active' || ent.state === 'entering') &&
                    ent.mesh
                ) {
                    activeMeshes.push(ent.mesh)
                }
            })

            const hits = raycaster.intersectObjects(activeMeshes, true)
            if (!hits.length) return null

            let target = hits[0].object
            while (target && !target.userData?.mind) {
                target = target.parent
            }
            return target || null
        }
        //自發光
        const setWrapperEmissive = (wrapper, isHovered) => {
            if (!wrapper) return
            wrapper.traverse((obj) => {
                if (!obj.isMesh || !obj.material) return

                if (isHovered) {
                    // 第一次 Hover 時先備份原始共用材質，並克隆獨立材質來加自發光
                    if (!obj.userData.origMaterial) {
                        obj.userData.origMaterial = obj.material
                        const mats = Array.isArray(obj.material)
                            ? obj.material
                            : [obj.material]
                        const cloned = mats.map((m) => m.clone())
                        obj.material = Array.isArray(obj.material) ? cloned : cloned[0]
                    }

                    const activeMats = Array.isArray(obj.material)
                        ? obj.material
                        : [obj.material]
                    activeMats.forEach((m) => {
                        if (m.emissive) {
                            m.emissive.setHex(0xffffff) // 自發光顏色
                            m.emissiveIntensity = 0.32  // 自發光強度
                        }
                    })
                } else if (obj.userData.origMaterial) {
                    // 滑鼠移開時，釋放克隆材質並還原回原本的共用材質
                    const clonedMats = Array.isArray(obj.material)
                        ? obj.material
                        : [obj.material]
                    clonedMats.forEach((m) => m.dispose())
                    obj.material = obj.userData.origMaterial
                    delete obj.userData.origMaterial
                }
            })
        }

        const handlePointerMove = (e) => {
            if (handBody && e.buttons === 0) {
                setRayFromPointer(e.clientX, e.clientY)
                const point = raycaster.ray.intersectPlane(handPlane, handPoint)
                if (point) {
                    const now = performance.now()
                    const dx = point.x - handBody.position.x
                    const dy = point.y - handBody.position.y
                    const dz = point.z - handBody.position.z
                    const movedDistance = Math.hypot(dx, dy, dz)
                    if (lastHandMoveTime) {
                        const elapsed = Math.max(
                            (now - lastHandMoveTime) / 1000,
                            1 / 120,
                        )
                        handBody.velocity.set(
                            dx / elapsed,
                            dy / elapsed,
                            dz / elapsed,
                        )
                        const speed = handBody.velocity.length()
                        // 限制手勢推動速度，避免快速移動時把 Mind 撞飛。
                        if (speed > 1.5) handBody.velocity.scale(1.5 / speed)
                        if (movedDistance > 0.015) {
                            handInteractionUntil = now + 80
                            handBody.wakeUp()
                        } else {
                            handBody.velocity.set(0, 0, 0)
                        }
                    } else {
                        handBody.velocity.set(0, 0, 0)
                        handInteractionUntil = 0
                    }
                    handBody.position.set(point.x, point.y, point.z)
                    handBody.aabbNeedsUpdate = true
                    handBody.collisionResponse = now <= handInteractionUntil
                    lastHandMoveTime = now
                }
            }

            if (pressedEntity?.state === 'dragging') {
                const distance = Math.hypot(
                    e.clientX - pointerDownPos.x,
                    e.clientY - pointerDownPos.y,
                )
                if (distance > 1.2) isDraggingEntity = true

                if (isDraggingEntity) {
                    setRayFromPointer(e.clientX, e.clientY)
                    const point = raycaster.ray.intersectPlane(
                        dragPlane,
                        dragPoint,
                    )
                    if (point) {
                        pressedEntity.mesh.position
                            .copy(point)
                            .add(dragOffset)
                        pressedEntity.body.position.copy(
                            pressedEntity.mesh.position,
                        )
                        pressedEntity.body.velocity.set(0, 0, 0)
                    }
                }
            }

            const hit = getHitWrapper(e.clientX, e.clientY)
            if (hoveredWrapper !== hit) {
                setWrapperEmissive(hoveredWrapper, false) // 關閉發光
                hoveredWrapper = hit
                setWrapperEmissive(hoveredWrapper, true)  // 開啟發光
                renderer.domElement.style.cursor = hit ? 'pointer' : 'default'
                container.classList.toggle('is-hovering', Boolean(hit))
            }
        }

        const handlePointerDown = (e) => {
            pointerDownPos = { x: e.clientX, y: e.clientY }
            if (handBody) {
                handBody.collisionResponse = false
                handBody.velocity.set(0, 0, 0)
                handInteractionUntil = 0
                lastHandMoveTime = 0
            }
            if (!enableMindDragging || !e.isTrusted) return

            const hit = getHitWrapper(e.clientX, e.clientY)
            if (!hit) return

            const entity = [...activeEntities.values()].find(
                (candidate) => candidate.mesh === hit,
            )
            if (!entity || entity.state !== 'active') return

            pressedEntity = entity
            isDraggingEntity = false
            entity.state = 'dragging'
            world.removeBody(entity.body)
            dragPlane.setFromNormalAndCoplanarPoint(
                new THREE.Vector3(0, 0, 1),
                entity.mesh.position,
            )
            setRayFromPointer(e.clientX, e.clientY)
            const point = raycaster.ray.intersectPlane(dragPlane, dragPoint)
            if (point) dragOffset.copy(entity.mesh.position).sub(point)

            if (e.isTrusted && dom.setPointerCapture) {
                dom.setPointerCapture(e.pointerId)
            }
        }

        const handlePointerUp = () => {
            if (pressedEntity?.state === 'dragging') {
                pressedEntity.body.position.copy(pressedEntity.mesh.position)
                pressedEntity.body.quaternion.copy(pressedEntity.mesh.quaternion)
                pressedEntity.body.velocity.set(0, 0, 0)
                pressedEntity.body.angularVelocity.set(0, 0, 0)
                pressedEntity.body.wakeUp()
                world.addBody(pressedEntity.body)
                pressedEntity.state = 'active'
            }
            pressedEntity = null
            isDraggingEntity = false
        }

        const handleClick = (e) => {
            const dist = Math.hypot(
                e.clientX - pointerDownPos.x,
                e.clientY - pointerDownPos.y,
            )
            if (dist > 6) return
            const hit = getHitWrapper(e.clientX, e.clientY)
            if (hit?.userData?.mind) {
                e.stopPropagation()
                onSelectRef.current?.(hit.userData.mind)
            }
        }

        const dom = renderer.domElement
        dom.addEventListener('pointermove', handlePointerMove)
        dom.addEventListener('pointerdown', handlePointerDown)
        dom.addEventListener('pointerup', handlePointerUp)
        dom.addEventListener('pointercancel', handlePointerUp)
        dom.addEventListener('click', handleClick)

        // 4. RWD 尺寸自適應
        const resize = () => {
            const width = container.clientWidth
            const height = container.clientHeight
            if (!width || !height) return
            renderer.setSize(width, height, false)
            camera.aspect = width / height
            camera.updateProjectionMatrix()

            const wallHalfWidth = Number.parseFloat(
                getComputedStyle(container).getPropertyValue(
                    '--hourglass-wall-half-width',
                ),
            )
            leftSideWall.position.x = -wallHalfWidth
            rightSideWall.position.x = wallHalfWidth
            leftSideWall.aabbNeedsUpdate = true
            rightSideWall.aabbNeedsUpdate = true
        }
        const resizeObserver = new ResizeObserver(resize)
        resizeObserver.observe(container)
        resize()

        // 5. 主動畫迴圈
        let lastTime = performance.now()
        let rafId

        const animate = (now) => {
            rafId = requestAnimationFrame(animate)
            const dt = Math.min((now - lastTime) / 1000, 0.05)
            lastTime = now

            if (handBody && now > handInteractionUntil) {
                handBody.collisionResponse = false
                handBody.velocity.set(0, 0, 0)
            }
            world.step(1 / 60, dt, 3)

            for (const [id, ent] of activeEntities.entries()) {
                if (ent.state === 'entering') {
                    ent.enterTime += dt
                    const t = ent.enterTime

                    if (t < 0.45) {
                        // 第一段：lightSpeedInLeft（從左側高速衝入並煞車回正）
                        const p = t / 0.45
                        const easeOut = 1 - Math.pow(1 - p, 3)
                        ent.mesh.position.x = THREE.MathUtils.lerp(-2, ent.targetPos.x, easeOut)
                        ent.mesh.position.y = ent.targetPos.y
                        ent.mesh.position.z = ent.targetPos.z

                        // 煞車過衝傾角（-0.45 -> +0.18 -> 0）
                        const skew =
                            p < 0.8
                                ? THREE.MathUtils.lerp(-0.45, 0.18, p / 0.7)
                                : THREE.MathUtils.lerp(0.18, 0, (p - 0.7) / 0.3)
                        ent.mesh.rotation.set(0, Math.PI / 2, skew)
                    } else if (t < 0.95) {
                        // 第二段：rubberBand（橡皮筋 Q 彈震動）
                        const p = (t - 0.45) / 0.5
                        ent.mesh.position.copy(ent.targetPos)

                        const damp = Math.exp(-4.5 * p)
                        const wave = Math.sin(p * Math.PI * 4) * 0.32 * damp
                        ent.mesh.scale.set(1 + wave, 1 - wave * 0.85, 1 + wave * 0.5)
                    } else {
                        // 動畫結束 -> 恢復正常比例，交給物理引擎掉落堆疊
                        ent.mesh.scale.set(1, 1, 1)
                        ent.mesh.position.copy(ent.targetPos)
                        ent.body.position.copy(ent.targetPos)
                        ent.body.quaternion.copy(ent.mesh.quaternion)
                        world.addBody(ent.body)
                        ent.state = 'active'
                    }
                } else if (ent.state === 'active') {
                    ent.mesh.position.copy(ent.body.position)
                    ent.mesh.quaternion.copy(ent.body.quaternion)

                    // Hover 時微幅放大提示可點擊
                    const targetScale = hoveredWrapper === ent.mesh ? 1.2 : 1.0
                    ent.mesh.scale.lerp(
                        new THREE.Vector3(targetScale, targetScale, targetScale),
                        0.15,
                    )
                } else if (ent.state === 'popping') {
                    ent.popProgress += dt / 0.5 // 0.5 秒完成泡泡膨脹破裂
                    const t = Math.min(ent.popProgress, 1)

                    // 前 70% 快速膨脹像泡泡撐大，最後 30% 瞬間破裂噴出粒子
                    const popScale = t < 0.7 ? 1 + t * 0.65 : 1.45 + (t - 0.7) * 1.2
                    ent.mesh.scale.setScalar(popScale)

                    const opacity = Math.max(0, 1 - Math.pow(t, 1.8))
                    ent.mesh.traverse((obj) => {
                        if (obj.isMesh && obj.material) {
                            const mats = Array.isArray(obj.material)
                                ? obj.material
                                : [obj.material]
                            mats.forEach((m) => {
                                m.opacity = opacity
                            })
                        }
                    })

                    if (t >= 0.75 && !ent.particlesSpawned) {
                        ent.particlesSpawned = true
                        spawnBubbleParticles(ent.mesh.position)
                    }

                    if (t >= 1) {
                        scene.remove(ent.mesh)
                        ent.mesh.traverse((obj) => {
                            if (obj.geometry && !isCachedGeometry(obj.geometry)) {
                                obj.geometry.dispose()
                            }
                            if (obj.material) {
                                const mats = Array.isArray(obj.material)
                                    ? obj.material
                                    : [obj.material]
                                mats.forEach((m) => {
                                    if (!isCachedMaterial(m)) m.dispose()
                                })
                            }
                        })
                        activeEntities.delete(id)
                    }
                }
            }

            // 更新泡泡粒子
            for (let i = particles.length - 1; i >= 0; i--) {
                const p = particles[i]
                p.life -= dt * 2.2
                p.velocity.y -= 6.5 * dt
                p.mesh.position.addScaledVector(p.velocity, dt)
                p.mesh.scale.setScalar(Math.max(0.01, p.life))
                p.mesh.material.opacity = Math.max(0, p.life)

                if (p.life <= 0) {
                    scene.remove(p.mesh)
                    p.mesh.material.dispose()
                    particles.splice(i, 1)
                }
            }
            // 自發光光暈
            if (hoveredWrapper) {
                hoverHalo.visible = true
                hoverHalo.position.copy(hoveredWrapper.position)
                hoverHalo.material.opacity = THREE.MathUtils.lerp(
                    hoverHalo.material.opacity,
                    0.9,
                    0.18,
                )
                const pulse = 4.2 + Math.sin(now * 0.006) * 0.25
                hoverHalo.scale.set(pulse, pulse, 1)
            } else if (hoverHalo.visible) {
                hoverHalo.material.opacity = THREE.MathUtils.lerp(
                    hoverHalo.material.opacity,
                    0,
                    0.2,
                )
                if (hoverHalo.material.opacity < 0.02) {
                    hoverHalo.visible = false
                }
            }

            renderer.render(scene, camera)
        }

        rafId = requestAnimationFrame(animate)
        syncMindsRef.current(minds)

        return () => {
            cancelAnimationFrame(rafId)
            resizeObserver.disconnect()
            if (handBody) world.removeBody(handBody)
            dom.removeEventListener('pointermove', handlePointerMove)
            dom.removeEventListener('pointerdown', handlePointerDown)
            dom.removeEventListener('pointerup', handlePointerUp)
            dom.removeEventListener('pointercancel', handlePointerUp)
            dom.removeEventListener('click', handleClick)
            particleGeo.dispose()
            particleMat.dispose()
            renderer.dispose()
            renderer.getContext().getExtension('WEBGL_lose_context')?.loseContext()
            dom.remove()
        }
    }, [enableMindDragging])

    // 當主畫面最多 x 筆資料更新時，通知 3D 場景執行掉落或泡泡破裂
    useEffect(() => {
        syncMindsRef.current?.(minds)
    }, [minds])

    return (
        <div
            ref={containerRef}
            className="mind-hourglass-box"
            aria-label="Mind主畫面"
        >
            <div className="mind-hourglass-shape" aria-hidden="true">
                <img
                    className="mind-hourglass-texture"
                    src={`${import.meta.env.BASE_URL}bag.svg`}
                    alt=""
                    draggable="false"
                />
            </div>
        </div>
    )
}