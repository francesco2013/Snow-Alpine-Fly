"""Shared helpers for the Snow Alpine Fly Blender asset pipeline.

Every render in this folder goes through :func:`setup_cycles_gpu`, which
prefers OptiX and falls back to CUDA.  A render that cannot get a GPU device
raises instead of silently running on the CPU.
"""
from __future__ import annotations

import json
import math
import os
import time

import bpy
import numpy as np


ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def log(*parts):
    print("[alpine]", *parts, flush=True)


def ensure_dir(path):
    os.makedirs(path, exist_ok=True)
    return path


def setup_cycles_gpu(samples=128, resolution=(2048, 2048), denoise=True, threads=None):
    """Configure Cycles on the fastest available NVIDIA device before rendering."""
    prefs = bpy.context.preferences.addons["cycles"].preferences
    chosen = None
    for device_type in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = device_type
            prefs.get_devices()
            devices = [d for d in prefs.devices if d.type == device_type]
            if devices:
                for device in prefs.devices:
                    device.use = device.type == device_type
                chosen = device_type
                break
        except Exception as exc:  # HIP/ONEAPI failures are expected on this box
            log("device type", device_type, "unavailable:", exc)

    if chosen is None:
        raise RuntimeError("No OptiX or CUDA device found; refusing to render on CPU")

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = denoise
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    if threads is not None:
        scene.render.threads_mode = "FIXED"
        scene.render.threads = threads
    scene.render.resolution_x, scene.render.resolution_y = resolution
    scene.render.resolution_percentage = 100

    enabled = [(d.name, d.type, d.use) for d in prefs.devices if d.use]
    log(
        "CYCLES GPU",
        "compute_device_type=" + prefs.compute_device_type,
        "scene.cycles.device=" + scene.cycles.device,
        "enabled=" + repr(enabled),
        "samples=" + str(samples),
    )
    print(
        "CYCLES_GPU_PROOF "
        + json.dumps(
            {
                "compute_device_type": prefs.compute_device_type,
                "scene_device": scene.cycles.device,
                "enabled": enabled,
                "samples": samples,
            }
        ),
        flush=True,
    )
    return chosen


def render_still(path, samples=128, resolution=(2048, 2048), denoise=True):
    """Render the current scene to *path* on the GPU and report timing."""
    setup_cycles_gpu(samples=samples, resolution=resolution, denoise=denoise)
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.filepath = path
    ensure_dir(os.path.dirname(path))
    start = time.time()
    bpy.ops.render.render(write_still=True)
    log("RENDERED", path, "seconds=" + str(round(time.time() - start, 2)))


def save_rgba_png(path, rgba):
    """Save a HxWx4 uint8 array (row 0 at the bottom, Blender order) as PNG."""
    rgba = np.ascontiguousarray(rgba[::-1])
    height, width = rgba.shape[:2]
    image = bpy.data.images.new(os.path.basename(path), width, height, alpha=True)
    image.pixels.foreach_set((rgba.astype(np.float32) / 255.0).ravel())
    image.filepath_raw = path
    image.file_format = "PNG"
    ensure_dir(os.path.dirname(path))
    image.save()
    bpy.data.images.remove(image)
    log("WROTE", path, width, "x", height)


def save_jpg(path, rgb, quality=90):
    """Save a HxWx3 uint8 array (row 0 at the bottom) as a JPEG."""
    rgb = np.ascontiguousarray(rgb[::-1])
    height, width = rgb.shape[:2]
    image = bpy.data.images.new(os.path.basename(path), width, height, alpha=False)
    rgba = np.ones((height, width, 4), dtype=np.float32)
    rgba[..., :3] = rgb.astype(np.float32) / 255.0
    image.pixels.foreach_set(rgba.ravel())
    image.filepath_raw = path
    image.file_format = "JPEG"
    image.save(quality=quality)
    bpy.data.images.remove(image)
    log("WROTE", path, width, "x", height)


def srgb_to_linear(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(x):
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.maximum(x, 0) ** (1 / 2.4) - 0.055)


def normal_from_height(height, strength=1.0, wrap=True):
    """Tangent-space normal map (OpenGL, +Y up) from a tileable height field."""
    dx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    dy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    if not wrap:
        dx[:, 0] = 0
        dx[:, -1] = 0
        dy[0, :] = 0
        dy[-1, :] = 0
    nx = -dx * strength
    ny = dy * strength
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + 1.0)
    out = np.empty(height.shape + (3,), dtype=np.float32)
    out[..., 0] = nx * inv * 0.5 + 0.5
    out[..., 1] = ny * inv * 0.5 + 0.5
    out[..., 2] = inv * 0.5 + 0.5
    return out


def periodic_noise(size, period, seed, octaves=1, lacunarity=2, gain=0.5):
    """Tileable value noise, returns a size x size float32 field in [0, 1]."""
    rng = np.random.default_rng(seed)
    total = np.zeros((size, size), dtype=np.float32)
    amplitude = 1.0
    norm = 0.0
    for _ in range(octaves):
        grid = rng.random((period, period)).astype(np.float32)
        coords = (np.arange(size, dtype=np.float32) * period / size)
        i0 = np.floor(coords).astype(np.int32) % period
        i1 = (i0 + 1) % period
        t = coords - np.floor(coords)
        t = t * t * (3 - 2 * t)
        a = grid[i0][:, i0]
        b = grid[i1][:, i0]
        c = grid[i0][:, i1]
        d = grid[i1][:, i1]
        tx = t[:, None]
        ty = t[None, :]
        layer = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty
        total += layer * amplitude
        norm += amplitude
        amplitude *= gain
        period *= lacunarity
    return total / norm


def fbm(size, base_period, seed, octaves=6, gain=0.5):
    result = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    period = base_period
    for octave in range(octaves):
        result += periodic_noise(size, period, seed + octave * 101, 1) * amp
        norm += amp
        amp *= gain
        period *= 2
    return result / norm


def aniso_coords(size, stretch_x=1.0, stretch_y=1.0):
    """Return a sampling helper that keeps a tileable field tileable."""
    x = np.arange(size, dtype=np.float32) / size
    y = np.arange(size, dtype=np.float32) / size
    return x, y


def save_manifest(path, data):
    ensure_dir(os.path.dirname(path))
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def look_at(obj, target):
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def add_snow_ground(size=200.0, color=(0.82, 0.88, 0.95, 1.0)):
    bpy.ops.mesh.primitive_plane_add(size=size)
    ground = bpy.context.object
    material = bpy.data.materials.new("PipelineSnow")
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = 0.85
    ground.data.materials.append(material)
    return ground
