import type { ApiError } from '../api/types'

export function errorMessage(error: ApiError): string {
  if (error.error === 'outside_root') {
    return "This path leads outside the served folder, so it can't be opened."
  }
  return error.message
}
