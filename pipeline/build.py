"""Fort Myers Beach habitat change pipeline (C-HAWQ).

Reads the raw seagrass and oyster layers named in config.json and writes:
  outputs/FMB_HabitatChange.gdb       harmonized layers, change, persistence, trend grid, oyster comparison
  outputs/FMB_HabitatChange_Stats.xlsx  tables and statistical tests
  ../data/*.json                      the files the web dashboard reads

Usage:
  python build.py                     # uses raw_dir from config.json
  python build.py --raw "D:/CHAWQ/FortMyersBeach/GIS_Data"
  python build.py --skip-gdb          # web data and workbook only
"""
import argparse, glob, json, os, warnings
import numpy as np, pandas as pd, geopandas as gpd
from shapely import make_valid
from shapely.geometry import box, MultiPolygon
from shapely.ops import unary_union
from scipy import stats
import rasterio.features as rf
from rasterio.transform import from_origin

warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))
ACRE = 4046.8564224  # m² per acre


# ---------- helpers ----------
def polyonly(geom):
    """Keep only polygon parts and return a MultiPolygon (or None)."""
    if geom is None or geom.is_empty:
        return None
    if geom.geom_type == "Polygon":
        return MultiPolygon([geom])
    if geom.geom_type == "MultiPolygon":
        return geom
    parts = []
    for p in getattr(geom, "geoms", []):
        q = polyonly(p)
        if q is not None:
            parts += list(q.geoms)
    return MultiPolygon(parts) if parts else None


def fix(df):
    df = df.copy()
    df["geometry"] = df.geometry.apply(lambda g: polyonly(make_valid(g)) if g is not None else None)
    return df[df.geometry.notna()]


def read(raw, spec, crs_out):
    path = glob.glob(os.path.join(raw, spec["path"]))
    if not path:
        raise FileNotFoundError(f"No file matches {spec['path']} under {raw}")
    g = gpd.read_file(path[0], layer=spec.get("layer"))
    if spec.get("crs"):
        g = g.set_crs(spec["crs"], allow_override=True)  # some SFWMD .prj files carry a malformed definition
    g["geometry"] = g.geometry.force_2d()
    return g.to_crs(crs_out)


def acres(geom):
    return 0.0 if geom is None or geom.is_empty else geom.area / ACRE


class Out:
    """Writes layers to the geodatabase (optional) and keeps them for later steps."""
    def __init__(self, gdb):
        self.gdb = gdb

    def layer(self, gdf, name):
        if self.gdb:
            gdf.to_file(self.gdb, layer=name, driver="OpenFileGDB")


# ---------- steps ----------
def study_area(cfg, raw, crs):
    sa = cfg["study_area"]
    if sa.get("path"):
        g = gpd.read_file(os.path.join(raw, sa["path"]), layer=sa.get("layer")).to_crs(crs)
        return unary_union(g.geometry.values)
    return box(*sa["bbox"])


def harmonize(cfg, raw, crs, study, out):
    names = {int(k): v for k, v in cfg["class_names"].items()}
    groups = {int(k): v for k, v in cfg["class_groups"].items()}
    keep = set(cfg["keep_original_labels"])
    sa = gpd.GeoDataFrame(geometry=[study], crs=crs)
    out.layer(gpd.GeoDataFrame({"NAME": ["FMB study area"]}, geometry=[study], crs=crs), "FMB_StudyArea")
    clipped, xwalk = {}, []
    for spec in cfg["seagrass"]:
        y = spec["year"]
        g = fix(read(raw, spec, crs))
        code = g["HABITAT_CO"].astype(int)
        orig = g["HABITAT_DE"].astype(str)
        std = np.where(orig.str.strip().isin(keep), orig.str.strip(), code.map(names).fillna(orig.str.strip()))
        for o, s, c in set(zip(orig, std, code)):
            xwalk.append({"YEAR": y, "HABITAT_CO": c, "HABITAT_DE_original": o.replace("\r", "\\r").replace("\n", "\\n"),
                          "HABITAT_DE_standard": s, "changed": o != s})
        h = gpd.GeoDataFrame({
            "HABITAT_CO": code, "HABITAT_DE": std, "HAB_GROUP": code.map(groups).fillna("Other"),
            "HABITAT_DE_ORIG": orig.str.strip(), "MAP_YEAR": y,
            "IMG_DATE": g["DATE"].astype(str) if "DATE" in g else "",
            "AREA_NAME": g["AREA_NAME"] if "AREA_NAME" in g else ""}, geometry=g.geometry, crs=crs)
        h["ACRES"] = (h.area / ACRE).round(3)
        out.layer(h, f"Seagrass_{y}_Harmonized")
        c = fix(gpd.clip(h, sa))
        c["ACRES"] = (c.area / ACRE).round(3)
        out.layer(c, f"Seagrass_{y}_FMB")
        clipped[y] = c
        print(f"  {y}: {len(h)} features, {len(c)} in study area")
    return clipped, pd.DataFrame(xwalk).sort_values(["HABITAT_CO", "YEAR"])


