import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import MapView, { Marker, Polyline } from "../../src/components/AppMap";
import { customerApi, mediaUrl } from "../../src/api/client";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatReceiptItemName } from "./receipt";

const FONT = "Plus Jakarta Sans";
const PRIMARY = "#F97000";

function parseOrder(value) {
  if (!value) return {};
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function regionFromPoints(points) {
  const valid = points.filter(
    (p) => p && Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude)),
  );
  if (!valid.length) return null;

  const lats = valid.map((p) => Number(p.latitude));
  const lngs = valid.map((p) => Number(p.longitude));
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(0.012, (maxLat - minLat) * 1.8 || 0.02),
    longitudeDelta: Math.max(0.012, (maxLng - minLng) * 1.8 || 0.02),
  };
}

function TimelineStep({ icon, title, description, timestamp, state, last }) {
  const iconStyle =
    state === "complete"
      ? styles.completeIcon
      : state === "active"
        ? styles.activeIcon
        : styles.pendingIcon;
  const iconColor = state === "pending" ? "#9CA3AF" : "#FFFFFF";

  return (
    <View style={styles.timelineStep}>
      <View style={styles.timelineIndicator}>
        <View style={[styles.timelineIcon, iconStyle]}>
          <Ionicons name={icon} size={16} color={iconColor} />
        </View>
        {!last ? (
          <View style={[styles.timelineLine, state === "complete" && styles.completeLine]} />
        ) : null}
      </View>
      <View style={styles.timelineCopy}>
        <Text style={styles.timelineTitle}>{title}</Text>
        <Text style={styles.timelineDescription}>{description}</Text>
        {timestamp ? <Text style={styles.timelineTime}>{timestamp}</Text> : null}
      </View>
    </View>
  );
}

