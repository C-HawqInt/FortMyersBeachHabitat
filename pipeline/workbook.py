"""Writes the statistics workbook. Measured values are blue; derived columns are live Excel formulas."""
import geopandas as gpd
import pandas as pd
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

F = Font(name="Arial", size=10)
BLUE = Font(name="Arial", size=10, color="0000FF")
BOLD = Font(name="Arial", size=10, bold=True)
TITLE = Font(name="Arial", size=12, bold=True)
NOTE = Font(name="Arial", size=9, italic=True, color="555555")
HEAD = Font(name="Arial", size=10, bold=True, color="FFFFFF")
FILL = PatternFill("solid", fgColor="1F4E79")
ORDER = ["Seagrass - Continuous", "Seagrass - Patchy", "Attached Algae", "Oyster Beds", "Tidal Flats",
         "Unvegetated Bottom (Barren Substrate)", "Bays and Estuaries (Open Water)", "Marine (Gulf of Mexico)",
         "Not Classified (Land)", "No SAV"]


def header(ws, r, cols):
    for i, c in enumerate(cols, 1):
        x = ws.cell(r, i, c); x.font = HEAD; x.fill = FILL; x.alignment = Alignment(wrap_text=True, vertical="center")


def widths(ws, w):
    for i, v in enumerate(w, 1):
        ws.column_dimensions[get_column_letter(i)].width = v


def put(ws, r, c, v, font=F, fmt=None):
    x = ws.cell(r, c, v); x.font = font
    if fmt: x.number_format = fmt
    return x


