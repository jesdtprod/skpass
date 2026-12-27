import { TABLE_PAGE_SIZE } from "./table-pagination.js";

const ACTIVITY_COLUMNS =
  "id,direction,result,warning,scanned_at,vehicles!inner(plate,category),gates(name),profiles:scanned_by(full_name)";

export function fetchDashboardList(sb, key, page) {
  const query = key === "activity"
    ? sb.from("gate_logs").select(ACTIVITY_COLUMNS, { count: "exact" }).is("deleted_at", null)
      .order("scanned_at", { ascending: false }).order("id", { ascending: false })
    : sb.from("v_vehicles_inside")
      .select("vehicle_id,plate,owner_name,category,gate_id,entered_at", { count: "exact" })
      .order("entered_at", { ascending: true }).order("vehicle_id");
  return query.range(page * TABLE_PAGE_SIZE, (page + 1) * TABLE_PAGE_SIZE - 1);
}
