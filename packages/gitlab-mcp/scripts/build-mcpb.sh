#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:-$(node -p "require('./package.json').version")}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "Building MCPB bundle v${VERSION}..."

# 1. Copy built dist/ to bundle
if [[ ! -d "$PROJECT_DIR/dist" ]]; then
  echo "Error: dist/ not found. Run 'yarn build' before building MCPB bundle." >&2
  exit 1
fi
# Resolve metadata before installing anything. Never publish substitute counts.
CATALOG=$(node "$PROJECT_DIR/dist/src/cli/tool-catalog.js")
DESCRIPTION=$(printf '%s' "$CATALOG" | jq -er '.metrics.description')
BUNDLE_DIR="$(mktemp -d)"
cp -r "$PROJECT_DIR/dist" "$BUNDLE_DIR/dist"

# 2. Install production dependencies into bundle
cp "$PROJECT_DIR/package.json" "$BUNDLE_DIR/"
cd "$BUNDLE_DIR"
printf '%s\n' "$CATALOG" | node "$PROJECT_DIR/scripts/update-mcp-manifest.js"
# Use npm for production install (simpler for bundling, no yarn PnP).
# Fail the build if dependencies can't be resolved — a partial install would
# produce a broken bundle. set -e (top of script) aborts on a non-zero exit.
npm install --omit=dev --ignore-scripts

# Remove dev-only tooling that may slip in as a transitive peer
rm -rf "$BUNDLE_DIR/node_modules/typescript" 2>/dev/null || true

# 4. Generate manifest from template
sed -e "s/{{VERSION}}/$VERSION/g" -e "s/{{DESCRIPTION}}/$DESCRIPTION/g" "$PROJECT_DIR/mcpb/manifest.json.template" > "$BUNDLE_DIR/manifest.json"

# 5. Copy icon (shared with the Codex plugin package)
cp "$PROJECT_DIR/plugin/assets/logo.png" "$BUNDLE_DIR/icon.png"

# 6. Clean up unnecessary files
rm -rf "$BUNDLE_DIR/yarn.lock" "$BUNDLE_DIR/.yarn"
rm -f "$BUNDLE_DIR/package-lock.json"

# Remove docs, licenses, changelogs, TypeScript source files
find "$BUNDLE_DIR/node_modules" \( -name "*.md" -o -name "*.ts" -o -name "LICENSE*" -o -name "CHANGELOG*" \) -type f -exec rm -f {} + 2>/dev/null || true

# Remove test directories
find "$BUNDLE_DIR/node_modules" \( -name "__tests__" -o -name "test" -o -name "tests" \) -type d -exec rm -rf {} + 2>/dev/null || true

# Remove source maps from node_modules
find "$BUNDLE_DIR/node_modules" -name "*.js.map" -type f -exec rm -f {} + 2>/dev/null || true

# Remove TypeScript declarations from node_modules (not needed at runtime)
find "$BUNDLE_DIR/node_modules" -name "*.d.ts" -type f -exec rm -f {} + 2>/dev/null || true
find "$BUNDLE_DIR/node_modules" -name "*.d.mts" -type f -exec rm -f {} + 2>/dev/null || true

# Remove fixture/example/doc directories
# Note: yaml package has dist/doc/ with actual code (directives.js), so exclude it
find "$BUNDLE_DIR/node_modules" \( -name "fixture" -o -name "fixtures" -o -name "examples" -o -name "example" -o -name "docs" \) -type d -exec rm -rf {} + 2>/dev/null || true
# Remove doc directories only from packages that use it for documentation (not yaml)
find "$BUNDLE_DIR/node_modules" -name "doc" -type d ! -path "*/yaml/*" -exec rm -rf {} + 2>/dev/null || true

# Remove build artifacts from dist/
rm -f "$BUNDLE_DIR/dist/tsconfig.build.tsbuildinfo"
find "$BUNDLE_DIR/dist" -name "*.js.map" -type f -exec rm -f {} + 2>/dev/null || true

# 7. Create .mcpb (ZIP archive)
OUTPUT="$PROJECT_DIR/gitlab-mcp-${VERSION}.mcpb"
cd "$BUNDLE_DIR"
zip -r "$OUTPUT" . -x "*.DS_Store" > /dev/null

# 8. Cleanup
rm -rf "$BUNDLE_DIR"

SIZE=$(stat -f%z "$OUTPUT" 2>/dev/null || stat -c%s "$OUTPUT")
SIZE_MB=$(echo "scale=1; $SIZE / 1048576" | bc)
echo "Bundle created: $OUTPUT (${SIZE_MB} MB)"
