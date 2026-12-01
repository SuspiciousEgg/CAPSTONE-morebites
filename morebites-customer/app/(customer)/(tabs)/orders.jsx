/**
 * PROMPT 17 INVESTIGATION REPORT: Mobile Orders Tab Restoration
 *
 * 1. Current State vs. Missing Requirements:
 *    - Header:
 *      * Existed: Static centered "My Orders" title with no action items.
 *      * Missing: Notification bell icon (`Ionicons name="notifications"`) in the top right,
 *        dynamic red indicator indicating unread notifications count, and the notifications panel/modal.
 *    - Status-Dependent Action Buttons:
 *      * Existed: Broad condition `canTrack = ["Out for Delivery", "Assigned", "Picked Up"]` and `canRate`
 *        for completed/delivered orders, causing "Track" to appear prematurely when an order was only
 *        assigned or picked up.
 *      * Missing: Strict status-to-button mapping where ONLY "Out for Delivery" displays the "Track" button
 *        (solid black, with location icon) side-by-side with "View Details" (outline button). All other stages
 *        (Assigned, Pending, Preparing, Completed, Cancelled) display "View Details" only.
 *    - End of History Footer:
 *      * Existed: None (the list simply ended with empty bottom padding).
 *      * Missing: Centered footer element featuring the muted food illustration (`assets/images/pizza.png`)
 *        and "End of history" text in gray once all orders for the active filter have rendered.
 *
 * 2. Restoration vs. New Functionality:
 *    - In the initial codebase commit (c72b419), this exact UI pattern (header notification bell with
 *      unread badge, notifications modal overlay with read/unread indicators, and end-of-history footer
 *      with the pizza illustration) was originally created in the project (originally colocated in the
 *      driver home tab).
 *    - During subsequent customer app iterations and backend API integration, the notification bell,
 *      badge, modal, and footer were omitted, and button logic diverged.
 *    - Therefore, this is a RESTORATION of previously-specified design features, updated to consume
 *      the live, per-user-scoped Laravel `notifications` and `notification_reads` database source of truth.
 */

import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { customerApi, mediaUrl } from "../../../src/api/client";
import { feesFromOrder } from "../../../src/api/fees";

const FONT = "Plus Jakarta Sans";
const PRIMARY = "#F97000";

const STATUS_ICONS = {
  "Out for Delivery": "bicycle",
  "Picked Up": "bicycle",
  Assigned: "bicycle",
  Ready: "cube-outline",
  Delivered: "checkmark-circle-outline",
  Completed: "checkmark-circle-outline",
  Preparing: "flame-outline",
  Pending: "time-outline",
  "No-Show Pending": "alert-circle-outline",
  "No-Show": "close-circle-outline",
  Cancelled: "close-circle-outline",
};

const TRACKABLE_STATUSES = [
  "Out for Delivery",
  "Picked Up",
  "Assigned",
  "Ready",
  "Preparing",
  "Pending",
];

function StatusIndicator({ status, prepLabel }) {
  const icon = STATUS_ICONS[status] || "time-outline";
  const displayLabel = status === "Preparing" && prepLabel ? `Preparing (${prepLabel})` : status;
  return (
    <View style={styles.statusIndicator}>
      <Ionicons name={icon} size={18} color="#121212" />
      <Text style={styles.statusText}>{displayLabel}</Text>
    </View>
  );
}

