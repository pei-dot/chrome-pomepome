"""
アイコンPNG生成スクリプト
実行: python generate_icons.py
依存: なし（標準ライブラリのみ）
"""
import struct
import zlib
import math


def create_png(width, height, pixels):
    """ピクセルデータからPNGバイト列を生成。pixelsはRGBA値の2Dリスト。"""
    def chunk(name, data):
        c = name + data
        return struct.pack('>I', len(data)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)

    ihdr = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    raw = b''
    for row in pixels:
        raw += b'\x00'
        for r, g, b in row:
            raw += bytes([r, g, b])

    return (
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', ihdr)
        + chunk(b'IDAT', zlib.compress(raw, 9))
        + chunk(b'IEND', b'')
    )


def draw_pome_icon(size):
    """ポメラニアンのシンプルアイコンを描画。RGBの2Dリストを返す。"""
    bg = (255, 255, 255)
    pixels = [[bg] * size for _ in range(size)]

    def clamp(v): return max(0, min(size - 1, v))

    def circle(cx, cy, r, color, alpha=1.0):
        for y in range(clamp(int(cy - r)), clamp(int(cy + r)) + 1):
            for x in range(clamp(int(cx - r)), clamp(int(cx + r)) + 1):
                if (x - cx) ** 2 + (y - cy) ** 2 <= r ** 2:
                    if alpha >= 1.0:
                        pixels[y][x] = color
                    else:
                        pr, pg, pb = pixels[y][x]
                        pixels[y][x] = (
                            int(pr * (1 - alpha) + color[0] * alpha),
                            int(pg * (1 - alpha) + color[1] * alpha),
                            int(pb * (1 - alpha) + color[2] * alpha),
                        )

    s = size / 48.0
    orange = (232, 164, 74)
    dark_orange = (210, 105, 30)
    cream = (255, 245, 224)
    black = (26, 26, 26)
    pink = (255, 182, 193)
    white = (255, 255, 255)

    # 体
    for y in range(int(24 * s), int(44 * s)):
        for x in range(int(16 * s), int(44 * s)):
            dx = (x / s - 30) / 14
            dy = (y / s - 34) / 10
            if dx * dx + dy * dy <= 1:
                pixels[clamp(y)][clamp(x)] = orange

    # 耳（左）
    circle(14 * s, 12 * s, 5 * s, dark_orange)
    # 耳（右）
    circle(24 * s, 11 * s, 5 * s, dark_orange)
    # 耳内側
    circle(14 * s, 13 * s, 2.5 * s, pink)
    circle(24 * s, 12 * s, 2.5 * s, pink)
    # 頭
    circle(18 * s, 20 * s, 13 * s, orange)
    # 顔の白い部分
    circle(18 * s, 25 * s, 8 * s, cream)
    # 目
    circle(13 * s, 18 * s, 3 * s, black)
    circle(14.2 * s, 17 * s, 1 * s, white)
    circle(23 * s, 18 * s, 3 * s, black)
    circle(24.2 * s, 17 * s, 1 * s, white)
    # 鼻
    circle(18 * s, 24 * s, 2.5 * s, black)

    return pixels


for size in [16, 48, 128]:
    pixels = draw_pome_icon(size)
    data = create_png(size, size, pixels)
    fname = f'icon{size}.png'
    with open(fname, 'wb') as f:
        f.write(data)
    print(f'Generated {fname} ({size}x{size})')

print('Done!')
