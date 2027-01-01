import { forwardRef, useMemo } from 'react'
import { createReceiptPaperBackground } from '../js/receiptPaperBackground'

export const ReceiptPaper = forwardRef(function ReceiptPaper(
  { children, className = '', paperBackground, ...props },
  ref,
) {
  const generatedBackground = useMemo(createReceiptPaperBackground, [])
  const activeBackground = paperBackground ?? generatedBackground

  return (
    <article
      ref={ref}
      className={className}
      data-fold-corner={activeBackground.cutout?.corner}
      data-fold-size={activeBackground.cutout?.size}
      style={{
        position: 'relative',
        backgroundColor: '#f6f6f6',
        backgroundImage: activeBackground.image,
        backgroundPosition: activeBackground.position,
        backgroundSize: activeBackground.size,
        backgroundRepeat: activeBackground.repeat,
        clipPath: activeBackground.clipPath,
        overflow: 'hidden',
      }}
      {...props}
    >
      <div style={{ position: 'relative', zIndex: 1 }}>{children}</div>
    </article>
  )
})