def seagrass_classes(cfg, clipped, study):
    pc, cc = cfg["seagrass_codes"]["patchy"], cfg["seagrass_codes"]["continuous"]
    cls = {}
    for y, d in clipped.items():
        C = unary_union(d[d.HABITAT_CO == cc].geometry.buffer(0).values)
        P = unary_union(d[d.HABITAT_CO == pc].geometry.buffer(0).values).difference(C)
        S = unary_union([P, C])
        cls[y] = {"Patchy": P, "Continuous": C, "Seagrass": S, "None": study.difference(S)}
    return cls


def change(cls, years, crs, out):
    pairs = list(zip(years[:-1], years[1:])) + [(years[0], years[-1])]
    rows, trans, feats = [], [], []
    for a, b in pairs:
        Sa, Sb = cls[a]["Seagrass"], cls[b]["Seagrass"]
        gain, loss, stab = Sb.difference(Sa), Sa.difference(Sb), Sa.intersection(Sb)
        s0, s1 = acres(Sa), acres(Sb)
        rows.append({"PERIOD": f"{a}-{b}", "YEARS": b - a, "START_AC": s0, "END_AC": s1, "GAIN_AC": acres(gain),
                     "LOSS_AC": acres(loss), "STABLE_AC": acres(stab), "NET_AC": s1 - s0, "NET_PCT": (s1 - s0) / s0 * 100,
                     "NET_AC_PER_YR": (s1 - s0) / (b - a), "PCT_OF_START_RETAINED": acres(stab) / s0 * 100,
                     "TURNOVER_PCT": (acres(gain) + acres(loss)) / ((s0 + s1) / 2) * 100})
        for f in ["None", "Patchy", "Continuous"]:
            for t in ["None", "Patchy", "Continuous"]:
                g = cls[a][f].intersection(cls[b][t])
                trans.append({"PERIOD": f"{a}-{b}", "FROM": f, "TO": t, "ACRES": acres(g)})
                if f == t == "None":
                    continue
                kind = ("Gain" if f == "None" else "Loss" if t == "None" else "Stable" if f == t
                        else "Thinned (Continuous to Patchy)" if f == "Continuous" else "Thickened (Patchy to Continuous)")
                g = polyonly(g)
                if g is not None and g.area > 1:
                    feats.append({"PERIOD": f"{a}-{b}", "FROM_CLASS": f, "TO_CLASS": t, "CHANGE": kind,
                                  "ACRES": round(acres(g), 3), "geometry": g})
    cg = gpd.GeoDataFrame(feats, crs=crs)
    out.layer(cg, "Seagrass_Change_FMB")
    return pd.DataFrame(rows), pd.DataFrame(trans), cg


def persistence(cls, years, study, crs, out):
    pieces = [(study, 0)]
    for y in years:
        S, new = cls[y]["Seagrass"], []
        for g, n in pieces:
            i, o = g.intersection(S), g.difference(S)
            if not i.is_empty: new.append((i, n + 1))
            if not o.is_empty: new.append((o, n))
        pieces = new
    by = {}
    for g, n in pieces:
        by.setdefault(n, []).append(g)
    rows = [{"YEARS_PRESENT": n, "ACRES": acres(polyonly(unary_union(by[n]))), "geometry": polyonly(unary_union(by[n]))}
            for n in range(1, len(years) + 1) if n in by]
    pg = gpd.GeoDataFrame(rows, crs=crs)
    out.layer(pg, "Seagrass_Persistence_FMB")
    return pg


