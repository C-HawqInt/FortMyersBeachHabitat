# Fort Myers Beach Habitat Change

An interactive map and statistics page from C-HAWQ (Coastal Habitat and Water Quality Initiative). It shows how seagrass, mangroves and oyster reef around Fort Myers Beach, Florida, changed between 1995 and 2026, including mangrove canopy damage and recovery after Hurricanes Ian, Helene and Milton. It covers Estero Island, Matanzas Pass and northern Estero Bay.

**Live site:** https://c-hawqint.github.io/FortMyersBeachHabitat/

## What the page shows

| Map view | What it answers |
|---|---|
| Seagrass by year | Where patchy and continuous seagrass was mapped in each survey year |
| Seagrass by year → **Swipe to compare** | Choose a year for each side, then drag the handle to wipe between them (like the Swipe tool in ArcGIS Pro) |
| Gain and loss | Acres gained, lost, stable, thinned or thickened between each pair of surveys |
| How often present | How many of the surveys found seagrass at each spot |
| Trend grid | The trend in seagrass cover for each 250 m square, with that square's cover in every year |
| Mangroves → By year (with **Swipe to compare**) | Mangrove swamp in each of seven SFWMD land cover editions, 1995 to 2021-23 (2023 imagery) |
| Mangroves → Gain and loss | Mangrove gained or lost between editions, and what the lost area is now mapped as |
| Mangroves → Canopy after the hurricanes | Change in Sentinel-2 greenness (NDVI) from the 2022 dry season (before Ian) to 2023, 2025 and 2026 |
| Mangroves → How often present | How many of the seven editions mapped mangrove at each spot |
| Oysters 1999 vs 2021 | Reef mapped in both surveys, only in 1999 (field-check for loss), or only in 2021 |

A **Map / Satellite** switch in the lower-right corner of the map swaps the gray land basemap for Esri World Imagery, with a slider to fade the habitat layers. The page remembers the choice in each viewer's browser.

The page also includes charts of acres by year and gain and loss, trend tests, paired grid-cell tests, an oyster comparison table, and caveats.

## Repository layout

```
index.html            page markup
css/app.css           styles (C-HAWQ brand tokens)
js/app.js             map and charts; reads everything from data/
data/*.json           map layers (GeoJSON, WGS84) and stats.json, written by the pipeline
pipeline/build.py     rebuilds data/, the geodatabase and the Excel workbook from the raw GIS layers
pipeline/mangroves.py mangrove extent change (SFWMD land cover) and canopy condition (Sentinel-2 NDVI)
pipeline/fetch_sfwmd_lclu.py   downloads SFWMD land cover editions for the study area
pipeline/sentinel2_ndvi.py     builds dry-season Sentinel-2 NDVI composites from Microsoft Planetary Computer
pipeline/workbook.py  the Excel statistics workbook
pipeline/config.json  raw file paths, survey years, class names, study area, settings
.nojekyll             tells GitHub Pages to serve the files as they are
```

The site is static, with no build step and no server. GitHub Pages serves it straight from the `main` branch.

## View it locally

The page loads its data with `fetch`, so open it through a small local server rather than by double-clicking `index.html`:

```bash
python -m http.server 8000
# then open http://localhost:8000
```

## Updating the data

The raw layers are not in this repository. They live on the team drive (`D:\CHAWQ\FortMyersBeach\GIS_Data`). The pipeline reads them and rewrites `data/`.

```bash
cd pipeline
pip install -r requirements.txt          # once
python build.py --raw "D:/CHAWQ/FortMyersBeach/GIS_Data"
```

It takes about two minutes and writes:

- `data/*.json`: the files the website reads. Commit and push these.
- `pipeline/outputs/FMB_HabitatChange.gdb`: harmonized layers for ArcGIS Pro. Git ignores this folder.
- `pipeline/outputs/FMB_HabitatChange_Stats.xlsx`: the statistics workbook. Git ignores this too.

If `pipeline/outputs/FMB_HabitatChange.gdb` already exists, rename or remove it first. Use `--skip-gdb` to refresh only the website data.

### Adding a new seagrass survey (for example, a post-Ian map)

1. Put the shapefile under the raw data folder.
2. Add one line to `seagrass` in `pipeline/config.json`:
   ```json
   {"year": 2024, "path": "Seagrass/Seagrass_WestCoast_2024_*/*.shp", "crs": 2881}
   ```
   `crs` overrides the file's projection. The SFWMD (South Florida Water Management District) West Coast files need EPSG:2881. Use `null` if the file's own projection is correct.
3. If the new file uses a label that isn't in `class_names`, add its HABITAT_CO code there.
4. Run `build.py`, check the page locally, then commit `data/` and push.

