# The second logo engine (Baraa, 2026-11-11: "we can do modal as second engine"): our own FLUX.1 schnell on Modal, the
# same model Cloudflare's Workers AI runs for the lettered logos (Apache 2.0, pinned below), so a logo drawn here looks
# like one drawn there. scripts/aiart.mjs calls it only when Cloudflare cannot draw: its free 10,000 a day is used up.
#
# Free: Modal gives $30 of compute a month, and the workspace budget is set to $30, so Modal stops before it would ever
# charge the card. One L40S GPU, one machine at most, shut down 15 seconds after the last call.
#
# It draws and, in the same call, reads the lettering back with RapidOCR (PP-OCR models, offline), because Cloudflare's
# reader runs on the same used-up allowance. Tested on 31 live AI logos on 2026-11-11: 20 read exactly, and no misspelt
# name was ever read as right; a misread only costs another drawing. The read copies that test: the lettering cut out of
# its black ground, scaled into 900x240, then to 480 tall, with a dark margin.
#
# Deploy (needs the Modal secret "huggingface-secret" holding HF_TOKEN of an account that accepted the FLUX.1-schnell terms):
#   modal deploy logo-engine/app.py
# Calls need a Modal proxy token (requires_proxy_auth): Authorization: Bearer <token id>.<token secret>
import base64
import io
import os
import random
import time

import modal

MODEL = "black-forest-labs/FLUX.1-schnell"
REVISION = "741f7c3ce8b383c54771c7003378a50191e9efe9"  # the model as published on 2024-08-16
WEIGHTS = ["model_index.json", "scheduler/*", "text_encoder/*", "text_encoder_2/*", "tokenizer/*", "tokenizer_2/*",
           "transformer/*", "vae/*"]  # the diffusers parts only (33.7 GB), not the single-file copy
GROUND = (24, 19, 15)  # the dark margin the reader gets around the lettering


def download():
    from huggingface_hub import snapshot_download

    snapshot_download(MODEL, revision=REVISION, allow_patterns=WEIGHTS, token=os.environ["HF_TOKEN"])
    from rapidocr_onnxruntime import RapidOCR

    RapidOCR()  # its models ship inside the package; loading once proves the image works


image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("libgl1", "libglib2.0-0")
    .uv_pip_install(
        "torch==2.5.1",
        "diffusers==0.31.0",
        "transformers==4.46.3",
        "accelerate==1.1.1",
        "sentencepiece==0.2.0",
        "protobuf==5.28.3",
        "safetensors==0.4.5",
        "huggingface-hub==0.26.5",
        "hf-transfer==0.1.8",
        "pillow==11.0.0",
        "numpy==2.0.2",
        "onnxruntime==1.19.2",
        "rapidocr-onnxruntime==1.4.4",
        "fastapi[standard]==0.115.6",
    )
    .env({"HF_HOME": "/models", "HF_HUB_ENABLE_HF_TRANSFER": "1"})
    .run_function(download, secrets=[modal.Secret.from_name("huggingface-secret")])
    .env({"HF_HUB_OFFLINE": "1"})
)

app = modal.App("lumen-logo", image=image)


