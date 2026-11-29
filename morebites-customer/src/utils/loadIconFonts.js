import { Feather, Ionicons, MaterialIcons } from "@expo/vector-icons";
import { Asset } from "expo-asset";
import * as Font from "expo-font";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

const ICON_FONT_ENTRIES = [
  ["ionicons", Ionicons.font.ionicons],
  ["feather", Feather.font.feather],
  ["material", MaterialIcons.font.material],
];

const ICON_FONT_MAP = {
  ...Ionicons.font,
  ...Feather.font,
  ...MaterialIcons.font,
};

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [250, 600];

let inflightPromise = null;
let allLoaded = false;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function resolveVerifiedFontUri(moduleId, expoAssetNative) {
  const asset = Asset.fromModule(moduleId);
  await asset.downloadAsync();

  let localUri = asset.localUri;

  // On native dev/tunnel launches, expo-asset's Android AssetModule.downloadAsync
  // writes the HTTP stream on the first miss without verifying its MD5 hash, and only
  // verifies getMD5HashOfFileContent(file) == md5Hash on a subsequent call when the
  // cache file already exists. Re-invoking downloadAsync with the asset's MD5 hash
  // forces native integrity verification and automatic re-download if a tunnel glitch
  // corrupted the first transfer (which would otherwise cause Android's
  // Typeface.createFromFile to silently register Typeface.DEFAULT and render tofu boxes).
  if (
    Platform.OS !== "web" &&
    expoAssetNative &&
    typeof expoAssetNative.downloadAsync === "function" &&
    asset.uri &&
    /^https?:\/\//i.test(asset.uri) &&
    asset.hash
  ) {
    localUri = await expoAssetNative.downloadAsync(asset.uri, asset.hash, asset.type);
    // Run one final fast local MD5 check (~2ms when valid) in case the previous pass
    // detected a corruption and triggered a fresh re-download.
    localUri = await expoAssetNative.downloadAsync(asset.uri, asset.hash, asset.type);
    if (localUri) {
      asset.localUri = localUri;
      asset.downloaded = true;
    }
  }

  if (!localUri) {
    throw new Error("Font asset resolved without a localUri");
  }

  return localUri;
}

async function loadSingleIconFont(family, moduleId, expoAssetNative, expoFontLoader) {
  let lastError = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    try {
      const localUri = await resolveVerifiedFontUri(moduleId, expoAssetNative);

      // Register directly with the native ExpoFontLoader first so that any stale,
      // corrupted, or Expo Go pre-registered entry for 'ionicons' (which causes
      // Font.loadAsync to short-circuit on isLoaded(family) === true) is cleanly
      // overwritten in ReactFontManager (Android) / FontFamilyAliasManager (iOS).
      if (expoFontLoader && typeof expoFontLoader.loadAsync === "function") {
        await expoFontLoader.loadAsync(family, localUri);
      }

      // Sync expo-font's JS cache so Font.isLoaded(family) returns true synchronously
      // when @expo/vector-icons components mount.
      await Font.loadAsync({ [family]: moduleId });
      return true;
    } catch (err) {
      lastError = err;
      if (attempt < RETRY_DELAYS_MS.length) {
        await wait(RETRY_DELAYS_MS[attempt]);
      }
    }
  }

  // Final fallback through expo-font's standard loader
  try {
    await Font.loadAsync({ [family]: moduleId });
    return true;
  } catch (fallbackErr) {
    console.warn(`Failed to load icon font "${family}":`, lastError || fallbackErr);
    return false;
  }
}

/**
 * Preloads and verifies all @expo/vector-icons fonts used across Auth, Customer,
 * and Driver screens (Ionicons, Feather, MaterialIcons) before routes render.
 *
 * Returns true if every icon font registered cleanly, or false if any failed
 * (allowing the caller to retry on foreground recovery without blocking app startup).
 */
export function loadIconFonts() {
  if (allLoaded) {
    return Promise.resolve(true);
  }
  if (inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = (async () => {
    try {
      if (Platform.OS === "web") {
        await Font.loadAsync(ICON_FONT_MAP);
        allLoaded = true;
        return true;
      }

      const expoAssetNative = requireOptionalNativeModule("ExpoAsset");
      const expoFontLoader = requireOptionalNativeModule("ExpoFontLoader");

      let ok = true;
      // Load sequentially to avoid concurrent native font registration races on iOS/Android
      for (const [family, moduleId] of ICON_FONT_ENTRIES) {
        const loaded = await loadSingleIconFont(
          family,
          moduleId,
          expoAssetNative,
          expoFontLoader
        );
        if (!loaded) {
          ok = false;
        }
      }

      allLoaded = ok;
      return ok;
    } catch (err) {
      console.warn("Failed to preload vector icon fonts:", err);
      return false;
    } finally {
      inflightPromise = null;
    }
  })();

  return inflightPromise;
}

export function areIconFontsReady() {
  return (
    allLoaded ||
    ICON_FONT_ENTRIES.every(([family]) => Font.isLoaded(family))
  );
}
