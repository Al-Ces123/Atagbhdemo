# TAGBH — Boarding House Finder (Tagbilaran City)

A static demo site. Open `index.html` in a browser, or publish the folder with GitHub Pages.

## Structure

```
index.html            Map page (Leaflet + OpenStreetMap/CARTO tiles)
browse.html           Blank for now
universities.html     Blank for now
contact.html          Blank for now
about.html            Blank for now
list-property.html    Blank for now
login.html            Blank for now
signup.html           Blank for now

css/base.css          Shared styles (colors, buttons, side menu)
css/<page>.css        Styles for each page

js/common.js          Shared script (icons, side menu, page transitions)
js/data.js            Boarding house + university data
js/<page>.js          Script for each page
```

## Data notes

- `js/data.js` has 197 boarding houses from the University of Bohol SSG lists (Cogon and Poblacion II).
- The lists only have names and addresses, so the map pins are **approximate**:
  - `approx: "street"`: placed along the street
  - `approx: "area"`: the street isn't mapped yet, so the pin shows the general area
- `phone`, `messenger`, `price`, `gender`, `rooms` and `updated` are `null` until the database is connected.
  The page already shows these fields once they're filled in. A green or red dot appears on a pin when `rooms` is set.

## Running locally

The location button only works over `https://` or `localhost`. For example:

```
python -m http.server 8000
```

Then open http://localhost:8000.
