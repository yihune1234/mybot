const { createCollection } = require("./contentStore");
const logger = require("../utils/logger");
const { SERVICES_FILE } = require("../utils/constants");
const { DEFAULT_SERVICES } = require("../config/companyDefaults");

const store = createCollection("services", SERVICES_FILE, DEFAULT_SERVICES);

function getAllServices() {
  return store.get();
}

function getActiveServices() {
  return getAllServices().filter((s) => s.isActive !== false);
}

function getServiceById(serviceId) {
  return getAllServices().find((s) => s.id === serviceId) || null;
}

function saveServices(services) {
  store.set(services);
  logger.info("Services catalog saved.");
  return services;
}

function updateService(serviceId, updates) {
  const services = getAllServices();
  const index = services.findIndex((s) => s.id === serviceId);
  if (index === -1) return null;

  services[index] = { ...services[index], ...updates };
  saveServices(services);
  return services[index];
}

function toggleServiceStatus(serviceId) {
  const service = getServiceById(serviceId);
  if (!service) return null;
  return updateService(serviceId, { isActive: !service.isActive });
}

/** Set the starting price. Pass null to show the service as "price on request". */
function updateServicePrice(serviceId, newPrice) {
  if (newPrice === null || newPrice === "") return updateService(serviceId, { startingPrice: null });
  const price = parseFloat(newPrice);
  if (isNaN(price) || price < 0) return null;
  return updateService(serviceId, { startingPrice: price });
}

function addService(serviceData) {
  const services = getAllServices();
  const newService = {
    id: serviceData.id || `srv_${Date.now()}`,
    name: serviceData.name || "New Service",
    category: serviceData.category || "General",
    description: serviceData.description || "",
    features: serviceData.features || [],
    pricingModel: serviceData.pricingModel || "quote",
    startingPrice: parseFloat(serviceData.startingPrice) || null,
    currency: serviceData.currency || "USD",
    estimatedDays: parseInt(serviceData.estimatedDays, 10) || null,
    isActive: serviceData.isActive !== false,
    isFeatured: false,
  };
  services.push(newService);
  saveServices(services);
  return newService;
}

function deleteService(serviceId) {
  const services = getAllServices();
  const index = services.findIndex((s) => s.id === serviceId);
  if (index === -1) return false;

  services.splice(index, 1);
  saveServices(services);
  logger.info(`Service ${serviceId} deleted.`);
  return true;
}

function getServicesByCategory(category = null) {
  const active = getActiveServices();
  if (!category) return active;
  return active.filter((s) => s.category.toLowerCase() === category.toLowerCase());
}

function getAllCategories() {
  const services = getAllServices();
  const cats = new Set();
  services.forEach((s) => {
    if (s.category) cats.add(s.category);
  });
  return Array.from(cats);
}

module.exports = {
  getAllServices,
  getActiveServices,
  getServiceById,
  updateService,
  toggleServiceStatus,
  updateServicePrice,
  addService,
  deleteService,
  getServicesByCategory,
  getAllCategories,
};
