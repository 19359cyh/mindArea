export function createReceiptPaperBackground() {
  const rand = (min, max) => Math.random() * (max - min) + min
  const corners = [
    { position: 'top left', direction: 'to bottom right', clip: (size) => `polygon(${size}% 0, 100% 0, 100% 100%, 0 100%, 0 ${size}%)` },
    { position: 'top right', direction: 'to bottom left', clip: (size) => `polygon(0 0, ${100 - size}% 0, 100% ${size}%, 100% 100%, 0 100%)` },
    { position: 'bottom left', direction: 'to top right', clip: (size) => `polygon(0 0, 100% 0, 100% 100%, ${size}% 100%, 0 ${100 - size}%)` },
    { position: 'bottom right', direction: 'to top left', clip: (size) => `polygon(0 0, 100% 0, 100% ${100 - size}%, ${100 - size}% 100%, 0 100%)` },
  ]
  const corner = corners[Math.floor(rand(0, corners.length))]
  const cornerSize = rand(2, 8)

  const folds = Array.from({ length: 8 }, () => {
    const position = rand(8, 92)
    const severity = Math.random()
    const angle = Math.random() < 0.7 ? rand(25, 85) : rand(125, 175)
    const spread = rand(7, 13)
    const shadow = 0.03 + severity * 0.063
    const highlight = 0.08 + severity * 0.28

    return `linear-gradient(${angle}deg, transparent ${position - spread}%, rgba(0,0,0,${shadow * 0.35}) ${position - spread * 0.35}%, rgba(0,0,0,${shadow}) ${position}%, rgba(255,255,255,${highlight}) ${position + spread * 0.25}%, transparent ${position + spread}%)`
  })
  const wrinkles = Array.from({ length: 8 }, () => {
    const x = rand(5, 95)
    const y = rand(5, 95)
    const size = rand(16, 40)

    return `radial-gradient(ellipse at ${x}% ${y}%, rgba(50,40,20,0.028), rgba(255,255,255,0.1) ${size * 0.45}%, transparent ${size}%)`
  })

  const images = [
    `linear-gradient(${corner.direction}, transparent 40%, rgba(0,0,0,0.07) 49%, rgba(255,255,255,0.18) 53%, transparent 62%)`,
    `linear-gradient(${corner.direction}, transparent 50%, #ebebeb 50%, #f2f2f2 78%, #e1e1e1 100%)`,
    ...folds,
    ...wrinkles,
  ]
  const cornerPosition = corner.position

  return {
    image: images.join(', '),
    position: [cornerPosition, cornerPosition, ...images.slice(2).map(() => '0 0')].join(', '),
    size: [`${cornerSize}% ${cornerSize}%`, `${cornerSize}% ${cornerSize}%`, ...images.slice(2).map(() => 'auto')].join(', '),
    repeat: ['no-repeat', 'no-repeat', ...images.slice(2).map(() => 'repeat')].join(', '),
    clipPath: corner.clip(cornerSize),
    cutout: { corner: corner.position, size: cornerSize },
    filter: 'drop-shadow(0 3px 12px rgba(0,0,0,0.4))',
  }
}
