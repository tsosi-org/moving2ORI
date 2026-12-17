## Moving to Open Research Information

This project highlights institutions around the world that made the choice to use open research information tools.

The map shows universities, research organisations and funders that have ended, or announced the end of, their Web of Science or Scopus subscription.

**[See the map](https://moving2ori-92600a.gricad-pages.univ-grenoble-alpes.fr/)**

## Data

The data is curated by hand in a [public Grist document](https://tsosi.getgrist.com/4WYdUs4vNqzY/Moving2ORI).

Is an institution missing or incorrect? Use [this form](https://tsosi.getgrist.com/forms/wFJtqyUuCVEg2TjV6RCAsy/7) to suggest changes.

## Run locally

    python3 scripts/maj_donnees.py          # update the data from Grist
    python3 -m http.server -d site          # serve the site on http://localhost:8000


## License

- **Data** (the Grist document and `site/etablissements.json`): [CC0 1.0 Universal](LICENSE)
- **Code** (everything else): [CC0 1.0 Universal](LICENSE)
