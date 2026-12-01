import * as THREE from 'three'

export function applyMindRenderer(renderer, { shadow = false } = {}) {
  renderer.outputColorSpace = THREE.SRGBColorSpace

  // 色調映射：ACES 讓亮部與暗部更柔和；數值越高畫面越亮
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.78

  // 陰影：開啟並使用柔邊 PCF 陰影
  renderer.shadowMap.enabled = shadow
  renderer.shadowMap.type = THREE.PCFShadowMap
}

// 三盞燈光並加入場景
export function addMindLights(scene, { shadow = false, shadowMapSize = 1024 } = {}) {
  // 主光：控制主要亮面與陰影方向
  const keyLight = new THREE.DirectionalLight(0xffffff, 3.5)
  keyLight.position.set(-4, 7, 4)
  keyLight.castShadow = shadow
  keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize)

  keyLight.shadow.bias = -0.0005
  keyLight.shadow.normalBias = 0.02

  keyLight.shadow.camera.near = 0.1
  keyLight.shadow.camera.far = 100
  keyLight.shadow.camera.left = -20
  keyLight.shadow.camera.right = 20
  keyLight.shadow.camera.top = 20
  keyLight.shadow.camera.bottom = -20
  scene.add(keyLight)

  // 輪廓光：補強模型背面邊緣，讓外型更有立體感
  const rimLight = new THREE.DirectionalLight(0xffffff, 2.6)
  rimLight.position.set(-3, 2, -2)
  scene.add(rimLight)

  // 補光：補亮較暗區域；可以用來控制暗部偏色
  const fillLight = new THREE.DirectionalLight(0xff8000, 1.9)
  fillLight.position.set(8, -5, 8)
  scene.add(fillLight)

  return { keyLight, rimLight, fillLight }
}