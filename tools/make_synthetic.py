"""Data uji sintetis (grid jalan + DEM palsu) di sekitar DIY, untuk uji pipeline tanpa internet.
Pakai: python tools/make_synthetic.py  ->  .cache/synth.osm dan .cache/dem/
"""
import numpy as np, math, random, rasterio, os
from pathlib import Path
C = Path(__file__).resolve().parents[1] / '.cache'; C.mkdir(exist_ok=True); os.chdir(C)
from rasterio.transform import from_origin
random.seed(1)
W,S,E,N=109.95,-8.25,110.85,-7.45; st=0.012
lons=np.arange(W,E,st); lats=np.arange(S,N,st)
out=['<?xml version="1.0" encoding="UTF-8"?>','<osm version="0.6" generator="synth">']
nid=1; grid={}
for i,la in enumerate(lats):
  for j,lo in enumerate(lons):
    grid[i,j]=nid; out.append(f'<node id="{nid}" lat="{la:.6f}" lon="{lo:.6f}" version="1"/>'); nid+=1
wid=1
def way(ids,hw,oneway=False):
  global wid
  out.append(f'<way id="{wid}" version="1">'+''.join(f'<nd ref="{x}"/>' for x in ids)+f'<tag k="highway" v="{hw}"/>'+('<tag k="oneway" v="yes"/>' if oneway else '')+'</way>'); wid+=1
for i in range(len(lats)):
  hw='primary' if i%12==0 else 'secondary' if i%6==0 else 'residential'
  way([grid[i,j] for j in range(len(lons))],hw)
for j in range(len(lons)):
  hw='trunk' if j%15==0 else 'tertiary' if j%5==0 else 'residential'
  way([grid[i,j] for i in range(len(lats))],hw, oneway=(j%7==3))
pois=[('amenity','hospital',30),('amenity','clinic',80),('amenity','marketplace',60),('shop','supermarket',60),('amenity','fuel',50),('amenity','place_of_worship',200),('amenity','school',150)]
for k,v,n in pois:
  for _ in range(n):
    out.append(f'<node id="{nid}" lat="{random.uniform(S,N):.6f}" lon="{random.uniform(W,E):.6f}" version="1"><tag k="{k}" v="{v}"/></node>'); nid+=1
for nm,la,lo,pl in [('Wonosari',-7.9655,110.6008,'town'),('Wates',-7.858,110.158,'town'),('Bantul',-7.888,110.329,'town'),('Sleman',-7.716,110.355,'town'),('Yogyakarta',-7.797,110.37,'city'),('Semanu',-7.995,110.66,'village'),('Playen',-7.94,110.555,'village'),('Patuk',-7.855,110.525,'village'),('Kartasura',-7.556,110.742,'town')]:
  out.append(f'<node id="{nid}" lat="{la}" lon="{lo}" version="1"><tag k="place" v="{pl}"/><tag k="name" v="{nm}"/></node>'); nid+=1
out.append('</osm>'); open('synth.osm','w').write('\n'.join(out))
import os; os.makedirs('dem',exist_ok=True)
for la0 in (-9,-8):
  res=1/360; n=360; xs=110+np.arange(n)*res+res/2; ys=la0+1-np.arange(n)*res-res/2
  X,Y=np.meshgrid(xs,ys); Z=(80+600*np.exp(-((X-110.43)**2+(Y+7.55)**2)/0.02)+250*((X>110.47)&(Y<-7.8))+30*np.sin(X*40)).astype('float32')
  ns=f"S{abs(la0):02d}"; name=f"Copernicus_DSM_COG_10_{ns}_00_E110_00_DEM"
  with rasterio.open(f'dem/{name}.tif','w',driver='GTiff',height=n,width=n,count=1,dtype='float32',crs='EPSG:4326',transform=from_origin(110,la0+1,res,res)) as d: d.write(Z,1)
print('nodes',len(lats)*len(lons))
