"""Local, fixed-vocabulary CLIP. Input is a stream of 224x224 RGB frames, never URLs."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
import onnxruntime as ort


SPEC = Path(__file__).with_name("clip.json").read_bytes()
CONFIG = json.loads(SPEC)
PROMPTS = {**CONFIG["category"], **CONFIG["subject"], **CONFIG["detail"]}
VECTORS = "prompts-" + hashlib.sha256(SPEC).hexdigest()[:16] + ".npy"
STD = np.array([.26862954, .26130258, .27577711], dtype=np.float32)
MEAN = np.array([.48145466, .45782750, .40821073], dtype=np.float32)
FRAME_SIZE = 224 * 224 * 3


def checked(root, name):
    file = root / Path(name).name
    with file.open("rb") as raw:
        digest = hashlib.file_digest(raw, "sha256").hexdigest()
    if digest != CONFIG["sha256"][name]:
        raise ValueError("Invalid model digest")
    return str(file)


def encoder(root, kind):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    opts.enable_cpu_mem_arena = False
    opts.enable_mem_pattern = False
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    return ort.InferenceSession(checked(root, f"onnx/{kind}_model_quantized.onnx"),
                                sess_options=opts, providers=["CPUExecutionProvider"])


def unit(value):
    length = np.linalg.norm(value)
    if not np.isfinite(length) or length <= 0:
        raise ValueError("Invalid embedding")
    return value / length


def prepare(root):
    # Only the build machine needs a text encoder. Use the EOT token, no
    # padding, so the CLIP model pools the last token of each individual prompt.
    from tokenizers import Tokenizer
    text = encoder(root, "text")
    tokenizer = Tokenizer.from_file(checked(root, "tokenizer.json"))
    tokenizer.no_padding()
    vectors = []
    for examples in PROMPTS.values():
        features = []
        for prompt in examples:
            ids = tokenizer.encode(prompt).ids
            if ids[0] != 49406 or ids[-1] != 49407 or len(ids) > 77:
                raise ValueError("Invalid prompt")
            out = text.run(["text_embeds"], {"input_ids": np.array([ids], dtype=np.int64)})[0][0]
            features.append(unit(out))
        vectors.append(unit(np.mean(features, axis=0)))
    np.save(root / VECTORS, np.stack(vectors), allow_pickle=False)
    print(VECTORS)


def serve(root):
    vectors = np.load(root / VECTORS, allow_pickle=False)
    if vectors.shape != (len(PROMPTS), 512) or not np.isfinite(vectors).all():
        raise ValueError("Invalid prompt matrix")
    image = encoder(root, "vision")
    while True:
        frame = sys.stdin.buffer.read(FRAME_SIZE)
        if not frame:
            break
        if len(frame) != FRAME_SIZE:
            raise ValueError("Truncated frame")
        pixels = np.frombuffer(frame, dtype=np.uint8).reshape(224, 224, 3)
        normalized = (pixels.astype(np.float32) / 255.0 - MEAN) / STD
        data = np.ascontiguousarray(normalized.transpose(2, 0, 1)[None])
        feature = image.run(["image_embeds"], {"pixel_values": data})[0][0]
        scores = vectors @ unit(feature)
        print(json.dumps({name: round(float(scores[i]), 6) for i, name in enumerate(PROMPTS)},
                         allow_nan=False), flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--models", required=True, type=Path)
    cli.add_argument("--prepare", action="store_true")
    args = cli.parse_args()
    (prepare if args.prepare else serve)(args.models)
