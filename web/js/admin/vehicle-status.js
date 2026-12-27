import { localParts } from "./dashboard-calc.js";

export const vehicleToday = (tz = "Asia/Manila", now = new Date()) => localParts(now, tz).date;

// Valid-until dates are inclusive. Keep approval decisions separate from date validity.
export function vehicleStatus(vehicle, today) {
  return vehicle.status === "approved" && vehicle.valid_to && vehicle.valid_to < today
    ? "expired"
    : vehicle.status;
}

/** Filter before pagination; combine validity and search in one PostgREST expression. */
export function filterVehicleStatus(query, status, today, search = []) {
  if (status === "expired") {
    query = query.eq("status", "approved").lt("valid_to", today);
  } else if (status) {
    query = query.eq("status", status);
  }
  const validity = `valid_to.is.null,valid_to.gte.${today}`;
  if (status === "approved") {
    return query.or(search.length ? `and(or(${validity}),or(${search.join(",")}))` : validity);
  }
  return search.length ? query.or(search.join(",")) : query;
}
