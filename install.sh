#!/bin/bash
set -e

echo "🌩️  Installing Nimbus Console..."

# Detect architecture
ARCH=$(uname -m)
if [ "$ARCH" = "arm64" ]; then
  DMG_URL="https://195.208.119.207/releases/Nimbus-Console-0.8.2-arm64.dmg"
  DMG_FILE="Nimbus-Console-arm64.dmg"
elif [ "$ARCH" = "x86_64" ]; then
  DMG_URL="https://195.208.119.207/releases/Nimbus-Console-0.8.2-x64.dmg"
  DMG_FILE="Nimbus-Console-x64.dmg"
else
  echo "❌ Unsupported architecture: $ARCH"
  exit 1
fi

# Create temp directory
TEMP_DIR=$(mktemp -d)
cd "$TEMP_DIR"

echo "⬇️  Downloading Nimbus Console for $ARCH..."
curl -fsSL "$DMG_URL" -o "$DMG_FILE"

echo "📦 Mounting installer..."
MOUNT_POINT=$(hdiutil attach "$DMG_FILE" -nobrowse | tail -1 | cut -f3)

echo "📲 Installing to /Applications..."
cp -R "$MOUNT_POINT/Nimbus Console.app" /Applications/

echo "🧹 Cleaning up..."
hdiutil detach "$MOUNT_POINT" -quiet
cd -
rm -rf "$TEMP_DIR"

echo "✅ Nimbus Console installed successfully!"
echo "   Launch from /Applications/Nimbus Console.app"
