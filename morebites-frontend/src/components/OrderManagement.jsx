import { useEffect, useMemo, useRef, useState } from 'react'
import {
  LuShoppingCart,
  LuCircleCheck,
  LuClock,
  LuBike,
  LuSearch,
  LuChevronDown,
  LuChevronLeft,
  LuChevronRight,
  LuPlus,
  LuMinus,
  LuX,
  LuEllipsis,
  LuTriangleAlert,
  LuCamera,
  LuZoomIn,
  LuImageOff,
} from 'react-icons/lu'
import { ordersApi, resolveMediaUrl } from '../api/client'
import { RowActionMenuPopup, useRowActionMenu } from './RowActionMenu'
import EmptyState from './EmptyState'
import CustomSelect from './CustomSelect'
import PaginationControls from './PaginationControls'
import ProofPhotoModal from './ProofPhotoModal'
import { StatCardsSkeleton, TableRowsSkeleton } from './Skeleton'
import {
  formatManilaDateTime,
  getManilaDateYmd,
  getManilaYearMonth,
  isSameManilaDay,
} from '../utils/manilaTime'
import './OrderManagement.css'

const STATUS_OPTIONS = [
  'All Status',
  'Pending',
  'Confirmed',
  'Preparing',
  'Ready',
  'Out for Delivery',
  'No-Show Pending',
  'No-Show',
  'Completed',
  'Cancelled',
]
const TYPE_OPTIONS = ['All Types', 'Online Order', 'Dine-in', 'Takeout']
const POS_ORDER_TYPES = ['Dine-in', 'Takeout']
const DATE_OPTIONS = ['Today', 'This Week', 'This Month', 'All Time']
const MENU_TABS = ['All', 'Pizza', 'Pasta', 'Sides', 'Drinks', 'Desserts']

const PAGE_SIZE = 5

