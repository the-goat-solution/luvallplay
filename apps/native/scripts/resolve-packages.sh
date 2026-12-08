#!/usr/bin/env bash
# Fetches the iOS shell's Swift packages (Capacitor and its plugins, from
# CapApp-SPM/Package.swift) before the build, into one folder that the
# workflows keep between runs (actions/cache), and tries again when a download
# fails.
#
# Capacitor ships its frameworks as files on GitHub releases, and from GitHub's
# build machines those downloads now and then fail for a moment
# (badResponseStatusCode(618), 1 Dec 2026). Xcode fetches packages inside
# `build` or `archive` and gives up at the first failure, which ended whole
# runs before anything was compiled. Here the fetch is its own step: up to four
# tries, waiting 15, 30 and 60 seconds between them. With the folder restored
# from the cache there is usually nothing to fetch at all.
#
# Usage (from apps/native/ios/App): resolve-packages.sh <packages folder>
# Then build with the same folder: xcodebuild ... -clonedSourcePackagesDirPath <packages folder>
set -euo pipefail

dir="${1:?the packages folder}"
mkdir -p "$dir"

attempt=1
wait=15
while true; do
  echo "Resolving the Swift packages (attempt $attempt of 4)…"
  if xcodebuild -resolvePackageDependencies -project App.xcodeproj -scheme App -clonedSourcePackagesDirPath "$dir"; then
    echo "The Swift packages are ready."
    exit 0
  fi
  if [ "$attempt" -ge 4 ]; then
    echo "::error title=Swift packages::Could not fetch the Swift packages after 4 tries (a download from GitHub failed each time). Run the job again later."
    exit 1
  fi
  echo "::warning title=Swift packages::Fetching the Swift packages failed; trying again in ${wait}s."
  sleep "$wait"
  attempt=$((attempt + 1))
  wait=$((wait * 2))
done
