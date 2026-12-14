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
