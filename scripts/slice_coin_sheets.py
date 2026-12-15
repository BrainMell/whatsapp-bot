from PIL import Image
import numpy as np
from scipy import ndimage as ndi
SHEETS={'coin':'1002218251','pouch':'1002218252','stack':'1002218253'}
METALS=['silver','gold','bronze']
def cut(path,thr=234):
    im=Image.open(path).convert('RGB'); a=np.array(im).astype(np.float32)
    near=(a.min(axis=2)>=thr)
    lab,n=ndi.label(near)
    border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
    bg=np.isin(lab,list(border))
    obj=~bg
    obj=ndi.binary_opening(obj,iterations=1)
    lab2,n2=ndi.label(obj); sizes=ndi.sum(obj,lab2,range(1,n2+1))
    keep=np.isin(lab2,[i+1 for i,s in enumerate(sizes) if s>260])
    obj=ndi.binary_fill_holes(keep)
    return im,a,obj
def decontam(a,obj):
    er=ndi.binary_erosion(obj,iterations=2)
    idx=ndi.distance_transform_edt(~er,return_distances=False,return_indices=True)
    out=a.copy(); edge=obj&~er
    out[edge]=a[idx[0][edge],idx[1][edge]]
    alpha=ndi.gaussian_filter(obj.astype(np.float32),0.8)
    alpha=np.clip((alpha-0.25)/0.55,0,1)
    return np.dstack([np.clip(out,0,255),alpha*255]).astype(np.uint8)
def bands(proj,n,minw=6):
    """split a 1-D occupancy projection into n bands separated by its n-1 widest empty gaps"""
    occ=proj>0; idx=np.where(occ)[0]; lo,hi=idx[0],idx[-1]
    gaps=[]; start=None
    for x in range(lo,hi+1):
        if not occ[x]:
            if start is None: start=x
        elif start is not None:
            gaps.append((x-start,start,x)); start=None
    gaps=sorted(gaps,reverse=True)[:n-1]; gaps=sorted(gaps,key=lambda g:g[1])
    edges=[lo]+[ (g[1]+g[2])//2 for g in gaps]+[hi+1]
    return [(edges[k],edges[k+1]) for k in range(n)]
def items(obj):
    cols=bands(obj.sum(axis=0),5); rows=bands(obj.sum(axis=1),3)
    return [[(c0,r0,c1,r1) for (c0,c1) in cols] for (r0,r1) in rows]
if __name__=='__main__':
    import json,os
    os.makedirs('out',exist_ok=True); man={}
    for kind,f in SHEETS.items():
        im,a,obj=cut(f'/mnt/user-data/uploads/{f}.jpg',214 if kind in ('coin','stack') else 234); rows=items(obj)
        if kind in ('coin','stack'):
            mx=a.max(axis=2); mn=a.min(axis=2); sat=(mx-mn)/np.maximum(mx,1)
            grey=(sat<0.15)&(mx>150)            # pale grey drop-shadow, not metal (gold/bronze are strongly saturated)
            for ri in (1,2):
                r0,r1=rows[ri][0][1],rows[ri][0][3]
                band=np.zeros_like(obj); band[r0:r1]=True
                obj=obj&~(grey&band)
            obj=ndi.binary_opening(obj,iterations=1)
            lab2,n2=ndi.label(obj); sz=ndi.sum(obj,lab2,range(1,n2+1)); obj=np.isin(lab2,[i+1 for i,v in enumerate(sz) if v>180])
            obj=ndi.binary_fill_holes(obj)
        rgba=decontam(a,obj)
        print(kind,[len(r) for r in rows])
        for ri,row in enumerate(rows):
            for ci,b in enumerate(row):
                x0,y0,x1,y1=[max(0,v) for v in (b[0]-4,b[1]-4,b[2]+4,b[3]+4)]
                tile=Image.fromarray(rgba[y0:y1,x0:x1]); bb=tile.getbbox(); tile=tile.crop(bb)
                name=f'{kind}_{METALS[ri]}_{ci+1}.png'; tile.save('out/'+name); man[name]=tile.size
    json.dump(man,open('out/manifest.json','w'))
