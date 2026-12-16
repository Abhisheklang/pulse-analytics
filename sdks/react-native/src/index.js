// Pulse React Native SDK. Wraps the platform-neutral Pulse client and
// adds screen tracking plus opt-out persistence through a storage
// adapter the app supplies (for example AsyncStorage). No cookies are
// read, set, or sent, and nothing is stored unless the app passes a
// storage adapter.

import { Pulse } from "@pulselytics/node";

const OPT_OUT_KEY = "pulse-opt-out";

export class PulseReactNative extends Pulse {
  constructor(config = {}) {
    super({
      userAgent: "pulse-react-native-sdk/0.1.0",
      flushIntervalMs: 10000,
      ...config,
    });
    this.storage = config.storage || null;
    this.currentScreen = undefined;
  }

  // Reads a persisted opt-out choice, if a storage adapter was given.
  // Call once after creating the client, before tracking.
  async loadOptOut() {
    if (!this.storage) return this.isOptedOut();
    try {
      const value = await this.storage.getItem(OPT_OUT_KEY);
      if (value === "1") this.setOptOut(true);
      if (value === "0") this.setOptOut(false);
    } catch {
      // Storage failures must never break the app.
    }
    return this.isOptedOut();
  }

  async setOptOutPersisted(value) {
    this.setOptOut(value);
    if (this.storage) {
      try {
        await this.storage.setItem(OPT_OUT_KEY, value ? "1" : "0");
      } catch {
        // See loadOptOut.
      }
    }
    return this.isOptedOut();
  }

  // A screen view is a pageview with a screen path, so it lands in the
  // same reports as web pageviews. Repeated views of the screen that
  // is already current are skipped.
  screen(name, properties) {
    if (!name) throw new Error("Pulse: screen(name) needs a screen name");
    if (name === this.currentScreen) return false;
    this.currentScreen = name;
    const path = name.startsWith("/") ? name : `/${name}`;
    return this.pageview({ url: path, title: name, data: properties });
  }

  // Flush when the app goes to the background. Pass React Native's
  // AppState module; returns an unsubscribe function.
  flushOnBackground(appState) {
    if (!appState || typeof appState.addEventListener !== "function") {
      throw new Error("Pulse: flushOnBackground(AppState) needs AppState");
    }
    const subscription = appState.addEventListener("change", (state) => {
      if (state === "background" || state === "inactive") {
        this.flush().catch(() => {});
      }
    });
    return () => {
      if (subscription && typeof subscription.remove === "function") {
        subscription.remove();
      }
    };
  }
}

export function createPulse(config) {
  return new PulseReactNative(config);
}

export default PulseReactNative;
