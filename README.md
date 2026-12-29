# Wall4U Static Wallpaper Backend

**24/7 CDN-powered wallpaper repository** - No credit card required.

## CDN Access URL (for your app)

```
https://cdn.jsdelivr.net/gh/key47business-source/Wall4U@main/wallpapers.json
```

## How It Works

1. Wallpapers go in `wallpapers/full/`
2. Thumbnails auto-generated to `wallpapers/thumbs/` 
3. `wallpapers.json` auto-updated via GitHub Actions
4. Served globally via jsDelivr CDN

---

## Adding Wallpapers

### Method 1: GitHub Website (Easiest)

1. Go to: https://github.com/key47business-source/Wall4U/tree/main/wallpapers/full
2. Click "Add file" → "Upload files"
3. Drag/drop your `.jpg`/`.png`/`.webp` wallpapers
4. Select folder (category):
   - `nature/`, `anime/`, `cars/`, `games/`, etc.
5. Commit changes → GitHub Actions auto-builds thumbnails + JSON

### Method 2: GitHub Mobile App

1. Open GitHub app on phone
2. Navigate to `wallpapers/full/your-category/`
3. Upload image → commit changes
4. Wait 2-3 minutes for thumbnails

---

## Folder Structure

```
wallpapers/
├── full/           # Your original wallpapers
│   ├── nature/
│   ├── anime/
│   └── cars/
├── thumbs/         # Auto-generated 400px thumbnails
└── wallpapers.json # Auto-generated manifest
```

---

## API Response Format

GET `https://cdn.jsdelivr.net/gh/key47business-source/Wall4U@main/wallpapers.json`

Returns:
```json
[
  {
    "id": "unique-filename",
    "title": "unique-filename",
    "category": "nature",
    "thumb_url": "https://cdn.jsdelivr.net/gh/.../thumbs/unique-filename.webp",
    "full_url": "https://cdn.jsdelivr.net/gh/.../full/unique-filename.jpg"
  }
]
```

---

## In Your App

```javascript
const wallpapers = await fetch('https://cdn.jsdelivr.net/gh/key47business-source/Wall4U@main/wallpapers.json')
  .then(r => r.json());

// Access image
const image = wallpapers[0];
console.log(image.full_url); // Full resolution
console.log(image.thumb_url); // Thumbnail
```

---

## Storage Limits

- **2GB free storage** per repo (enough for ~5k wallpapers)
- No credit card required
- Global CDN with 99.9% uptime

---

## Automation

GitHub Actions runs automatically when:
- New files added to `wallpapers/full/`
- Changes pushed to `main` branch

No manual intervention needed.