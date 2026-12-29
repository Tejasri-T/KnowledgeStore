const LOCAL_DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Returns the current UTC timestamp formatted as an ISO-8601 string.
 */
export function nowIsoString(): string {
  return new Date().toISOString();
}

/**
 * Formats a Date in the user's local timezone as `YYYY-MM-DD`.
 */
export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses a strict `YYYY-MM-DD` local calendar date string.
 * Returns `null` for malformed or impossible dates (e.g. `2026-02-30`).
 */
export function parseLocalDateKey(
  value: string
): { year: number; month: number; day: number } | null {
  const match = LOCAL_DATE_KEY_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(year, month - 1, day, 12, 0, 0, 0);

  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/**
 * Converts a local `YYYY-MM-DD` date key to the inclusive start of that local day
 * (`00:00:00.000` local time) expressed as a UTC ISO-8601 string.
 */
export function localDayStartToUtcIso(dateKey: string): string {
  const parsed = parseLocalDateKey(dateKey);
  if (!parsed) {
    throw new Error(`Invalid local date key: "${dateKey}". Expected YYYY-MM-DD.`);
  }

  return new Date(parsed.year, parsed.month - 1, parsed.day, 0, 0, 0, 0).toISOString();
}

/**
 * Converts a local `YYYY-MM-DD` date key to the inclusive end of that local day
 * (`23:59:59.999` local time) expressed as a UTC ISO-8601 string.
 */
export function localDayEndToUtcIso(dateKey: string): string {
  const parsed = parseLocalDateKey(dateKey);
  if (!parsed) {
    throw new Error(`Invalid local date key: "${dateKey}". Expected YYYY-MM-DD.`);
  }

  return new Date(
    parsed.year,
    parsed.month - 1,
    parsed.day,
    23,
    59,
    59,
    999
  ).toISOString();
}

export type DateRangeValidationResult =
  | { valid: true }
  | { valid: false; error: string };

/**
 * Validates optional `YYYY-MM-DD` date range strings ensuring both are valid
 * local calendar dates and `dateFrom <= dateTo`.
 */
export function validateDateRange(
  dateFrom: string | null,
  dateTo: string | null
): DateRangeValidationResult {
  if (dateFrom !== null && parseLocalDateKey(dateFrom) === null) {
    return { valid: false, error: 'Start date must be a valid date (YYYY-MM-DD).' };
  }

  if (dateTo !== null && parseLocalDateKey(dateTo) === null) {
    return { valid: false, error: 'End date must be a valid date (YYYY-MM-DD).' };
  }

  if (dateFrom !== null && dateTo !== null && dateFrom > dateTo) {
    return {
      valid: false,
      error: 'Start date cannot be after end date.',
    };
  }

  return { valid: true };
}

/**
 * Converts a local `YYYY-MM-DD` date key to a local `Date` anchored at noon
 * (avoiding DST midnight shift edge cases in calendar pickers).
 * Returns `null` for malformed or impossible dates.
 */
export function localDateKeyToDate(dateKey: string): Date | null {
  const parsed = parseLocalDateKey(dateKey);
  if (!parsed) {
    return null;
  }

  return new Date(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0, 0);
}

/**
 * Formats a local `YYYY-MM-DD` date key for compact display in the user's locale.
 */
export function formatDisplayDateKey(dateKey: string): string {
  const date = localDateKeyToDate(dateKey);
  if (!date) {
    return dateKey;
  }

  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
    }).format(date);
  } catch {
    return dateKey;
  }
}

/**
 * Formats an ISO-8601 UTC timestamp for display in the user's local timezone.
 */
export function formatDisplayDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }

  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}