export default function OrderTrackingScreen() {
  const params = useLocalSearchParams();
  const orderParam = parseOrder(params.order);
  const rawDbId =
    (Array.isArray(params.dbId) ? params.dbId[0] : params.dbId) ||
    orderParam.db_id ||
    orderParam.id ||
    orderParam.dbId;
  const dbId = rawDbId ? String(rawDbId) : "";
  const orderIdLabel =
    (Array.isArray(params.orderId) ? params.orderId[0] : params.orderId) ||
    orderParam.orderId ||
    orderParam.id ||
    "Order";

  const [tracking, setTracking] = useState(null);
  const [liveRider, setLiveRider] = useState(null);
  const [loading, setLoading] = useState(Boolean(dbId));
  const [error, setError] = useState("");
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [proofLightboxOpen, setProofLightboxOpen] = useState(false);

  const loadTracking = useCallback(async () => {
    if (!dbId) {
      setLoading(false);
      setError("Missing order id");
      return;
    }
    try {
      const res = await customerApi.tracking(dbId);
      const data = res.data || res;
      setTracking(data);
      const accepted =
        Boolean(data?.rider_accepted) ||
        ["Picked Up", "Out for Delivery", "Out For Delivery", "Delivered", "Completed"].includes(
          data?.raw_status || data?.status || "",
        );
      if (accepted && data?.rider?.latitude && data?.rider?.longitude) {
        setLiveRider((prev) => prev || data.rider);
      } else {
        setLiveRider(null);
      }
      setError("");
    } catch (err) {
      setError(err.message || "Could not load tracking");
    } finally {
      setLoading(false);
    }
  }, [dbId]);

  useEffect(() => {
    loadTracking();
  }, [dbId, loadTracking]);

  const currentStatus = tracking?.status || orderParam.status || "";
  const rawStatus = tracking?.raw_status || orderParam.raw_status || currentStatus;
  const isRiderAccepted =
    Boolean(tracking?.rider_accepted) ||
    ["Picked Up", "Out for Delivery", "Out For Delivery", "Delivered", "Completed"].includes(rawStatus) ||
    ["Picked Up", "Out for Delivery", "Out For Delivery", "Delivered", "Completed"].includes(currentStatus);
  const isPreparing =
    (rawStatus === "Preparing" || currentStatus === "Preparing" || Boolean(tracking?.is_preparing)) &&
    !isRiderAccepted &&
    !["Ready", "Assigned", "Delivered", "Completed", "Cancelled", "No-Show"].includes(rawStatus);

  // Live driver location polling (every 3000ms while order is active)
  useEffect(() => {
    if (!dbId) return undefined;
    const isCompleted = ["Delivered", "Completed", "Cancelled", "No-Show"].includes(currentStatus);
    if (isCompleted) return undefined;

    let cancelled = false;

    const pollLocation = async () => {
      try {
        const res = await customerApi.deliveryLocation(dbId);
        const loc = res.data || res;
        const locStatus = loc?.raw_status || loc?.status || "";
        const locAccepted =
          loc?.rider_accepted === true ||
          (loc?.rider_accepted !== false &&
            ["Picked Up", "Out for Delivery", "Out For Delivery", "Delivered", "Completed"].includes(locStatus));

        if (!cancelled && locAccepted && loc?.latitude && loc?.longitude) {
          const next = {
            latitude: Number(loc.latitude),
            longitude: Number(loc.longitude),
          };
          setLiveRider(next);
          if (loc.eta_mins != null) {
            setTracking((prev) => (prev ? { ...prev, eta_mins: loc.eta_mins } : prev));
          }
          if (loc.distance_km != null) {
            setTracking((prev) =>
              prev ? { ...prev, distance_km: loc.distance_km, distance_label: `${loc.distance_km} km` } : prev
            );
          }
        } else if (!cancelled && !locAccepted) {
          setLiveRider(null);
        }
        if (
          !cancelled &&
          ((loc?.status && loc.status !== currentStatus) ||
            (loc?.raw_status && loc.raw_status !== rawStatus))
        ) {
          setTracking((prev) =>
            prev
              ? {
                  ...prev,
                  status: loc?.status || prev.status,
                  raw_status: loc?.raw_status || prev.raw_status,
                }
              : prev
          );
          loadTracking();
        }
      } catch {
        // Retry next cycle
      }
    };

    const interval = setInterval(pollLocation, 3000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [dbId, currentStatus, rawStatus, loadTracking]);

  const items = Array.isArray(tracking?.items)
    ? tracking.items
    : Array.isArray(orderParam.items)
      ? orderParam.items
      : [];
  const destination = tracking?.destination || null;
  const rider = isRiderAccepted ? (liveRider || tracking?.rider || null) : null;
  const store = tracking?.store || null;
  const route = isRiderAccepted && Array.isArray(tracking?.route) ? tracking.route : [];
  const region = useMemo(
    () => regionFromPoints([...(route || []), destination, rider, store]),
    [route, destination, rider, store],
  );
  const hasMapPoints = Boolean(destination || store || rider || route.length >= 2);

  const openRating = () => {
    if (currentStatus === "Delivered" || currentStatus === "Completed") {
      router.push({
        pathname: "/(customer)/rate-order",
        params: {
          dbId: String(dbId || tracking?.db_id || ""),
          foodName: tracking?.items?.[0]?.name || orderParam.items?.[0]?.name || "Your order",
          foodPrice: String(
            tracking?.items?.[0]?.price ||
              orderParam.items?.[0]?.price ||
              tracking?.total ||
              orderParam.total ||
              0,
          ),
          foodImage:
            tracking?.food_image ||
            tracking?.items?.[0]?.image ||
            orderParam.food_image ||
            orderParam.items?.[0]?.image ||
            "",
          riderName: tracking?.driver || orderParam.driver || "Your delivery rider",
          riderPhoto:
            tracking?.driver_photo ||
            tracking?.rider_photo ||
            orderParam.driver_photo ||
            orderParam.rider_photo ||
            "",
        },
      });
    }
  };

  const openReceipt = () => {
    if (currentStatus === "Delivered" || currentStatus === "Completed") {
      const mergedOrder = {
        ...orderParam,
        ...(tracking || {}),
        id: tracking?.order_id || orderParam.id || orderIdLabel,
        orderId: tracking?.order_id || orderParam.orderId || orderIdLabel,
        db_id: dbId || tracking?.db_id || orderParam.db_id,
      };
      router.push({
        pathname: "/(customer)/receipt",
        params: {
          orderId: String(mergedOrder.orderId || ""),
          dbId: String(mergedOrder.db_id || ""),
          order: JSON.stringify(mergedOrder),
        },
      });
    }
  };

  const timeline = Array.isArray(tracking?.timeline) ? tracking.timeline : null;
  const normalizedCurrent = String(currentStatus || "").trim().toLowerCase();
  const normalizedRaw = String(rawStatus || "").trim().toLowerCase();
  const timelineDelivered = Boolean(
    timeline?.some(
      (step) =>
        (step?.key === "Delivered" || step?.title === "Delivered") &&
        step?.state === "complete"
    )
  );
  const isDelivered =
    normalizedCurrent === "delivered" ||
    normalizedCurrent === "completed" ||
    normalizedRaw === "delivered" ||
    normalizedRaw === "completed" ||
    timelineDelivered;
  const isOrderCancelled =
    normalizedCurrent === "cancelled" || normalizedRaw === "cancelled";
  const isNoShowPending =
    normalizedCurrent === "no-show pending" ||
    normalizedRaw === "no-show pending";
  const isNoShow =
    normalizedCurrent === "no-show" || normalizedRaw === "no-show";
  const noShowNotes = tracking?.no_show_notes || orderParam?.no_show_notes || "";

  const handleBackNavigation = useCallback(() => {
    if (isOrderCancelled || isNoShow || !router.canGoBack()) {
      if (router.canDismiss()) {
        router.dismissAll();
      }
      router.replace("/(customer)/(tabs)/orders");
      return;
    }
    router.back();
  }, [isOrderCancelled, isNoShow]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (isOrderCancelled || isNoShow || !router.canGoBack()) {
          handleBackNavigation();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [isOrderCancelled, isNoShow, handleBackNavigation])
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={styles.header}>
        <Pressable onPress={handleBackNavigation} hitSlop={8}>
          <Ionicons name="arrow-back" size={24} color="#121212" />
        </Pressable>
        <Text style={styles.headerTitle}>Order Tracking</Text>
        <View style={styles.orderBadge}>
          <Text style={styles.orderBadgeText}>{tracking?.order_id || orderIdLabel}</Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {loading && !tracking ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={PRIMARY} />
            <Text style={styles.loadingText}>Loading live tracking…</Text>
          </View>
        ) : hasMapPoints && region ? (
          <MapView
            style={styles.map}
            initialRegion={region}
            region={region}
            destination={destination}
            rider={rider}
            route={route}
          >
            {route.length >= 2 ? (
              <Polyline coordinates={route} strokeColor={PRIMARY} strokeWidth={4} />
            ) : destination && rider ? (
              <Polyline
                coordinates={[rider, destination]}
                strokeColor={PRIMARY}
                strokeWidth={4}
              />
            ) : null}
            {store || (route.length >= 2 ? route[0] : null) ? (
              <Marker
                coordinate={store || route[0]}
                anchor={{ x: 0.5, y: 0.5 }}
                title="MoreBites Store"
              >
                <View style={styles.originMarkerOuter}>
                  <View style={styles.originMarkerInner}>
                    <Ionicons name="storefront" size={14} color="#FFFFFF" />
                  </View>
                </View>
              </Marker>
            ) : null}
            {destination ? (
              <Marker
                coordinate={destination}
                anchor={{ x: 0.5, y: 0.5 }}
                title="Delivery Location"
              >
                <View style={styles.destMarkerOuter}>
                  <View style={styles.destMarkerInner}>
                    <Ionicons name="location" size={15} color="#FFFFFF" />
                  </View>
                </View>
              </Marker>
            ) : null}
            {rider ? (
              <Marker coordinate={rider} anchor={{ x: 0.5, y: 0.5 }} title="Rider">
                <View style={styles.riderMarkerOuter}>
                  <View style={styles.riderMarkerInner}>
                    <Ionicons name="bicycle" size={16} color="#FFFFFF" />
                  </View>
                </View>
              </Marker>
            ) : null}
          </MapView>
        ) : (
          <View style={styles.loadingBox}>
            <Ionicons name="map-outline" size={36} color="#9CA3AF" />
            <Text style={styles.loadingText}>
              {error || "Waiting for live route coordinates…"}
            </Text>
          </View>
        )}

        <View style={styles.content}>
          {isNoShowPending ? (
            <View style={[styles.noShowCard, styles.noShowCardPending]}>
              <Ionicons name="alert-circle" size={22} color="#D97706" />
              <View style={styles.noShowCardBody}>
                <Text style={styles.noShowTitlePending}>
                  We&apos;re having trouble reaching you for delivery
                </Text>
                <Text style={styles.noShowDescPending}>
                  {noShowNotes ||
                    "Our rider is at your drop-off location and could not reach you. Please answer our store's call right away so delivery can resume."}
                </Text>
              </View>
            </View>
          ) : isNoShow ? (
            <View style={[styles.noShowCard, styles.noShowCardConfirmed]}>
              <Ionicons name="close-circle" size={22} color="#DC2626" />
              <View style={styles.noShowCardBody}>
                <Text style={styles.noShowTitleConfirmed}>
                  Delivery Closed: Customer No-Show
                </Text>
                <Text style={styles.noShowDescConfirmed}>
                  {noShowNotes ||
                    "Our rider could not complete delivery because you could not be reached at the drop-off location."}
                </Text>
              </View>
            </View>
          ) : isDelivered || isOrderCancelled ? null : isPreparing ? (
            <View style={[styles.arrivalCard, styles.prepCard]}>
              <View style={styles.prepHeaderRow}>
                <View style={styles.prepBadge}>
                  <Ionicons name="flame" size={16} color="#FB923C" />
                  <Text style={styles.prepBadgeText}>Kitchen Preparation</Text>
                </View>
                <Text style={styles.prepEstimateTag}>Estimate</Text>
              </View>

              <Text style={styles.prepMainText}>
                Preparing, ready in {tracking?.prep_time_label || "about 15–20 mins"}
              </Text>
              <Text style={styles.prepSubText}>
                Your food is being prepared fresh in the kitchen.
              </Text>

              <View style={styles.distanceRow}>
                <Ionicons name="information-circle-outline" size={14} color="#9CA3AF" />
                <Text style={styles.distanceText}>
                  Live route tracking begins once your rider picks up the order
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.arrivalCard}>
              <View>
                <Text style={styles.arrivalLabel}>Estimated Arrival</Text>
                <Text style={styles.arrivalTime}>
                  {isRiderAccepted && tracking?.eta_mins != null ? `${tracking.eta_mins} min` : "—"}
                </Text>
              </View>
              <View style={styles.arrivalRight}>
                <Text style={styles.arrivalLabel}>By</Text>
                <Text style={styles.arrivalBy}>
                  {isRiderAccepted && tracking?.arrival_by ? tracking.arrival_by : "—"}
                </Text>
              </View>
              <View style={styles.distanceRow}>
                <Ionicons name="location" size={14} color="#9CA3AF" />
                <Text style={styles.distanceText}>
                  {isRiderAccepted && tracking?.distance_label && tracking.distance_label !== "—"
                    ? `${tracking.distance_label} away from your location`
                    : rawStatus === "Pending"
                      ? "Waiting for the store to confirm your order…"
                      : rawStatus === "Confirmed"
                        ? "Order confirmed · Waiting for kitchen to start preparing…"
                        : rawStatus === "Ready"
                          ? "Order is ready · Waiting for rider assignment…"
                          : rawStatus === "Assigned"
                            ? "Rider assigned · Waiting for rider to accept delivery…"
                            : "Waiting for route…"}
                </Text>
              </View>
            </View>
          )}

          <Text style={styles.sectionTitle}>Order Status</Text>
          <View style={styles.timelineCard}>
            {timeline
              ? timeline.map((step, index) => {
                  const node = (
                    <TimelineStep
                      key={step.key || step.title}
                      icon={step.icon || "checkmark"}
                      title={step.title}
                      description={step.description}
                      timestamp={step.timestamp}
                      state={step.state}
                      last={index === timeline.length - 1}
                    />
                  );
                  if (step.key === "Delivered" || step.title === "Delivered") {
                    return (
                      <TouchableOpacity key={step.key} onPress={openRating} activeOpacity={0.8}>
                        {node}
                      </TouchableOpacity>
                    );
                  }
                  return node;
                })
              : (
                <Text style={styles.emptyDetails}>
                  {loading ? "Loading status…" : "Status updates will appear here."}
                </Text>
              )}
          </View>

          <Pressable
            style={styles.detailsToggle}
            onPress={() => setDetailsExpanded((current) => !current)}
          >
            <View style={styles.detailsToggleTitle}>
              <Ionicons name="receipt-outline" size={19} color="#121212" />
              <Text style={styles.detailsToggleText}>Order Details</Text>
            </View>
            <Ionicons
              name={detailsExpanded ? "chevron-up" : "chevron-down"}
              size={20}
              color="#6B7280"
            />
          </Pressable>

          {detailsExpanded ? (
            <View style={styles.expandedDetails}>
              {items.length ? (
                items.map((item, index) => (
                  <View key={`${item.id || item.name}-${item.size || "reg"}-${index}`} style={styles.itemRow}>
                    <Text style={styles.itemName}>
                      {item.quantity}x {formatReceiptItemName(item)}
                    </Text>
                    <Text style={styles.itemPrice}>
                      ₱{Number(item.price || 0) * Number(item.quantity || 1)}
                    </Text>
                  </View>
                ))
              ) : (
                <Text style={styles.emptyDetails}>Order items are unavailable</Text>
              )}
              <View style={styles.detailsDivider} />
              <View style={styles.itemRow}>
                <Text style={styles.detailsTotalLabel}>Total Amount</Text>
                <Text style={styles.detailsTotal}>
                  ₱{Number(tracking?.total || orderParam.total || 0).toLocaleString()}
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        {(currentStatus === "Delivered" || currentStatus === "Completed") &&
        mediaUrl(tracking?.proof_of_delivery || orderParam?.proof_of_delivery) ? (
          <View style={styles.proofSection}>
            <Text style={styles.proofTitle}>Proof of Delivery</Text>
            <Pressable
              style={styles.proofImageWrap}
              onPress={() => setProofLightboxOpen(true)}
            >
              <Image
                source={{ uri: mediaUrl(tracking?.proof_of_delivery || orderParam?.proof_of_delivery) }}
                style={styles.proofImage}
                resizeMode="cover"
              />
              <View style={styles.proofZoomPill}>
                <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
                <Text style={styles.proofZoomPillText}>Tap to view full photo</Text>
              </View>
            </Pressable>
            <Text style={styles.proofCaption}>
              Photo sent by {tracking?.driver || "your rider"}
              {tracking?.delivered_at_label ? ` · ${tracking.delivered_at_label}` : ""}
            </Text>
          </View>
        ) : null}

        {currentStatus === "Delivered" || currentStatus === "Completed" ? (
          <View style={styles.deliveredActionsWrap}>
            <TouchableOpacity style={styles.receiptButton} onPress={openReceipt} activeOpacity={0.85}>
              <Ionicons name="receipt-outline" size={20} color={PRIMARY} />
              <Text style={styles.receiptButtonText}>View Receipt</Text>
            </TouchableOpacity>
            {tracking?.rated ? null : (
              <TouchableOpacity style={styles.rateButton} onPress={openRating} activeOpacity={0.85}>
                <Ionicons name="star-outline" size={22} color="#FFFFFF" />
                <Text style={styles.rateButtonText}>Rate Your Order</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}
      </ScrollView>

      <Modal
        visible={
          proofLightboxOpen &&
          Boolean(mediaUrl(tracking?.proof_of_delivery || orderParam?.proof_of_delivery))
        }
        transparent
        animationType="fade"
        onRequestClose={() => setProofLightboxOpen(false)}
      >
        <View style={styles.lightboxOverlay}>
          <SafeAreaView style={styles.lightboxSafe}>
            <View style={styles.lightboxHeader}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={styles.lightboxTitle}>
                  Proof of Delivery · {tracking?.order_id || orderIdLabel}
                </Text>
                <Text style={styles.lightboxSub}>
                  Uploaded by {tracking?.driver || "your rider"}
                  {tracking?.delivered_at_label ? ` · ${tracking.delivered_at_label}` : ""}
                </Text>
              </View>
              <Pressable
                style={styles.lightboxCloseBtn}
                onPress={() => setProofLightboxOpen(false)}
                hitSlop={10}
              >
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
            <View style={styles.lightboxImageWrap}>
              {mediaUrl(tracking?.proof_of_delivery || orderParam?.proof_of_delivery) ? (
                <Image
                  source={{
                    uri: mediaUrl(tracking?.proof_of_delivery || orderParam?.proof_of_delivery),
                  }}
                  style={styles.lightboxImage}
                  resizeMode="contain"
                />
              ) : null}
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  header: {
    height: 58,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    backgroundColor: "#FFFFFF",
  },
  headerTitle: {
    flex: 1,
    color: "#121212",
    fontFamily: FONT,
    fontSize: 18,
    fontWeight: "700",
    textAlign: "center",
    marginLeft: 12,
  },
  orderBadge: {
    borderWidth: 1,
    borderColor: PRIMARY,
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  orderBadgeText: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 10,
    fontWeight: "700",
  },
  map: {
    width: "100%",
    height: 250,
  },
  loadingBox: {
    height: 250,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 24,
  },
  loadingText: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 13,
    textAlign: "center",
  },
  originMarkerOuter: {
    alignItems: "center",
    backgroundColor: "rgba(249, 112, 0, 0.22)",
    borderRadius: 18,
    height: 36,
    justifyContent: "center",
    width: 36,
  },
  originMarkerInner: {
    alignItems: "center",
    backgroundColor: "#F97000",
    borderColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 2,
    height: 28,
    justifyContent: "center",
    width: 28,
  },
  riderMarkerOuter: {
    alignItems: "center",
    backgroundColor: "rgba(34, 197, 94, 0.22)",
    borderRadius: 20,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  riderMarkerInner: {
    alignItems: "center",
    backgroundColor: "#22C55E",
    borderColor: "#FFFFFF",
    borderRadius: 15,
    borderWidth: 2,
    height: 30,
    justifyContent: "center",
    width: 30,
  },
  destMarkerOuter: {
    alignItems: "center",
    backgroundColor: "rgba(239, 68, 68, 0.22)",
    borderRadius: 20,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
  destMarkerInner: {
    alignItems: "center",
    backgroundColor: "#EF4444",
    borderColor: "#FFFFFF",
    borderRadius: 15,
    borderWidth: 2,
    height: 30,
    justifyContent: "center",
    width: 30,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 28,
  },
  arrivalCard: {
    backgroundColor: "#121212",
    borderRadius: 12,
    padding: 14,
    marginTop: 14,
  },
  prepCard: {
    backgroundColor: "#1C1917",
    borderColor: "#EA580C",
    borderWidth: 1.5,
  },
  prepHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  prepBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  prepBadgeText: {
    color: "#FB923C",
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  prepEstimateTag: {
    color: "#FED7AA",
    backgroundColor: "rgba(234, 88, 12, 0.25)",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    fontFamily: FONT,
    fontSize: 11,
    fontWeight: "700",
  },
  prepMainText: {
    color: "#FFFFFF",
    fontFamily: FONT,
    fontSize: 18,
    fontWeight: "700",
    marginTop: 2,
  },
  prepSubText: {
    color: "#D6D3D1",
    fontFamily: FONT,
    fontSize: 12,
    marginTop: 4,
  },
  arrivalLabel: {
    color: "#9CA3AF",
    fontFamily: FONT,
    fontSize: 11,
  },
  arrivalTime: {
    color: "#FFFFFF",
    fontFamily: FONT,
    fontSize: 26,
    fontWeight: "700",
    marginTop: 2,
  },
  arrivalRight: {
    position: "absolute",
    top: 14,
    right: 14,
    alignItems: "flex-end",
  },
  arrivalBy: {
    color: "#FFFFFF",
    fontFamily: FONT,
    fontSize: 16,
    fontWeight: "700",
    marginTop: 4,
  },
  distanceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 12,
  },
  distanceText: {
    color: "#9CA3AF",
    fontFamily: FONT,
    fontSize: 10,
  },
  sectionTitle: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 16,
    fontWeight: "700",
    marginTop: 20,
    marginBottom: 10,
  },
  timelineCard: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 12,
    padding: 14,
  },
  timelineStep: {
    minHeight: 72,
    flexDirection: "row",
  },
  timelineIndicator: {
    width: 38,
    alignItems: "center",
  },
  timelineIcon: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  completeIcon: {
    backgroundColor: "#22C55E",
  },
  activeIcon: {
    backgroundColor: "#22C55E",
  },
  pendingIcon: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
  },
  timelineLine: {
    flex: 1,
    width: 2,
    backgroundColor: "#D1D5DB",
  },
  completeLine: {
    backgroundColor: "#22C55E",
  },
  timelineCopy: {
    flex: 1,
    paddingLeft: 10,
    paddingTop: 2,
  },
  timelineTitle: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: "700",
  },
  timelineDescription: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 11,
    marginTop: 3,
  },
  timelineTime: {
    color: "#9CA3AF",
    fontFamily: FONT,
    fontSize: 10,
    marginTop: 2,
  },
  detailsToggle: {
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    paddingHorizontal: 14,
    marginTop: 16,
  },
  detailsToggleTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  detailsToggleText: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: "600",
  },
  expandedDetails: {
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: "#E5E7EB",
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
    padding: 14,
  },
  itemRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 9,
  },
  itemName: {
    flex: 1,
    color: "#4B5563",
    fontFamily: FONT,
    fontSize: 12,
    marginRight: 10,
  },
  itemPrice: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "600",
  },
  emptyDetails: {
    color: "#9CA3AF",
    fontFamily: FONT,
    fontSize: 12,
    textAlign: "center",
  },
  detailsDivider: {
    height: 1,
    backgroundColor: "#F0F0F0",
    marginVertical: 6,
  },
  detailsTotalLabel: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: "700",
  },
  detailsTotal: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "700",
  },
  proofSection: {
    marginHorizontal: 16,
    marginBottom: 16,
    backgroundColor: "#FFFFFF",
    borderColor: "#F3F4F6",
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  proofTitle: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "800",
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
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
    fontFamily: FONT,
    fontSize: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  deliveredActionsWrap: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
    marginTop: 8,
  },
  receiptButton: {
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#FFF4EB",
    borderWidth: 1,
    borderColor: PRIMARY,
    borderRadius: 9,
  },
  receiptButtonText: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 17,
    fontWeight: "700",
  },
  rateButton: {
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: PRIMARY,
    borderRadius: 9,
  },
  rateButtonText: {
    color: "#FFFFFF",
    fontFamily: FONT,
    fontSize: 18,
    fontWeight: "700",
  },
  noShowCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
  },
  noShowCardPending: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  noShowCardConfirmed: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  noShowCardBody: {
    flex: 1,
  },
  noShowTitlePending: {
    color: "#92400E",
    fontFamily: FONT,
    fontSize: 14.5,
    fontWeight: "700",
  },
  noShowDescPending: {
    color: "#B45309",
    fontFamily: FONT,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 4,
  },
  noShowTitleConfirmed: {
    color: "#991B1B",
    fontFamily: FONT,
    fontSize: 14.5,
    fontWeight: "700",
  },
  noShowDescConfirmed: {
    color: "#B91C1C",
    fontFamily: FONT,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 4,
  },
});
