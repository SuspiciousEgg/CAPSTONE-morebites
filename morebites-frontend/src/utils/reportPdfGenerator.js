import { formatManilaDate, formatManilaDateTime } from './manilaTime.js'

// Standard Adobe Helvetica (Type 1) character widths (in 1/1000 em) for ASCII 32..126
const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]

// Standard Adobe Helvetica-Bold (Type 1) character widths (in 1/1000 em) for ASCII 32..126
const HELVETICA_BOLD_WIDTHS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
]

const COLORS = {
  navy: [0.059, 0.118, 0.212],      // #0F1E36 institutional header navy
  ink: [0.059, 0.090, 0.165],       // #0F172A deep slate ink
  body: [0.180, 0.220, 0.282],      // #2E3848 primary body text
  muted: [0.392, 0.455, 0.545],     // #64748B secondary muted text
  subtle: [0.580, 0.639, 0.722],    // #94A3B8 footer/hint text
  white: [1, 1, 1],
  orange: [0.976, 0.439, 0.0],      // #F97000 MoreBites orange
  orangeDark: [0.761, 0.255, 0.047],// #C2410C brand sub-accent
  warmTint: [1.0, 0.969, 0.929],    // #FFF7ED grand total row tint
  surface: [0.973, 0.980, 0.988],   // #F8FAFC KPI card / info label surface
  zebra: [0.984, 0.988, 0.992],     // #FBFCFD alternating row tint
  border: [0.800, 0.835, 0.882],    // #CBD5E1 primary structural border
  rowRule: [0.886, 0.910, 0.941],   // #E2E8F0 subtle inner table border
  greenBg: [0.863, 0.988, 0.906],   // #DCFCE7
  greenText: [0.082, 0.502, 0.239], // #15803D
  amberBg: [0.996, 0.953, 0.780],   // #FEF3C7
  amberText: [0.706, 0.325, 0.035], // #B45309
  redBg: [0.996, 0.886, 0.886],     // #FEE2E2
  redText: [0.725, 0.110, 0.110],   // #B91C1C
  blueBg: [0.859, 0.918, 0.996],    // #DBEAFE
  blueText: [0.114, 0.306, 0.847],  // #1D4ED8
  grayBg: [0.945, 0.961, 0.976],    // #F1F5F9
  grayText: [0.278, 0.333, 0.412],  // #475569
}

// Type 3 vector glyph for Philippine Peso (₱):
// Cap-height 700, dual horizontal crossbars cutting cleanly across the P bowl
const PESO_CHAR_PROC = [
  '600 0 0 -100 600 800 d1',
  '62 w 1 J 1 j',
  '125 0 m 125 700 l S',
  '125 700 m 345 700 445 630 445 510 c 445 390 345 320 125 320 c S',
  '45 555 m 495 555 l S',
  '45 445 m 495 445 l S',
].join('\n')

// Adobe UCS ToUnicode CMap mapping 0x80 (\200) -> U+20B1 (₱)
const PESO_TO_UNICODE_CMAP = [
  '/CIDInit /ProcSet findresource begin',
  '12 dict begin',
  'begincmap',
  '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
  '/CMapName /MoreBites-Peso-ToUnicode def',
  '/CMapType 2 def',
  '1 begincodespacerange',
  '<00> <FF>',
  'endcodespacerange',
  '1 beginbfrange',
  '<80> <80> <20B1>',
  'endbfrange',
  'endcmap',
  'CMapName currentdict /CMap defineresource pop',
  'end',
  'end',
].join('\n')

