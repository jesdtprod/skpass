import { localParts } from "./dashboard-calc.js";

export const vehicleToday = (tz = "Asia/Manila", now = new Date()) => localParts(now, tz).date;

// Valid-until dates are inclusive. Keep approval decisions separate from date validity.
export function vehicleStatus(vehicle, today, now = Date.now()) {
  return vehicle.status === "approved" &&
      ((vehicle.valid_to && vehicle.valid_to < today) ||
        (vehicle.access_valid_until && now >= Date.parse(vehicle.access_valid_until)))
    ? "expired"
    : vehicle.status;
}

/** Filter before pagination; combine validity and search in one PostgREST expression. */
export function filterVehicleStatus(
  query,
  status,
  today,
  search = [],
  now = new Date().toISOString(),
) {
  if (status) query = query.eq("status", status === "expired" ? "approved" : status);
  const parts = [];
  if (status === "expired") parts.push(`or(valid_to.lt.${today},access_valid_until.lte.${now})`);
  if (status === "approved") {
    parts.push(
      `or(valid_to.is.null,valid_to.gte.${today})`,
      `or(access_valid_until.is.null,access_valid_until.gt.${now})`,
    );
  }
  if (search.length) parts.push(`or(${search.join(",")})`);
  if (!parts.length) return query;
  const expression = parts.length === 1 ? parts[0] : `and(${parts.join(",")})`;
  return query.or(expression.startsWith("or(") ? expression.slice(3, -1) : expression);
}
