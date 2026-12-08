function pagination(options, defaultLimit) {
  const page = Number(options.page ?? 1);
  const limit = Number(options.limit ?? defaultLimit);
  return { page, limit, skip: (page - 1) * limit };
}

function pageInfo(total, page, limit) {
  return { total, currentPage: page, totalPages: Math.ceil(total / limit) };
}

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function donationSort(field, order) {
  const direction = order === 'desc' ? -1 : 1;
  switch (field) {
    case 'expiryDate': return { expiryDate: direction, _id: -1 };
    case 'pickupWindow.startTime': return { 'pickupWindow.startTime': direction, _id: -1 };
    case 'title': return { title: direction, _id: -1 };
    case 'isUrgent': return { isUrgent: direction, _id: -1 };
    case 'distance': return { distanceMiles: direction, _id: -1 };
    default: return { createdAt: direction, _id: -1 };
  }
}

module.exports = { pagination, pageInfo, escapeRegex, donationSort };