export function formatPdfPeso(amount) {
  const num = Number(amount || 0)
  if (!Number.isFinite(num)) return '₱0.00'
  const sign = num < 0 ? '-' : ''
  return `${sign}₱${Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function sanitizePdfText(val) {
  return String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u2014\u2015]/g, '-')
    .replace(/[\u2012\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2191/g, '+')
    .replace(/\u2193/g, '-')
    .replace(/\u2022|\u00B7/g, ' | ')
    .replace(/\s{2,}/g, ' ')
    .replace(/[^\x20-\x7E₱]/g, '')
    .trim()
}

function charWidthPt(ch, fontSize, bold) {
  if (ch === '₱') return (600 / 1000) * fontSize
  const code = ch.charCodeAt(0)
  if (code >= 32 && code <= 126) {
    const table = bold ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS
    return (table[code - 32] / 1000) * fontSize
  }
  return 0.55 * fontSize
}

function measureText(str, fontSize, bold = false) {
  const clean = sanitizePdfText(str)
  let total = 0
  for (let i = 0; i < clean.length; i++) {
    total += charWidthPt(clean[i], fontSize, bold)
  }
  return total
}

function fitSingleLine(str, maxWidth, fontSize, bold = false) {
  const clean = sanitizePdfText(str)
  if (!clean) return ''
  if (measureText(clean, fontSize, bold) <= maxWidth) return clean
  const ellipsis = '...'
  const ellW = measureText(ellipsis, fontSize, bold)
  if (maxWidth <= ellW) return ellipsis
  let out = ''
  let w = 0
  for (let i = 0; i < clean.length; i++) {
    const cw = charWidthPt(clean[i], fontSize, bold)
    if (w + cw + ellW > maxWidth) break
    out += clean[i]
    w += cw
  }
  return `${out.trimEnd()}${ellipsis}`
}

function wrapText(str, maxWidth, fontSize, bold = false, maxLines = 3) {
  const clean = sanitizePdfText(str)
  if (!clean) return ['-']
  if (measureText(clean, fontSize, bold) <= maxWidth) return [clean]

  const words = clean.split(' ')
  const lines = []
  let current = ''

  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (!word) continue

    const candidate = current ? `${current} ${word}` : word
    if (measureText(candidate, fontSize, bold) <= maxWidth) {
      current = candidate
      continue
    }

    if (current) {
      lines.push(current)
      current = ''
      if (lines.length >= maxLines - 1) {
        const rest = words.slice(i).join(' ')
        lines.push(fitSingleLine(rest, maxWidth, fontSize, bold))
        return lines
      }
    }

    // Single word wider than maxWidth: break or fit it cleanly
    if (measureText(word, fontSize, bold) > maxWidth) {
      if (lines.length >= maxLines - 1) {
        const rest = words.slice(i).join(' ')
        lines.push(fitSingleLine(rest, maxWidth, fontSize, bold))
        return lines
      }
      let chunk = ''
      for (let c = 0; c < word.length; c++) {
        const nextChunk = chunk + word[c]
        if (measureText(nextChunk, fontSize, bold) > maxWidth && chunk.length > 0) {
          lines.push(chunk)
          chunk = word[c]
          if (lines.length >= maxLines - 1) {
            const rem = chunk + word.slice(c + 1) + (i + 1 < words.length ? ' ' + words.slice(i + 1).join(' ') : '')
            lines.push(fitSingleLine(rem, maxWidth, fontSize, bold))
            return lines
          }
        } else {
          chunk = nextChunk
        }
      }
      current = chunk
    } else {
      current = word
    }
  }

  if (current) {
    lines.push(current)
  }

  return lines.length > 0 ? lines.slice(0, maxLines) : ['-']
}

function rgbFill(c) {
  return `${c[0].toFixed(3)} ${c[1].toFixed(3)} ${c[2].toFixed(3)} rg`
}

function rgbStroke(c) {
  return `${c[0].toFixed(3)} ${c[1].toFixed(3)} ${c[2].toFixed(3)} RG`
}

function rectFill(x, y, w, h, color) {
  return `${rgbFill(color)} ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`
}

function rectStroke(x, y, w, h, color, lineWidth = 0.75) {
  return `${lineWidth} w ${rgbStroke(color)} ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`
}

function roundedRectPath(x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2)
  const k = rad * 0.55228475
  const x0 = x
  const y0 = y
  const x1 = x + w
  const y1 = y + h
  return [
    `${(x0 + rad).toFixed(2)} ${y0.toFixed(2)} m`,
    `${(x1 - rad).toFixed(2)} ${y0.toFixed(2)} l`,
    `${(x1 - rad + k).toFixed(2)} ${y0.toFixed(2)} ${x1.toFixed(2)} ${(y0 + rad - k).toFixed(2)} ${x1.toFixed(2)} ${(y0 + rad).toFixed(2)} c`,
    `${x1.toFixed(2)} ${(y1 - rad).toFixed(2)} l`,
    `${x1.toFixed(2)} ${(y1 - rad + k).toFixed(2)} ${(x1 - rad + k).toFixed(2)} ${y1.toFixed(2)} ${(x1 - rad).toFixed(2)} ${y1.toFixed(2)} c`,
    `${(x0 + rad).toFixed(2)} ${y1.toFixed(2)} l`,
    `${(x0 + rad - k).toFixed(2)} ${y1.toFixed(2)} ${x0.toFixed(2)} ${(y1 - rad + k).toFixed(2)} ${x0.toFixed(2)} ${(y1 - rad).toFixed(2)} c`,
    `${x0.toFixed(2)} ${(y0 + rad).toFixed(2)} l`,
    `${x0.toFixed(2)} ${(y0 + rad - k).toFixed(2)} ${(x0 + rad - k).toFixed(2)} ${y0.toFixed(2)} ${(x0 + rad).toFixed(2)} ${y0.toFixed(2)} c`,
    'h',
  ].join(' ')
}

function roundedRectFill(x, y, w, h, r, fillColor, strokeColor = null, lineWidth = 0.7) {
  const path = roundedRectPath(x, y, w, h, r)
  if (strokeColor) {
    return `${lineWidth} w ${rgbFill(fillColor)} ${rgbStroke(strokeColor)} ${path} B`
  }
  return `${rgbFill(fillColor)} ${path} f`
}

function drawLine(x1, y1, x2, y2, color, lineWidth = 0.75) {
  return `${lineWidth} w ${rgbStroke(color)} ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`
}

function drawText(text, x, y, fontSize, { bold = false, color = COLORS.body, align = 'left' } = {}) {
  const clean = sanitizePdfText(text)
  if (!clean) return ''
  let drawX = x
  if (align === 'right') {
    drawX = x - measureText(clean, fontSize, bold)
  } else if (align === 'center') {
    drawX = x - measureText(clean, fontSize, bold) / 2
  }

  const fontRef = bold ? '/F3' : '/F1'
  const parts = clean.split('₱')
  const ops = [
    'BT',
    rgbFill(color),
    rgbStroke(color),
    `1 0 0 1 ${drawX.toFixed(2)} ${y.toFixed(2)} Tm`,
  ]
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].length > 0) {
      const safe = parts[i].replace(/[()\\]/g, '\\$&')
      ops.push(`${fontRef} ${fontSize} Tf (${safe}) Tj`)
    }
    if (i < parts.length - 1) {
      ops.push(`/F2 ${fontSize} Tf (\\200) Tj`)
    }
  }
  ops.push('ET')
  return ops.join('\n')
}

function statusBadgeStyle(text) {
  const lower = String(text || '').toLowerCase()
  if (lower.includes('completed') || lower.includes('delivered') || lower.includes('paid') || lower.includes('frequent') || lower.includes('active')) {
    return { bg: COLORS.greenBg, fg: COLORS.greenText }
  }
  if (lower.includes('cancel') || lower.includes('expired') || lower.includes('overdue') || lower.includes('issue')) {
    return { bg: COLORS.redBg, fg: COLORS.redText }
  }
  if (lower.includes('pending') || lower.includes('prepar') || lower.includes('out for') || lower.includes('picked up') || lower.includes('regular') || lower.includes('assigned')) {
    return { bg: COLORS.amberBg, fg: COLORS.amberText }
  }
  if (lower.includes('ready') || lower.includes('new')) {
    return { bg: COLORS.blueBg, fg: COLORS.blueText }
  }
  return { bg: COLORS.grayBg, fg: COLORS.grayText }
}

/**
 * Loads an image URL or DOM <img> into raw JPEG bytes for native PDF /DCTDecode embedding.
 * Returns { bytes: Uint8Array, width: number, height: number } or null safely on failure/SSR.
 */
export async function loadLogoJpeg(logoSrc) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null
  }

  const renderImgToJpeg = (imgEl) => {
    try {
      const targetSize = 180
      const canvas = document.createElement('canvas')
      canvas.width = targetSize
      canvas.height = targetSize
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, targetSize, targetSize)

      const nw = imgEl.naturalWidth || imgEl.width || targetSize
      const nh = imgEl.naturalHeight || imgEl.height || targetSize
      const scale = Math.min(targetSize / nw, targetSize / nh)
      const dw = nw * scale
      const dh = nh * scale
      ctx.drawImage(imgEl, (targetSize - dw) / 2, (targetSize - dh) / 2, dw, dh)

      const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
      const base64 = dataUrl.split(',')[1]
      if (!base64) return null
      const binary = atob(base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
      }
      return { bytes, width: targetSize, height: targetSize }
    } catch {
      return null
    }
  }

  // First try already-loaded sidebar logo if present in DOM
  const existing = document.querySelector('.sa-logo')
  if (existing && existing.complete && existing.naturalWidth > 0) {
    const res = renderImgToJpeg(existing)
    if (res) return res
  }

  if (!logoSrc) return null

  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(renderImgToJpeg(img))
    img.onerror = () => resolve(null)
    img.src = logoSrc
  })
}

function formatCoverageRange(fromDate, toDate, fallbackRange) {
  if (fromDate && toDate) {
    const fromFmt = formatManilaDate(fromDate)
    const toFmt = formatManilaDate(toDate)
    return fromDate === toDate ? fromFmt : `${fromFmt} - ${toFmt}`
  }
  return fallbackRange || formatManilaDate(new Date())
}

function formatCellDisplay(val, col) {
  const raw = String(val ?? '').trim()
  if (!raw || raw === '—' || raw === '--') return '-'
  if (col?.type === 'money' || raw.startsWith('₱')) {
    const cleaned = raw.replace(/[₱,\s]/g, '')
    const num = Number(cleaned)
    if (Number.isFinite(num) && cleaned !== '') {
      return formatPdfPeso(num)
    }
  }
  return raw
}

/**
 * Pure PDF 1.4 binary builder producing a Uint8Array.
 * Supports:
 *  - A4 Landscape (842 x 595 pt) or A4 Portrait (595 x 842 pt)
 *  - Embedded JPEG logo image XObject (/Im1)
 *  - Crisp Type 3 vector Philippine Peso sign (₱) with Adobe ToUnicode CMap
 *  - Multi-line wrapped table cells with dynamic row heights
 *  - Rounded status pills, KPI summary cards, multi-section reports,
 *    grouped Delivery Transaction cards, grand total rows, formal sign-off block,
 *    and Page X of Y running footers.
 */
export function buildReportPdfBytes(docSpec) {
  const {
    reportTitle = 'REPORT',
    subtitle = '',
    coverageLabel = '',
    statusFilterLabel = '',
    preparedByName = 'Owner',
    preparedByRole = 'Owner',
    orientation = 'landscape',
    kpis = [],
    sections = [],
    logoJpeg = null,
    generatedAt = formatManilaDateTime(new Date()),
  } = docSpec

  const PAGE_W = orientation === 'portrait' ? 595.28 : 841.89
  const PAGE_H = orientation === 'portrait' ? 841.89 : 595.28
  const MARGIN_X = 34
  const CONTENT_W = PAGE_W - MARGIN_X * 2
  const FOOTER_Y = 24
  const BOTTOM_SAFE_Y = 48

  const pageStreams = []
  let ops = []
  let cursorY = PAGE_H - 34

  const pushPage = () => {
    pageStreams.push(ops)
    ops = []
  }

  function drawBrandHeader(isFirstPage) {
    // Top orange brand bar + navy left accent block
    ops.push(rectFill(MARGIN_X, PAGE_H - 26, CONTENT_W, 4, COLORS.orange))
    ops.push(rectFill(MARGIN_X, PAGE_H - 26, 110, 4, COLORS.navy))

    if (isFirstPage) {
      let textLeftX = MARGIN_X
      if (logoJpeg && logoJpeg.bytes?.length > 0) {
        const logoSize = 46
        const logoY = PAGE_H - 78
        ops.push(`q ${logoSize} 0 0 ${logoSize} ${MARGIN_X.toFixed(2)} ${logoY.toFixed(2)} cm /Im1 Do Q`)
        textLeftX = MARGIN_X + logoSize + 12
      }

      ops.push(drawText('LYNLOVES MOREBITES FOOD CORNER', textLeftX, PAGE_H - 47, 13.5, { bold: true, color: COLORS.navy }))
      ops.push(drawText('Order, Inventory & Delivery Management System', textLeftX, PAGE_H - 60, 8.2, { bold: true, color: COLORS.orangeDark }))
      ops.push(drawText('Sayre Hwy, Poblacion, Dangcagan, Bukidnon', textLeftX, PAGE_H - 72, 7.8, { color: COLORS.muted }))

      // Right-aligned formal document title & metadata
      const rightX = MARGIN_X + CONTENT_W
      const titleFitted = fitSingleLine(String(reportTitle).toUpperCase(), CONTENT_W * 0.48, 12.5, true)
      ops.push(drawText(titleFitted, rightX, PAGE_H - 46, 12.5, { bold: true, color: COLORS.ink, align: 'right' }))

      const metaLines = []
      if (coverageLabel) metaLines.push(`Period: ${coverageLabel}`)
      if (statusFilterLabel) metaLines.push(`Status Filter: ${statusFilterLabel}`)
      metaLines.push(`Generated (PHT): ${generatedAt}`)
      metaLines.push(`Prepared By: ${preparedByName} (${preparedByRole})`)

      let metaY = PAGE_H - 58
      metaLines.forEach((line) => {
        ops.push(drawText(fitSingleLine(line, CONTENT_W * 0.5, 7.6, false), rightX, metaY, 7.6, { color: COLORS.muted, align: 'right' }))
        metaY -= 10
      })

      const ruleY = Math.min(PAGE_H - 86, metaY + 2)
      ops.push(drawLine(MARGIN_X, ruleY, rightX, ruleY, COLORS.navy, 1.25))
      cursorY = ruleY - 12

      // Optional subtitle strip
      if (subtitle) {
        ops.push(drawText(fitSingleLine(subtitle, CONTENT_W, 8.2, false), MARGIN_X, cursorY - 2, 8.2, { color: COLORS.muted }))
        cursorY -= 14
      }

      // Executive KPI Summary Cards
      if (Array.isArray(kpis) && kpis.length > 0) {
        const count = Math.min(4, kpis.length)
        const gap = 10
        const cardW = (CONTENT_W - gap * (count - 1)) / count
        const cardH = 44
        const cardBottom = cursorY - cardH

        for (let i = 0; i < count; i++) {
          const item = kpis[i]
          const cx = MARGIN_X + i * (cardW + gap)
          ops.push(roundedRectFill(cx, cardBottom, cardW, cardH, 5, COLORS.surface, COLORS.border, 0.7))
          ops.push(drawText(
            fitSingleLine(String(item.label || '').toUpperCase(), cardW - 18, 6.8, true),
            cx + 10,
            cardBottom + 29,
            6.8,
            { bold: true, color: COLORS.muted },
          ))
          ops.push(drawText(
            fitSingleLine(String(item.value ?? '-'), cardW - 18, 11.5, true),
            cx + 10,
            cardBottom + 13,
            11.5,
            { bold: true, color: item.valueColor || COLORS.ink },
          ))
          if (item.sub) {
            ops.push(drawText(
              fitSingleLine(String(item.sub), cardW - 18, 6.8, false),
              cx + 10,
              cardBottom + 4.5,
              6.8,
              { color: COLORS.subtle },
            ))
          }
        }

        cursorY = cardBottom - 14
      }
    } else {
      // Compact continuation header on page 2+
      ops.push(drawText('LYNLOVES MOREBITES FOOD CORNER', MARGIN_X, PAGE_H - 42, 8.5, { bold: true, color: COLORS.muted }))
      const contLabel = fitSingleLine(`${String(reportTitle).toUpperCase()}  |  ${coverageLabel} (CONTINUED)`, CONTENT_W * 0.65, 8.5, true)
      ops.push(drawText(contLabel, MARGIN_X + CONTENT_W, PAGE_H - 42, 8.5, { bold: true, color: COLORS.ink, align: 'right' }))
      ops.push(drawLine(MARGIN_X, PAGE_H - 49, MARGIN_X + CONTENT_W, PAGE_H - 49, COLORS.border, 0.8))
      cursorY = PAGE_H - 62
    }
  }

  function startNewPage(isFirstPage = false) {
    if (!isFirstPage) {
      pushPage()
    }
    drawBrandHeader(isFirstPage)
  }

  function ensureSpace(neededHeight, onNewPage = null) {
    if (cursorY - neededHeight < BOTTOM_SAFE_Y) {
      startNewPage(false)
      if (typeof onNewPage === 'function') {
        onNewPage()
      }
      return true
    }
    return false
  }

  function drawSectionBanner(label, metaText = '') {
    const bannerH = 20
    ensureSpace(bannerH + 46)
    const bottomY = cursorY - bannerH
    ops.push(rectFill(MARGIN_X, bottomY, CONTENT_W, bannerH, COLORS.navy))
    ops.push(rectFill(MARGIN_X, bottomY, 4, bannerH, COLORS.orange))
    ops.push(drawText(String(label || '').toUpperCase(), MARGIN_X + 12, bottomY + 6.5, 8.2, { bold: true, color: COLORS.white }))
    if (metaText) {
      ops.push(drawText(metaText, MARGIN_X + CONTENT_W - 10, bottomY + 6.5, 7.6, { color: [0.82, 0.86, 0.92], align: 'right' }))
    }
    cursorY = bottomY
  }

  function resolveColumns(columns) {
    const totalWeight = columns.reduce((s, c) => s + (Number(c.weight) || 1), 0) || 1
    const widths = columns.map((c) => ((Number(c.weight) || 1) / totalWeight) * CONTENT_W)
    const xs = []
    let x = MARGIN_X
    for (let i = 0; i < widths.length; i++) {
      xs.push(x)
      x += widths[i]
    }
    return { widths, xs }
  }

  function drawTableHeader(columns, layout, bg = COLORS.navy, fg = COLORS.white) {
    const headerH = 22
    const bottomY = cursorY - headerH
    ops.push(rectFill(MARGIN_X, bottomY, CONTENT_W, headerH, bg))
    ops.push(rectStroke(MARGIN_X, bottomY, CONTENT_W, headerH, bg === COLORS.navy ? COLORS.navy : COLORS.border, 0.7))

    columns.forEach((col, idx) => {
      const colW = layout.widths[idx]
      const align = col.align || (col.type === 'money' || col.type === 'number' ? 'right' : 'left')
      const padX = 7
      const tx = align === 'right'
        ? layout.xs[idx] + colW - padX
        : align === 'center'
          ? layout.xs[idx] + colW / 2
          : layout.xs[idx] + padX

      const text = fitSingleLine(String(col.label || '').toUpperCase(), colW - padX * 2, 7.2, true)
      ops.push(drawText(text, tx, bottomY + 7.8, 7.2, { bold: true, color: fg, align }))
    })

    cursorY = bottomY
  }

  function drawKeyValueGrid(pairs) {
    // Renders rows of 2 pairs each (4 cells per row: Label | Value | Label | Value)
    const rowH = 20
    const labelW = CONTENT_W * 0.16
    const valW = CONTENT_W * 0.34
    const colSpecs = [
      { x: MARGIN_X, w: labelW, isLabel: true },
      { x: MARGIN_X + labelW, w: valW, isLabel: false },
      { x: MARGIN_X + labelW + valW, w: labelW, isLabel: true },
      { x: MARGIN_X + labelW * 2 + valW, w: valW, isLabel: false },
    ]

    for (let r = 0; r < pairs.length; r += 2) {
      ensureSpace(rowH + 24)
      const bottomY = cursorY - rowH
      const leftPair = pairs[r] || ['', '']
      const rightPair = pairs[r + 1] || ['', '']
      const vals = [leftPair[0], leftPair[1], rightPair[0], rightPair[1]]

      colSpecs.forEach((cell, idx) => {
        ops.push(rectFill(cell.x, bottomY, cell.w, rowH, cell.isLabel ? COLORS.surface : COLORS.white))
        ops.push(rectStroke(cell.x, bottomY, cell.w, rowH, COLORS.border, 0.6))
        const txt = fitSingleLine(String(vals[idx] ?? '-'), cell.w - 14, 8, !cell.isLabel)
        ops.push(drawText(txt, cell.x + 8, bottomY + 6.5, 8, {
          bold: true,
          color: cell.isLabel ? COLORS.muted : COLORS.ink,
        }))
      })

      cursorY = bottomY
    }
  }

  function drawTable(section) {
    const columns = section.columns || []
    const rows = section.rows || []
    const layout = resolveColumns(columns)
    const useLightHeader = section.lightHeader !== undefined ? section.lightHeader : Boolean(section.title)
    const headerBg = useLightHeader ? COLORS.surface : COLORS.navy
    const headerFg = useLightHeader ? COLORS.ink : COLORS.white

    if (section.title) {
      drawSectionBanner(section.title, section.metaText || '')
      cursorY -= section.bannerGap ?? 0
    }

    if (section.subtitle) {
      ensureSpace(16)
      ops.push(drawText(fitSingleLine(section.subtitle, CONTENT_W, 8, false), MARGIN_X, cursorY - 11, 8, { color: COLORS.muted }))
      cursorY -= 16
    }

    ensureSpace(46)
    drawTableHeader(columns, layout, headerBg, headerFg)

    if (rows.length === 0) {
      const emptyH = 30
      const bottomY = cursorY - emptyH
      ops.push(rectFill(MARGIN_X, bottomY, CONTENT_W, emptyH, COLORS.white))
      ops.push(rectStroke(MARGIN_X, bottomY, CONTENT_W, emptyH, COLORS.border, 0.6))
      ops.push(drawText(
        section.emptyText || 'No records found for the selected period.',
        MARGIN_X + CONTENT_W / 2,
        bottomY + 11,
        8.5,
        { color: COLORS.muted, align: 'center' },
      ))
      cursorY = bottomY
      return
    }

    const fontSize = 8
    const lineHeight = 10.5
    const padX = 7
    const padY = 6

    rows.forEach((rowCells, rIdx) => {
      // Pre-wrap every column to determine exact dynamic row height
      const wrappedCols = columns.map((col, cIdx) => {
        const display = formatCellDisplay(rowCells?.[cIdx], col)
        if (col.type === 'badge') {
          return [fitSingleLine(display, layout.widths[cIdx] - 16, 7.2, true)]
        }
        const isBold = Boolean(col.bold || col.type === 'money')
        const maxLines = col.wrap ? (col.maxLines || 3) : 1
        if (maxLines === 1) {
          return [fitSingleLine(display, layout.widths[cIdx] - padX * 2, fontSize, isBold)]
        }
        return wrapText(display, layout.widths[cIdx] - padX * 2, fontSize, isBold, maxLines)
      })

      const maxLineCount = Math.max(1, ...wrappedCols.map((l) => l.length))
      const rowH = Math.max(21, maxLineCount * lineHeight + padY * 2)
      const extraForTotal = rIdx === rows.length - 1 && section.totalRow ? 26 : 0

      ensureSpace(rowH + 6 + extraForTotal, () => {
        if (section.title) {
          drawSectionBanner(`${section.title} (Continued)`, section.metaText || '')
        }
        drawTableHeader(columns, layout, headerBg, headerFg)
      })

      const bottomY = cursorY - rowH
      ops.push(rectFill(MARGIN_X, bottomY, CONTENT_W, rowH, rIdx % 2 === 1 ? COLORS.zebra : COLORS.white))
      ops.push(drawLine(MARGIN_X, bottomY, MARGIN_X + CONTENT_W, bottomY, COLORS.rowRule, 0.55))

      // Subtle vertical gridlines & outer left/right border
      ops.push(drawLine(MARGIN_X, bottomY, MARGIN_X, cursorY, COLORS.border, 0.65))
      ops.push(drawLine(MARGIN_X + CONTENT_W, bottomY, MARGIN_X + CONTENT_W, cursorY, COLORS.border, 0.65))
      for (let i = 1; i < columns.length; i++) {
        ops.push(drawLine(layout.xs[i], bottomY, layout.xs[i], cursorY, COLORS.rowRule, 0.45))
      }

      columns.forEach((col, cIdx) => {
        const colW = layout.widths[cIdx]
        const lines = wrappedCols[cIdx]
        const align = col.align || (col.type === 'money' || col.type === 'number' ? 'right' : 'left')

        if (col.type === 'badge') {
          const text = lines[0] || '-'
          const badge = statusBadgeStyle(text)
          const textW = measureText(text, 7.2, true)
          const pillW = Math.min(colW - 10, Math.max(38, textW + 14))
          const pillH = 14
          const pillX = align === 'center'
            ? layout.xs[cIdx] + (colW - pillW) / 2
            : align === 'right'
              ? layout.xs[cIdx] + colW - padX - pillW
              : layout.xs[cIdx] + padX
          const pillY = bottomY + (rowH - pillH) / 2
          ops.push(roundedRectFill(pillX, pillY, pillW, pillH, 7, badge.bg))
          ops.push(drawText(text, pillX + pillW / 2, pillY + 4.4, 7.2, {
            bold: true,
            color: badge.fg,
            align: 'center',
          }))
          return
        }

        let color = COLORS.body
        const isBold = Boolean(col.bold || col.type === 'money')
        if (col.type === 'money' || col.bold) {
          color = COLORS.ink
        } else if (col.type === 'remarks') {
          const joined = lines.join(' ').toLowerCase()
          if (joined.includes('success')) {
            color = COLORS.greenText
          } else if (joined !== '-') {
            color = COLORS.redText
          }
        } else if (col.type === 'trend') {
          const joined = lines.join(' ')
          if (joined.startsWith('+')) color = COLORS.greenText
          else if (joined.startsWith('-') && joined !== '-') color = COLORS.redText
          else color = COLORS.muted
        }

        const blockH = lines.length * lineHeight
        const startBaselineY = bottomY + (rowH + blockH) / 2 - fontSize - 0.5
        const tx = align === 'right'
          ? layout.xs[cIdx] + colW - padX
          : align === 'center'
            ? layout.xs[cIdx] + colW / 2
            : layout.xs[cIdx] + padX

        lines.forEach((lineText, lIdx) => {
          const ly = startBaselineY - lIdx * lineHeight
          ops.push(drawText(lineText, tx, ly, fontSize, {
            bold: isBold || (col.type === 'remarks' && color === COLORS.redText),
            color,
            align,
          }))
        })
      })

      cursorY = bottomY
    })

    // Optional Summary / Total footer row
    if (section.totalRow) {
      const totalH = 24
      ensureSpace(totalH + 6)
      const bottomY = cursorY - totalH
      ops.push(rectFill(MARGIN_X, bottomY, CONTENT_W, totalH, COLORS.warmTint))
      ops.push(drawLine(MARGIN_X, cursorY, MARGIN_X + CONTENT_W, cursorY, COLORS.orange, 1.15))
      ops.push(drawLine(MARGIN_X, bottomY, MARGIN_X + CONTENT_W, bottomY, COLORS.border, 0.8))
      ops.push(drawLine(MARGIN_X, bottomY, MARGIN_X, cursorY, COLORS.border, 0.8))
      ops.push(drawLine(MARGIN_X + CONTENT_W, bottomY, MARGIN_X + CONTENT_W, cursorY, COLORS.border, 0.8))

      ops.push(drawText(
        section.totalRow.label || 'GRAND TOTAL',
        MARGIN_X + 9,
        bottomY + 8,
        8.5,
        { bold: true, color: COLORS.ink },
      ))

      const values = section.totalRow.values || {}
      Object.entries(values).forEach(([colIdxStr, valText]) => {
        const cIdx = Number(colIdxStr)
        if (!Number.isInteger(cIdx) || cIdx < 0 || cIdx >= columns.length) return
        const col = columns[cIdx]
        const colW = layout.widths[cIdx]
        const align = col.align || (col.type === 'money' || col.type === 'number' ? 'right' : 'left')
        const tx = align === 'right'
          ? layout.xs[cIdx] + colW - padX
          : align === 'center'
            ? layout.xs[cIdx] + colW / 2
            : layout.xs[cIdx] + padX
        ops.push(drawText(
          fitSingleLine(String(valText), colW - padX * 2, 8.8, true),
          tx,
          bottomY + 8,
          8.8,
          { bold: true, color: COLORS.ink, align },
        ))
      })

      cursorY = bottomY
    }
  }

  function drawDeliveryGroupsSection(section) {
    const groups = section.groups || []
    if (groups.length === 0) {
      drawSectionBanner('DELIVERY TRANSACTIONS')
      const emptyH = 34
      const bottomY = cursorY - emptyH
      ops.push(rectFill(MARGIN_X, bottomY, CONTENT_W, emptyH, COLORS.white))
      ops.push(rectStroke(MARGIN_X, bottomY, CONTENT_W, emptyH, COLORS.border, 0.65))
      ops.push(drawText(
        'No delivery transactions recorded for the selected period.',
        MARGIN_X + CONTENT_W / 2,
        bottomY + 13,
        8.5,
        { color: COLORS.muted, align: 'center' },
      ))
      cursorY = bottomY - 12
      return
    }

    groups.forEach((g, idx) => {
      const totalQty = (g.rows || []).reduce((sum, r) => sum + (Number(r?.[2]) || 1), 0)
      const deliveryCount = (g.rows || []).length
      const summaryMeta = `${deliveryCount} ${deliveryCount === 1 ? 'Delivery' : 'Deliveries'}  |  ${totalQty} Items Total`

      // Ensure at least group heading + info grid + table header + 1 row fit cleanly together
      ensureSpace(128)

      // Group header line
      const grpHeadH = 18
      const gTop = cursorY
      ops.push(drawText(`TRANSACTION GROUP #${idx + 1}`, MARGIN_X, gTop - 12, 9.2, { bold: true, color: COLORS.ink }))
      ops.push(drawText(summaryMeta, MARGIN_X + CONTENT_W, gTop - 12, 8, { bold: true, color: COLORS.muted, align: 'right' }))
      ops.push(drawLine(MARGIN_X, gTop - grpHeadH, MARGIN_X + CONTENT_W, gTop - grpHeadH, COLORS.border, 0.65))
      cursorY = gTop - grpHeadH - 5

      // DELIVERY INFORMATION banner + structured 2x2 grid
      drawSectionBanner('DELIVERY INFORMATION')
      drawKeyValueGrid([
        ['Vehicle Type', g.truckName || 'Motorcycle'],
        ['Driver Name', g.rider || 'Unassigned'],
        ['Plate Number', g.plateNumber || 'N/A'],
        ['Delivery Date', g.formattedDate || g.date || '-'],
      ])
      cursorY -= 8

      // DELIVERY TRANSACTIONS banner + wrapped table
      drawTable({
        title: 'DELIVERY TRANSACTIONS',
        lightHeader: true,
        columns: [
          { label: 'Customer Name', weight: 1.35, bold: true, wrap: true, maxLines: 2 },
          { label: 'D.R. Number', weight: 0.85, bold: true, align: 'center' },
          { label: 'Qty', weight: 0.45, align: 'center', type: 'number' },
          { label: 'Customer Address', weight: 2.0, wrap: true, maxLines: 3 },
          { label: 'Time', weight: 0.78, align: 'center' },
          { label: 'Remarks', weight: 2.1, wrap: true, maxLines: 3, type: 'remarks' },
        ],
        rows: (g.rows || []).map((r) => [
          r[0],
          String(r[1] || '').startsWith('#') ? r[1] : `#${r[1]}`,
          String(r[2] ?? 1),
          r[3],
          r[4],
          r[5],
        ]),
      })

      cursorY -= 16
    })
  }

  function drawSignOffBlock() {
    const blockH = 84
    ensureSpace(blockH + 10)

    const topY = cursorY - 12
    ops.push(drawLine(MARGIN_X, topY, MARGIN_X + CONTENT_W, topY, COLORS.border, 0.75))

    const boxW = CONTENT_W * 0.38
    const leftX = MARGIN_X
    const rightX = MARGIN_X + CONTENT_W - boxW

    // Left: Prepared & Exported By
    ops.push(drawText('PREPARED & EXPORTED BY:', leftX, topY - 16, 7.2, { bold: true, color: COLORS.muted }))
    ops.push(drawLine(leftX, topY - 44, leftX + boxW, topY - 44, COLORS.ink, 0.8))
    ops.push(drawText(preparedByName, leftX, topY - 56, 9, { bold: true, color: COLORS.ink }))
    ops.push(drawText(`${preparedByRole} - Lynloves Morebites Food Corner`, leftX, topY - 67, 7.6, { color: COLORS.muted }))

    // Right: Audited & Acknowledged By
    const auditorTitle = preparedByRole === 'Owner' ? 'Admin / Supervisor' : 'Owner'
    ops.push(drawText('AUDITED & ACKNOWLEDGED BY:', rightX, topY - 16, 7.2, { bold: true, color: COLORS.muted }))
    ops.push(drawLine(rightX, topY - 44, rightX + boxW, topY - 44, COLORS.ink, 0.8))
    ops.push(drawText(auditorTitle, rightX, topY - 56, 9, { bold: true, color: COLORS.ink }))
    ops.push(drawText('Lynloves Morebites Food Corner', rightX, topY - 67, 7.6, { color: COLORS.muted }))

    cursorY = topY - blockH
  }

  // ---- Execute Document Render ----
  startNewPage(true)

  sections.forEach((sec, idx) => {
    if (idx > 0) {
      cursorY -= 14
    }
    if (sec.kind === 'delivery-groups') {
      drawDeliveryGroupsSection(sec)
    } else if (sec.kind === 'kv-banner') {
      if (sec.title) {
        drawSectionBanner(sec.title, sec.metaText || '')
      }
      drawKeyValueGrid(sec.pairs || [])
    } else {
      drawTable(sec)
    }
  })

  drawSignOffBlock()
  pushPage()

  // ---- Assemble Byte-Exact PDF 1.4 Binary ----
  const enc = new TextEncoder()
  const chunks = []
  let byteOffset = 0

  const appendAscii = (str) => {
    const bytes = enc.encode(str)
    chunks.push(bytes)
    byteOffset += bytes.length
  }

  const appendBytes = (u8) => {
    chunks.push(u8)
    byteOffset += u8.length
  }

  const offsets = []
  const hasLogo = Boolean(logoJpeg && logoJpeg.bytes?.length > 0)
  const firstPageObjNum = hasLogo ? 9 : 8
  const numPages = pageStreams.length
  const pageObjNums = []
  for (let i = 0; i < numPages; i++) {
    pageObjNums.push(firstPageObjNum + 2 * i)
  }

  const addAsciiObj = (num, content) => {
    offsets[num] = byteOffset
    appendAscii(`${num} 0 obj\n${content}\nendobj\n`)
  }

  const addStreamObj = (num, dictEntries, streamBytes) => {
    offsets[num] = byteOffset
    appendAscii(`${num} 0 obj\n<< ${dictEntries} /Length ${streamBytes.length} >>\nstream\n`)
    appendBytes(streamBytes)
    appendAscii('\nendstream\nendobj\n')
  }

  // PDF header with binary comment marker (recommended when binary image streams exist)
  appendAscii('%PDF-1.4\n')
  appendBytes(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]))

  addAsciiObj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  addAsciiObj(2, `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${numPages} >>`)
  addAsciiObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  addAsciiObj(4, '<< /Type /Font /Subtype /Type3 /FontBBox [0 -100 600 800] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /peso 5 0 R >> /Encoding << /Type /Encoding /Differences [128 /peso] >> /FirstChar 128 /LastChar 128 /Widths [600] /ToUnicode 6 0 R >>')
  addStreamObj(5, '', enc.encode(PESO_CHAR_PROC))
  addStreamObj(6, '', enc.encode(PESO_TO_UNICODE_CMAP))
  addAsciiObj(7, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')

  if (hasLogo) {
    addStreamObj(
      8,
      `/Type /XObject /Subtype /Image /Width ${logoJpeg.width} /Height ${logoJpeg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      logoJpeg.bytes,
    )
  }

  const xObjRes = hasLogo ? ' /XObject << /Im1 8 0 R >>' : ''

  for (let i = 0; i < numPages; i++) {
    const pageNum = firstPageObjNum + 2 * i
    const streamNum = pageNum + 1

    const finalOps = [
      ...pageStreams[i],
      drawLine(MARGIN_X, FOOTER_Y + 12, MARGIN_X + CONTENT_W, FOOTER_Y + 12, COLORS.border, 0.55),
      drawText(
        `Lynloves Morebites Food Corner  |  System-Generated Report (${generatedAt} PHT)`,
        MARGIN_X,
        FOOTER_Y,
        7.3,
        { color: COLORS.subtle },
      ),
      drawText(
        `Page ${i + 1} of ${numPages}`,
        MARGIN_X + CONTENT_W,
        FOOTER_Y,
        7.5,
        { bold: true, color: COLORS.muted, align: 'right' },
      ),
    ]

    addAsciiObj(
      pageNum,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Contents ${streamNum} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 7 0 R >>${xObjRes} >> >>`,
    )
    addStreamObj(streamNum, '', enc.encode(finalOps.filter(Boolean).join('\n')))
  }

  const totalObjs = (firstPageObjNum - 1) + 2 * numPages
  const startXref = byteOffset
  const pad10 = (n) => String(n).padStart(10, '0')
  let xref = `xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= totalObjs; i++) {
    xref += `${pad10(offsets[i])} 00000 n \n`
  }
  xref += `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF\n`
  appendAscii(xref)

  // Concatenate into single Uint8Array
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0)
  const output = new Uint8Array(totalLen)
  let pos = 0
  for (const c of chunks) {
    output.set(c, pos)
    pos += c.length
  }
  return output
}

/**
 * High-level builder that converts MoreBites report datasets into a formatted PDF spec
 * for every report template (Sales Summary, Sales Per Delivery Person, Delivery Transaction,
 * Full Report, Customer Records, Top Selling Items).
 */
export function buildMoreBitesReportPdfSpec({
  formatType,
  fromDate,
  toDate,
  rangeLabel,
  statusFilter = 'All Statuses',
  signer = { name: 'Owner', role: 'Owner' },
  sectionsSelected = { sales: true, delivery: true, customer: true, items: true },
  salesRecords = [],
  deliveryRecords = [],
  deliveryGroups = [],
  customerRecords = [],
  topItems = [],
  deliveryFinance = null,
  logoJpeg = null,
}) {
  const coverageLabel = formatCoverageRange(fromDate, toDate, rangeLabel)
  const generatedAt = formatManilaDateTime(new Date())

  const buildSalesSection = (sectionTitle = 'Sales Records') => {
    const totalSales = salesRecords.reduce((s, r) => s + (Number(r.amount) || 0), 0)
    return {
      title: sectionTitle,
      metaText: `${salesRecords.length} ${salesRecords.length === 1 ? 'order' : 'orders'}`,
      columns: [
        { label: 'Order ID', weight: 0.95, bold: true },
        { label: 'Customer', weight: 1.25, wrap: true, maxLines: 2 },
        { label: 'Items Ordered', weight: 2.15, wrap: true, maxLines: 3 },
        { label: 'Date', weight: 0.85, align: 'center' },
        { label: 'Type', weight: 0.95, align: 'center' },
        { label: 'Payment', weight: 0.72, align: 'center' },
        { label: 'Amount', weight: 0.95, type: 'money', align: 'right' },
        { label: 'Status', weight: 0.98, type: 'badge', align: 'center' },
      ],
      rows: salesRecords.map((r) => [
        r.id || '-',
        r.customer || 'Customer',
        r.items_sold || r.items_summary || '-',
        r.datetime || '-',
        r.type || 'Online Order',
        r.payment || 'COD',
        formatPdfPeso(r.amount || 0),
        r.status || 'Preparing',
      ]),
      totalRow: salesRecords.length > 0
        ? {
            label: `TOTAL SALES (${salesRecords.length} ${salesRecords.length === 1 ? 'order' : 'orders'})`,
            values: { 6: formatPdfPeso(totalSales) },
          }
        : null,
      emptyText: 'No sales orders recorded for the selected date range and status.',
    }
  }

  const buildDeliverySection = (sectionTitle = 'Delivery Records') => {
    const totalFees = deliveryRecords.reduce((s, r) => s + (Number(r.delivery_fee ?? 40) || 0), 0)
    return {
      title: sectionTitle,
      metaText: `${deliveryRecords.length} ${deliveryRecords.length === 1 ? 'delivery' : 'deliveries'}`,
      columns: [
        { label: 'Order ID', weight: 0.92, bold: true },
        { label: 'Rider', weight: 1.15, wrap: true, maxLines: 2 },
        { label: 'Customer', weight: 1.15, wrap: true, maxLines: 2 },
        { label: 'Address', weight: 1.85, wrap: true, maxLines: 2 },
        { label: 'Date', weight: 0.85, align: 'center' },
        { label: 'Time / Dist', weight: 0.95, align: 'center' },
        { label: 'Deliv. Fee', weight: 0.88, type: 'money', align: 'right' },
        { label: 'Status', weight: 0.98, type: 'badge', align: 'center' },
      ],
      rows: deliveryRecords.map((r) => [
        r.id || '-',
        r.driver || r.rider || 'Unassigned',
        r.customer || 'Customer',
        r.address || 'N/A',
        r.datetime || r.delivery_date || '-',
        `${r.time || '--'} / ${r.distance || '--'}`,
        formatPdfPeso(r.delivery_fee ?? 40),
        r.status || 'Preparing',
      ]),
      totalRow: deliveryRecords.length > 0
        ? {
            label: `TOTAL DELIVERY FEES (${deliveryRecords.length} ${deliveryRecords.length === 1 ? 'delivery' : 'deliveries'})`,
            values: { 6: formatPdfPeso(totalFees) },
          }
        : null,
      emptyText: 'No delivery orders recorded for the selected period.',
    }
  }

  const buildCustomerSection = (sectionTitle = 'Customer Records') => {
    const totalSpent = customerRecords.reduce(
      (s, r) => s + (Number(r.total_spent ?? r.totalSpent ?? r.spent ?? 0) || 0),
      0,
    )
    return {
      title: sectionTitle,
      metaText: `${customerRecords.length} ${customerRecords.length === 1 ? 'customer' : 'customers'}`,
      columns: [
        { label: 'Customer Name', weight: 1.5, bold: true, wrap: true, maxLines: 2 },
        { label: 'Contact Number', weight: 1.1, align: 'center' },
        { label: 'Total Orders', weight: 0.85, type: 'number', align: 'right' },
        { label: 'Total Spent', weight: 1.05, type: 'money', align: 'right' },
        { label: 'Loyalty Points', weight: 0.95, align: 'right' },
        { label: 'Last Order', weight: 0.95, align: 'center' },
        { label: 'Tier', weight: 0.85, type: 'badge', align: 'center' },
      ],
      rows: customerRecords.map((r) => [
        r.name || `${r.first_name || ''} ${r.last_name || ''}`.trim() || 'Customer',
        r.phone || '-',
        String(r.orders_count ?? r.total_orders ?? r.orders ?? 0),
        formatPdfPeso(r.total_spent ?? r.totalSpent ?? r.spent ?? 0),
        r.points ?? `${r.loyalty_points ?? 0} pts`,
        r.last || '-',
        r.status || r.freq || 'New',
      ]),
      totalRow: customerRecords.length > 0
        ? {
            label: `TOTAL CUSTOMER SPEND (${customerRecords.length} ${customerRecords.length === 1 ? 'customer' : 'customers'})`,
            values: { 3: formatPdfPeso(totalSpent) },
          }
        : null,
      emptyText: 'No customer records matched the selected period.',
    }
  }

  const buildTopItemsSection = (sectionTitle = 'Top Selling Items') => {
    const slice = topItems.slice(0, 10)
    const totalUnits = slice.reduce((s, it) => s + (Number(it.units ?? it.units_sold ?? 0) || 0), 0)
    return {
      title: sectionTitle,
      metaText: `Top ${slice.length} items`,
      columns: [
        { label: 'Rank', weight: 0.55, bold: true, align: 'center' },
        { label: 'Menu Item', weight: 2.1, bold: true, wrap: true, maxLines: 2 },
        { label: 'Category', weight: 1.15, align: 'center' },
        { label: 'Unit Price', weight: 0.95, type: 'money', align: 'right' },
        { label: 'Units Sold', weight: 0.95, type: 'number', align: 'right' },
        { label: 'Trend', weight: 1.1, type: 'trend', align: 'center' },
      ],
      rows: slice.map((item, i) => [
        `#${i + 1}`,
        item.name || '-',
        item.category || 'Menu',
        item.price != null ? formatPdfPeso(item.price) : '-',
        `${item.units ?? item.units_sold ?? 0} units`,
        item.change || 'No prior data',
      ]),
      totalRow: slice.length > 0
        ? {
            label: `TOTAL UNITS SOLD (TOP ${slice.length} ITEMS)`,
            values: { 4: `${totalUnits} units` },
          }
        : null,
      emptyText: 'No menu sales data available for the selected period.',
    }
  }

  // ---- Template 1: Delivery Transaction Report ----
  if (formatType === 'Delivery Transaction Report') {
    const totalDeliveries = deliveryGroups.reduce((sum, g) => sum + (g.rows?.length || 0), 0)
    const totalItems = deliveryGroups.reduce(
      (sum, g) => sum + (g.rows || []).reduce((acc, r) => acc + (Number(r?.[2]) || 1), 0),
      0,
    )
    const incidentFree = deliveryGroups.reduce(
      (sum, g) =>
        sum +
        (g.rows || []).filter((r) => String(r?.[5] || '').toLowerCase().includes('success')).length,
      0,
    )
    const rate = totalDeliveries > 0 ? `${Math.round((incidentFree / totalDeliveries) * 100)}%` : '-'

    return {
      reportTitle: 'Delivery Transaction Report',
      coverageLabel,
      statusFilterLabel: statusFilter,
      preparedByName: signer.name,
      preparedByRole: signer.role,
      orientation: 'landscape',
      generatedAt,
      logoJpeg,
      kpis: [
        { label: 'Transaction Groups', value: String(deliveryGroups.length), accent: true },
        { label: 'Total Deliveries', value: String(totalDeliveries) },
        { label: 'Total Items Delivered', value: String(totalItems) },
        {
          label: 'Incident-Free Rate',
          value: rate,
          valueColor: totalDeliveries > 0 && incidentFree === totalDeliveries ? COLORS.greenText : COLORS.ink,
        },
      ],
      sections: [{ kind: 'delivery-groups', groups: deliveryGroups }],
    }
  }

  // ---- Template 2: Sales Per Delivery Person ----
  if (formatType === 'Sales Per Delivery Person' || formatType === 'Delivery Records' || formatType === 'Delivery Summary Report') {
    const driverMap = new Map()
    deliveryRecords.forEach((r) => {
      const name = r.driver || r.rider || 'Unassigned'
      if (!driverMap.has(name)) {
        driverMap.set(name, { name, count: 0, completed: 0, fees: 0, minsSum: 0, minsCount: 0 })
      }
      const agg = driverMap.get(name)
      agg.count += 1
      if (String(r.status || '').toLowerCase() === 'completed' || String(r.status || '').toLowerCase() === 'delivered') {
        agg.completed += 1
      }
      agg.fees += Number(r.delivery_fee ?? 40) || 0
      const minsMatch = String(r.time || '').match(/(\d+)/)
      if (minsMatch) {
        agg.minsSum += Number(minsMatch[1])
        agg.minsCount += 1
      }
    })
    const driverRows = Array.from(driverMap.values()).sort((a, b) => b.count - a.count)
    const totalFees = deliveryRecords.reduce((s, r) => s + (Number(r.delivery_fee ?? 40) || 0), 0)
    const allMins = driverRows.reduce((s, d) => s + d.minsSum, 0)
    const allMinsCount = driverRows.reduce((s, d) => s + d.minsCount, 0)
    const avgMins = allMinsCount > 0 ? `${Math.round(allMins / allMinsCount)} mins` : '-'

    return {
      reportTitle: 'Sales Per Delivery Person',
      coverageLabel,
      statusFilterLabel: statusFilter,
      preparedByName: signer.name,
      preparedByRole: signer.role,
      orientation: 'landscape',
      generatedAt,
      logoJpeg,
      kpis: [
        { label: 'Active Riders', value: String(driverRows.length), accent: true },
        { label: 'Total Deliveries', value: String(deliveryRecords.length) },
        { label: 'Delivery Fees Collected', value: formatPdfPeso(totalFees) },
        { label: 'Avg Delivery Time', value: avgMins },
      ],
      sections: [
        {
          title: '1. Rider Performance Summary',
          metaText: `${driverRows.length} ${driverRows.length === 1 ? 'rider' : 'riders'}`,
          columns: [
            { label: 'Rider Name', weight: 1.8, bold: true },
            { label: 'Assigned Deliveries', weight: 1.0, type: 'number', align: 'right' },
            { label: 'Completed', weight: 0.9, type: 'number', align: 'right' },
            { label: 'Completion Rate', weight: 1.0, align: 'center' },
            { label: 'Avg Delivery Time', weight: 1.0, align: 'center' },
            { label: 'Delivery Fees', weight: 1.15, type: 'money', align: 'right' },
          ],
          rows: driverRows.map((d) => [
            d.name,
            String(d.count),
            String(d.completed),
            d.count > 0 ? `${Math.round((d.completed / d.count) * 100)}%` : '0%',
            d.minsCount > 0 ? `${Math.round(d.minsSum / d.minsCount)} mins` : '-',
            formatPdfPeso(d.fees),
          ]),
          totalRow: driverRows.length > 0
            ? {
                label: 'FLEET TOTAL',
                values: {
                  1: String(deliveryRecords.length),
                  2: String(driverRows.reduce((s, d) => s + d.completed, 0)),
                  5: formatPdfPeso(totalFees),
                },
              }
            : null,
          emptyText: 'No rider delivery activity recorded for the selected period.',
        },
        buildDeliverySection('2. Detailed Delivery Orders'),
      ],
    }
  }

  // ---- Template 3: Customer Records ----
  if (formatType === 'Customer Records' || formatType === 'Customer Summary Report') {
    const totalSpent = customerRecords.reduce(
      (s, r) => s + (Number(r.total_spent ?? r.totalSpent ?? r.spent ?? 0) || 0),
      0,
    )
    const frequentCount = customerRecords.filter((c) => String(c.freq || c.status || '').toLowerCase() === 'frequent').length

    return {
      reportTitle: 'Customer Analytics Report',
      coverageLabel,
      statusFilterLabel: 'All Customers',
      preparedByName: signer.name,
      preparedByRole: signer.role,
      orientation: 'landscape',
      generatedAt,
      logoJpeg,
      kpis: [
        { label: 'Total Customers', value: String(customerRecords.length), accent: true },
        { label: 'Total Customer Spend', value: formatPdfPeso(totalSpent) },
        { label: 'Frequent Customers', value: String(frequentCount) },
        {
          label: 'Avg Spend / Customer',
          value: customerRecords.length > 0 ? formatPdfPeso(totalSpent / customerRecords.length) : formatPdfPeso(0),
        },
      ],
      sections: [buildCustomerSection('Customer Activity Summary')],
    }
  }

  // ---- Template 4: Top Selling Items ----
  if (formatType === 'Top Selling Items') {
    const slice = topItems.slice(0, 10)
    const totalUnits = slice.reduce((s, it) => s + (Number(it.units ?? it.units_sold ?? 0) || 0), 0)
    const best = slice[0]

    return {
      reportTitle: 'Top Selling Items Report',
      coverageLabel,
      statusFilterLabel: 'Non-Cancelled Orders',
      preparedByName: signer.name,
      preparedByRole: signer.role,
      orientation: 'portrait',
      generatedAt,
      logoJpeg,
      kpis: [
        { label: 'Items Ranked', value: String(slice.length), accent: true },
        { label: 'Total Units Sold', value: `${totalUnits} units` },
        { label: '#1 Best Seller', value: best?.name || '-' },
      ],
      sections: [buildTopItemsSection('Top 10 Best-Selling Menu Items')],
    }
  }

  // ---- Template 5: Full Report (Honors Include Sections checkboxes!) ----
  if (formatType === 'Full Report') {
    const totalSales = salesRecords.reduce((s, r) => s + (Number(r.amount) || 0), 0)
    const feesCollected = deliveryFinance?.delivery_fees_collected
      ?? deliveryRecords.reduce((s, r) => s + (Number(r.delivery_fee ?? 40) || 0), 0)
    const totalGas = deliveryFinance?.total_gas_expense ?? 0
    const netDelivery = deliveryFinance?.net_delivery_income ?? (feesCollected - totalGas)

    const builtSections = []
    let secNum = 1
    const includeAny = sectionsSelected?.sales || sectionsSelected?.delivery || sectionsSelected?.customer || sectionsSelected?.items

    if (sectionsSelected?.sales || !includeAny) {
      builtSections.push(buildSalesSection(`${secNum++}. Sales Records`))
    }
    if (sectionsSelected?.delivery) {
      builtSections.push({
        kind: 'kv-banner',
        title: `${secNum++}. Delivery Finance Overview`,
        pairs: [
          ['Delivery Fees Collected', formatPdfPeso(feesCollected)],
          ['Gas / Fuel Expenses', formatPdfPeso(totalGas)],
          ['Net Delivery Income', formatPdfPeso(netDelivery)],
          ['Online Deliveries', String(deliveryRecords.length)],
        ],
      })
      builtSections.push(buildDeliverySection(`${secNum++}. Delivery Records`))
    }
    if (sectionsSelected?.customer) {
      builtSections.push(buildCustomerSection(`${secNum++}. Customer Records`))
    }
    if (sectionsSelected?.items) {
      builtSections.push(buildTopItemsSection(`${secNum++}. Top Selling Items`))
    }

    return {
      reportTitle: 'Full Operations Report',
      coverageLabel,
      statusFilterLabel: statusFilter,
      preparedByName: signer.name,
      preparedByRole: signer.role,
      orientation: 'landscape',
      generatedAt,
      logoJpeg,
      kpis: [
        { label: 'Total Sales Revenue', value: formatPdfPeso(totalSales), accent: true },
        { label: 'Total Orders', value: String(salesRecords.length) },
        { label: 'Delivery Orders', value: String(deliveryRecords.length) },
        {
          label: 'Net Delivery Income',
          value: formatPdfPeso(netDelivery),
          valueColor: netDelivery >= 0 ? COLORS.greenText : COLORS.redText,
        },
      ],
      sections: builtSections,
    }
  }

  // ---- Default Template: Sales Summary Report ----
  const totalSales = salesRecords.reduce((s, r) => s + (Number(r.amount) || 0), 0)
  const avgOrder = salesRecords.length > 0 ? totalSales / salesRecords.length : 0
  const onlineCount = salesRecords.filter((r) => String(r.type || '').toLowerCase().includes('online')).length
  const walkinCount = salesRecords.length - onlineCount

  return {
    reportTitle: 'Sales Summary Report',
    coverageLabel,
    statusFilterLabel: statusFilter,
    preparedByName: signer.name,
    preparedByRole: signer.role,
    orientation: 'landscape',
    generatedAt,
    logoJpeg,
    kpis: [
      { label: 'Total Revenue', value: formatPdfPeso(totalSales), accent: true },
      { label: 'Total Orders', value: String(salesRecords.length) },
      { label: 'Average Order Value', value: formatPdfPeso(avgOrder) },
      { label: 'Channel Split', value: `${onlineCount} Online / ${walkinCount} Walk-in` },
    ],
    sections: [buildSalesSection('Sales Transactions Breakdown')],
  }
}
