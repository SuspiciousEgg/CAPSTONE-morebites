import { useEffect, useMemo, useRef, useState } from 'react'
import {
  LuSearch,
  LuChevronDown,
  LuChevronLeft,
  LuChevronRight,
  LuX,
  LuEye,
  LuUsers,
  LuUserCheck,
  LuUserPlus,
  LuStar,
  LuShoppingCart,
  LuCalendar,
  LuCheck,
  LuTriangleAlert,
  LuShieldAlert,
} from 'react-icons/lu'
import { customersApi, mediaUrl } from '../api/client'
import EmptyState from './EmptyState'
import { StatCardsSkeleton, TableRowsSkeleton } from './Skeleton'
import './CustomerManagement.css'

const PAGE_SIZE = 5

function CustomerAvatar({ photo, name }) {
  const [failed, setFailed] = useState(false)
  const initials = name
    ? name
        .split(' ')
        .filter(Boolean)
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'CU'

  if (photo && !failed) {
    return (
      <div className="cm-avatar has-photo">
        <img
          src={mediaUrl(photo)}
          alt={name || 'Customer'}
          className="cm-avatar-img"
          onError={() => setFailed(true)}
        />
      </div>
    )
  }

  return <div className="cm-avatar">{initials}</div>
}

function peso(n) {
  return `₱ ${Number(n).toLocaleString('en-PH')}`
}

