import { useEffect, useMemo, useState } from 'react'
import { LuCamera, LuChevronLeft, LuChevronRight, LuFuel, LuPlus, LuTrash2 } from 'react-icons/lu'
import {
  IconClose,
  IconDownload,
  IconFile,
  IconSearch,
} from './Icons'
import { gasExpensesApi, getStoredUser, menuApi, reportsApi } from '../api/client'
import { useAuth } from '../context/AuthContext'
import EmptyState from './EmptyState'
import CustomSelect from './CustomSelect'
import PaginationControls from './PaginationControls'
import ProofPhotoModal from './ProofPhotoModal'
import { ListRowsSkeleton, StatCardsSkeleton, TableRowsSkeleton } from './Skeleton'
import {
  formatManilaDate,
  formatManilaDateTime,
  getManilaDateYmd,
  getManilaStartOfDayMs,
  getManilaYearMonth,
} from '../utils/manilaTime'
import {
  buildMoreBitesReportPdfSpec,
  buildReportPdfBytes,
  loadLogoJpeg,
} from '../utils/reportPdfGenerator'
import logoImg from '../assets/logo.png'
import './RecordsReports.css'

function peso(n) {
  return `₱${Number(n).toLocaleString('en-PH')}`
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`
}

function formatUserRole(role) {
  if (!role) return 'Owner'
  const r = String(role).toLowerCase().trim()
  if (r === 'super_admin' || r === 'owner') return 'Owner'
  if (r === 'admin' || r === 'supervisor') return 'Admin/Supervisor'
  if (r === 'cashier') return 'Cashier'
  if (r === 'driver' || r === 'rider') return 'Rider'
  return r.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

function getSignerInfo(user) {
  const currentUser = user || getStoredUser()
  const name =
    currentUser?.name ||
    [currentUser?.first_name || currentUser?.firstName, currentUser?.last_name || currentUser?.lastName]
      .filter(Boolean)
      .join(' ') ||
    'John Owner'
  const role = formatUserRole(currentUser?.role || 'super_admin')
  return { name, role, label: `${name} (${role})` }
}

function exportCsv(filename, headers, rows, options = {}) {
  const lines = rows.map((row) =>
    row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','),
  )
  const topLines = options?.isGrouped
    ? [`"${String(options.title || 'Delivery Transaction Report').replace(/"/g, '""')}"`, '']
    : [headers.join(',')]
  const blob = new Blob([[...topLines, ...lines].join('\n')], {
    type: 'text/csv;charset=utf-8;',
  })
  downloadBlob(blob, filename)
  return blob
}

async function exportXlsx(filename, title, headers, rows, options = {}) {
  const sheetRows = options?.isGrouped
    ? [[title, '', '', '', ''], ['', '', '', '', ''], ...rows]
    : [headers, ...rows]

  if (typeof window !== 'undefined' && window.XLSX) {
    const ws = window.XLSX.utils.aoa_to_sheet(sheetRows)
    const wb = window.XLSX.utils.book_new()
    window.XLSX.utils.book_append_sheet(wb, ws, 'Report')
    const wbout = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
    const blob = new Blob([wbout], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=utf-8;',
    })
    downloadBlob(blob, filename)
    return blob
  }

  const xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Report">
  <Table>
   ${sheetRows
     .map(
       (r) =>
         `<Row>${r
           .map((cell) => `<Cell><Data ss:Type="String">${escapeXml(cell)}</Data></Cell>`)
           .join('')}</Row>`,
     )
     .join('\n   ')}
  </Table>
 </Worksheet>