def write_workbook(d, years, path, study, crs):
    wb = Workbook()
    b = gpd.GeoSeries([study], crs=crs).to_crs(4326).total_bounds
    ws = wb.active; ws.title = "README"
    lines = [("Fort Myers Beach habitat change: seagrass and oysters", TITLE),
             (f"Built by pipeline/build.py. Areas computed in EPSG:{crs}; 1 acre = 4,046.86 m².", F),
             (f"Study area: {b[0]:.3f} to {b[2]:.3f} longitude, {b[1]:.3f} to {b[3]:.3f} latitude (layer FMB_StudyArea).", F),
             ("Seagrass = 'Seagrass - Patchy' (9113) + 'Seagrass - Continuous' (9116). Attached algae excluded.", F),
             ("Blue cells are measured from the GIS layers; black cells are formulas.", F), ("", F), ("Caveats", TITLE),
             ("1. Mapping methods, imagery and interpreters changed between years; the patchy/continuous split is the least consistent part.", F),
             ("2. Not every year maps the same non-seagrass classes (2021 has no Tidal Flats). Compare seagrass across all years.", F),
             ("3. 2021 'No SAV' (code 0) matches the land footprint of earlier years; it is kept under its original name.", F),
             ("4. With few survey years, trend tests have very low power. Grid-cell tests ignore spatial autocorrelation; read p-values as descriptive.", F),
             ("5. Historic oyster beds came from a benthic land-cover map; current beds from a dedicated oyster survey. Area differences are partly detection.", F)]
    for i, (t, f) in enumerate(lines, 1):
        put(ws, i, 1, t, f)
    ws.column_dimensions["A"].width = 140

    ws = wb.create_sheet("Naming_Crosswalk")
    header(ws, 1, ["Year", "HABITAT_CO", "HABITAT_DE (original)", "HABITAT_DE (standard)", "Changed?"])
    for r, row in enumerate(d["xwalk"].itertuples(index=False), 2):
        for j, v in enumerate([row.YEAR, row.HABITAT_CO, row.HABITAT_DE_original, row.HABITAT_DE_standard, "Yes" if row.changed else "No"], 1):
            put(ws, r, j, v)
    widths(ws, [8, 12, 42, 38, 10])

    ws = wb.create_sheet("Area_by_Year")
    piv = d["areas"].pivot_table(index="HABITAT_DE", columns="YEAR", values="ACRES")
    piv = piv.reindex([o for o in ORDER if o in piv.index] + [o for o in piv.index if o not in ORDER])
    header(ws, 1, ["Class (acres)"] + [str(y) for y in years])
    for i, (k, row) in enumerate(piv.iterrows(), 2):
        put(ws, i, 1, k)
        for j, y in enumerate(years, 2):
            v = row.get(y)
            put(ws, i, j, None if pd.isna(v) else round(float(v), 2), BLUE, "#,##0.0;(#,##0.0);-")
    n = len(piv) + 1; last = get_column_letter(len(years) + 1)
    pr, cr = list(piv.index).index("Seagrass - Patchy") + 2, list(piv.index).index("Seagrass - Continuous") + 2
    r = n + 1
    put(ws, r, 1, "Total seagrass (patchy + continuous)", BOLD)
    for j in range(2, len(years) + 2):
        L = get_column_letter(j); put(ws, r, j, f"={L}{cr}+{L}{pr}", BOLD, "#,##0.0")
    put(ws, r + 1, 1, "Continuous share of seagrass")
    for j in range(2, len(years) + 2):
        L = get_column_letter(j); put(ws, r + 1, j, f"=IFERROR({L}{cr}/{L}{r},0)", F, "0.0%")
    put(ws, r + 2, 1, f"Change in total seagrass from {years[0]}")
    for j in range(2, len(years) + 2):
        L = get_column_letter(j); put(ws, r + 2, j, f"=IFERROR({L}{r}/$B${r}-1,0)", F, "0.0%;-0.0%;-")
    widths(ws, [40] + [12] * len(years))

    ws = wb.create_sheet("Seagrass_Change")
    header(ws, 1, ["Period", "Years", "Start (ac)", "End (ac)", "Gained (ac)", "Lost (ac)", "Stable (ac)", "Net change (ac)",
                   "Net change (%)", "Net (ac/yr)", "Start area retained (%)", "Turnover (%)"])
    for i, row in enumerate(d["change"].itertuples(index=False), 2):
        for j, v in enumerate([row.PERIOD, row.YEARS, row.START_AC, row.END_AC, row.GAIN_AC, row.LOSS_AC, row.STABLE_AC], 1):
            put(ws, i, j, round(v, 2) if isinstance(v, float) else v, BLUE if j > 2 else F, "#,##0.0")
        for j, (f, fm) in enumerate([(f"=D{i}-C{i}", "#,##0.0;(#,##0.0)"), (f"=IFERROR(H{i}/C{i},0)", "0.0%;-0.0%"),
                                     (f"=IFERROR(H{i}/B{i},0)", "#,##0.0;(#,##0.0)"), (f"=IFERROR(G{i}/C{i},0)", "0.0%"),
                                     (f"=IFERROR((E{i}+F{i})/((C{i}+D{i})/2),0)", "0.0%")], 8):
            put(ws, i, j, f, F, fm)
    put(ws, i + 2, 1, "Gained = seagrass at end not mapped at start; Lost = the reverse; Stable = seagrass both years. Turnover = (gain + loss) / mean area.", NOTE)
    widths(ws, [12, 7, 11, 11, 11, 11, 11, 14, 13, 11, 14, 11])

    ws = wb.create_sheet("Transitions"); r = 1
    t = d["trans"]
    for p, g in t.groupby("PERIOD", sort=False):
        put(ws, r, 1, f"{p} (acres; rows = start, columns = end)", BOLD); r += 1
        header(ws, r, ["From \\ To", "No seagrass", "Patchy", "Continuous"]); r += 1
        for f in ["None", "Patchy", "Continuous"]:
            put(ws, r, 1, "No seagrass" if f == "None" else f)
            for j, to in enumerate(["None", "Patchy", "Continuous"], 2):
                put(ws, r, j, round(float(g[(g.FROM == f) & (g.TO == to)].ACRES.iloc[0]), 2), BLUE, "#,##0.0")
            r += 1
        r += 1
    widths(ws, [34, 14, 14, 14])

    ws = wb.create_sheet("Persistence"); p = d["persist"]
    header(ws, 1, [f"Map years with seagrass (of {len(years)})", "Acres", "Share of ever-seagrass area"])
    for i, row in enumerate(p.itertuples(index=False), 2):
        put(ws, i, 1, int(row.YEARS_PRESENT)); put(ws, i, 2, round(row.ACRES, 2), BLUE, "#,##0.0")
        put(ws, i, 3, f"=B{i}/SUM($B$2:$B${len(p) + 1})", F, "0.0%")
    put(ws, len(p) + 2, 1, "Total ever mapped", BOLD); put(ws, len(p) + 2, 2, f"=SUM(B2:B{len(p) + 1})", BOLD, "#,##0.0")
    widths(ws, [30, 12, 26])

    ws = wb.create_sheet("Stat_Tests")
    put(ws, 1, 1, f"A. Trend in total seagrass acreage (n = {len(years)} map years)", TITLE)
    header(ws, 2, ["Test", "Slope (ac/yr)", "Statistic (R² or tau)", "p-value", "95% CI low", "95% CI high"])
    for i, row in enumerate(d["trend"].itertuples(index=False), 3):
        for j, k in enumerate(["TEST", "SLOPE_AC_PER_YR", "R2", "P", "CI_LOW", "CI_HIGH"], 1):
            v = getattr(row, k, None)
            put(ws, i, j, None if (j > 1 and (v is None or pd.isna(v))) else (round(v, 4) if j > 1 else v))
    put(ws, 8, 1, "B. Paired change across grid cells with seagrass in any year (Wilcoxon signed-rank on % cover)", TITLE)
    header(ws, 9, ["Period", "Cells", "Cells gaining >5 pts", "Cells losing >5 pts", "Mean cover start (%)", "Mean cover end (%)",
                   "Median change (pts)", "Wilcoxon p", "Effect size r"])
    for i, row in enumerate(d["gridtests"].itertuples(index=False), 10):
        for j, v in enumerate(row, 1):
            put(ws, i, j, round(v, 4) if isinstance(v, float) else v, F, "0.0000" if j == 8 else None)
    put(ws, i + 1, 1, "Effect size r = Z/sqrt(n non-zero pairs); about 0.1 small, 0.3 medium, 0.5 large. Cells are spatially autocorrelated.", NOTE)
    widths(ws, [30, 13, 18, 18, 18, 18, 18, 12, 12])

    ws = wb.create_sheet("Oysters")
    header(ws, 1, ["Metric", "Value", "Unit"])
    for i, row in enumerate(d["oy_tab"].itertuples(index=False), 2):
        put(ws, i, 1, row.METRIC); put(ws, i, 2, round(float(row.VALUE), 2), BLUE, "#,##0.00"); put(ws, i, 3, row.UNIT)
    r = i + 2; put(ws, r, 1, "Earliest seagrass-map class under beds found only in the current survey", TITLE); r += 1
    header(ws, r, ["Class", "Acres", ""])
    for k, row in enumerate(d["oy_under"].itertuples(index=False), r + 1):
        put(ws, k, 1, row.HABITAT_DE); put(ws, k, 2, float(row.ACRES), BLUE, "#,##0.00")
    widths(ws, [62, 12, 50])
    m = d.get("mg")
    if m:
        ws = wb.create_sheet("Mangroves")
        put(ws, 1, 1, "A. Mangrove extent by SFWMD land cover edition (FLUCCS 6120)", TITLE)
        header(ws, 2, ["Edition", "Year used", "Acres", f"Change from first edition"])
        for i, row in enumerate(m["areas"].itertuples(index=False), 3):
            put(ws, i, 1, row.LABEL); put(ws, i, 2, int(row.YEAR)); put(ws, i, 3, round(row.ACRES, 2), BLUE, "#,##0.0")
            put(ws, i, 4, f"=IFERROR(C{i}/$C$3-1,0)", F, "0.0%;-0.0%;-")
        r = i + 2
        put(ws, r, 1, "B. Gain and loss between editions", TITLE); r += 1
        header(ws, r, ["Period", "Years", "Start (ac)", "End (ac)", "Gained (ac)", "Lost (ac)", "Stable (ac)", "Net (ac)", "Net (%)"]); r += 1
        for row in m["change"].itertuples(index=False):
            for j, v in enumerate([row.PERIOD, row.YEARS, row.START_AC, row.END_AC, row.GAIN_AC, row.LOSS_AC, row.STABLE_AC], 1):
                put(ws, r, j, round(v, 2) if isinstance(v, float) else v, BLUE if j > 2 else F, "#,##0.0")
            put(ws, r, 8, f"=D{r}-C{r}", F, "#,##0.0;(#,##0.0)"); put(ws, r, 9, f"=IFERROR(H{r}/C{r},0)", F, "0.0%;-0.0%"); r += 1
        r += 1
        put(ws, r, 1, "C. What lost mangrove became / what new mangrove used to be (Level 1 land use class)", TITLE); r += 1
        header(ws, r, ["Period", "Direction", "Class", "Acres"]); r += 1
        for row in m["context"].itertuples(index=False):
            put(ws, r, 1, row.PERIOD); put(ws, r, 2, row.DIRECTION); put(ws, r, 3, row.CLASS); put(ws, r, 4, round(row.ACRES, 2), BLUE, "#,##0.00"); r += 1
        r += 1
        put(ws, r, 1, "D. Trend in mangrove acreage", TITLE); r += 1
        header(ws, r, ["Test", "Slope (ac/yr)", "Statistic (R² or tau)", "p-value", "95% CI low", "95% CI high"]); r += 1
        for row in m["trend"].itertuples(index=False):
            for j, k in enumerate(["TEST", "SLOPE_AC_PER_YR", "R2", "P", "CI_LOW", "CI_HIGH"], 1):
                v = getattr(row, k, None)
                put(ws, r, j, None if (j > 1 and (v is None or v == "" or pd.isna(v))) else (round(v, 4) if j > 1 else v))
            r += 1
        widths(ws, [44, 22, 16, 14, 14, 14, 14, 12, 12])
        if m["cond"]:
            ws = wb.create_sheet("Mangrove_Condition")
            put(ws, 1, 1, "A. Dry-season (Jan-Apr) Sentinel-2 NDVI inside the pre-storm mangrove footprint", TITLE)
            header(ws, 2, ["Year", "Median NDVI", "25th pct", "75th pct", "% pixels NDVI < 0.5", "Pixels (10 m)"])
            for i, row in enumerate(m["cond"]["timeseries"].itertuples(index=False), 3):
                for j, v in enumerate([row.YEAR, row.MEDIAN_NDVI, row.P25, row.P75, row.PCT_PIXELS_NDVI_LT_0_5, row.PIXELS], 1):
                    put(ws, i, j, round(v, 3) if isinstance(v, float) else v, BLUE if j > 1 else F)
            r = i + 2
            put(ws, r, 1, "B. Canopy change classes (NDVI change from the pre-storm year)", TITLE); r += 1
            header(ws, r, ["Comparison", "Class", "Acres", "% of footprint", "Wilcoxon p"]); r += 1
            for row in m["cond"]["classes"].itertuples(index=False):
                put(ws, r, 1, row.COMPARISON); put(ws, r, 2, row.CLASS)
                put(ws, r, 3, round(row.ACRES, 3), BLUE, "#,##0.000" if row.CLASS.startswith("Median") else "#,##0.0")
                put(ws, r, 4, None if pd.isna(row.PCT_OF_FOOTPRINT) else round(row.PCT_OF_FOOTPRINT, 1), F, "0.0")
                wp = getattr(row, "WILCOXON_P", None)
                put(ws, r, 5, None if wp is None or pd.isna(wp) else wp, F, "0.0E+00"); r += 1
            put(ws, r + 1, 1, "Severe decline: NDVI dropped 0.20 or more; moderate: 0.10 to 0.20; greener: rose 0.10 or more. Median NDVI change row: value is the median change, not acres.", NOTE)
            widths(ws, [16, 26, 14, 16, 18, 14])
    wb.save(path)
