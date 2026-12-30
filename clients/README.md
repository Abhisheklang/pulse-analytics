# Pulse Analytics Native Apps (macOS & Android)

Native, open-source companion apps for [**Pulse Analytics**](https://github.com/Abhisheklang/pulse-analytics) by [@Abhisheklang](https://github.com/Abhisheklang) — the self-hosted, cookie-free web analytics platform.

Works with **any** self-hosted Pulse Analytics server (public HTTPS domain, LAN, or private Tailscale Serve HTTPS). No hardcoded servers, no telemetry, no third-party SDKs.

## Apps included

### 1. macOS (`macos/`) — Pure Swift / SwiftUI (Universal: Apple Silicon + Intel)
- **Universal 2 binary** (`arm64` + `x86_64`, macOS 14+) with zero external SwiftPM dependencies.
- **Menu bar live counter** showing active visitors at a glance, with quick summary popover.
- **Native dashboard**: Overview KPI cards with period-over-period deltas (`24h`, `7d`, `30d`, `90d`), native **Swift Charts** traffic graphs, Top Pages / Referrers / Countries / Devices / Browsers breakdowns, auto-refreshing **Realtime** view, **Events** stream, and an embedded **Web Dashboard** tab for full Pulse parity.
- **Security**: Bearer session token & server URL stored in macOS Keychain.

**Build from source:**
```bash
cd macos
./build-universal.sh
# Produces: macos/dist/Pulse Analytics.app (arm64 + x86_64)
```

### 2. Android / Pixel (`android/`) — Kotlin + Jetpack Compose + Material 3 (Gradle)
- **Material You Dynamic Color** on Android 12+ / Pixel devices, edge-to-edge layout.
- **Native dashboard**: Website switcher, period chips (`24h`, `7d`, `30d`, `90d`), KPI cards, custom Compose Canvas traffic chart, breakdown bars, auto-polling **Realtime** view, **Events** feed, and embedded **Web** tab.
- **Security**: Auth token encrypted at rest via Android Keystore (`AES/GCM/NoPadding`).

**Build from source:**
```bash
cd android
./gradlew assembleDebug
# Produces: android/app/build/outputs/apk/debug/app-debug.apk
```

## Credits & Upstream

Built as a community contribution for [**Abhisheklang/pulse-analytics**](https://github.com/Abhisheklang/pulse-analytics) by [Abhishek Kumar (@Abhisheklang)](https://github.com/Abhisheklang). All analytics server, API, and tracking credit belongs to the upstream Pulse Analytics project.

## License

MIT — see [LICENSE](LICENSE).
