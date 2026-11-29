const { HttpError } = require('../../utils/httpError');
const rules = require('../../../shared/food-safety.json');

function validateDemand(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Provide valid demand restrictions');
  const { vegetarianOnly = false, storage = [], excludedAllergens = [], earliestAt, latestAt } = value;
  if (typeof vegetarianOnly !== 'boolean' || !Array.isArray(storage) || !Array.isArray(excludedAllergens) ||
      storage.length > rules.storage.length || storage.some(item => !rules.storage.includes(item)) ||
      excludedAllergens.length > rules.allergens.length || excludedAllergens.some(item => !rules.allergens.includes(item) || item === 'none') ||
      new Set(storage).size !== storage.length || new Set(excludedAllergens).size !== excludedAllergens.length) {
    throw new HttpError(400, 'Choose valid dietary, storage and allergen requirements');
  }
  for (const time of [earliestAt, latestAt]) {
    if (time !== undefined && (typeof time !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(time) || !Number.isFinite(Date.parse(time)))) {
      throw new HttpError(400, 'Provide valid preferred collection times');
    }
  }
  if (latestAt && (Date.parse(latestAt) <= Date.now() || (earliestAt && Date.parse(earliestAt) >= Date.parse(latestAt)))) {
    throw new HttpError(400, 'Preferred collection end must follow the start and be in the future');
  }
  return { vegetarianOnly, storage, excludedAllergens, earliestAt, latestAt };
}

function demandCompatible(donation, demand) {
  if (!demand) return true;
  if (demand.foodType !== 'other' && donation.foodType !== demand.foodType) return false;
  const amount = demand.structuredQuantity;
  if (amount && (donation.quantity.unit !== amount.unit || donation.quantity.amount > amount.amount)) return false;
  const needs = demand.requirements;
  if (!needs) return true;
  const declaration = donation.safety;
  return Boolean(declaration) && (!needs.vegetarianOnly || declaration.dietary === 'vegetarian') &&
    (!needs.storage.length || needs.storage.includes(declaration.storage)) &&
    (!needs.excludedAllergens.length || ((donation.allergens || []).length > 0 &&
      !donation.allergens.some(item => needs.excludedAllergens.includes(item))));
}
function demandWindow(demand) {
  const ends = [demand?.expiresAt, demand?.requirements?.latestAt].filter(Boolean).map(Number);
  return { earliestAt: demand?.requirements?.earliestAt, latestAt: ends.length ? Math.min(...ends) : undefined };
}
module.exports = { validateDemand, demandCompatible, demandWindow };
