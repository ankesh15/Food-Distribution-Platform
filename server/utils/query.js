function pagination(options, defaultLimit) {
  const page = Number(options.page ?? 1);
  const limit = Number(options.limit ?? defaultLimit);
  return { page, limit, skip: (page - 1) * limit };
}

function pageInfo(total, page, limit) {
  return { total, currentPage: page, totalPages: Math.ceil(total / limit) };
}

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = { pagination, pageInfo, escapeRegex };
