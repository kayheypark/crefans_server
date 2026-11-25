// Server-owned request property, never populated from headers or request parameters.
export const mediaReadFailure = Symbol('mediaReadFailure');

export function mediaReadDiagnostics(mediaId:string, error:any) {
 const candidates = [error?.getResponse?.()?.code, error?.Code, error?.code, error?.cause?.code, error?.name];
 const storageErrorCode = candidates.find(value =>
  typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value) && value !== 'Error'
 ) ?? 'UNKNOWN';
 const status = error?.$metadata?.httpStatusCode;
 return {mediaId, storageErrorCode, ...(Number.isInteger(status) && status >= 100 && status <= 599 ? {httpStatus:status} : {})};
}
