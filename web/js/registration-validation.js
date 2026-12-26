// Fast client feedback; server validation remains authoritative.
export function validateRegistrationFields(values, today) {
  const errors = {};
  const text = (key) => String(values[key] ?? "").trim();
  const required = ["owner_name", "phone", "plate", "vehicle_type"];
  const categories = {
    employee: ["office"],
    official: ["position", "agency"],
    visitor: ["host_name", "purpose", "valid_from", "valid_to"],
  };
  const labels = {
    owner_name: "your full name",
    phone: "your mobile number",
    plate: "your plate number",
    vehicle_type: "a vehicle type",
    office: "your office or department",
    position: "your position",
    agency: "your agency",
    host_name: "who you are visiting",
    purpose: "your purpose of visit",
    valid_from: "a start date",
    valid_to: "an end date",
  };
  const extra = Object.hasOwn(categories, values.category) ? categories[values.category] : null;
  if (!extra) errors.category = "Choose a pass type.";
  for (const key of [...required, ...(extra ?? [])]) {
    if (!text(key)) errors[key] = `Enter ${labels[key]}.`;
  }
  if (text("owner_name") && text("owner_name").length < 2) {
    errors.owner_name = "Enter your full name, using at least two characters.";
  }
  if (text("plate") && !/^[A-Z0-9][A-Z0-9 -]{1,14}$/.test(text("plate").toUpperCase())) {
    errors.plate = "Use 2–15 letters, numbers, spaces or dashes.";
  }
  const phone = text("phone"), digits = phone.replace(/\D/g, "");
  if (phone && (!/^[0-9+()\- ]+$/.test(phone) || digits.length < 7 || digits.length > 15)) {
    errors.phone = "Enter a mobile number with 7–15 digits.";
  }
  if (
    text("vehicle_type") &&
    !["car", "suv", "van", "truck", "motorcycle", "tricycle", "other"].includes(
      text("vehicle_type"),
    )
  ) {
    errors.vehicle_type = "Choose a vehicle type from the list.";
  }
  if (values.category === "visitor") {
    const from = text("valid_from"), to = text("valid_to");
    for (const key of ["valid_from", "valid_to"]) {
      const value = text(key), date = new Date(`${value}T00:00:00Z`);
      if (value && (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value)) {
        errors[key] = "Choose a valid date.";
      }
    }
    if (from && !errors.valid_from && from < today) {
      errors.valid_from = "Choose today or a later date.";
    }
    if (from && to && !errors.valid_from && !errors.valid_to && to < from) {
      errors.valid_to = "End date must be on or after the start date.";
    }
  }
  return errors;
}

export function photoProblem(file, processed = false) {
  if (!file) return null;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return "Choose a JPG, PNG or WebP photo.";
  }
  if (!file.size) return "Choose a non-empty photo.";
  const limit = (processed ? 2 : 10) * 1024 * 1024;
  if (file.size > limit) {
    return processed
      ? "This photo could not be reduced below 2 MB. Choose a smaller photo."
      : "Choose a photo up to 10 MB. It will be resized before upload.";
  }
  return null;
}
