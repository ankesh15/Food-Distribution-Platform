const scale = 10;
const radians = Math.PI / 180;
const approximate = value => Math.floor(value * scale + 0.5) / scale;
function publicLocation(location) {
  const { city, state, country } = location?.address || {};
  const coordinates = location?.coordinates?.coordinates;
  return {
    address: { city, state, country },
    coordinates: Array.isArray(coordinates) && coordinates.length === 2 && coordinates.every(Number.isFinite) &&
      coordinates.some(value => value !== 0) ? { type: 'Point', coordinates: coordinates.map(approximate) } : undefined
  };
}

// Match only coarse points. Filtering on the original point would expose extra precision through repeated queries.
function coarseRadius(field, longitude, latitude, miles) {
  const coord = index => ({ $arrayElemAt: ['$$point', index] });
  const coarseRadians = value => ({ $multiply: [{ $floor: { $add: [{ $multiply: [value, scale] }, 0.5] } }, radians / scale] });
  const lat = coarseRadians(coord(1));
  const lng = coarseRadians(coord(0));
  const targetLat = latitude * radians;
  const targetLng = longitude * radians;
  const cosine = { $add: [
    { $multiply: [Math.sin(targetLat), { $sin: lat }] },
    { $multiply: [Math.cos(targetLat), { $cos: lat }, { $cos: { $subtract: [lng, targetLng] } }] }
  ] };
  return { $let: {
    vars: { point: { $cond: [{ $isArray: `$${field}` }, `$${field}`, []] } },
    in: { $cond: [
      { $and: [{ $eq: [{ $size: '$$point' }, 2] }, { $isNumber: coord(0) }, { $isNumber: coord(1) }, { $ne: ['$$point', [0, 0]] }] },
      { $gte: [cosine, Math.cos(miles / 3958.8)] }, false
    ] }
  } };
}
function coarsePoint(field) {
  return { $map: { input: { $cond: [{ $isArray: `$${field}` }, `$${field}`, []] }, as: 'value',
    in: { $divide: [{ $floor: { $add: [{ $multiply: ['$$value', scale] }, 0.5] } }, scale] } } };
}
function viewport(field, west, south, east, north) {
  return { $let: { vars: { point: coarsePoint(field) }, in: { $and: [
    { $eq: [{ $size: '$$point' }, 2] },
    { $gte: [{ $arrayElemAt: ['$$point', 0] }, west] }, { $lte: [{ $arrayElemAt: ['$$point', 0] }, east] },
    { $gte: [{ $arrayElemAt: ['$$point', 1] }, south] }, { $lte: [{ $arrayElemAt: ['$$point', 1] }, north] }
  ] } } };
}
function coarseDistance(field, longitude, latitude) {
  const point = coarsePoint(field);
  const lat = { $multiply: [{ $arrayElemAt: [point, 1] }, radians] };
  const lng = { $multiply: [{ $arrayElemAt: [point, 0] }, radians] };
  const cosine = { $add: [
    { $multiply: [Math.sin(latitude * radians), { $sin: lat }] },
    { $multiply: [Math.cos(latitude * radians), { $cos: lat }, { $cos: { $subtract: [lng, longitude * radians] } }] }
  ] };
  return { $multiply: [3958.8, { $acos: { $min: [1, { $max: [-1, cosine] }] } }] };
}
module.exports = { publicLocation, coarseRadius, viewport, coarseDistance };
