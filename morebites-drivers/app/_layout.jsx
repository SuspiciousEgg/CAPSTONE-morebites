import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { loadIconFonts } from "../src/utils/loadIconFonts";

SplashScreen.preventAutoHideAsync().catch(() => {});

const FONT_BOOT_TIMEOUT_MS = 6000;

export default function RootLayout() {
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    let active = true;
    let loadSucceeded = false;

    const finishBoot = () => {
      if (!active) return;
      setFontsReady(true);
      SplashScreen.hideAsync().catch(() => {});
    };

    const timer = setTimeout(finishBoot, FONT_BOOT_TIMEOUT_MS);

    loadIconFonts()
      .then((ok) => {
        loadSucceeded = Boolean(ok);
      })
      .finally(() => {
        clearTimeout(timer);
        finishBoot();
      });

    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && !loadSucceeded) {
        loadIconFonts().then((ok) => {
          if (ok) loadSucceeded = true;
        });
      }
    });

    return () => {
      active = false;
      clearTimeout(timer);
      appStateSub.remove();
    };
  }, []);

  if (!fontsReady) {
    return null;
  }

  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false, gestureEnabled: false }} />
        <Stack.Screen name="delivery-complete" options={{ headerShown: false, gestureEnabled: false }} />
      </Stack>
      <StatusBar style="dark" />
    </>
  );
}
