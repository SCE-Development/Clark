import { ApiResponse } from './ApiResponses';
import { BASE_API_URL } from '../Enums';

/**
 * Fetch every door code from DCD.
 * @param {String} token - the admin's jwt token
 * @returns {ApiResponse} responseData is an array of { code, use_count }
 * on success, or an error message on failure
 */
export async function getDoorCodes(token) {
  let status = new ApiResponse();
  try {
    const url = new URL('/api/DoorCode/codes', BASE_API_URL);
    const res = await fetch(url.href, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
      },
    });
    if (res.ok) {
      status.responseData = await res.json();
    } else {
      status.error = true;
      status.responseData = await res.text();
    }
  } catch (err) {
    status.error = true;
    status.responseData = err.message;
  }
  return status;
}

/**
 * Assign a door code to the user with the given email.
 * @param {String} token - the admin's jwt token
 * @param {String} email - the email of the user to update
 * @param {String} doorCode - the door code to assign
 * @returns {ApiResponse} responseData is { email, doorCode, dcdUpdated } on
 * success, or an error message on failure
 */
export async function assignDoorCode(token, email, doorCode) {
  let status = new ApiResponse();
  try {
    const url = new URL('/api/DoorCode/assign', BASE_API_URL);
    const res = await fetch(url.href, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, doorCode }),
    });
    if (res.ok) {
      status.responseData = await res.json();
    } else {
      status.error = true;
      status.responseData = await res.text();
    }
  } catch (err) {
    status.error = true;
    status.responseData = err.message;
  }
  return status;
}
