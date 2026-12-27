#!/usr/bin/env python3
"""Apply procedural 2K PBR materials to a system GLB.

Blender 4.x/5.x headless script. Runs without a display:

    blender -b --factory-startup -noaudio --python-exit-code 1 -P \
        scripts/apply_pbr_materials.py -- \
        --input skeletal.glb --out skeletal_pbr.glb --preset bone --tex-size 2048

Preserves all mesh names and z_id/z_name/z_system custom properties.
Generates clean 2048x2048 tileable procedural PBR texture maps (Albedo, Normal,
Roughness) packed into the GLB using Pillow/numpy (or Blender Image pixels).
"""

import argparse
import re
import shutil
import sys
import os
from pathlib import Path

# Try to import Pillow/numpy for texture generation
try:
    from PIL import Image, ImageDraw, ImageFilter, ImageEnhance
    import numpy as np
    HAS_PILLOW = True
except ImportError:
    HAS_PILLOW = False

import bpy
from mathutils import Vector

REPO_ROOT = Path(__file__).resolve().parent.parent


def L(msg):
    print(msg, flush=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for block in (bpy.data.meshes, bpy.data.objects, bpy.data.materials,
                  bpy.data.textures, bpy.data.images, bpy.data.actions,
                  bpy.data.armatures, bpy.data.collections):
        for item in list(block):
            block.remove(item)


def load_glb_meshes(filepath):
    """Import a GLB and return the mesh objects created."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(filepath))
    return [o for o in (set(bpy.data.objects) - before) if o.type == 'MESH']


def read_node_extras(glb_path):
    """Read z_id/z_name/z_system per mesh name from a GLB's JSON chunk."""
    import json, struct
    data = glb_path.read_bytes()
    if data[:4] != b'glTF':
        return {}
    length = struct.unpack('<I', data[8:12])[0]
    idx = 12
    json_chunk = None
    while idx < length:
        clen = struct.unpack('<I', data[idx:idx + 4])[0]
        ctype = data[idx + 4:idx + 8]
        idx += 8
        if ctype == b'JSON':
            json_chunk = data[idx:idx + clen].decode('utf-8')
            break
        idx += clen
    if json_chunk is None:
        return {}
    j = json.loads(json_chunk)
    mesh_name_by_index = {i: m.get('name') for i, m in enumerate(j.get('meshes', []))}
    extras = {}
    for node in j.get('nodes', []):
        mi = node.get('mesh')
        if mi is None:
            continue
        name = mesh_name_by_index.get(mi)
        if name is None:
            continue
        ne = node.get('extras', {})
        pick = {k: ne[k] for k in ('z_id', 'z_name', 'z_system') if k in ne}
        if pick:
            extras[name] = pick
    return extras


def generate_bone_textures(tex_size=2048):
    """Generate bone PBR textures: Albedo, Normal, Roughness.

    Bone: realistic warm ivory cortical bone grain, subtle vascular pores,
    matte-satin roughness (0.48-0.68).
    """
    if not HAS_PILLOW:
        raise RuntimeError("Pillow and numpy required for texture generation. Install with: pip install pillow numpy")
    tex_size = min(int(tex_size), 4096)

    # Albedo: warm ivory with subtle grain
    albedo = Image.new('RGB', (tex_size, tex_size), (220, 205, 185))
    # Add noise for bone grain
    noise = Image.effect_noise((tex_size, tex_size), 64).convert('L')
    noise = noise.resize((tex_size, tex_size), Image.LANCZOS)
    # Add subtle pores
    pores = Image.effect_noise((tex_size // 4, tex_size // 4), 128).resize((tex_size, tex_size), Image.NEAREST)
    pores = pores.filter(ImageFilter.GaussianBlur(1))

    # Convert to numpy for efficient blending
    albedo_np = np.array(albedo, dtype=np.float32) / 255.0
    noise_np = np.array(noise, dtype=np.float32) / 255.0
    pores_np = np.array(pores, dtype=np.float32) / 255.0

    # Apply subtle grain variation
    grain_strength = 0.08
    albedo_np *= (1.0 + (noise_np - 0.5) * 2.0 * grain_strength)[:, :, np.newaxis]
    # Add pores
    pore_strength = 0.03
    albedo_np *= (1.0 - pores_np[:, :, np.newaxis] * pore_strength)

    albedo_np = np.clip(albedo_np, 0, 1)
    albedo = Image.fromarray((albedo_np * 255).astype(np.uint8))

    # Normal map: flat with subtle surface detail
    # Add height detail from noise
    height = noise_np
    # Convert height to normal (sobel-like)
    h = height
    dx = np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)
    dy = np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)
    dz = np.ones_like(h) * 2.0
    length = np.sqrt(dx*dx + dy*dy + dz*dz)
    nx = (dx / length * 0.5 + 0.5) * 255
    ny = (dy / length * 0.5 + 0.5) * 255
    nz = (dz / length * 0.5 + 0.5) * 255
    normal_np = np.stack([nx, ny, nz], axis=2).astype(np.uint8)
    normal = Image.fromarray(normal_np, 'RGB')

    # Roughness: matte-satin 0.48-0.68
    roughness_base = 0.58
    roughness_var = 0.10
    roughness_np = np.full((tex_size, tex_size), roughness_base, dtype=np.float32)
    roughness_np += (noise_np - 0.5) * 2.0 * roughness_var
    roughness_np = np.clip(roughness_np, 0.48, 0.68)
    roughness = Image.fromarray((roughness_np * 255).astype(np.uint8), 'L')

    return albedo, normal, roughness


def generate_ligament_textures(tex_size=2048):
    """Generate ligament PBR textures: Albedo, Normal, Roughness.

    Ligament: realistic pearlescent off-white fibrous collagen striations,
    subtle sheen roughness (0.38-0.58).
    """
    if not HAS_PILLOW:
        raise RuntimeError("Pillow and numpy required for texture generation. Install with: pip install pillow numpy")
    tex_size = min(int(tex_size), 4096)

    # Albedo: pearlescent off-white
    albedo = Image.new('RGB', (tex_size, tex_size), (235, 230, 220))
    # Add fibrous striations (directional noise)
    # Create directional noise by stretching
    stripe_noise = Image.effect_noise((tex_size, tex_size // 8), 64).resize((tex_size, tex_size), Image.NEAREST)
    stripe_noise = stripe_noise.filter(ImageFilter.GaussianBlur((1, 8)))

    albedo_np = np.array(albedo, dtype=np.float32) / 255.0
    stripe_np = np.array(stripe_noise, dtype=np.float32) / 255.0

    # Apply striations
    stripe_strength = 0.05
    albedo_np *= (1.0 + (stripe_np - 0.5) * 2.0 * stripe_strength)[:, :, np.newaxis]

    # Add subtle pearlescent shift
    pearl = np.sin(np.linspace(0, 4*np.pi, tex_size)) * 0.02
    albedo_np += pearl[np.newaxis, :, np.newaxis]

    albedo_np = np.clip(albedo_np, 0, 1)
    albedo = Image.fromarray((albedo_np * 255).astype(np.uint8))

    # Normal map: subtle fibrous direction
    h = stripe_np
    dx = np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)
    dy = np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)
    dz = np.ones_like(h) * 3.0  # flatter normals for ligament
    length = np.sqrt(dx*dx + dy*dy + dz*dz)
    nx = (dx / length * 0.5 + 0.5) * 255
    ny = (dy / length * 0.5 + 0.5) * 255
    nz = (dz / length * 0.5 + 0.5) * 255
    normal_np = np.stack([nx, ny, nz], axis=2).astype(np.uint8)
    normal = Image.fromarray(normal_np, 'RGB')

    # Roughness: subtle sheen 0.38-0.58
    roughness_base = 0.48
    roughness_var = 0.10
    roughness_np = np.full((tex_size, tex_size), roughness_base, dtype=np.float32)
    roughness_np += (stripe_np - 0.5) * 2.0 * roughness_var
    roughness_np = np.clip(roughness_np, 0.38, 0.58)
    roughness = Image.fromarray((roughness_np * 255).astype(np.uint8), 'L')

    return albedo, normal, roughness



# Realistic 4K tissue PBR presets (Albedo + Normal + Roughness).
TISSUE_PRESETS = {
    'muscle': {
        'base': (0.44, 0.15, 0.13),
        'macro_cells': 14, 'micro_cells': 120,
        'striation_cells': (160, 6),
        'macro_var': 0.12, 'micro_var': 0.08, 'streak_var': 0.16,
        'speckle': 0.06, 'speckle_color': (0.62, 0.30, 0.26), 'speckle_thresh': 0.64,
        'rough': (0.34, 0.56),
        'h_macro': 0.15, 'h_micro': 0.30, 'h_streak': 0.55,
        'normal_dz': 1.4, 'seed': 1101,
    },
    'artery': {
        'base': (0.48, 0.055, 0.07),
        'macro_cells': 16, 'micro_cells': 110,
        'wave_periods': 18, 'wave_var': 0.06, 'h_wave': 0.25,
        'macro_var': 0.10, 'micro_var': 0.05, 'streak_var': 0.04,
        'striation_cells': (20, 140),
        'speckle': 0.04, 'speckle_color': (0.64, 0.12, 0.14), 'speckle_thresh': 0.66,
        'rough': (0.26, 0.44),
        'h_macro': 0.15, 'h_micro': 0.20, 'h_streak': 0.15,
        'normal_dz': 1.2, 'seed': 1202,
    },
    'vein': {
        'base': (0.14, 0.13, 0.34),
        'macro_cells': 13, 'micro_cells': 90,
        'wave_periods': 10, 'wave_var': 0.05, 'h_wave': 0.20,
        'macro_var': 0.14, 'micro_var': 0.05, 'streak_var': 0.05,
        'striation_cells': (16, 120),
        'speckle': 0.05, 'speckle_color': (0.24, 0.20, 0.46), 'speckle_thresh': 0.64,
        'rough': (0.30, 0.50),
        'h_macro': 0.15, 'h_micro': 0.20, 'h_streak': 0.15,
        'normal_dz': 1.3, 'seed': 1303,
    },
    'nerve': {
        'base': (0.78, 0.64, 0.32),
        'macro_cells': 12, 'micro_cells': 110,
        'striation_cells': (140, 5),
        'macro_var': 0.08, 'micro_var': 0.05, 'streak_var': 0.18,
        'speckle': 0.03, 'speckle_color': (0.90, 0.78, 0.45), 'speckle_thresh': 0.68,
        'rough': (0.40, 0.60),
        'h_macro': 0.12, 'h_micro': 0.25, 'h_streak': 0.60,
        'normal_dz': 1.5, 'seed': 1404,
    },
    'lymph': {
        'base': (0.76, 0.66, 0.42),
        'macro_cells': 9, 'micro_cells': 60,
        'macro_var': 0.10, 'micro_var': 0.04, 'streak_var': 0.02,
        'speckle': 0.04, 'speckle_color': (0.84, 0.76, 0.52), 'speckle_thresh': 0.66,
        'rough': (0.22, 0.40),
        'h_macro': 0.45, 'h_micro': 0.20,
        'normal_dz': 2.2, 'seed': 1505,
    },
    'organ': {
        'base': (0.56, 0.20, 0.19),
        'macro_cells': 18, 'micro_cells': 90,
        'macro_var': 0.18, 'micro_var': 0.09, 'streak_var': 0.03,
        'speckle': 0.12, 'speckle_color': (0.42, 0.11, 0.13), 'speckle_thresh': 0.60,
        'rough': (0.20, 0.40),
        'h_macro': 0.40, 'h_micro': 0.35,
        'normal_dz': 1.3, 'seed': 1606,
    },
    'brain': {
        'base': (0.80, 0.60, 0.54),
        'macro_cells': 12, 'micro_cells': 70,
        'ridges': 14, 'ridge_dark': 0.18, 'ridge_var': 0.08,
        'macro_var': 0.08, 'micro_var': 0.04, 'streak_var': 0.02,
        'speckle': 0.03, 'speckle_color': (0.88, 0.70, 0.64), 'speckle_thresh': 0.67,
        'rough': (0.24, 0.44),
        'h_macro': 0.15, 'h_micro': 0.18, 'h_ridge': 0.60,
        'normal_dz': 1.1, 'seed': 1707,
    },
}


def _smooth_noise(tex_size, cells, seed):
    rng = np.random.default_rng(seed)
    c = max(2, int(cells))
    small = rng.random((c, c)).astype(np.float32)
    img = Image.fromarray((small * 255).astype(np.uint8), 'L').resize(
        (tex_size, tex_size), Image.BICUBIC)
    return np.asarray(img, dtype=np.float32) / 255.0


def _stretched_noise(tex_size, cells_x, cells_y, seed):
    rng = np.random.default_rng(seed)
    cx = max(2, int(cells_x))
    cy = max(2, int(cells_y))
    small = rng.random((cy, cx)).astype(np.float32)
    img = Image.fromarray((small * 255).astype(np.uint8), 'L').resize(
        (tex_size, tex_size), Image.BICUBIC)
    return np.asarray(img, dtype=np.float32) / 255.0


def _normal_from_height(height, dz_strength=1.8):
    h = height.astype(np.float32)
    dx = np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)
    dy = np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)
    dz = np.full_like(h, float(dz_strength))
    length = np.sqrt(dx * dx + dy * dy + dz * dz) + 1e-8
    nx = (dx / length * 0.5 + 0.5) * 255.0
    ny = (dy / length * 0.5 + 0.5) * 255.0
    nz = (dz / length * 0.5 + 0.5) * 255.0
    return Image.fromarray(np.stack([nx, ny, nz], axis=2).astype(np.uint8), 'RGB')