# L40S first (the cheapest that holds the model), then the bigger ones when it is taken: on 2026-11-11 at 12:02 the L40S
# and A100 both were, for 3.5 minutes. Not RTX PRO 6000 or B200: torch 2.5.1 has no kernels for that generation
@app.cls(gpu=["L40S", "A100-80GB", "H100"], scaledown_window=15, timeout=300, max_containers=1)
class Engine:
    @modal.enter()
    def load(self):
        import torch
        from diffusers import FluxPipeline
        from rapidocr_onnxruntime import RapidOCR

        t0 = time.time()
        self.pipe = FluxPipeline.from_pretrained(MODEL, revision=REVISION, torch_dtype=torch.bfloat16).to("cuda")
        self.ocr = RapidOCR()
        self.loaded = round(time.time() - t0, 1)
        print(f"loaded in {self.loaded}s")

    def read(self, img):
        import cv2
        import numpy as np

        im = cv2.cvtColor(np.array(img.convert("RGB")), cv2.COLOR_RGB2BGR)
        ys, xs = np.where(im.max(axis=2) > 70)
        if len(xs):
            im = im[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        h, w = im.shape[:2]
        s = min(1.0, 240 / h, 900 / w)
        if s < 1:
            im = cv2.resize(im, (max(1, round(w * s)), max(1, round(h * s))), interpolation=cv2.INTER_AREA)
        h, w = im.shape[:2]
        if h < 480:
            im = cv2.resize(im, (round(w * 480 / h), 480), interpolation=cv2.INTER_CUBIC)
        im = cv2.copyMakeBorder(im, 40, 40, 40, 40, cv2.BORDER_CONSTANT, value=GROUND)
        res, _ = self.ocr(im)
        items = sorted(res or [], key=lambda r: (round(min(p[1] for p in r[0]) / 40), min(p[0] for p in r[0])))
        words = [self.words_by_gaps(im, box, text) for box, text, _ in items]
        return {"text": " ".join(w for w in words if w), "boxes": len(items), "scores": [round(float(r[2]), 2) for r in items]}

    def words_by_gaps(self, im, box, text):
        """A line read again word by word where the lettering itself shows a word-sized gap. The reader joins what it
        sees into words, so a logo drawn "DU CT" read as "DUCT" and passed (2026-11-11); read piece by piece it is
        "DU CT" and fails. A space the reader dropped ("MOBILEDETAILING") comes back the same way."""
        import cv2
        import numpy as np

        xs, ys = [p[0] for p in box], [p[1] for p in box]
        crop = im[max(0, int(min(ys))) : int(max(ys)) + 1, max(0, int(min(xs))) : int(max(xs)) + 1]
        if crop.size == 0:
            return text
        ink = crop.max(axis=2) > 70
        cols = ink.sum(axis=0) >= 2  # columns holding lettering
        runs, i, W = [], 0, len(cols)
        while i < W:
            if not cols[i]:
                i += 1
                continue
            j = i
            while j < W and cols[j]:
                j += 1
            rows = np.where(ink[:, i:j].any(axis=1))[0]
            runs.append([i, j, int(rows.max() - rows.min() + 1) if len(rows) else 0])
            i = j
        if len(runs) < 3:
            return text
        tall = max(r[2] for r in runs)
        while len(runs) > 1 and runs[0][2] < 0.4 * tall:  # a dash or dot before the first letter
            runs.pop(0)
        while len(runs) > 1 and runs[-1][2] < 0.4 * tall:
            runs.pop()
        gaps = [runs[k + 1][0] - runs[k][1] for k in range(len(runs) - 1)]
        # measured 2026-11-11 on 82 correctly read words in 79 logos: inside a word, no gap was more than 2.9 times the
        # word's other gaps (spaced-out capitals included); the "DU CT" gap was 5.8 times. Its share of the letter height
        # says nothing (spaced-out words run to 1.6), so that only keeps hairline gaps out
        cuts = [k for k, g in enumerate(gaps) if len(gaps) >= 2 and g >= 4 * max(float(np.median(gaps[:k] + gaps[k + 1 :])), 1.0)
                and g >= 0.15 * tall]
        if not cuts:
            return text
        words, start = [], runs[0][0]
        for k in cuts + [len(runs) - 1]:
            piece = crop[:, max(0, start - 4) : min(W, runs[k][1] + 4)]
            piece = cv2.copyMakeBorder(piece, 8, 8, 16, 16, cv2.BORDER_CONSTANT, value=GROUND)
            r, _ = self.ocr(piece, use_det=False, use_cls=False, use_rec=True)
            if r and str(r[0][0]).strip():
                words.append(str(r[0][0]).strip())
            if k < len(runs) - 1:
                start = runs[k + 1][0]
        return " ".join(words)

    # the same drawing for a caller signed in to this Modal workspace (tests from the command line); the web address
    # below is what the build bot calls, with its proxy token
    @modal.method()
    def run(self, req: dict):
        return self.draw_one(req)

    @modal.fastapi_endpoint(method="POST", requires_proxy_auth=True)
    def draw(self, req: dict):
        return self.draw_one(req)

    def draw_one(self, req):
        import torch

        prompt = str(req.get("prompt") or "")[:2000]
        if not prompt:
            return {"error": "no prompt"}
        size = lambda v: max(256, min(1440, int(v or 1024) // 16 * 16))
        w, h = size(req.get("width")), size(req.get("height"))
        seed = random.randrange(2**31)
        t0 = time.time()
        img = self.pipe(prompt, width=w, height=h, num_inference_steps=4, guidance_scale=0.0, max_sequence_length=256,
                        generator=torch.Generator("cuda").manual_seed(seed)).images[0]
        out = {"seed": seed, "draw_ms": int((time.time() - t0) * 1000), "loaded_s": self.loaded}
        if req.get("read"):
            t1 = time.time()
            out.update(self.read(img))
            out["read_ms"] = int((time.time() - t1) * 1000)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        out["image"] = base64.b64encode(buf.getvalue()).decode()
        return out

    @modal.fastapi_endpoint(method="GET", requires_proxy_auth=True)
    def warm(self):
        return {"ok": True, "loaded_s": self.loaded}
