import { getEnv } from "@/lib/env";
import { signValue, verifySignedValue } from "@/server/security/signing";

const PET_PHOTO = "email-pet:";

/**
 * Public, unguessable URL of the pet photo used as an email's hero image.
 * Email clients fetch (and proxy/cache) images long after sending, so this is
 * an HMAC-signed link served by /api/email/pet rather than an expiring
 * storage URL. It identifies the order, never a storage key.
 */
export function petPhotoEmailUrl(orderId: string): string {
  return `${getEnv().APP_URL.replace(/\/$/, "")}/api/email/pet?t=${encodeURIComponent(signValue(`${PET_PHOTO}${orderId}`))}`;
}

export function verifyPetPhotoToken(token: string | null): string | null {
  const value = verifySignedValue(token);
  return value?.startsWith(PET_PHOTO) ? value.slice(PET_PHOTO.length) : null;
}