function OrderCard({ order, onViewDetails, onViewProof }) {
  const canTrack =
    TRACKABLE_STATUSES.includes(order.status) ||
    (!["Delivered", "Completed", "Cancelled", "No-Show"].includes(order.status) && Boolean(order.status));
  const proofUri = mediaUrl(order.proof_of_delivery);
  const showProofBtn =
    !canTrack &&
    ["Delivered", "Completed"].includes(order.status) &&
    Boolean(proofUri);

  return (
    <View style={styles.orderCard}>
      <View style={styles.cardHeader}>
        <View>
          <Text style={styles.orderIdLabel}>ORDER ID</Text>
          <Text style={styles.orderId}>{order.id}</Text>
        </View>
        <StatusIndicator status={order.status} prepLabel={order.prep_time_label} />
      </View>

      <View style={styles.itemSummaryWrap}>
        <View style={styles.itemInfoCol}>
          <Text style={styles.itemsText}>{order.itemsLabel}</Text>
          <View style={styles.dateRow}>
            <Ionicons name="calendar-outline" size={14} color="#9CA3AF" />
            <Text style={styles.dateText}>{order.dateLabel}</Text>
          </View>
        </View>
      </View>

      <View style={styles.totalRow}>
        <Text style={styles.totalLabel}>TOTAL AMOUNT</Text>
        <Text style={styles.totalAmount}>₱{Number(order.total).toLocaleString()}</Text>
      </View>

      <View style={styles.actionRow}>
        <Pressable
          style={[styles.detailsButton, (canTrack || showProofBtn) && styles.detailsButtonHalf]}
          onPress={() => onViewDetails(order)}
        >
          <Text style={styles.detailsButtonText}>View Details</Text>
        </Pressable>
        {canTrack ? (
          <Pressable
            style={styles.trackButton}
            onPress={() =>
              router.push({
                pathname: "/(customer)/order-tracking",
                params: {
                  orderId: order.id,
                  dbId: String(order.db_id || ""),
                  order: JSON.stringify(order),
                },
              })
            }
          >
            <Ionicons name="location-outline" size={16} color="#FFFFFF" />
            <Text style={styles.trackButtonText}>Track</Text>
          </Pressable>
        ) : showProofBtn ? (
          <Pressable
            style={styles.proofQuickButton}
            onPress={() => onViewProof(order)}
          >
            <Ionicons name="camera-outline" size={16} color={PRIMARY} />
            <Text style={styles.proofQuickButtonText}>Delivery Photo</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function EndOfHistory() {
  return (
    <View style={styles.endState}>
      <Image
        source={require("../../../assets/images/pizza.png")}
        style={styles.endStateImage}
      />
      <Text style={styles.endStateText}>End of history</Text>
    </View>
  );
}

function EmptyState() {
  return (
    <View style={styles.emptyState}>
      <Ionicons name="receipt-outline" size={68} color="#D1D5DB" />
      <Text style={styles.emptyTitle}>No orders yet</Text>
      <Text style={styles.emptySubtitle}>Your order history will appear here</Text>
      <Pressable style={styles.orderNowButton} onPress={() => router.push("/(customer)/(tabs)/home")}>
        <Text style={styles.orderNowText}>Order Now</Text>
      </Pressable>
    </View>
  );
}

function SummaryRow({ label, value, total, discount }) {
  const numVal = Number(value || 0);
  return (
    <View style={styles.summaryRow}>
      <Text
        style={[
          styles.summaryLabel,
          total && styles.summaryTotalLabel,
          discount && numVal > 0 && { color: "#16A34A", fontWeight: "700" },
        ]}
      >
        {label}
      </Text>
      <Text
        style={[
          styles.summaryValue,
          total && styles.summaryTotalValue,
          discount && styles.discountValue,
          discount && numVal > 0 && { color: "#16A34A", fontWeight: "700" },
        ]}
      >
        {discount
          ? numVal > 0
            ? `- ₱${numVal.toLocaleString()}`
            : "- ₱0"
          : `₱${numVal.toLocaleString()}`}
      </Text>
    </View>
  );
}

function OrderDetailsModal({ visible, order, onClose, onViewProof }) {
  if (!order) return null;

  const { deliveryFee, serviceFee } = feesFromOrder(order);
  const pointsUsed = Number(order.points_used || 0);
  const pointsDiscount = Number(order.points_discount || 0);
  const lateMinutes = Number(order.late_minutes || 0);
  const lateDiscountPercent = Number(order.late_discount_percent || 0);
  const lateDiscount = Number(order.late_discount || 0);
  const computedItemsSubtotal = (order.items || []).reduce(
    (sum, item) => sum + Number(item.price || item.unit_price || 0) * Number(item.quantity || item.qty || 1),
    0
  );
  const subtotal =
    computedItemsSubtotal > 0
      ? computedItemsSubtotal
      : Math.max(0, Number(order.total || 0) + pointsDiscount + lateDiscount - deliveryFee - serviceFee);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.detailsModalOverlay}>
        <Pressable style={styles.detailsSheet} onPress={(event) => event.stopPropagation()}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.detailsHeader}>
              <View>
                <Text style={styles.orderIdLabel}>ORDER ID</Text>
                <Text style={styles.detailsOrderId}>{order.id}</Text>
              </View>
              <StatusIndicator status={order.status} />
            </View>

            <View style={styles.detailsDateRow}>
              <Ionicons name="calendar-outline" size={15} color="#8A8A8A" />
              <Text style={styles.dateText}>{order.dateLabel}</Text>
            </View>

            {order.status === "Preparing" && (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: "#FFF7ED",
                  borderColor: "#FFEDD5",
                  borderWidth: 1,
                  borderRadius: 10,
                  padding: 10,
                  marginBottom: 14,
                }}
              >
                <Ionicons name="flame" size={18} color="#EA580C" />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: FONT, fontSize: 13, fontWeight: "700", color: "#C2410C" }}>
                    Preparing, ready in {order.prep_time_label || "about 15–20 mins"}
                  </Text>
                  <Text style={{ fontFamily: FONT, fontSize: 11, color: "#9A3412" }}>
                    Kitchen prep estimate · Live map tracking starts once a rider picks up your order.
                  </Text>
                </View>
              </View>
            )}

            {order.status === "Cancelled" && order.cancellation_reason ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: "#FEF2F2",
                  borderColor: "#FECACA",
                  borderWidth: 1,
                  borderRadius: 10,
                  padding: 10,
                  marginBottom: 14,
                }}
              >
                <Ionicons name="alert-circle" size={18} color="#DC2626" />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: FONT, fontSize: 12, fontWeight: "700", color: "#991B1B" }}>
                    Cancellation Reason
                  </Text>
                  <Text style={{ fontFamily: FONT, fontSize: 12.5, color: "#B91C1C", marginTop: 1 }}>
                    {order.cancellation_reason}
                  </Text>
                </View>
              </View>
            ) : null}

            {(order.status === "No-Show Pending" || order.status === "No-Show") ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 8,
                  backgroundColor: order.status === "No-Show" ? "#FEF2F2" : "#FFFBEB",
                  borderColor: order.status === "No-Show" ? "#FECACA" : "#FDE68A",
                  borderWidth: 1,
                  borderRadius: 10,
                  padding: 10,
                  marginBottom: 14,
                }}
              >
                <Ionicons
                  name={order.status === "No-Show" ? "close-circle" : "alert-circle"}
                  size={18}
                  color={order.status === "No-Show" ? "#DC2626" : "#D97706"}
                />
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontFamily: FONT,
                      fontSize: 12.5,
                      fontWeight: "700",
                      color: order.status === "No-Show" ? "#991B1B" : "#B45309",
                    }}
                  >
                    {order.status === "No-Show"
                      ? "Delivery Closed — Customer No-Show"
                      : "Delivery Attempt — Store Review in Progress"}
                  </Text>
                  <Text
                    style={{
                      fontFamily: FONT,
                      fontSize: 12,
                      color: order.status === "No-Show" ? "#B91C1C" : "#92400E",
                      marginTop: 2,
                    }}
                  >
                    {order.no_show_notes ||
                      (order.status === "No-Show"
                        ? "Our rider could not complete delivery. Repeated no-shows may restrict your account."
                        : "Our rider could not reach you at the drop-off address. Please answer our store call right away.")}
                  </Text>
                </View>
              </View>
            ) : null}

            <Text style={styles.sectionTitle}>Items</Text>
            <View style={styles.sectionCard}>
              {(order.items || []).map((item, index) => (
                <View key={`${item.id || item.name}-${index}`} style={styles.detailItemRow}>
                  {item.image ? (
                    <Image source={{ uri: item.image }} style={styles.detailFoodImage} />
                  ) : (
                    <View style={styles.foodPlaceholder}>
                      <Ionicons name="fast-food-outline" size={25} color="#8A8A8A" />
                    </View>
                  )}
                  <View style={styles.detailItemInfo}>
                    <Text style={styles.detailItemName}>{item.name}</Text>
                    {item.size ? <Text style={styles.detailItemSize}>Size: {item.size}</Text> : null}
                    {Array.isArray(item.removed_ingredients) && item.removed_ingredients.length > 0 ? (
                      <Text style={{ fontFamily: FONT, fontSize: 11.5, color: "#D97706", fontWeight: "500", marginTop: 2 }}>
                        Without:{" "}
                        {item.removed_ingredients
                          .map((r) =>
                            typeof r === "string"
                              ? r
                              : `${r.name}${Number(r.price) > 0 ? ` (-₱${r.price})` : ""}`
                          )
                          .join(", ")}
                      </Text>
                    ) : null}
                    {item.special_instructions ? (
                      <Text style={{ fontFamily: FONT, fontSize: 11.5, color: "#6B7280", fontStyle: "italic", marginTop: 2 }}>
                        Note: {item.special_instructions}
                      </Text>
                    ) : null}
                    <Text style={styles.detailItemPrice}>₱{item.price}</Text>
                  </View>
                  <Text style={styles.detailQuantity}>x{item.quantity}</Text>
                </View>
              ))}
            </View>

            <Text style={styles.sectionTitle}>Order Summary</Text>
            <View style={styles.sectionCard}>
              <SummaryRow label="Subtotal" value={subtotal} />
              {pointsDiscount > 0 ? (
                <SummaryRow
                  label={`Points Discount (${pointsUsed} pts)`}
                  value={pointsDiscount}
                  discount
                />
              ) : null}
              {lateDiscount > 0 ? (
                <SummaryRow
                  label={`Late Delivery Discount (${lateDiscountPercent}%${
                    lateMinutes > 0 ? ` · ${lateMinutes}m late` : ""
                  })`}
                  value={lateDiscount}
                  discount
                />
              ) : null}
              {pointsDiscount <= 0 && lateDiscount <= 0 ? (
                <SummaryRow label="Discount" value={0} discount />
              ) : null}
              <SummaryRow label="Delivery Fee" value={deliveryFee} />
              <SummaryRow label="Service Fee" value={serviceFee} />
              <View style={styles.summaryDivider} />
              <SummaryRow label="Total Amount" value={order.total} total />
            </View>

            <Text style={styles.sectionTitle}>Delivery Address</Text>
            <View style={styles.addressCard}>
              <Ionicons name="location-outline" size={20} color={PRIMARY} />
              <View style={styles.addressContent}>
                <Text style={styles.customerName}>{order.customer || "Customer"}</Text>
                <Text style={styles.addressText}>{order.address || "No address on file"}</Text>
              </View>
            </View>

            <Text style={styles.sectionTitle}>Payment Method</Text>
            <View style={styles.paymentCard}>
              <Ionicons name="cash-outline" size={20} color="#6B7280" />
              <Text style={styles.paymentText}>
                {order.payment_method === "COD" || !order.payment_method
                  ? "Cash on Delivery (COD)"
                  : order.payment_method}
              </Text>
            </View>

            {["Delivered", "Completed"].includes(order.status) ? (
              <>
                <Text style={styles.sectionTitle}>Proof of Delivery</Text>
                {mediaUrl(order.proof_of_delivery) ? (
                  <Pressable
                    style={styles.proofCard}
                    onPress={() => onViewProof?.(order)}
                  >
                    <View style={styles.proofImageWrap}>
                      <Image
                        source={{ uri: mediaUrl(order.proof_of_delivery) }}
                        style={styles.proofImage}
                        resizeMode="cover"
                      />
                      <View style={styles.proofZoomPill}>
                        <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
                        <Text style={styles.proofZoomPillText}>Tap to view full photo</Text>
                      </View>
                    </View>
                    <Text style={styles.proofCaption}>
                      Photo sent by {order.driver || "your rider"}
                      {order.delivered_at_label ? ` · ${order.delivered_at_label}` : ""}
                    </Text>
                  </Pressable>
                ) : (
                  <View style={styles.proofEmpty}>
                    <Ionicons name="image-outline" size={22} color="#9CA3AF" />
                    <Text style={styles.proofEmptyText}>
                      No delivery photo was uploaded for this order.
                    </Text>
                  </View>
                )}
              </>
            ) : null}
          </ScrollView>

          {["Delivered", "Completed"].includes(order.status) ||
          ["Delivered", "Completed"].includes(order.raw_status) ? (
            <Pressable
              style={styles.viewReceiptButton}
              onPress={() => {
                onClose();
                router.push({
                  pathname: "/(customer)/receipt",
                  params: {
                    orderId: String(order.id || ""),
                    dbId: String(order.db_id || ""),
                    order: JSON.stringify(order),
                  },
                });
              }}
            >
              <Ionicons name="receipt-outline" size={18} color={PRIMARY} />
              <Text style={styles.viewReceiptButtonText}>View Receipt</Text>
            </Pressable>
          ) : null}

          <Pressable style={styles.closeButton} onPress={onClose}>
            <Text style={styles.closeButtonText}>Close</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function NotificationsModal({
  visible,
  notifications,
  loading,
  onClose,
  onNotificationPress,
  onMarkAllAsRead,
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay}>
        <Pressable style={styles.notificationsPanel} onPress={(e) => e.stopPropagation()}>
          <View style={styles.notificationsHeader}>
            <Text style={styles.notificationsTitle}>Notifications</Text>
            <Pressable style={styles.modalCloseButton} hitSlop={8} onPress={onClose}>
              <Ionicons name="close" size={22} color="#121212" />
            </Pressable>
          </View>

          {loading ? (
            <View style={styles.notificationLoading}>
              <ActivityIndicator size="small" color={PRIMARY} />
              <Text style={styles.notificationLoadingText}>Loading notifications...</Text>
            </View>
          ) : notifications.length === 0 ? (
            <View style={styles.notificationEmpty}>
              <Ionicons name="notifications-off-outline" size={38} color="#D1D5DB" />
              <Text style={styles.notificationEmptyText}>No new notifications</Text>
            </View>
          ) : (
            <ScrollView
              style={styles.notificationsList}
              contentContainerStyle={styles.notificationsListContent}
              showsVerticalScrollIndicator={false}
            >
              {notifications.map((item, index) => {
                const isUnread = Boolean(item.unread || (!item.is_read && item.is_read !== undefined));
                return (
                  <Pressable
                    key={`${item.id}-${index}`}
                    style={[styles.notificationItem, isUnread && styles.notificationItemUnread]}
                    onPress={() => onNotificationPress(item)}
                  >
                    <View style={styles.notificationBulletWrap}>
                      {isUnread ? (
                        <View style={styles.notificationDotUnread} />
                      ) : (
                        <View style={styles.notificationDotRead} />
                      )}
                    </View>
                    <View style={styles.notificationContent}>
                      <Text style={[styles.notificationText, isUnread && styles.notificationTextUnread]}>
                        {item.message || item.title}
                      </Text>
                      <Text style={styles.notificationTime}>
                        {item.time ||
                          (item.created_at
                            ? (() => {
                                const d = new Date(item.created_at);
                                if (Number.isNaN(d.getTime())) return "Just now";
                                try {
                                  return d.toLocaleTimeString("en-PH", {
                                    timeZone: "Asia/Manila",
                                    hour: "numeric",
                                    minute: "2-digit",
                                    hour12: true,
                                  });
                                } catch {
                                  const pht = new Date(d.getTime() + 8 * 60 * 60 * 1000);
                                  const h24 = pht.getUTCHours();
                                  return `${h24 % 12 || 12}:${String(pht.getUTCMinutes()).padStart(2, "0")} ${h24 >= 12 ? "PM" : "AM"}`;
                                }
                              })()
                            : "Just now")}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {notifications.some((n) => n.unread || !n.is_read) ? (
            <Pressable style={styles.markAllButton} onPress={onMarkAllAsRead}>
              <Text style={styles.markAllButtonText}>Mark all as read</Text>
            </Pressable>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * PROMPT 39 DIAGNOSTIC REPORT: Notification Bell Badge Hide-at-Zero Behavior (Customer Mobile vs. Web)
 *
 * 1. Investigation Findings:
 *    - Web (`morebites-frontend/src/components/SuperAdminDashboard.jsx`, lines 635-639):
 *      * Conditionally renders `<span className="sa-bell-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>`
 *        strictly when `unreadCount > 0` (rendering `null` when `unreadCount === 0`).
 *      * Derives `unreadCount` directly from the fetched notifications list (`list.filter(n => Boolean(n.unread)).length`)
 *        and optimistically decrements `unreadCount` synchronously on click BEFORE awaiting the API call.
 *    - Customer Mobile (`morebites-customer/app/(tabs)/orders.jsx`) & Driver Mobile (`morebites-drivers/app/(tabs)/home.jsx`):
 *      * Previously rendered an empty red dot (`<View style={styles.unreadDot} />` / `<View style={styles.unreadBadge} />`)
 *        without the unread count number.
 *      * Fetched `unreadCount` and `notifications` in separate, unsynchronized requests and waited for the
 *        network `await` in `handleNotificationPress` / `handleMarkAllAsRead` before updating state. Because the
 *        3-second polling interval (`loadUnreadCount()`) ran concurrently without an in-flight read-mutation guard,
 *        reading the last remaining unread notification could race with an in-flight poll or delayed response,
 *        causing the empty red circle to linger visible at 0 unread items until the screen was reloaded or
 *        navigated away from and back.
 *
 * 2. Fix Applied:
 *    - Updated the badge on both Customer and Driver mobile apps to render the red circle and its count
 *      (`{unreadCount > 99 ? "99+" : String(unreadCount)}`) strictly when `unreadCount > 0`, and render `null`
 *      (no empty red circle, no "0") whenever the unread count for the logged-in user is 0.
 *    - Synchronized `unreadCount` with the per-user notifications list and added optimistic immediate state
 *      updates + `locallyReadIdsRef` tracking so the badge disappears the exact instant the last unread
 *      notification is read and reappears automatically as soon as a new unread notification arrives.
 */
export default function OrdersScreen() {
  const [activeTab, setActiveTab] = useState("All");
  const [detailsVisible, setDetailsVisible] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Notification states
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const locallyReadIdsRef = useRef(new Set());
  const pendingReadMutationsRef = useRef(0);

  const syncNotifications = useCallback(async () => {
    try {
      const [countRes, listRes] = await Promise.all([
        customerApi.unreadNotificationsCount(),
        customerApi.notifications(),
      ]);
      const rawList = Array.isArray(listRes?.data)
        ? listRes.data
        : Array.isArray(listRes)
          ? listRes
          : null;
      if (rawList) {
        const normalizedList = rawList.map((n) => {
          if (locallyReadIdsRef.current.has(n.id)) {
            return { ...n, is_read: true, unread: false };
          }
          const isUnread = Boolean(n.unread || (!n.is_read && n.is_read !== undefined));
          return { ...n, is_read: !isUnread, unread: isUnread };
        });
        setNotifications(normalizedList);
        setUnreadCount(normalizedList.filter((n) => n.unread).length);
      } else if (pendingReadMutationsRef.current === 0) {
        const count = Math.max(0, Number(countRes?.count ?? countRes?.data?.count ?? 0) || 0);
        setUnreadCount(count);
      }
    } catch {
      // offline or unauthenticated fallback
    }
  }, []);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [ordersRes] = await Promise.all([
        customerApi.orders(),
        syncNotifications(),
      ]);
      setOrders(ordersRes.data || []);
    } catch (err) {
      setLoadError(err.message || "Failed to load orders");
      setOrders([]);
    } finally {
      setLoading(false);
    }
  }, [syncNotifications]);

  const notificationsVisibleRef = useRef(notificationsVisible);
  notificationsVisibleRef.current = notificationsVisible;

  useFocusEffect(
    useCallback(() => {
      loadOrders();

      const interval = setInterval(async () => {
        syncNotifications();
        try {
          const ordersRes = await customerApi.orders();
          if (ordersRes?.data) {
            setOrders(ordersRes.data);
          }
        } catch {
          // offline / ignore
        }
      }, 3000);

      return () => {
        clearInterval(interval);
      };
    }, [loadOrders, syncNotifications]),
  );

  const openNotifications = async () => {
    setNotificationsVisible(true);
    setNotificationsLoading(true);
    try {
      await syncNotifications();
    } catch (err) {
      console.warn("Failed to load notifications:", err);
    } finally {
      setNotificationsLoading(false);
    }
  };

  const handleNotificationPress = async (item) => {
    const isItemUnread = Boolean(item.unread || !item.is_read);
    if (isItemUnread) {
      locallyReadIdsRef.current.add(item.id);
      setNotifications((prev) => {
        const next = prev.map((n) =>
          n.id === item.id ? { ...n, is_read: true, unread: false } : n
        );
        setUnreadCount(next.filter((n) => Boolean(n.unread && !n.is_read)).length);
        return next;
      });
      pendingReadMutationsRef.current += 1;
      try {
        await customerApi.markNotificationRead(item.id);
      } catch (err) {
        console.warn("Failed to mark notification as read:", err);
      } finally {
        pendingReadMutationsRef.current = Math.max(0, pendingReadMutationsRef.current - 1);
      }
    }

    let orderData = item.data || {};
    if (typeof orderData === "string") {
      try {
        orderData = JSON.parse(orderData);
      } catch {
        orderData = {};
      }
    }

    const orderDbId = orderData.order_id ? String(orderData.order_id) : "";
    const orderCode = orderData.order_code ? String(orderData.order_code) : "";
    const isOutForDeliveryOrTrackable =
      TRACKABLE_STATUSES.includes(orderData.status) ||
      item.message?.toLowerCase().includes("out for delivery") ||
      item.message?.toLowerCase().includes("track");

    if (orderDbId || orderCode || isOutForDeliveryOrTrackable) {
      let liveOrder = orders.find(
        (o) =>
          (orderDbId && String(o.db_id || o.id) === orderDbId) ||
          (orderCode && (String(o.id) === orderCode || String(o.order_code) === orderCode))
      );

      // Verify fresh status from backend to handle orders finished since last poll
      if (orderDbId && (!liveOrder || ["Out for Delivery", "Picked Up", "Assigned"].includes(liveOrder.status))) {
        try {
          const res = await customerApi.order(orderDbId);
          const fresh = res?.data || res;
          if (fresh && typeof fresh === "object" && (fresh.id || fresh.db_id)) {
            liveOrder = fresh;
          }
        } catch (err) {
          console.warn("Could not fetch fresh order status on notification tap:", err);
        }
      }

      const currentStatus = liveOrder?.status || liveOrder?.raw_status || orderData.status;

      // 1. If the order has finished delivery (Delivered or Completed), open digital receipt
      if (["Delivered", "Completed"].includes(currentStatus)) {
        setNotificationsVisible(false);
        router.push({
          pathname: "/(customer)/receipt",
          params: {
            orderId: String(liveOrder?.id || orderCode || orderDbId || ""),
            dbId: String(liveOrder?.db_id || orderDbId || ""),
            order: liveOrder ? JSON.stringify(liveOrder) : undefined,
          },
        });
        return;
      }

      // 2. If the order was cancelled, open the order details modal with cancellation reason
      if (currentStatus === "Cancelled") {
        setNotificationsVisible(false);
        if (liveOrder) {
          openDetails(liveOrder);
        } else {
          router.push({
            pathname: "/(customer)/receipt",
            params: {
              orderId: String(orderCode || orderDbId || ""),
              dbId: String(orderDbId || ""),
            },
          });
        }
        return;
      }

      // 3. If the order is still Out for Delivery / Trackable, open Live Tracking as before
      if (
        TRACKABLE_STATUSES.includes(currentStatus) ||
        isOutForDeliveryOrTrackable
      ) {
        setNotificationsVisible(false);
        router.push({
          pathname: "/(customer)/order-tracking",
          params: {
            orderId: orderCode || String(orderDbId || ""),
            dbId: String(orderDbId || ""),
            order: liveOrder ? JSON.stringify(liveOrder) : undefined,
          },
        });
        return;
      }
    }
  };

  const handleMarkAllAsRead = async () => {
    notifications.forEach((n) => {
      if (n?.id != null) locallyReadIdsRef.current.add(n.id);
    });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true, unread: false })));
    setUnreadCount(0);
    pendingReadMutationsRef.current += 1;
    try {
      await customerApi.markAllNotificationsRead();
    } catch (err) {
      console.warn("Failed to mark all notifications as read:", err);
    } finally {
      pendingReadMutationsRef.current = Math.max(0, pendingReadMutationsRef.current - 1);
    }
  };

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const visibleOrders =
    activeTab === "All"
      ? orders
      : orders.filter((order) => order.date && new Date(order.date) >= thirtyDaysAgo);

  const [proofOrder, setProofOrder] = useState(null);

  const openDetails = (order) => {
    setSelectedOrder(order);
    setDetailsVisible(true);
  };

  const closeDetails = () => {
    setDetailsVisible(false);
    setSelectedOrder(null);
  };

  const openProof = (order) => {
    setDetailsVisible(false);
    setProofOrder(order);
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Orders</Text>
        <Pressable
          style={styles.bellButton}
          onPress={openNotifications}
          hitSlop={10}
          accessibilityLabel="Notifications"
          accessibilityRole="button"
        >
          <Ionicons name="notifications" size={22} color="#121212" />
          {unreadCount > 0 ? (
            <View
              style={styles.bellBadge}
              accessibilityLabel={`${unreadCount} unread notifications`}
            >
              <Text style={styles.bellBadgeText}>
                {unreadCount > 99 ? "99+" : String(unreadCount)}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <View style={styles.tabContainer}>
        {["All", "Past 30 Days"].map((tab) => {
          const active = tab === activeTab || (tab === "Past 30 Days" && activeTab === "Last 30 Days");
          return (
            <Pressable
              key={tab}
              style={[styles.tab, active && styles.tabActive]}
              onPress={() => setActiveTab(tab)}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab}</Text>
            </Pressable>
          );
        })}
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={PRIMARY} />
          <Text style={styles.helperText}>Loading orders...</Text>
        </View>
      ) : loadError ? (
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Could not load orders</Text>
          <Text style={styles.helperText}>{loadError}</Text>
          <Pressable style={styles.retryButton} onPress={loadOrders}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : visibleOrders.length === 0 ? (
        <EmptyState />
      ) : (
        <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {visibleOrders.map((order) => (
            <OrderCard
              key={order.db_id || order.id}
              order={order}
              onViewDetails={openDetails}
              onViewProof={openProof}
            />
          ))}
          <EndOfHistory />
        </ScrollView>
      )}

      <OrderDetailsModal
        visible={detailsVisible}
        order={selectedOrder}
        onClose={closeDetails}
        onViewProof={openProof}
      />

      <Modal
        visible={Boolean(proofOrder && mediaUrl(proofOrder.proof_of_delivery))}
        transparent
        animationType="fade"
        onRequestClose={() => setProofOrder(null)}
      >
        <View style={styles.lightboxOverlay}>
          <SafeAreaView style={styles.lightboxSafe}>
            <View style={styles.lightboxHeader}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.lightboxTitle}>
                  Proof of Delivery {proofOrder?.id ? `· ${proofOrder.id}` : ""}
                </Text>
                <Text style={styles.lightboxSub}>
                  Uploaded by {proofOrder?.driver || "your rider"}
                  {proofOrder?.delivered_at_label ? ` · ${proofOrder.delivered_at_label}` : ""}
                </Text>
              </View>
              <Pressable
                style={styles.lightboxCloseBtn}
                onPress={() => setProofOrder(null)}
                hitSlop={10}
              >
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
            <View style={styles.lightboxImageWrap}>
              {proofOrder && mediaUrl(proofOrder.proof_of_delivery) ? (
                <Image
                  source={{ uri: mediaUrl(proofOrder.proof_of_delivery) }}
                  style={styles.lightboxImage}
                  resizeMode="contain"
                />
              ) : null}
            </View>
          </SafeAreaView>
        </View>
      </Modal>

      <NotificationsModal
        visible={notificationsVisible}
        notifications={notifications}
        loading={notificationsLoading}
        onClose={() => setNotificationsVisible(false)}
        onNotificationPress={handleNotificationPress}
        onMarkAllAsRead={handleMarkAllAsRead}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: "#FFFFFF", flex: 1 },
  header: {
    alignItems: "center",
    borderBottomColor: "#F0F0F0",
    borderBottomWidth: 1,
    flexDirection: "row",
    height: 58,
    justifyContent: "space-between",
    paddingHorizontal: 20,
  },
  headerTitle: { color: "#121212", fontFamily: FONT, fontSize: 24, fontWeight: "800" },
  bellButton: {
    alignItems: "center",
    height: 40,
    justifyContent: "center",
    position: "relative",
    width: 40,
  },
  bellBadge: {
    alignItems: "center",
    backgroundColor: "#EF4444",
    borderColor: "#FFFFFF",
    borderRadius: 9,
    borderWidth: 1.5,
    height: 18,
    justifyContent: "center",
    minWidth: 18,
    paddingHorizontal: 4,
    position: "absolute",
    right: 2,
    top: 2,
  },
  bellBadgeText: {
    color: "#FFFFFF",
    fontFamily: FONT,
    fontSize: 10,
    fontWeight: "700",
    lineHeight: 12,
    textAlign: "center",
  },
  tabContainer: {
    backgroundColor: "#F9FAFB",
    borderRadius: 12,
    flexDirection: "row",
    marginHorizontal: 16,
    marginVertical: 14,
    padding: 4,
  },
  tab: {
    alignItems: "center",
    borderRadius: 10,
    flex: 1,
    justifyContent: "center",
    paddingVertical: 10,
  },
  tabActive: { backgroundColor: "#000000" },
  tabText: { color: "#6B7280", fontFamily: FONT, fontSize: 14, fontWeight: "600" },
  tabTextActive: { color: "#FFFFFF", fontWeight: "700" },
  list: { paddingBottom: 24, paddingHorizontal: 16 },
  orderCard: {
    backgroundColor: "#FFFFFF",
    borderColor: "#E5E7EB",
    borderRadius: 16,
    borderWidth: 1,
    elevation: 1,
    marginBottom: 14,
    padding: 16,
    shadowColor: "#000000",
    shadowOffset: { height: 1, width: 0 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
  },
  cardHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  orderIdLabel: { color: "#9CA3AF", fontSize: 11, fontWeight: "700", letterSpacing: 0.5 },
  orderId: { color: "#121212", fontSize: 15, fontWeight: "800", marginTop: 2 },
  statusIndicator: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
  },
  statusText: { color: "#121212", fontFamily: FONT, fontSize: 13, fontWeight: "700" },
  itemSummaryWrap: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 10,
    marginBottom: 12,
    marginTop: 10,
  },
  itemIconBox: {
    alignItems: "center",
    backgroundColor: "#F9FAFB",
    borderRadius: 10,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  itemInfoCol: {
    flex: 1,
  },
  itemsText: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 5,
  },
  dateRow: { alignItems: "center", flexDirection: "row", gap: 6 },
  dateText: { color: "#9CA3AF", fontFamily: FONT, fontSize: 12, fontWeight: "500" },
  totalRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  totalLabel: { color: "#9CA3AF", fontFamily: FONT, fontSize: 11, fontWeight: "700", letterSpacing: 0.5 },
  totalAmount: { color: "#F97000", fontFamily: FONT, fontSize: 18, fontWeight: "800" },
  actionRow: { flexDirection: "row", gap: 12 },
  detailsButton: {
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderColor: "#E5E7EB",
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    justifyContent: "center",
    paddingVertical: 12,
  },
  detailsButtonHalf: {
    flex: 1,
  },
  detailsButtonText: { color: "#121212", fontFamily: FONT, fontSize: 14, fontWeight: "700" },
  trackButton: {
    alignItems: "center",
    backgroundColor: "#000000",
    borderRadius: 10,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    paddingVertical: 12,
  },
  trackButtonText: { color: "#FFFFFF", fontFamily: FONT, fontSize: 14, fontWeight: "700" },
  endState: {
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 40,
    paddingTop: 32,
  },
  endStateImage: {
    height: 72,
    resizeMode: "contain",
    tintColor: "#B8BDC3",
    width: 72,
  },
  endStateText: {
    color: "#B8BDC3",
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "700",
    marginTop: 10,
  },
  emptyState: { alignItems: "center", flex: 1, justifyContent: "center", paddingHorizontal: 24 },
  emptyTitle: { color: "#121212", fontSize: 18, fontWeight: "800", marginTop: 12 },
  emptySubtitle: { color: "#9CA3AF", fontSize: 13, marginTop: 6, textAlign: "center" },
  orderNowButton: {
    backgroundColor: PRIMARY,
    borderRadius: 12,
    marginTop: 18,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  orderNowText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  centered: { alignItems: "center", paddingTop: 48 },
  helperText: { color: "#9CA3AF", fontSize: 13, marginTop: 8, textAlign: "center" },
  errorTitle: { color: "#121212", fontSize: 16, fontWeight: "700" },
  retryButton: {
    backgroundColor: PRIMARY,
    borderRadius: 10,
    marginTop: 14,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  retryText: { color: "#FFFFFF", fontWeight: "700" },
  detailsModalOverlay: {
    backgroundColor: "rgba(0,0,0,0.45)",
    flex: 1,
    justifyContent: "flex-end",
  },
  detailsSheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "88%",
    padding: 20,
  },
  detailsHeader: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
  },
  detailsOrderId: { color: "#121212", fontSize: 18, fontWeight: "800", marginTop: 2 },
  detailsDateRow: { alignItems: "center", flexDirection: "row", gap: 6, marginTop: 10 },
  sectionTitle: {
    color: "#121212",
    fontSize: 15,
    fontWeight: "800",
    marginBottom: 8,
    marginTop: 18,
  },
  sectionCard: {
    backgroundColor: "#FAFAFA",
    borderRadius: 12,
    padding: 12,
  },
  detailItemRow: { alignItems: "center", flexDirection: "row", gap: 10, marginBottom: 10 },
  detailFoodImage: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: "#F3F4F6",
  },
  foodPlaceholder: {
    alignItems: "center",
    backgroundColor: "#F3F4F6",
    borderRadius: 10,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  detailItemInfo: { flex: 1 },
  detailItemName: { color: "#121212", fontSize: 14, fontWeight: "700" },
  detailItemSize: { color: "#9CA3AF", fontSize: 12, marginTop: 2 },
  detailItemPrice: { color: PRIMARY, fontSize: 13, fontWeight: "700", marginTop: 2 },
  detailQuantity: { color: "#6B7280", fontSize: 13, fontWeight: "700" },
  summaryRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  summaryLabel: { color: "#6B7280", fontSize: 13 },
  summaryValue: { color: "#121212", fontSize: 13, fontWeight: "600" },
  summaryTotalLabel: { color: "#121212", fontWeight: "800" },
  summaryTotalValue: { color: PRIMARY, fontSize: 15, fontWeight: "800" },
  discountValue: { color: "#22C55E" },
  summaryDivider: { backgroundColor: "#E5E7EB", height: 1, marginBottom: 8, marginTop: 4 },
  addressCard: {
    alignItems: "flex-start",
    backgroundColor: "#FAFAFA",
    borderRadius: 12,
    flexDirection: "row",
    gap: 10,
    padding: 12,
  },
  addressContent: { flex: 1 },
  customerName: { color: "#121212", fontSize: 14, fontWeight: "700", marginBottom: 4 },
  addressText: { color: "#6B7280", fontSize: 13, lineHeight: 18 },
  paymentCard: {
    alignItems: "center",
    backgroundColor: "#FAFAFA",
    borderRadius: 12,
    flexDirection: "row",
    gap: 10,
    padding: 12,
  },
  paymentText: { color: "#374151", fontSize: 13, fontWeight: "600" },
  proofCard: {
    backgroundColor: "#FAFAFA",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    overflow: "hidden",
  },
  proofImageWrap: {
    position: "relative",
  },
  proofImage: {
    backgroundColor: "#F3F4F6",
    height: 220,
    width: "100%",
  },
  proofZoomPill: {
    position: "absolute",
    right: 10,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(15, 23, 42, 0.78)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  proofZoomPillText: {
    color: "#FFFFFF",
    fontFamily: FONT,
    fontSize: 11,
    fontWeight: "600",
  },
  proofQuickButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#FFF7ED",
    borderWidth: 1,
    borderColor: "#FED7AA",
  },
  proofQuickButtonText: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 13.5,
    fontWeight: "700",
  },
  lightboxOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.94)",
  },
  lightboxSafe: {
    flex: 1,
  },
  lightboxHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  lightboxTitle: {
    color: "#FFFFFF",
    fontFamily: FONT,
    fontSize: 16,
    fontWeight: "700",
  },
  lightboxSub: {
    color: "#D1D5DB",
    fontFamily: FONT,
    fontSize: 12,
    marginTop: 2,
  },
  lightboxCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  lightboxImageWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
  },
  lightboxImage: {
    width: "100%",
    height: "100%",
  },
  proofCaption: {
    color: "#6B7280",
    fontSize: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  proofEmpty: {
    alignItems: "center",
    backgroundColor: "#FAFAFA",
    borderRadius: 12,
    flexDirection: "row",
    gap: 10,
    padding: 14,
  },
  proofEmptyText: { color: "#6B7280", flex: 1, fontSize: 13, lineHeight: 18 },
  viewReceiptButton: {
    alignItems: "center",
    backgroundColor: "#FFF4EB",
    borderColor: PRIMARY,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    marginTop: 16,
    paddingVertical: 13,
  },
  viewReceiptButtonText: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "700",
  },
  closeButton: {
    alignItems: "center",
    backgroundColor: PRIMARY,
    borderRadius: 12,
    marginTop: 10,
    paddingVertical: 14,
  },
  closeButtonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },

  // Notifications Modal Styles
  modalOverlay: {
    backgroundColor: "rgba(0,0,0,0.45)",
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 56,
  },
  notificationsPanel: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    elevation: 10,
    maxHeight: "82%",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  notificationsHeader: {
    alignItems: "center",
    borderBottomColor: "#F3F4F6",
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  notificationsTitle: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 19,
    fontWeight: "700",
  },
  modalCloseButton: {
    alignItems: "center",
    height: 32,
    justifyContent: "center",
    width: 32,
  },
  notificationLoading: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 36,
  },
  notificationLoadingText: {
    color: "#9CA3AF",
    fontSize: 13,
    marginTop: 8,
  },
  notificationsList: {
    maxHeight: 380,
  },
  notificationsListContent: {
    paddingHorizontal: 18,
    paddingVertical: 4,
  },
  notificationItem: {
    borderBottomColor: "#F3F4F6",
    borderBottomWidth: 1,
    flexDirection: "row",
    paddingVertical: 14,
  },
  notificationItemUnread: {
    backgroundColor: "#FFFDF9",
  },
  notificationBulletWrap: {
    alignItems: "center",
    marginRight: 12,
    marginTop: 5,
    width: 14,
  },
  notificationDotUnread: {
    backgroundColor: PRIMARY,
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  notificationDotRead: {
    borderColor: "#9CA3AF",
    borderRadius: 5,
    borderWidth: 1.5,
    height: 10,
    width: 10,
  },
  notificationContent: {
    flex: 1,
  },
  notificationText: {
    color: "#374151",
    fontSize: 13,
    fontWeight: "500",
    lineHeight: 18,
  },
  notificationTextUnread: {
    color: "#121212",
    fontWeight: "700",
  },
  notificationTime: {
    color: "#9CA3AF",
    fontSize: 11,
    marginTop: 4,
  },
  notificationEmpty: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 42,
  },
  notificationEmptyText: {
    color: "#9CA3AF",
    fontFamily: FONT,
    fontSize: 14,
    marginTop: 10,
  },
  markAllButton: {
    alignItems: "center",
    borderTopColor: "#F3F4F6",
    borderTopWidth: 1,
    paddingVertical: 13,
  },
  markAllButtonText: {
    color: PRIMARY,
    fontSize: 13,
    fontWeight: "700",
  },
});
