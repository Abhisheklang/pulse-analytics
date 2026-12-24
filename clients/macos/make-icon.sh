#!/usr/bin/env bash
set -euo pipefail

OUT="${1:?Usage: make-icon.sh /path/to/AppIcon.icns}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

ICONSET="$TMP/AppIcon.iconset"
mkdir -p "$ICONSET"

swift - "$ICONSET" <<'SWIFT'
import AppKit
import Foundation

let iconsetPath = CommandLine.arguments[1]
let specs: [(String, Int)] = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024),
]

for (name, px) in specs {
    let size = CGFloat(px)
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: px,
        pixelsHigh: px,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

    let rect = CGRect(x: 0, y: 0, width: size, height: size)
    let inset = size * 0.06
    let card = rect.insetBy(dx: inset, dy: inset)
    let path = NSBezierPath(roundedRect: card, xRadius: size * 0.22, yRadius: size * 0.22)
    let grad = NSGradient(
        starting: NSColor(calibratedRed: 0.31, green: 0.27, blue: 0.90, alpha: 1.0),
        ending: NSColor(calibratedRed: 0.19, green: 0.18, blue: 0.68, alpha: 1.0)
    )!
    grad.draw(in: path, angle: -90)

    let wave = NSBezierPath()
    wave.lineWidth = max(1.5, size * 0.072)
    wave.lineCapStyle = .round
    wave.lineJoinStyle = .round
    wave.move(to: CGPoint(x: size * 0.18, y: size * 0.48))
    wave.line(to: CGPoint(x: size * 0.33, y: size * 0.48))
    wave.line(to: CGPoint(x: size * 0.42, y: size * 0.72))
    wave.line(to: CGPoint(x: size * 0.54, y: size * 0.26))
    wave.line(to: CGPoint(x: size * 0.64, y: size * 0.58))
    wave.line(to: CGPoint(x: size * 0.71, y: size * 0.48))
    wave.line(to: CGPoint(x: size * 0.82, y: size * 0.48))
    NSColor.white.setStroke()
    wave.stroke()

    NSGraphicsContext.restoreGraphicsState()
    let data = rep.representation(using: .png, properties: [:])!
    try data.write(to: URL(fileURLWithPath: "\(iconsetPath)/\(name)"))
}
SWIFT

iconutil -c icns "$ICONSET" -o "$OUT"
