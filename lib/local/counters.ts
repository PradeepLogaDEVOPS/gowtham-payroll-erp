export async function getNextEmployeeCode(): Promise<string> {
  const res = await fetch('/api/v1/employees?nextCode=true');
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok || typeof json.nextCode !== 'string') {
    throw new Error(json?.error || `Unable to generate an employee code (${res.status})`);
  }
  return json.nextCode;
}
