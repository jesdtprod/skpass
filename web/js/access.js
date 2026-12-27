export const accessLabel = (level) => level ? level.toUpperCase() : "Existing Access";
export const gateAccessLabel = (pass) =>
  pass.access_level === "vvip"
    ? "All Enabled Gates"
    : !pass.access_level
    ? "Existing gate permissions"
    : pass.allowed_gate_names?.length
    ? pass.allowed_gate_names.join(", ")
    : `${pass.allowed_gate_ids?.length ?? pass.gate_ids?.length ?? 0} Assigned Gates`;
export function accessValidity(pass, tz = "Asia/Manila") {
  const fmt = (iso) =>
    iso
      ? new Date(iso).toLocaleString("en-PH", {
        timeZone: tz,
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
      : "No limit";
  return pass.access_valid_from || pass.access_valid_until
    ? `${fmt(pass.access_valid_from)} to ${fmt(pass.access_valid_until)} (${tz})`
    : null;
}