def generate_tissue_textures(preset, tex_size=4096):
    """Generate a realistic 4K tissue PBR set: Albedo, Normal, Roughness."""
    if not HAS_PILLOW:
        raise RuntimeError("Pillow and numpy required for texture generation. Install with: pip install pillow numpy")
    spec = TISSUE_PRESETS[preset]
    S = min(int(tex_size), 4096)
    seed = spec.get('seed', 1000)

    base = np.asarray(spec['base'], dtype=np.float32)
    macro = _smooth_noise(S, spec.get('macro_cells', 12), seed)
    micro = _smooth_noise(S, spec.get('micro_cells', 80), seed + 1)

    streak = None
    if spec.get('striation_cells'):
        sx, sy = spec['striation_cells']
        streak = _stretched_noise(S, sx, sy, seed + 2)

    ridge = None
    if spec.get('ridges'):
        rc = int(spec['ridges'])
        r1 = _smooth_noise(S, rc, seed + 3)
        r2 = _smooth_noise(S, max(2, int(rc * 1.7)), seed + 4)
        ridge = 0.65 * (1.0 - np.abs(2.0 * r1 - 1.0)) + 0.35 * (1.0 - np.abs(2.0 * r2 - 1.0))

    wave = None
    if spec.get('wave_periods'):
        t = np.linspace(0.0, 2.0 * np.pi * spec['wave_periods'], S, dtype=np.float32)
        wave = (np.sin(t)[:, None] * 0.5 + 0.5) * (0.65 + 0.35 * macro)

    var = np.ones((S, S), dtype=np.float32)
    var += (macro - 0.5) * 2.0 * spec.get('macro_var', 0.10)
    var += (micro - 0.5) * 2.0 * spec.get('micro_var', 0.05)
    if streak is not None:
        var += (streak - 0.5) * 2.0 * spec.get('streak_var', 0.08)
    if wave is not None:
        var += (wave - 0.5) * 2.0 * spec.get('wave_var', 0.05)
    if ridge is not None:
        var -= (1.0 - ridge) * spec.get('ridge_dark', 0.16)
        var += (ridge - 0.5) * 2.0 * spec.get('ridge_var', 0.06)

    albedo = np.clip(base[None, None, :] * var[:, :, None], 0.0, 1.0)

    if spec.get('speckle', 0.0) > 0.0:
        sp = _smooth_noise(S, 220, seed + 5)
        thr = spec.get('speckle_thresh', 0.65)
        mask = np.clip((sp - thr) / 0.12, 0.0, 1.0)
        amt = spec['speckle'] * mask[:, :, None]
        tint = np.asarray(spec.get('speckle_color', tuple(base * 0.7)), dtype=np.float32)
        albedo = albedo * (1.0 - amt) + tint[None, None, :] * amt
        del sp, mask, amt

    albedo_img = Image.fromarray((np.clip(albedo, 0.0, 1.0) * 255.0).astype(np.uint8), 'RGB')
    del albedo

    height = spec.get('h_macro', 0.2) * macro + spec.get('h_micro', 0.25) * micro
    if streak is not None:
        height = height + spec.get('h_streak', 0.35) * streak
    if ridge is not None:
        height = height + spec.get('h_ridge', 0.5) * ridge
    if wave is not None:
        height = height + spec.get('h_wave', 0.2) * wave

    normal_img = _normal_from_height(height, spec.get('normal_dz', 1.5))

    rlo, rhi = spec['rough']
    rbase = 0.5 * (rlo + rhi)
    rvar = 0.5 * (rhi - rlo)
    rough = np.full((S, S), rbase, dtype=np.float32)
    rough += (macro - 0.5) * 2.0 * rvar * 0.75
    rough += (micro - 0.5) * 2.0 * rvar * 0.40
    if streak is not None:
        rough += (streak - 0.5) * 2.0 * rvar * 0.25
    if wave is not None:
        rough += (wave - 0.5) * 2.0 * rvar * 0.25
    if ridge is not None:
        rough -= (1.0 - ridge) * rvar * 0.30
    rough = np.clip(rough, rlo, rhi)
    roughness_img = Image.fromarray((rough * 255.0).astype(np.uint8), 'L')

    return albedo_img, normal_img, roughness_img