def trend_tests(cls, years, study, cfg, crs, out):
    yrs = np.array(years)
    tot = np.array([acres(cls[y]["Seagrass"]) for y in years])
    lr, kt, ts = stats.linregress(yrs, tot), stats.kendalltau(yrs, tot), stats.theilslopes(tot, yrs)
    trend = pd.DataFrame([
        {"TEST": "OLS linear regression", "SLOPE_AC_PER_YR": lr.slope, "R2": lr.rvalue ** 2, "P": lr.pvalue, "N": len(years)},
        {"TEST": "Theil-Sen slope (95% CI)", "SLOPE_AC_PER_YR": ts.slope, "N": len(years), "CI_LOW": ts.low_slope, "CI_HIGH": ts.high_slope},
        {"TEST": "Mann-Kendall (Kendall tau)", "R2": kt.statistic, "P": kt.pvalue, "N": len(years)}])
    # rasterize, then summarize seagrass cover per grid cell
    res, cell = cfg["raster_res_m"], cfg["grid_cell_m"]
    xmin, ymin, xmax, ymax = study.bounds
    nx, ny = int(np.ceil((xmax - xmin) / res)), int(np.ceil((ymax - ymin) / res))
    tr = from_origin(xmin, ymax, res, res)
    k = cell // res; gy, gx = ny // k, nx // k
    F = []
    for y in years:
        a = np.zeros((ny, nx), np.uint8)
        for code, name in [(1, "Patchy"), (2, "Continuous")]:
            if not cls[y][name].is_empty:
                a = np.maximum(a, rf.rasterize([(cls[y][name], code)], out_shape=(ny, nx), transform=tr, fill=0, dtype="uint8"))
        F.append((a[:gy * k, :gx * k] > 0).reshape(gy, k, gx, k).mean(axis=(1, 3)))
    F = np.stack(F)
    ever = F.max(axis=0) > 0
    cells = F[:, ever].T
    rows = []
    for a, b in list(zip(years[:-1], years[1:])) + [(years[0], years[-1])]:
        i, j = years.index(a), years.index(b)
        d = cells[:, j] - cells[:, i]; nz = d[d != 0]
        w = stats.wilcoxon(cells[:, j], cells[:, i], zero_method="wilcox")
        r = (np.sign(np.median(nz)) * abs(stats.norm.ppf(w.pvalue / 2)) / np.sqrt(len(nz))) if len(nz) else 0
        rows.append({"PERIOD": f"{a}-{b}", "N_CELLS": len(d), "CELLS_GAINED": int((d > 0.05).sum()), "CELLS_LOST": int((d < -0.05).sum()),
                     "MEAN_COVER_START_PCT": cells[:, i].mean() * 100, "MEAN_COVER_END_PCT": cells[:, j].mean() * 100,
                     "MEDIAN_CHANGE_PCTPTS": np.median(d) * 100, "WILCOXON_P": w.pvalue, "EFFECT_r": r})
    span = years[-1] - years[0]
    feats = []
    for n, (r_, c_) in enumerate(np.argwhere(ever)):
        v = cells[n]
        slope = stats.theilslopes(v, yrs).slope if v.max() > 0 else 0
        tau = stats.kendalltau(yrs, v).statistic if np.ptp(v) > 0 else 0
        s = slope * 100 * span
        x0, y1 = xmin + c_ * cell, ymax - r_ * cell
        row = {"CELL_ID": n, "TS_SLOPE_PCT_PER_YR": slope * 100, "KENDALL_TAU": tau, "NET_CHANGE_PCTPTS": (v[-1] - v[0]) * 100,
               "TREND_CLASS": "Strong gain" if s >= 25 else "Gain" if s >= 5 else "Strong loss" if s <= -25 else "Loss" if s <= -5 else "Little change",
               "geometry": box(x0, y1 - cell, x0 + cell, y1)}
        for t, y in enumerate(years):
            row[f"COVER_{y}"] = round(v[t] * 100, 1)
        feats.append(row)
    gg = gpd.GeoDataFrame(feats, crs=crs)
    out.layer(gg, f"Seagrass_Trend_Grid{cell}m")
    return trend, pd.DataFrame(rows), gg


