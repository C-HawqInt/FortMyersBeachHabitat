"""Download SFWMD Land Cover Land Use editions for the study-area box from the district's map services.

Writes one GeoJSON (EPSG:2881) per edition to <raw>/Mangroves/SFWMD_LCLU/. Every class is kept so the
pipeline can report what lost mangroves became; the mangrove class is FLUCCS 6120.

Usage:
  python fetch_sfwmd_lclu.py --raw "D:/CHAWQ/FortMyersBeach/GIS_Data"
  python fetch_sfwmd_lclu.py --raw ... --edition SFWMD_LCLU_2024_2026   # a future edition, same pattern
"""
import argparse, json, os, urllib.parse, urllib.request

BASE = "https://geoweb.sfwmd.gov/agsext2/rest/services/LandCoverLandUse"
EDITIONS = ["SFWMD_LCLU_1995", "SFWMD_LCLU_1999", "SFWMD_LCLU_2004_2005", "SFWMD_LCLU_2008_2009",
            "SFWMD_LCLU_2014_2016", "SFWMD_LCLU_2017_2019", "SFWMD_LCLU_2021_2023"]
BBOX_2881 = [337348.54, 729921.89, 384689.70, 783159.34]  # study area in EPSG:2881 (US ft)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", required=True)
    ap.add_argument("--edition", action="append", help="service name(s); default: all known editions")
    a = ap.parse_args()
    out = os.path.join(a.raw, "Mangroves", "SFWMD_LCLU"); os.makedirs(out, exist_ok=True)
    for s in a.edition or EDITIONS:
        q = {"where": "1=1", "geometry": ",".join(map(str, BBOX_2881)), "geometryType": "esriGeometryEnvelope", "inSR": "2881",
             "spatialRel": "esriSpatialRelIntersects", "outFields": "*", "returnGeometry": "true", "outSR": "2881", "f": "geojson"}
        req = urllib.request.Request(f"{BASE}/{s}/MapServer/0/query?" + urllib.parse.urlencode(q), headers={"User-Agent": "Mozilla/5.0"})
        data = urllib.request.urlopen(req, timeout=300).read()
        d = json.loads(data)
        if d.get("exceededTransferLimit"):
            print(s, "WARNING: more features than one request returns; add paging")
        with open(os.path.join(out, f"{s}_FMBbox.geojson"), "wb") as f:
            f.write(data)
        print(s, len(d.get("features", [])), "features")


if __name__ == "__main__":
    main()
