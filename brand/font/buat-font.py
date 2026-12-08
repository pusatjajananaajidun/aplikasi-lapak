"""Bikin font "Jidun Script": huruf A a J i d u n dipotong dari logo asli
(brand/logo-merah.svg), huruf lain dari Kaushan Script (OFL) yang paling mirip.
Sumber Kaushan: https://github.com/google/fonts/tree/main/ofl/kaushanscript
Jalankan: python3 brand/font/buat-font.py PATH/KaushanScript-Regular.ttf
Butuh: pip install fonttools skia-pathops brotli"""
import re, sys
from pathlib import Path
import pathops
from fontTools.ttLib import TTFont
from fontTools.svgLib.path import parse_path
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.boundsPen import BoundsPen

ROOT = Path(__file__).resolve().parents[2]
S = 7.5          # 1 satuan logo -> 7.5 unit font (tinggi huruf kecil logo ~58 -> ~435, dekat Kaushan 452)
BASE = 321       # garis dasar huruf di koordinat logo
# huruf: (titik awal x, lebar sampai huruf berikut, poligon potong di koordinat logo)
TOP, BOT = 180, 380
GLYPH = {
  # puncak A menjorok ke atas huruf a; ujung garis atas J menjorok ke atas titik i
  'A': (33, 189-33, [(20,TOP),(215,TOP),(215,268),(189,268),(189,BOT),(20,BOT)]),
  'a': (189, 72,    [(215,TOP),(280,TOP),(280,BOT),(189,BOT),(189,268),(215,268)]),
  'J': (290, 383-290, [(285,TOP),(412,TOP),(412,234),(383,234),(383,290),(370,290),(370,BOT),(285,BOT)]),
  'i': (383, 405-383, [(383,234),(414,234),(414,262),(405,262),(405,BOT),(370,BOT),(370,290),(383,290)]),
  # lengkung atas d menjorok ke atas huruf u
  'd': (405, 478-405, [(414,TOP),(495,TOP),(495,262),(478,262),(478,BOT),(405,BOT),(405,262),(414,262)]),
  'u': (478, 535-478, [(478,262),(535,262),(535,BOT),(478,BOT)]),
  'n': (535, 70, [(535,TOP),(615,TOP),(615,BOT),(535,BOT)]),
}

def logo_path():
    svg = (ROOT/'brand/logo-merah.svg').read_text()
    d = re.search(r' d="([^"]+)"', svg).group(1)
    subs = ['M'+s for s in d.split('M') if s.strip()]
    p = pathops.Path(fillType=pathops.FillType.EVEN_ODD)
    pen = p.getPen()
    for s in subs[:8]:          # 0-7 = tulisan "Aa Jidun"; sisanya "PUSAT JAJANAN"
        parse_path(s, pen)
    return p

def poly(pts):
    p = pathops.Path(); pen = p.getPen()
    pen.moveTo(pts[0]); [pen.lineTo(q) for q in pts[1:]]; pen.closePath()
    return p

def glyf_from(path, x0):
    tt = TTGlyphPen(None)
    # y dibalik (SVG ke bawah, font ke atas); kontur dibalik agar arah TrueType benar
    from fontTools.pens.reverseContourPen import ReverseContourPen
    t = TransformPen(Cu2QuPen(ReverseContourPen(tt), 1.0), (S,0,0,-S,-x0*S,BASE*S))
    path.draw(t)
    return tt.glyph()

TEBAL = 22   # Kaushan lebih tipis dari goresan logo; tebalkan sekian unit (total, dua sisi)

def tebalkan(f):
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    gs = f['glyf']; gset = f.getGlyphSet()
    for name in f.getGlyphOrder():
        if gs[name].numberOfContours == 0: continue
        rec = DecomposingRecordingPen(gset); gset[name].draw(rec)
        p = pathops.Path(); rec.replay(p.getPen())
        garis = pathops.Path(p); garis.stroke(TEBAL, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
        garis.convertConicsToQuads()
        hasil = pathops.op(p, garis, pathops.PathOp.UNION)
        tt = TTGlyphPen(None); hasil.draw(Cu2QuPen(tt, 1.0))
        g = tt.glyph(); g.recalcBounds(gs); gs[name] = g
        adv, _ = f['hmtx'][name]; f['hmtx'][name] = (adv, g.xMin)

def main(kaushan):
    f = TTFont(kaushan)
    tebalkan(f)
    cmap = f.getBestCmap(); gs = f['glyf']; hm = f['hmtx']
    logo = logo_path()
    for ch, (x0, adv, pts) in GLYPH.items():
        part = pathops.op(logo, poly(pts), pathops.PathOp.INTERSECTION)
        g = glyf_from(part, x0); g.recalcBounds(gs)
        name = cmap[ord(ch)]
        gs[name] = g
        hm[name] = (round(adv*S), g.xMin)
    hm['space'] = (round(29*S), 0)   # jarak "Aa" ke "Jidun" persis seperti logo
    # cek: mengetik "Aa Jidun" harus menaruh tiap huruf persis di posisi logo
    x = GLYPH['A'][0]
    for ch in 'Aa Jidun':
        if ch != ' ': assert abs(x - GLYPH[ch][0]) < 0.5, (ch, x); assert gs[cmap[ord(ch)]].numberOfContours > 0, ch
        x += hm[cmap[ord(ch)]][0] / S
    # nama baru: "Kaushan Script" adalah Reserved Font Name, tidak boleh dipakai
    nm = f['name']
    for r in list(nm.names):
        if r.nameID in (1,3,4,6,16,17): nm.removeNames(nameID=r.nameID)
    for nid, val in {1:'Jidun Script',2:'Regular',3:'JidunScript-Regular-1.0',4:'Jidun Script',6:'JidunScript-Regular',
                     0:'Huruf A a J i d u n dari logo Pusat Jajanan Aa Jidun. Huruf lain turunan Kaushan Script, Copyright (c) 2011 Pablo Impallari & Igino Marini, with Reserved Font Name Kaushan Script.'}.items():
        nm.setName(val, nid, 3, 1, 0x409); nm.setName(val, nid, 1, 0, 0)
    for t in ('GPOS','kern'):        # kerning lama tidak cocok dengan huruf logo
        if t in f: del f[t]
    out = Path(__file__).parent
    f.save(out/'JidunScript.ttf')
    f.flavor = 'woff2'; f.save(out/'JidunScript.woff2')
    print('ok', out/'JidunScript.ttf')

if __name__ == '__main__':
    main(sys.argv[1])
