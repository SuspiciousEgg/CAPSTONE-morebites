import { useCallback, useEffect, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { mediaUrl, onSessionTerminated } from "../../src/api/client";
import { formatPeso, useDriverOrder } from "../../src/hooks/useDriverOrder";

const FONT = "Plus Jakarta Sans";

function formatManilaTimestamp(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  try {
    return date.toLocaleString("en-PH", {
      timeZone: "Asia/Manila",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return String(value);
  }
}

export default function NoShowDetailsScreen() {
  const params = useLocalSearchParams();
  const orderId = Array.isArray(params.id) ? params.id[0] : params.id || "";
  const dbId = Array.isArray(params.dbId) ? params.dbId[0] : params.dbId;
  const { order, loading, error, reload } = useDriverOrder(dbId);
  const [photoModalVisible, setPhotoModalVisible] = useState(false);

  useEffect(() => {
    reload();
  }, [reload]);

  // Keep polling while No-Show Pending so confirmation or resume reflects live
  useEffect(() => {
    if (!dbId) return undefined;
    if (order?.status && order.status !== "No-Show Pending") return undefined;

    let active = true;
    const timer = setInterval(() => {
      if (active) reload();
    }, 3000);
    const unsub = onSessionTerminated(() => {
      active = false;
      clearInterval(timer);
    });

    return () => {
      active = false;
      clearInterval(timer);
      unsub();
    };
  }, [dbId, order?.status, reload]);

  const status = order?.status || "No-Show";
  const isConfirmed = status === "No-Show";
  const isPending = status === "No-Show Pending";
  const isResumed = status === "Out for Delivery";
  const proofUri = order?.no_show_proof ? mediaUrl(order.no_show_proof) : null;

  const displayOrderCode = String(order?.order_code || order?.id || orderId || "").startsWith("#")
    ? order?.order_code || order?.id || orderId
    : `#${order?.order_code || order?.id || orderId}`;

  const goBackToDashboard = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace("/(driver)/(tabs)/home");
  }, []);

  const openLiveDelivery = () => {
    router.replace({
      pathname: "/(driver)/out-for-delivery",
      params: {
        id: String(order?.id || orderId),
        dbId: String(dbId),
      },
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerButton}
          activeOpacity={0.7}
          onPress={goBackToDashboard}
        >
          <Ionicons name="chevron-back" size={26} color="#121212" />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Order {displayOrderCode}</Text>
          <Text
            style={[
              styles.headerSubtitle,
              isConfirmed && { color: "#DC2626" },
              isPending && { color: "#D97706" },
              isResumed && { color: "#16A34A" },
            ]}
          >
            {isConfirmed
              ? "Customer No-Show"
              : isPending
                ? "No-Show Pending Review"
                : status}
          </Text>
        </View>
        <View style={styles.headerButton} />
      </View>

      {loading && !order ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#DC2626" />
          <Text style={styles.centerStateText}>Loading no-show details...</Text>
        </View>
      ) : error && !order ? (
        <View style={styles.centerState}>
          <Ionicons name="alert-circle-outline" size={40} color="#DC2626" />
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={reload}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Status Banner */}
          <View
            style={[
              styles.statusBanner,
              isConfirmed && styles.statusBannerConfirmed,
              isPending && styles.statusBannerPending,
              isResumed && styles.statusBannerResumed,
            ]}
          >
            <View
              style={[
                styles.statusIconWrap,
                isConfirmed && styles.statusIconConfirmed,
                isPending && styles.statusIconPending,
                isResumed && styles.statusIconResumed,
              ]}
            >
              <Ionicons
                name={
                  isConfirmed
                    ? "close-circle"
                    : isPending
                      ? "time"
                      : "checkmark-circle"
                }
                size={24}
                color={
                  isConfirmed ? "#DC2626" : isPending ? "#D97706" : "#16A34A"
                }
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.statusBannerTitle,
                  isConfirmed && { color: "#991B1B" },
                  isPending && { color: "#92400E" },
                  isResumed && { color: "#166534" },
                ]}
              >
                {isConfirmed
                  ? "Customer No-Show Confirmed"
                  : isPending
                    ? "Awaiting Staff Verification"
                    : "Delivery Resumed by Staff"}
              </Text>
              <Text
                style={[
                  styles.statusBannerSubtitle,
                  isConfirmed && { color: "#7F1D1D" },
                  isPending && { color: "#92400E" },
                  isResumed && { color: "#166534" },
                ]}
              >
                {isConfirmed
                  ? "Store staff verified this delivery as a customer no-show. Do not collect payment — return the unclaimed items to the store."
                  : isPending
                    ? "Your no-show report has been sent to store staff. Please stand by while staff attempts to contact the customer."
                    : "Store staff reached the customer. You can resume and complete delivery."}
              </Text>
            </View>
          </View>

          {/* No-Show Report Details */}
          <Text style={styles.sectionLabel}>NO-SHOW REPORT</Text>
          <View style={styles.card}>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Status</Text>
              <View
                style={[
                  styles.statusChip,
                  isConfirmed && styles.statusChipConfirmed,
                  isPending && styles.statusChipPending,
                  isResumed && styles.statusChipResumed,
                ]}
              >
                <View
                  style={[
                    styles.statusChipDot,
                    isConfirmed && { backgroundColor: "#DC2626" },
                    isPending && { backgroundColor: "#D97706" },
                    isResumed && { backgroundColor: "#16A34A" },
                  ]}
                />
                <Text
                  style={[
                    styles.statusChipText,
                    isConfirmed && { color: "#991B1B" },
                    isPending && { color: "#92400E" },
                    isResumed && { color: "#166534" },
                  ]}
                >
                  {status}
                </Text>
              </View>
            </View>

            <View style={styles.rowDivider} />
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Reported At</Text>
              <Text style={styles.detailValue}>
                {order?.no_show_reported_at_label ||
                  formatManilaTimestamp(order?.no_show_reported_at)}
              </Text>
            </View>

            {order?.no_show_confirmed_at ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Confirmed At</Text>
                  <Text style={styles.detailValue}>
                    {order?.no_show_confirmed_at_label ||
                      formatManilaTimestamp(order?.no_show_confirmed_at)}
                  </Text>
                </View>
              </>
            ) : null}

            <View style={styles.rowDivider} />
            <View style={styles.notesBlock}>
              <Text style={styles.detailLabel}>Notes / Reason</Text>
              <Text style={styles.notesText}>
                {order?.no_show_notes || "Customer unreachable at delivery address."}
              </Text>
            </View>

            {proofUri ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.proofBlock}>
                  <Text style={styles.detailLabel}>Location / Gate Proof Photo</Text>
                  <TouchableOpacity
                    style={styles.proofImageWrap}
                    activeOpacity={0.85}
                    onPress={() => setPhotoModalVisible(true)}
                  >
                    <Image source={{ uri: proofUri }} style={styles.proofImage} />
                    <View style={styles.proofZoomTag}>
                      <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
                      <Text style={styles.proofZoomText}>Tap to enlarge</Text>
                    </View>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>

          {/* Customer Details */}
          <Text style={styles.sectionLabel}>CUSTOMER &amp; DROP-OFF</Text>
          <View style={styles.card}>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Customer</Text>
              <Text style={styles.detailValue}>{order?.customer || "—"}</Text>
            </View>
            <View style={styles.rowDivider} />
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Contact</Text>
              <Text style={styles.detailValue}>{order?.contact || "N/A"}</Text>
            </View>
            <View style={styles.rowDivider} />
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Address</Text>
              <Text style={styles.detailValue}>{order?.address || order?.location || "—"}</Text>
            </View>
          </View>

          {/* Unclaimed Items */}
          <Text style={styles.sectionLabel}>UNCLAIMED ORDER ITEMS</Text>
          <View style={styles.card}>
            {(order?.items || []).map((item, index) => {
              const removedList = Array.isArray(item.removed_ingredients)
                ? item.removed_ingredients
                    .map((r) => `No ${typeof r === "object" ? r?.name || "Ingredient" : String(r)}`)
                    .join(", ")
                : "";
              return (
                <View key={`${item.name}-${index}`}>
                  {index > 0 ? <View style={styles.rowDivider} /> : null}
                  <View style={styles.itemRow}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={styles.itemName}>{item.label || `${item.name} x${item.qty}`}</Text>
                      {removedList ? (
                        <Text style={styles.itemRemoved}>{removedList}</Text>
                      ) : null}
                      {item.special_instructions ? (
                        <Text style={styles.itemNote}>Note: {item.special_instructions}</Text>
                      ) : null}
                    </View>
                    <Text style={styles.itemPrice}>{formatPeso(item.line_total)}</Text>
                  </View>
                </View>
              );
            })}
            <View style={styles.totalDivider} />
            <View style={styles.itemRow}>
              <View>
                <Text style={styles.totalLabel}>Order Value</Text>
                <Text style={styles.uncollectedSub}>
                  {order?.payment_method || "COD"} · {order?.payment_status === "Paid" ? "Paid" : "Uncollected"}
                </Text>
              </View>
              <Text style={styles.totalPrice}>{formatPeso(order?.amount || 0)}</Text>
            </View>
          </View>
        </ScrollView>
      )}

      {/* Footer CTA */}
      <View style={styles.footer}>
        {isResumed ? (
          <TouchableOpacity
            style={[styles.primaryButton, { backgroundColor: "#16A34A" }]}
            activeOpacity={0.85}
            onPress={openLiveDelivery}
          >
            <Text style={styles.primaryButtonText}>Continue Delivery →</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.primaryButton}
            activeOpacity={0.85}
            onPress={goBackToDashboard}
          >
            <Text style={styles.primaryButtonText}>Back to Dashboard</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Enlarged Proof Photo Modal */}
      {proofUri ? (
        <Modal
          visible={photoModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setPhotoModalVisible(false)}
        >
          <Pressable
            style={styles.lightboxBackdrop}
            onPress={() => setPhotoModalVisible(false)}
          >
            <Image source={{ uri: proofUri }} style={styles.lightboxImage} resizeMode="contain" />
            <TouchableOpacity
              style={styles.lightboxClose}
              onPress={() => setPhotoModalVisible(false)}
            >
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          </Pressable>
        </Modal>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 64,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  headerButton: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  headerCenter: {
    alignItems: "center",
  },
  headerTitle: {
    fontFamily: FONT,
    fontSize: 19,
    fontWeight: "700",
    color: "#121212",
  },
  headerSubtitle: {
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "700",
    color: "#6B7280",
    marginTop: 2,
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 10,
  },
  centerStateText: {
    fontFamily: FONT,
    fontSize: 13,
    color: "#6B7280",
  },
  errorText: {
    fontFamily: FONT,
    fontSize: 14,
    color: "#DC2626",
    textAlign: "center",
  },
  retryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: "#F97000",
  },
  retryBtnText: {
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 28,
  },
  statusBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 18,
  },
  statusBannerConfirmed: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  statusBannerPending: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  statusBannerResumed: {
    backgroundColor: "#F0FDF4",
    borderColor: "#BBF7D0",
  },
  statusIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  statusIconConfirmed: {
    backgroundColor: "#FEE2E2",
  },
  statusIconPending: {
    backgroundColor: "#FEF3C7",
  },
  statusIconResumed: {
    backgroundColor: "#DCFCE7",
  },
  statusBannerTitle: {
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "700",
  },
  statusBannerSubtitle: {
    fontFamily: FONT,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 4,
  },
  sectionLabel: {
    fontFamily: FONT,
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 0.7,
    color: "#6B7280",
    marginBottom: 8,
    marginTop: 4,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    paddingVertical: 4,
  },
  detailLabel: {
    fontFamily: FONT,
    fontSize: 13,
    color: "#6B7280",
    fontWeight: "500",
  },
  detailValue: {
    fontFamily: FONT,
    fontSize: 13.5,
    color: "#111827",
    fontWeight: "600",
    flex: 1,
    textAlign: "right",
  },
  rowDivider: {
    height: 1,
    backgroundColor: "#F3F4F6",
    marginVertical: 8,
  },
  statusChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusChipConfirmed: {
    backgroundColor: "#FEE2E2",
  },
  statusChipPending: {
    backgroundColor: "#FEF3C7",
  },
  statusChipResumed: {
    backgroundColor: "#DCFCE7",
  },
  statusChipDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusChipText: {
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "700",
  },
  notesBlock: {
    gap: 5,
    paddingVertical: 2,
  },
  notesText: {
    fontFamily: FONT,
    fontSize: 13.5,
    lineHeight: 20,
    color: "#1F2937",
    fontWeight: "500",
  },
  proofBlock: {
    gap: 8,
    paddingTop: 2,
  },
  proofImageWrap: {
    position: "relative",
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#F3F4F6",
  },
  proofImage: {
    width: "100%",
    height: 180,
    resizeMode: "cover",
  },
  proofZoomTag: {
    position: "absolute",
    right: 8,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(0,0,0,0.65)",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  proofZoomText: {
    fontFamily: FONT,
    fontSize: 11,
    fontWeight: "600",
    color: "#FFFFFF",
  },
  itemRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingVertical: 4,
  },
  itemName: {
    fontFamily: FONT,
    fontSize: 13.5,
    fontWeight: "600",
    color: "#111827",
  },
  itemRemoved: {
    fontFamily: FONT,
    fontSize: 12,
    color: "#DC2626",
    marginTop: 2,
  },
  itemNote: {
    fontFamily: FONT,
    fontSize: 12,
    color: "#6B7280",
    fontStyle: "italic",
    marginTop: 2,
  },
  itemPrice: {
    fontFamily: FONT,
    fontSize: 13.5,
    fontWeight: "600",
    color: "#111827",
  },
  totalDivider: {
    height: 1,
    backgroundColor: "#E5E7EB",
    marginVertical: 10,
  },
  totalLabel: {
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: "700",
    color: "#111827",
  },
  uncollectedSub: {
    fontFamily: FONT,
    fontSize: 11.5,
    color: "#DC2626",
    fontWeight: "600",
    marginTop: 2,
  },
  totalPrice: {
    fontFamily: FONT,
    fontSize: 16,
    fontWeight: "700",
    color: "#DC2626",
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: "#F3F4F6",
    backgroundColor: "#FFFFFF",
  },
  primaryButton: {
    height: 48,
    borderRadius: 10,
    backgroundColor: "#121212",
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: {
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.92)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  lightboxImage: {
    width: "100%",
    height: "80%",
  },
  lightboxClose: {
    position: "absolute",
    top: 48,
    right: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
});
