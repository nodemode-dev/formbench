import sys, os, base64, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gen import squircle
HERE=os.path.dirname(os.path.abspath(__file__))
def b64(f):
    p=os.path.join(HERE,'sources',f) if os.path.exists(os.path.join(HERE,'sources',f)) else os.path.join(HERE,f)
    return 'data:image/png;base64,'+base64.b64encode(open(p,'rb').read()).decode()
# (place, icon, column centre, bar height): 1st centre, 2nd left, 3rd right
RANK=[(2,'clean_format.png',-202,250),(1,'clean_formvis.png',0,350),(3,'clean_formmd.png',202,170)]
SPEC=[("0","#3A7BFF"),("0.32","#9A5CFF"),("0.64","#FF4F7A"),("1","#FFAE2B")]
SIDE=[("0","#1F3F8A"),("0.32","#4E2D8C"),("0.64","#8A2443"),("1","#8A5A14")]

def svg(mode="mac", P=""):
    T=824 if mode=="mac" else 1024
    k=1.0 if mode=="mac" else 1.08
    tile=squircle(512,512,T)
    W=156*k; base=512+254*k; dep=18*k
    st=lambda L:''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o,c in L)
    defs=''; body=''
    gx0=512+min(d for _,_,d,_ in RANK)*k-W/2; gx1=512+max(d for _,_,d,_ in RANK)*k+W/2
    gy0=base; gy1=base-max(h for *_,h in RANK)*k
    defs+=(f'<linearGradient id="{P}g" gradientUnits="userSpaceOnUse" x1="{gx0:.0f}" y1="{gy0:.0f}" x2="{gx1:.0f}" y2="{gy1:.0f}">{st(SPEC)}</linearGradient>'
           f'<linearGradient id="{P}s" gradientUnits="userSpaceOnUse" x1="{gx0:.0f}" y1="{gy0:.0f}" x2="{gx1:.0f}" y2="{gy1:.0f}">{st(SIDE)}</linearGradient>')
    for p,icon,dx,h in RANK:
        hk=h*k; x=512+dx*k-W/2; y=base-hk
        # each capsule carries the whole spectrum, bottom to top
        rr=f'x="{x:.1f}" y="{y:.1f}" width="{W:.1f}" height="{hk:.1f}" rx="{W/2:.1f}"'
        body+=(f'<rect {rr} fill="url(#{P}s)" transform="translate(0 {dep:.1f})" filter="url(#{P}ms)"/>'
               f'<rect {rr} fill="url(#{P}g)"/><rect {rr} fill="url(#{P}gloss)"/>'
               f'<rect x="{x+W*0.17:.1f}" y="{y+W*0.20:.1f}" width="{W*0.15:.1f}" height="{max(hk-W*0.80,10*k):.1f}" rx="{W*0.075:.1f}" fill="#fff" fill-opacity=".18" filter="url(#{P}hb)"/>'
               f'<rect x="{x+1.5*k:.1f}" y="{y+1.5*k:.1f}" width="{W-3*k:.1f}" height="{hk-3*k:.1f}" rx="{W/2-1.5*k:.1f}" fill="none" stroke="#fff" stroke-opacity=".42" stroke-width="{3*k:.1f}"/>'
               f'<text x="{x+W/2:.1f}" y="{base-W*0.30:.1f}" text-anchor="middle" font-family="Inter, sans-serif" font-weight="600" font-size="{(70 if p==1 else 62)*k:.1f}" fill="#fff" fill-opacity=".95">{p}</text>')
    icons=''
    for p,icon,dx,h in RANK:
        hk=h*k; cx=512+dx*k; y=base-hk; s=(176 if p==1 else 148)*k
        icons+=(f'<ellipse cx="{cx:.1f}" cy="{y-6*k:.1f}" rx="{s*0.36:.1f}" ry="{8*k:.1f}" fill="#000" fill-opacity=".5" filter="url(#{P}cs)"/>'
                f'<image href="{b64(icon)}" x="{cx-s/2:.1f}" y="{y-s-16*k:.1f}" width="{s:.1f}" height="{s:.1f}" filter="url(#{P}is)"/>')
    win_y=base-350*k-16*k-88*k
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024"><defs>
<linearGradient id="{P}bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#24212B"/><stop offset="1" stop-color="#0B0A0E"/></linearGradient>
<radialGradient id="{P}bloom" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FF4F7A" stop-opacity=".24"/><stop offset=".3" stop-color="#C255D9" stop-opacity=".12"/><stop offset="1" stop-color="#9A5CFF" stop-opacity="0"/></radialGradient>
<radialGradient id="{P}spot" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FFAE2B" stop-opacity=".38"/><stop offset=".55" stop-color="#FF4F7A" stop-opacity=".12"/><stop offset="1" stop-color="#FF4F7A" stop-opacity="0"/></radialGradient>
<linearGradient id="{P}rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".3" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#fff" stop-opacity=".08"/></linearGradient>
<linearGradient id="{P}gloss" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".10"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
{defs}
<filter id="{P}ts" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="12" stdDeviation="14" flood-color="#000" flood-opacity=".5"/></filter>
<filter id="{P}ms" x="-40%" y="-20%" width="180%" height="150%"><feDropShadow dx="0" dy="{16*k:.1f}" stdDeviation="{20*k:.1f}" flood-color="#000" flood-opacity=".55"/></filter>
<filter id="{P}is" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="{12*k:.1f}" stdDeviation="{12*k:.1f}" flood-color="#000" flood-opacity=".55"/></filter>
<filter id="{P}hb" x="-200%" y="-50%" width="500%" height="200%"><feGaussianBlur stdDeviation="{15*k:.1f}"/></filter>
<filter id="{P}cs" x="-50%" y="-300%" width="200%" height="700%"><feGaussianBlur stdDeviation="{6*k:.1f}"/></filter>
<clipPath id="{P}tc"><path d="{tile}"/></clipPath></defs>
{f'<path d="{tile}" fill="#000" filter="url(#{P}ts)"/>' if mode=="mac" else ''}<path d="{tile}" fill="url(#{P}bg)"/>
<g clip-path="url(#{P}tc)"><rect width="1024" height="1024" fill="url(#{P}bloom)"/>
<ellipse cx="512" cy="{win_y:.1f}" rx="{210*k:.1f}" ry="{210*k:.1f}" fill="url(#{P}spot)"/>
{body}{icons}</g>
<path d="{tile}" fill="none" stroke="url(#{P}rim)" stroke-width="{3*(T/824):.1f}" clip-path="url(#{P}tc)"/></svg>'''
if __name__=="__main__": open(sys.argv[2],'w').write(svg(sys.argv[1]))