The page picks up new years, comparison periods, swipe options and table rows from the data, so no website code changes are needed.

### Mangrove data

Mangrove inputs live under `Mangroves/` in the raw data folder and come from two scripts. Both use public services and need no account:

```bash
python fetch_sfwmd_lclu.py --raw "D:/CHAWQ/FortMyersBeach/GIS_Data"          # SFWMD land cover, 1995 to 2021-23
python sentinel2_ndvi.py --raw "D:/CHAWQ/FortMyersBeach/GIS_Data" 2017 2018 2019 2020 2021 2022 2023 2024 2025 2026
```

- **New SFWMD edition:** add its service name with `--edition`, then add an entry under `mangroves.editions` in `config.json`.
- **New dry season** (for example 2027 after April): run `sentinel2_ndvi.py ... 2027` and add the year to `mangroves.ndvi.compare_years`.

`footprint_year` sets which land cover edition defines the pre-storm mangrove area. `pre_year` is the baseline dry season. The decline thresholds (0.10 moderate, 0.20 severe) are in the same block.

### Changing the study area

`study_area.bbox` in `config.json` is a rectangle in EPSG:6439 (NAD83(2011) Florida GDL Albers, meters). To use a drawn boundary, set `study_area.path` (and `layer` for a geodatabase) to a polygon file under the raw folder.

## Publishing changes

Push to `main`. GitHub Pages redeploys in about a minute. To set up Pages for the first time: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**.

## Methods in brief

- **Class names.** HABITAT_DE labels were standardized across years by HABITAT_CO code, using the label most years already used. For example, 2021's "Seagrass Patchy" became "Seagrass - Patchy". The original text is kept in `HABITAT_DE_ORIG`. 2021's "No SAV" keeps its name, although its footprint matches the land class of earlier years.
- **Seagrass** is Patchy (9113) plus Continuous (9116), clipped to the study area and measured in EPSG:6439.
- **Change.** Each pair of consecutive surveys, plus first to last, is overlaid. Gain is seagrass present at the end but not the start. Loss is the reverse. Changes between patchy and continuous are reported separately.
- **Statistics.**
  - Trend in total acres: OLS regression, Theil-Sen slope and Mann-Kendall test. With five survey years, these have very low power.
  - Paired Wilcoxon signed-rank tests on percent cover in 250 m cells, with effect size r. Neighboring cells are not independent, so read the p-values as descriptive.
- **Mangroves.**
  - Extent is FLUCCS code 6120 (Mangrove Swamp) from each SFWMD Land Cover Land Use edition, clipped to the study area.
  - Gain and loss are polygon overlays between editions. "Lost to" and "gained from" summaries use the other edition's Level 1 land use class.
  - Canopy condition is the per-pixel change in median dry-season (January to April) Sentinel-2 NDVI inside the 2017-19 mangrove footprint. Cloud, shadow and cirrus are masked with the scene classification layer. The 1000-count reflectance offset in scenes processed with baseline 04.00 or later is removed.
- **Oysters.** The 1999 SFWMD "Oysters Beds" class is compared with the FWC (Florida Fish and Wildlife Conservation Commission) statewide oyster layer. Within this area, that layer comes from a separate 2021 Estero Bay survey. Beds within 10 m count as matched.

## Data sources

- South Florida Water Management District, West Coast seagrass and benthic habitat maps: 1999, 2003, 2008, 2014, 2021.
- Florida Fish and Wildlife Conservation Commission (FWRI), Oyster Beds in Florida (statewide compilation; in this area, the 2021 Estero survey).
- South Florida Water Management District, Land Cover Land Use: 1995, 1999, 2004-05, 2008-09, 2014-16, 2017-19, 2021-23 (geoweb.sfwmd.gov map services).
- Copernicus Sentinel-2 Level-2A surface reflectance, 2017 to 2026, via Microsoft Planetary Computer.

All seagrass maps predate Hurricanes Ian (2022), Helene and Milton (2024). The 2021-23 land cover edition uses 2023 imagery in this area, and the satellite record runs through the 2026 dry season.

## Caveats

Mangrove land cover is updated by photo-interpretation from the previous edition, so a defoliated stand that is still standing usually stays mapped as mangrove. The NDVI layer shows that damage, but it cannot tell a stressed tree from a dead one without a field check. The 1995 edition was drawn at a coarser scale, so its edges do not line up with later maps.

Survey methods, imagery and interpreters changed between years, so part of any change is in how the maps were drawn. The split between patchy and continuous seagrass is the least consistent part. The 2021 oyster survey mapped smaller beds in finer detail than 1999, so reef found only in 2021 is mostly better detection, not proven new reef.

---
C-HAWQ · Coastal Habitat and Water Quality Initiative
