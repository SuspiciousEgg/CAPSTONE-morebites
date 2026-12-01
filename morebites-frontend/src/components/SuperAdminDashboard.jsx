import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  LuShoppingCart,
  LuCircleCheck,
  LuChefHat,
  LuConciergeBell,
  LuPackage,
  LuUserCheck,
  LuBike,
  LuCircleX,
  LuTriangleAlert,
  LuUtensilsCrossed,
  LuPackageMinus,
  LuBell,
  LuUsers,
  LuShieldAlert,
  LuSettings,
  LuChevronRight,
  LuX,
  LuSearch,
} from 'react-icons/lu'
import { TbClipboardList } from 'react-icons/tb'
import logo from '../assets/logo.png'
import {
  ChartSkeleton,
  DonutSkeleton,
  ListRowsSkeleton,
  StatCardsSkeleton,
  TableRowsSkeleton,
} from './Skeleton'
import CustomSelect from './CustomSelect'
import { formatManilaDate } from '../utils/manilaTime'
import {
  IconAccount,
  IconBell,
  IconBike,
  IconBox,
  IconCart,
  IconChevron,
  IconChevronDown,
  IconClipboard,
  IconCustomers,
  IconDispatch,
  IconGear,
  IconGrid,
  IconHelmet,
  IconInventory,
  IconLogout,
  IconMenu,
  IconOrders,
  IconReports,
} from './Icons'
import OrderManagement from './OrderManagement'
import MenuManagement from './MenuManagement'
import InventoryPage from './InventoryPage'
import DispatchManagement from './DispatchManagement'
import RecordsReports from './RecordsReports'
import CustomerManagement from './CustomerManagement'
import AccountManagement from './AccountManagement'
import DeliveryRatesSettings from './DeliveryRatesSettings'
import DriverManagement from './DriverManagement'
import EmptyState from './EmptyState'
import { dashboardApi, mediaUrl, notificationsApi } from '../api/client'
import './SuperAdminDashboard.css'

const PERIODS = ['Daily', 'Weekly', 'Monthly', 'Yearly']

const STATUS_COLORS = {
  Preparing: '#FFA500',
  Pending: '#EAB308',
  Completed: '#3B82F6',
  Cancelled: '#EF4444',
  'Out for Delivery': '#A855F7',
}

const DEFAULT_HOURLY_SLOTS = [
  { t: '8 AM', v: 0 },
  { t: '9 AM', v: 0 },
  { t: '10 AM', v: 0 },
  { t: '11 AM', v: 0 },
  { t: '12 PM', v: 0 },
  { t: '1 PM', v: 0 },
  { t: '2 PM', v: 0 },
  { t: '3 PM', v: 0 },
  { t: '4 PM', v: 0 },
  { t: '5 PM', v: 0 },
  { t: '6 PM', v: 0 },
  { t: '7 PM', v: 0 },
  { t: '8 PM', v: 0 },
  { t: '9 PM', v: 0 },
  { t: '10 PM', v: 0 },
  { t: '11 PM', v: 0 },
]

export const ALL_NAV_ITEMS = [
  { id: 'Dashboard', label: 'Dashboard', icon: IconGrid },
  { id: 'Orders', label: 'Orders', icon: IconOrders },
  { id: 'Menu', label: 'Menu', icon: IconMenu },
  { id: 'Inventory', label: 'Inventory', icon: IconInventory },
  { id: 'Dispatch', label: 'Dispatch', icon: IconDispatch },
  { id: 'Reports', label: 'Reports', icon: IconReports },
  { id: 'Driver', label: 'Driver', icon: IconHelmet },
  { id: 'Customers', label: 'Customers', icon: IconCustomers },
  { id: 'Account', label: 'Account', icon: IconAccount },
  { id: 'Settings', label: 'Settings', icon: IconGear },
]

const notifTabs = ['All', 'Orders', 'Menu', 'Inventory', 'Dispatch', 'System']

const NOTIF_CONFIG = {
  order_new: {
    icon: LuShoppingCart,
    tone: { bg: '#FFF4E5', color: '#F97316' },
    label: 'New Order',
  },
  order_confirmed: {
    icon: LuCircleCheck,
    tone: { bg: '#EBF5FF', color: '#2563EB' },
    label: 'Order Confirmed',
  },
  preparing: {
    icon: LuChefHat,
    tone: { bg: '#FEF3C7', color: '#D97706' },
    label: 'Preparing',
  },
  ready_serve: {
    icon: LuConciergeBell,
    tone: { bg: '#CCFBF1', color: '#0F766E' },
    label: 'Ready to Serve',
  },
  ready_dispatch: {
    icon: LuPackage,
    tone: { bg: '#F3E8FF', color: '#9333EA' },
    label: 'Ready for Dispatch',
  },
  rider_assigned: {
    icon: LuUserCheck,
    tone: { bg: '#EBF5FF', color: '#2563EB' },
    label: 'Rider Assigned',
  },
  out_for_delivery: {
    icon: LuBike,
    tone: { bg: '#E8F1FC', color: '#3B82F6' },
    label: 'Out for Delivery',
  },
  order_completed: {
    icon: TbClipboardList,
    tone: { bg: '#E8F7EE', color: '#22C55E' },
    label: 'Order Completed',
  },
  order_cancelled: {
    icon: LuCircleX,
    tone: { bg: '#FEE2E2', color: '#EF4444' },
    label: 'Order Cancelled',
  },
  order_no_show_pending: {
    icon: LuTriangleAlert,
    tone: { bg: '#FEF3C7', color: '#D97706' },
    label: 'No-Show Review',
  },
  order_no_show: {
    icon: LuShieldAlert,
    tone: { bg: '#FEE2E2', color: '#B91C1C' },
    label: 'Customer No-Show',
  },
  rider_issue: {
    icon: LuTriangleAlert,
    tone: { bg: '#FEE2E2', color: '#DC2626' },
    label: 'Rider Issue',
  },
  menu_unavailable: {
    icon: LuUtensilsCrossed,
    tone: { bg: '#FEF3C7', color: '#D97706' },
    label: 'Menu Unavailable',
  },
  low_stock: {
    icon: LuPackageMinus,
    tone: { bg: '#FEF3C7', color: '#D97706' },
    label: 'Low Stock Alert',
  },
  account: {
    icon: LuUsers,
    tone: { bg: '#F3E8FF', color: '#A855F7' },
    label: 'Account Alert',
  },
  security: {
    icon: LuShieldAlert,
    tone: { bg: '#FEE2E2', color: '#EF4444' },
    label: 'Security Alert',
  },
  system: {
    icon: LuBell,
    tone: { bg: '#F3F4F6', color: '#4B5563' },
    label: 'System Notification',
  },
}

