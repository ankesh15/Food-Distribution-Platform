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
module.exports = { publicLocation, coarseRadius };
