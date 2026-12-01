// An installation without company settings uses Terrace's default office in New York.
export function officeDate(zone = 'America/New_York', instant = new Date()) {
 return new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
 }).format(instant)
}