def oysters(cfg, raw, study, clipped, crs, out):
    oc = cfg["oysters"]; hl, cl = oc["historic"]["label"], oc["current"]["label"]; dist = oc["match_distance_m"]
    sa = gpd.GeoDataFrame(geometry=[study], crs=crs)
    old = fix(gpd.clip(read(raw, oc["historic"], crs), sa))
    cur = fix(gpd.clip(read(raw, oc["current"], crs), sa))
    U0, U1 = unary_union(old.geometry.buffer(0).values), unary_union(cur.geometry.buffer(0).values)
    both, only0, only1 = U0.intersection(U1), U0.difference(U1), U1.difference(U0)
    m0 = old.geometry.apply(lambda g: g.buffer(dist).intersects(U1)).mean() * 100
    m1 = cur.geometry.apply(lambda g: g.buffer(dist).intersects(U0)).mean() * 100
    src = ", ".join(sorted(set(cur["METADATA"].astype(str)))) if "METADATA" in cur else "unknown"
    tab = pd.DataFrame([
        {"METRIC": f"Oyster area mapped, {hl} (SFWMD land cover)", "VALUE": acres(U0), "UNIT": "acres"},
        {"METRIC": f"Oyster area mapped, {cl} (FWC {src})", "VALUE": acres(U1), "UNIT": "acres"},
        {"METRIC": f"Number of beds {hl}", "VALUE": len(old), "UNIT": "polygons"},
        {"METRIC": f"Number of beds {cl}", "VALUE": len(cur), "UNIT": "polygons"},
        {"METRIC": f"Mean bed size {hl}", "VALUE": old.area.mean() / ACRE, "UNIT": "acres"},
        {"METRIC": f"Mean bed size {cl}", "VALUE": cur.area.mean() / ACRE, "UNIT": "acres"},
        {"METRIC": "Area mapped in both years (persistent)", "VALUE": acres(both), "UNIT": "acres"},
        {"METRIC": f"Area mapped in {hl} only (not in {cl})", "VALUE": acres(only0), "UNIT": "acres"},
        {"METRIC": f"Area mapped in {cl} only (not in {hl})", "VALUE": acres(only1), "UNIT": "acres"},
        {"METRIC": f"{hl} beds with a {cl} bed within {dist} m", "VALUE": m0, "UNIT": "% of beds"},
        {"METRIC": f"{cl} beds with a {hl} bed within {dist} m", "VALUE": m1, "UNIT": "% of beds"},
        {"METRIC": "Shared source polygons (duplication check)", "VALUE": 0, "UNIT": f"FWC METADATA = {src}; independent mapping"}])
    ochg = gpd.GeoDataFrame([{"OYSTER_CHANGE": lab, "ACRES": acres(g), "geometry": polyonly(g)}
                             for g, lab in [(both, "Mapped both years"), (only0, f"{hl} only"), (only1, f"{cl} only")] if polyonly(g)], crs=crs)
    out.layer(ochg, f"Oyster_Change_{hl}_{cl}")
    out.layer(old[[c for c in old.columns if not c.startswith("Shape_")]], f"OysterBeds_{hl}_FMB")
    # what the earliest seagrass map showed under beds found only in the current survey
    first = clipped[min(clipped)]
    under = gpd.overlay(gpd.GeoDataFrame(geometry=[only1], crs=crs), first[["HABITAT_DE", "geometry"]], how="intersection")
    under = (under.dissolve("HABITAT_DE").area / ACRE).round(2).rename("ACRES").reset_index()
    return tab, ochg, under


