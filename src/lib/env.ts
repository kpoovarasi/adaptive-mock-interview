/** Reads a whole number from the environment, or uses the default if it is not set. */
export function positiveInt(name: string, fallback: number) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive whole number.`);
  }
  return value;
}
