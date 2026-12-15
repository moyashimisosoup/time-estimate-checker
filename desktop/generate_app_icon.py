"""Original Time Estimate Checker icon. Rebuild deterministic Windows ICO.
No third-party assets or packages required for ICO generation.
"""
import argparse, math, struct
from pathlib import Path

SIZES=(16,20,24,32,40,48,64,128)
NAVY=(19,27,43)
MINT=(207,234,224)
WHITE=(255,255,255)

def segment_distance_squared(x,y,ax,ay,bx,by):
    dx,dy=bx-ax,by-ay
    t=max(0,min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)))
    return (x-ax-t*dx)**2+(y-ay-t*dy)**2

def pixel_color(x,y):
    r2=(x-50)**2+(y-50)**2
    if r2>47**2:return None
    if 35**2<=r2<=44**2:return MINT
    if min(segment_distance_squared(x,y,50,50,50,27),segment_distance_squared(x,y,50,50,69,58))<=6.5**2:return WHITE
    return NAVY

def rgba(n):
    result=bytearray()
    for y in range(n):
        for x in range(n):
            rgb=[0,0,0]; count=0
            for sy in range(4):
                for sx in range(4):
                    c=pixel_color((x*4+sx+0.5)*100/(n*4),(y*4+sy+0.5)*100/(n*4))
                    if c is not None:
                        count+=1
                        for i in range(3):rgb[i]+=c[i]
            result.extend([*(math.floor(v/count+0.5) if count else 0 for v in rgb),math.floor(count*255/16+0.5)])
    return bytes(result)

def ico_bytes():
    chunks=[]
    for n in SIZES:
        pixels=rgba(n);stride=((n+31)//32)*4
        bgra=bytearray();mask=bytearray()
        for y in range(n-1,-1,-1):
            row=bytearray(stride)
            for x in range(n):
                r,g,b,a=pixels[4*(y*n+x):4*(y*n+x)+4]
                bgra.extend((b,g,r,a))
                if not a:row[x//8]|=128>>(x%8)
            mask.extend(row)
        chunks.append(struct.pack('<IiiHHIIiiII',40,n,n*2,1,32,0,len(bgra)+len(mask),0,0,0,0)+bgra+mask)
    out=bytearray(struct.pack('<HHH',0,1,len(SIZES)));offset=6+16*len(SIZES)
    for n,chunk in zip(SIZES,chunks):
        out+=struct.pack('<BBBBHHII',n,n,0,0,1,32,len(chunk),offset);offset+=len(chunk)
    return bytes(out)+b''.join(chunks)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--check',action='store_true');parser.add_argument('--output',type=Path,default=Path(__file__).with_name('app.ico'));args=parser.parse_args()
    generated=ico_bytes()
    if args.check:
        if args.output.read_bytes()!=generated:raise SystemExit('Icon is not reproducible')
    else:args.output.write_bytes(generated)
