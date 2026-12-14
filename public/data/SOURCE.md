# San Francisco Supervisor District boundaries

`sf-supervisor-districts.geojson` is a local copy of the City and County of
San Francisco's current Board of Supervisors district boundaries.

## Source

- **Publisher:** San Francisco Department of Elections, published through
  [DataSF](https://data.sfgov.org/)
- **Dataset:** [Current Supervisor Districts (trimmed to remove water and other
  non-populated City territories)](https://data.sfgov.org/Geographic-Locations-and-Boundaries/Current-Supervisor-Districts-trimmed-to-remove-wat/hcgx-vtsb)
- **Dataset ID:** `hcgx-vtsb`
- **GeoJSON API:** https://data.sfgov.org/resource/hcgx-vtsb.geojson
- **Retrieved:** 2026-12-13
- **Dataset `data_as_of`:** 2025-12-02T14:19:06.968
- **License:** [CC0 1.0 Universal (Public Domain Dedication)](https://creativecommons.org/publicdomain/zero/1.0/)
- **SHA-256:** `bf624723fe8976b088f388ffa62a42c7f7537b7ff7d00ff229a3345ace65a689`

This is the "current" dataset, which DataSF updates after each decennial
redistricting and when Board of Supervisors membership changes. The underlying
official (untrimmed) boundaries are in the
[Current Supervisor Districts](https://data.sfgov.org/Geographic-Locations-and-Boundaries/Current-Supervisor-Districts/cqbw-m5m3)
dataset (`cqbw-m5m3`). The trimmed version is used here because the app draws
and selects districts over the populated San Francisco land mass, not water or
the Farallon Islands.

## Refresh

```sh
curl -sSL \
  https://data.sfgov.org/resource/hcgx-vtsb.geojson \
  -o public/data/sf-supervisor-districts.geojson
```

Re-run the tests after refreshing. `tests/supervisor-districts.test.ts` checks
that all 11 districts are present, unique, geometrically valid, and that known
San Francisco landmarks fall in the expected districts.

# San Francisco playable area

`sf-playable-area.geojson` is the single authoritative boundary for masking,
deductions and remaining-area percentages. It is the union of all 11 trimmed
supervisor districts in `sf-supervisor-districts.geojson` (same DataSF
`hcgx-vtsb` source, retrieved 2026-12-13, CC0). Keeping it as a derived city
dataset means question rules never own city geography.

## Coverage

- San Francisco's populated land, including Treasure Island and Yerba Buena
  Island.
- Excludes water, the Farallon Islands and neighboring cities (Daly City,
  Oakland, Sausalito, and so on).
- Area: 47.181 square miles (union of the trimmed districts; matches the
  independently known ~46.9 square mile land area).

The union is stored as a `MultiPolygon` because Treasure Island is separate
from the mainland. Regenerate it after refreshing the district file:

```sh
node --input-type=module -e '
import fs from "node:fs";
import * as turf from "@turf/turf";
const data = JSON.parse(fs.readFileSync("public/data/sf-supervisor-districts.geojson", "utf8"));
let u = turf.feature(data.features[0].geometry);
for (let i = 1; i < data.features.length; i++)
  u = turf.union(turf.featureCollection([u, turf.feature(data.features[i].geometry)]));
fs.writeFileSync("public/data/sf-playable-area.geojson", JSON.stringify({
  type: "Feature",
  properties: { name: "San Francisco playable area", source: "Union of DataSF Current Supervisor Districts (hcgx-vtsb)" },
  geometry: u.geometry,
}));
'
```

`tests/playable-area.test.ts` re-checks the geometry, area, coverage of known
landmarks, and that deductions clip to this boundary rather than the viewport.