function peso(n) {
  return `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
}

function formatItemCardPrice(item) {
  if (item.price_formatted) return item.price_formatted
  if (item.sizes && item.sizes.length > 0) {
    const prices = item.sizes.map((s) => Number(s.price || 0))
    const min = Math.min(...prices)
    const max = Math.max(...prices)
    return min === max ? `${peso(min)}.00` : `${peso(min)} - ${peso(max)}`
  }
  return `${peso(item.price)}.00`
}

function statusClass(status) {
  const map = {
    Pending: 'pending',
    Confirmed: 'confirmed',
    Preparing: 'preparing',
    Ready: 'ready',
    'Out for Delivery': 'delivery',
    'No-Show Pending': 'no-show-pending',
    'No-Show': 'no-show',
    Completed: 'completed',
    Cancelled: 'cancelled',
  }
  return map[status] || 'pending'
}

function renderCustomerRiskBadge(order) {
  const count = Number(order?.customer_no_show_count || 0)
  const risk = order?.customer_no_show_risk || 'none'
  if (order?.customer_is_blocklisted || risk === 'blocklisted') {
    return (
      <span className="om-customer-risk-badge blocklisted" title="Customer account is blocklisted due to repeated no-shows">
        <LuTriangleAlert size={11} /> Blocklisted ({count} No-Shows)
      </span>
    )
  }
  if (count >= 2 || risk === 'high_risk') {
    return (
      <span className="om-customer-risk-badge high_risk" title="2+ prior no-shows. Call customer to confirm before cooking">
        <LuTriangleAlert size={11} /> {count} Prior No-Shows (Confirm Required)
      </span>
    )
  }
  if (count === 1 || risk === 'warning') {
    return (
      <span className="om-customer-risk-badge warning" title="1 prior no-show. Call customer to confirm">
        <LuTriangleAlert size={11} /> 1 Prior No-Show (Confirm Call)
      </span>
    )
  }
  return null
}

function FilterSelect({ value, options, open, onToggle, onSelect, menuRef }) {
  return (
    <div className="om-filter-wrap" ref={menuRef}>
      <button
        type="button"
        className={`om-filter-btn${open ? ' open' : ''}`}
        onClick={onToggle}
      >
        <span className="om-filter-value">{value}</span>
        <LuChevronDown className="om-filter-chevron" size={16} />
      </button>
      {open && (
        <div className="om-filter-menu">
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              className={`om-filter-option${value === opt ? ' selected' : ''}`}
              onClick={() => onSelect(opt)}
            >
              {opt}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * PROMPT 81 DIAGNOSTIC REPORT — POS Modal ("Unavailable" for Disabled or Out-of-Ingredient Items):
 *
 * 1. Did Create New Order modal still render the disabled/unavailable treatment?
 *    - No. `OrderController::menuOptions()` previously filtered out unavailable items via
 *      `->where('available', true)` and `->filter(fn ($m) => $service->canServe($m))`, and omitted
 *      the `available` field from the JSON response. Meanwhile `CreateOrderModal` rendered every
 *      card in `visibleMenu` as active/clickable without any `.unavailable` class, `"Unavailable"`
 *      badge, or struck-through price.
 * 2. Did it read the same availability field Menu Management toggles (including `syncMenuAvailability`)?
 *    - `OrderController::menuOptions()` called `syncMenuAvailability()` and queried `MenuItem.available`
 *      (the same DB column toggled by `MenuController::toggleAvailability()`), but hid unavailable items
 *      instead of returning `available: false` to the frontend.
 * 3. Did it reload menu data each time the modal opens or use data fetched earlier?
 *    - It reloaded on open via `refreshMenuCatalog()` (called both in the `Create Order` button `onClick`
 *      and the `useEffect([createOpen])` hook). Consolidated to a single fetch on modal open (`createOpen`).
 * 4. What happened for a sized item when only one size lacked ingredients?
 *    - `InventoryDeductionService::unserviceableReason($item)` with `$size = null` previously checked all
 *      `$item->ingredients` across all sizes combined, so a single out-of-stock size disabled the entire
 *      parent item, and `menuOptions()` did not include per-size `available` flags. Fixed so the parent
 *      item stays available if at least one size can be made, while unavailable sizes are marked
 *      `available: false` and disabled in the size picker with `"Unavailable"` and a struck-through price.
 * 5. Does `OrderController::store` reject an order containing a disabled or unserviceable item?
 *    - Yes. `OrderController::store` calls `InventoryDeductionService::validateCartAvailability($data['items'])`
 *      before opening the DB transaction, throwing a 422 `ValidationException` if any item is disabled,
 *      archived, or lacks sufficient unexpired ingredient stock for the requested size and quantity.
 */
function generateIdempotencyKey() {
  const rand = Math.random().toString(36).substring(2, 10) + Math.random().toString(36).substring(2, 10)
  return `pos_${Date.now()}_${rand}`
}

function CreateOrderModal({
  orderId,
  onClose,
  onPlace,
  menuCatalog = [],
  onRefreshMenu,
  orderError = '',
  onClearError,
}) {
  const [menuTab, setMenuTab] = useState('All')
  const [orderType, setOrderType] = useState('Dine-in')
  const [customerName, setCustomerName] = useState('')
  const [loyaltyPhone, setLoyaltyPhone] = useState('')
  const [loyaltyCustomer, setLoyaltyCustomer] = useState(null)
  const [loyaltySearching, setLoyaltySearching] = useState(false)
  const [loyaltyNotFound, setLoyaltyNotFound] = useState(false)
  const [loyaltyError, setLoyaltyError] = useState('')
  const [activeItem, setActiveItem] = useState(null)
  const [activeSizedItem, setActiveSizedItem] = useState(null)
  const [selectedSize, setSelectedSize] = useState(null)
  const [removedIngredientIds, setRemovedIngredientIds] = useState([])
  const [qty, setQty] = useState(1)
  const [cart, setCart] = useState([])
  const [submitting, setSubmitting] = useState(false)
  const [checkingOrder, setCheckingOrder] = useState(false)
  const [hasConnectionFailed, setHasConnectionFailed] = useState(false)
  const submittingRef = useRef(false)
  const idempotencyKeyRef = useRef(generateIdempotencyKey())

  useEffect(() => {
    if (cart.length === 0) {
      idempotencyKeyRef.current = generateIdempotencyKey()
      setHasConnectionFailed(false)
    }
  }, [cart.length])

  function handleClearLoyalty() {
    setLoyaltyPhone('')
    setLoyaltyCustomer(null)
    setLoyaltyNotFound(false)
    setLoyaltyError('')
  }

  async function handleLoyaltyPhoneChange(e) {
    const val = e.target.value.replace(/\D/g, '').slice(0, 11)
    setLoyaltyPhone(val)
    setLoyaltyCustomer(null)
    setLoyaltyNotFound(false)
    setLoyaltyError('')

    if (val.length === 11) {
      if (!val.startsWith('09')) {
        setLoyaltyError('Phone must start with 09 (11 digits)')
        return
      }
      setLoyaltySearching(true)
      try {
        const res = await ordersApi.lookupLoyalty(val)
        if (res.data?.found && res.data?.customer) {
          setLoyaltyCustomer(res.data.customer)
          setLoyaltyNotFound(false)
          if (!customerName.trim() && res.data.customer.name) {
            setCustomerName(res.data.customer.name)
          }
        } else {
          setLoyaltyCustomer(null)
          setLoyaltyNotFound(true)
        }
      } catch (err) {
        console.error('Loyalty lookup error:', err)
        setLoyaltyCustomer(null)
        setLoyaltyNotFound(true)
      } finally {
        setLoyaltySearching(false)
      }
    }
  }

  const availableCategories = useMemo(() => {
    const cats = new Set()
    menuCatalog.forEach((item) => {
      if (item.category) cats.add(item.category)
    })
    return ['All', ...Array.from(cats)]
  }, [menuCatalog])

  useEffect(() => {
    if (menuTab !== 'All' && !availableCategories.includes(menuTab)) {
      setMenuTab('All')
    }
  }, [availableCategories, menuTab])

  // Keep active overlays synced if menuCatalog refreshes while modal is open
  useEffect(() => {
    if (activeItem != null) {
      const fresh = menuCatalog.find((m) => m.id === activeItem)
      if (!fresh || !isMenuItemAvailable(fresh)) {
        setActiveItem(null)
      }
    }
    if (activeSizedItem != null) {
      const fresh = menuCatalog.find((m) => m.id === activeSizedItem.id)
      if (!fresh || !isMenuItemAvailable(fresh)) {
        setActiveSizedItem(null)
      } else {
        setActiveSizedItem(fresh)
        const currSize = fresh.sizes?.find((s) => s.name === selectedSize)
        if (!currSize || currSize.available === false) {
          const firstAvail = fresh.sizes?.find((s) => s.available !== false)
          setSelectedSize(firstAvail?.name || null)
        }
      }
    }
  }, [menuCatalog])

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (activeSizedItem) {
          setActiveSizedItem(null)
        } else if (activeItem) {
          setActiveItem(null)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeSizedItem, activeItem])

  const visibleMenu = useMemo(() => {
    return menuCatalog.filter(
      (item) => menuTab === 'All' || item.category === menuTab,
    )
  }, [menuCatalog, menuTab])

  const total = cart.reduce((sum, line) => sum + line.price * line.qty, 0)

  function isMenuItemAvailable(item) {
    if (!item || item.available === false || item.stockOk === false) return false
    const hasSizes = Array.isArray(item.sizes) && item.sizes.length > 0
    if (hasSizes) {
      return item.sizes.some((s) => s.available !== false)
    }
    return true
  }

  function isBeverageCategory(item) {
    return String(item?.category || '').trim().toLowerCase() === 'beverages'
  }

  function filterRemovableIngredients(list, item) {
    if (isBeverageCategory(item) || !Array.isArray(list)) return []
    return list.filter((ing) => ing && ing.is_removable !== false)
  }

  function handleCardClick(item) {
    if (!isMenuItemAvailable(item)) return
    if (onClearError) onClearError()

    const hasSizes = Array.isArray(item.sizes) && item.sizes.length > 0
    const hasRemovableIngredients =
      !isBeverageCategory(item) &&
      (filterRemovableIngredients(item.ingredients, item).length > 0 ||
        (hasSizes && item.sizes.some((s) => filterRemovableIngredients(s.ingredients, item).length > 0)))

    if (hasSizes || hasRemovableIngredients) {
      setActiveItem(null)
      setActiveSizedItem(item)
      const firstAvailableSize = item.sizes?.find((s) => s.available !== false)
      setSelectedSize(firstAvailableSize?.name || null)
      setRemovedIngredientIds([])
      setQty(1)
    } else {
      setActiveSizedItem(null)
      if (activeItem === item.id) {
        setActiveItem(null)
      } else {
        setActiveItem(item.id)
        setRemovedIngredientIds([])
        setQty(1)
      }
    }
  }

  function addToCart(item, sizeName, unitPrice, removedIngredients = []) {
    if (!isMenuItemAvailable(item)) return
    if (sizeName && Array.isArray(item.sizes)) {
      const sizeObj = item.sizes.find((s) => s.name === sizeName)
      if (sizeObj && sizeObj.available === false) return
    }
    if (onClearError) onClearError()

    const removedKey = (removedIngredients || [])
      .map((r) => r.inventory_item_id ?? r.id ?? r.name)
      .sort()
      .join(',')
    const lineKey = `${item.id}-${sizeName || 'base'}-${removedKey || 'all'}`
    const displayName = sizeName ? `${item.name} (${sizeName})` : item.name
    const price = unitPrice !== undefined ? unitPrice : Number(item.price || 0)

    setCart((prev) => {
      const existing = prev.find((p) => p.lineKey === lineKey)
      if (existing) {
        return prev.map((p) =>
          p.lineKey === lineKey ? { ...p, qty: p.qty + qty } : p,
        )
      }
      return [
        ...prev,
        {
          lineKey,
          id: item.id,
          name: displayName,
          baseName: item.name,
          size: sizeName || null,
          price,
          qty,
          removed_ingredients: removedIngredients,
        },
      ]
    })
    setActiveItem(null)
    setActiveSizedItem(null)
    setSelectedSize(null)
    setRemovedIngredientIds([])
    setQty(1)
  }

  function removeLine(lineKey) {
    setCart((prev) => prev.filter((p) => p.lineKey !== lineKey))
  }

  function changeLineQty(lineKey, next) {
    if (next < 1) {
      removeLine(lineKey)
      return
    }
    setCart((prev) =>
      prev.map((p) => (p.lineKey === lineKey ? { ...p, qty: next } : p)),
    )
  }

  async function placeOrder() {
    if (!customerName.trim() || cart.length === 0) return
    if (submittingRef.current || submitting || checkingOrder) return

    submittingRef.current = true
    setSubmitting(true)
    if (onClearError) onClearError()

    const currentKey = idempotencyKeyRef.current

    try {
      await onPlace({
        idempotency_key: currentKey,
        customer_name: customerName.trim(),
        order_type: orderType,
        status: 'Preparing',
        loyalty_customer_id: loyaltyCustomer ? loyaltyCustomer.id : null,
        items: cart.map((c) => ({
          name: c.baseName || c.name,
          menu_item_id: c.id,
          size: c.size || null,
          qty: c.qty,
          unit_price: c.price,
          removed_ingredients: c.removed_ingredients || [],
        })),
      })
      idempotencyKeyRef.current = generateIdempotencyKey()
      setHasConnectionFailed(false)
    } catch (err) {
      const isTimeoutOrNetwork =
        !err.response ||
        err.code === 'ECONNABORTED' ||
        err.message?.includes('Network Error') ||
        err.message?.includes('timeout')
      if (isTimeoutOrNetwork) {
        setHasConnectionFailed(true)
        setCheckingOrder(true)
        try {
          const lookup = await ordersApi.byKey(currentKey)
          if (lookup?.data?.data) {
            await onRefreshMenu?.()
            onClose()
            return
          }
        } catch {
          // Keep same key for safe retry
        } finally {
          setCheckingOrder(false)
        }
      }
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <div className="om-modal-backdrop" role="presentation">
      <div
        className="om-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="om-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="om-modal-head">
          <h2 id="om-modal-title">Create New Order - {orderId}</h2>
        </div>

        <div className="om-modal-body">
          <section className="om-menu-pane">
            <h3 className="om-pane-title">Select Items from Menu</h3>
            <div className="om-menu-tabs">
              {availableCategories.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={`om-menu-tab${menuTab === tab ? ' active' : ''}`}
                  onClick={() => setMenuTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="om-menu-grid">
              {visibleMenu.length === 0 ? (
                <div className="om-empty-menu">No items in this category</div>
              ) : (
                visibleMenu.map((item) => {
                  const hasSizes = Array.isArray(item.sizes) && item.sizes.length > 0
                  const isAvailable = isMenuItemAvailable(item)
                  const isActive = isAvailable && !hasSizes && activeItem === item.id
                  const unitPrice = Number(item.price || 0)

                  return (
                    <div
                      key={item.id}
                      className={`om-menu-card${isActive ? ' active' : ''}${!isAvailable ? ' unavailable' : ''}`}
                      onClick={() => handleCardClick(item)}
                      aria-disabled={!isAvailable}
                      title={
                        !isAvailable
                          ? 'Unavailable'
                          : hasSizes
                            ? 'Click to select size & quantity'
                            : 'Click to add to cart'
                      }
                    >
                      <div className="om-menu-card-top">
                        <div className="om-menu-card-name">{item.name}</div>
                        {!isAvailable ? (
                          <span className="om-unavailable-badge">Unavailable</span>
                        ) : item.promo_active && item.promo_discount_percent ? (
                          <span
                            style={{
                              background: '#FFF4E5',
                              color: '#EA580C',
                              fontSize: '10.5px',
                              fontWeight: 700,
                              padding: '2px 7px',
                              borderRadius: '999px',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {item.promo_discount_percent}% OFF
                          </span>
                        ) : null}
                      </div>
                      <div className="om-menu-card-meta">
                        {item.category?.toUpperCase()}
                      </div>
                      <div className={`om-menu-card-price${!isAvailable ? ' unavailable' : ''}`}>
                        {item.promo_active && item.original_price_formatted && (
                          <span
                            style={{
                              textDecoration: 'line-through',
                              color: '#9CA3AF',
                              fontSize: '12px',
                              fontWeight: 500,
                              marginRight: '6px',
                            }}
                          >
                            {item.original_price_formatted}
                          </span>
                        )}
                        {formatItemCardPrice(item)}
                      </div>

                      {isActive && (
                        <div
                          className="om-menu-overlay"
                          onClick={(e) => e.stopPropagation()}
                          role="presentation"
                        >
                          <button
                            type="button"
                            className="om-modal-close"
                            style={{
                              position: 'absolute',
                              top: 6,
                              right: 6,
                              width: 22,
                              height: 22,
                              background: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#9CA3AF',
                              padding: 0,
                            }}
                            onClick={() => {
                              setActiveItem(null)
                            }}
                            aria-label="Cancel item selection"
                          >
                            <LuX size={14} />
                          </button>

                          <div className="om-overlay-price">
                            {peso(unitPrice * qty)}.00
                          </div>

                          <div className="om-qty">
                            <button
                              type="button"
                              onClick={() => setQty((q) => Math.max(1, q - 1))}
                              aria-label="Decrease quantity"
                            >
                              <LuMinus size={14} />
                            </button>
                            <span>{qty}</span>
                            <button
                              type="button"
                              onClick={() => setQty((q) => q + 1)}
                              aria-label="Increase quantity"
                            >
                              <LuPlus size={14} />
                            </button>
                          </div>
                          <button
                            type="button"
                            className="om-add-cart"
                            onClick={() => addToCart(item, null, unitPrice)}
                          >
                            Add to Cart
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </section>

          <section className="om-details-pane">
            <h3 className="om-pane-title">Customer & Details</h3>

            {orderError && (
              <div className="om-order-error-banner" role="alert">
                <span>{orderError}</span>
                {onClearError && (
                  <button
                    type="button"
                    className="om-order-error-close"
                    onClick={onClearError}
                    aria-label="Dismiss error"
                  >
                    <LuX size={14} />
                  </button>
                )}
              </div>
            )}

            <label className="om-field-label" htmlFor="order-type">
              Order Type
            </label>
            <div className="om-type-select">
              <CustomSelect
                id="order-type"
                className="om-type-btn"
                value={orderType}
                onChange={(e) => setOrderType(e.target.value)}
              >
                {POS_ORDER_TYPES.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </CustomSelect>
            </div>

            <label className="om-field-label" htmlFor="customer-name">
              Customer Name
            </label>
            <input
              id="customer-name"
              className="om-input"
              placeholder="e.g. John Henry"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />

            <label className="om-field-label" htmlFor="loyalty-phone">
              Loyalty Member Phone (Optional)
            </label>
            <div className="om-loyalty-input-wrap">
              <input
                id="loyalty-phone"
                className="om-input"
                placeholder="09XXXXXXXXX (11 digits)"
                value={loyaltyPhone}
                onChange={handleLoyaltyPhoneChange}
                maxLength={11}
              />
              {loyaltySearching && <span className="om-loyalty-status-hint">Checking...</span>}
            </div>
            {loyaltyError && <p className="om-loyalty-error-text">{loyaltyError}</p>}
            {loyaltyNotFound && (
              <div className="om-loyalty-not-found">No loyalty account for this number</div>
            )}
            {loyaltyCustomer && (
              <div className="om-loyalty-matched-card">
                <div className="om-loyalty-matched-header">
                  <span className="om-loyalty-matched-name">
                    <LuCircleCheck size={14} className="om-loyalty-check-icon" /> {loyaltyCustomer.name}
                  </span>
                  <button
                    type="button"
                    className="om-loyalty-detach-btn"
                    onClick={handleClearLoyalty}
                    title="Remove loyalty member"
                    aria-label="Remove loyalty member"
                  >
                    <LuX size={13} />
                  </button>
                </div>
                <div className="om-loyalty-matched-body">
                  <span className="om-loyalty-code">{loyaltyCustomer.customer_code}</span>
                  <span className="om-loyalty-points-tag">
                    {loyaltyCustomer.points} pts (worth ₱{Number(loyaltyCustomer.points_worth || 0).toFixed(2)})
                  </span>
                </div>
                <div className="om-loyalty-matched-note">Points will be credited when order is completed.</div>
              </div>
            )}

            <div className="om-cart">
              {cart.length === 0 ? (
                <EmptyState
                  icon="cart"
                  title="No items added yet"
                  subtitle="Select items from menu to build order."
                  style={{ padding: '24px 12px' }}
                />
              ) : (
                <ul className="om-cart-list">
                  {cart.map((line) => (
                    <li key={line.lineKey}>
                      <div className="om-cart-line-info">
                        <strong>
                          {line.qty}x {line.name}
                        </strong>
                        {line.removed_ingredients?.length > 0 && (
                          <div style={{ fontSize: '11px', color: '#D97706', marginTop: '2px', fontWeight: 500 }}>
                            Without: {line.removed_ingredients.map((r) => `${r.name}${r.price > 0 ? ` (-₱${r.price})` : ''}`).join(', ')}
                          </div>
                        )}
                        <span>{peso(line.price * line.qty)}.00</span>
                      </div>
                      <div className="om-cart-actions">
                        <button
                          type="button"
                          onClick={() => changeLineQty(line.lineKey, line.qty - 1)}
                          aria-label="Decrease"
                        >
                          <LuMinus size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => changeLineQty(line.lineKey, line.qty + 1)}
                          aria-label="Increase"
                        >
                          <LuPlus size={12} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="om-modal-footer">
              <div className="om-order-total">
                <span>Order Total</span>
                <strong>{peso(total)}.00</strong>
              </div>
              <div className="om-modal-actions">
                <button
                  type="button"
                  className="om-btn-ghost"
                  onClick={onClose}
                  disabled={submitting || checkingOrder}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="om-btn-primary"
                  disabled={submitting || checkingOrder || !customerName.trim() || cart.length === 0}
                  onClick={placeOrder}
                >
                  {checkingOrder
                    ? 'Checking Order...'
                    : submitting
                    ? 'Placing Order...'
                    : hasConnectionFailed
                    ? 'Retry Order'
                    : 'Place Order'}
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Floating Popover for Sized or Ingredient-Customizable Items */}
        {activeSizedItem && (() => {
          const hasSizes = Array.isArray(activeSizedItem.sizes) && activeSizedItem.sizes.length > 0
          const selectedSizeObj = hasSizes
            ? (activeSizedItem.sizes?.find((s) => s.name === selectedSize && s.available !== false) ||
               activeSizedItem.sizes?.find((s) => s.available !== false) ||
               null)
            : null

          const rawIngredients = (hasSizes
            ? (selectedSizeObj?.ingredients?.length ? selectedSizeObj.ingredients : activeSizedItem.ingredients)
            : activeSizedItem.ingredients) || []
          const currentIngredients = filterRemovableIngredients(rawIngredients, activeSizedItem)

          const basePrice = hasSizes
            ? (selectedSizeObj ? Number(selectedSizeObj.price) : 0)
            : Number(activeSizedItem.price || 0)

          const removedObjs = currentIngredients.filter((ing) =>
            removedIngredientIds.includes(ing.inventory_item_id ?? ing.id)
          )
          const removedDiscount = removedObjs.reduce((sum, ing) => sum + Number(ing.price || 0), 0)
          const finalUnitPrice = Math.max(0, basePrice - removedDiscount)
          const sizeSubtotal = finalUnitPrice * qty
          const isSaveDisabled = hasSizes && (!selectedSizeObj || selectedSizeObj.available === false)

          return (
            <div
              className="om-size-popover-backdrop"
              role="presentation"
            >
              <div
                className="om-size-popover"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label={`Customize ${activeSizedItem.name}`}
              >
                <div className="om-size-popover-header">
                  <div>
                    <h4 className="om-size-popover-title">{activeSizedItem.name}</h4>
                    <span className="om-size-popover-badge">
                      {activeSizedItem.category?.toUpperCase()}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="om-size-popover-close"
                    onClick={() => setActiveSizedItem(null)}
                    aria-label="Close"
                  >
                    <LuX size={16} />
                  </button>
                </div>

                <div className="om-size-popover-body">
                  {hasSizes && (
                    <div>
                      <label className="om-size-popover-label">Select Size</label>
                      <div className="om-size-option-grid">
                        {activeSizedItem.sizes?.map((s) => {
                          const sizeAvailable = s.available !== false
                          const isSel = sizeAvailable && selectedSizeObj?.name === s.name
                          return (
                            <button
                              key={s.name}
                              type="button"
                              disabled={!sizeAvailable}
                              className={`om-size-option-card${isSel ? ' selected' : ''}${!sizeAvailable ? ' unavailable' : ''}`}
                              onClick={() => {
                                if (sizeAvailable) {
                                  setSelectedSize(s.name)
                                  setRemovedIngredientIds([])
                                }
                              }}
                            >
                              <span className="om-size-option-name">{s.name}</span>
                              <span className={`om-size-option-price${!sizeAvailable ? ' unavailable' : ''}`}>
                                {peso(s.price)}.00
                              </span>
                              {!sizeAvailable && (
                                <span className="om-size-option-unavail">Unavailable</span>
                              )}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {currentIngredients.length > 0 && (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <label className="om-size-popover-label" style={{ margin: 0 }}>
                          Ingredients
                        </label>
                        <span style={{ fontSize: '11px', color: '#6B7280' }}>
                          Tap to remove / omit from order
                        </span>
                      </div>
                      <div className="om-ingredients-grid">
                        {currentIngredients.map((ing) => {
                          const ingKey = ing.inventory_item_id ?? ing.id
                          const isRemoved = removedIngredientIds.includes(ingKey)
                          const ingPrice = Number(ing.price || 0)

                          return (
                            <button
                              key={ingKey}
                              type="button"
                              className={`om-ingredient-toggle-card ${isRemoved ? 'removed' : ''}`}
                              onClick={() => {
                                setRemovedIngredientIds((prev) =>
                                  prev.includes(ingKey)
                                    ? prev.filter((id) => id !== ingKey)
                                    : [...prev, ingKey]
                                )
                              }}
                              title={isRemoved ? `Restore ${ing.name}` : `Remove ${ing.name}`}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span style={{ fontSize: 13, color: isRemoved ? '#EF4444' : '#10B981', fontWeight: 700 }}>
                                  {isRemoved ? '✕' : '✓'}
                                </span>
                                <span className="ing-name">{ing.name}</span>
                              </div>
                              {ingPrice > 0 ? (
                                <span className="ing-price-tag">
                                  {isRemoved ? `-${peso(ingPrice)}` : peso(ingPrice)}
                                </span>
                              ) : (
                                <span style={{ fontSize: 11, color: '#9CA3AF' }}>Included</span>
                              )}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  <div className="om-size-popover-footer-row">
                    <div>
                      <label className="om-size-popover-label" style={{ marginBottom: 6 }}>
                        Quantity
                      </label>
                      <div className="om-qty-stepper">
                        <button
                          type="button"
                          onClick={() => setQty((q) => Math.max(1, q - 1))}
                          aria-label="Decrease quantity"
                        >
                          <LuMinus size={14} />
                        </button>
                        <span>{qty}</span>
                        <button
                          type="button"
                          onClick={() => setQty((q) => q + 1)}
                          aria-label="Increase quantity"
                        >
                          <LuPlus size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="om-size-popover-total">
                      <span className="om-size-popover-total-label">Subtotal</span>
                      <span className="om-size-popover-total-amount">
                        {peso(sizeSubtotal)}.00
                      </span>
                    </div>
                  </div>
                </div>

                <div className="om-size-popover-actions">
                  <button
                    type="button"
                    className="om-btn-ghost"
                    onClick={() => setActiveSizedItem(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="om-btn-primary"
                    disabled={isSaveDisabled}
                    onClick={() => {
                      if (!isSaveDisabled) {
                        const removedPayload = removedObjs.map((ing) => ({
                          id: ing.id,
                          inventory_item_id: ing.inventory_item_id,
                          name: ing.name,
                          price: Number(ing.price || 0),
                        }))
                        addToCart(
                          activeSizedItem,
                          hasSizes ? selectedSizeObj?.name : null,
                          finalUnitPrice,
                          removedPayload
                        )
                      }
                    }}
                  >
                    Add to Cart
                  </button>
                </div>
              </div>
            </div>
          )
        })()}
      </div>
    </div>
  )
}

const CANCEL_REASON_OPTIONS = [
  'Out of stock',
  'Customer unreachable',
  'Customer request',
  'Unable to prepare in time',
  'Duplicate order',
  'Payment failed',
  'Restaurant closed',
  'Other',
]

const DELIVERY_LOGISTICS_CANCEL_REASONS = new Set([
  'Customer unreachable',
  'Bad weather',
  'Wrong address',
])

function getCancelReasonOptionsForOrder(order) {
  const orderType = String(order?.type || order?.order_type || '').trim()
  const isDeliveryOrder =
    !orderType ||
    orderType.toLowerCase() === 'online order' ||
    orderType.toLowerCase() === 'delivery'

  if (isDeliveryOrder) {
    return CANCEL_REASON_OPTIONS
  }

  return CANCEL_REASON_OPTIONS.filter((opt) => !DELIVERY_LOGISTICS_CANCEL_REASONS.has(opt))
}

function CancelOrderModal({ order, onClose, onConfirm, saving }) {
  const [reason, setReason] = useState('')
  const [otherReason, setOtherReason] = useState('')
  const [reasonOpen, setReasonOpen] = useState(false)
  const [error, setError] = useState('')
  const reasonRef = useRef(null)
  const reasonOptions = useMemo(() => getCancelReasonOptionsForOrder(order), [order])

  useEffect(() => {
    function onDocClick(e) {
      if (reasonRef.current && !reasonRef.current.contains(e.target)) {
        setReasonOpen(false)
      }
    }
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        setReasonOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const isAssignedOrEnRoute =
    order.type === 'Online Order' &&
    ['Assigned', 'Picked Up', 'Out for Delivery'].includes(order.status)

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!reason) {
      setError('Please select a cancellation reason.')
      return
    }
    if (reason === 'Other' && !otherReason.trim()) {
      setError('Please describe the situation in your own words.')
      return
    }
    const finalReason = reason === 'Other' ? `Other: ${otherReason.trim()}` : reason
    onConfirm(finalReason)
  }

  return (
    <div className="menu-modal-overlay" role="presentation">
      <div
        className="menu-modal-confirm-card om-cancel-modal-card"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="menu-confirm-icon-wrap warn">
          <LuTriangleAlert size={28} />
        </div>
        <h2 className="menu-confirm-title">Cancel Order</h2>
        <p className="menu-confirm-subtext">
          Are you sure you want to cancel order <strong>{order.id}</strong> for <strong>{order.customer}</strong>?
        </p>

        {isAssignedOrEnRoute && (
          <div className="om-cancel-warning-banner" role="alert">
            <LuTriangleAlert size={18} />
            <span>Warning: A delivery rider has already been assigned / is on the way for this order.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="om-cancel-form">
          <div className="om-cancel-field-group">
            <label className="om-cancel-field-label" id="om-cancel-reason-label">
              Cancellation Reason <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <div className="om-cancel-select-wrap" ref={reasonRef}>
              <button
                type="button"
                className={`om-cancel-select-btn${reasonOpen ? ' open' : ''}${!reason ? ' placeholder' : ''}`}
                aria-labelledby="om-cancel-reason-label"
                aria-haspopup="listbox"
                aria-expanded={reasonOpen}
                onClick={() => setReasonOpen((v) => !v)}
              >
                <span>{reason || 'Select a reason...'}</span>
                <LuChevronDown
                  className={`om-cancel-select-chevron${reasonOpen ? ' open' : ''}`}
                  size={16}
                />
              </button>
              {reasonOpen && (
                <div className="om-cancel-select-menu" role="listbox" aria-labelledby="om-cancel-reason-label">
                  {reasonOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      role="option"
                      aria-selected={reason === opt}
                      className={`om-cancel-select-option${reason === opt ? ' selected' : ''}`}
                      onClick={() => {
                        setReason(opt)
                        setError('')
                        setReasonOpen(false)
                      }}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {reason === 'Other' && (
            <div className="om-cancel-field-group">
              <label className="om-cancel-field-label" htmlFor="om-cancel-other-textarea">
                Describe the situation <span style={{ color: '#EF4444' }}>*</span>
              </label>
              <textarea
                id="om-cancel-other-textarea"
                className="om-cancel-textarea"
                placeholder="Describe the situation in your own words..."
                rows={3}
                value={otherReason}
                onChange={(e) => {
                  setOtherReason(e.target.value)
                  setError('')
                }}
                maxLength={240}
                autoFocus
                required
              />
            </div>
          )}

          {error && <p className="om-cancel-error">{error}</p>}

          <div className="menu-confirm-actions" style={{ marginTop: '20px' }}>
            <button type="button" className="menu-modal-btn cancel" onClick={onClose} disabled={saving}>
              Keep Order
            </button>
            <button
              type="submit"
              className="menu-modal-btn confirm-archive"
              disabled={saving || !reason || (reason === 'Other' && !otherReason.trim())}
            >
              {saving ? 'Cancelling...' : 'Cancel Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function NoShowReviewModal({
  order,
  onClose,
  onConfirm,
  onResume,
  onViewProof,
  saving,
}) {
  const [notes, setNotes] = useState(order?.no_show_notes || '')
  const isPendingReview = order?.status === 'No-Show Pending'
  const currentStrikes = Number(order?.customer_no_show_count || 0)
  const nextStrike = order?.customer_id ? currentStrikes + 1 : null
  const willBlocklist = nextStrike !== null && nextStrike >= 3

  function handleSubmit(e) {
    e.preventDefault()
    onConfirm(notes.trim())
  }

  return (
    <div className="om-modal-backdrop" role="presentation">
      <div
        className="om-detail-modal"
        style={{ maxWidth: '520px' }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="om-detail-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <LuTriangleAlert size={20} color="#DC2626" />
            {isPendingReview ? `Review Rider No-Show Report (${order.id})` : `Mark Order as No-Show (${order.id})`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B7280' }}
            aria-label="Close"
          >
            <LuX size={18} />
          </button>
        </div>

        <div className={`om-noshow-info-box${isPendingReview ? ' pending' : ''}`}>
          <strong>Customer:</strong> {order.customer}
          {order.customer_phone ? ` (${order.customer_phone})` : ''} · <strong>Total:</strong> {peso(order.price)}
          <br />
          {isPendingReview && order.no_show_reported_at_label && (
            <>
              <strong>Reported by Rider:</strong> {order.driver_name || 'Rider'} on {order.no_show_reported_at_label}
              <br />
            </>
          )}
          <span>
            Confirming No-Show keeps cooked ingredients deducted (<strong>no restock</strong>) and logs {peso(order.price)} as unrecovered No-Show Loss in Reports.
          </span>
          {nextStrike !== null && (
            <div style={{ marginTop: '6px', fontWeight: 600 }}>
              {willBlocklist
                ? `Strike ${nextStrike} of 3: Confirming will automatically BLOCKLIST this customer from placing new orders.`
                : `This will record Strike ${nextStrike} of 3 for this customer.`}
            </div>
          )}
        </div>

        {order.no_show_proof && (
          <div style={{ marginBottom: '12px' }}>
            <div className="om-proof-heading" style={{ marginBottom: '6px' }}>
              <LuCamera size={14} /> Rider Location / Gate Proof Photo
            </div>
            <button
              type="button"
              className="om-proof-thumb-btn"
              onClick={() =>
                onViewProof({
                  url: order.no_show_proof,
                  orderId: order.id,
                  customer: order.customer,
                  rider: order.driver_name,
                  deliveredAt: order.no_show_reported_at_label || null,
                })
              }
            >
              <img
                src={resolveMediaUrl(order.no_show_proof)}
                alt={`No-show proof for ${order.id}`}
                className="om-proof-thumb"
                style={{ maxHeight: '180px', objectFit: 'cover' }}
              />
              <span className="om-proof-zoom-pill">
                <LuZoomIn size={13} /> Click to enlarge
              </span>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="om-cancel-field-group">
            <label className="om-cancel-field-label" htmlFor="om-noshow-notes">
              Verification Notes
            </label>
            <textarea
              id="om-noshow-notes"
              className="om-cancel-textarea"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Store called customer twice, no answer after rider waited 15 minutes..."
              maxLength={1000}
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              flexWrap: 'wrap',
              gap: '8px',
              marginTop: '18px',
            }}
          >
            <button type="button" className="menu-modal-btn cancel" onClick={onClose} disabled={saving}>
              Close
            </button>
            {isPendingReview && (
              <button
                type="button"
                className="om-noshow-btn-resume"
                onClick={onResume}
                disabled={saving}
              >
                {saving ? 'Updating...' : 'Customer Reached: Resume Delivery'}
              </button>
            )}
            <button
              type="submit"
              className="menu-modal-btn confirm-archive"
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Confirm No-Show'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function OrderManagement({ onDispatchOrder } = {}) {
  const [orders, setOrders] = useState([])
  const [serverStats, setServerStats] = useState(null)
  const [menuCatalog, setMenuCatalog] = useState([])
  const [status, setStatus] = useState('All Status')
  const [type, setType] = useState('All Types')
  const [date, setDate] = useState('Today')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [createOpen, setCreateOpen] = useState(false)
  const [openFilter, setOpenFilter] = useState(null)
  const [saving, setSaving] = useState(false)
  const { menuRef, menu: rowMenu, toggleMenu, closeMenu: closeRowMenu } = useRowActionMenu()
  const [viewOrder, setViewOrder] = useState(null)
  const [proofPreview, setProofPreview] = useState(null)
  const [cancelTarget, setCancelTarget] = useState(null)
  const [cancelling, setCancelling] = useState(false)
  const [noShowTarget, setNoShowTarget] = useState(null)
  const [savingNoShow, setSavingNoShow] = useState(false)
  const [updatingOrderId, setUpdatingOrderId] = useState(null)
  const [orderError, setOrderError] = useState('')
  const [actionError, setActionError] = useState('')
  const [loading, setLoading] = useState(true)

  const statusRef = useRef(null)
  const typeRef = useRef(null)
  const dateRef = useRef(null)
  const loadingOrdersRef = useRef(false)
  const updatingOrderIdRef = useRef(null)
  const ordersMutationVersionRef = useRef(0)
  const ordersFetchIdRef = useRef(0)

  async function refreshMenuCatalog() {
    try {
      const m = await ordersApi.menuOptions()
      setMenuCatalog(m.data?.data || m.data || [])
    } catch (err) {
      console.error('Failed to refresh menu catalog:', err)
    }
  }

  async function loadOrders({ force = false } = {}) {
    if (!force && (loadingOrdersRef.current || updatingOrderIdRef.current !== null)) {
      return
    }
    const startMutationVersion = ordersMutationVersionRef.current
    const fetchId = ++ordersFetchIdRef.current
    loadingOrdersRef.current = true
    try {
      const o = await ordersApi.list()
      if (
        ordersMutationVersionRef.current !== startMutationVersion ||
        fetchId !== ordersFetchIdRef.current
      ) {
        return
      }
      setOrders(o.data?.data || o.data || [])
      if (o.data?.meta?.stats) {
        setServerStats(o.data.meta.stats)
      }
    } catch (err) {
      console.error(err)
    } finally {
      if (fetchId === ordersFetchIdRef.current) {
        loadingOrdersRef.current = false
      }
      setLoading(false)
    }
  }

  useEffect(() => {
    loadOrders({ force: true }).catch(console.error)
    const interval = setInterval(() => {
      loadOrders().catch(console.error)
    }, 3000)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    if (createOpen) {
      setOrderError('')
      refreshMenuCatalog().catch(console.error)
    }
  }, [createOpen])

  useEffect(() => {
    function onDoc(e) {
      const refs = [statusRef, typeRef, dateRef]
      if (refs.every((r) => r.current && !r.current.contains(e.target))) {
        setOpenFilter(null)
      }
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const now = new Date()
    const todayYmd = getManilaDateYmd(now)
    const thisYm = getManilaYearMonth(now)

    return orders.filter((o) => {
      // Status filter
      if (status !== 'All' && status !== 'All Status' && o.status !== status) {
        return false
      }
      // Type filter
      if (type !== 'All' && type !== 'All Types' && o.type !== type) {
        return false
      }
      // Date filter
      if (date !== 'All Time' && o.created_at) {
        const orderDate = new Date(o.created_at)
        if (date === 'Today') {
          if (getManilaDateYmd(orderDate) !== todayYmd) return false
        } else if (date === 'This Week') {
          const diffDays = (now - orderDate) / (1000 * 60 * 60 * 24)
          if (diffDays > 7 || diffDays < 0) return false
        } else if (date === 'This Month') {
          if (getManilaYearMonth(orderDate) !== thisYm) {
            return false
          }
        }
      }
      // Search filter
      if (q) {
        const matchId = o.id && o.id.toLowerCase().includes(q)
        const matchCustomer = o.customer && o.customer.toLowerCase().includes(q)
        const matchItems = o.items && o.items.toLowerCase().includes(q)
        if (!matchId && !matchCustomer && !matchItems) return false
      }
      return true
    })
  }, [orders, status, type, date, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const rowMenuOrder = rowMenu?.orderId
    ? orders.find((o) => o.db_id === rowMenu.orderId) || null
    : null

  const stats = {
    total:
      serverStats?.total ??
      (orders.filter((o) => {
        if (!o.created_at) return true
        return isSameManilaDay(o.created_at)
      }).length || orders.length),
    completed:
      serverStats?.completed ?? orders.filter((o) => o.status === 'Completed').length,
    pending:
      serverStats?.pending ?? orders.filter((o) => o.status === 'Pending').length,
    delivery:
      serverStats?.delivery ?? orders.filter((o) => o.status === 'Out for Delivery').length,
  }

  const maxOrderNumber = orders.reduce((max, o) => {
    const match = String(o.id || o.order_code || '').match(/(\d+)/)
    if (!match) return max
    const num = parseInt(match[1], 10)
    return num > max && num < 100000 ? num : max
  }, 27)
  const nextOrderId = `#ORD-${String(maxOrderNumber + 1).padStart(5, '0')}`

  async function handlePlace(payload) {
    setSaving(true)
    setOrderError('')
    try {
      const res = await ordersApi.create(payload)
      ordersMutationVersionRef.current += 1
      await loadOrders({ force: true })
      window.dispatchEvent(new Event('mb:order-updated'))
      setCreateOpen(false)
      setPage(1)
      return res
    } catch (err) {
      console.error(err)
      const isTimeoutOrNetwork =
        !err.response ||
        err.code === 'ECONNABORTED' ||
        err.message?.includes('Network Error') ||
        err.message?.includes('timeout')
      const message = isTimeoutOrNetwork
        ? 'Connection lost or timed out. We could not verify if the order was placed. Tap "Retry Order" to safely retry without duplicate orders.'
        : err.response?.data?.errors?.items?.[0] ||
          err.response?.data?.message ||
          'Failed to create order.'
      setOrderError(message)
      await refreshMenuCatalog()
      throw err
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmCancel(reason) {
    if (!cancelTarget?.db_id) return
    setCancelling(true)
    setActionError('')
    ordersMutationVersionRef.current += 1
    try {
      const { data } = await ordersApi.updateStatus(cancelTarget.db_id, {
        status: 'Cancelled',
        cancellation_reason: reason,
      })
      const updated = data?.data || data
      if (updated?.db_id) {
        setOrders((prev) => prev.map((o) => (o.db_id === cancelTarget.db_id ? updated : o)))
      }
      setCancelTarget(null)
      window.dispatchEvent(new Event('mb:order-updated'))
      loadOrders({ force: true }).catch(console.error)
    } catch (err) {
      console.error(err)
      alert(err?.response?.data?.message || 'Failed to cancel order.')
    } finally {
      setCancelling(false)
    }
  }

  async function handleConfirmNoShow(notes) {
    if (!noShowTarget?.db_id) return
    setSavingNoShow(true)
    setActionError('')
    ordersMutationVersionRef.current += 1
    try {
      const { data } = await ordersApi.confirmNoShow(noShowTarget.db_id, notes)
      const updated = data?.data || data
      if (updated?.db_id) {
        setOrders((prev) => prev.map((o) => (o.db_id === noShowTarget.db_id ? updated : o)))
        setViewOrder((prev) => (prev && prev.db_id === noShowTarget.db_id ? updated : prev))
      }
      setNoShowTarget(null)
      window.dispatchEvent(new Event('mb:order-updated'))
      loadOrders({ force: true }).catch(console.error)
      if (data?.auto_blocklisted) {
        alert(data.message || 'No-Show confirmed and customer was automatically blocklisted (3 strikes).')
      }
    } catch (err) {
      console.error(err)
      alert(err?.response?.data?.message || 'Failed to confirm customer no-show.')
    } finally {
      setSavingNoShow(false)
    }
  }

  async function handleResumeDelivery() {
    if (!noShowTarget?.db_id) return
    setSavingNoShow(true)
    setActionError('')
    ordersMutationVersionRef.current += 1
    try {
      const { data } = await ordersApi.resumeDelivery(noShowTarget.db_id)
      const updated = data?.data || data
      if (updated?.db_id) {
        setOrders((prev) => prev.map((o) => (o.db_id === noShowTarget.db_id ? updated : o)))
        setViewOrder((prev) => (prev && prev.db_id === noShowTarget.db_id ? updated : prev))
      }
      setNoShowTarget(null)
      window.dispatchEvent(new Event('mb:order-updated'))
      loadOrders({ force: true }).catch(console.error)
    } catch (err) {
      console.error(err)
      alert(err?.response?.data?.message || 'Failed to resume delivery.')
    } finally {
      setSavingNoShow(false)
    }
  }

  async function handleAction(order, actionOverride = null) {
    const action = actionOverride || order.action
    if (action === 'Review No-Show') {
      setNoShowTarget(order)
      return
    }
    if (action === 'Dispatch') {
      if (typeof onDispatchOrder === 'function') {
        onDispatchOrder(order)
      } else {
        setActionError('This order is ready for dispatch. Open the Dispatch page to assign a rider.')
      }
      return
    }
    if (action === 'View' || action === 'Track') {
      setViewOrder(order)
      return
    }
    const next =
      action === 'Confirm'
        ? 'Preparing'
        : action === 'Mark Ready'
          ? 'Ready'
          : action === 'Complete'
            ? 'Completed'
            : null
    if (!next || !order.db_id || updatingOrderIdRef.current === order.db_id) return
    updatingOrderIdRef.current = order.db_id
    setUpdatingOrderId(order.db_id)
    setActionError('')
    ordersMutationVersionRef.current += 1
    try {
      const { data } = await ordersApi.updateStatus(order.db_id, next)
      const updated = data?.data || data
      if (updated?.db_id) {
        setOrders((prev) => prev.map((o) => (o.db_id === order.db_id ? updated : o)))
        setViewOrder((prev) => (prev && prev.db_id === order.db_id ? updated : prev))
      }
      window.dispatchEvent(new Event('mb:order-updated'))
      // Refresh stats & orders list in background so the button never stays stuck on "Updating..."
      loadOrders({ force: true }).catch(console.error)
    } catch (err) {
      console.error(err)
      const message =
        err?.response?.data?.message ||
        (err?.code === 'ECONNABORTED'
          ? 'Request timed out while updating order status. Please try again.'
          : 'Failed to update order status. Please try again.')
      setActionError(message)
    } finally {
      updatingOrderIdRef.current = null
      setUpdatingOrderId(null)
    }
  }

  return (
    <div className="om-page">
      <header className="om-header">
        <h1 className="om-title">Order Management</h1>
      </header>

      {/* 4 Stat Cards */}
      {loading ? (
        <StatCardsSkeleton
          count={4}
          gridClassName="om-stats-grid"
          cardClassName="om-stat-card"
        />
      ) : (
      <section className="om-stats-grid">
        <article className="om-stat-card">
          <div className="om-stat-icon-wrap orange">
            <LuShoppingCart size={22} />
          </div>
          <div className="om-stat-info">
            <div className="om-stat-value">{stats.total}</div>
            <div className="om-stat-label">Total Orders Today</div>
          </div>
        </article>

        <article className="om-stat-card">
          <div className="om-stat-icon-wrap green">
            <LuCircleCheck size={22} />
          </div>
          <div className="om-stat-info">
            <div className="om-stat-value">{stats.completed}</div>
            <div className="om-stat-label">Orders Completed</div>
          </div>
        </article>

        <article className="om-stat-card">
          <div className="om-stat-icon-wrap amber">
            <LuClock size={22} />
          </div>
          <div className="om-stat-info">
            <div className="om-stat-value">{stats.pending}</div>
            <div className="om-stat-label">Pending Orders</div>
          </div>
        </article>

        <article className="om-stat-card">
          <div className="om-stat-icon-wrap blue">
            <LuBike size={22} />
          </div>
          <div className="om-stat-info">
            <div className="om-stat-value">{stats.delivery}</div>
            <div className="om-stat-label">Out for Delivery</div>
          </div>
        </article>
      </section>
      )}

      {/* Filter Row */}
      <section className="om-toolbar">
        <div className="om-filters">
          <FilterSelect
            value={status}
            options={STATUS_OPTIONS}
            open={openFilter === 'status'}
            onToggle={() => setOpenFilter((v) => (v === 'status' ? null : 'status'))}
            onSelect={(v) => {
              setStatus(v)
              setOpenFilter(null)
              setPage(1)
            }}
            menuRef={statusRef}
          />
          <FilterSelect
            value={type}
            options={TYPE_OPTIONS}
            open={openFilter === 'type'}
            onToggle={() => setOpenFilter((v) => (v === 'type' ? null : 'type'))}
            onSelect={(v) => {
              setType(v)
              setOpenFilter(null)
              setPage(1)
            }}
            menuRef={typeRef}
          />
          <FilterSelect
            value={date}
            options={DATE_OPTIONS}
            open={openFilter === 'date'}
            onToggle={() => setOpenFilter((v) => (v === 'date' ? null : 'date'))}
            onSelect={(v) => {
              setDate(v)
              setOpenFilter(null)
              setPage(1)
            }}
            menuRef={dateRef}
          />
          <div className="om-search-wrap">
            <LuSearch className="om-search-icon" size={16} />
            <input
              type="text"
              placeholder="Search by ID or Customer"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              className="om-search-input"
            />
          </div>
        </div>

        <button
          type="button"
          className="om-create-btn"
          onClick={() => {
            setCreateOpen(true)
          }}
        >
          <LuPlus size={16} />
          <span>Create Order</span>
        </button>
      </section>

      {/* Action Error Banner */}
      {actionError && (
        <div
          className="om-order-error-banner"
          role="alert"
          style={{ marginBottom: '12px' }}
        >
          <span>{actionError}</span>
          <button
            type="button"
            className="om-order-error-close"
            onClick={() => setActionError('')}
            aria-label="Dismiss error"
          >
            <LuX size={14} />
          </button>
        </div>
      )}

      {/* Main Table / Empty State Card */}
      <section className="om-main-card">
        {!loading && pageRows.length === 0 ? (
          <div className="om-empty-state">
            <EmptyState
              icon="receipt"
              title={
                search || status !== 'All Status' || type !== 'All Types'
                  ? 'No matching orders found'
                  : 'Queue is clear'
              }
              subtitle={
                search || status !== 'All Status' || type !== 'All Types'
                  ? 'Try adjusting your search query or filter settings.'
                  : 'New orders will appear here once received.'
              }
              action={
                Boolean(search || status !== 'All Status' || type !== 'All Types') && (
                  <button
                    type="button"
                    className="om-empty-btn-secondary"
                    onClick={() => {
                      setSearch('')
                      setStatus('All Status')
                      setType('All Types')
                      setPage(1)
                    }}
                  >
                    Clear Filters
                  </button>
                )
              }
            />
          </div>
        ) : (
            <div className="om-table-wrap">
              <table className="om-table">
                <thead>
                  <tr>
                    <th>ORDER ID</th>
                    <th>CUSTOMER</th>
                    <th>ORDER TYPE</th>
                    <th>ITEMS</th>
                    <th>TOTAL</th>
                    <th>STATUS</th>
                    <th style={{ textAlign: 'right' }}>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <TableRowsSkeleton
                      rows={5}
                      shapes={['id', 'text', 'short', 'text', 'money', 'badge', 'action']}
                    />
                  ) : (
                  pageRows.map((o) => {
                    const effectiveAction =
                      o.action === 'Dispatch' ||
                      (o.status === 'Ready' && o.type === 'Online Order' && o.action === 'Track')
                        ? 'Dispatch'
                        : o.action
                    const isDispatch = effectiveAction === 'Dispatch'
                    const isReviewNoShow = effectiveAction === 'Review No-Show'
                    return (
                    <tr key={o.id}>
                      <td className="om-id-cell">{o.id}</td>
                      <td className="om-customer-cell">
                        <div>{o.customer}</div>
                        {renderCustomerRiskBadge(o)}
                      </td>
                      <td className="om-type-cell">{o.type}</td>
                      <td className="om-items-cell">{o.items}</td>
                      <td className="om-total-cell">{peso(o.price)}</td>
                      <td>
                        <span className={`om-status-badge ${statusClass(o.status)}`}>
                          {o.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="om-actions-cell">
                          {['Confirm', 'Mark Ready', 'Complete', 'Dispatch', 'Review No-Show'].includes(effectiveAction) && (
                            <button
                              type="button"
                              className={`om-primary-action-btn${isDispatch ? ' dispatch' : ''}${isReviewNoShow ? ' review-no-show' : ''}`}
                              disabled={!isDispatch && !isReviewNoShow && updatingOrderId === o.db_id}
                              onClick={() => handleAction(o, effectiveAction)}
                              title={
                                isDispatch
                                  ? 'Go to Dispatch to assign a rider'
                                  : isReviewNoShow
                                    ? 'Review rider no-show proof and confirm or resume delivery'
                                    : undefined
                              }
                            >
                              {isDispatch ? (
                                <>
                                  <LuBike size={14} />
                                  <span>Dispatch</span>
                                </>
                              ) : isReviewNoShow ? (
                                <>
                                  <LuTriangleAlert size={14} />
                                  <span>Review No-Show</span>
                                </>
                              ) : updatingOrderId === o.db_id ? (
                                'Updating...'
                              ) : (
                                effectiveAction
                              )}
                            </button>
                          )}
                          {!['Confirm', 'Mark Ready', 'Complete', 'Dispatch', 'Review No-Show'].includes(effectiveAction) &&
                            (o.proof_of_delivery || o.no_show_proof) && (
                              <button
                                type="button"
                                className="om-proof-action-btn"
                                onClick={() =>
                                  setProofPreview({
                                    url: o.proof_of_delivery || o.no_show_proof,
                                    orderId: o.id,
                                    customer: o.customer,
                                    rider: o.driver_name,
                                    deliveredAt:
                                      o.delivered_at_label ||
                                      o.no_show_reported_at_label ||
                                      (o.delivered_at ? formatManilaDateTime(o.delivered_at) : null),
                                  })
                                }
                                title={o.no_show_proof && !o.proof_of_delivery ? 'View rider no-show proof photo' : 'View proof of delivery photo uploaded by rider'}
                              >
                                <LuCamera size={13} />
                                <span>View Photo</span>
                              </button>
                            )}
                          <button
                            type="button"
                            className="om-more-btn"
                            onClick={(e) =>
                              toggleMenu(e, `order-${o.db_id}`, { orderId: o.db_id })
                            }
                            aria-label="Actions"
                          >
                            <LuEllipsis size={18} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    )
                  })
                  )}
                </tbody>
              </table>
            </div>
          )}

        {/*
         * Prompt 48 Investigation Report — Global Pagination Standardization:
         * 1. Shared vs. Per-Table Logic: Neither web codebase uses a shared reusable
         *    pagination component or hook; each table component manages its own page
         *    state, page count calculation, and pagination bar JSX independently.
         * 2. Tables Audited & Standardized Across Both Web Codebases:
         *    - Owner / Super Admin Web (morebites-frontend):
         *      * MenuManagement.jsx (Menu Management table)
         *      * OrderManagement.jsx (Orders table)
         *      * CustomerManagement.jsx (Customers table)
         *      * RecordsReports.jsx (All Transactions, Delivery Records, Customer Records tabs)
         *      * InventoryStock.jsx (Main Stock table & Inventory Activity History modal table)
         *      * ExpiringStock.jsx (Expiring Stock table)
         *      * DispatchManagement.jsx (Pending Deliveries & Delivery Status Monitoring tables)
         *      * AccountManagement.jsx (Admins, Drivers, and Cashiers tables)
         *      * DriverManagement.jsx (Drivers table)
         *      * BlacklistDrivers.jsx (Blacklisted Drivers table)
         *      * ArchivePage.jsx (Admin Archives & Driver Archives tables)
         *    - Admin / Supervisor Web (admin-morebytes):
         *      * Menu.jsx (Menu Management table)
         *      * Inventory.jsx (Main Inventory table & Activity History modal table)
         *      * Orders.jsx (Orders table & POS modal catalog pagination)
         *      * Dispatch.jsx (Pending Deliveries & Delivery Status Monitoring tables)
         *      * Reports.jsx (Sales Transactions, Delivery Records, Customer Records tabs)
         *      * Driver.jsx (Drivers table)
         */}
        <div className="om-pagination-row">
          <span className="om-pagination-info">
            Showing {filtered.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1} to{' '}
            {Math.min(currentPage * PAGE_SIZE, filtered.length)} of {filtered.length} orders
          </span>
          <PaginationControls
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </div>
      </section>

      {/* Row Action Menu Popup */}
      {rowMenu && rowMenuOrder && (
        <RowActionMenuPopup menuRef={menuRef} top={rowMenu.top} left={rowMenu.left}>
          <button
            type="button"
            onClick={() => {
              setViewOrder(rowMenuOrder)
              closeRowMenu()
            }}
          >
            View Order Details
          </button>
          {rowMenuOrder.proof_of_delivery && (
            <button
              type="button"
              onClick={() => {
                setProofPreview({
                  url: rowMenuOrder.proof_of_delivery,
                  orderId: rowMenuOrder.id,
                  customer: rowMenuOrder.customer,
                  rider: rowMenuOrder.driver_name,
                  deliveredAt:
                    rowMenuOrder.delivered_at_label ||
                    (rowMenuOrder.delivered_at ? formatManilaDateTime(rowMenuOrder.delivered_at) : null),
                })
                closeRowMenu()
              }}
            >
              View Delivery Photo
            </button>
          )}
          {rowMenuOrder.no_show_proof && (
            <button
              type="button"
              onClick={() => {
                setProofPreview({
                  url: rowMenuOrder.no_show_proof,
                  orderId: rowMenuOrder.id,
                  customer: rowMenuOrder.customer,
                  rider: rowMenuOrder.driver_name,
                  deliveredAt: rowMenuOrder.no_show_reported_at_label || null,
                })
                closeRowMenu()
              }}
            >
              View No-Show Photo
            </button>
          )}
          {rowMenuOrder.type === 'Online Order' &&
            ['Assigned', 'Picked Up', 'Out for Delivery', 'No-Show Pending'].includes(
              rowMenuOrder.status,
            ) && (
            <button
              type="button"
              className="om-row-action-cancel"
              onClick={() => {
                setNoShowTarget(rowMenuOrder)
                closeRowMenu()
              }}
            >
              {rowMenuOrder.status === 'No-Show Pending' ? 'Review No-Show' : 'Mark as No-Show'}
            </button>
          )}
          {!['Completed', 'Cancelled', 'No-Show'].includes(rowMenuOrder.status) && (
            <button
              type="button"
              className="om-row-action-cancel"
              onClick={() => {
                setCancelTarget(rowMenuOrder)
                closeRowMenu()
              }}
            >
              Cancel Order
            </button>
          )}
        </RowActionMenuPopup>
      )}

      {/* No-Show Review / Confirmation Modal */}
      {noShowTarget && (
        <NoShowReviewModal
          order={noShowTarget}
          onClose={() => setNoShowTarget(null)}
          onConfirm={handleConfirmNoShow}
          onResume={handleResumeDelivery}
          onViewProof={(proof) => setProofPreview(proof)}
          saving={savingNoShow}
        />
      )}

      {/* Cancel Order Modal */}
      {cancelTarget && (
        <CancelOrderModal
          order={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onConfirm={handleConfirmCancel}
          saving={cancelling}
        />
      )}

      {/* POS Create Order Modal */}
      {createOpen && (
        <CreateOrderModal
          orderId={nextOrderId}
          menuCatalog={menuCatalog}
          onClose={() => setCreateOpen(false)}
          onPlace={handlePlace}
          onRefreshMenu={refreshMenuCatalog}
          orderError={orderError}
          onClearError={() => setOrderError('')}
        />
      )}

      {/* Order Details Modal */}
      {viewOrder && (
        <div
          className="om-modal-backdrop"
          role="presentation"
        >
          <div
            className="om-detail-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="om-detail-head">
              <h2>Order Details</h2>
            </div>
            <dl className="om-detail-grid">
              <div>
                <dt>Order ID</dt>
                <dd>{viewOrder.id}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  <span className={`om-status-badge ${statusClass(viewOrder.status)}`}>
                    {viewOrder.status}
                  </span>
                </dd>
              </div>
              {viewOrder.cancellation_reason && (
                <div className="full">
                  <dt>Cancellation Reason</dt>
                  <dd style={{ color: '#EF4444', fontWeight: 500 }}>
                    {viewOrder.cancellation_reason}
                  </dd>
                </div>
              )}
              {(viewOrder.status === 'No-Show' || viewOrder.status === 'No-Show Pending' || viewOrder.no_show_notes) && (
                <div className="full">
                  <dt>No-Show Report</dt>
                  <dd style={{ color: '#B91C1C', fontWeight: 500 }}>
                    {viewOrder.no_show_notes || 'Customer no-show recorded.'}
                    {viewOrder.no_show_confirmed_at_label && (
                      <div style={{ fontSize: '11.5px', color: '#6B7280', marginTop: '2px' }}>
                        Confirmed: {viewOrder.no_show_confirmed_at_label}
                      </div>
                    )}
                  </dd>
                </div>
              )}
              <div>
                <dt>Customer</dt>
                <dd>
                  <div>
                    {viewOrder.customer}
                    {viewOrder.loyalty_customer_id && (
                      <span className="om-loyalty-member-tag">Loyalty Member</span>
                    )}
                  </div>
                  {renderCustomerRiskBadge(viewOrder)}
                </dd>
              </div>
              <div>
                <dt>Order Type</dt>
                <dd>{viewOrder.type}</dd>
              </div>
              <div className="full">
                <dt>Items</dt>
                <dd>
                  {Array.isArray(viewOrder.items_list) && viewOrder.items_list.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {viewOrder.items_list.map((it, idx) => (
                        <div
                          key={it.id || idx}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            padding: '6px 10px',
                            background: '#F9FAFB',
                            border: '1px solid #E5E7EB',
                            borderRadius: '8px',
                            gap: '8px',
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600, color: '#111827', fontSize: '13px' }}>
                              {it.qty}x {it.name}
                            </div>
                            {Array.isArray(it.removed_ingredients) && it.removed_ingredients.length > 0 && (
                              <div style={{ fontSize: '11.5px', color: '#D97706', fontWeight: 500, marginTop: '2px' }}>
                                Without:{' '}
                                {it.removed_ingredients
                                  .map((r) =>
                                    typeof r === 'string'
                                      ? r
                                      : `${r.name}${Number(r.price) > 0 ? ` (-₱${r.price})` : ''}`
                                  )
                                  .join(', ')}
                              </div>
                            )}
                            {it.special_instructions && (
                              <div style={{ fontSize: '11.5px', color: '#6B7280', fontStyle: 'italic', marginTop: '2px' }}>
                                Note: {it.special_instructions}
                              </div>
                            )}
                          </div>
                          <div style={{ fontWeight: 600, color: '#111827', fontSize: '13px', whiteSpace: 'nowrap' }}>
                            {peso(it.line_total ?? it.unit_price * it.qty)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    viewOrder.items || '—'
                  )}
                </dd>
              </div>
              <div className="full">
                <dt>Delivery Address</dt>
                <dd>{viewOrder.address || '—'}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd className="om-total-cell">{peso(viewOrder.price)}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>
                  {viewOrder.created_at
                    ? formatManilaDateTime(viewOrder.created_at)
                    : '—'}
                </dd>
              </div>
            </dl>
            {viewOrder.reported_issues && viewOrder.reported_issues.length > 0 && (
              <div className="om-issue-section">
                <div className="om-issue-heading">
                  <LuTriangleAlert size={14} /> Reported Issues ({viewOrder.reported_issues.length})
                </div>
                <div className="om-issue-list">
                  {viewOrder.reported_issues.map((iss) => (
                    <div key={iss.id} className="om-issue-card">
                      <div className="om-issue-card-head">
                        <div className="om-issue-title-group">
                          <span className="om-issue-title">{iss.issue}</span>
                          <span className="om-issue-dot">•</span>
                          <span className="om-issue-reporter">
                            Reported by: {iss.driver_name || 'Rider'}
                          </span>
                        </div>
                        <span className="om-issue-time">{iss.time_label || iss.created_at}</span>
                      </div>
                      {iss.notes ? (
                        <p className="om-issue-notes">{iss.notes}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(viewOrder.proof_of_delivery ||
              (viewOrder.type === 'Online Order' &&
                ['Completed', 'Delivered'].includes(viewOrder.status))) && (
              <div className="om-proof-section">
                <div className="om-proof-heading">
                  <LuCamera size={14} /> Proof of Delivery
                </div>
                {viewOrder.proof_of_delivery ? (
                  <div className="om-proof-card">
                    <button
                      type="button"
                      className="om-proof-thumb-btn"
                      onClick={() =>
                        setProofPreview({
                          url: viewOrder.proof_of_delivery,
                          orderId: viewOrder.id,
                          customer: viewOrder.customer,
                          rider: viewOrder.driver_name,
                          deliveredAt:
                            viewOrder.delivered_at_label ||
                            (viewOrder.delivered_at
                              ? formatManilaDateTime(viewOrder.delivered_at)
                              : null),
                        })
                      }
                    >
                      <img
                        src={resolveMediaUrl(viewOrder.proof_of_delivery)}
                        alt={`Proof of delivery for ${viewOrder.id}`}
                        className="om-proof-thumb"
                      />
                      <span className="om-proof-zoom-pill">
                        <LuZoomIn size={13} /> Click to enlarge
                      </span>
                    </button>
                    <div className="om-proof-caption">
                      <span>
                        Uploaded by <strong>{viewOrder.driver_name || 'Delivery Rider'}</strong>
                      </span>
                      {(viewOrder.delivered_at_label || viewOrder.delivered_at) && (
                        <span>
                          {viewOrder.delivered_at_label ||
                            formatManilaDateTime(viewOrder.delivered_at)}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="om-proof-empty">
                    <LuImageOff size={16} />
                    <span>No delivery photo was uploaded for this order.</span>
                  </div>
                )}
              </div>
            )}

            {viewOrder.no_show_proof && (
              <div className="om-proof-section">
                <div className="om-proof-heading">
                  <LuCamera size={14} /> Rider No-Show Proof Photo
                </div>
                <div className="om-proof-card">
                  <button
                    type="button"
                    className="om-proof-thumb-btn"
                    onClick={() =>
                      setProofPreview({
                        url: viewOrder.no_show_proof,
                        orderId: viewOrder.id,
                        customer: viewOrder.customer,
                        rider: viewOrder.driver_name,
                        deliveredAt: viewOrder.no_show_reported_at_label || null,
                      })
                    }
                  >
                    <img
                      src={resolveMediaUrl(viewOrder.no_show_proof)}
                      alt={`No-show proof for ${viewOrder.id}`}
                      className="om-proof-thumb"
                    />
                    <span className="om-proof-zoom-pill">
                      <LuZoomIn size={13} /> Click to enlarge
                    </span>
                  </button>
                  <div className="om-proof-caption">
                    <span>
                      Uploaded by <strong>{viewOrder.driver_name || 'Delivery Rider'}</strong>
                    </span>
                    {viewOrder.no_show_reported_at_label && (
                      <span>{viewOrder.no_show_reported_at_label}</span>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="om-detail-foot">
              {viewOrder.status === 'No-Show Pending' && (
                <button
                  type="button"
                  className="om-primary-action-btn review-no-show"
                  style={{ marginRight: 'auto' }}
                  onClick={() => {
                    const target = viewOrder
                    setViewOrder(null)
                    setNoShowTarget(target)
                  }}
                >
                  Review No-Show
                </button>
              )}
              <button
                type="button"
                className="om-btn-ghost"
                onClick={() => setViewOrder(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ProofPhotoModal proof={proofPreview} onClose={() => setProofPreview(null)} />
    </div>
  )
}