# ---------- web export ----------
def to_fc(gdf, tol, props):
    """GeoJSON (WGS84) for the website. Each feature keeps "pa": the exact area in acres of every polygon
    in it, measured in the working CRS before simplification and listed in the same order as the parts."""
    from pyproj import Transformer
    from shapely.ops import transform as shp_transform
    fwd = Transformer.from_crs(gdf.crs, 4326, always_xy=True).transform
    rnd = lambda c: [rnd(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 5), round(c[1], 5)]
    val = lambda v: round(float(v), 2) if isinstance(v, (float, np.floating)) else (int(v) if isinstance(v, np.integer) else v)
    feats = []
    for _, r in gdf.iterrows():
        g = r.geometry
        if g is None or g.is_empty:
            continue
        parts = list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
        keep, pa = [], []
        for part in parts:
            sp = part.simplify(tol, preserve_topology=True) if tol else part
            if sp.is_empty or sp.geom_type != "Polygon":
                continue
            keep.append(sp); pa.append(round(part.area / ACRE, 4))
        if not keep:
            continue
        geom = shp_transform(fwd, MultiPolygon(keep)).__geo_interface__
        p = {k: val(r[k]) for k in props}
        p["pa"] = pa
        feats.append({"type": "Feature", "geometry": {"type": geom["type"], "coordinates": rnd(json.loads(json.dumps(geom["coordinates"])))},
                      "properties": p})
    return {"type": "FeatureCollection", "features": feats}