function stockTone(itemOrLevel) {
  if (typeof itemOrLevel === 'number') {
    return itemOrLevel <= 25 ? 'critical' : 'low'
  }
  if (!itemOrLevel) return 'low'
  const stock = itemOrLevel.stock != null ? itemOrLevel.stock : parseFloat(itemOrLevel.qty)
  if (
    itemOrLevel.status === 'Out of Stock' ||
    (!isNaN(stock) && stock <= 2) ||
    (itemOrLevel.level != null && itemOrLevel.level <= 25)
  ) {
    return 'critical'
  }
  return 'low'
}

export default function SuperAdminDashboard({ user, onLogout }) {
  const userAllowedPages = useMemo(() => {
    if (user?.role === 'super_admin') {
      return ALL_NAV_ITEMS.map((item) => item.label)
    }
    const raw = user?.allowed_pages || user?.allowedPages
    if (Array.isArray(raw) && raw.length > 0) {
      return raw.filter((p) => !['account', 'settings'].includes(String(p).toLowerCase()))
    }
    if (user?.role === 'cashier') {
      return ['Dashboard', 'Orders', 'Menu', 'Inventory', 'Dispatch', 'Reports', 'Driver']
    }
    return ['Dashboard', 'Orders', 'Menu', 'Inventory', 'Dispatch', 'Reports', 'Driver', 'Customers']
  }, [user])

  const visibleNavItems = useMemo(() => {
    const allowedLower = userAllowedPages.map((p) => String(p).toLowerCase())
    return ALL_NAV_ITEMS.filter((item) => allowedLower.includes(item.id.toLowerCase()))
  }, [userAllowedPages])

  const [activeNav, setActiveNav] = useState(() => {
    return visibleNavItems[0]?.label || 'Dashboard'
  })

  useEffect(() => {
    if (visibleNavItems.length > 0 && !visibleNavItems.some((item) => item.label.toLowerCase() === activeNav.toLowerCase())) {
      setActiveNav(visibleNavItems[0].label)
    }
  }, [visibleNavItems, activeNav])
  const [salesPeriod, setSalesPeriod] = useState('Daily')
  const [fromTime, setFromTime] = useState('From 8:00 AM')
  const [toTime, setToTime] = useState('To 11:00 PM')
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifTab, setNotifTab] = useState('All')
  const [notifications, setNotifications] = useState([])
  const [showAllNotifsModal, setShowAllNotifsModal] = useState(false)
  const [modalNotifTab, setModalNotifTab] = useState('All')
  const [modalSearch, setModalSearch] = useState('')

  const getNotifMeta = (n) => {
    if (!n) {
      return {
        icon: LuBell,
        tone: { bg: '#F3F4F6', color: '#4B5563' },
        label: 'Notification',
      }
    }

    const type = String(n.type || '').toLowerCase()
    const status = String(n.data?.status || '').toLowerCase()
    const title = String(n.title || '').toLowerCase()
    const body = String(n.body || n.message || '').toLowerCase()

    // 1. Direct specific type match (excluding generic grouping types)
    if (NOTIF_CONFIG[type] && type !== 'order_status' && type !== 'dispatch') {
      return NOTIF_CONFIG[type]
    }

    // 2. Rider issue report: warning triangle, red
    if (
      type === 'rider_issue' ||
      title.includes('rider issue') ||
      body.includes('rider issue') ||
      title.includes('reported issue')
    ) {
      return NOTIF_CONFIG.rider_issue
    }

    // 3. Menu item auto-unavailable: crossed fork and knife, amber
    if (
      type === 'menu_unavailable' ||
      title.includes('menu item unavailable') ||
      body.includes('automatically marked unavailable')
    ) {
      return NOTIF_CONFIG.menu_unavailable
    }

    // 4. Low stock: package with minus, amber
    if (
      type === 'low_stock' ||
      title.includes('low stock') ||
      body.includes('low stock') ||
      body.includes('reorder level')
    ) {
      return NOTIF_CONFIG.low_stock
    }

    // 5. Cancelled: circle with X, red
    if (
      type === 'order_cancelled' ||
      type === 'cancelled' ||
      status === 'cancelled' ||
      title.includes('cancelled') ||
      body.includes('cancelled')
    ) {
      return NOTIF_CONFIG.order_cancelled
    }

    // 6. Completed: clipboard with check, green
    if (
      type === 'order_completed' ||
      type === 'completed' ||
      status === 'completed' ||
      status === 'delivered' ||
      title.includes('completed') ||
      title.includes('delivered')
    ) {
      return NOTIF_CONFIG.order_completed
    }

    // 7. Out for delivery: motorbike, blue
    if (
      status === 'out for delivery' ||
      status === 'picked up' ||
      title.includes('out for delivery') ||
      body.includes('delivery is in progress') ||
      body.includes('out for delivery')
    ) {
      return NOTIF_CONFIG.out_for_delivery
    }

    // 8. Rider assigned: user with check, blue
    if (
      status === 'assigned' ||
      title.includes('rider assigned') ||
      body.includes('assigned to a delivery rider') ||
      body.includes('assigned to rider')
    ) {
      return NOTIF_CONFIG.rider_assigned
    }

    // 9. Ready for dispatch: package, purple
    if (
      title.includes('ready for delivery') ||
      title.includes('ready for dispatch') ||
      body.includes('ready for dispatch') ||
      (status === 'ready' && n.tab === 'Dispatch')
    ) {
      return NOTIF_CONFIG.ready_dispatch
    }

    // 10. Ready to serve or ready for pickup: service bell, teal
    if (
      title.includes('ready to serve') ||
      title.includes('ready for pickup') ||
      body.includes('ready to be served') ||
      body.includes('ready for pickup') ||
      (status === 'ready' && n.tab !== 'Dispatch')
    ) {
      return NOTIF_CONFIG.ready_serve
    }

    // 11. Preparing: chef hat, amber
    if (
      status === 'preparing' ||
      title.includes('preparing') ||
      title.includes('is being prepared') ||
      body.includes('being prepared')
    ) {
      return NOTIF_CONFIG.preparing
    }

    // 12. Order confirmed: circle with check, blue
    if (
      status === 'confirmed' ||
      title.includes('confirmed') ||
      body.includes('order confirmed')
    ) {
      return NOTIF_CONFIG.order_confirmed
    }

    // 13. New order received: shopping cart, orange
    if (
      type === 'order_new' ||
      status === 'pending' ||
      title.includes('new order') ||
      body.includes('new order has been placed')
    ) {
      return NOTIF_CONFIG.order_new
    }

    // 14. Account or Security
    if (type === 'account' && NOTIF_CONFIG.account) return NOTIF_CONFIG.account
    if (type === 'security' && NOTIF_CONFIG.security) return NOTIF_CONFIG.security

    // 15. Fallback for generic dispatch
    if (type === 'dispatch') {
      return NOTIF_CONFIG.out_for_delivery
    }

    // 16. Any unknown type falls back to a generic bell
    return {
      icon: LuBell,
      tone: { bg: '#F3F4F6', color: '#4B5563' },
      label: 'Notification',
    }
  }

  /**
   * PROMPT 4 INVESTIGATION REPORT & PERSISTENCE ARCHITECTURE:
   *
   * 1. Notification Count Source Investigation:
   *    Previously, the notification count was derived purely from local component state
   *    (`notifications.filter(n => n.unread).length`) and an in-browser `localStorage` array of read IDs
   *    (`morebites_read_notifs_${userId || 'admin'}`). In `src/api/client.js`, `notificationsApi.markAsRead` and
   *    `markAllAsRead` were client mocks returning dummy resolved promises with no backend persistence.
   *    On the backend, `DashboardController.php` dynamically synthesized notifications on every request
   *    with hardcoded `'unread' => true`. Consequently, upon page refresh, re-login, or clearing local storage,
   *    all notifications reverted to `unread = true`, resetting the unread count incorrectly.
   *
   * 2. Backend Persistence (Source of Truth):
   *    A dedicated Laravel `notifications` database table and REST API endpoints are now the source of truth:
   *    - GET /api/notifications/unread-count: returns persistent unread integer count.
   *    - GET /api/notifications: returns notifications list with accurate `is_read` status.
   *    - PATCH /api/notifications/:id/read: persists single notification read state to DB.
   *    - POST /api/notifications/mark-all-read: persists batch read state to DB.
   *
   * 3. Real-Time Broadcasting Prerequisites (Laravel Reverb & Echo):
   *    Neither Laravel Reverb nor Laravel Echo / pusher-js is currently installed or configured in this project.
   *    Rather than attempting a partial implementation or silent fallback to polling, the system uses the
   *    persistent backend API as the single source of truth. When the team is ready to add real-time websockets:
   *    - Backend: composer require laravel/reverb, run `php artisan reverb:install`, set BROADCAST_CONNECTION=reverb in .env.
   *    - Frontend: npm install laravel-echo pusher-js, initialize Echo in `src/api/echo.js`, and subscribe to
   *      `Echo.private('admin-notifications').listen('NotificationCreated', (e) => { ... })`.
   */
  const [unreadCount, setUnreadCount] = useState(0)
  const [dispatchFocusOrder, setDispatchFocusOrder] = useState(null)
  const loadingNotifsRef = useRef(false)
  const loadingDashboardRef = useRef(false)

  // Load per-user notifications and unread count from backend
  const loadNotifications = useCallback(async ({ force = false } = {}) => {
    if (!force && loadingNotifsRef.current) return
    loadingNotifsRef.current = true
    try {
      const [countRes, listRes] = await Promise.all([
        notificationsApi.unreadCount(),
        notificationsApi.list(),
      ])
      const rawCount = countRes.data?.count ?? countRes.data?.data?.count
      const list = listRes.data?.data || []
      if (Array.isArray(list)) {
        setNotifications(list)
      }
      if (rawCount !== undefined && rawCount !== null) {
        setUnreadCount(Number(rawCount) || 0)
      } else if (Array.isArray(list)) {
        setUnreadCount(list.filter((n) => Boolean(n.unread)).length)
      }
    } catch (err) {
      console.error('Failed to load notifications:', err)
    } finally {
      loadingNotifsRef.current = false
    }
  }, [])

  // Fetch persistent unread count and notifications on Dashboard mount with 3-second polling
  useEffect(() => {
    loadNotifications()
    const interval = setInterval(() => {
      loadNotifications()
    }, 3000)

    return () => clearInterval(interval)
  }, [loadNotifications])

  const handleToggleNotifPanel = () => {
    setNotifOpen((prev) => {
      const next = !prev
      if (next) {
        // Refetch on opening panel so display always reflects fresh per-user backend state
        loadNotifications()
      }
      return next
    })
  }

  const handleMarkAllAsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, unread: false, is_read: true })))
    setUnreadCount(0)
    try {
      await notificationsApi.markAllAsRead()
      await loadNotifications()
    } catch (err) {
      console.error('Failed to mark all notifications as read:', err)
      loadNotifications()
    }
  }

  const handleNotificationClick = async (n) => {
    if (n.unread) {
      setNotifications((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, unread: false, is_read: true } : item))
      )
      setUnreadCount((prev) => Math.max(0, prev - 1))
      try {
        await notificationsApi.markAsRead(n.id)
        const res = await notificationsApi.unreadCount()
        const count = res.data?.count ?? res.data?.data?.count ?? 0
        setUnreadCount(Number(count) || 0)
      } catch (err) {
        console.error('Failed to mark notification as read:', err)
        loadNotifications()
      }
    }
    if (n.nav) {
      if (n.nav === 'Dispatch' && (n.data?.order_id || n.data?.order_code)) {
        setDispatchFocusOrder({
          orderId: n.data?.order_id ?? null,
          orderCode: n.data?.order_code ?? null,
          openDetails: true,
          ts: Date.now(),
        })
      }
      setActiveNav(n.nav)
      setNotifOpen(false)
      setShowAllNotifsModal(false)
    }
  }

  const filteredModalNotifs = useMemo(() => {
    let list =
      modalNotifTab === 'All'
        ? notifications
        : notifications.filter((n) => n.tab === modalNotifTab)
    if (modalSearch.trim()) {
      const q = modalSearch.toLowerCase()
      list = list.filter(
        (n) =>
          (n.title && n.title.toLowerCase().includes(q)) ||
          (n.body && n.body.toLowerCase().includes(q))
      )
    }
    return list
  }, [notifications, modalNotifTab, modalSearch])
  const [showLogoutModal, setShowLogoutModal] = useState(false)
  const [salesData, setSalesData] = useState([])
  const [salesTotalLabel, setSalesTotalLabel] = useState('₱0.00')
  const [totalOrdersToday, setTotalOrdersToday] = useState(0)
  const [activeOrders, setActiveOrders] = useState(0)
  const [activeDrivers, setActiveDrivers] = useState(0)
  const [lowStocksCount, setLowStocksCount] = useState(0)
  const [orderStatus, setOrderStatus] = useState([])
  const [orders, setOrders] = useState([])
  const [activityLog, setActivityLog] = useState([])
  const [lowStocks, setLowStocks] = useState([])
  const [dashboardLoading, setDashboardLoading] = useState(true)
  const notifRef = useRef(null)

  const fetchDashboard = useCallback(async ({ force = false } = {}) => {
    if (!force && loadingDashboardRef.current) return
    loadingDashboardRef.current = true
    try {
      const res = await dashboardApi.get({
        period: salesPeriod,
        from_time: fromTime,
        to_time: toTime,
      })
      const d = res.data?.data || {}
      const stats = d.stats || {}
      if (salesPeriod && salesPeriod !== 'Daily') {
        setSalesTotalLabel(stats.period_sales_label || `₱${Number(stats.period_sales || 0).toFixed(2)}`)
      } else {
        setSalesTotalLabel(stats.total_sales_label || `₱${Number(stats.total_sales || 0).toFixed(2)}`)
      }
      setTotalOrdersToday(stats.total_orders ?? 0)
      setActiveOrders(stats.active_orders ?? 0)
      setActiveDrivers(stats.active_drivers ?? 0)
      setLowStocksCount(stats.low_stocks_count ?? d.low_stocks?.length ?? 0)
      setSalesData(d.sales || [])
      setOrderStatus(
        (d.order_status || []).map((row) => ({
          ...row,
          color: STATUS_COLORS[row.name] || '#888',
        })),
      )
      setOrders(
        (d.recent_orders || []).map((o) => ({
          ...o,
          tone:
            o.status === 'Completed'
              ? 'green'
              : o.status === 'Out for Delivery'
                ? 'blue'
                : 'orange',
        })),
      )
      setActivityLog(d.activity_log || [])
      setLowStocks(d.low_stocks || [])
    } catch (err) {
      console.error('Failed to load dashboard data:', err)
    } finally {
      loadingDashboardRef.current = false
      setDashboardLoading(false)
    }
  }, [salesPeriod, fromTime, toTime])

  // Refetch when switching back to Dashboard tab, when filters change, and on background polling interval
  useEffect(() => {
    if (activeNav !== 'Dashboard') return

    fetchDashboard({ force: true })

    const interval = setInterval(() => {
      fetchDashboard()
    }, 5000)

    const handleWindowFocus = () => {
      fetchDashboard()
    }

    const handleSyncEvent = () => {
      fetchDashboard({ force: true })
    }

    window.addEventListener('focus', handleWindowFocus)
    window.addEventListener('mb:inventory-changed', handleSyncEvent)
    window.addEventListener('mb:order-updated', handleSyncEvent)

    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', handleWindowFocus)
      window.removeEventListener('mb:inventory-changed', handleSyncEvent)
      window.removeEventListener('mb:order-updated', handleSyncEvent)
    }
  }, [activeNav, fetchDashboard])

  const displayName = user?.name || 'John Doe'
  const displayRole =
    user?.role === 'super_admin' || user?.role === 'admin'
      ? 'Administrator'
      : user?.role === 'cashier'
        ? 'Cashier'
        : user?.role || 'Administrator'
  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'JD'

  useEffect(() => {
    function onDocClick(e) {
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        setShowLogoutModal(false)
        setShowAllNotifsModal(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const filteredNotifs =
    notifTab === 'All' ? notifications : notifications.filter((n) => n.tab === notifTab)

  const displaySalesData = useMemo(() => {
    if (salesData && salesData.length > 0) return salesData
    if (salesPeriod === 'Weekly') {
      return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((t) => ({ t, v: 0 }))
    }
    if (salesPeriod === 'Monthly') {
      return ['Week 1', 'Week 2', 'Week 3', 'Week 4'].map((t) => ({ t, v: 0 }))
    }
    if (salesPeriod === 'Yearly') {
      return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((t) => ({ t, v: 0 }))
    }
    return DEFAULT_HOURLY_SLOTS
  }, [salesData, salesPeriod])

  const hasSales = useMemo(() => {
    return (displaySalesData || []).some((item) => Number(item.v) > 0)
  }, [displaySalesData])

  const displayActivityLog = useMemo(() => {
    return (activityLog || []).slice(0, 5)
  }, [activityLog])

  const currentOrderStatus = useMemo(() => {
    if (orderStatus && orderStatus.length > 0) return orderStatus
    return [
      { name: 'Preparing', value: 0, color: '#FFA500' },
      { name: 'Pending', value: 0, color: '#EAB308' },
      { name: 'Completed', value: 0, color: '#3B82F6' },
      { name: 'Cancelled', value: 0, color: '#EF4444' },
      { name: 'Out for Delivery', value: 0, color: '#A855F7' },
    ]
  }, [orderStatus])

  const orderTotal = currentOrderStatus.reduce((sum, s) => sum + (Number(s.value) || 0), 0)

  const currentDateFormatted = formatManilaDate(new Date(), {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })

  return (
    <div className="sa-layout">
      <aside className="sa-sidebar">
        <div className="sa-logo-wrap">
          <img src={logo} alt="MOREBYTES LOGO.png" className="sa-logo" />
        </div>
        <div className="sa-sidebar-divider" />

        <nav className="sa-nav">
          {visibleNavItems.map(({ label, icon: Icon }) => {
            const isActive = activeNav === label
            return (
              <button
                key={label}
                type="button"
                className={`sa-nav-item${isActive ? ' active' : ''}`}
                onClick={() => setActiveNav(label)}
              >
                {isActive && <span className="sa-nav-accent" />}
                <Icon className="sa-nav-icon" />
                <span className="sa-nav-label">{label}</span>
              </button>
            )
          })}
        </nav>

        <div className="sa-sidebar-footer">
          <div className="sa-sidebar-divider" />
          <div className="sa-profile">
            <div className="sa-avatar">
              {user?.photo ? (
                <img
                  src={mediaUrl(user.photo)}
                  alt={displayName}
                  className="sa-avatar-img"
                />
              ) : (
                <span>{initials}</span>
              )}
            </div>
            <div className="sa-profile-text">
              <div className="sa-profile-name" title={displayName}>{displayName}</div>
              <div className="sa-profile-role" title={displayRole}>{displayRole}</div>
            </div>
            <button
              type="button"
              className="sa-logout-btn"
              aria-label="Log Out"
              title="Log Out"
              onClick={() => setShowLogoutModal(true)}
            >
              <IconLogout />
            </button>
          </div>
        </div>
      </aside>

      {showLogoutModal && (
        <div
          className="sa-logout-backdrop"
          role="presentation"
        >
          <div
            className="sa-logout-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="sa-logout-title"
          >
            <h3 id="sa-logout-title" className="sa-logout-title">
              Log Out?
            </h3>
            <p className="sa-logout-text">
              Are you sure you want to log out of your account?
            </p>
            <div className="sa-logout-actions">
              <button
                type="button"
                className="sa-logout-cancel"
                onClick={() => setShowLogoutModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="sa-logout-confirm"
                onClick={() => {
                  setShowLogoutModal(false)
                  onLogout?.()
                }}
              >
                Log Out
              </button>
            </div>
          </div>
        </div>
      )}

      {showAllNotifsModal && (
        <div
          className="sa-logout-backdrop"
          role="presentation"
        >
          <div
            className="sa-all-notifs-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="sa-all-notifs-title"
          >
            <div className="sa-all-notifs-header">
              <div className="sa-all-notifs-title-wrap">
                <h2 id="sa-all-notifs-title">Notifications</h2>
                {unreadCount > 0 && (
                  <span className="sa-notif-badge">
                    {unreadCount} unread
                  </span>
                )}
              </div>
              <div className="sa-all-notifs-header-actions">
                <button
                  type="button"
                  className="sa-notif-mark-read"
                  onClick={handleMarkAllAsRead}
                >
                  Mark all as read
                </button>
                <button
                  type="button"
                  className="sa-modal-close-btn"
                  onClick={() => setShowAllNotifsModal(false)}
                  aria-label="Close"
                >
                  <LuX size={16} />
                </button>
              </div>
            </div>

            <div className="sa-all-notifs-filter-row">
              <div className="sa-notif-tabs-scroll-wrap">
                <div className="sa-notif-tabs" style={{ padding: 0 }}>
                  {notifTabs.map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={`sa-notif-tab${modalNotifTab === tab ? ' active' : ''}`}
                      onClick={() => setModalNotifTab(tab)}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sa-notif-search-wrap">
                <LuSearch className="sa-notif-search-icon" size={14} />
                <input
                  type="text"
                  placeholder="Search notifications..."
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  className="sa-notif-search-input"
                />
                {modalSearch && (
                  <button
                    type="button"
                    className="sa-notif-search-clear"
                    onClick={() => setModalSearch('')}
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

            <div className="sa-all-notifs-list">
              {filteredModalNotifs.length === 0 ? (
                <EmptyState
                  icon="bell"
                  title="No notifications found"
                  subtitle={modalSearch ? 'Try a different search keyword.' : 'New alerts and updates will appear here.'}
                  style={{ padding: '48px 20px' }}
                />
              ) : (
                filteredModalNotifs.map((n) => {
                  const meta = getNotifMeta(n)
                  const Icon = meta.icon
                  return (
                    <div
                      key={n.id}
                      className="sa-notif-item"
                      onClick={() => handleNotificationClick(n)}
                    >
                      <div
                        className="sa-notif-icon-circle"
                        style={{ background: meta.tone.bg, color: meta.tone.color }}
                      >
                        <Icon size={20} />
                      </div>
                      <div className="sa-notif-body">
                        <strong className="sa-notif-title">{n.title || meta.label || 'Notification'}</strong>
                        <p className="sa-notif-desc">{n.body || n.message || 'No details provided.'}</p>
                        <span className="sa-notif-time">{n.time}</span>
                      </div>
                      {n.unread && <span className="sa-notif-unread-dot" />}
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}

      <main className="sa-main">
        <div className="sa-bell-wrap sa-bell-global" ref={notifRef}>
          <button
            type="button"
            className="sa-bell-btn"
            aria-label="Notifications"
            onClick={handleToggleNotifPanel}
          >
            <IconBell />
            {unreadCount > 0 ? (
              <span className="sa-bell-badge" aria-label={`${unreadCount} unread notifications`}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            ) : null}
          </button>

          {notifOpen && (
            <div className="sa-notif">
              <div className="sa-notif-head">
                <h3>Notifications</h3>
                <button
                  type="button"
                  className="sa-notif-mark-read"
                  onClick={handleMarkAllAsRead}
                >
                  Mark all as read
                </button>
              </div>

              <div className="sa-notif-tabs-scroll-wrap">
                <div className="sa-notif-tabs">
                  {notifTabs.map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={`sa-notif-tab${notifTab === tab ? ' active' : ''}`}
                      onClick={() => setNotifTab(tab)}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sa-notif-list">
                {filteredNotifs.length === 0 ? (
                  <EmptyState
                    icon="bell"
                    title="No notifications yet"
                    subtitle="You're all caught up for now."
                    style={{ padding: '28px 16px' }}
                  />
                ) : (
                  filteredNotifs.map((n) => {
                    const meta = getNotifMeta(n)
                    const Icon = meta.icon
                    return (
                      <div
                        key={n.id}
                        className="sa-notif-item"
                        onClick={() => handleNotificationClick(n)}
                      >
                        <div
                          className="sa-notif-icon-circle"
                          style={{ background: meta.tone.bg, color: meta.tone.color }}
                        >
                          <Icon size={20} />
                        </div>
                        <div className="sa-notif-body">
                          <strong className="sa-notif-title">{n.title || meta.label || 'Notification'}</strong>
                          <p className="sa-notif-desc">{n.body || n.message || 'No details provided.'}</p>
                          <span className="sa-notif-time">{n.time}</span>
                        </div>
                        {n.unread && <span className="sa-notif-unread-dot" />}
                      </div>
                    )
                  })
                )}
              </div>

              <div className="sa-notif-foot">
                <button
                  type="button"
                  className="sa-notif-view-all"
                  onClick={() => {
                    setNotifOpen(false)
                    setModalNotifTab(notifTab)
                    setShowAllNotifsModal(true)
                    loadNotifications()
                  }}
                >
                  <span>View All Notifications</span>
                  <LuChevronRight />
                </button>
              </div>
            </div>
          )}
        </div>

        {activeNav === 'Orders' && visibleNavItems.some((i) => i.label === 'Orders') ? (
          <OrderManagement
            onDispatchOrder={
              visibleNavItems.some((i) => i.label === 'Dispatch')
                ? (order) => {
                    setDispatchFocusOrder({
                      orderId: order.db_id ?? null,
                      orderCode: order.id ?? null,
                      openAssign: true,
                      ts: Date.now(),
                    })
                    setActiveNav('Dispatch')
                  }
                : undefined
            }
          />
        ) : activeNav === 'Menu' && visibleNavItems.some((i) => i.label === 'Menu') ? (
          <MenuManagement />
        ) : activeNav === 'Inventory' && visibleNavItems.some((i) => i.label === 'Inventory') ? (
          <InventoryPage />
        ) : activeNav === 'Dispatch' && visibleNavItems.some((i) => i.label === 'Dispatch') ? (
          <DispatchManagement
            focusOrder={dispatchFocusOrder}
            onFocusOrderHandled={() => setDispatchFocusOrder(null)}
          />
        ) : activeNav === 'Reports' && visibleNavItems.some((i) => i.label === 'Reports') ? (
          <RecordsReports user={user} />
        ) : activeNav === 'Driver' && visibleNavItems.some((i) => i.label === 'Driver') ? (
          <DriverManagement />
        ) : activeNav === 'Customers' && visibleNavItems.some((i) => i.label === 'Customers') ? (
          <CustomerManagement />
        ) : activeNav === 'Account' && visibleNavItems.some((i) => i.label === 'Account') ? (
          <AccountManagement />
        ) : activeNav === 'Settings' && visibleNavItems.some((i) => i.label === 'Settings') ? (
          <DeliveryRatesSettings />
        ) : activeNav === 'Dashboard' && visibleNavItems.some((i) => i.label === 'Dashboard') ? (
          <>
        <header className="sa-dashboard-header">
          <div>
            <h1 className="sa-dashboard-title">Dashboard</h1>
            <p className="sa-dashboard-subtitle">Hello {displayName}, Welcome back!</p>
          </div>
        </header>

        {/* 4 Stat Cards */}
        {dashboardLoading ? (
          <StatCardsSkeleton
            count={4}
            gridClassName="sa-stats-grid"
            cardClassName="sa-stat-card"
          />
        ) : (
        <section className="sa-stats-grid">
          <article className="sa-stat-card">
            <div className="sa-stat-icon-wrap orange">
              <IconCart />
            </div>
            <div className="sa-stat-text">
              <div className="sa-stat-value">{salesTotalLabel || '₱0.00'}</div>
              <div className="sa-stat-label">{salesPeriod === 'Daily' ? 'Total Sales Today' : `Total Sales (${salesPeriod})`}</div>
            </div>
          </article>

          <article className="sa-stat-card">
            <div className="sa-stat-icon-wrap green">
              <IconClipboard />
            </div>
            <div className="sa-stat-text">
              <div className="sa-stat-value">{totalOrdersToday}</div>
              <div className="sa-stat-label">New Orders</div>
            </div>
          </article>

          <article className="sa-stat-card">
            <div className="sa-stat-icon-wrap blue">
              <IconBike />
            </div>
            <div className="sa-stat-text">
              <div className="sa-stat-value">{activeDrivers}</div>
              <div className="sa-stat-label">Active Driver</div>
            </div>
          </article>

          <article className="sa-stat-card">
            <div className="sa-stat-icon-wrap purple">
              <IconBox />
            </div>
            <div className="sa-stat-text">
              <div className="sa-stat-value">{lowStocksCount}</div>
              <div className="sa-stat-label">Low Stock Alert</div>
            </div>
          </article>
        </section>
        )}

        {/* Middle Row: Sales Overview & Activity Log */}
        <section className="sa-row-middle">
          <article className="sa-overview-card">
            <div className="sa-card-header">
              <h2 className="sa-card-heading">Sales Overview</h2>
              <div className="sa-sales-controls">
                <CustomSelect
                  className="sa-sales-select"
                  value={salesPeriod}
                  onChange={(e) => setSalesPeriod(e.target.value)}
                >
                  {PERIODS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </CustomSelect>

                <CustomSelect
                  className="sa-sales-select"
                  value={fromTime}
                  onChange={(e) => setFromTime(e.target.value)}
                >
                  <option value="From 8:00 AM">From 8:00 AM</option>
                  <option value="From 9:00 AM">From 9:00 AM</option>
                  <option value="From 10:00 AM">From 10:00 AM</option>
                  <option value="From 11:00 AM">From 11:00 AM</option>
                  <option value="From 12:00 PM">From 12:00 PM</option>
                </CustomSelect>

                <CustomSelect
                  className="sa-sales-select"
                  value={toTime}
                  onChange={(e) => setToTime(e.target.value)}
                >
                  <option value="To 8:00 PM">To 8:00 PM</option>
                  <option value="To 9:00 PM">To 9:00 PM</option>
                  <option value="To 10:00 PM">To 10:00 PM</option>
                  <option value="To 11:00 PM">To 11:00 PM</option>
                  <option value="To 12:00 AM">To 12:00 AM</option>
                </CustomSelect>
              </div>
            </div>

            <div style={{ width: '100%', height: 260, position: 'relative' }}>
              {dashboardLoading ? (
                <ChartSkeleton height={260} bars={9} />
              ) : (
              <>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={displaySalesData} barSize={22} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid stroke="#EDEDED" strokeDasharray="0" vertical={false} />
                  <XAxis
                    dataKey="t"
                    tick={{ fill: '#888888', fontSize: 11 }}
                    axisLine={{ stroke: '#EDEDED' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[
                      0,
                      (max) => {
                        if (!max || max <= 0) return 30000
                        if (max <= 500) return Math.ceil((max * 1.2) / 100) * 100
                        if (max <= 2000) return Math.ceil((max * 1.2) / 250) * 250
                        if (max <= 10000) return Math.ceil((max * 1.2) / 1000) * 1000
                        return Math.ceil((max * 1.15) / 5000) * 5000
                      },
                    ]}
                    ticks={!hasSales && salesPeriod === 'Daily' ? [0, 6000, 12000, 18000, 24000, 30000] : undefined}
                    tick={{ fill: '#888888', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                    tickFormatter={(v) => {
                      if (v === 0) return '₱0'
                      if (v >= 1000) {
                        const k = v / 1000
                        return `₱${Number.isInteger(k) ? k : k.toFixed(1)}K`
                      }
                      return `₱${Math.round(v)}`
                    }}
                  />
                  {hasSales && (
                    <Tooltip
                      cursor={{ fill: 'rgba(255,165,0,0.06)' }}
                      contentStyle={{
                        borderRadius: 8,
                        border: '1px solid #EDEDED',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
                        fontSize: 12,
                      }}
                      formatter={(v) => [`₱${Number(v).toLocaleString()}`, 'Sales']}
                    />
                  )}
                  <Bar dataKey="v" fill="#FFA500" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
              {!hasSales && (
                <div className="sa-chart-empty-overlay">
                  <EmptyState
                    icon="chart"
                    title={
                      salesPeriod === 'Daily'
                        ? 'No sales yet today'
                        : `No sales this ${salesPeriod.toLowerCase().replace('ly', '')}`
                    }
                    subtitle="Sales activity will appear once orders are placed."
                  />
                </div>
              )}
              </>
              )}
            </div>
          </article>

          <article className="sa-activity-card">
            <div className="sa-card-header">
              <h2 className="sa-card-heading">Activity Log</h2>
              <span className="sa-activity-date">{currentDateFormatted}</span>
            </div>

            <div className="sa-activity-table-wrap">
              <table className="sa-activity-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>User</th>
                    <th>Activity</th>
                    <th style={{ textAlign: 'right' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboardLoading ? (
                    <TableRowsSkeleton rows={5} shapes={['two-line', 'short', 'text', 'badge']} />
                  ) : displayActivityLog.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ padding: '24px 16px', borderBottom: 'none' }}>
                        <EmptyState
                          icon="clock"
                          title="No activity recorded today"
                          subtitle="Staff actions and system events will appear here."
                        />
                      </td>
                    </tr>
                  ) : (
                    displayActivityLog.map((row, idx) => {
                      const timeParts = String(row.time || '').split(' ')
                      const timeNum = timeParts[0] || row.time
                      const timeAmpm = timeParts[1] || ''

                      return (
                        <tr key={idx}>
                          <td className="sa-act-time">
                            <div>{timeNum}</div>
                            <div className="sa-act-ampm">{timeAmpm}</div>
                          </td>
                          <td className="sa-act-user">{row.user}</td>
                          <td className="sa-act-desc">{row.action}</td>
                          <td className="sa-act-status">
                            <span className="sa-badge-success">Success</span>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>

        {/* Bottom Row: Donut status, Order list, Low stocks */}
        <section className="sa-row-bottom">
          <article className="sa-bottom-card">
            <div className="sa-card-header">
              <h2 className="sa-card-heading">Order Breakdown</h2>
            </div>
            {dashboardLoading ? (
              <DonutSkeleton rows={5} />
            ) : (
            <div className="sa-donut-container">
              <div className="sa-donut-chart-wrap">
                <ResponsiveContainer width={140} height={140}>
                  <PieChart>
                    <Pie
                      data={orderTotal === 0 ? [{ name: 'Empty', value: 1, color: '#E5E7EB' }] : currentOrderStatus}
                      dataKey="value"
                      cx="50%"
                      cy="50%"
                      innerRadius={46}
                      outerRadius={66}
                      stroke="none"
                      paddingAngle={orderTotal === 0 ? 0 : 2}
                    >
                      {(orderTotal === 0 ? [{ name: 'Empty', value: 1, color: '#E5E7EB' }] : currentOrderStatus).map(
                        (entry, index) => (
                          <Cell key={index} fill={entry.color} />
                        ),
                      )}
                    </Pie>
                    {orderTotal > 0 && <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />}
                  </PieChart>
                </ResponsiveContainer>
                <div className="sa-donut-center-info">
                  <div className="sa-donut-center-num">{orderTotal}</div>
                  <div className="sa-donut-center-lbl">Total Orders</div>
                </div>
              </div>

              <div className="sa-donut-legend-wrap">
                {currentOrderStatus.map((s) => (
                  <div key={s.name} className="sa-donut-legend-item">
                    <span className="sa-donut-dot" style={{ backgroundColor: s.color }} />
                    <span className="sa-donut-legend-label">{s.name}</span>
                    <span className="sa-donut-legend-count">{s.value}</span>
                  </div>
                ))}
              </div>
            </div>
            )}
          </article>

          <article className="sa-bottom-card">
            <div className="sa-card-header">
              <h2 className="sa-card-heading">Live Orders Queue</h2>
              <button
                type="button"
                className="sa-card-link"
                onClick={() => setActiveNav('Orders')}
              >
                View All
              </button>
            </div>
            {!dashboardLoading && orders.length === 0 ? (
              <EmptyState
                icon="receipt"
                title="Queue is clear"
                subtitle="New orders placed today will appear here."
              />
            ) : (
              <div className="sa-activity-table-wrap">
                <table className="sa-activity-table">
                  <thead>
                    <tr>
                      <th>Order ID</th>
                      <th>Customer</th>
                      <th>Status</th>
                      <th>Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboardLoading ? (
                      <TableRowsSkeleton rows={4} shapes={['id', 'text', 'badge', 'money']} />
                    ) : (
                      orders.map((o) => (
                        <tr key={o.id}>
                          <td className="sa-order-id">{o.id}</td>
                          <td>{o.customer}</td>
                          <td>
                            <span className={`sa-badge ${o.tone}`}>{o.status}</span>
                          </td>
                          <td style={{ fontWeight: 700 }}>{o.amount}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </article>

          <article className="sa-bottom-card">
            <div className="sa-card-header">
              <h2 className="sa-card-heading">Low Stocks Alert</h2>
              <button
                type="button"
                className="sa-card-link"
                onClick={() => setActiveNav('Inventory')}
              >
                View All
              </button>
            </div>
            {dashboardLoading ? (
              <ListRowsSkeleton rows={4} variant="stocks" />
            ) : lowStocks.length === 0 ? (
              <EmptyState
                icon="box"
                title="All stocks healthy"
                subtitle="All inventory items are above minimum reorder levels."
              />
            ) : (
              lowStocks.map((item) => {
                const tone = stockTone(item)
                const widthPercent = Math.min(100, Math.max(item.level ?? 0, item.stock === 0 ? 0 : 8))
                return (
                  <div key={item.name} className="sa-stock">
                    <div className="sa-stock-top">
                      <span className="sa-stock-name">{item.name}</span>
                      <span className={`sa-stock-qty ${tone}`}>{item.qty}</span>
                    </div>
                    <div className="sa-bar">
                      <i className={tone} style={{ width: `${widthPercent}%` }} />
                    </div>
                  </div>
                )
              })
            )}
          </article>
        </section>
          </>
        ) : (
          <div style={{ padding: '3.5rem 2rem', textAlign: 'center', background: '#FFFFFF', borderRadius: '14px', border: '1px solid #EDEDED', margin: '24px 0' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#1C1B18', marginBottom: '8px' }}>Page Access Restricted</h2>
            <p style={{ fontSize: '14px', color: '#6B7280', maxWidth: '440px', margin: '0 auto' }}>
              Your account does not have permission to view the <strong>{activeNav}</strong> module. Please contact the administrator to grant access.
            </p>
          </div>
        )}
      </main>
    </div>
  )
}
