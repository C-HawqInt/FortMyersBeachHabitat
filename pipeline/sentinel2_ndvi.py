"""Download dry-season (January-April) Sentinel-2 L2A median NDVI composites for the study area.

Source: Sentinel-2 Level-2A surface reflectance from Microsoft Planetary Computer (no account needed).
Each output GeoTIFF (EPSG:32617, 10 m) has band 1 = median NDVI of cloud-free observations, band 2 = count.
Scenes processed with baseline 04.00 or later have the 1000 DN offset removed before NDVI is computed.
About 100 seconds per year.

Usage:
  python sentinel2_ndvi.py --raw "D:/CHAWQ/FortMyersBeach/GIS_Data" 2017 2018 ... 2026
"""
import argparse, os, warnings
import numpy as np, rasterio
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from pyproj import Transformer
import pystac_client, planetary_computer as pc

warnings.filterwarnings("ignore")
GOOD_SCL = [4, 5, 6, 7, 11]  # vegetation, bare, water, unclassified, snow; drops cloud, shadow, cirrus, saturated


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("years", nargs="+", type=int)
    ap.add_argument("--raw", required=True)
    ap.add_argument("--out", default="Mangroves/Sentinel2_NDVI")
    ap.add_argument("--bbox", default="-81.9735,26.3394,-81.8299,26.4850", help="lon/lat: west,south,east,north")
    ap.add_argument("--months", default="01-01/04-30")
    a = ap.parse_args()
    out = os.path.join(a.raw, a.out); os.makedirs(out, exist_ok=True)
    bbox = [float(v) for v in a.bbox.split(",")]
    t = Transformer.from_crs(4326, 32617, always_xy=True)
    xs, ys = zip(*[t.transform(x, y) for x in bbox[::2] for y in bbox[1::2]])
    x0, x1 = np.floor(min(xs) / 10) * 10, np.ceil(max(xs) / 10) * 10
    y0, y1 = np.floor(min(ys) / 10) * 10, np.ceil(max(ys) / 10) * 10
    W, H = int((x1 - x0) / 10), int((y1 - y0) / 10); tr = from_origin(x0, y1, 10, 10)
    cat = pystac_client.Client.open("https://planetarycomputer.microsoft.com/api/stac/v1", modifier=pc.sign_inplace)
    m0, m1 = a.months.split("/")
    for yr in a.years:
        fn = os.path.join(out, f"S2_NDVI_DrySeason_{yr}.tif")
        if os.path.exists(fn):
            print(yr, "exists, skipping"); continue
        items = list(cat.search(collections=["sentinel-2-l2a"], bbox=bbox, datetime=f"{yr}-{m0}/{yr}-{m1}",
                                query={"eo:cloud_cover": {"lt": 40}}).items())
        stack = []
        for it in items:
            try:
                def rd(band, res):
                    with rasterio.open(it.assets[band].href) as src, WarpedVRT(src, crs="EPSG:32617", transform=tr, width=W, height=H, resampling=res) as v:
                        return v.read(1).astype("float32")
                scl = rd("SCL", Resampling.nearest); ok = np.isin(scl, GOOD_SCL)
                if ok.mean() < 0.05: continue
                off = 1000 if float(it.properties.get("s2:processing_baseline", "0")) >= 4.0 else 0
                r = (rd("B04", Resampling.bilinear) - off) / 10000; n = (rd("B08", Resampling.bilinear) - off) / 10000
                nd = np.where(ok & (r + n > 0), (n - r) / (n + r + 1e-6), np.nan); nd[scl == 0] = np.nan
                stack.append(nd.astype("float32"))
            except Exception as e:
                print(yr, it.id, "skipped:", e)
        if not stack:
            print(yr, "no usable scenes"); continue
        S = np.stack(stack)
        prof = dict(driver="GTiff", width=W, height=H, count=2, dtype="float32", crs="EPSG:32617", transform=tr, compress="deflate", nodata=np.nan)
        with rasterio.open(fn, "w", **prof) as d:
            d.write(np.nanmedian(S, axis=0).astype("float32"), 1); d.write(np.sum(~np.isnan(S), axis=0).astype("float32"), 2)
            d.set_band_description(1, "median NDVI"); d.set_band_description(2, "valid observations")
            d.update_tags(scenes=len(stack), season=f"{yr}-{m0}/{yr}-{m1}", source="Sentinel-2 L2A, Microsoft Planetary Computer")
        print(yr, f"{len(stack)} of {len(items)} scenes used ->", fn)


if __name__ == "__main__":
    main()