def _set_bsdf_input(node, name, value):
    aliases = {
        'Specular': 'Specular IOR Level',
        'Clearcoat': 'Coat Weight',
        'Subsurface': 'Subsurface Weight',
        'Transmission': 'Transmission Weight',
        'Sheen': 'Sheen Weight',
        'Emission': 'Emission Color',
    }
    inp = node.inputs.get(aliases.get(name, name)) or node.inputs.get(name)
    if inp is not None:
        inp.default_value = value

def create_pbr_material(name, preset, tex_size=2048):
    """Create a Principled BSDF material with procedural PBR textures."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links

    # Clear default nodes
    for node in nodes:
        nodes.remove(node)

    # Create output and principled BSDF
    output = nodes.new('ShaderNodeOutputMaterial')
    output.location = (400, 0)
    principled = nodes.new('ShaderNodeBsdfPrincipled')
    principled.location = (0, 0)
    links.new(principled.outputs['BSDF'], output.inputs['Surface'])

    # Generate textures
    tex_size = min(int(tex_size), 4096)
    if preset == 'bone':
        albedo_img, normal_img, roughness_img = generate_bone_textures(tex_size)
    elif preset == 'ligament':
        albedo_img, normal_img, roughness_img = generate_ligament_textures(tex_size)
    elif preset in TISSUE_PRESETS:
        albedo_img, normal_img, roughness_img = generate_tissue_textures(preset, tex_size)
    else:
        raise ValueError(f"Unknown preset: {preset}")

    # Save images to Blender
    def save_image(pil_img, img_name, colorspace='sRGB'):
        if isinstance(pil_img, Image.Image):
            w, h = pil_img.size
            mode = pil_img.mode
            if mode == 'L':
                arr = np.asarray(pil_img, dtype=np.float32) / 255.0
                rgba = np.stack([arr, arr, arr, np.ones_like(arr)], axis=2)
            elif mode == 'RGB':
                arr = np.asarray(pil_img, dtype=np.float32) / 255.0
                rgba = np.concatenate(
                    [arr, np.ones((h, w, 1), dtype=np.float32)], axis=2)
            else:
                rgba = np.asarray(pil_img.convert('RGBA'), dtype=np.float32) / 255.0

            bpy_img = bpy.data.images.new(img_name, width=w, height=h, alpha=False)
            bpy_img.colorspace_settings.name = colorspace
            flat = rgba.ravel()
            try:
                bpy_img.pixels.foreach_set(flat)
            except Exception:
                bpy_img.pixels = flat.tolist()
            return bpy_img
        return None

    albedo_bpy = save_image(albedo_img, f"{name}_Albedo", 'sRGB')
    normal_bpy = save_image(normal_img, f"{name}_Normal", 'Non-Color')
    roughness_bpy = save_image(roughness_img, f"{name}_Roughness", 'Non-Color')

    # Create texture nodes
    tex_albedo = nodes.new('ShaderNodeTexImage')
    tex_albedo.location = (-400, 200)
    tex_albedo.image = albedo_bpy
    tex_albedo.interpolation = 'Linear'

    tex_normal = nodes.new('ShaderNodeTexImage')
    tex_normal.location = (-400, 0)
    tex_normal.image = normal_bpy
    tex_normal.interpolation = 'Linear'

    tex_roughness = nodes.new('ShaderNodeTexImage')
    tex_roughness.location = (-400, -200)
    tex_roughness.image = roughness_bpy
    tex_roughness.interpolation = 'Linear'

    # Normal map node
    normal_map = nodes.new('ShaderNodeNormalMap')
    normal_map.location = (-150, 0)
    normal_map.space = 'TANGENT'

    # Connect
    links.new(tex_albedo.outputs['Color'], principled.inputs['Base Color'])
    links.new(tex_roughness.outputs['Color'], principled.inputs['Roughness'])
    links.new(tex_normal.outputs['Color'], normal_map.inputs['Color'])
    links.new(normal_map.outputs['Normal'], principled.inputs['Normal'])

    # Set principled params
    _set_bsdf_input(principled, 'Metallic', 0.0)
    spec_map = {
        'bone': 0.40, 'ligament': 0.30, 'muscle': 0.35, 'artery': 0.50,
        'vein': 0.45, 'nerve': 0.30, 'lymph': 0.50, 'organ': 0.55, 'brain': 0.52,
    }
    spec_in = principled.inputs.get('Specular IOR Level') or principled.inputs.get('Specular')
    if spec_in: spec_in.default_value = spec_map.get(preset, 0.30)
    _set_bsdf_input(principled, 'Clearcoat', 0.0)
    if preset in ('artery', 'vein', 'lymph', 'organ', 'brain'):
        _set_bsdf_input(principled, 'Clearcoat', 0.12)

    return mat


def ensure_uv_map(ob):
    """Ensure object has a UV map; create box projection if missing."""
    me = ob.data
    if me.uv_layers:
        return  # Already has UV

    L(f"  Creating box UV for {ob.name}...")
    # Enter edit mode and create box projection UV
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=1.0)
    bpy.ops.object.mode_set(mode='OBJECT')


USE_DRACO = True


def export_glb(objs, out_path):
    """Export mesh objects as GLB with Draco + WebP."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)

    if not objs:
        L(f"  WARNING: No objects to export to {out_path}")
        bpy.ops.export_scene.gltf(
            filepath=str(out_path),
            export_format='GLB',
            export_draco_mesh_compression_enable=USE_DRACO,
            export_draco_mesh_compression_level=6,
            export_image_format='WEBP',
            export_image_quality=88,
            export_extras=True,
            export_yup=True,
        )
        return

    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format='GLB',
        use_selection=True,
        export_draco_mesh_compression_enable=USE_DRACO,
        export_draco_mesh_compression_level=6,
        export_image_format='WEBP',
        export_image_quality=88,
        export_extras=True,
        export_yup=True,
    )
    L(f"  Exported {len(objs)} objects to {out_path}")



