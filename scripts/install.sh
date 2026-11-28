#!/bin/sh
# Nimbus Console Installer
# Usage: curl -fsSL https://your-server.com/install.sh | sh

set -e

VERSION="latest"
INSTALL_DIR="/Applications"
TMP_DIR="/tmp/nimbus-install-$$"
SERVER_URL="${NIMBUS_SERVER:-http://195.208.119.207}"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo ""
echo "${BLUE}╔════════════════════════════════╗${NC}"
echo "${BLUE}║   Nimbus Console Installer    ║${NC}"
echo "${BLUE}╚════════════════════════════════╝${NC}"
echo ""

# Detect OS and Architecture
OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  Darwin*)
    PLATFORM="mac"
    if [ "$ARCH" = "arm64" ]; then
      ARCH_SUFFIX="arm64"
    else
      ARCH_SUFFIX="x64"
    fi
    EXT="dmg"
    ;;
  Linux*)
    PLATFORM="linux"
    if [ "$ARCH" = "x86_64" ]; then
      ARCH_SUFFIX="x64"
    elif [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; then
      ARCH_SUFFIX="arm64"
    else
      echo "${RED}✗ Unsupported architecture: $ARCH${NC}"
      exit 1
    fi
    EXT="AppImage"
    ;;
  MINGW*|MSYS*|CYGWIN*)
    echo "${RED}✗ Windows installation via script not supported yet${NC}"
    echo "  Please download from: ${SERVER_URL}/releases"
    exit 1
    ;;
  *)
    echo "${RED}✗ Unsupported OS: $OS${NC}"
    exit 1
    ;;
esac

echo "Platform: ${GREEN}$OS${NC} ($ARCH_SUFFIX)"
echo ""

# Fetch latest version
echo "→ Fetching latest version..."
if command -v curl >/dev/null 2>&1; then
  VERSION_INFO=$(curl -fsSL "$SERVER_URL/api/releases/latest" 2>/dev/null || echo "")
  if [ -n "$VERSION_INFO" ]; then
    VERSION=$(echo "$VERSION_INFO" | grep -o '"version":"[^"]*' | head -1 | cut -d'"' -f4)
  fi
fi

if [ -z "$VERSION" ] || [ "$VERSION" = "latest" ]; then
  echo "${YELLOW}  Could not fetch version from server, using 0.8.0${NC}"
  VERSION="0.8.0"
fi

echo "  Version: ${GREEN}$VERSION${NC}"
echo ""

# Build download URL
FILE_NAME="Nimbus-Console-${VERSION}-${ARCH_SUFFIX}.${EXT}"
DOWNLOAD_URL="$SERVER_URL/releases/$FILE_NAME"

# Create temp directory
mkdir -p "$TMP_DIR"
trap "rm -rf '$TMP_DIR'" EXIT INT TERM

cd "$TMP_DIR"

# Download
echo "→ Downloading Nimbus Console..."
echo "  ${BLUE}$DOWNLOAD_URL${NC}"

if ! curl -fL --progress-bar -o "$FILE_NAME" "$DOWNLOAD_URL"; then
  echo ""
  echo "${RED}✗ Download failed${NC}"
  echo "  Check if the server is accessible and the release exists"
  exit 1
fi

echo "${GREEN}✓ Download complete${NC}"
echo ""

# Install based on platform
if [ "$PLATFORM" = "mac" ]; then
  echo "→ Installing on macOS..."

  # Check if running with sudo or if /Applications is writable
  if [ ! -w "$INSTALL_DIR" ]; then
    echo "${YELLOW}  Administrator privileges needed for installation${NC}"
    echo "  You may be prompted for your password"
    echo ""
    USE_SUDO="sudo"
  else
    USE_SUDO=""
  fi

  # Mount DMG
  echo "  Mounting DMG..."
  hdiutil attach "$FILE_NAME" -nobrowse >/dev/null 2>&1

  # Find the mounted volume (more reliable than parsing hdiutil output)
  sleep 1
  VOLUME=$(ls -1 /Volumes/ | grep -i "nimbus" | head -1)

  if [ -z "$VOLUME" ]; then
    echo "${RED}✗ Failed to mount DMG${NC}"
    exit 1
  fi

  VOLUME="/Volumes/$VOLUME"

  # Find .app bundle
  APP_BUNDLE=$(find "$VOLUME" -name "*.app" -maxdepth 1 -type d | head -1)

  if [ -z "$APP_BUNDLE" ]; then
    echo "${RED}✗ Could not find .app bundle in DMG${NC}"
    hdiutil detach "$VOLUME" -quiet 2>/dev/null || true
    exit 1
  fi

  APP_NAME=$(basename "$APP_BUNDLE")

  # Remove old version if exists
  if [ -d "$INSTALL_DIR/$APP_NAME" ]; then
    echo "  Removing old version..."
    $USE_SUDO rm -rf "$INSTALL_DIR/$APP_NAME"
  fi

  # Copy to Applications
  echo "  Installing to $INSTALL_DIR..."
  $USE_SUDO cp -R "$APP_BUNDLE" "$INSTALL_DIR/"

  # Unmount DMG
  echo "  Cleaning up..."
  hdiutil detach "$VOLUME" -quiet

  echo ""
  echo "${GREEN}✓ Installation complete!${NC}"
  echo ""
  echo "To start Nimbus Console:"
  echo "  ${BLUE}open -a 'Nimbus Console'${NC}"
  echo ""

elif [ "$PLATFORM" = "linux" ]; then
  echo "→ Installing on Linux..."

  INSTALL_PATH="$HOME/.local/bin/nimbus-console"
  mkdir -p "$(dirname "$INSTALL_PATH")"

  # Remove old version
  if [ -f "$INSTALL_PATH" ]; then
    echo "  Removing old version..."
    rm -f "$INSTALL_PATH"
  fi

  # Move and make executable
  echo "  Installing to $INSTALL_PATH..."
  mv "$FILE_NAME" "$INSTALL_PATH"
  chmod +x "$INSTALL_PATH"

  echo ""
  echo "${GREEN}✓ Installation complete!${NC}"
  echo ""

  # Check if in PATH
  case ":$PATH:" in
    *:"$HOME/.local/bin":*)
      echo "To start Nimbus Console:"
      echo "  ${BLUE}nimbus-console${NC}"
      ;;
    *)
      echo "Add to your PATH first:"
      echo "  ${YELLOW}export PATH=\"\$HOME/.local/bin:\$PATH\"${NC}"
      echo ""
      echo "Then start Nimbus Console:"
      echo "  ${BLUE}nimbus-console${NC}"
      echo ""
      echo "To make permanent, add to your shell profile (~/.bashrc or ~/.zshrc):"
      echo "  ${YELLOW}echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.bashrc${NC}"
      ;;
  esac
  echo ""
fi

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Need help? Visit ${BLUE}https://nimbus.yourdomain.com/docs${NC}"
echo ""
