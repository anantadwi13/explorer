import type { ApiError } from '../../api/types'

// What the dialogs say under the field for a failed change.
export function fsErrorMessage(error: ApiError): string {
  switch (error.error) {
    case 'exists':
      return 'That name is already taken.'
    case 'invalid_name':
      return error.message || 'That name is not allowed.'
    case 'forbidden_path':
      return 'Files inside .git cannot be changed.'
    case 'not_found':
      return 'That item no longer exists. It may have been changed elsewhere.'
    case 'not_regular':
      return 'The folder is not available.'
    case 'outside_root':
      return 'That path leads outside the served folder.'
    case 'permission_denied':
      return 'The server is not allowed to make that change.'
    case 'read_only':
      return 'The server is read-only.'
    case 'unauthorized':
      return 'Your session has expired. Log in again.'
    default:
      return error.message || 'The change failed.'
  }
}
