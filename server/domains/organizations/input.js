const rules = require('../../../shared/food-safety.json');
const { HttpError } = require('../../utils/httpError');

const object = value => value && typeof value === 'object' && !Array.isArray(value);
function text(value, limit, field, required = false) {
  if (value === undefined && !required) return undefined;
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
    throw new HttpError(400, `Provide valid ${field}`);
  }
  return value.trim();
}

function list(value, choices, field) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > choices.length ||
      value.some(item => !choices.includes(item)) || new Set(value).size !== value.length) {
    throw new HttpError(400, `Provide valid ${field}`);
  }
  return value;
}

function receive(input) {
  if (!object(input)) throw new HttpError(400, 'Provide receiving requirements');
  const { maxQuantity, unit, vegetarianOnly = false } = input;
  if (maxQuantity !== undefined || unit !== undefined) {
    if (!Number.isFinite(maxQuantity) || maxQuantity < 0.1 || maxQuantity > 100000 || !rules.units.includes(unit)) {
      throw new HttpError(400, 'Provide a valid receiving limit and measurement unit');
    }
  }
  if (typeof vegetarianOnly !== 'boolean') throw new HttpError(400, 'Provide a valid vegetarian preference');
  const storage = list(input.storage, rules.storage, 'storage capabilities');
  if (!storage.length) throw new HttpError(400, 'Choose at least one storage capability');
  return {
    maxQuantity, unit, vegetarianOnly, storage,
    categories: list(input.categories, rules.categories, 'food categories'),
    excludedAllergens: list(input.excludedAllergens, rules.allergens.filter(value => value !== 'none'), 'allergen restrictions')
  };
}

function profile(body, actorRole) {
  const { type } = body;
  if (!rules.organizationTypes[actorRole]?.includes(type)) throw new HttpError(400, 'Choose a verification type for your account role');
  const individual = ['individual-donor', 'individual-volunteer'].includes(type);
  if (!object(body.contact)) throw new HttpError(400, 'Provide valid contact information');
  const email = text(body.contact.email, 254, 'contact email', true);
  const domain = email.slice(email.indexOf('@') + 1);
  const domainDot = domain.indexOf('.', 1);
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || domainDot < 1 || domainDot === domain.length - 1) {
    throw new HttpError(400, 'Provide valid contact email');
  }
  const phone = text(body.contact.phone, 24, 'contact phone');
  if (phone && !/^[+()\d .-]{5,24}$/.test(phone)) throw new HttpError(400, 'Provide valid contact phone');
  const result = { type, name: text(body.name, 120, 'name', true), contact: { email, phone } };
  if (!individual) {
    if (!object(body.registration)) throw new HttpError(400, 'Provide registration information');
    result.registration = {
      number: text(body.registration.number, 100, 'registration reference', true),
      authority: text(body.registration.authority, 120, 'registering authority', true)
    };
    result.serviceArea = text(body.serviceArea, 180, 'service area', true);
    if (!Array.isArray(body.representatives) || body.representatives.length < 1 || body.representatives.length > 5 ||
        body.representatives.some(item => !object(item))) throw new HttpError(400, 'Provide one to five representatives');
    result.representatives = body.representatives.map(item => ({
      name: text(item.name, 100, 'representative name', true), role: text(item.role, 100, 'representative role', true)
    }));
  }
  if (actorRole === 'recipient') result.receiving = receive(body.receiving);
  return result;
}

module.exports = { profile, text };
