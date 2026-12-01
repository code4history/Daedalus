/**
 * The four demo CRSs, as proj4 strings. The projector is passed to the scene module
 * as a plain function so nothing else needs to know about proj4.
 */
import proj4 from 'proj4';

export const CRS_CHOICES = Object.freeze([
  {
    id: 'EPSG:6674',
    label: '平面直角 VI 系',
    def: '+proj=tmerc +lat_0=36 +lon_0=137.166666666667 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',
  },
  {
    id: 'EPSG:6677',
    label: '平面直角 IX 系',
    def: '+proj=tmerc +lat_0=36 +lon_0=139.833333333333 +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs',
  },
  {
    id: 'EPSG:6690',
    label: 'JGD2011 UTM 53N',
    def: '+proj=utm +zone=53 +ellps=GRS80 +units=m +no_defs',
  },
  {
    id: 'EPSG:3857',
    label: 'Web メルカトル',
    def: '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs',
  },
]);

export function findCrs(id) {
  return CRS_CHOICES.find((choice) => choice.id === id) ?? CRS_CHOICES[0];
}

/** `{project, unproject}` between WGS84 lon/lat and one of the demo CRSs. */
export function createProjector(id) {
  const choice = findCrs(id);
  return {
    project: ([lon, lat]) => proj4('WGS84', choice.def, [lon, lat]),
    unproject: ([x, y]) => proj4(choice.def, 'WGS84', [x, y]),
  };
}
