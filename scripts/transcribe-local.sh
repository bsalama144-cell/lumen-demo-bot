#!/usr/bin/env bash
# Whisper on this machine's own processor (faster-whisper), for a call that Workers AI's free day has no room for.
# Usage: transcribe-local.sh <16 kHz mono wav> <out.json> [language]
# Installs faster-whisper into a throwaway folder the first time, then runs scripts/transcribe-local.py.
# Nothing is paid for and the audio stays on this machine; only the model files are downloaded.
set -euo pipefail
wav="$1"
out="$2"
lang="${3:-}"
venv="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/whisper-venv"
if [ ! -x "$venv/bin/python" ]; then
  python3 -m venv "$venv"
  "$venv/bin/pip" install --quiet --disable-pip-version-check "faster-whisper==1.2.1" >&2
fi
"$venv/bin/python" "$(dirname "$0")/transcribe-local.py" "$wav" "$out" "$lang"
