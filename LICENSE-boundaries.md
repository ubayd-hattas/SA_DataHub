# Boundary data licence

This file covers the generated map geometry:

- `src/data/geo/municipalities.svg`
- `src/data/geo/map-index.json`

These files are **not** under the MIT licence in `LICENSE`. They are derived from data published by the Municipal Demarcation Board (MDB) and are used under the MDB's terms below.

## Credit

Boundaries: Municipal Demarcation Board, simplified by SA Data Hub, not the MDB's original

The Municipal Demarcation Board is the producer and custodian of the municipal boundary data.

## Source

- Dataset: [MDB Local Municipalities 2021](https://dataportal-mdb-sa.opendata.arcgis.com/datasets/27bbdd5b041b4ba6b5707dfed5aa3923_0/about) (ArcGIS item `27bbdd5b041b4ba6b5707dfed5aa3923`)
- Service layer: `LocalMunicipalities2018_Final`
- Fetched: 28 November 2026. The SHA-256 of the download and what is known about the boundaries' vintage are in `src/data/geo/map-index.json` under `source`.

The shapes were projected, simplified and rounded by `scripts/geo/build_map.mjs`. They are not the MDB's original dataset and must not be passed on as the MDB's product.

The raw download is not kept in this repository. The site does not offer the geometry as a dataset download or through an API. The simplified files above are public in this repository and are sent to browsers to draw the map.

## The MDB's licence text

Quoted from the `licenseInfo` field of the item at <https://www.arcgis.com/sharing/rest/content/items/27bbdd5b041b4ba6b5707dfed5aa3923?f=json>, read on 28 November 2026:

> MDB releases the municipal and ward boundary data in the public domain, i.e. for public use with only limited restrictions to ensure that the data is not misused.
>
> The user of municipal and ward boundary data shall not sell the data to third parties or appropriate it for commercial use.
>
> The user of municipal and boundary data may use it in research, publications, value-added products such as applications, but the user must recognise and acknowledge the MDB as the producer and custodian of these data.
>
> The user of municipal and boundary data shall not change the original dataset and pass it on to third parties as the product of the MDB.
>
> If there is any fault with the data from MDB, the user is expected to bring it to the attention of MDB – as it is prescribed in the Spatial Data Infrastructure Act 54 of 2003 – so that the quality and integrity of the data can be improved.

## Open question

SA Data Hub is free and has no adverts, but it accepts voluntary donations. Whether that counts as "commercial use" under the text above has not been confirmed with the MDB. A draft question to the MDB is in `docs/mdb-licence-email.md`.
