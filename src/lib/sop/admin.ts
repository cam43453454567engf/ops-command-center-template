// Shared admin helpers for the SOP CRUD endpoints.
//
// Each Add/Edit/Delete endpoint uses the SAME field-allowlist pattern
// (a Set of writable column names) — keeps the wire format clean and
// stops random `Object.assign` security holes.

export const SOP_ONGOING_FIELDS = new Set([
  'name', 'position', 'department', 'offer', 'link', 'link_type', 'software', 'tags',
]);

export const SOP_ROLE_FIELDS = new Set([
  'name', 'department', 'bootcamp_name', 'visible_departments', 'offers', 'color', 'icon', 'invite_code',
]);

export const SOP_TEAM_MEMBER_FIELDS = new Set([
  'name', 'email', 'role_id', 'user_type', 'status', 'start_date', 'avatar',
]);

export const SOP_CEO_VAULT_FIELDS = new Set([
  'name', 'category', 'link', 'link_type', 'description', 'sort_order',
]);

/** Build an UPDATE row from a request body, dropping any keys not in
    the allowlist + treating empty-string as NULL on nullable text columns. */
export function pickFields(body: Record<string, unknown> | null, allowed: Set<string>): Record<string, unknown> {
  if (!body) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (!allowed.has(k)) continue;
    out[k] = v === '' ? null : v;
  }
  return out;
}
