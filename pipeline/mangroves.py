"""Mangrove extent and condition for the Fort Myers Beach study area.

Extent: SFWMD Land Cover Land Use editions, FLUCCS code 6120 (Mangrove Swamp).
Condition: dry-season Sentinel-2 NDVI composites (see sentinel2_ndvi.py), compared inside the
pre-storm mangrove footprint to measure canopy loss and recovery after Hurricanes Ian, Helene and Milton.
"""
import glob, os
import numpy as np, pandas as pd, geopandas as gpd
import rasterio, rasterio.features as rf
from rasterio.warp import reproject, Resampling
from shapely.geometry import shape, MultiPolygon
from shapely.ops import unary_union
from scipy import stats

ACRE = 4046.8564224


def _polyonly(geom):
    from build import polyonly
    return polyonly(geom)


def acres(g):
    return 0.0 if g is None or g.is_empty else g.area / ACRE


def load_editions(cfg, raw, crs, study):
    """Returns {year: clipped GeoDataFrame of all land cover} and {year: mangrove geometry}."""
    m = cfg["mangroves"]; codes = set(m["codes"]); fld = m["code_field"]
    sa = gpd.GeoDataFrame(geometry=[study], crs=crs)
    lc, mg = {}, {}
    for e in m["editions"]:
        path = glob.glob(os.path.join(raw, e["path"]))
        if not path:
            raise FileNotFoundError(e["path"])
        g = gpd.read_file(path[0]).to_crs(crs)
        g["geometry"] = g.geometry.buffer(0)
        c = gpd.clip(g, sa)
        c = c[~c.is_empty]
        lc[e["year"]] = c
        mg[e["year"]] = unary_union(c[c[fld].isin(codes)].geometry.values).intersection(study)
        print(f"  mangroves {e['label']}: {acres(mg[e['year']]):,.1f} ac")
    return lc, mg


def extent_change(cfg, lc, mg, years, crs, out):
    m = cfg["mangroves"]; lvl = m.get("context_field", "LEVEL_1_LANDUSE_DESCRIPTION")
    lab = {e["year"]: e["label"] for e in m["editions"]}
    pairs = list(zip(years[:-1], years[1:])) + [(years[0], years[-1])]
    rows, ctx, feats = [], [], []
    for a, b in pairs:
        A_, B_ = mg[a], mg[b]
        gain, loss, stab = B_.difference(A_), A_.difference(B_), A_.intersection(B_)
        s0, s1 = acres(A_), acres(B_)
        rows.append({"PERIOD": f"{a}-{b}", "FROM_LABEL": lab[a], "TO_LABEL": lab[b], "YEARS": b - a, "START_AC": s0, "END_AC": s1,
                     "GAIN_AC": acres(gain), "LOSS_AC": acres(loss), "STABLE_AC": acres(stab), "NET_AC": s1 - s0,
                     "NET_PCT": (s1 - s0) / s0 * 100 if s0 else np.nan, "NET_AC_PER_YR": (s1 - s0) / (b - a),
                     "PCT_OF_START_RETAINED": acres(stab) / s0 * 100 if s0 else np.nan})
        for g, kind in [(gain, "Gain"), (loss, "Loss"), (stab, "Stable")]:
            p = _polyonly(g)
            if p is not None and p.area > 1:
                feats.append({"PERIOD": f"{a}-{b}", "CHANGE": kind, "ACRES": round(acres(p), 3), "geometry": p})
        # what lost mangrove became, and what new mangrove used to be
        for g, kind, ref in [(loss, "Loss: now mapped as", lc[b]), (gain, "Gain: previously mapped as", lc[a])]:
            if g.is_empty:
                continue
            hit = ref[ref.intersects(g)]
            ar = hit.geometry.intersection(g).area / ACRE
            for k, v in ar.groupby(hit[lvl]).sum().items():
                ctx.append({"PERIOD": f"{a}-{b}", "DIRECTION": kind, "CLASS": k, "ACRES": v})
    cg = gpd.GeoDataFrame(feats, crs=crs)
    out.layer(cg, "Mangrove_Change_FMB")
    return pd.DataFrame(rows), pd.DataFrame(ctx), cg


def persistence(mg, years, study, crs, out, res=5):
    """Number of editions mapping mangrove at each 5 m cell (raster count, then vectorized)."""
    from rasterio.transform import from_origin
    x0, y0, x1, y1 = study.bounds
    w, h = int(np.ceil((x1 - x0) / res)), int(np.ceil((y1 - y0) / res))
    tr = from_origin(x0, y1, res, res)
    cnt = np.zeros((h, w), "uint8")
    for y in years:
        if not mg[y].is_empty:
            cnt += rf.rasterize([(mg[y], 1)], out_shape=(h, w), transform=tr, fill=0, dtype="uint8")
    rows = []
    geoms = {}
    for geom, val in rf.shapes(cnt, mask=cnt > 0, transform=tr):
        geoms.setdefault(int(val), []).append(shape(geom))
    for n in sorted(geoms):
        p = MultiPolygon(geoms[n])  # raster shapes never overlap, so no union is needed
        rows.append({"YEARS_PRESENT": n, "ACRES": float((cnt == n).sum() * res * res / ACRE), "geometry": p})
    pg = gpd.GeoDataFrame(rows, crs=crs)
    out.layer(pg, "Mangrove_Persistence_FMB")
    return pg


