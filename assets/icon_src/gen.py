import math, sys, base64, os

def squircle(cx, cy, size, n=3.0, pts=90):
    e = 0.30*size; h = size/2
    corners = [(cx+h-e, cy-h+e, 0), (cx+h-e, cy+h-e, 90), (cx-h+e, cy+h-e, 180), (cx-h+e, cy-h+e, 270)]
    out=[]
    for (ox, oy, start) in corners:
        for i in range(pts+1):
            t = math.radians(start - 90 + 90*i/pts)
            c, s_ = math.cos(t), math.sin(t)
            out.append(f"{ox+e*math.copysign(abs(c)**(2/n),c):.2f},{oy+e*math.copysign(abs(s_)**(2/n),s_):.2f}")
    return "M"+" L".join(out)+" Z"
HERE = os.path.dirname(os.path.abspath(__file__))
b64 = lambda f: 'data:image/png;base64,' + base64.b64encode(open(os.path.join(HERE, 'sources', f) if os.path.exists(os.path.join(HERE,'sources',f)) else os.path.join(HERE, f),'rb').read()).decode()

# ranking: 1st centre, 2nd left, 3rd right
PODIUM = [  # (place, icon, x0, width, height)
    (2, 'clean_format.png',  196, 196, 150),
    (1, 'clean_formvis.png', 414, 196, 226),
    (3, 'clean_formmd.png',  632, 196, 104),
]

def svg(mode="mac", P=""):
    T = 824 if mode=="mac" else 1024
    k = 1.0 if mode=="mac" else 1.08
    tile = squircle(512,512,T)
    X = lambda v: 512 + (v-512)*k
    base = 512 + 204*k          # floor line
    top_d = 30*k                # depth of each step's top face
    g=[f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
<defs>
 <linearGradient id="{P}bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#24212B"/><stop offset="1" stop-color="#0B0A0E"/></linearGradient>
 <radialGradient id="{P}bloom" cx="0.5" cy="0.42" r="0.5"><stop offset="0" stop-color="#FF4F7A" stop-opacity="0.26"/><stop offset="0.25" stop-color="#C255D9" stop-opacity="0.14"/><stop offset="0.5" stop-color="#9A5CFF" stop-opacity="0.06"/><stop offset="1" stop-color="#9A5CFF" stop-opacity="0"/></radialGradient>
 <radialGradient id="{P}spot" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFAE2B" stop-opacity="0.45"/><stop offset="0.5" stop-color="#FF4F7A" stop-opacity="0.15"/><stop offset="1" stop-color="#FF4F7A" stop-opacity="0"/></radialGradient>
 <linearGradient id="{P}rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.22"/><stop offset="0.3" stop-color="#fff" stop-opacity="0.04"/><stop offset="1" stop-color="#fff" stop-opacity="0.08"/></linearGradient>
 <linearGradient id="{P}front" gradientUnits="userSpaceOnUse" x1="{X(192):.0f}" y1="{base:.0f}" x2="{X(832):.0f}" y2="{base-260*k:.0f}"><stop offset="0" stop-color="#3A7BFF"/><stop offset="0.32" stop-color="#9A5CFF"/><stop offset="0.64" stop-color="#FF4F7A"/><stop offset="1" stop-color="#FFAE2B"/></linearGradient>
 <linearGradient id="{P}shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.30"/><stop offset="0.25" stop-color="#fff" stop-opacity="0.04"/><stop offset="1" stop-color="#000" stop-opacity="0.38"/></linearGradient>
 <linearGradient id="{P}topf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.55"/><stop offset="1" stop-color="#fff" stop-opacity="0.25"/></linearGradient>
 <filter id="{P}tileshadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="12" stdDeviation="14" flood-color="#000" flood-opacity="0.5"/></filter>
 <filter id="{P}podshadow" x="-20%" y="-30%" width="140%" height="170%"><feDropShadow dx="0" dy="{18*k:.1f}" stdDeviation="{22*k:.1f}" flood-color="#000" flood-opacity="0.6"/></filter>
 <filter id="{P}iconshadow" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="{12*k:.1f}" stdDeviation="{12*k:.1f}" flood-color="#000" flood-opacity="0.6"/></filter>
 <filter id="{P}soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="{20*k:.1f}"/></filter>
 <filter id="{P}cshadow" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="{5*k:.1f}"/></filter>
 <clipPath id="{P}tclip"><path d="{tile}"/></clipPath>
</defs>''']
    if mode=="mac": g.append(f'<path d="{tile}" fill="#000" filter="url(#{P}tileshadow)"/>')
    g.append(f'<path d="{tile}" fill="url(#{P}bg)"/>')
    g.append(f'<g clip-path="url(#{P}tclip)"><rect width="1024" height="1024" fill="url(#{P}bloom)"/>')
    # spotlight behind the winner
    g.append(f'<ellipse cx="512" cy="{base-226*k-120*k:.1f}" rx="{200*k:.1f}" ry="{200*k:.1f}" fill="url(#{P}spot)"/>')
    # floor glow and reflection line
    g.append(f'<ellipse cx="512" cy="{base+6*k:.1f}" rx="{330*k:.1f}" ry="{26*k:.1f}" fill="#FF4F7A" fill-opacity=".22" filter="url(#{P}soft)"/>')
    r = 26*k
    for place, icon, x0, w, h in PODIUM:
        x, wk, hk = X(x0), w*k, h*k; yt = base - hk
        step = (f"M{x:.1f},{base:.1f} V{yt+r:.1f} Q{x:.1f},{yt:.1f} {x+r:.1f},{yt:.1f} H{x+wk-r:.1f} "
                f"Q{x+wk:.1f},{yt:.1f} {x+wk:.1f},{yt+r:.1f} V{base:.1f} Z")
        g.append(f'<path d="{step}" fill="#000" filter="url(#{P}podshadow)"/>')
        g.append(f'<path d="{step}" fill="url(#{P}front)"/><path d="{step}" fill="url(#{P}shade)"/>')
        g.append(f'<path d="{step}" fill="none" stroke="#fff" stroke-opacity=".40" stroke-width="{2.5*k:.1f}" clip-path="none"/>')
        # place number, a clean light numeral
        fs = (92 if place==1 else 76)*k
        ny = yt + min(hk*0.5 + fs*0.36, hk - 14*k)
        g.append(f'<text x="{x+wk/2:.1f}" y="{ny:.1f}" text-anchor="middle" font-family="Inter, sans-serif" font-weight="600" font-size="{fs:.1f}" letter-spacing="-2" fill="#fff" fill-opacity=".92">{place}</text>')
        # the app standing on its step, with a contact shadow
        s_ = (190 if place==1 else 158)*k
        g.append(f'<ellipse cx="{x+wk/2:.1f}" cy="{yt+2*k:.1f}" rx="{s_*0.40:.1f}" ry="{7*k:.1f}" fill="#000" fill-opacity=".45" filter="url(#{P}cshadow)"/>')
        g.append(f'<image href="{b64(icon)}" x="{x+wk/2-s_/2:.1f}" y="{yt-s_-12*k:.1f}" width="{s_:.1f}" height="{s_:.1f}" filter="url(#{P}iconshadow)"/>')
    g.append('</g>')
    g.append(f'<path d="{tile}" fill="none" stroke="url(#{P}rim)" stroke-width="{3*(T/824):.1f}" clip-path="url(#{P}tclip)"/>')
    g.append('</svg>')
    return "\n".join(g)

if __name__=="__main__":
    open(sys.argv[2],"w").write(svg(sys.argv[1]))
