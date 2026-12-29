#!/usr/bin/env python3
"""
Wall4U Manifest Builder - GitHub Actions Version
Scans wallpapers folder and generates wallpapers.json with CDN URLs

Usage: python scripts/build_manifest.py
"""

import os, json, hashlib
from pathlib import Path

REPO_NAME = os.environ.get('GITHUB_REPOSITORY', 'key47business-source/Wall4U')
BRANCH = os.environ.get('GITHUB_REF_NAME', 'main')

# Paths
WALLPAPERS_DIR = Path('wallpapers')
FULL_DIR = WALLPAPERS_DIR / 'full'
THUMBS_DIR = WALLPAPERS_DIR / 'thumbs'
OUTPUT_FILE = Path('wallpapers.json')

CDN_BASE = f'https://cdn.jsdelivr.net/gh/{REPO_NAME}@{BRANCH}'

# Valid categories
VALID_CATS = {
    "abstract","anime","architecture","bikes","cars","celebrations","cgi","cute",
    "dark","fantasy","flowers","food","games","gradients","lifestyle","love",
    "military","minimal","movies","music","nature","people","photography",
    "quotes","scifi","space","sports","technology","world","animals"
}

def get_image_files():
    """Find all image files in full directory"""
    images = []
    extensions = {'.jpg', '.jpeg', '.png', '.webp'}
    
    if not FULL_DIR.exists():
        return images
    
    for root, _, files in os.walk(FULL_DIR):
        for f in files:
            if Path(f).suffix.lower() in extensions:
                images.append(Path(root) / f)
    
    return sorted(images)

def generate_thumbnail(image_path):
    """Generate a thumbnail for an image"""
    try:
        from PIL import Image
        
        ext = image_path.suffix.lower()
        # Preserve category structure
        rel_path = image_path.relative_to(FULL_DIR)
        thumb_path = THUMBS_DIR / rel_path.with_suffix('.webp')
        
        THUMBS_DIR.mkdir(parents=True, exist_ok=True)
        thumb_path.parent.mkdir(parents=True, exist_ok=True)
        
        # Generate thumbnail (400px max dimension)
        with Image.open(image_path) as img:
            img.thumbnail((400, 600), Image.LANCZOS)
            img.save(thumb_path, 'WEBP', quality=85)
        
        return True
    except Exception as e:
        print(f"Thumb error for {image_path}: {e}")
        return False

def build_manifest():
    """Build the wallpapers.json manifest"""
    images = get_image_files()
    manifest = []
    
    print(f"Found {len(images)} images")
    
    thumbnailed = 0
    for img_path in images:
        rel_path = img_path.relative_to(FULL_DIR)
        cat = rel_path.parent.name
        ext = img_path.suffix.lower()
        fname = img_path.name
        image_id = img_path.stem
        
        # Generate thumbnail if needed
        thumb_path = THUMBS_DIR / rel_path.with_suffix('.webp')
        if not thumb_path.exists():
            if generate_thumbnail(img_path):
                thumbnailed += 1
        
        # Build CDN URLs
        full_url = f"{CDN_BASE}/wallpapers/full/{rel_path.as_posix()}"
        thumb_url = f"{CDN_BASE}/wallpapers/thumbs/{rel_path.with_suffix('.webp').as_posix()}"
        
        manifest.append({
            "id": f"{cat}_{image_id}",
            "title": image_id,
            "category": cat if cat in VALID_CATS else "general",
            "thumb_url": thumb_url,
            "full_url": full_url,
            "colors": [],
            "tags": [cat]
        })
    
    return manifest, thumbnailed

def main():
    """Main entry point"""
    print(f"Building manifest from {FULL_DIR}")
    
    if not FULL_DIR.exists():
        print("No wallpapers/full/ directory found. Upload images first!")
        return
    
    manifest, thumbnailed = build_manifest()
    
    # Sort by id
    manifest.sort(key=lambda x: x["id"])
    
    # Write manifest
    with open(OUTPUT_FILE, 'w') as f:
        json.dump(manifest, f, indent=2)
    
    print(f"Generated {OUTPUT_FILE} with {len(manifest)} entries")
    print(f"Created {thumbnailed} thumbnails")

if __name__ == "__main__":
    main()