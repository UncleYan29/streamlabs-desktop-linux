"""Saves what an X11 window really shows, native child windows included.

Chromium's own window capture leaves out windows created by other processes,
so it cannot see the OBS preview.
Usage: window-shot.py <window id> <file.png>; prints "width height" and needs no packages.
"""
import ctypes as C
import struct
import sys
import zlib


class XImage(C.Structure):
    _fields_ = [('width', C.c_int), ('height', C.c_int), ('xoffset', C.c_int), ('format', C.c_int),
                ('data', C.POINTER(C.c_ubyte)), ('byte_order', C.c_int), ('bitmap_unit', C.c_int),
                ('bitmap_bit_order', C.c_int), ('bitmap_pad', C.c_int), ('depth', C.c_int),
                ('bytes_per_line', C.c_int), ('bits_per_pixel', C.c_int)]


X = C.CDLL('libX11.so.6')
X.XOpenDisplay.restype = C.c_void_p
X.XGetImage.restype = C.POINTER(XImage)
X.XGetImage.argtypes = [C.c_void_p, C.c_ulong, C.c_int, C.c_int, C.c_uint, C.c_uint, C.c_ulong, C.c_int]
X.XGetGeometry.argtypes = [C.c_void_p, C.c_ulong, C.POINTER(C.c_ulong)] + [C.c_void_p] * 6

display = X.XOpenDisplay(None)
window = int(sys.argv[1], 0)
root, x, y, width, height, border, depth = C.c_ulong(), C.c_int(), C.c_int(), *(C.c_uint() for _ in range(4))
X.XGetGeometry(display, window, C.byref(root), *(C.byref(v) for v in (x, y, width, height, border, depth)))
image = X.XGetImage(display, window, 0, 0, width.value, height.value, 0xFFFFFFFF, 2)
if not image:
    sys.exit('XGetImage failed')
image = image.contents
raw = C.string_at(image.data, image.bytes_per_line * image.height)
rows = bytearray()
for row in range(image.height):
    line = raw[row * image.bytes_per_line:][:image.width * 4]
    rgb = bytearray(image.width * 3)
    rgb[0::3], rgb[1::3], rgb[2::3] = line[2::4], line[1::4], line[0::4]
    rows += b'\0' + rgb


def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))


with open(sys.argv[2], 'wb') as out:
    out.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', image.width, image.height, 8, 2, 0, 0, 0)))
    out.write(chunk(b'IDAT', zlib.compress(bytes(rows), 1)) + chunk(b'IEND', b''))
print(image.width, image.height)