function FilterSelect({ value, options, open, onToggle, onSelect, menuRef, icon: Icon }) {
  return (
    <div className="cm-filter" ref={menuRef}>
      <button type="button" className={`cm-filter-btn${open ? ' open' : ''}`} onClick={onToggle}>
        {Icon && <Icon size={14} />}
        {value}
        <LuChevronDown size={14} className="cm-filter-chevron" />
      </button>
      {open && (
        <div className="cm-menu">
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              className={`cm-option${value === opt ? ' active' : ''}`}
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

/* ============================================================================
 * PROMPT 41 DIAGNOSTIC REPORT: Delivery Address Truncation & Customer ID Scope
 * ============================================================================
 * 1. Delivery Address Column CSS Investigation:
 *    - Owner / Super Admin Web (`morebites-frontend/src/components/CustomerManagement.jsx` & `.css`):
 *      Previously, `.cm-table` used `table-layout: auto` and `.cm-table td` had `white-space: nowrap`,
 *      while `.cm-table th:nth-child(3), .cm-table td:nth-child(3)` only had `width: 24%` with NO
 *      `max-width`, NO `overflow: hidden`, and NO `text-overflow: ellipsis`. As a result, the
 *      Delivery Address column expanded to the natural full-text width of long addresses (such as
 *      "Poblacion, Dangcagan, Bukidnon, Barangay 17, Cagayan De Oro"), forcing `.cm-table-wrap`
 *      into horizontal scrolling.
 *    - Admin / Supervisor Web (`admin-morebytes`):
 *      Does not have a standalone Customer Management screen, and its Customer Records report table
 *      (`src/pages/supervisor/Reports.jsx`) does not include a Delivery Address column.
 * 2. Customer ID Visibility Investigation:
 *    - Table Columns: `Customer ID` was already absent from the table columns in both web codebases
 *      (used only internally for the React row `key` prop and modal lookup).
 *    - View Customer Details Modal: `Customer ID` was also missing from the View Customer Details
 *      modal in `CustomerManagement.jsx` following the earlier column removal.
 * 3. Fixes Applied:
 *    - Applied `max-width: 240px`, `white-space: nowrap`, `overflow: hidden`, and
 *      `text-overflow: ellipsis` to the Delivery Address table column (`.cm-address-cell` /
 *      `td:nth-child(3)`), plus a native `title` attribute showing the full untruncated address on hover.
 *    - Kept Delivery Address untruncated with full multi-line wrapping inside the View Customer
 *      Details modal (`.cm-info-card.cm-span-2`).
 *    - Restored `Customer ID` strictly inside the View Customer Details modal (both in the modal
 *      header badge `Customer ID: ...` and as a labeled detail card in `.cm-info-grid`) while keeping
 *      it completely excluded from the table columns.
 * ============================================================================
 */

export default function CustomerManagement() {
  const [customers, setCustomers] = useState([])
  const [orderHistory, setOrderHistory] = useState([])
  const [customerStats, setCustomerStats] = useState({
    total: 0,
    active: 0,
    new_month: 0,
    frequent: 0,
  })
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    customersApi
      .list()
      .then((r) => {
        setCustomers(r.data?.data || r.data || [])
        setCustomerStats(
          r.data?.meta?.stats || {
            total: 0,
            active: 0,
            new_month: 0,
            frequent: 0,
          },
        )
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])
  const [sort, setSort] = useState('Highest Order')
  const [dateSort, setDateSort] = useState('Date Registered (Oldest)')
  const [status, setStatus] = useState('All Status')
  const [openFilter, setOpenFilter] = useState(null)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const [blockReason, setBlockReason] = useState('')
  const [resetStrikesOnReinstate, setResetStrikesOnReinstate] = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState(false)

  async function reloadCustomers() {
    try {
      const r = await customersApi.list()
      const list = r.data?.data || r.data || []
      setCustomers(list)
      if (r.data?.meta?.stats) {
        setCustomerStats(r.data.meta.stats)
      }
      if (selected?.db_id) {
        const fresh = list.find((item) => item.db_id === selected.db_id)
        if (fresh) {
          setSelected((prev) => (prev ? { ...prev, ...fresh } : prev))
        }
      }
    } catch (err) {
      console.error(err)
    }
  }

  async function handleBlocklistCustomer() {
    if (!selected?.db_id || updatingStatus) return
    setUpdatingStatus(true)
    try {
      const res = await customersApi.blocklist(selected.db_id, blockReason.trim())
      const updated = res.data?.data
      if (updated) {
        setSelected((prev) => (prev ? { ...prev, ...updated } : prev))
      }
      setBlockReason('')
      await reloadCustomers()
    } catch (err) {
      alert(err?.response?.data?.message || 'Failed to blocklist customer.')
    } finally {
      setUpdatingStatus(false)
    }
  }

  async function handleReinstateCustomer() {
    if (!selected?.db_id || updatingStatus) return
    setUpdatingStatus(true)
    try {
      const res = await customersApi.reinstate(selected.db_id, resetStrikesOnReinstate)
      const updated = res.data?.data
      if (updated) {
        setSelected((prev) => (prev ? { ...prev, ...updated } : prev))
      }
      setResetStrikesOnReinstate(false)
      await reloadCustomers()
    } catch (err) {
      alert(err?.response?.data?.message || 'Failed to reinstate customer.')
    } finally {
      setUpdatingStatus(false)
    }
  }

  const sortRef = useRef(null)
  const dateRef = useRef(null)
  const statusRef = useRef(null)

  useEffect(() => {
    if (!selected?.db_id) {
      setOrderHistory([])
      return
    }
    customersApi
      .show(selected.db_id)
      .then((r) => {
        const data = r.data?.data || {}
        setOrderHistory(data.order_history || [])
        setSelected((prev) => (prev ? { ...prev, ...data } : prev))
      })
      .catch(() => setOrderHistory([]))
  }, [selected?.db_id])

  useEffect(() => {
    function onDoc(e) {
      const refs = [sortRef, dateRef, statusRef]
      if (refs.every((r) => r.current && !r.current.contains(e.target))) setOpenFilter(null)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const filtered = useMemo(() => {
    let list = [...customers]
    const q = search.trim().toLowerCase()
    if (status !== 'All Status') {
      list = list.filter((c) => c.status === status)
    }
    if (q) {
      list = list.filter(
        (c) =>
          (c.name && c.name.toLowerCase().includes(q)) ||
          (c.phone && c.phone.toLowerCase().includes(q)),
      )
    }
    if (sort === 'Highest Order') list.sort((a, b) => b.orders - a.orders)
    if (sort === 'Lowest Order') list.sort((a, b) => a.orders - b.orders)
    if (dateSort.includes('Oldest')) list.sort((a, b) => (a.registered || '').localeCompare(b.registered || ''))
    if (dateSort.includes('Newest')) list.sort((a, b) => (b.registered || '').localeCompare(a.registered || ''))
    return list
  }, [customers, search, sort, dateSort, status])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const rows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const stats = {
    total: customerStats.total ?? customers.length,
    active: customerStats.active ?? customers.filter((c) => c.status === 'ACTIVE').length,
    newMonth: customerStats.new_month ?? 0,
    frequent: customerStats.frequent ?? customers.filter((c) => c.orders >= 15).length,
  }

  return (
    <div className="cm-page">
      <header className="cm-header">
        <div>
          <p className="cm-eyebrow">Customer Management</p>
          <h1>Registered Customers</h1>
        </div>
      </header>

      {loading ? (
        <StatCardsSkeleton
          count={4}
          gridClassName="cm-stats"
          cardClassName="cm-stat sa-card"
          labelFirst
        />
      ) : (
      <section className="cm-stats">
        <article className="cm-stat sa-card">
          <div className="cm-stat-icon purple"><LuUsers size={20} /></div>
          <div>
            <div className="cm-stat-label">Total Customers</div>
            <div className="cm-stat-value">{stats.total.toLocaleString()}</div>
          </div>
        </article>
        <article className="cm-stat sa-card">
          <div className="cm-stat-icon green"><LuUserCheck size={20} /></div>
          <div>
            <div className="cm-stat-label">Active Customers</div>
            <div className="cm-stat-value">{stats.active}</div>
          </div>
        </article>
        <article className="cm-stat sa-card">
          <div className="cm-stat-icon blue"><LuUserPlus size={20} /></div>
          <div>
            <div className="cm-stat-label">New Customers This Month</div>
            <div className="cm-stat-value">{stats.newMonth}</div>
          </div>
        </article>
        <article className="cm-stat sa-card">
          <div className="cm-stat-icon yellow"><LuStar size={20} /></div>
          <div>
            <div className="cm-stat-label">Frequent Buyers</div>
            <div className="cm-stat-value">{stats.frequent}</div>
          </div>
        </article>
      </section>
      )}

      <section className="cm-toolbar sa-card">
        <div className="cm-search">
          <LuSearch size={15} />
          <input
            type="search"
            placeholder="Search customer, categories..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <FilterSelect
          value={sort}
          options={['Highest Order', 'Lowest Order']}
          open={openFilter === 'sort'}
          onToggle={() => setOpenFilter((v) => (v === 'sort' ? null : 'sort'))}
          onSelect={(v) => {
            setSort(v)
            setOpenFilter(null)
          }}
          menuRef={sortRef}
        />
        <FilterSelect
          value={dateSort}
          options={['Date Registered (Oldest)', 'Date Registered (Newest)']}
          open={openFilter === 'date'}
          onToggle={() => setOpenFilter((v) => (v === 'date' ? null : 'date'))}
          onSelect={(v) => {
            setDateSort(v)
            setOpenFilter(null)
          }}
          menuRef={dateRef}
          icon={LuCalendar}
        />
        <FilterSelect
          value={status}
          options={['All Status', 'ACTIVE', 'INACTIVE', 'BLOCKLISTED']}
          open={openFilter === 'status'}
          onToggle={() => setOpenFilter((v) => (v === 'status' ? null : 'status'))}
          onSelect={(v) => {
            setStatus(v)
            setOpenFilter(null)
            setPage(1)
          }}
          menuRef={statusRef}
        />
      </section>

      <section className="cm-table-card sa-card">
        <div className="cm-table-wrap">
          <table className="cm-table">
            <thead>
              <tr>
                <th>Full Name</th>
                <th>Contact Number</th>
                <th>Delivery Address</th>
                <th>Registration Date</th>
                <th>Total Orders</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableRowsSkeleton
                  rows={5}
                  shapes={['text', 'short', 'text', 'short', 'short', 'badge', 'action-btn']}
                />
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '24px 16px', borderBottom: 'none' }}>
                    <EmptyState
                      icon="users"
                      title="No customer records found"
                      subtitle={
                        search
                          ? 'No customers match your active search query.'
                          : 'Registered customer profiles will appear here.'
                      }
                    />
                  </td>
                </tr>
              ) : (
                rows.map((c) => (
                <tr
                  key={c.db_id || c.id || c.name}
                  className={c.status && c.status !== 'ACTIVE' ? 'cm-row-inactive' : ''}
                >
                  <td className="cm-name">
                    <div>{c.name}</div>
                    {Number(c.no_show_count || 0) > 0 && (
                      <span className={`cm-noshow-pill ${c.no_show_risk || 'warning'}`}>
                        <LuTriangleAlert size={11} />
                        {c.no_show_count} {c.no_show_count === 1 ? 'No-Show' : 'No-Shows'}
                      </span>
                    )}
                  </td>
                  <td>{c.phone ? c.phone : <span className="cm-empty">Not provided yet</span>}</td>
                  <td className="cm-address-cell" title={c.address || undefined}>
                    {c.address ? c.address : <span className="cm-empty">Not provided yet</span>}
                  </td>
                  <td>{c.registered || <span className="cm-empty">—</span>}</td>
                  <td>{c.orders}</td>
                  <td>
                    <span
                      className={`cm-badge ${
                        c.is_blocklisted || c.status === 'BLOCKLISTED'
                          ? 'blocklisted'
                          : c.status === 'ACTIVE'
                            ? 'active'
                            : 'inactive'
                      }`}
                    >
                      {c.is_blocklisted || c.status === 'BLOCKLISTED' ? 'BLOCKLISTED' : c.status}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button type="button" className="cm-view" onClick={() => setSelected(c)}>
                      <LuEye size={13} />
                      <span>View</span>
                    </button>
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
        <div className="cm-pagination">
          <span className="cm-pagination-info">
            Showing {(currentPage - 1) * PAGE_SIZE + (filtered.length ? 1 : 0)} to{' '}
            {Math.min(currentPage * PAGE_SIZE, filtered.length)} of {filtered.length} customers
          </span>
          <div className="cm-pages">
            <button
              type="button"
              className="cm-page-btn arrow"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
            >
              <LuChevronLeft size={16} />
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={`cm-page-btn${n === currentPage ? ' active' : ''}`}
                disabled={totalPages <= 1}
                onClick={() => setPage(n)}
              >
                {n}
              </button>
            ))}
            <button
              type="button"
              className="cm-page-btn arrow"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
            >
              <LuChevronRight size={16} />
            </button>
          </div>
        </div>
      </section>

      {selected && (
        <div className="cm-backdrop" role="presentation">
          <div className="cm-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="cm-modal-head">
              <div className="cm-modal-title-wrap">
                <h2>Customer Details</h2>
                {selected.id && (
                  <span className="cm-modal-code">Customer ID: {selected.id}</span>
                )}
              </div>
              <button
                type="button"
                className="cm-modal-close-circle"
                onClick={() => setSelected(null)}
                aria-label="Close"
              >
                <LuX size={18} />
              </button>
            </div>

            <div className="cm-modal-body">
              {/* Profile Card */}
              <div className="cm-profile-card">
                <CustomerAvatar photo={selected.photo} name={selected.name} />
                <div className="cm-profile-info">
                  <div className="cm-profile-name-row">
                    <span className="cm-profile-name">{selected.name}</span>
                    <span
                      className={`cm-badge ${
                        selected.is_blocklisted || selected.status === 'BLOCKLISTED'
                          ? 'blocklisted'
                          : selected.status === 'ACTIVE'
                            ? 'active'
                            : 'inactive'
                      }`}
                    >
                      {selected.is_blocklisted || selected.status === 'BLOCKLISTED'
                        ? 'Blocklisted'
                        : selected.status === 'ACTIVE'
                          ? 'Active'
                          : 'Inactive'}
                    </span>
                  </div>
                  <div className="cm-profile-meta">
                    Registered {selected.registeredFull || selected.registered || '—'}
                  </div>
                </div>
              </div>

              {/* Mini Stats */}
              <div className="cm-mini-stats">
                <div className="cm-mini">
                  <span className="cm-stat-icon yellow">
                    <LuShoppingCart size={18} />
                  </span>
                  <div>
                    <div className="cm-stat-label">Total Orders</div>
                    <strong>{selected.orders}</strong>
                  </div>
                </div>
                <div className="cm-mini">
                  <span className="cm-stat-icon green">
                    <LuCheck size={18} />
                  </span>
                  <div>
                    <div className="cm-stat-label">Total Spent</div>
                    <strong>{peso(selected.spent)}</strong>
                  </div>
                </div>
                <div className="cm-mini">
                  <span className="cm-stat-icon purple">
                    <LuCalendar size={18} />
                  </span>
                  <div>
                    <div className="cm-stat-label">Last Order</div>
                    <strong>{selected.lastOrder}</strong>
                  </div>
                </div>
              </div>

              {/* Customer Information */}
              <div className="cm-modal-section">
                <div className="cm-section-head">
                  <h3>Customer Information</h3>
                </div>
                <div className="cm-info-grid">
                  <div className="cm-info-card">
                    <span className="cm-info-label">Customer ID</span>
                    <span className="cm-info-value">{selected.id || '—'}</span>
                  </div>
                  <div className="cm-info-card">
                    <span className="cm-info-label">Full Name</span>
                    <span className="cm-info-value">{selected.name || '—'}</span>
                  </div>
                  <div className="cm-info-card">
                    <span className="cm-info-label">Contact Number</span>
                    <span className={`cm-info-value${!selected.phone ? ' cm-empty' : ''}`}>
                      {selected.phone || 'Not provided yet'}
                    </span>
                  </div>
                  <div className="cm-info-card">
                    <span className="cm-info-label">Date Registered</span>
                    <span className="cm-info-value">{selected.registered || '—'}</span>
                  </div>
                  <div className="cm-info-card">
                    <span className="cm-info-label">Loyalty Balance</span>
                    <span className="cm-info-value">
                      {(selected.loyalty_points ?? 0).toLocaleString()} pts
                    </span>
                  </div>
                  <div className="cm-info-card">
                    <span className="cm-info-label">Points Expiry</span>
                    <span className={`cm-info-value${selected.points_expired ? ' cm-expired' : !selected.points_expire_at ? ' cm-empty' : ''}`}>
                      {selected.points_expired
                        ? 'Expired'
                        : (selected.points_expire_at || 'No expiry')}
                    </span>
                  </div>
                  <div className="cm-info-card cm-span-2">
                    <span className="cm-info-label">Delivery Address</span>
                    <span className={`cm-info-value${!selected.address ? ' cm-empty' : ''}`}>
                      {selected.address || 'Not provided yet'}
                    </span>
                  </div>
                  <div className="cm-info-card cm-span-2">
                    <span className="cm-info-label">Rider Rating</span>
                    <span className="cm-info-value" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {selected.rider_rating_avg ? <LuStar size={14} color="#F59E0B" fill="#F59E0B" /> : null}
                      <span>{selected.rider_rating_text || 'No ratings yet'}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* No-Show Accountability & Blocklist Controls */}
              <div className="cm-modal-section">
                <div className="cm-section-head">
                  <h3 style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <LuShieldAlert size={16} color={selected.is_blocklisted ? '#B91C1C' : '#D97706'} />
                    No-Show Accountability (3-Strike Policy)
                  </h3>
                  <span className={`cm-noshow-pill ${selected.no_show_risk || 'warning'}`} style={{ marginTop: 0 }}>
                    {Number(selected.no_show_count || 0)} / 3 Strikes
                  </span>
                </div>

                <div className={`cm-blocklist-box${!selected.is_blocklisted && !selected.no_show_count ? ' ok' : ''}`}>
                  <div style={{ fontSize: '13px', color: '#374151', lineHeight: 1.45 }}>
                    {selected.is_blocklisted ? (
                      <>
                        <strong style={{ color: '#991B1B' }}>Account Blocklisted:</strong>{' '}
                        {selected.blocklist_reason || 'Restricted from placing new orders due to repeated no-shows.'}
                        {selected.blocklisted_at && (
                          <div style={{ fontSize: '11.5px', color: '#6B7280', marginTop: 2 }}>
                            Blocklisted on {selected.blocklisted_at}
                          </div>
                        )}
                      </>
                    ) : Number(selected.no_show_count || 0) >= 2 ? (
                      <>
                        <strong style={{ color: '#B91C1C' }}>High Risk ({selected.no_show_count} strikes):</strong>{' '}
                        Staff must confirm by call before preparing orders. One more confirmed no-show automatically blocklists this customer.
                      </>
                    ) : Number(selected.no_show_count || 0) === 1 ? (
                      <>
                        <strong style={{ color: '#B45309' }}>Warning (1 strike):</strong>{' '}
                        Future orders display a confirmation call reminder for store staff.
                      </>
                    ) : (
                      <span>No delivery no-show incidents recorded for this customer.</span>
                    )}
                    {selected.last_no_show_at && (
                      <div style={{ fontSize: '11.5px', color: '#6B7280', marginTop: 2 }}>
                        Latest no-show: {selected.last_no_show_at}
                      </div>
                    )}
                  </div>

                  {selected.is_blocklisted ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '12.5px', color: '#374151', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={resetStrikesOnReinstate}
                          onChange={(e) => setResetStrikesOnReinstate(e.target.checked)}
                        />
                        Reset no-show strike count to 0
                      </label>
                      <button
                        type="button"
                        className="cm-blocklist-btn reinstate"
                        disabled={updatingStatus}
                        onClick={handleReinstateCustomer}
                      >
                        {updatingStatus ? 'Reinstating...' : 'Reinstate Customer'}
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        value={blockReason}
                        onChange={(e) => setBlockReason(e.target.value)}
                        placeholder="Optional reason for blocklisting..."
                        style={{
                          flex: 1,
                          minWidth: '180px',
                          padding: '7px 10px',
                          borderRadius: '8px',
                          border: '1px solid #D1D5DB',
                          fontSize: '12.5px',
                          fontFamily: 'inherit',
                        }}
                      />
                      <button
                        type="button"
                        className="cm-blocklist-btn danger"
                        disabled={updatingStatus}
                        onClick={handleBlocklistCustomer}
                      >
                        {updatingStatus ? 'Saving...' : 'Blocklist Customer'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Order History */}
              <div className="cm-modal-section">
                <div className="cm-section-head">
                  <h3>Order History</h3>
                  <span className="cm-count-badge">
                    {orderHistory.length} {orderHistory.length === 1 ? 'order' : 'orders'}
                  </span>
                </div>
                <div className="cm-history-wrap">
                  <table className="cm-history-table">
                    <thead>
                      <tr>
                        <th>Order ID</th>
                        <th>Date &amp; Time</th>
                        <th>Items</th>
                        <th>Total</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orderHistory.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="cm-history-empty">
                            <EmptyState
                              icon="receipt"
                              title="No orders recorded yet"
                              subtitle="Customer purchase history will appear here."
                              style={{ padding: '20px 16px' }}
                            />
                          </td>
                        </tr>
                      ) : (
                        orderHistory.map((o) => (
                          <tr key={o.id}>
                            <td className="cm-history-id">{o.id}</td>
                            <td className="cm-history-date">{o.datetime}</td>
                            <td className="cm-history-items">{o.items}</td>
                            <td className="cm-history-total">{peso(o.total)}</td>
                            <td>
                              <span
                                className={`cm-status-pill status-${(o.status || '')
                                  .toLowerCase()
                                  .replace(/\s+/g, '-')}`}
                              >
                                {o.status}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
