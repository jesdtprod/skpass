// Builds the public view of a vehicle for its owner. Pure function (no I/O).

export interface VehicleRow {
  status: string;
  category: string;
  plate: string;
  owner_name: string;
  vehicle_type?: string | null;
  color?: string | null;
  office?: string | null;
  position?: string | null;
  agency?: string | null;
  host_name?: string | null;
  purpose?: string | null;
  created_at?: string | null;

  token: string | null;
  valid_from: string | null;
  valid_to: string | null;
  reject_reason: string | null;
}

export interface OwnerStatus {
  status: string;
  category: string;
  plate: string;
  owner_name: string;
  vehicle_type?: string | null;
  color?: string | null;
  office?: string | null;
  position?: string | null;
  agency?: string | null;
  host_name?: string | null;
  purpose?: string | null;
  created_at?: string | null;

  valid_from: string | null;
  valid_to: string | null;
  reject_reason?: string;
  token?: string;
  expired?: boolean;
  not_yet_valid?: boolean;
}

/** The QR token is revealed only for approved vehicles. Block reasons are never revealed. */
export function ownerStatus(v: VehicleRow, today: string): OwnerStatus {
  const out: OwnerStatus = {
    status: v.status,
    category: v.category,
    plate: v.plate,
    owner_name: v.owner_name,
    valid_from: v.valid_from,
    valid_to: v.valid_to,
    vehicle_type: v.vehicle_type,
    color: v.color,
    office: v.office,
    position: v.position,
    agency: v.agency,
    host_name: v.host_name,
    purpose: v.purpose,
    created_at: v.created_at,
  };
  if (v.status === "rejected" && v.reject_reason) out.reject_reason = v.reject_reason;
  if (v.status === "approved" && v.token) {
    out.token = v.token;
    if (v.valid_to && v.valid_to < today) out.expired = true;
    if (v.valid_from && v.valid_from > today) out.not_yet_valid = true;
  }
  return out;
}

const DEFAULT_TIME_ZONE = "Asia/Manila";

/** The calendar date (YYYY-MM-DD) where the gates are. UTC is a day behind until 8 AM there. */
export function siteDate(now: Date, timeZone = DEFAULT_TIME_ZONE): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  try {
    return format(timeZone);
  } catch {
    return format(DEFAULT_TIME_ZONE); // a mistyped setting must not break the pages
  }
}

/** Today at the site, using the same `timezone` setting as the gate scan. */
// deno-lint-ignore no-explicit-any
export async function siteToday(db: any, now = new Date()): Promise<string> {
  const { data } = await db.from("settings").select("value")
    .eq("key", "timezone").is("deleted_at", null).maybeSingle();
  return siteDate(now, typeof data?.value === "string" ? data.value : DEFAULT_TIME_ZONE);
}