</Workbook>`
  const blob = new Blob([xml], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=utf-8;',
  })
  downloadBlob(blob, filename)
  return blob
}

/* ============================================================================
 * PROMPT 52 DIAGNOSTIC REPORT:
 * 1. Status Filter Audit across Reports Tabs:
 *    - Sales Records (`tab === 'all'`): Previously displayed orders of every status
 *      mixed together (Completed, Ready, Out for Delivery, Pending, Cancelled)
 *      with no status filter dropdown.
 *    - Delivery Records (`tab === 'delivery'`): Already possessed `deliveryStatus`
 *      dropdown filter ('All Statuses', 'Preparing', 'Out for Delivery', 'Completed', 'Cancelled').
 *    - Customer Records (`tab === 'customer'`): Already possessed `customerStatus`
 *      dropdown filter ('All Customers', 'Frequent', 'Regular', 'New').
 *    - Resolution: Added `salesStatus` filter state defaulting to `'Completed'` on page load,
 *      matching the Dashboard Total Sales calculation rule (Prompt 51 — Total Sales counts
 *      status = Completed only). Provided options: 'Completed', 'All Statuses', 'Ready',
 *      'Out for Delivery', 'Pending', 'Cancelled'. Applied this filter to both the on-screen table
 *      and the Generate Report modal exports (PDF/CSV/XLSX) via `reportsApi.generate({ status })`.
 *
 * 2. PDF Peso Sign Rendering ("– 380" vs "₱380"):
 *    - Cause: Font-encoding limitation of the standard PDF Type 1 /Helvetica font, NOT a
 *      data-passing or formatting bug in how amounts were passed to the PDF template.
 *    - Mechanism: The application passed the UTF-8 string `"₱380"` (bytes 0xE2 0x82 0xB1 0x33 0x38 0x30).
 *      However, PDF 1.4 standard Type 1 fonts (/Helvetica) rely on standard 8-bit WinAnsiEncoding
 *      (Windows-1252 / ISO-8859-1), which lacks a character code or glyph for the Philippine
 *      Peso sign (₱, Unicode U+20B1). When PDF readers parsed unmapped multi-byte UTF-8 sequences
 *      against single-byte WinAnsi tables, byte 0x96 (WinAnsi En Dash "–") or reader fallbacks
 *      substituted an en-dash, rendering "– 380" instead of "₱380".
 *    - Resolution: Implemented a native Type 3 vector glyph (/peso) assigned to character code \200 (128),
 *      accompanied by an Adobe UCS /ToUnicode CMap mapping <80> directly to <20B1>. The PDF stream
 *      encodes "₱" to \200 with font /F2 (Type 3) and surrounding text with /F1 (Helvetica), rendering
 *      a crisp, authentic Philippine Peso symbol and allowing text copying to extract the true "₱" character.
 *      Also updated `peso(n)` helper to format as `₱${Number(n).toLocaleString('en-PH')}` without spaces.
 * ============================================================================
 */


async function exportPdf(filename, pdfOptions) {
  const logoJpeg = await loadLogoJpeg(logoImg)
  const spec = buildMoreBitesReportPdfSpec({
    ...pdfOptions,
    logoJpeg,
  })
  const pdfBytes = buildReportPdfBytes(spec)
  const blob = new Blob([pdfBytes], { type: 'application/pdf' })
  downloadBlob(blob, filename)
  return blob
}

function getFileTypeColor(file) {
  const name = (file?.name || '').toLowerCase()
  const fmt = (file?.format || '').toLowerCase()
  if (name.endsWith('.pdf') || fmt === 'pdf') {
    return { color: '#e53935', bg: '#fdeaea', label: 'PDF' }
  }
  if (name.endsWith('.csv') || fmt === 'csv') {
    return { color: '#2e9b4a', bg: '#e8f6ec', label: 'CSV' }
  }
  return { color: '#2f7de0', bg: '#e8f1fc', label: 'XLSX' }
}

function getItemCategory(name) {
  const n = (name || '').toLowerCase()
  if (n.includes('pizza')) return 'Pizza'
  if (n.includes('burger')) return 'Burgers'
  if (n.includes('wing') || n.includes('fries') || n.includes('sides')) return 'Sides'
  if (n.includes('sprite') || n.includes('coke') || n.includes('tea') || n.includes('drink') || n.includes('beverage')) return 'Beverages'
  if (n.includes('ube') || n.includes('cake') || n.includes('dessert') || n.includes('ice cream')) return 'Dessert'
  if (n.includes('meal') || n.includes('deal') || n.includes('combo')) return 'Combos'
  return 'Main'
}

function formatTrendBadge(item) {
  const raw = String(item?.change ?? '').trim()
  const dir = item?.trend_direction

  if (dir === 'up' || raw.startsWith('+') || raw.includes('↑')) {
    const clean = raw.replace(/^[+↑\s]+/, '')
    return { label: `↑ ${clean}`, badgeClass: 'up' }
  }
  if (dir === 'down' || (raw.startsWith('-') && raw !== '-' && raw !== '—') || raw.includes('↓')) {
    const clean = raw.replace(/^[-↓\s]+/, '')
    return { label: `↓ ${clean}`, badgeClass: 'down' }
  }
  if (dir === 'flat' || raw === '0%') {
    return { label: '0%', badgeClass: 'neutral' }
  }
  if (raw.toLowerCase() === 'new') {
    return { label: 'New', badgeClass: 'neutral' }
  }
  return { label: 'No prior data', badgeClass: 'neutral' }
}

function getStatusBadgeClass(status) {
  const s = String(status || '').toLowerCase().trim().replace(/\s+/g, '-')
  if (s === 'completed' || s === 'paid') return 'completed'
  if (s === 'preparing') return 'preparing'
  if (s === 'out-for-delivery' || s === 'out for delivery') return 'out-for-delivery'
  if (s === 'pending') return 'pending'
  if (s === 'cancelled') return 'cancelled'
  if (s === 'no-show') return 'no-show'
  if (s === 'no-show-pending') return 'no-show-pending'
  return 'preparing'
}

export default function RecordsReports({ user: propUser }) {
  const auth = useAuth()
  const currentUser = propUser || auth?.user || getStoredUser()

  const [allRecords, setAllRecords] = useState([])
  const [deliveryRecords, setDeliveryRecords] = useState([])
  const [customerRecords, setCustomerRecords] = useState([])
  const [customerTotalPages, setCustomerTotalPages] = useState(1)
  const [customerTotalCount, setCustomerTotalCount] = useState(0)
  const [customerLoading, setCustomerLoading] = useState(false)
  const [topItems, setTopItems] = useState([])
  const [exportsList, setExportsList] = useState([])
  const [reportStats, setReportStats] = useState({
    total_sales_today: 0,
    completed_deliveries: 0,
    avg_delivery_time: 0,
    total_orders: 0,
  })
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState('all')

  useEffect(() => {
    Promise.all([
      reportsApi.get(),
      menuApi.topSelling().catch(() => null),
    ])
      .then(([r, topRes]) => {
        const d = r.data?.data || r.data || {}
        const topData = topRes?.data?.data || d.top_items || []
        setAllRecords(Array.isArray(d.all_records) ? d.all_records : [])
        setDeliveryRecords(Array.isArray(d.delivery_records) ? d.delivery_records : [])
        setCustomerRecords(Array.isArray(d.customer_records) ? d.customer_records : [])
        setTopItems(Array.isArray(topData) ? topData : [])
        setExportsList(Array.isArray(d.exports) ? d.exports : [])
        if (d.delivery_finance?.gas_expenses) {
          setGasExpenses(Array.isArray(d.delivery_finance.gas_expenses) ? d.delivery_finance.gas_expenses : [])
        }
        if (d.no_show_summary) {
          setNoShowSummary(d.no_show_summary)
        }
        if (Array.isArray(d.drivers)) {
          setDriversList(d.drivers)
        }
        setReportStats(
          d.stats || {
            total_sales_today: 0,
            completed_deliveries: 0,
            avg_delivery_time: 0,
            total_orders: 0,
          },
        )
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])
  const [gasExpenses, setGasExpenses] = useState([])
  const [noShowSummary, setNoShowSummary] = useState({
    no_show_count: 0,
    pending_review_count: 0,
    no_show_loss: 0,
    recent_no_shows: [],
  })
  const [driversList, setDriversList] = useState([])
  const [gasModalOpen, setGasModalOpen] = useState(false)
  const [gasHistoryOpen, setGasHistoryOpen] = useState(false)
  const [gasDate, setGasDate] = useState(() => getLocalTodayString())
  const [gasAmount, setGasAmount] = useState('')
  const [gasDriverId, setGasDriverId] = useState('')
  const [gasNote, setGasNote] = useState('')
  const [gasSubmitting, setGasSubmitting] = useState(false)
  const [deletingGasId, setDeletingGasId] = useState(null)
  const [exportingTop, setExportingTop] = useState(false)
  const [proofPreview, setProofPreview] = useState(null)
  const [gasError, setGasError] = useState('')
  const [salesSearch, setSalesSearch] = useState('')
  const [salesStatus, setSalesStatus] = useState('Completed')
  const [deliverySearch, setDeliverySearch] = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [deliveryStatus, setDeliveryStatus] = useState('All Statuses')
  const [customerStatus, setCustomerStatus] = useState('All Customers')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [generateOpen, setGenerateOpen] = useState(false)
  const [topOpen, setTopOpen] = useState(false)
  const [exportsOpen, setExportsOpen] = useState(false)
  const [historySearch, setHistorySearch] = useState('')
  const [historyFormat, setHistoryFormat] = useState('All Format')
  const [historyDate, setHistoryDate] = useState('All Dates')
  const [format, setFormat] = useState('Sales Summary Report')
  const [exportAs, setExportAs] = useState('PDF')
  const [page, setPage] = useState(1)

  /*
   * PROMPT 47 DIAGNOSTIC REPORT — Replace Period Dropdown with From/To Date Range:
   * 1. Previous `Period` Dropdown Values:
   *    - Supported 4 options: `'Daily'`, `'Weekly'` (default), `'Monthly'`, and `'Yearly'`.
   * 2. How `Period` and Single `Date` (`reportDate`) Were Previously Used:
   *    - `reportDate` (`useState(() => new Date().toISOString().slice(0, 10))`) was bound only to
   *      the single `<input type="date">` in the Generate Report modal and reset in `handleCancel()`.
   *      It was never read by `getReportData()`, `triggerFileDownload()`, or `generateReport()`, and
   *      was never sent to the backend.
   *    - `period` was only interpolated as a text label into the exported report title
   *      (`Sales Summary Report (${periodValue})`) and filename (`${selectedFormat}_${selectedPeriod}.${ext}`).
   *      Neither the frontend nor the backend computed an actual date range from `period` + `reportDate`
   *      or filtered records by it.
   * 3. Endpoint & Parameter Names on "Generate & Download":
   *    - Previously, `generateReport()` built the file client-side from unfiltered state arrays and
   *      called `POST /api/reports/log-export` (`reportsApi.logExport`) with
   *      `{ name, format, size, size_bytes, type, role }`, while `POST /api/reports/generate`
   *      (`reportsApi.generate`) expected `{ period, format_type, export_as, size, size_bytes }`.
   *    - Now, `generateReport()` validates `reportFromDate` and `reportToDate` (ensuring `From <= To`
   *      and neither date is in the future relative to today without silently auto-correcting), sends
   *      `from_date` and `to_date` (`YYYY-MM-DD`) to `POST /api/reports/generate` (`ReportController::generate`)
   *      to retrieve records filtered to `[from_date, to_date]`, exports the filtered file, and logs the
   *      export with `from_date` and `to_date` via `POST /api/reports/log-export`.
   */
  function getLocalTodayString() {
    return getManilaDateYmd()
  }

  function validateReportDateRange(fromVal, toVal) {
    if (!fromVal || !toVal) {
      return 'Please select both From and To dates.'
    }
    const today = getLocalTodayString()
    if (fromVal > today && toVal > today) {
      return 'Neither the "From" date nor the "To" date can be in the future.'
    }
    if (fromVal > today) {
      return 'The "From" date cannot be in the future.'
    }
    if (toVal > today) {
      return 'The "To" date cannot be in the future.'
    }
    if (fromVal > toVal) {
      return 'The "From" date cannot be later than the "To" date.'
    }
    return ''
  }

  function filterArrayByDateRange(items, fromVal, toVal, field = 'datetime') {
    if (!Array.isArray(items)) return []
    if (!fromVal && !toVal) return items
    return items.filter((item) => {
      const raw = item?.[field]
      if (!raw || raw === '—') return false
      const datePart = String(raw).slice(0, 10)
      if (fromVal && datePart < fromVal) return false
      if (toVal && datePart > toVal) return false
      return true
    })
  }

  const [reportFromDate, setReportFromDate] = useState(() => getLocalTodayString())
  const [reportToDate, setReportToDate] = useState(() => getLocalTodayString())
  const [reportDateError, setReportDateError] = useState('')
  const [generatingReport, setGeneratingReport] = useState(false)
  const [sections, setSections] = useState({
    sales: true,
    delivery: true,
    customer: true,
    items: true,
  })

  function getReportData(formatType, rangeLabel, recordsOverride = null) {
    let sourceAll = recordsOverride?.all_records ?? allRecords
    if (salesStatus !== 'All Statuses') {
      sourceAll = sourceAll.filter((r) => (r.status || '').toLowerCase() === salesStatus.toLowerCase())
    }
    let sourceDelivery = recordsOverride?.delivery_records ?? deliveryRecords
    if (salesStatus !== 'All Statuses') {
      sourceDelivery = sourceDelivery.filter((r) => (r.status || '').toLowerCase() === salesStatus.toLowerCase())
    }
    const sourceCustomer = recordsOverride?.customer_records ?? customerRecords
    const sourceTopItems = recordsOverride?.top_items ?? topItems
    const statusSuffix = salesStatus !== 'All Statuses' ? ` - ${salesStatus}` : ''

    if (formatType === 'Delivery Transaction Report') {
      const headers = ['Customer Name', 'D.R. Number', 'Quantity', 'Customer Address', 'Time', 'Remarks']
      const groupedMap = new Map()

      const sortedDeliveries = [...sourceDelivery].sort((a, b) => {
        const riderA = String(a.rider || a.driver || 'Unassigned')
        const riderB = String(b.rider || b.driver || 'Unassigned')
        const cmpRider = riderA.localeCompare(riderB)
        if (cmpRider !== 0) return cmpRider
        const dateA = String(a.delivery_date || a.datetime || '')
        const dateB = String(b.delivery_date || b.datetime || '')
        return dateA.localeCompare(dateB)
      })

      for (const r of sortedDeliveries) {
        const riderName = r.rider || r.driver || 'Unassigned'
        const delivDate = r.delivery_date || (r.datetime ? String(r.datetime).slice(0, 10) : getLocalTodayString())
        const groupKey = `${riderName}___${delivDate}`
        if (!groupedMap.has(groupKey)) {
          let formattedDateStr = delivDate
          try {
            formattedDateStr = formatManilaDate(delivDate, {
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })
          } catch {}

          groupedMap.set(groupKey, {
            rider: riderName,
            date: delivDate,
            formattedDate: formattedDateStr,
            truckName: r.vehicle_name || r.truck_name || 'Motorcycle',
            plateNumber: r.plate_number || r.plate_no || 'N/A',
            rows: [],
          })
        }

        let remarksText = r.remarks
        if (!remarksText) {
          if (String(r.status || '').toLowerCase() === 'cancelled') {
            remarksText = r.cancellation_reason
              ? `Cancelled: ${r.cancellation_reason}`
              : 'Order cancelled'
          } else if (Array.isArray(r.reported_issues) && r.reported_issues.length > 0) {
            remarksText = r.reported_issues
              .map((iss) => {
                const label = String(iss.issue || 'Delivery Issue').trim()
                const notes = String(iss.notes || '').trim()
                if (notes) {
                  return label.toLowerCase() === 'other' ? `Other: ${notes}` : `${label} (${notes})`
                }
                return label
              })
              .join('; ')
          } else {
            remarksText = 'Delivery completed successfully without any incidents.'
          }
        }

        const drNumber = String(r.dr_number || r.id || '').replace(/^#ORD-/, '') || String(r.id || '')
        const delivTime = r.delivery_time || r.time || '--'
        const qty = Number(r.quantity ?? 1)

        groupedMap.get(groupKey).rows.push([
          r.customer || 'Customer',
          drNumber,
          String(qty),
          r.address || 'N/A',
          delivTime,
          remarksText,
        ])
      }

      const groups = Array.from(groupedMap.values())
      const flatGroupedRows = []
      if (groups.length === 0) {
        flatGroupedRows.push(['No delivery transactions found', '—', '—', '—', '—', '—'])
      } else {
        groups.forEach((g, idx) => {
          if (idx > 0) {
            flatGroupedRows.push(['', '', '', '', '', ''])
          }
          flatGroupedRows.push([`Transaction Group #${idx + 1}`, '', '', '', '', ''])
          flatGroupedRows.push(['DELIVERY INFORMATION', '', '', '', '', ''])
          flatGroupedRows.push(['Vehicle Type:', g.truckName, 'Driver Name:', g.rider, '', ''])
          flatGroupedRows.push(['Plate Number:', g.plateNumber, 'Delivery Date:', g.formattedDate, '', ''])
          flatGroupedRows.push(['DELIVERY TRANSACTIONS', '', '', '', '', ''])
          flatGroupedRows.push(headers)
          g.rows.forEach((row) => flatGroupedRows.push(row))
        })
      }

      return {
        title: `Delivery Transaction Report${statusSuffix} (${rangeLabel})`,
        headers,
        rows: flatGroupedRows,
        groups,
        isGrouped: true,
        salesRecords: sourceAll,
        deliveryRecords: sourceDelivery,
        customerRecords: sourceCustomer,
        topItems: sourceTopItems,
      }
    }

    if (formatType === 'Sales Per Delivery Person' || formatType === 'Delivery Records' || formatType === 'Delivery Summary Report') {
      const headers = ['Order ID', 'Driver Name', 'Date & Time', 'Delivery Time', 'Distance', 'Delivery Fee', 'Status']
      const rows = sourceDelivery.map((r) => [
        r.id,
        r.driver || r.rider || 'Unassigned',
        r.datetime,
        r.time,
        r.distance,
        peso(r.delivery_fee ?? 40),
        r.status,
      ])
      return {
        title: `Sales Per Delivery Person${statusSuffix} (${rangeLabel})`,
        headers,
        rows,
        salesRecords: sourceAll,
        deliveryRecords: sourceDelivery,
        customerRecords: sourceCustomer,
        topItems: sourceTopItems,
      }
    }

    /* PROMPT 39 DIAGNOSTIC NOTE:
     * Removed 'Email' header and `r.email` data cell from Customer Records export.
     * In RecordsReports.jsx ("Customer Records" tab table, lines 930-979), the table
     * already displays only: Customer Name, Total Orders, Total Spent, Loyalty Points,
     * Last Order Date, and Status (no Customer ID or Email Address columns).
     * In CustomerManagement.jsx ("Registered Customers" screen), Customer ID and Email Address
     * were removed from the table columns, Customer Details modal, and search filter.
     */
    if (formatType === 'Customer Records' || formatType === 'Customer Summary Report') {
      const headers = ['Customer Name', 'Contact Number', 'Total Orders', 'Total Spent', 'Loyalty Points', 'Status']
      const rows = sourceCustomer.map((r) => [
        r.name || `${r.first_name || ''} ${r.last_name || ''}`.trim() || 'Customer',
        r.phone || '--',
        String(r.total_orders ?? r.totalOrders ?? r.orders_count ?? r.orders ?? 0),
        peso(r.total_spent ?? r.totalSpent ?? r.spent ?? 0),
        r.points ?? `${r.loyalty_points ?? 0} pts`,
        r.status || r.freq || 'Active',
      ])
      return {
        title: `Customer Records (${rangeLabel})`,
        headers,
        rows,
        salesRecords: sourceAll,
        deliveryRecords: sourceDelivery,
        customerRecords: sourceCustomer,
        topItems: sourceTopItems,
      }
    }

    /* PROMPT 42 DIAGNOSTIC REPORT:
     * 1. Top Selling Items Trend Calculation:
     *    - Backend `TopSellingService::getTopSelling()` compares units sold in the current 30-day
     *      window (`now()-30d` to `now()`) against the previous 30-day window (`now()-60d` to `now()-30d`).
     *    - Why every item previously displayed "—":
     *      All 15 existing orders in the `orders` table were created between `2026-09-02` and `2026-09-24`
     *      (< 30 days of order history), so the previous 30-day window (`60d..30d`) legitimately returned
     *      0 rows (`$priorUnitsMap = []`), causing every item to fall back to `'—'`.
     *    - Replaced the unexplained `'—'` fallback with a clear `'No prior data'` muted badge when
     *      prior-period sales are 0, while automatically rendering `↑ X%` (green) or `↓ X%` (red)
     *      when prior-period sales exist.
     *    - Cleaned up and archived the test menu item `"Try kog add"` (`menu_items.id = 18`) so it no
     *      longer skews Top Selling Items rankings.
     * 2. Recent Exported Reports Hardcoded "1.2 MB" Data:
     *    - `exportsList` reads from the real `exported_reports` MySQL table (`GET /api/reports`).
     *    - Why 4 out of 5 entries showed `"1.2 MB"`:
     *      Rows #1–#5 in `exported_reports` were created via `ReportController::generate()`, which had
     *      a hardcoded default `'size' => $data['size'] ?? '1.2 MB'`, while Row #6 (`Full_Report_Weekly.pdf`)
     *      was logged via `logExport` with its real byte size (`870.0 B`). Slicing the 5 most recent rows
     *      displayed Row #6 (`870.0 B`) plus Rows #5–#2 (all `'1.2 MB'`).
     *    - Removed the 5 legacy `'1.2 MB'` rows from `exported_reports` and removed all `'1.2 MB'`
     *      fallbacks here and in `ReportController.php`, computing real byte size via `formatBytes(blob.size)`.
     */
    if (formatType === 'Top Selling Items') {
      const headers = ['Rank', 'Item Name', 'Category', 'Units Sold', 'Trend']
      const rows = sourceTopItems.slice(0, 10).map((item, i) => [
        `#${i + 1}`,
        item.name,
        item.category || getItemCategory(item.name),
        `${item.units ?? item.units_sold ?? 0} units`,
        formatTrendBadge(item).label,
      ])
      return {
        title: `Top Selling Items (${rangeLabel})`,
        headers,
        rows,
        salesRecords: sourceAll,
        deliveryRecords: sourceDelivery,
        customerRecords: sourceCustomer,
        topItems: sourceTopItems,
      }
    }

    if (formatType === 'Full Report') {
      const headers = ['Order ID', 'Customer Name', 'Date & Time', 'Order Type', 'Total Amount', 'Payment Method', 'Status']
      const rows = sourceAll.map((r) => [
        r.id,
        r.customer,
        r.datetime,
        r.type,
        peso(r.amount),
        r.payment,
        r.status,
      ])
      return {
        title: `Full Sales Report${statusSuffix} (${rangeLabel})`,
        headers,
        rows,
        salesRecords: sourceAll,
        deliveryRecords: sourceDelivery,
        customerRecords: sourceCustomer,
        topItems: sourceTopItems,
      }
    }

    const headers = ['Order ID', 'Customer Name', 'Date & Time', 'Order Type', 'Total Amount', 'Payment Method', 'Status']
    const rows = sourceAll.map((r) => [
      r.id,
      r.customer,
      r.datetime,
      r.type,
      peso(r.amount),
      r.payment,
      r.status,
    ])
    return {
      title: `Sales Summary Report${statusSuffix} (${rangeLabel})`,
      headers,
      rows,
      salesRecords: sourceAll,
      deliveryRecords: sourceDelivery,
      customerRecords: sourceCustomer,
      topItems: sourceTopItems,
    }
  }

  function handleCancel() {
    const today = getLocalTodayString()
    setFormat('Sales Summary Report')
    setExportAs('PDF')
    setReportFromDate(today)
    setReportToDate(today)
    setReportDateError('')
    setGeneratingReport(false)
    setSections({
      sales: true,
      delivery: true,
      customer: true,
      items: true,
    })
    setGenerateOpen(false)
  }

  async function triggerFileDownload(fileName, formatType, rangeLabel, exportType, recordsOverride = null, extraMeta = {}) {
    const {
      title,
      headers,
      rows: reportRows,
      groups,
      isGrouped,
      salesRecords,
      deliveryRecords: resolvedDeliveries,
      customerRecords: resolvedCustomers,
      topItems: resolvedTopItems,
    } = getReportData(formatType, rangeLabel, recordsOverride)
    const normalizedExport = (exportType || 'PDF').toUpperCase()
    let blob = null
    const exportOptions = { title, groups, isGrouped: Boolean(isGrouped) }
    if (normalizedExport === 'CSV') {
      blob = exportCsv(fileName, headers, reportRows, exportOptions)
    } else if (normalizedExport === 'PDF') {
      const rangeMatch = String(rangeLabel || '').match(/(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})/)
      const fromDate = extraMeta.fromDate || rangeMatch?.[1] || null
      const toDate = extraMeta.toDate || rangeMatch?.[2] || null
      const normalizedTop = (resolvedTopItems || []).map((item) => ({
        ...item,
        category: item.category || getItemCategory(item.name),
        change: formatTrendBadge(item).label,
      }))
      blob = await exportPdf(fileName, {
        formatType,
        fromDate,
        toDate,
        rangeLabel,
        statusFilter: salesStatus,
        signer: getSignerInfo(currentUser),
        sectionsSelected: extraMeta.sections || sections,
        salesRecords,
        deliveryRecords: resolvedDeliveries,
        deliveryGroups: groups || [],
        customerRecords: resolvedCustomers,
        topItems: normalizedTop,
        deliveryFinance: extraMeta.deliveryFinance || null,
      })
    } else {
      blob = await exportXlsx(fileName, title, headers, reportRows, exportOptions)
    }
    return blob
  }

  async function generateReport() {
    const validationError = validateReportDateRange(reportFromDate, reportToDate)
    if (validationError) {
      setReportDateError(validationError)
      return
    }
    setReportDateError('')

    const selectedFrom = reportFromDate
    const selectedTo = reportToDate
    const selectedFormat = format
    const selectedExportAs = exportAs
    const rangeLabel = `${selectedFrom} to ${selectedTo}`
    const ext = selectedExportAs.toLowerCase() === 'csv' ? 'csv' : selectedExportAs.toLowerCase() === 'xlsx' || selectedExportAs.toLowerCase() === 'excel' ? 'xlsx' : 'pdf'
    const statusSlug = salesStatus !== 'All Statuses' ? `_${salesStatus.replace(/\s+/g, '_')}` : ''
    const fileName = `${selectedFormat.replace(/\s+/g, '_')}${statusSlug}_${selectedFrom}_to_${selectedTo}.${ext}`

    setGeneratingReport(true)

    let filteredDataset = null
    let filteredFinance = null
    try {
      const genRes = await reportsApi.generate({
        from_date: selectedFrom,
        to_date: selectedTo,
        format_type: selectedFormat,
        export_as: selectedExportAs,
        status: salesStatus,
        sections,
        create_export_record: false,
      })
      filteredDataset = genRes?.data?.data?.records || null
      filteredFinance = genRes?.data?.data?.delivery_finance || null
    } catch (err) {
      if (err?.response?.status === 422) {
        const errors = err.response?.data?.errors || {}
        const firstMsg =
          errors.from_date?.[0] ||
          errors.to_date?.[0] ||
          err.response?.data?.message ||
          'Invalid date range selected.'
        setReportDateError(firstMsg)
        setGeneratingReport(false)
        return
      }
      console.warn('Fallback to client-side date range filtering for report generation:', err)
      const baseFilteredAll =
        salesStatus === 'All Statuses'
          ? allRecords
          : allRecords.filter((r) => (r.status || '').toLowerCase() === salesStatus.toLowerCase())
      filteredDataset = {
        all_records: filterArrayByDateRange(baseFilteredAll, selectedFrom, selectedTo, 'datetime'),
        delivery_records: filterArrayByDateRange(deliveryRecords, selectedFrom, selectedTo, 'datetime'),
        customer_records: filterArrayByDateRange(customerRecords, selectedFrom, selectedTo, 'last'),
        top_items: topItems,
      }
    }

    let blob = null
    try {
      blob = await triggerFileDownload(fileName, selectedFormat, rangeLabel, selectedExportAs, filteredDataset, {
        fromDate: selectedFrom,
        toDate: selectedTo,
        sections,
        deliveryFinance: filteredFinance,
      })
    } catch (err) {
      console.error(err)
      setGeneratingReport(false)
      alert(err.message || 'Failed to generate report.')
      return
    }

    const sizeBytes = blob?.size || 0
    const calculatedSize = formatBytes(sizeBytes)

    try {
      const { data } = await reportsApi.logExport({
        name: fileName,
        format: selectedExportAs,
        size: calculatedSize,
        size_bytes: sizeBytes,
        type: selectedFormat,
        role: currentUser?.role || 'super_admin',
        from_date: selectedFrom,
        to_date: selectedTo,
      })
      const report = data?.data || data
      setExportsList((prev) => [
        {
          id: report?.id || Date.now(),
          name: fileName,
          date: report?.date || formatManilaDate(new Date()),
          size: report?.size || calculatedSize,
          format: selectedExportAs,
          type: selectedFormat,
          role: report?.role || currentUser?.role || 'super_admin',
          from_date: selectedFrom,
          to_date: selectedTo,
          created_at: report?.created_at || new Date().toISOString(),
        },
        ...prev,
      ])
    } catch (err) {
      console.warn('Backend logExport call error, proceeding with local addition:', err)
      setExportsList((prev) => [
        {
          id: Date.now(),
          name: fileName,
          date: formatManilaDate(new Date()),
          size: calculatedSize,
          format: selectedExportAs,
          type: selectedFormat,
          role: currentUser?.role || 'super_admin',
          from_date: selectedFrom,
          to_date: selectedTo,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ])
    }

    handleCancel()
    setExportsOpen(true)
  }

  function handleDownloadExport(file) {
    const ext = file.name.split('.').pop()?.toUpperCase() || file.format?.toUpperCase() || 'PDF'
    const rangeMatch = String(file.name || '').match(/(\d{4}-\d{2}-\d{2})_to_(\d{4}-\d{2}-\d{2})/)
    const fromVal = file.from_date || rangeMatch?.[1] || null
    const toVal = file.to_date || rangeMatch?.[2] || null
    const rangeLabel = fromVal && toVal ? `${fromVal} to ${toVal}` : (file.date || getLocalTodayString())
    const override =
      fromVal && toVal
        ? {
            all_records: filterArrayByDateRange(allRecords, fromVal, toVal, 'datetime'),
            delivery_records: filterArrayByDateRange(deliveryRecords, fromVal, toVal, 'datetime'),
            customer_records: filterArrayByDateRange(customerRecords, fromVal, toVal, 'last'),
            top_items: topItems,
          }
        : null
    triggerFileDownload(file.name, file.type || 'Sales Summary Report', rangeLabel, ext, override, {
      fromDate: fromVal,
      toDate: toVal,
      sections: { sales: true, delivery: true, customer: true, items: true },
    }).catch(console.error)
  }
  const pageSize = 5

  useEffect(() => {
    if (tab !== 'customer') return
    let cancelled = false
    setCustomerLoading(true)
    reportsApi
      .customers({
        page,
        per_page: pageSize,
        search: customerSearch,
        status: customerStatus,
      })
      .then((res) => {
        if (cancelled) return
        const d = res.data || {}
        const items = d.data || []
        setCustomerRecords(Array.isArray(items) ? items : [])
        setCustomerTotalPages(d.last_page || 1)
        setCustomerTotalCount(d.total || 0)
      })
      .catch((err) => {
        if (cancelled) return
        console.error('Error fetching customers report:', err)
        setCustomerRecords([])
        setCustomerTotalPages(1)
        setCustomerTotalCount(0)
      })
      .finally(() => {
        if (!cancelled) setCustomerLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [tab, page, customerSearch, customerStatus])

  const filteredSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase()
    return allRecords.filter((r) => {
      const matchQuery =
        !q ||
        (r.id && r.id.toLowerCase().includes(q)) ||
        (r.customer && r.customer.toLowerCase().includes(q)) ||
        (r.items_sold && r.items_sold.toLowerCase().includes(q)) ||
        (r.items_summary && r.items_summary.toLowerCase().includes(q))

      let matchDate = true
      if (startDate || endDate) {
        const itemYmd = r.datetime ? String(r.datetime).slice(0, 10) : ''
        if (itemYmd && /^\d{4}-\d{2}-\d{2}$/.test(itemYmd)) {
          if (startDate && itemYmd < startDate) matchDate = false
          if (endDate && itemYmd > endDate) matchDate = false
        }
      }

      let matchStatus = true
      if (salesStatus !== 'All Statuses') {
        matchStatus = (r.status || '').toLowerCase() === salesStatus.toLowerCase()
      }

      return matchQuery && matchDate && matchStatus
    })
  }, [salesSearch, startDate, endDate, salesStatus, allRecords])

  const filteredDeliveries = useMemo(() => {
    const q = deliverySearch.trim().toLowerCase()
    return deliveryRecords.filter((r) => {
      const rowType = (r.order_type || r.type || 'Online Order').toLowerCase()
      if (rowType === 'dine-in' || rowType === 'takeout') return false

      const matchQuery =
        !q ||
        (r.id && r.id.toLowerCase().includes(q)) ||
        (r.customer && r.customer.toLowerCase().includes(q)) ||
        (r.rider && r.rider.toLowerCase().includes(q)) ||
        (r.driver && r.driver.toLowerCase().includes(q))

      let matchDate = true
      if (startDate || endDate) {
        const itemYmd = r.datetime ? String(r.datetime).slice(0, 10) : ''
        if (itemYmd && /^\d{4}-\d{2}-\d{2}$/.test(itemYmd)) {
          if (startDate && itemYmd < startDate) matchDate = false
          if (endDate && itemYmd > endDate) matchDate = false
        }
      }

      let matchStatus = true
      if (deliveryStatus !== 'All Statuses') {
        matchStatus = (r.status || '').toLowerCase() === deliveryStatus.toLowerCase()
      }

      return matchQuery && matchDate && matchStatus
    })
  }, [deliverySearch, startDate, endDate, deliveryStatus, deliveryRecords])

  const deliveryFinanceCalculated = useMemo(() => {
    const completedDelivs = filteredDeliveries.filter(
      (r) => (r.status || '').toLowerCase() === 'completed'
    )
    const feesCollected = completedDelivs.reduce(
      (acc, r) => acc + (Number(r.delivery_fee) || 40),
      0
    )

    const filteredGas = gasExpenses.filter((e) => {
      if (!startDate && !endDate) return true
      const expDate = e.expense_date ? String(e.expense_date).slice(0, 10) : null
      if (!expDate) return false
      if (startDate && expDate < startDate) return false
      if (endDate && expDate > endDate) return false
      return true
    })

    const totalGas = filteredGas.reduce((acc, e) => acc + (Number(e.amount) || 0), 0)
    const netMargin = feesCollected - totalGas

    const dateScopedSales = filterArrayByDateRange(allRecords, startDate, endDate, 'datetime')
    const confirmedNoShows = dateScopedSales.filter(
      (r) => String(r.status || '').toLowerCase() === 'no-show'
    )
    const pendingNoShows = dateScopedSales.filter(
      (r) => String(r.status || '').toLowerCase() === 'no-show pending'
    )
    const hasFilter = Boolean(startDate || endDate)
    const noShowCount = hasFilter ? confirmedNoShows.length : (noShowSummary?.no_show_count ?? confirmedNoShows.length)
    const noShowPendingCount = hasFilter ? pendingNoShows.length : (noShowSummary?.pending_review_count ?? pendingNoShows.length)
    const noShowLoss = hasFilter
      ? confirmedNoShows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0)
      : (noShowSummary?.no_show_loss ?? confirmedNoShows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0))

    return {
      feesCollected,
      completedDeliveries: completedDelivs.length,
      totalGasExpense: totalGas,
      expenseCount: filteredGas.length,
      netMargin,
      filteredGasExpenses: filteredGas,
      noShowCount,
      noShowPendingCount,
      noShowLoss,
    }
  }, [filteredDeliveries, gasExpenses, allRecords, noShowSummary, startDate, endDate])

  const fetchGasExpenses = async () => {
    try {
      const res = await gasExpensesApi.list()
      const data = res.data?.data || {}
      setGasExpenses(Array.isArray(data.expenses) ? data.expenses : [])
    } catch (e) {
      console.error('Failed to fetch gas expenses:', e)
    }
  }

  const handleSaveGasExpense = async (e) => {
    if (e) e.preventDefault()
    setGasError('')

    const numAmount = parseFloat(gasAmount)
    if (isNaN(numAmount) || numAmount <= 0) {
      setGasError('Please enter a valid amount greater than 0.')
      return
    }
    if (!gasDate) {
      setGasError('Please select a valid expense date.')
      return
    }

    setGasSubmitting(true)
    try {
      const res = await gasExpensesApi.create({
        amount: numAmount,
        expense_date: gasDate,
        driver_id: gasDriverId ? parseInt(gasDriverId, 10) : null,
        note: gasNote.trim() || null,
      })

      const newExpense = res.data?.data
      if (newExpense) {
        setGasExpenses((prev) => [newExpense, ...prev])
      } else {
        await fetchGasExpenses()
      }

      setGasAmount('')
      setGasNote('')
      setGasDriverId('')
      setGasModalOpen(false)
    } catch (err) {
      console.error('Failed to log gas expense:', err)
      const msg = err.response?.data?.message || 'Failed to log gas expense. Please try again.'
      setGasError(msg)
    } finally {
      setGasSubmitting(false)
    }
  }

  const handleDeleteGasExpense = async (id) => {
    if (deletingGasId === id) return
    if (!window.confirm('Are you sure you want to remove this gas expense entry?')) {
      return
    }
    setDeletingGasId(id)
    try {
      await gasExpensesApi.delete(id)
      setGasExpenses((prev) => prev.filter((item) => item.id !== id))
    } catch (err) {
      console.error('Failed to delete gas expense:', err)
      alert(err.response?.data?.message || 'Failed to delete gas expense.')
    } finally {
      setDeletingGasId(null)
    }
  }

  const activeItems = tab === 'all' ? filteredSales : tab === 'delivery' ? filteredDeliveries : customerRecords
  const totalPages = tab === 'customer' ? customerTotalPages : Math.max(1, Math.ceil(activeItems.length / pageSize))
  const totalCount = tab === 'customer' ? customerTotalCount : activeItems.length
  const paginatedRows = tab === 'customer' ? customerRecords : activeItems.slice((page - 1) * pageSize, page * pageSize)

  const filteredExports = useMemo(() => {
    return exportsList.filter((file) => {
      const q = historySearch.trim().toLowerCase()
      const nameMatch = !q || (file.name || '').toLowerCase().includes(q)

      let formatMatch = true
      if (historyFormat !== 'All Format') {
        const ext = (file.name.split('.').pop() || file.format || '').toUpperCase()
        const fmt = (file.format || '').toUpperCase()
        formatMatch = ext === historyFormat.toUpperCase() || fmt === historyFormat.toUpperCase()
      }

      let dateMatch = true
      if (historyDate !== 'All Dates') {
        const fileTime = file.created_at
          ? new Date(file.created_at).getTime()
          : file.date
          ? new Date(file.date).getTime()
          : null
        if (fileTime && !isNaN(fileTime)) {
          if (historyDate === 'Today') {
            dateMatch = fileTime >= getManilaStartOfDayMs()
          } else if (historyDate === 'This Week') {
            dateMatch = fileTime >= getManilaStartOfDayMs() - 7 * 86400000
          } else if (historyDate === 'This Month') {
            dateMatch = fileTime >= getManilaStartOfDayMs(`${getManilaYearMonth()}-01`)
          }
        }
      }

      return nameMatch && formatMatch && dateMatch
    })
  }, [exportsList, historySearch, historyFormat, historyDate])

  const dynamicStats = useMemo(() => {
    if (!startDate && !endDate && (!salesStatus || salesStatus === 'Completed')) {
      const delivCount = Number(reportStats.completed_deliveries) || 0
      const avgMins = delivCount > 0 ? Number(reportStats.avg_delivery_time) || 0 : 0
      return {
        salesLabel: 'Total Sales Today',
        salesValue: reportStats.total_sales_today ?? 0,
        deliveriesLabel: 'Completed Deliveries Today',
        deliveriesValue: delivCount,
        avgTimeLabel: 'Avg. Delivery Time (Today)',
        avgTimeValue: avgMins,
        ordersLabel: 'Total Orders Today',
        ordersValue: reportStats.total_orders ?? 0,
      }
    }

    const completedSales = filteredSales.filter(
      (r) => (r.status || '').toLowerCase() === 'completed'
    )
    const totalSalesAmount = completedSales.reduce(
      (acc, r) => acc + (Number(r.amount) || 0),
      0
    )
    const completedDelivs = filteredDeliveries.filter(
      (r) => (r.status || '').toLowerCase() === 'completed'
    )
    const delivMinutes = completedDelivs
      .map((r) => {
        const match = String(r.time || '').match(/(\d+(?:\.\d+)?)/)
        return match ? parseFloat(match[1]) : null
      })
      .filter((m) => m !== null && m > 0)
    const avgMins = delivMinutes.length > 0
      ? Math.round(delivMinutes.reduce((a, b) => a + b, 0) / delivMinutes.length)
      : 0

    return {
      salesLabel: 'Total Sales (Filtered)',
      salesValue: totalSalesAmount,
      deliveriesLabel: 'Completed Deliveries (Filtered)',
      deliveriesValue: completedDelivs.length,
      avgTimeLabel: 'Avg. Delivery Time (Filtered)',
      avgTimeValue: avgMins,
      ordersLabel: 'Total Orders (Filtered)',
      ordersValue: tab === 'delivery' ? filteredDeliveries.length : filteredSales.length,
    }
  }, [startDate, endDate, salesStatus, reportStats, filteredSales, filteredDeliveries, tab])

  return (
    <div className="reports-page">
      <header className="reports-header">
        <h1 className="reports-title">Records & Reports</h1>
      </header>

      {/* 4 Stat Cards Row */}
      {loading ? (
        <StatCardsSkeleton
          count={4}
          gridClassName="reports-stats-grid"
          cardClassName="reports-stat-card"
          showIcon={false}
          labelFirst
        />
      ) : (
      <section className="reports-stats-grid">
        <article className="reports-stat-card">
          <div className="reports-stat-label">{dynamicStats.salesLabel}</div>
          <div className="reports-stat-value sales">{peso(dynamicStats.salesValue)}</div>
        </article>

        <article className="reports-stat-card">
          <div className="reports-stat-label">{dynamicStats.deliveriesLabel}</div>
          <div className="reports-stat-value">{dynamicStats.deliveriesValue}</div>
        </article>

        <article className="reports-stat-card">
          <div className="reports-stat-label">{dynamicStats.avgTimeLabel}</div>
          <div className="reports-stat-value">
            {dynamicStats.avgTimeValue > 0 ? `${dynamicStats.avgTimeValue} mins` : '-- mins'}
          </div>
        </article>

        <article className="reports-stat-card">
          <div className="reports-stat-label">{dynamicStats.ordersLabel}</div>
          <div className="reports-stat-value">{dynamicStats.ordersValue}</div>
        </article>
      </section>
      )}

      {/* Tabs Navigation */}
      <div className="reports-tabs-bar">
        {[
          { id: 'all', label: 'Sales Records' },
          { id: 'delivery', label: 'Delivery Records' },
          { id: 'customer', label: 'Customer Records' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`reports-tab-btn${tab === t.id ? ' active' : ''}`}
            onClick={() => {
              setTab(t.id)
              setPage(1)
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Main Table Container Card */}
      <section className="reports-main-card">
        {/* Filter Bar */}
        <div className="reports-filter-bar">
          <div className="reports-filter-left">
            {tab === 'all' && (
              <>
                <div className="reports-search-box">
                  <span className="reports-search-icon">
                    <IconSearch />
                  </span>
                  <input
                    type="search"
                    placeholder="Search Order ID..."
                    value={salesSearch}
                    onChange={(e) => {
                      setSalesSearch(e.target.value)
                      setPage(1)
                    }}
                  />
                </div>

                <div className="reports-date-filter">
                  <span>From</span>
                  <input
                    type="date"
                    className="reports-date-input"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value)
                      setPage(1)
                    }}
                  />
                  <span>To</span>
                  <input
                    type="date"
                    className="reports-date-input"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value)
                      setPage(1)
                    }}
                  />
                </div>

                <CustomSelect
                  className="reports-select-filter"
                  value={salesStatus}
                  onChange={(e) => {
                    setSalesStatus(e.target.value)
                    setPage(1)
                  }}
                >
                  <option>Completed</option>
                  <option>All Statuses</option>
                  <option>Ready</option>
                  <option>Out for Delivery</option>
                  <option>Pending</option>
                  <option>No-Show Pending</option>
                  <option>No-Show</option>
                  <option>Cancelled</option>
                </CustomSelect>
              </>
            )}

            {tab === 'delivery' && (
              <>
                <div className="reports-search-box">
                  <span className="reports-search-icon">
                    <IconSearch />
                  </span>
                  <input
                    type="search"
                    placeholder="Search Order ID or rider"
                    value={deliverySearch}
                    onChange={(e) => {
                      setDeliverySearch(e.target.value)
                      setPage(1)
                    }}
                  />
                </div>

                <div className="reports-date-filter">
                  <span>From</span>
                  <input
                    type="date"
                    className="reports-date-input"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value)
                      setPage(1)
                    }}
                  />
                  <span>To</span>
                  <input
                    type="date"
                    className="reports-date-input"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value)
                      setPage(1)
                    }}
                  />
                </div>

                <CustomSelect
                  className="reports-select-filter"
                  value={deliveryStatus}
                  onChange={(e) => {
                    setDeliveryStatus(e.target.value)
                    setPage(1)
                  }}
                >
                  <option>All Statuses</option>
                  <option>Preparing</option>
                  <option>Out for Delivery</option>
                  <option>No-Show Pending</option>
                  <option>No-Show</option>
                  <option>Completed</option>
                  <option>Cancelled</option>
                </CustomSelect>
              </>
            )}

            {tab === 'customer' && (
              <>
                <div className="reports-search-box">
                  <span className="reports-search-icon">
                    <IconSearch />
                  </span>
                  <input
                    type="search"
                    placeholder="Search customer name"
                    value={customerSearch}
                    onChange={(e) => {
                      setCustomerSearch(e.target.value)
                      setPage(1)
                    }}
                  />
                </div>

                <CustomSelect
                  className="reports-select-filter"
                  value={customerStatus}
                  onChange={(e) => {
                    setCustomerStatus(e.target.value)
                    setPage(1)
                  }}
                >
                  <option>All Customers</option>
                  <option>Frequent</option>
                  <option>Regular</option>
                  <option>New</option>
                </CustomSelect>
              </>
            )}
          </div>

          {(tab === 'all' || tab === 'delivery') && (
            <button
              type="button"
              className="reports-btn-generate"
              onClick={() => {
                if (tab === 'delivery') {
                  setFormat('Delivery Transaction Report')
                }
                setGenerateOpen(true)
              }}
            >
              <IconFile />
              Generate Report
            </button>
          )}
        </div>

        <div className="reports-table-wrapper">
          {tab === 'all' && (
            <table className="reports-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Order ID</th>
                  <th>Items Sold</th>
                  <th>Order Type</th>
                  <th>Total Amount</th>
                  <th>Payment Method</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableRowsSkeleton
                    rows={5}
                    shapes={['short', 'id', 'text', 'short', 'money', 'badge', 'badge']}
                  />
                ) : paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState
                        icon="receipt"
                        title="No transactions found"
                        subtitle="Try clearing your search or date filter."
                      />
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((r) => {
                    const statusClass = getStatusBadgeClass(r.status)
                    const payMethod = r.payment || 'COD'
                    const payClass = String(payMethod).toUpperCase() === 'COD' ? 'cod' : 'paid'
                    const displayId = r.id?.startsWith('#') ? r.id : `#${r.id}`

                    return (
                      <tr key={r.id}>
                        <td>{r.datetime}</td>
                        <td className="reports-order-id">{displayId}</td>
                        <td>{r.items_sold || r.items_summary || '—'}</td>
                        <td>{r.type}</td>
                        <td className="reports-total-amount">{peso(r.amount)}</td>
                        <td>
                          <span className={`reports-badge ${payClass}`}>{payMethod}</span>
                        </td>
                        <td>
                          <span
                            className={`reports-badge ${statusClass}`}
                            title={r.cancellation_reason ? `Reason: ${r.cancellation_reason}` : undefined}
                          >
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          )}

          {tab === 'delivery' && (
            <>
              {/* Delivery Finance Side-by-Side Comparison Banner */}
              <div className="reports-delivery-finance-banner">
                <div className="reports-finance-metrics">
                  <div className="reports-finance-card">
                    <span className="reports-finance-label">Delivery Fees Collected</span>
                    <span className="reports-finance-value">{peso(deliveryFinanceCalculated.feesCollected)}</span>
                    <span className="reports-finance-sub">
                      {deliveryFinanceCalculated.completedDeliveries} completed {deliveryFinanceCalculated.completedDeliveries === 1 ? 'delivery' : 'deliveries'}
                    </span>
                  </div>

                  <div className="reports-finance-operator">−</div>

                  <div className="reports-finance-card">
                    <span className="reports-finance-label">Gas / Fuel Expenses</span>
                    <span className="reports-finance-value">{peso(deliveryFinanceCalculated.totalGasExpense)}</span>
                    <span className="reports-finance-sub">
                      {deliveryFinanceCalculated.expenseCount} {deliveryFinanceCalculated.expenseCount === 1 ? 'entry' : 'entries'} logged
                    </span>
                  </div>

                  <div className="reports-finance-operator">=</div>

                  <div className={`reports-finance-card margin ${deliveryFinanceCalculated.netMargin >= 0 ? 'positive' : 'negative'}`}>
                    <span className="reports-finance-label">Net Delivery Margin</span>
                    <span className="reports-finance-value">
                      {deliveryFinanceCalculated.netMargin >= 0
                        ? `+${peso(deliveryFinanceCalculated.netMargin)}`
                        : `-${peso(Math.abs(deliveryFinanceCalculated.netMargin))}`}
                    </span>
                    <span className="reports-finance-sub">
                      {deliveryFinanceCalculated.feesCollected > 0
                        ? `${Math.round((deliveryFinanceCalculated.netMargin / deliveryFinanceCalculated.feesCollected) * 100)}% margin`
                        : 'Inflow vs gas cost'}
                    </span>
                  </div>

                  <div className="reports-finance-card noshow">
                    <span className="reports-finance-label">No-Show Loss (Unrecovered)</span>
                    <span className="reports-finance-value">{peso(deliveryFinanceCalculated.noShowLoss)}</span>
                    <span className="reports-finance-sub">
                      {deliveryFinanceCalculated.noShowCount}{' '}
                      {deliveryFinanceCalculated.noShowCount === 1 ? 'no-show' : 'no-shows'}
                      {deliveryFinanceCalculated.noShowPendingCount > 0
                        ? ` · ${deliveryFinanceCalculated.noShowPendingCount} pending review`
                        : ' · ingredients not restocked'}
                    </span>
                  </div>
                </div>

                <div className="reports-finance-actions">
                  <button
                    type="button"
                    className="reports-btn-gas-add"
                    onClick={() => setGasModalOpen(true)}
                  >
                    <LuPlus size={16} /> Log Gas Expense
                  </button>
                  <button
                    type="button"
                    className="reports-btn-gas-history"
                    onClick={() => setGasHistoryOpen(true)}
                  >
                    View History ({deliveryFinanceCalculated.expenseCount})
                  </button>
                </div>
              </div>

              <table className="reports-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Order ID</th>
                    <th>Customer</th>
                    <th>Rider</th>
                    <th>Duration</th>
                    <th>Distance</th>
                    <th>Delivery Fee</th>
                    <th>Remarks</th>
                    <th>Status</th>
                    <th>Proof</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <TableRowsSkeleton
                      rows={5}
                      shapes={['short', 'id', 'text', 'text', 'short', 'short', 'money', 'text', 'badge', 'short']}
                    />
                  ) : paginatedRows.length === 0 ? (
                    <tr>
                      <td colSpan={10}>
                        <EmptyState
                          icon="truck"
                          title="No delivery records found"
                          subtitle="Dispatched deliveries will be logged here."
                        />
                      </td>
                    </tr>
                  ) : (
                    paginatedRows.map((r) => {
                      const statusClass = getStatusBadgeClass(r.status)
                      const displayId = r.id?.startsWith('#') ? r.id : `#${r.id}`
                      const isCancelled = String(r.status || '').toLowerCase() === 'cancelled'
                      const hasIssue =
                        isCancelled || (Array.isArray(r.reported_issues) && r.reported_issues.length > 0)
                      const remarksText =
                        r.remarks ||
                        (isCancelled
                          ? r.cancellation_reason
                            ? `Cancelled: ${r.cancellation_reason}`
                            : 'Order cancelled'
                          : hasIssue
                            ? r.reported_issues.map((i) => i.issue).join('; ')
                            : 'Delivered successfully')
                      return (
                        <tr key={r.id}>
                          <td>{r.datetime}</td>
                          <td className="reports-order-id">{displayId}</td>
                          <td>{r.customer}</td>
                          <td>{r.rider || r.driver || 'Unassigned'}</td>
                          <td>{r.time || '-- mins'}</td>
                          <td>{r.distance || '-- km'}</td>
                          <td className="reports-total-amount">{peso(r.delivery_fee ?? 40)}</td>
                          <td>
                            <span
                              style={{
                                fontSize: '12.5px',
                                fontWeight: hasIssue ? 600 : 500,
                                color: hasIssue ? '#DC2626' : '#374151',
                              }}
                            >
                              {remarksText}
                            </span>
                          </td>
                          <td>
                            <span className={`reports-badge ${statusClass}`}>{r.status}</span>
                          </td>
                          <td>
                            {r.proof_of_delivery ? (
                              <button
                                type="button"
                                className="reports-proof-btn"
                                onClick={() =>
                                  setProofPreview({
                                    url: r.proof_of_delivery,
                                    orderId: displayId,
                                    customer: r.customer,
                                    rider: r.rider || r.driver || 'Delivery Rider',
                                    deliveredAt: [r.delivery_date || r.datetime, r.delivery_time]
                                      .filter(Boolean)
                                      .join(' · '),
                                    remarks: remarksText,
                                  })
                                }
                              >
                                <LuCamera size={13} />
                                <span>Photo</span>
                              </button>
                            ) : (
                              <span style={{ color: '#9CA3AF', fontSize: '12px' }}>—</span>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </>
          )}

          {tab === 'customer' && (
            <>
              <table className="reports-table reports-customer-table">
                <thead>
                  <tr>
                    <th>Customer Name</th>
                    <th>Total Orders</th>
                    <th>Total Spent</th>
                    <th>Loyalty Points</th>
                    <th>Last Order Date</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading || customerLoading ? (
                    <TableRowsSkeleton
                      rows={5}
                      shapes={['text', 'short', 'money', 'short', 'short', 'badge']}
                    />
                  ) : paginatedRows.length === 0 ? (
                    <tr>
                      <td colSpan={6}>
                        <EmptyState
                          icon="users"
                          title="No customer records found"
                          subtitle="Customer loyalty data will be logged here."
                        />
                      </td>
                    </tr>
                  ) : (
                    paginatedRows.map((r) => {
                      const statusClass = String(r.freq || 'new').toLowerCase()
                      const ordersDisplay = String(r.orders || '').includes('orders')
                        ? r.orders
                        : `${r.orders || r.orders_count || 0} orders`
                      const pointsDisplay = String(r.points || '').includes('pts')
                        ? r.points
                        : `${r.points ?? 0} pts`

                      return (
                        <tr key={r.id || r.name}>
                          <td><strong>{r.name}</strong></td>
                          <td>{ordersDisplay}</td>
                          <td className="reports-total-amount">{peso(r.spent)}</td>
                          <td className="reports-loyalty-pts">{pointsDisplay}</td>
                          <td>{r.last}</td>
                          <td>
                            <span className={`reports-badge ${statusClass}`}>
                              {r.freq}
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
              <div className="reports-customer-note">
                Loyalty points are earned by customers through completed orders. View only.
              </div>
            </>
          )}
        </div>

        <div className="reports-table-footer">
          <span className="reports-pagination-info">
            Showing {totalCount === 0 ? 0 : (page - 1) * pageSize + 1} to {Math.min(page * pageSize, totalCount)} of {totalCount} {tab === 'all' ? 'transactions' : tab === 'delivery' ? 'deliveries' : 'customers'}
          </span>
          <PaginationControls
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </div>
      </section>

      {/* Bottom Grid Section */}
      <div className="reports-bottom-grid">
        {/* Top Selling Items */}
        <section className="reports-bottom-card">
          <div className="reports-bottom-header">
            <h3 className="reports-bottom-title">Top Selling Items</h3>
            <button
              type="button"
              className="reports-link-action"
              onClick={() => setTopOpen(true)}
            >
              View Full List
            </button>
          </div>
          <div className="reports-top-list">
            {loading ? (
              <ListRowsSkeleton rows={4} />
            ) : topItems.length === 0 ? (
              <EmptyState
                icon="chart"
                title="No sales recorded"
                subtitle="Top items will show here once orders are placed."
                style={{ padding: '20px 12px' }}
              />
            ) : (
              topItems.slice(0, 5).map((item, idx) => {
                const { label: trendDisplay, badgeClass: trendClass } = formatTrendBadge(item)

                return (
                  <div key={item.id || item.name} className="reports-top-item-row">
                    <div className="reports-top-item-left">
                      <span className="reports-rank-badge">#{idx + 1}</span>
                      <div className="reports-top-item-details">
                        <span className="reports-top-item-name">{item.name}</span>
                        <span className="reports-top-item-sub">{item.category || getItemCategory(item.name)}</span>
                      </div>
                    </div>
                    <div className="reports-top-item-right">
                      <span className="reports-units-count">{item.units ?? item.units_sold ?? 0} units</span>
                      <span
                        className={`reports-trend-badge ${trendClass}`}
                        title={
                          trendClass === 'neutral' && trendDisplay === 'No prior data'
                            ? 'No sales recorded in the previous 30-day period for comparison'
                            : '30-day period-over-period sales trend'
                        }
                      >
                        {trendDisplay}
                      </span>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </section>

        {/* Recent Exported Reports */}
        <section className="reports-bottom-card">
          <div className="reports-bottom-header">
            <h3 className="reports-bottom-title">Recent Exported Reports</h3>
            <button
              type="button"
              className="reports-link-action"
              onClick={() => setExportsOpen(true)}
            >
              History
            </button>
          </div>
          <div className="reports-recent-list">
            {loading ? (
              <ListRowsSkeleton rows={4} />
            ) : exportsList.length === 0 ? (
              <EmptyState
                icon="file"
                title="No reports exported yet"
                subtitle="Generated report files will appear here."
                style={{ padding: '20px 12px' }}
              />
            ) : (
              exportsList.slice(0, 5).map((file) => {
              const ext = (file.name.split('.').pop() || file.format || 'pdf').toLowerCase()
              const badgeClass = ext === 'csv' ? 'csv' : ext === 'xlsx' || ext === 'excel' ? 'xlsx' : 'pdf'
              return (
                <div key={file.id} className="reports-recent-row">
                  <div className="reports-recent-left">
                    <span className={`reports-format-badge ${badgeClass}`}>
                      {badgeClass.toUpperCase()}
                    </span>
                    <div className="reports-recent-details">
                      <span className="reports-recent-filename" title={file.name}>
                        {file.name}
                      </span>
                      <span className="reports-recent-date">{file.date}</span>
                    </div>
                  </div>
                  <div className="reports-recent-right">
                    <span className="reports-recent-size">{file.size || '0 B'}</span>
                    <button
                      type="button"
                      className="reports-download-btn"
                      aria-label="Download"
                      onClick={() => handleDownloadExport(file)}
                      title="Download"
                    >
                      <IconDownload />
                    </button>
                  </div>
                </div>
              )
            }))}
          </div>
        </section>
      </div>

      {/* Generate Report Modal */}
      {generateOpen && (
        <div className="reports-modal-overlay" role="presentation">
          <div
            className="reports-modal-container"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="reports-modal-header">
              <div>
                <h2 className="reports-modal-title">Generate Report</h2>
                <p className="reports-modal-subtitle">Choose format, date range, and sections to export.</p>
              </div>
            </div>

            <div className="reports-modal-body">
              <div className="reports-form-group">
                <label className="reports-form-label">Export Format</label>
                <div className="reports-format-group">
                  {['PDF', 'CSV', 'XLSX'].map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      className={`reports-format-option${exportAs === fmt ? ' selected' : ''}`}
                      onClick={() => setExportAs(fmt)}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="reports-form-group">
                <label className="reports-form-label">Date Range</label>
                <div className="reports-modal-date-range">
                  <div className="reports-modal-date-field">
                    <span className="reports-modal-date-sublabel">From</span>
                    <input
                      type="date"
                      aria-label="From"
                      className={`reports-date-input${reportDateError ? ' input-error' : ''}`}
                      value={reportFromDate}
                      onChange={(e) => {
                        const nextFrom = e.target.value
                        setReportFromDate(nextFrom)
                        setReportDateError(validateReportDateRange(nextFrom, reportToDate))
                      }}
                    />
                  </div>
                  <div className="reports-modal-date-field">
                    <span className="reports-modal-date-sublabel">To</span>
                    <input
                      type="date"
                      aria-label="To"
                      className={`reports-date-input${reportDateError ? ' input-error' : ''}`}
                      value={reportToDate}
                      onChange={(e) => {
                        const nextTo = e.target.value
                        setReportToDate(nextTo)
                        setReportDateError(validateReportDateRange(reportFromDate, nextTo))
                      }}
                    />
                  </div>
                </div>
                {reportDateError && (
                  <div className="reports-date-range-error" role="alert">
                    {reportDateError}
                  </div>
                )}
              </div>

              <div className="reports-form-group">
                <label className="reports-form-label">Order Status</label>
                <CustomSelect
                  className="reports-select-filter"
                  style={{ width: '100%', height: '40px' }}
                  value={salesStatus}
                  onChange={(e) => setSalesStatus(e.target.value)}
                >
                  <option>Completed</option>
                  <option>All Statuses</option>
                  <option>Ready</option>
                  <option>Out for Delivery</option>
                  <option>Pending</option>
                  <option>No-Show Pending</option>
                  <option>No-Show</option>
                  <option>Cancelled</option>
                </CustomSelect>
                <p style={{ margin: '4px 0 0 2px', fontSize: '12px', color: '#6B7280' }}>
                  {salesStatus === 'All Statuses'
                    ? 'Exported file will include orders across all statuses.'
                    : `Exported file will only include orders with "${salesStatus}" status.`}
                </p>
              </div>

              <div className="reports-form-group">
                <label className="reports-form-label">Include Sections</label>
                <div className="rr-checkbox-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', background: '#F9FAFB', padding: '12px', borderRadius: '8px', border: '1px solid #E5E7EB' }}>
                  {[
                    { id: 'sales', label: 'Sales Records' },
                    { id: 'delivery', label: 'Delivery Records' },
                    { id: 'customer', label: 'Customer Records' },
                    { id: 'items', label: 'Top Selling Items' },
                  ].map((sec) => (
                    <label key={sec.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#374151', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={!!sections[sec.id]}
                        onChange={(e) =>
                          setSections((prev) => ({ ...prev, [sec.id]: e.target.checked }))
                        }
                        style={{ accentColor: '#FFA500', width: '16px', height: '16px' }}
                      />
                      <span>{sec.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="reports-form-group">
                <label className="reports-form-label">Report Template</label>
                <div className="reports-radio-group">
                  {[
                    'Sales Summary Report',
                    'Sales Per Delivery Person',
                    'Delivery Transaction Report',
                    'Full Report',
                  ].map((opt) => (
                    <label key={opt} className="reports-radio-item">
                      <input
                        type="radio"
                        name="format"
                        checked={format === opt}
                        onChange={() => setFormat(opt)}
                      />
                      <span>{opt}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="reports-modal-footer">
              <button
                type="button"
                className="reports-btn-secondary"
                onClick={handleCancel}
                aria-label="Cancel"
              >
                Cancel
              </button>
              <button
                type="button"
                className="reports-btn-primary"
                onClick={generateReport}
                disabled={generatingReport}
                aria-label="Generate & Download"
              >
                {generatingReport ? 'Generating...' : 'Generate & Download'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ProofPhotoModal proof={proofPreview} onClose={() => setProofPreview(null)} />

      {/* Top 10 Selling Items — Full List Modal */}
      {topOpen && (
        <div className="reports-modal-overlay" role="presentation">
          <div
            className="reports-modal-container large"
            style={{ maxWidth: '780px' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="reports-modal-header">
              <div>
                <h2 className="reports-modal-title">Top 10 Selling Items</h2>
                <p className="reports-modal-subtitle">Ranked by all units ordered</p>
              </div>
            </div>

            <div className="reports-modal-body" style={{ padding: '0 24px 16px' }}>
              <table className="reports-modal-top10-table">
                <thead>
                  <tr>
                    <th style={{ width: '10%' }}>Rank</th>
                    <th style={{ width: '32%' }}>Item Name</th>
                    <th style={{ width: '22%' }}>Category</th>
                    <th style={{ width: '20%' }}>Units Sold</th>
                    <th style={{ width: '16%' }}>Trend</th>
                  </tr>
                </thead>
                <tbody>
                  {topItems.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: '24px', color: '#6b7280' }}>
                        No sales recorded for this period
                      </td>
                    </tr>
                  ) : (
                    topItems.slice(0, 10).map((item, i) => {
                      const rankNum = i + 1
                      const category = item.category || getItemCategory(item.name)
                      const { label: trendDisplay, badgeClass: trendClass } = formatTrendBadge(item)

                      return (
                        <tr key={item.id || item.name}>
                          <td className="reports-top10-rank">#{rankNum}</td>
                          <td className="reports-top10-name">{item.name}</td>
                          <td className="reports-top10-category">{category}</td>
                          <td className="reports-top10-units">{item.units ?? item.units_sold ?? 0} units</td>
                          <td>
                            <span className={`reports-trend-badge ${trendClass}`}>
                              {trendDisplay}
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="reports-modal-footer">
              <button
                type="button"
                className="reports-btn-secondary"
                onClick={() => setTopOpen(false)}
              >
                Close
              </button>
              <button
                type="button"
                className="reports-btn-primary"
                disabled={exportingTop}
                onClick={async () => {
                  if (exportingTop) return
                  setExportingTop(true)
                  const headers = ['Rank', 'Item Name', 'Category', 'Units Sold', 'Trend']
                  const reportRows = topItems.slice(0, 10).map((item, i) => [
                    `#${i + 1}`,
                    item.name,
                    item.category || getItemCategory(item.name),
                    `${item.units ?? item.units_sold ?? 0} units`,
                    formatTrendBadge(item).label,
                  ])
                  const fileName = 'Top_10_Selling_Items_Full_List.csv'
                  const blob = exportCsv(fileName, headers, reportRows)
                  try {
                    const sizeBytes = blob?.size || 0
                    const sizeStr = formatBytes(sizeBytes)
                    const { data } = await reportsApi.logExport({
                      name: fileName,
                      format: 'CSV',
                      size: sizeStr,
                      size_bytes: sizeBytes,
                      type: 'Top Selling Items',
                      role: currentUser?.role || 'super_admin',
                    })
                    const report = data?.data || data
                    setExportsList((prev) => [
                      {
                        id: report?.id || Date.now(),
                        name: fileName,
                        date: report?.date || formatManilaDate(new Date()),
                        size: report?.size || sizeStr,
                        format: 'CSV',
                        type: 'Top Selling Items',
                        role: report?.role || currentUser?.role || 'super_admin',
                        created_at: report?.created_at || new Date().toISOString(),
                      },
                      ...prev,
                    ])
                  } catch (e) {
                    console.warn('Failed to log top selling items export:', e)
                  } finally {
                    setExportingTop(false)
                  }
                }}
              >
                {exportingTop ? 'Exporting...' : 'Export This List'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* All Exported Reports Modal */}
      {exportsOpen && (
        <div className="reports-modal-overlay" role="presentation">
          <div
            className="reports-modal-container large"
            style={{ maxWidth: '720px' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="reports-modal-header">
              <div>
                <h2 className="reports-modal-title">All Exported Reports</h2>
                <p className="reports-modal-subtitle">History of generated and downloaded report files</p>
              </div>
            </div>

            <div className="reports-modal-body">
              {/* Filter Bar */}
              <div className="reports-history-filter-bar">
                <div className="reports-history-search">
                  <span className="reports-search-icon" style={{ display: 'flex', alignItems: 'center' }}>
                    <IconSearch />
                  </span>
                  <input
                    type="search"
                    placeholder="Search reports..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                  />
                </div>

                <CustomSelect
                  className="reports-history-select"
                  value={historyFormat}
                  onChange={(e) => setHistoryFormat(e.target.value)}
                >
                  <option>All Format</option>
                  <option>PDF</option>
                  <option>CSV</option>
                  <option>XLSX</option>
                </CustomSelect>

                <CustomSelect
                  className="reports-history-select"
                  value={historyDate}
                  onChange={(e) => setHistoryDate(e.target.value)}
                >
                  <option>All Dates</option>
                  <option>Today</option>
                  <option>This Week</option>
                  <option>This Month</option>
                </CustomSelect>
              </div>

              {/* Rows List */}
              <div className="reports-recent-list">
                {filteredExports.length === 0 ? (
                  <EmptyState
                    icon="file"
                    title={
                      exportsList.length === 0
                        ? 'No reports exported yet'
                        : 'No exported reports found'
                    }
                    subtitle={
                      exportsList.length === 0
                        ? 'Generated report files will appear here.'
                        : 'Try changing your search or format filter.'
                    }
                  />
                ) : (
                  filteredExports.map((file) => {
                    const ext = (file.name.split('.').pop() || file.format || 'pdf').toLowerCase()
                    const badgeClass = ext === 'csv' ? 'csv' : ext === 'xlsx' || ext === 'excel' ? 'xlsx' : 'pdf'
                    return (
                      <div key={file.id} className="reports-recent-row">
                        <div className="reports-recent-left">
                          <span className={`reports-format-badge ${badgeClass}`}>
                            {badgeClass.toUpperCase()}
                          </span>
                          <div className="reports-recent-details">
                            <span className="reports-recent-filename" title={file.name}>
                              {file.name}
                            </span>
                            <span className="reports-recent-date">{file.date}</span>
                          </div>
                        </div>
                        <div className="reports-recent-right">
                          <span className="reports-recent-size">{file.size || '0 B'}</span>
                          <button
                            type="button"
                            className="reports-download-btn"
                            aria-label="Download"
                            onClick={() => handleDownloadExport(file)}
                            title="Download"
                          >
                            <IconDownload />
                          </button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            <div className="reports-modal-footer">
              <button
                type="button"
                className="reports-btn-secondary"
                onClick={() => setExportsOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Log Gas Expense Modal */}
      {gasModalOpen && (
        <div
          className="reports-modal-overlay"
          role="presentation"
        >
          <div
            className="reports-modal-container"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="gas-modal-title"
          >
            <div className="reports-modal-header">
              <div>
                <h3 id="gas-modal-title" className="reports-modal-title">
                  Log Gas Expense
                </h3>
                <p className="reports-modal-subtitle">
                  Record fuel or gas expense for delivery runs.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveGasExpense}>
              <div className="reports-modal-body">
                <div className="reports-form-group">
                  <label className="reports-form-label">Expense Date *</label>
                  <input
                    type="date"
                    className="reports-date-input"
                    style={{ width: '100%' }}
                    value={gasDate}
                    max={getLocalTodayString()}
                    onChange={(e) => setGasDate(e.target.value)}
                    required
                  />
                </div>

                <div className="reports-form-group">
                  <label className="reports-form-label">Gas Amount (₱) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    className="reports-input-number"
                    placeholder="e.g. 150.00"
                    value={gasAmount}
                    onChange={(e) => setGasAmount(e.target.value)}
                    required
                    autoFocus
                  />
                </div>

                <div className="reports-form-group">
                  <label className="reports-form-label">Driver / Rider (Optional)</label>
                  <CustomSelect
                    className="reports-select-input"
                    value={gasDriverId}
                    onChange={(e) => setGasDriverId(e.target.value)}
                  >
                    <option value="">General / All Drivers</option>
                    {driversList.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </CustomSelect>
                </div>

                <div className="reports-form-group">
                  <label className="reports-form-label">Trip Notes / Delivery Run (Optional)</label>
                  <input
                    type="text"
                    className="reports-input-text"
                    placeholder="e.g. 3 trips to Poblacion, full tank replenishment"
                    value={gasNote}
                    onChange={(e) => setGasNote(e.target.value)}
                  />
                </div>

                {gasError && (
                  <div className="reports-date-range-error" role="alert">
                    {gasError}
                  </div>
                )}
              </div>

              <div className="reports-modal-footer">
                <button
                  type="button"
                  className="reports-btn-secondary"
                  onClick={() => setGasModalOpen(false)}
                  disabled={gasSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="reports-btn-primary"
                  disabled={gasSubmitting}
                >
                  {gasSubmitting ? 'Saving...' : 'Save Gas Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Gas Expense History Modal */}
      {gasHistoryOpen && (
        <div
          className="reports-modal-overlay"
          role="presentation"
        >
          <div
            className="reports-modal-container large"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="gas-history-title"
          >
            <div className="reports-modal-header">
              <div>
                <h3 id="gas-history-title" className="reports-modal-title">
                  Gas Expense Log
                </h3>
                <p className="reports-modal-subtitle">
                  Review and manage fuel cost entries recorded by staff.
                </p>
              </div>
            </div>

            <div className="reports-modal-body">
              <div className="reports-gas-summary-card">
                <div>
                  <span className="reports-gas-summary-title">
                    Total Gas Expenses: {peso(deliveryFinanceCalculated.totalGasExpense)}
                  </span>
                  <span className="reports-gas-summary-count">
                    ({deliveryFinanceCalculated.expenseCount} entries {startDate || endDate ? 'in selected range' : 'all-time'})
                  </span>
                </div>
              </div>

              {deliveryFinanceCalculated.filteredGasExpenses.length === 0 ? (
                <EmptyState
                  icon="receipt"
                  title="No gas expenses recorded"
                  subtitle="Gas expenses logged for deliveries will appear here."
                />
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="reports-gas-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Amount</th>
                        <th>Driver / Rider</th>
                        <th>Notes / Trip</th>
                        <th>Logged By</th>
                        <th style={{ textAlign: 'center' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deliveryFinanceCalculated.filteredGasExpenses.map((e) => (
                        <tr key={e.id}>
                          <td>{e.expense_date}</td>
                          <td style={{ fontWeight: 700, color: '#C2410C' }}>{peso(e.amount)}</td>
                          <td>{e.driver_name || 'General / All'}</td>
                          <td>{e.note || 'Fuel / Gas Expense'}</td>
                          <td>{e.logged_by_name || 'Staff'}</td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className="reports-btn-gas-delete"
                              title="Delete entry"
                              aria-label={`Delete gas expense on ${e.expense_date}`}
                              disabled={deletingGasId === e.id}
                              onClick={() => handleDeleteGasExpense(e.id)}
                            >
                              <LuTrash2 size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="reports-modal-footer">
              <button
                type="button"
                className="reports-btn-secondary"
                onClick={() => setGasHistoryOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
