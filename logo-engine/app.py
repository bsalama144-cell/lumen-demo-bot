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


@app.cls(gpu=["L40S", "A100-80GB"], scaledown_window=15, timeout=300, max_containers=1)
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
        im = cv2.copyMakeBorder(im, 40, 40, 40, 40, cv2.BORDER_CONSTANT, value=(24, 19, 15))
        res, _ = self.ocr(im)
        items = sorted(res or [], key=lambda r: (round(min(p[1] for p in r[0]) / 40), min(p[0] for p in r[0])))
        return {"text": " ".join(r[1] for r in items), "boxes": len(items), "scores": [round(float(r[2]), 2) for r in items]}

    @modal.fastapi_endpoint(method="POST", requires_proxy_auth=True)
    def draw(self, req: dict):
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
