"""Build two measured 12 km terrain patches from Mapzen Skadi HGT tiles."""
import array,base64,gzip,sys,math,json
from pathlib import Path
def patch(name,filename,lat,lon):
    raw=array.array('h')
    raw.frombytes(gzip.decompress(Path(filename).read_bytes()))
    if sys.byteorder=='little':
        raw.byteswap()
    assert len(raw)==3601**2
    heights=array.array('h')
    for y in range(-96,97):
        j=round((math.ceil(lat)-lat+y*62.5/111320)*3600)
        for x in range(-96,97):
            i=round((lon-math.floor(lon)+x*62.5/(111320*math.cos(math.radians(lat))))*3600)
            assert 0<=i<=3600 and 0<=j<=3600
            heights.append(raw[j*3601+i])
    assert min(heights)>0
    print(name,min(heights),max(heights),heights[len(heights)//2])
    if sys.byteorder!='little':
        heights.byteswap()
    return {"name":name,"lat":lat,"lon":lon,"samples":base64.b64encode(heights.tobytes()).decode()}
if __name__=='__main__':
    result=[patch("Йосемити",sys.argv[1],37.744,-119.589),patch("Лаутербруннен",sys.argv[2],46.57,7.907)]
    Path(__file__).with_name('data').joinpath('terrain.json').write_text(json.dumps(result,ensure_ascii=False))
