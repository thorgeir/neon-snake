import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# Define icon specs
icons = {
    'food': {'color': (255, 79, 216), 'shape': 'star'},
    'wrap': {'color': (77, 247, 255), 'shape': 'loop'},
    'slowmo': {'color': (155, 107, 255), 'shape': 'clock'},
    'magnet': {'color': (125, 240, 255), 'shape': 'magnet'},
    'laser': {'color': (255, 79, 216), 'shape': 'laser'},
    'pistol': {'color': (77, 247, 255), 'shape': 'pistol'},
    'shotgun': {'color': (255, 216, 77), 'shape': 'shotgun'},
    'auto': {'color': (155, 107, 255), 'shape': 'auto'}
}

def create_icon(name, cfg):
    size = 128
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    
    # Glow layer
    glow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    g_draw = ImageDraw.Draw(glow)
    
    # Base shape logic (very simplified for this demo)
    center = (size // 2, size // 2)
    radius = size * 0.35
    
    # Draw glow + base
    g_draw.ellipse((center[0]-radius, center[1]-radius, center[0]+radius, center[1]+radius), fill=cfg['color'] + (60,))
    
    # Draw central icon (simple shapes as proxy for now)
    if cfg['shape'] == 'star':
        draw.regular_polygon((center, radius * 0.6), 5, rotation=0, fill=(255, 255, 255, 255))
    else:
        draw.ellipse((center[0]-radius*0.5, center[1]-radius*0.5, center[0]+radius*0.5, center[1]+radius*0.5), fill=(255, 255, 255, 255))

    # Apply glow
    final = glow.filter(ImageFilter.GaussianBlur(radius=8))
    final.paste(img, (0, 0), img)
    
    final.save(f'src/assets/{name}.png')

os.makedirs('src/assets', exist_ok=True)
for name, cfg in icons.items():
    create_icon(name, cfg)
