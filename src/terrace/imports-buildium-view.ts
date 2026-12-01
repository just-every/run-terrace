import { escape as e, type Row } from './core'
import { BUILDIUM_KIT, BUILDIUM_VERSION } from './imports-buildium'

export function buildiumIntake(data: Row) {
  const selected = data.format === BUILDIUM_VERSION
  return `<h3>${BUILDIUM_KIT}</h3><form method="post" action="/app/command" enctype="multipart/form-data">
    <input type="hidden" name="command" value="import.preview"><input type="hidden" name="tab" value="import">
    <input type="hidden" name="format" value="${BUILDIUM_VERSION}">
    <label>Source namespace<input name="namespace" value="${e(selected ? data.namespace : 'buildium-tenants-v1')}" maxlength="100" pattern="[A-Za-z0-9][A-Za-z0-9_.-]*" required></label>
    <label>Property owner name<input name="ownerName" value="${e(selected ? data.ownerName : '')}" maxlength="200" required></label>
    <label>Property owner email<input name="ownerEmail" type="email" value="${e(selected ? data.ownerEmail : '')}" maxlength="254" required></label>
    <label>Buildium Tenants CSV<input type="file" name="buildiumFile" accept=".csv,text/csv" required></label>
    <label><input type="checkbox" name="residential" value="yes" required> All rows are residential rentals with monthly USD rent.</label>
    <p>Download from Buildium Settings → Export Data → Tenants. Use up to 100 rows for one property owner, with one primary resident per lease. Keep the same namespace for later batches from this account.</p>
    <button type="submit">Preview Buildium import</button>
  </form>`
}