TOOTH_RE = re.compile(
    r"\b(tooth|teeth|enamel|dentin|dentine|dental|incisor|canine|premolar|molar|wisdom)\b",
    re.IGNORECASE,
)

def is_tooth_object(ob, ex=None):
    names = [ob.name or "", getattr(ob.data, "name", "") or ""]
    if ex:
        for field in ("z_name", "z_id"):
            if ex.get(field):
                names.append(str(ex[field]))
    return any(TOOTH_RE.search(n) for n in names if n)

def create_tooth_enamel_material(name="ToothEnamel"):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (300, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 0)
    _set_bsdf_input(bsdf, "Base Color", (0.93, 0.90, 0.82, 1.0))
    _set_bsdf_input(bsdf, "Roughness", 0.22)
    _set_bsdf_input(bsdf, "Metallic", 0.0)
    spec_in = bsdf.inputs.get("Specular IOR Level") or bsdf.inputs.get("Specular")
    if spec_in:
        spec_in.default_value = 0.55
    _set_bsdf_input(bsdf, "Coat Weight", 0.35)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--input', required=True, help='Input system GLB')
    ap.add_argument('--out', required=True, help='Output GLB path')
    ap.add_argument('--preset', required=True,
                    choices=['bone', 'ligament'] + list(TISSUE_PRESETS.keys()),
                    help='PBR preset')
    ap.add_argument('--tex-size', type=int, default=2048, help='Texture size (default 2048, capped at 4096)')
    ap.add_argument('--if-untextured', action='store_true',
                    help='Skip overwriting when input GLB already has embedded image textures')
    ap.add_argument('--no-draco', action='store_true',
                    help='Keep vertex positions exact (Draco rounds them)')
    ap.add_argument('--mirror-right-hand', action='store_true',
                    help='Add copies of left finger bones missing on the right')
    args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])

    in_path = Path(args.input)
    out_path = Path(args.out)

    if not in_path.exists():
        L(f"ERROR: Input not found: {in_path}")
        sys.exit(1)

    if not HAS_PILLOW:
        L("ERROR: Pillow and numpy required. Install with: pip install pillow numpy")
        sys.exit(1)

    L(f"Loading input: {in_path}")
    clear_scene()
    objs = load_glb_meshes(in_path)

    if not objs:
        L("ERROR: No meshes imported")
        sys.exit(1)

    if args.if_untextured and len(bpy.data.images) > 0:
        L(f"Input already has {len(bpy.data.images)} embedded image texture(s); "
          f"keeping existing PBR maps and skipping {args.preset} overwrite.")
        if out_path.resolve() != in_path.resolve():
            out_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(in_path, out_path)
            L(f"Copied unmodified input to {out_path}")
        return

    args.tex_size = min(max(64, int(args.tex_size)), 4096)

    # Read custom properties from original
    extras = read_node_extras(in_path)
    L(f"Read {len(extras)} custom property entries from input")

    # Ensure UV maps and create PBR material
    mat = create_pbr_material(f"{args.preset.capitalize()}PBR", args.preset, args.tex_size)
    tooth_mat = create_tooth_enamel_material() if args.preset == 'bone' else None
    tooth_count = 0
    global USE_DRACO
    USE_DRACO = not args.no_draco
    tendon_mat = None
    if args.preset == 'muscle':
        tendon_mat = create_pbr_material('TendonPBR', 'ligament', args.tex_size)

    for ob in objs:
        # Restore custom properties first so z_name is available for tooth matching
        # Keep each object's own extras: left and right share a mesh name.
        ex = {k: ob[k] for k in ('z_id', 'z_name', 'z_system') if k in ob} or extras.get(ob.name)
        if ex:
            for k, v in ex.items():
                ob[k] = v
        # Ensure UV
        ensure_uv_map(ob)
        # Assign material (keep teeth off porous BonePBR)
        ob.data.materials.clear()
        if args.preset == 'bone' and is_tooth_object(ob, ex):
            ob.data.materials.append(tooth_mat)
            tooth_count += 1
        elif tendon_mat and re.search(r'tendon|aponeuros|retinacul|sheath', ob.name, re.I):
            ob.data.materials.append(tendon_mat)
        else:
            ob.data.materials.append(mat)

    if args.preset == 'bone':
        L(f"Excluded {tooth_count} tooth/enamel objects from BonePBR -> ToothEnamel")

    L(f"Applying {args.preset} PBR material to {len(objs)} objects")
    if args.mirror_right_hand:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        try:
            from fit_systems_to_skin import mirror_left_hand_to_right
        except ImportError:
            L("ERROR: --mirror-right-hand requires fit_systems_to_skin.py, which is not included in this repository.")
            sys.exit(1)
        mirror_left_hand_to_right(objs)  # adds new copies; originals stay put
    bpy.ops.object.select_all(action='SELECT')
    export_glb(objs, out_path)
    L("Done.")


if __name__ == "__main__":
    main()