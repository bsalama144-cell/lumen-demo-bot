# Whisper on this machine's own processor. Usage: transcribe-local.py <wav> <out.json> [language]
# Writes {"model", "language", "segments": [{"start": seconds, "text": words}]}. Prints sizes only, never the words.
# English (or no language given) uses medium.en, the model the transcripts up to 6 Dec 2026 were made with; any other
# language uses the many-language medium model. LOCAL_WHISPER_MODEL picks another model.
import json
import os
import sys

from faster_whisper import WhisperModel


def main():
    wav, out = sys.argv[1], sys.argv[2]
    lang = sys.argv[3].strip().lower() if len(sys.argv) > 3 else ""
    name = os.environ.get("LOCAL_WHISPER_MODEL") or ("medium.en" if lang in ("", "en") else "medium")
    model = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=os.cpu_count() or 2)
    segments, info = model.transcribe(
        wav,
        language="en" if name.endswith(".en") else (lang or None),
        vad_filter=True,
        beam_size=5,
        condition_on_previous_text=False,
    )
    rows = [{"start": float(s.start), "text": s.text} for s in segments]
    with open(out, "w", encoding="utf-8") as f:
        json.dump({"model": name, "language": info.language, "segments": rows}, f)
    print(f"local whisper: {name}, {len(rows)} stretches of speech, language {info.language}")


if __name__ == "__main__":
    main()