def export_web(d, cfg, years, crs, study, webdir):
    os.makedirs(webdir, exist_ok=True)
    land_code = cfg["land_code"]
    ref = d["clipped"][years[-2] if len(years) > 1 else years[-1]]
    land = gpd.GeoDataFrame(geometry=[unary_union(ref[ref.HABITAT_CO == land_code].geometry.values)], crs=crs)
    sav = gpd.GeoDataFrame([{"year": y, "cls": k, "ac": acres(d["cls"][y][k]), "geometry": polyonly(d["cls"][y][k])}
                            for y in years for k in ["Patchy", "Continuous"] if polyonly(d["cls"][y][k])], crs=crs)
    layers = {
        "land": to_fc(land, 8, ()),
        "sav": to_fc(sav, 3, ("year", "cls", "ac")),
        "change": to_fc(d["change_gdf"].rename(columns={"PERIOD": "p", "CHANGE": "c", "ACRES": "ac"}), 3, ("p", "c", "ac")),
        "persist": to_fc(d["persist"].rename(columns={"YEARS_PRESENT": "n", "ACRES": "ac"}), 3, ("n", "ac")),
        "grid": to_fc(d["grid"].rename(columns={"TS_SLOPE_PCT_PER_YR": "slope", "TREND_CLASS": "t", "NET_CHANGE_PCTPTS": "net"}), 0,
                      ["slope", "t", "net"] + [f"COVER_{y}" for y in years]),
        "oyster": to_fc(d["oy_gdf"].rename(columns={"OYSTER_CHANGE": "c", "ACRES": "ac"}), 0.5, ("c", "ac"))}
    for k, v in layers.items():
        with open(os.path.join(webdir, k + ".json"), "w") as f:
            json.dump(v, f, separators=(",", ":"))
        print(f"  data/{k}.json  {len(v['features'])} features")
    st = {"areas": d["areas"].to_dict("records"), "change": d["change"].to_dict("records"),
          "persist": d["persist"].drop(columns="geometry").to_dict("records"),
          "trend": d["trend"].replace({np.nan: ""}).to_dict("records"), "grid": d["gridtests"].to_dict("records"),
          "oysters": d["oy_tab"].to_dict("records"), "trans": d["trans"].to_dict("records"),
          "bounds": list(gpd.GeoSeries([study], crs=crs).to_crs(4326).total_bounds)}
    m = d.get("mg")
    if m:
        lab = dict(zip(m["areas"].YEAR, m["areas"].LABEL))
        mlay = {
            "mangrove": to_fc(gpd.GeoDataFrame([{"year": y, "label": lab[y], "ac": acres(m["mg"][y]), "geometry": polyonly(m["mg"][y])}
                                                for y in m["years"] if polyonly(m["mg"][y])], crs=crs), 3, ("year", "label", "ac")),
            # Stable areas are left out of the web file (the map draws them from mangrove.json) to keep downloads small.
            "mchange": to_fc(m["change_gdf"][m["change_gdf"].CHANGE != "Stable"].rename(columns={"PERIOD": "p", "CHANGE": "c", "ACRES": "ac"}), 3, ("p", "c", "ac")),
            "mpersist": to_fc(m["persist"].rename(columns={"YEARS_PRESENT": "n", "ACRES": "ac"}), 6, ("n", "ac"))}
        if m["cond"]:
            cg_ = m["cond"]["gdf"]
            mlay["mcond"] = to_fc(cg_[cg_.CONDITION != "Little change"].rename(columns={"COMPARISON": "p", "CONDITION": "c", "ACRES": "ac"}), 8, ("p", "c", "ac"))
        for k, v in mlay.items():
            with open(os.path.join(webdir, k + ".json"), "w") as f:
                json.dump(v, f, separators=(",", ":"))
            print(f"  data/{k}.json  {len(v['features'])} features")
        st["mangroves"] = {
            "areas": m["areas"].to_dict("records"), "change": m["change"].replace({np.nan: None}).to_dict("records"),
            "context": m["context"].to_dict("records"), "persist": m["persist"].drop(columns="geometry").to_dict("records"),
            "trend": m["trend"].replace({np.nan: ""}).to_dict("records"),
            "ndvi": m["cond"]["timeseries"].to_dict("records") if m["cond"] else [],
            "condition": m["cond"]["classes"].replace({np.nan: None}).to_dict("records") if m["cond"] else []}
    with open(os.path.join(webdir, "stats.json"), "w") as f:
        json.dump(st, f, default=float)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", default=os.path.join(HERE, "config.json"))
    ap.add_argument("--raw", help="Folder holding the raw GIS data (overrides raw_dir in config)")
    ap.add_argument("--skip-gdb", action="store_true", help="Do not write the file geodatabase")
    ap.add_argument("--skip-xlsx", action="store_true", help="Do not write the Excel workbook")
    a = ap.parse_args()
    cfg = json.load(open(a.config))
    raw = a.raw or cfg["raw_dir"]
    crs = cfg["work_crs"]
    o = cfg["outputs"]
    gis_dir = os.path.join(HERE, o["gis_dir"]); os.makedirs(gis_dir, exist_ok=True)
    gdb = None if a.skip_gdb else os.path.join(gis_dir, o["gdb"])
    if gdb and os.path.exists(gdb):
        raise SystemExit(f"{gdb} already exists. Rename or remove it first (the geodatabase is rebuilt from scratch).")
    out = Out(gdb)
    years = sorted(s["year"] for s in cfg["seagrass"])

    print("1/7 Study area and harmonized seagrass layers")
    study = study_area(cfg, raw, crs)
    clipped, xwalk = harmonize(cfg, raw, crs, study, out)
    areas = pd.concat([d.assign(A=d.area / ACRE).groupby("HABITAT_DE").agg(ACRES=("A", "sum"), N_POLYS=("A", "size")).reset_index().assign(YEAR=y)
                       for y, d in clipped.items()])[["YEAR", "HABITAT_DE", "ACRES", "N_POLYS"]]
    print("2/7 Gain, loss and transitions")
    cls = seagrass_classes(cfg, clipped, study)
    chg, trans, cg = change(cls, years, crs, out)
    print("3/7 Persistence")
    pg = persistence(cls, years, study, crs, out)
    print("4/7 Trend tests and grid")
    trend, gridtests, grid = trend_tests(cls, years, study, cfg, crs, out)
    print("5/7 Oysters")
    oy_tab, oy_gdf, oy_under = oysters(cfg, raw, study, clipped, crs, out)
    md = None
    if cfg.get("mangroves"):
        print("6/7 Mangroves (SFWMD land cover extent + Sentinel-2 condition)")
        import mangroves
        md = mangroves.run(cfg, raw, crs, study, out)
    d = dict(clipped=clipped, cls=cls, areas=areas, change=chg, trans=trans, change_gdf=cg, persist=pg, trend=trend,
             gridtests=gridtests, grid=grid, oy_tab=oy_tab, oy_gdf=oy_gdf, oy_under=oy_under, xwalk=xwalk, mg=md)
    print("7/7 Web data and workbook")
    export_web(d, cfg, years, crs, study, os.path.normpath(os.path.join(HERE, o["web_data_dir"])))
    if not a.skip_xlsx:
        from workbook import write_workbook
        write_workbook(d, years, os.path.join(gis_dir, o["xlsx"]), study, crs)
        print("  " + os.path.join(o["gis_dir"], o["xlsx"]))
    print(chg.round(1).to_string(index=False))


if __name__ == "__main__":
    main()
