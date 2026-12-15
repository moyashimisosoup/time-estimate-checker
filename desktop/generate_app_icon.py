"""Regenerate the approved D44 ICO from its SVG using only Python stdlib."""
import argparse
import struct
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent
SIZES = (16, 20, 24, 32, 40, 48, 64, 128)


def make_icon():
    svg = ElementTree.parse(ROOT / "app-icon.svg").getroot()
    assert svg.attrib["viewBox"] == "0 0 24 24"
    rects = []
    for node in svg.findall("{http://www.w3.org/2000/svg}rect"):
        # Twice the SVG units, so half units remain exact integers.
        values = [float(node.attrib[k]) * 2 for k in ("x", "y", "width", "height", "rx")]
        assert all(v.is_integer() for v in values)
        rgb = bytes.fromhex(node.attrib["fill"].lstrip("#"))
        rects.append((*map(int, values), *rgb))
    assert len(rects) == 2
    frames = []
    for n in SIZES:
        stride = ((n + 31) // 32) * 4
        frame = bytearray(40 + n*n*4 + stride*n)
        struct.pack_into("<IiiHHIIiiII", frame, 0, 40, n, n*2, 1, 32, 0, n*n*4, 0, 0, 0, 0)
        den = n*16
        for y in range(n):
            for x in range(n):
                c = rr = gg = bb = 0
                for j in range(8):
                    for i in range(8):
                        sx, sy = (16*x+2*i+1)*48, (16*y+2*j+1)*48
                        for rx, ry, w, h, rad, red, green, blue in rects:
                            dx = sx-max((rx+rad)*den, min((rx+w-rad)*den, sx))
                            dy = sy-max((ry+rad)*den, min((ry+h-rad)*den, sy))
                            if dx*dx+dy*dy <= (rad*den)**2:
                                c += 1
                                rr += red
                                gg += green
                                bb += blue
                                break
                k = 40+((n-1-y)*n+x)*4
                if c:
                    frame[k:k+4] = bytes(((2*bb+c)//(2*c), (2*gg+c)//(2*c),
                                          (2*rr+c)//(2*c), (c*255+32)//64))
                else:
                    frame[40+n*n*4+(n-1-y)*stride+(x>>3)] |= 128 >> (x % 8)
        frames.append(frame)
    result = bytearray(struct.pack("<HHH", 0, 1, len(frames)))
    offset = 6+16*len(frames)
    for n, frame in zip(SIZES, frames):
        result += struct.pack("<BBBBHHII", n, n, 0, 0, 1, 32, len(frame), offset)
        offset += len(frame)
    return result + b"".join(frames)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify committed ICO without writing")
    options = parser.parse_args()
    target = ROOT / "app.ico"
    expected = make_icon()
    if options.check:
        if target.read_bytes() != expected:
            raise SystemExit("app.ico does not match D44 SVG")
        print("D44 ICO matches all eight sizes")
    else:
        target.write_bytes(expected)
