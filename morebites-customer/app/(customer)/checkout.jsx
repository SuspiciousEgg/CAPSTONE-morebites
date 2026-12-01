import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { addressStorage, authStorage, customerApi } from "../../src/api/client";
import { fetchDeliveryFees } from "../../src/api/fees";
import { useCart } from "../../src/context/CartContext";

const FONT = "Plus Jakarta Sans";
const PRIMARY = "#F97000";

function generateIdempotencyKey() {
  const rand = Math.random().toString(36).substring(2, 10) + Math.random().toString(36).substring(2, 10);
  return `chk_${Date.now()}_${rand}`;
}

// Shared labeled input with the same focus/error styling used across the app
function FormField({ label, error, focused, onFocus, onBlur, ...inputProps }) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.inputWrap, focused && styles.focusedInput, error && styles.errorInput]}>
        <TextInput
          style={styles.input}
          placeholderTextColor="#9CA3AF"
          onFocus={onFocus}
          onBlur={onBlur}
          {...inputProps}
        />
      </View>
      {error ? (
        <View style={styles.fieldErrorRow}>
          <Ionicons name="warning-outline" size={14} color="#D94343" />
          <Text style={styles.fieldErrorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

export default function CheckoutScreen() {
  const params = useLocalSearchParams();
  const { cartItems, cartTotal, clearCart } = useCart();
  const [deliveryFee, setDeliveryFee] = useState(40);
  const [serviceFee, setServiceFee] = useState(20);
  const [feeQuote, setFeeQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);

  const [loyalty, setLoyalty] = useState(null);
  const [pointsInput, setPointsInput] = useState("");

  const balance = Number(loyalty?.points || 0);
  const pesoValue = Number(loyalty?.peso_value_per_point || 0.1);
  const minPoints = Number(loyalty?.minimum_points_to_redeem || 100);
  const loyaltyEnabled = loyalty?.enabled !== false;
  const canRedeem = loyaltyEnabled && balance >= minPoints;
  const pointsNeeded = Math.max(0, minPoints - balance);

  const maxPointsNeeded = Math.max(0, Math.ceil(cartTotal / (pesoValue || 0.1)));
  const maxRedeemablePoints = canRedeem ? Math.min(balance, maxPointsNeeded) : 0;
  const parsedInputPoints = parseInt(String(pointsInput).replace(/\D/g, ""), 10);
  const rawRequestedPoints = Number.isFinite(parsedInputPoints) && parsedInputPoints > 0 ? parsedInputPoints : 0;
  const pointsUsed = canRedeem ? Math.min(rawRequestedPoints, maxRedeemablePoints) : 0;
  const usePoints = pointsUsed > 0;
  const pointsDiscount = usePoints ? Math.min(Number((pointsUsed * pesoValue).toFixed(2)), cartTotal) : 0;
  const total = Math.max(0, cartTotal - pointsDiscount) + deliveryFee + serviceFee;

  const handlePointsInputChange = (text) => {
    const digitsOnly = String(text || "").replace(/\D/g, "");
    if (!digitsOnly) {
      setPointsInput("");
      return;
    }
    const numeric = parseInt(digitsOnly, 10);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setPointsInput("");
      return;
    }
    const clamped = Math.min(numeric, maxRedeemablePoints);
    setPointsInput(clamped > 0 ? String(clamped) : "");
  };

  const adjustPointsBy = (delta) => {
    if (!canRedeem || maxRedeemablePoints <= 0) return;
    const next = Math.min(maxRedeemablePoints, Math.max(0, pointsUsed + delta));
    setPointsInput(next > 0 ? String(next) : "");
  };

  const applyMaxPoints = () => {
    if (!canRedeem || maxRedeemablePoints <= 0) return;
    setPointsInput(String(maxRedeemablePoints));
  };

  const clearPoints = () => {
    setPointsInput("");
  };

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [street, setStreet] = useState("");
  const [barangay, setBarangay] = useState("");
  const [city, setCity] = useState("");
  const [landmark, setLandmark] = useState("");
  const [coordinates, setCoordinates] = useState(null);
  const [savedAddressList, setSavedAddressList] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [errors, setErrors] = useState({});
  const [focusedField, setFocusedField] = useState("");
  const [showOrderSheet, setShowOrderSheet] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkingOrder, setCheckingOrder] = useState(false);
  const submittingRef = useRef(false);
  const idempotencyKeyRef = useRef(generateIdempotencyKey());

  useEffect(() => {
    idempotencyKeyRef.current = generateIdempotencyKey();
  }, [cartItems]);

  // Helper to update field value and immediately clear its validation error if present
  const updateField = (setter, fieldName, isAddress = false) => (value) => {
    setter(value);
    if (isAddress) {
      // If customer manually alters the address text, clear the pinned coordinates so geocoding calculates from the new address
      setCoordinates(null);
    }
    if (errors[fieldName]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[fieldName];
        return next;
      });
    }
  };

  const handlePhoneChange = (val) => {
    const clean = val.replace(/\D/g, "").slice(0, 11);
    setPhone(clean);
    if (errors.phone) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.phone;
        return next;
      });
    }
  };

  const loadLoyalty = useCallback(async () => {
    try {
      const res = await customerApi.loyalty();
      if (res) {
        setLoyalty(res);
      }
    } catch (err) {
      console.warn("[Checkout] Failed to load loyalty data:", err?.message || err);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadLoyalty();
    }, [loadLoyalty])
  );

  useEffect(() => {
    fetchDeliveryFees().then((fees) => {
      setDeliveryFee(fees.deliveryFee);
      setServiceFee(fees.serviceFee);
      setFeeQuote(fees);
    });
  }, []);

  useEffect(() => {
    const deliveryAddress = [street.trim(), barangay.trim(), city.trim(), landmark.trim()]
      .filter(Boolean)
      .join(", ");
    if (!street.trim() || !barangay.trim() || !city.trim()) {
      setFeeQuote(null);
      return undefined;
    }

    setQuoting(true);
    const timer = setTimeout(() => {
      fetchDeliveryFees(null, deliveryAddress, coordinates).then((fees) => {
        setDeliveryFee(fees.deliveryFee);
        setServiceFee(fees.serviceFee);
        setFeeQuote(fees);
        setQuoting(false);
      });
    }, 600);

    return () => {
      clearTimeout(timer);
      setQuoting(false);
    };
  }, [street, barangay, city, landmark, coordinates]);

  const [blocklistInfo, setBlocklistInfo] = useState({ blocked: false, reason: "" });

  const loadSavedDetails = useCallback(async () => {
    const user = await authStorage.getUser();
    if (user) {
      setFullName((curr) => curr || user.fullName || "");
      setPhone((curr) => curr || user.phone || "");
      if (user.is_blocklisted) {
        setBlocklistInfo({ blocked: true, reason: user.blocklist_reason || "" });
      }
    }

    try {
      const meRes = await customerApi.me();
      const freshUser = meRes?.user;
      if (freshUser) {
        await authStorage.updateUser(freshUser);
        setBlocklistInfo({
          blocked: Boolean(freshUser.is_blocklisted),
          reason: freshUser.blocklist_reason || "",
        });
      }
    } catch {
      // Ignore offline/network error; backend still enforces blocklist at checkout
    }

    let list = [];
    try {
      const res = await customerApi.addresses();
      if (Array.isArray(res?.data)) {
        list = res.data;
        await addressStorage.saveForCurrentUser(list);
      }
    } catch {
      list = await addressStorage.getForCurrentUser();
    }

    if (list.length > 0) {
      setSavedAddressList(list);
      setSelectedAddressId((currSelected) => {
        if (currSelected === null) {
          const defaultAddress = list.find((address) => address.isDefault || address.is_default) || list[0];
          if (defaultAddress) {
            setStreet(defaultAddress.street || "");
            setBarangay(defaultAddress.barangay || "");
            setCity(defaultAddress.city || "");
            setLandmark(defaultAddress.landmark || "");
            if (defaultAddress.latitude != null && defaultAddress.longitude != null) {
              const lat = Number(defaultAddress.latitude);
              const lng = Number(defaultAddress.longitude);
              if (Number.isFinite(lat) && Number.isFinite(lng)) {
                setCoordinates({ latitude: lat, longitude: lng });
              }
            }
            return defaultAddress.id;
          }
        } else if (currSelected !== "new" && currSelected !== "custom") {
          const exists = list.some((a) => String(a.id) === String(currSelected));
          if (!exists) return "new";
        }
        return currSelected;
      });
    } else {
      setSavedAddressList([]);
      if (user?.delivery_address) {
        const parts = user.delivery_address.split(",").map((s) => s.trim()).filter(Boolean);
        if (parts.length >= 3) {
          setStreet((curr) => curr || parts.slice(0, parts.length - 2).join(", "));
          setBarangay((curr) => curr || parts[parts.length - 2]);
          setCity((curr) => curr || parts[parts.length - 1]);
        } else if (parts.length === 2) {
          setStreet((curr) => curr || parts[0]);
          setBarangay((curr) => curr || parts[1]);
        } else {
          setStreet((curr) => curr || user.delivery_address);
        }
      }
    }
  }, []);

  const selectSavedAddress = (addr) => {
    setSelectedAddressId(addr.id);
    setStreet(addr.street || "");
    setBarangay(addr.barangay || "");
    setCity(addr.city || "");
    setLandmark(addr.landmark || "");
    if (addr.latitude != null && addr.longitude != null) {
      const lat = Number(addr.latitude);
      const lng = Number(addr.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        setCoordinates({ latitude: lat, longitude: lng });
      } else {
        setCoordinates(null);
      }
    } else {
      setCoordinates(null);
    }
    setErrors((prev) => {
      const next = { ...prev };
      delete next.street;
      delete next.barangay;
      delete next.city;
      return next;
    });
  };

  const selectNewAddress = () => {
    setSelectedAddressId("new");
    setStreet("");
    setBarangay("");
    setCity("");
    setLandmark("");
    setCoordinates(null);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.street;
      delete next.barangay;
      delete next.city;
      return next;
    });
  };

  useEffect(() => {
    loadSavedDetails();
  }, [loadSavedDetails]);

  useFocusEffect(
    useCallback(() => {
      loadSavedDetails();
    }, [loadSavedDetails])
  );

  useEffect(() => {
    if (params.latitude && params.longitude) {
      const lat = Number(Array.isArray(params.latitude) ? params.latitude[0] : params.latitude);
      const lng = Number(Array.isArray(params.longitude) ? params.longitude[0] : params.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        setCoordinates({ latitude: lat, longitude: lng });
      }
      if (params.street) setStreet(String(Array.isArray(params.street) ? params.street[0] : params.street));
      if (params.barangay) setBarangay(String(Array.isArray(params.barangay) ? params.barangay[0] : params.barangay));
      if (params.city) setCity(String(Array.isArray(params.city) ? params.city[0] : params.city));
      if (params.landmark) setLandmark(String(Array.isArray(params.landmark) ? params.landmark[0] : params.landmark));
      setSelectedAddressId("custom");
    }
  }, [params.latitude, params.longitude, params.street, params.barangay, params.city, params.landmark]);

  const focusField = (name) => setFocusedField(name);
  const blurField = () => setFocusedField("");

  const validate = () => {
    const next = {};
    if (!fullName.trim()) next.fullName = "Full name is required";
    const cleanPhone = phone.replace(/\s/g, "");
    if (!cleanPhone) next.phone = "Phone number is required";
    else if (!/^09\d{9}$/.test(cleanPhone)) next.phone = "Enter a valid 11-digit Philippine mobile number starting with 09";
    if (!street.trim()) next.street = "Street address is required";
    if (!barangay.trim()) next.barangay = "Barangay is required";
    if (!city.trim()) next.city = "City is required";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const confirmOrder = async () => {
    if (blocklistInfo.blocked) {
      Alert.alert(
        "Account Restricted",
        blocklistInfo.reason ||
          "Your account has been restricted from placing new orders due to repeated no-show deliveries. Please contact MoreBites support."
      );
      return;
    }
    if (!validate()) return;
    if (!cartItems.length) {
      Alert.alert("Cart is empty", "Add items before placing an order.");
      return;
    }
    if (feeQuote?.deliverable === false || (feeQuote?.distanceKm != null && feeQuote.distanceKm > 10)) {
      Alert.alert(
        "Outside Delivery Range",
        feeQuote?.error || "Delivery not available beyond 10km. Please select an address within 10km."
      );
      return;
    }
    if (submittingRef.current || submitting || checkingOrder) return;

    submittingRef.current = true;
    setSubmitting(true);

    const deliveryAddress = [street.trim(), barangay.trim(), city.trim(), landmark.trim()]
      .filter(Boolean)
      .join(", ");

    const currentKey = idempotencyKeyRef.current;
    let placed = null;
    let recoveredViaLookup = false;

    try {
      const res = await customerApi.placeOrder({
        idempotency_key: currentKey,
        full_name: fullName.trim(),
        phone: phone.replace(/\s/g, ""),
        delivery_address: deliveryAddress,
        latitude: coordinates?.latitude ?? null,
        longitude: coordinates?.longitude ?? null,
        payment_method: "COD",
        use_points: pointsUsed > 0 && canRedeem,
        points_to_redeem: pointsUsed > 0 && canRedeem ? pointsUsed : 0,
        expected_points: loyalty?.points ?? null,
        items: cartItems.map((item) => ({
          menu_item_id: item.db_id ?? (Number(item.id) || null),
          name: item.name,
          size: item.size || null,
          qty: item.quantity,
          unit_price: item.price,
          removed_ingredients: item.removed_ingredients || [],
          special_instructions: item.special_instructions || null,
        })),
      });

      placed = res?.data;
    } catch (err) {
      // 422: Validation error from backend (request refused, nothing created)
      if (err?.status === 422) {
        Alert.alert("Order failed", err.message || "Your order was not placed. Nothing was charged. Please try again.");
        loadLoyalty();
        submittingRef.current = false;
        setSubmitting(false);
        return;
      }

      // If request timed out, connection lost, or server failed:
      // Show "We couldn’t confirm your order. Checking..." and make ONE lookup, not polling, for an order with that key
      setCheckingOrder(true);
      try {
        const lookupRes = await customerApi.orderByKey(currentKey);
        if (lookupRes?.data) {
          placed = lookupRes.data;
          recoveredViaLookup = true;
        }
      } catch (lookupErr) {
        if (lookupErr?.status === 404) {
          idempotencyKeyRef.current = generateIdempotencyKey();
          Alert.alert(
            "Order Status",
            "Your order was not placed. Nothing was charged. Please try again."
          );
        } else {
          Alert.alert(
            "Connection Error",
            "The server is unreachable. Please check your internet connection and try again."
          );
        }
      } finally {
        setCheckingOrder(false);
        submittingRef.current = false;
        setSubmitting(false);
        loadLoyalty();
      }
    }

    if (placed) {
      const order = {
        orderId: placed?.order_code || placed?.id || `#ORD-${Date.now()}`,
        id: placed?.id,
        db_id: placed?.db_id,
        items: cartItems,
        total: placed?.total ?? total,
        points_used: placed?.points_used ?? pointsUsed,
        points_discount: placed?.points_discount ?? pointsDiscount,
        delivery_fee: placed?.delivery_fee ?? deliveryFee,
        service_fee: placed?.service_fee ?? serviceFee,
        fullName,
        phone,
        street,
        barangay,
        city,
        landmark,
        paymentMethod: "COD",
      };

      clearCart();
      idempotencyKeyRef.current = generateIdempotencyKey();
      submittingRef.current = false;
      setSubmitting(false);
      setCheckingOrder(false);

      if (router.canDismiss()) {
        router.dismissAll();
      }
      if (recoveredViaLookup) {
        router.replace({
          pathname: "/(customer)/order-tracking",
          params: {
            order: JSON.stringify(order),
            orderId: order.orderId,
            dbId: String(placed?.db_id || placed?.id || ""),
          },
        });
      } else {
        router.replace({
          pathname: "/(customer)/order-confirmed",
          params: {
            order: JSON.stringify(order),
            orderId: order.orderId,
            dbId: String(placed?.db_id || placed?.id || ""),
          },
        });
      }
    }
  };

  const cancelOrder = () => {
    if (submittingRef.current || submitting || checkingOrder) return;
    Alert.alert("Cancel this order?", "", [
      { text: "No", style: "cancel" },
      {
        text: "Yes",
        style: "destructive",
        onPress: () => {
          clearCart();
          if (router.canDismiss()) {
            router.dismissAll();
          }
          router.replace("/(customer)/(tabs)/home");
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable onPress={() => { if (!submitting && !checkingOrder) router.back(); }} disabled={submitting || checkingOrder} hitSlop={8}>
          <Ionicons name="arrow-back" size={24} color="#121212" />
        </Pressable>
        <Text style={styles.headerTitle}>Checkout</Text>
        <View style={styles.headerSpacer} />
      </View>

      {blocklistInfo.blocked ? (
        <View
          style={{
            marginHorizontal: 16,
            marginBottom: 10,
            padding: 12,
            borderRadius: 12,
            backgroundColor: "#FEF2F2",
            borderWidth: 1,
            borderColor: "#FCA5A5",
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 8,
          }}
        >
          <Ionicons name="alert-circle" size={20} color="#DC2626" />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: FONT, fontSize: 13, fontWeight: "700", color: "#991B1B" }}>
              Ordering Restricted
            </Text>
            <Text style={{ fontFamily: FONT, fontSize: 12, color: "#B91C1C", marginTop: 2 }}>
              {blocklistInfo.reason ||
                "Your account is restricted from placing new orders due to repeated no-show deliveries. Please contact MoreBites support."}
            </Text>
          </View>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.orderBar}>
          <View style={styles.orderInfo}>
            <Text style={styles.orderLabel}>Your Order</Text>
            <Text style={styles.orderTotal}>₱ {Number(total).toFixed(2)}</Text>
          </View>
          <Pressable style={styles.viewPill} onPress={() => setShowOrderSheet(true)} hitSlop={8}>
            <Text style={styles.viewLink}>View</Text>
            <Ionicons name="chevron-forward" size={14} color={PRIMARY} />
          </Pressable>
        </View>

        <FormField
          label="Full Name"
          placeholder="John Doe"
          value={fullName}
          onChangeText={updateField(setFullName, "fullName")}
          error={errors.fullName}
          focused={focusedField === "fullName"}
          onFocus={() => focusField("fullName")}
          onBlur={blurField}
        />

        <FormField
          label="Phone Number"
          placeholder="09XX XXX XXXX"
          keyboardType="phone-pad"
          maxLength={11}
          value={phone}
          onChangeText={handlePhoneChange}
          error={errors.phone}
          focused={focusedField === "phone"}
          onFocus={() => focusField("phone")}
          onBlur={blurField}
        />

        <View style={styles.addressSectionHeader}>
          <Text style={styles.sectionHeaderTitle}>Delivery Address</Text>
          <View style={styles.addressHeaderActions}>
            <Pressable
              style={styles.addressActionBtn}
              onPress={() => router.push({ pathname: "/(customer)/map-picker", params: { returnTo: "/(customer)/checkout" } })}
              hitSlop={8}
            >
              <Ionicons name="map-outline" size={13} color={PRIMARY} />
              <Text style={styles.addressActionText}>Pin on map</Text>
            </Pressable>
            <Pressable
              style={styles.addressActionBtn}
              onPress={() => router.push("/(customer)/saved-addresses")}
              hitSlop={8}
            >
              <Ionicons name="bookmark-outline" size={13} color={PRIMARY} />
              <Text style={styles.addressActionText}>Saved</Text>
            </Pressable>
          </View>
        </View>

        {savedAddressList.length > 0 ? (
          <View style={styles.savedSelectorWrap}>
            <Text style={styles.savedSelectorLabel}>Saved Addresses</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.savedSelectorScroll}
            >
              {savedAddressList.map((addr) => {
                const isSelected = selectedAddressId === addr.id;
                return (
                  <Pressable
                    key={addr.id}
                    style={[styles.savedChip, isSelected && styles.savedChipSelected]}
                    onPress={() => selectSavedAddress(addr)}
                  >
                    <Ionicons
                      name={addr.isDefault ? "home" : "location-outline"}
                      size={14}
                      color={isSelected ? PRIMARY : "#4B5563"}
                    />
                    <Text
                      style={[styles.savedChipText, isSelected && styles.savedChipTextSelected]}
                      numberOfLines={1}
                    >
                      {addr.label || "Saved"}
                    </Text>
                    {addr.isDefault ? (
                      <View style={[styles.defaultTag, isSelected && styles.defaultTagSelected]}>
                        <Text style={[styles.defaultTagText, isSelected && styles.defaultTagTextSelected]}>
                          Default
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
              <Pressable
                style={[
                  styles.savedChip,
                  styles.newAddressChip,
                  selectedAddressId === "new" && styles.savedChipSelected,
                ]}
                onPress={selectNewAddress}
              >
                <Ionicons
                  name="add"
                  size={15}
                  color={selectedAddressId === "new" ? PRIMARY : "#4B5563"}
                />
                <Text
                  style={[styles.savedChipText, selectedAddressId === "new" && styles.savedChipTextSelected]}
                >
                  New Address
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        ) : null}

        <FormField
          label="Street Address"
          placeholder="House no., Street name..."
          value={street}
          onChangeText={updateField(setStreet, "street", true)}
          error={errors.street}
          focused={focusedField === "street"}
          onFocus={() => focusField("street")}
          onBlur={blurField}
        />

        <View style={styles.row}>
          <View style={styles.halfField}>
            <FormField
              label="Barangay"
              placeholder="Barangay"
              value={barangay}
              onChangeText={updateField(setBarangay, "barangay", true)}
              error={errors.barangay}
              focused={focusedField === "barangay"}
              onFocus={() => focusField("barangay")}
              onBlur={blurField}
            />
          </View>
          <View style={styles.halfField}>
            <FormField
              label="City"
              placeholder="City"
              value={city}
              onChangeText={updateField(setCity, "city", true)}
              error={errors.city}
              focused={focusedField === "city"}
              onFocus={() => focusField("city")}
              onBlur={blurField}
            />
          </View>
        </View>

        <Text style={styles.fieldLabel}>Payment Method</Text>
        <View style={styles.paymentCard}>
          <View style={styles.paymentLeft}>
            <Text style={styles.paymentValue}>Cash on Delivery (COD)</Text>
            <Text style={styles.paymentSubtext}>Pay in cash when your order arrives</Text>
          </View>
          <View style={styles.paymentBadge}>
            <Text style={styles.paymentBadgeText}>Default</Text>
          </View>
        </View>

        <FormField
          label="Landmark (optional)"
          placeholder="e.g. near 7 Eleven..."
          value={landmark}
          onChangeText={setLandmark}
          focused={focusedField === "landmark"}
          onFocus={() => focusField("landmark")}
          onBlur={blurField}
        />

        {/* Loyalty Points Redemption Card */}
        {loyalty && loyaltyEnabled ? (
          <View style={styles.loyaltyRedeemCard}>
            <View style={styles.loyaltyRedeemTop}>
              <View style={styles.loyaltyRedeemInfo}>
                <Text style={styles.loyaltyRedeemTitle}>MoreBites Loyalty</Text>
                {canRedeem ? (
                  <Text style={styles.loyaltyRedeemSubtitle}>
                    Available: {balance} pts (worth ₱{(balance * pesoValue).toFixed(2)}) · Max for this order: {maxRedeemablePoints} pts (₱{Math.min(maxRedeemablePoints * pesoValue, cartTotal).toFixed(2)})
                  </Text>
                ) : (
                  <Text style={styles.loyaltyRedeemWarning}>
                    You have {balance} points. Earn {pointsNeeded} more points to use points at checkout (minimum {minPoints}).
                  </Text>
                )}
              </View>
            </View>

            {canRedeem ? (
              <View style={styles.loyaltyInputSection}>
                <View style={styles.loyaltyInputHeaderRow}>
                  <Text style={styles.loyaltyInputLabel}>Points to redeem</Text>
                  <View style={styles.loyaltyQuickActions}>
                    {pointsUsed > 0 ? (
                      <Pressable
                        style={styles.loyaltyClearPill}
                        onPress={clearPoints}
                        hitSlop={6}
                      >
                        <Text style={styles.loyaltyClearPillText}>Clear</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      style={[
                        styles.loyaltyMaxPill,
                        pointsUsed === maxRedeemablePoints &&
                          maxRedeemablePoints > 0 &&
                          styles.loyaltyMaxPillActive,
                      ]}
                      onPress={applyMaxPoints}
                      hitSlop={6}
                    >
                      <Text
                        style={[
                          styles.loyaltyMaxPillText,
                          pointsUsed === maxRedeemablePoints &&
                            maxRedeemablePoints > 0 &&
                            styles.loyaltyMaxPillTextActive,
                        ]}
                      >
                        Use Max ({maxRedeemablePoints})
                      </Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.loyaltyAdjustRow}>
                  <Pressable
                    style={[
                      styles.loyaltyStepBtn,
                      pointsUsed <= 0 && styles.loyaltyStepBtnDisabled,
                    ]}
                    disabled={pointsUsed <= 0}
                    onPress={() => adjustPointsBy(-10)}
                    accessibilityLabel="Decrease points by 10"
                  >
                    <Ionicons
                      name="remove"
                      size={18}
                      color={pointsUsed <= 0 ? "#D1D5DB" : "#121212"}
                    />
                  </Pressable>

                  <View
                    style={[
                      styles.loyaltyPointsInputWrap,
                      focusedField === "loyaltyPoints" && styles.focusedInput,
                    ]}
                  >
                    <TextInput
                      style={styles.loyaltyPointsInput}
                      keyboardType="number-pad"
                      placeholder="0"
                      placeholderTextColor="#9CA3AF"
                      value={pointsUsed > 0 ? String(pointsUsed) : pointsInput}
                      onChangeText={handlePointsInputChange}
                      onFocus={() => focusField("loyaltyPoints")}
                      onBlur={blurField}
                      maxLength={7}
                    />
                    <Text style={styles.loyaltyPointsUnitSuffix}>
                      / {maxRedeemablePoints} pts
                    </Text>
                  </View>

                  <Pressable
                    style={[
                      styles.loyaltyStepBtn,
                      pointsUsed >= maxRedeemablePoints && styles.loyaltyStepBtnDisabled,
                    ]}
                    disabled={pointsUsed >= maxRedeemablePoints}
                    onPress={() => adjustPointsBy(10)}
                    accessibilityLabel="Increase points by 10"
                  >
                    <Ionicons
                      name="add"
                      size={18}
                      color={pointsUsed >= maxRedeemablePoints ? "#D1D5DB" : "#121212"}
                    />
                  </Pressable>
                </View>

                <View style={styles.loyaltyLiveDiscountRow}>
                  <View style={styles.loyaltyLiveLeft}>
                    <Ionicons
                      name={pointsUsed > 0 ? "checkmark-circle" : "sparkles-outline"}
                      size={16}
                      color={pointsUsed > 0 ? "#16A34A" : "#6B7280"}
                    />
                    <Text
                      style={[
                        styles.loyaltyAppliedText,
                        pointsUsed <= 0 && styles.loyaltyIdleHintText,
                      ]}
                    >
                      {pointsUsed > 0
                        ? `Redeeming ${pointsUsed} pts (${balance - pointsUsed} pts kept for later)`
                        : `Type or tap + to apply points (1 pt = ₱${pesoValue.toFixed(2)})`}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.loyaltyLiveDiscountBadge,
                      pointsUsed > 0 && styles.loyaltyLiveDiscountBadgeActive,
                    ]}
                  >
                    -₱{Number(pointsDiscount).toFixed(2)}
                  </Text>
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.feeCard}>
          <View style={styles.feeHeader}>
            <Text style={styles.feeTitle}>Delivery & Order Summary</Text>
          </View>
          {quoting ? (
            <View style={styles.feeHintWrap}>
              <ActivityIndicator size="small" color={PRIMARY} />
              <Text style={styles.feeHint}>Calculating distance from store…</Text>
            </View>
          ) : street.trim() && barangay.trim() && city.trim() ? (
            feeQuote?.deliverable === false || (feeQuote?.distanceKm != null && feeQuote.distanceKm > 10) ? (
              <View style={styles.feeErrorBanner}>
                <Ionicons name="alert-circle" size={18} color="#DC2626" />
                <Text style={styles.feeErrorText}>
                  {feeQuote?.error || "Delivery not available beyond 10km. Please select an address within 10km."}
                </Text>
              </View>
            ) : (
              <>
                {feeQuote?.distanceKm != null ? (
                  <View style={styles.distanceBadge}>
                    <Ionicons name="location-outline" size={14} color={PRIMARY} />
                    <Text style={styles.distanceBadgeText}>
                      {Number(feeQuote.distanceKm).toFixed(1)} km from store{coordinates ? " (Map Pinned)" : ""}
                    </Text>
                  </View>
                ) : null}
                {feeQuote?.formula ? (
                  <Text style={styles.feeFormula}>{feeQuote.formula}</Text>
                ) : null}
                {(feeQuote?.calculation || []).map((line, index) => (
                  <Text key={`${line}-${index}`} style={styles.feeStep}>
                    {line}
                  </Text>
                ))}
                <View style={styles.feeTotals}>
                  <View style={styles.feeRow}>
                    <Text style={styles.feeLabel}>Subtotal</Text>
                    <Text style={styles.feeValue}>₱{Number(cartTotal).toFixed(2)}</Text>
                  </View>
                  {usePoints && pointsDiscount > 0 ? (
                    <View style={styles.feeRow}>
                      <Text style={[styles.feeLabel, { color: "#16A34A", fontWeight: "600" }]}>
                        Points discount ({pointsUsed} pts)
                      </Text>
                      <Text style={[styles.feeValue, { color: "#16A34A", fontWeight: "700" }]}>
                        -₱{Number(pointsDiscount).toFixed(2)}
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.feeRow}>
                    <Text style={styles.feeLabel}>Delivery fee</Text>
                    <Text style={styles.feeValue}>₱{Number(deliveryFee).toFixed(2)}</Text>
                  </View>
                  <View style={styles.feeRow}>
                    <Text style={styles.feeLabel}>Service fee</Text>
                    <Text style={styles.feeValue}>₱{Number(serviceFee).toFixed(2)}</Text>
                  </View>
                  {usePoints && pointsDiscount >= cartTotal ? (
                    <View style={styles.feesToPayBanner}>
                      <Text style={styles.feesToPayText}>
                        Fees to pay: ₱{Number(deliveryFee + serviceFee).toFixed(2)}
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.feeDivider} />
                  <View style={styles.feeTotalRow}>
                    <Text style={styles.feeTotalLabel}>Total Amount</Text>
                    <Text style={styles.feeTotalValue}>₱{Number(total).toFixed(2)}</Text>
                  </View>
                </View>
              </>
            )
          ) : (
            <View style={styles.feeHintWrap}>
              <Ionicons name="information-circle-outline" size={18} color="#9CA3AF" />
              <Text style={styles.feeHint}>
                Enter street, barangay, and city to calculate the distance-based delivery fee.
              </Text>
            </View>
          )}
        </View>

        {checkingOrder ? (
          <View style={styles.checkingBanner}>
            <ActivityIndicator size="small" color="#C2410C" style={{ marginRight: 8 }} />
            <Text style={styles.checkingBannerText}>We couldn’t confirm your order. Checking...</Text>
          </View>
        ) : null}

        <Pressable
          style={[
            styles.confirmButton,
            (submitting || checkingOrder || feeQuote?.deliverable === false || (feeQuote?.distanceKm != null && feeQuote.distanceKm > 10)) && { opacity: 0.6 }
          ]}
          onPress={confirmOrder}
          disabled={submitting || checkingOrder || feeQuote?.deliverable === false || (feeQuote?.distanceKm != null && feeQuote.distanceKm > 10)}
        >
          {checkingOrder ? (
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator color="#FFFFFF" size="small" style={{ marginRight: 8 }} />
              <Text style={styles.confirmText}>Checking...</Text>
            </View>
          ) : submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.confirmText}>Confirm Order →</Text>
          )}
        </Pressable>

        <Pressable style={[styles.cancelButton, (submitting || checkingOrder) && { opacity: 0.5 }]} onPress={cancelOrder} disabled={submitting || checkingOrder}>
          <Text style={styles.cancelText}>Cancel Order</Text>
        </Pressable>
      </ScrollView>

      <Modal
        visible={showOrderSheet}
        animationType="slide"
        transparent
        onRequestClose={() => setShowOrderSheet(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Your Order</Text>
              <Pressable onPress={() => setShowOrderSheet(false)} hitSlop={8}>
                <Ionicons name="close-circle" size={24} color="#9CA3AF" />
              </Pressable>
            </View>
            <ScrollView style={styles.sheetList} showsVerticalScrollIndicator={false}>
              {cartItems.map((item, index) => (
                <View key={`${item.id}-${item.size || "reg"}-${index}`} style={styles.sheetRow}>
                  <View style={styles.sheetItemLeft}>
                    <Text style={styles.sheetItemQty}>{item.quantity}x</Text>
                    <View style={styles.sheetItemTextWrap}>
                      <Text style={styles.sheetItemName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      {item.size ? (
                        <Text style={styles.sheetItemSize}>Size: {item.size}</Text>
                      ) : null}
                      {Array.isArray(item.removed_ingredients) && item.removed_ingredients.length > 0 ? (
                        <Text style={{ fontSize: 11, color: '#D97706', marginTop: 2, fontWeight: '500' }}>
                          Without: {item.removed_ingredients.map((r) => `${r.name}${r.price > 0 ? ` (-₱${r.price})` : ''}`).join(', ')}
                        </Text>
                      ) : null}
                      {item.special_instructions ? (
                        <Text style={{ fontSize: 11, color: '#6B7280', marginTop: 2, fontStyle: 'italic' }}>
                          Note: {item.special_instructions}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <Text style={styles.sheetItemPrice}>₱{(item.price * item.quantity).toFixed(2)}</Text>
                </View>
              ))}
              <View style={styles.sheetDivider} />
              <View style={styles.sheetRow}>
                <Text style={styles.sheetSummaryLabel}>Subtotal</Text>
                <Text style={styles.sheetSummaryValue}>₱{Number(cartTotal).toFixed(2)}</Text>
              </View>
              {usePoints && pointsDiscount > 0 ? (
                <View style={styles.sheetRow}>
                  <Text style={[styles.sheetSummaryLabel, { color: "#16A34A" }]}>
                    Points discount ({pointsUsed} pts)
                  </Text>
                  <Text style={[styles.sheetSummaryValue, { color: "#16A34A" }]}>
                    -₱{Number(pointsDiscount).toFixed(2)}
                  </Text>
                </View>
              ) : null}
              <View style={styles.sheetRow}>
                <Text style={styles.sheetSummaryLabel}>Delivery fee</Text>
                <Text style={styles.sheetSummaryValue}>₱{Number(deliveryFee).toFixed(2)}</Text>
              </View>
              <View style={styles.sheetRow}>
                <Text style={styles.sheetSummaryLabel}>Service fee</Text>
                <Text style={styles.sheetSummaryValue}>₱{Number(serviceFee).toFixed(2)}</Text>
              </View>
              {usePoints && pointsDiscount >= cartTotal ? (
                <View style={styles.feesToPayBanner}>
                  <Ionicons name="sparkles" size={14} color="#D97706" />
                  <Text style={styles.feesToPayText}>
                    Fees to pay: ₱{Number(deliveryFee + serviceFee).toFixed(2)}
                  </Text>
                </View>
              ) : null}
              {feeQuote?.formula ? (
                <Text style={styles.sheetFormula}>{feeQuote.formula}</Text>
              ) : null}
              <View style={styles.sheetDivider} />
              <View style={styles.sheetTotalRow}>
                <Text style={styles.sheetTotalLabel}>Total</Text>
                <Text style={styles.sheetTotalValue}>₱{Number(total).toFixed(2)}</Text>
              </View>
            </ScrollView>
            <Pressable style={styles.closeButton} onPress={() => setShowOrderSheet(false)}>
              <Text style={styles.closeButtonText}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F7F7F7",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#F0F0F0",
  },
  headerTitle: {
    flex: 1,
    textAlign: "center",
    color: "#121212",
    fontFamily: FONT,
    fontSize: 18,
    fontWeight: "700",
  },
  headerSpacer: {
    width: 24,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 36,
  },
  orderBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    padding: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 16,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  orderIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: "#FFF4EB",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  orderInfo: {
    flex: 1,
  },
  orderLabel: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "500",
  },
  orderTotal: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 16,
    fontWeight: "800",
    marginTop: 2,
  },
  viewPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFF4EB",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 2,
  },
  viewLink: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: "700",
  },
  addressSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
    marginTop: 4,
  },
  sectionHeaderTitle: {
    color: "#374151",
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: "700",
  },
  addressHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  addressActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF4EB",
    borderColor: "#FDBA74",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 4,
  },
  addressActionText: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 11,
    fontWeight: "700",
  },
  savedSelectorWrap: {
    marginBottom: 14,
  },
  savedSelectorLabel: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 8,
  },
  savedSelectorScroll: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 2,
  },
  savedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  savedChipSelected: {
    borderColor: PRIMARY,
    backgroundColor: "#FFF7ED",
  },
  savedChipText: {
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: "600",
    color: "#4B5563",
  },
  savedChipTextSelected: {
    color: PRIMARY,
    fontWeight: "700",
  },
  defaultTag: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: "#F3F4F6",
    marginLeft: 2,
  },
  defaultTagSelected: {
    backgroundColor: "#FFEDD5",
  },
  defaultTagText: {
    fontFamily: FONT,
    fontSize: 10,
    fontWeight: "700",
    color: "#6B7280",
  },
  defaultTagTextSelected: {
    color: PRIMARY,
  },
  newAddressChip: {
    borderStyle: "dashed",
    borderColor: "#D1D5DB",
    backgroundColor: "#FAFAFA",
  },
  fieldGroup: {
    marginBottom: 14,
  },
  fieldLabel: {
    color: "#374151",
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 6,
  },
  inputWrap: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    paddingHorizontal: 14,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.02,
    shadowRadius: 2,
    elevation: 1,
  },
  focusedInput: {
    borderColor: PRIMARY,
    borderWidth: 1.5,
    backgroundColor: "#FFFFFF",
  },
  errorInput: {
    borderColor: "#EF4444",
    backgroundColor: "#FEF2F2",
  },
  input: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 14,
    paddingVertical: 10,
  },
  fieldErrorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  fieldErrorText: {
    color: "#EF4444",
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "500",
  },
  row: {
    flexDirection: "row",
    gap: 12,
  },
  halfField: {
    flex: 1,
  },
  paymentCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    padding: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 14,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.02,
    shadowRadius: 3,
    elevation: 1,
  },
  paymentLeft: {
    flex: 1,
    marginRight: 10,
    justifyContent: "center",
  },
  paymentIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: "#FFF4EB",
    alignItems: "center",
    justifyContent: "center",
  },
  paymentValue: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: "700",
  },
  paymentSubtext: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 12,
    marginTop: 2,
  },
  paymentBadge: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  paymentBadgeText: {
    color: "#059669",
    fontFamily: FONT,
    fontSize: 11,
    fontWeight: "700",
  },
  feeCard: {
    backgroundColor: "#FFFFFF",
    borderColor: "#E5E7EB",
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 20,
    marginTop: 6,
    padding: 16,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 5,
    elevation: 1,
  },
  feeHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  feeTitle: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "800",
    marginBottom: 10,
  },
  feeHintWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  feeHint: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 13,
    lineHeight: 18,
    flex: 1,
  },
  feeErrorBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginTop: 4,
    gap: 8,
  },
  feeErrorText: {
    color: "#DC2626",
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: "600",
    flex: 1,
    lineHeight: 18,
  },
  distanceBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: "#FFF4EB",
    borderColor: "#FED7AA",
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 6,
    marginBottom: 10,
  },
  distanceBadgeText: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "700",
  },
  feeFormula: {
    color: "#4B5563",
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 6,
  },
  feeStep: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 2,
  },
  feeTotals: {
    borderTopColor: "#F3F4F6",
    borderTopWidth: 1,
    marginTop: 12,
    paddingTop: 12,
  },
  feeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  feeLabel: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 13,
  },
  feeValue: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: "600",
  },
  feeDivider: {
    height: 1,
    backgroundColor: "#F3F4F6",
    marginVertical: 6,
  },
  feeTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 4,
  },
  feeTotalLabel: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "800",
  },
  feeTotalValue: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 18,
    fontWeight: "800",
  },
  checkingBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFF7ED",
    borderColor: "#FDBA74",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
  },
  checkingBannerText: {
    fontFamily: FONT,
    fontSize: 13,
    color: "#C2410C",
    fontWeight: "600",
    flex: 1,
  },
  confirmButton: {
    height: 54,
    borderRadius: 10,
    backgroundColor: PRIMARY,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    shadowColor: PRIMARY,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  confirmText: {
    color: "#FFFFFF",
    fontFamily: FONT,
    fontSize: 16,
    fontWeight: "700",
  },
  cancelButton: {
    height: 50,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
    marginBottom: 20,
  },
  cancelText: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "600",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 24,
    maxHeight: "75%",
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#E5E7EB",
    alignSelf: "center",
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6",
  },
  sheetTitle: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 18,
    fontWeight: "800",
  },
  sheetList: {
    marginBottom: 16,
  },
  sheetRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F9FAFB",
  },
  sheetItemLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 12,
  },
  sheetItemQty: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: "700",
    marginRight: 10,
    minWidth: 24,
  },
  sheetItemTextWrap: {
    flex: 1,
  },
  sheetItemName: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: "600",
  },
  sheetItemSize: {
    color: "#9CA3AF",
    fontFamily: FONT,
    fontSize: 12,
    marginTop: 2,
  },
  sheetItemPrice: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 14,
    fontWeight: "700",
  },
  sheetDivider: {
    backgroundColor: "#F3F4F6",
    height: 1,
    marginVertical: 8,
  },
  sheetSummaryLabel: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 13,
  },
  sheetSummaryValue: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: "600",
  },
  sheetFormula: {
    color: "#9CA3AF",
    fontFamily: FONT,
    fontSize: 11,
    marginTop: 4,
    marginBottom: 4,
  },
  sheetTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 6,
    marginBottom: 4,
  },
  sheetTotalLabel: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 16,
    fontWeight: "800",
  },
  sheetTotalValue: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 18,
    fontWeight: "800",
  },
  closeButton: {
    height: 48,
    borderRadius: 10,
    backgroundColor: PRIMARY,
    alignItems: "center",
    justifyContent: "center",
  },
  closeButtonText: {
    color: "#FFFFFF",
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "700",
  },
  loyaltyRedeemCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 16,
  },
  loyaltyRedeemTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  loyaltyRedeemInfo: {
    flex: 1,
  },
  loyaltyRedeemTitle: {
    color: "#121212",
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "700",
  },
  loyaltyRedeemSubtitle: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 12,
    marginTop: 2,
  },
  loyaltyRedeemWarning: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 12,
    marginTop: 2,
    lineHeight: 17,
  },
  loyaltyInputSection: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#F0F0F0",
  },
  loyaltyInputHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  loyaltyInputLabel: {
    color: "#374151",
    fontFamily: FONT,
    fontSize: 12.5,
    fontWeight: "700",
  },
  loyaltyQuickActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  loyaltyClearPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "#F3F4F6",
  },
  loyaltyClearPillText: {
    color: "#4B5563",
    fontFamily: FONT,
    fontSize: 11.5,
    fontWeight: "600",
  },
  loyaltyMaxPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "#FFF4EB",
    borderWidth: 1,
    borderColor: "#FED7AA",
  },
  loyaltyMaxPillActive: {
    backgroundColor: PRIMARY,
    borderColor: PRIMARY,
  },
  loyaltyMaxPillText: {
    color: PRIMARY,
    fontFamily: FONT,
    fontSize: 11.5,
    fontWeight: "700",
  },
  loyaltyMaxPillTextActive: {
    color: "#FFFFFF",
  },
  loyaltyAdjustRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  loyaltyStepBtn: {
    width: 40,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F9FAFB",
    alignItems: "center",
    justifyContent: "center",
  },
  loyaltyStepBtnDisabled: {
    opacity: 0.5,
  },
  loyaltyPointsInputWrap: {
    flex: 1,
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
  },
  loyaltyPointsInput: {
    flex: 1,
    color: "#121212",
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: "700",
    paddingVertical: 0,
  },
  loyaltyPointsUnitSuffix: {
    color: "#9CA3AF",
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "600",
    marginLeft: 6,
  },
  loyaltyLiveDiscountRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    gap: 8,
  },
  loyaltyLiveLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  loyaltyAppliedText: {
    flex: 1,
    color: "#16A34A",
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "600",
  },
  loyaltyIdleHintText: {
    color: "#6B7280",
    fontWeight: "500",
  },
  loyaltyLiveDiscountBadge: {
    color: "#9CA3AF",
    fontFamily: FONT,
    fontSize: 13.5,
    fontWeight: "700",
  },
  loyaltyLiveDiscountBadgeActive: {
    color: "#16A34A",
    fontWeight: "800",
  },
  feesToPayBanner: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
  },
  feesToPayText: {
    color: "#6B7280",
    fontFamily: FONT,
    fontSize: 12,
    fontWeight: "600",
  },
});
