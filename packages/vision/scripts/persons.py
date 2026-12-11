# Person boxes for real-footage.ts: the browser's detector (MediaPipe ObjectDetector,
# EfficientDet-Lite0, person only, score >= 0.25, max 16) run on every other frame of the
# 640-wide analysis frame, plus the second pass on the engine's far ROI (crop drawn into
# a 640x360 canvas), as src/ui/pipeline.ts does. Output frames by index k.
#   persons.py video model.tflite out.json [roi x,y,w,h] [seconds]
import json, subprocess, sys
import numpy as np, cv2
import mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions

video, model, out = sys.argv[1:4]
roi = [int(v) for v in sys.argv[4].split(",")] if len(sys.argv) > 4 and sys.argv[4] not in ("", "-") else None
secs = float(sys.argv[5]) if len(sys.argv) > 5 else 0
info = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:stream_side_data=rotation", "-of", "json", video]))["streams"][0]
w, h = info["width"], info["height"]
rot = any(abs(s.get("rotation", 0)) % 180 == 90 for s in info.get("side_data_list", []))
if rot: w, h = h, w
aw = 640; ah = round(h / w * aw)
det = vision.ObjectDetector.create_from_options(vision.ObjectDetectorOptions(
    base_options=BaseOptions(model_asset_path=model), running_mode=vision.RunningMode.IMAGE,
    category_allowlist=["person"], score_threshold=0.25, max_results=16))
def detect(rgb):
    r = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    return [{"box": [d.bounding_box.origin_x, d.bounding_box.origin_y, d.bounding_box.width, d.bounding_box.height], "score": d.categories[0].score if d.categories else 0} for d in r.detections]
args = ["ffmpeg", "-v", "error", "-i", video, "-an", "-vf", f"scale={aw}:{ah}", "-fps_mode", "passthrough", "-pix_fmt", "rgb24", "-f", "rawvideo"]
if secs: args += ["-t", str(secs)]
p = subprocess.Popen(args + ["pipe:1"], stdout=subprocess.PIPE)
size = aw * ah * 3; k = 0; frames = []
while True:
    b = p.stdout.read(size)
    if len(b) < size: break
    if k % 2 == 0:
        img = np.frombuffer(b, np.uint8).reshape(ah, aw, 3)
        f = {"k": k, "full": detect(img)}
        if roi:
            x, y, rw, rh = roi
            f["far"] = detect(cv2.resize(img[y:y + rh, x:x + rw], (640, 360), interpolation=cv2.INTER_LINEAR))
        frames.append(f)
    k += 1
json.dump({"roi": roi, "crop": [640, 360], "frames": frames}, open(out, "w"))
print(f"{video}: {k} frames, {len(frames)} detector frames, {sum(len(f['full']) for f in frames) / max(1, len(frames)):.1f} people/frame, far pass {'on' if roi else 'off'}")
