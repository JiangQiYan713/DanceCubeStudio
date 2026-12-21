#!/bin/sh
# Builds release/DanceCube-Studio-setup.exe with NSIS 3. The version comes from the root VERSION file.
#   STUDIO_REPOSITORY=https://github.com/OWNER/REPO installer/build.sh
set -eu
cd "$(dirname "$0")"
repository="${STUDIO_REPOSITORY:-https://github.com/JiangQiYan713/DanceCubeStudio}"
if ! printf '%s\n' "$repository" | grep -Eqx 'https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(\.git)?'; then
  echo "Not a GitHub repository URL: $repository" >&2
  exit 1
fi
mkdir -p ../release
makensis -INPUTCHARSET UTF8 "-DREPO_URL=$repository" "-DOUTPUT=../release/DanceCube-Studio-setup.exe" setup.nsi
