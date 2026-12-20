"""Presses and releases keys through XTest: press.py +50 +191 -191 -50 (X11 keycodes, b8 = mouse button 8)."""
import ctypes as C
import sys
import time

X, T = C.CDLL('libX11.so.6'), C.CDLL('libXtst.so.6')
X.XOpenDisplay.restype = C.c_void_p
X.XSync.argtypes = [C.c_void_p, C.c_int]
for f in (T.XTestFakeKeyEvent, T.XTestFakeButtonEvent):
    f.argtypes = [C.c_void_p, C.c_uint, C.c_int, C.c_ulong]
display = X.XOpenDisplay(None)
for arg in sys.argv[1:]:
    down, code = arg[0] == '+', arg[1:]
    if code[0] == 'b':
        T.XTestFakeButtonEvent(display, int(code[1:]), down, 0)
    else:
        T.XTestFakeKeyEvent(display, int(code), down, 0)
    X.XSync(display, 0)
    time.sleep(0.02)