def trend(mg, years):
    yrs = np.array(years, float); tot = np.array([acres(mg[y]) for y in years])
    lr, kt, ts = stats.linregress(yrs, tot), stats.kendalltau(yrs, tot), stats.theilslopes(tot, yrs)
    return pd.DataFrame([
        {"TEST": "OLS linear regression", "SLOPE_AC_PER_YR": lr.slope, "R2": lr.rvalue ** 2, "P": lr.pvalue, "N": len(years)},
        {"TEST": "Theil-Sen slope (95% CI)", "SLOPE_AC_PER_YR": ts.slope, "N": len(years), "CI_LOW": ts.low_slope, "CI_HIGH": ts.high_slope},
        {"TEST": "Mann-Kendall (Kendall tau)", "R2": kt.statistic, "P": kt.pvalue, "N": len(years)}])


def ndvi_condition(cfg, raw, mg, crs, out):
    """NDVI time series inside the pre-storm mangrove footprint, plus impact and recovery classes."""
    n = cfg["mangroves"].get("ndvi")
    if not n:
        return None
    files = sorted(glob.glob(os.path.join(raw, n["dir"], "S2_NDVI_DrySeason_*.tif")))
    if not files:
        print("  no NDVI composites found; skipping condition analysis")
        return None
    yrs = [int(os.path.basename(f)[-8:-4]) for f in files]
    with rasterio.open(files[0]) as s:
        tr, shp, rcrs = s.transform, (s.height, s.width), s.crs
    foot = gpd.GeoSeries([mg[n["footprint_year"]]], crs=crs).to_crs(rcrs).iloc[0]
    mask = rf.rasterize([(foot, 1)], out_shape=shp, transform=tr, fill=0, dtype="uint8").astype(bool)
    nd = {}
    for f, y in zip(files, yrs):
        with rasterio.open(f) as s:
            nd[y] = s.read(1)
    rows = []
    for y in yrs:
        v = nd[y][mask]; v = v[~np.isnan(v)]
        rows.append({"YEAR": y, "MEDIAN_NDVI": float(np.median(v)), "P25": float(np.percentile(v, 25)), "P75": float(np.percentile(v, 75)),
                     "PCT_PIXELS_NDVI_LT_0_5": float((v < 0.5).mean() * 100), "PIXELS": int(v.size)})
    ts = pd.DataFrame(rows)
    pre = n["pre_year"]; th_m, th_s = n["drop_moderate"], n["drop_severe"]
    px_ac = abs(tr.a * tr.e) / ACRE
    cls_rows, feats = [], []
    for post in n["compare_years"]:
        if post not in nd or pre not in nd:
            continue
        d = nd[post] - nd[pre]
        c = np.zeros(shp, "uint8")
        c[mask & (d <= -th_s)] = 4
        c[mask & (d > -th_s) & (d <= -th_m)] = 3
        c[mask & (d > -th_m) & (d < th_m)] = 2
        c[mask & (d >= th_m)] = 1
        c[mask & np.isnan(d)] = 0
        names = {4: "Severe decline", 3: "Moderate decline", 2: "Little change", 1: "Greener"}
        vals = d[mask & ~np.isnan(d)]
        w = stats.wilcoxon(nd[post][mask & ~np.isnan(d)], nd[pre][mask & ~np.isnan(d)])
        for k, nm in names.items():
            cls_rows.append({"COMPARISON": f"{pre}-{post}", "CLASS": nm, "ACRES": float((c == k).sum() * px_ac),
                             "PCT_OF_FOOTPRINT": float((c == k).sum() / mask.sum() * 100)})
        cls_rows.append({"COMPARISON": f"{pre}-{post}", "CLASS": "Median NDVI change", "ACRES": float(np.median(vals)), "PCT_OF_FOOTPRINT": np.nan,
                         "WILCOXON_P": float(w.pvalue)})
        for geom, val in rf.shapes(c, mask=c > 0, transform=tr):
            feats.append({"COMPARISON": f"{pre}-{post}", "CONDITION": names[int(val)], "geometry": shape(geom)})
    grp = {}
    for f in feats:
        grp.setdefault((f["COMPARISON"], f["CONDITION"]), []).append(f["geometry"])
    cg = gpd.GeoDataFrame([{"COMPARISON": k[0], "CONDITION": k[1], "geometry": MultiPolygon(v)} for k, v in grp.items()], crs=rcrs).to_crs(crs)
    cg["ACRES"] = (cg.area / ACRE).round(2)
    out.layer(cg, "Mangrove_Condition_NDVI")
    return {"timeseries": ts, "classes": pd.DataFrame(cls_rows), "gdf": cg}


def run(cfg, raw, crs, study, out):
    lc, mg = load_editions(cfg, raw, crs, study)
    years = sorted(mg)
    chg, ctx, cg = extent_change(cfg, lc, mg, years, crs, out)
    pg = persistence(mg, years, study, crs, out)
    tr = trend(mg, years)
    cond = ndvi_condition(cfg, raw, mg, crs, out)
    areas = pd.DataFrame([{"YEAR": y, "LABEL": e["label"], "ACRES": acres(mg[y])}
                          for e in cfg["mangroves"]["editions"] for y in [e["year"]]])
    return dict(mg=mg, years=years, areas=areas, change=chg, context=ctx, change_gdf=cg, persist=pg, trend=tr, cond=cond)
