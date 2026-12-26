import { assert, assertEquals } from "jsr:@std/assert@1";
import { photoProblem, validateRegistrationFields } from "./registration-validation.js";

const valid = {
  category: "employee",
  owner_name: "Anne McDonald",
  phone: "09123456789",
  plate: "ABC-1234",
  vehicle_type: "car",
  office: "ICT Services",
};
const check = (patch = {}) => validateRegistrationFields({ ...valid, ...patch }, "2026-12-26");

Deno.test("category changes synchronize required fields and the selected visual state", () => {
  const source = Deno.readTextFileSync(new URL("./register.js", import.meta.url));
  const start = source.indexOf("function showCategory");
  const code = source.slice(start, source.indexOf("\nform.querySelectorAll(", start));
  const fields = {}, roles = [];
  const groups = Object.entries({
    employee: ["office", "id_number"],
    official: ["position", "agency"],
    visitor: ["host_name", "purpose", "valid_from", "valid_to"],
  }).map(([category, names]) => {
    const role = { dataset: { role: category }, active: false };
    role.classList = { toggle: (_, active) => role.active = active };
    roles.push(role);
    const inputs = names.map((name) => fields[name] = { name });
    return { dataset: { cat: category }, querySelectorAll: () => inputs };
  });
  const show = new Function("document", "form", code + ";return showCategory;")(
    { querySelectorAll: () => groups, getElementById: () => ({}) },
    { querySelectorAll: () => roles },
  );
  show("employee");
  assertEquals(fields.office.required, true);
  assertEquals(fields.id_number.required, false);
  assertEquals(fields.position.disabled, true);
  show("visitor");
  assertEquals(fields.valid_from.required, true);
  assertEquals(fields.office.disabled, true);
  assertEquals(roles.map((role) => role.active), [false, false, true]);
});

Deno.test("registration checks only fields belonging to the chosen pass type", () => {
  assertEquals(check(), {});
  assertEquals(
    check({ category: "official", office: "", position: "Director", agency: "DILG" }),
    {},
  );
  assertEquals(
    check({
      category: "visitor",
      office: "",
      host_name: "Reception",
      purpose: "Meeting",
      valid_from: "2026-12-26",
      valid_to: "2026-12-27",
    }),
    {},
  );
  assert(check({ office: "" }).office);
  assert(check({ category: "official" }).position);
  assert(check({ category: "visitor" }).valid_from);
  assert(check({ category: "__proto__" }).category);
});

Deno.test("registration gives local feedback for missing and malformed details", () => {
  assert(check({ owner_name: " " }).owner_name);
  assert(check({ owner_name: "A" }).owner_name);
  assert(check({ phone: "not a number" }).phone);
  assert(check({ phone: "123" }).phone);
  assert(check({ plate: "<script>" }).plate);
  assert(check({ vehicle_type: "plane" }).vehicle_type);
  assertEquals(check({ owner_name: "Éva de la Cruz", plate: "abc-1234" }), {});
});

Deno.test("visitor dates reject past, reversed and impossible dates", () => {
  const visitor = {
    category: "visitor",
    host_name: "Reception",
    purpose: "Meeting",
    valid_from: "2026-12-26",
    valid_to: "2026-12-27",
  };
  assert(check({ ...visitor, valid_from: "2026-12-25" }).valid_from);
  assert(check({ ...visitor, valid_to: "2026-12-25" }).valid_to);
  assert(check({ ...visitor, valid_from: "2027-02-30" }).valid_from);
  assertEquals(check({ ...visitor, valid_to: "2026-12-26" }), {});
});

Deno.test("optional photos are validated before and after resizing", () => {
  assertEquals(photoProblem(undefined), null);
  assertEquals(photoProblem({ type: "image/jpeg", size: 50000 }), null);
  assert(photoProblem({ type: "image/heic", size: 50000 }));
  assert(photoProblem({ type: "image/png", size: 0 }));
  assert(photoProblem({ type: "image/png", size: 11 * 1024 * 1024 }));
  assertEquals(photoProblem({ type: "image/png", size: 3 * 1024 * 1024 }), null);
  assert(photoProblem({ type: "image/png", size: 3 * 1024 * 1024 }, true));
});
