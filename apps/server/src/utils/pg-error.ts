export const PG_INVALID_TEXT_REPRESENTATION = '22P02';
export const PG_UNIQUE_VIOLATION = '23505';

export const getPgErrorCode = (error: unknown): string | undefined => {
  let current: unknown = error;
  while (current && typeof current === 'object') {
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === 'string') return code;
    current = cause;
  }
  return undefined;
};
